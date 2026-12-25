import * as THREE from 'three';
import {
  AudioPool,
  CloudStorage,
  HighwayPhysicsAdapter,
  PLAYER_VEHICLES,
  Simulation,
  pickArcadePersona,
  randomSeed,
} from '../shared/core.js';
import {
  CameraRig,
  CanvasMirrorSystem,
  CarView,
  CollisionEffects,
  CombatView,
  HighwayView,
  MinimalViewer,
  SpeedFx,
  TrafficView,
  daylight,
  loadLandscape,
  tunnelCover,
} from '../shared/world3d.js';
import { hitRect } from '../hud-draw.js';
import { computeDetailLayout, drawDetailHud } from './detail-hud.js';

const ASSET_PATHS = {
  'day-sky': 'assets/textures/day-sky.jpg',
  'country-light': 'assets/textures/country-light.jpg',
  'asphalt': 'assets/textures/asphalt.jpg',
  'asphalt-normal': 'assets/textures/asphalt-normal.jpg',
  'embankment': 'assets/textures/embankment.jpg',
  'roadside-trees': 'assets/textures/roadside-trees.png',
  'billboard-gx-blue': 'assets/billboards/gx-blue.jpg',
  'billboard-gx-red': 'assets/billboards/gx-red.jpg',
  'billboard-tts': 'assets/billboards/tts.jpg',
  'billboard-frog-group': 'assets/billboards/frog-group.jpg',
};

const PERSONA_ZH = {
  hero: '正义骑士',
  drift: '贴地飞行员',
  survivor: '绝境车神',
  brakeMaster: '断刹猛士',
  reverseAce: '倒车魔术师',
  chaos: '公路拆迁办',
  safe: '稳如老狗',
  rookie: '马路萌新',
  cop: '巡逻铁骑',
  speedster: '极速狂飙客',
};

/**
 * 独立详情页场景：完整「临界车距」高速公路应急驾驶体验。
 * - 纯 JS 四轮车辆物理（HighwayPhysicsAdapter），零 WASM
 * - 固定槽位池化 44.1 kHz MP3 音频（AudioPool），零运行时合成
 * - 云存档（dy.loadArchive / dy.saveArchive），自动保存偏好与最近 10 局成绩
 * - 多点触控按 pointerId 独立映射，三面实时后视镜直接按画布矩形绘制
 */
export async function createDetail(sharedState, view, onProgress) {
  const report = (p) => { if (onProgress) onProgress(p); };
  const cloud = new CloudStorage();
  const audio = new AudioPool();
  const group = new THREE.Group();

  const saved = await cloud.load();
  report(0.2);

  // 合并云存档与 Feed 选中车型（若玩家在 Feed 点切换了展车，优先尊重刚刚的选择）
  const opts = {
    locale: saved.locale === 'en' ? 'en' : 'zh-CN',
    vehicle: sharedState.vehicle || saved.vehicle || 'sedan-v1',
    bgm: saved.bgm !== false,
    warning: saved.warning !== false,
    distanceHint: saved.distanceHint === true,
    laneAssist: saved.laneAssist === true,
    slowMode: ['manual', 'auto', 'off'].includes(saved.slowMode) ? saved.slowMode : 'manual',
  };
  let records = saved.records || { version: 1, best: { score: null, distanceMeters: 0, avoided: 0 }, recent: [] };
  audio.setBgmEnabled(opts.bgm);

  // 复用 Feed 已加载的贴图，避免重复下载
  let maps = sharedState.maps;
  if (!maps) {
    maps = await loadLandscape((id) => ASSET_PATHS[id]);
    sharedState.maps = maps;
  }
  report(0.45);

  const carView = new CarView(maps['roadside-trees']);
  const roadView = new HighwayView(maps);
  const trafficView = new TrafficView();
  const combatView = new CombatView();
  const effects = new CollisionEffects();
  const speedFx = new SpeedFx();
  const cameraRig = new CameraRig();
  const mirrors = new CanvasMirrorSystem(view.renderer, view.scene);
  carView.mirrorFeed = mirrors.sideFeed;

  const guides = new THREE.Group();
  for (const side of [-1, 1]) {
    const line = new THREE.Mesh(
      new THREE.PlaneGeometry(0.10, 45),
      new THREE.MeshBasicMaterial({ color: 0x70d7ff, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide }),
    );
    line.rotation.x = -Math.PI / 2;
    line.position.set(side * 1.875, 0.035, -23);
    guides.add(line);
  }
  guides.visible = false;

  group.add(carView.root, roadView.root, trafficView.root, combatView.root, effects.root, speedFx.streaks, guides);

  // 并行加载写实 3D 车模（均已去 Draco、WebP→JPG/PNG）
  const viewer = new MinimalViewer(view.renderer, view.scene, view.camera, view.canvas);
  await Promise.all([
    carView.loadGlbModel(viewer, 'assets/models/player-sedan-mobile/player-sedan-mobile.gltf').catch(() => false),
    trafficView.models.load(viewer, 'assets/models/traffic-truck-mobile/traffic-truck-mobile.gltf', 'assets/models/traffic-sedan/traffic-sedan.gltf').catch(() => false),
  ]);
  carView.setDetail(true);
  carView.setVehicle(opts.vehicle);
  report(0.8);

  // 初始化纯 JS 车辆物理模拟
  let officialSim = new Simulation(new HighwayPhysicsAdapter(), PLAYER_VEHICLES[opts.vehicle], {
    seed: randomSeed(),
    mode: 'arcade',
  });
  let practiceSim = null;
  let sim = officialSim;
  await sim.init(80);
  sim.slowMode = opts.slowMode;
  sim.startDemo(sim.seed, PLAYER_VEHICLES[opts.vehicle]);
  report(1.0);

  let lightCtrl = view.applyDaylight(daylight, maps);
  let screen = 'home'; // home | driving | paused | settings | controls | records | result
  let returnScreen = 'home';
  let policeSiren = false;
  let cameraMode = 'chase';
  let latestState = sim.getReadonlyState();
  let lastResultId = '';
  let layoutRects = computeDetailLayout(view.safe);
  let hudDirty = true;
  let hudTimer = 0;
  let gapMeters = null;
  let mounted = false;

  // 多点触控按 pointerId 独立跟踪，支持左手滑转 + 右手油门/刹车并发
  const activePointers = new Map();
  const pressed = { left: false, right: false, throttle: false, brake: false };

  function syncPressedFromPointers() {
    pressed.left = false;
    pressed.right = false;
    pressed.throttle = false;
    pressed.brake = false;
    for (const key of activePointers.values()) pressed[key] = true;
  }

  function clearInput() {
    activePointers.clear();
    syncPressedFromPointers();
  }

  function saveOpts() {
    sharedState.vehicle = opts.vehicle;
    cloud.patch({
      locale: opts.locale,
      vehicle: opts.vehicle,
      bgm: opts.bgm,
      warning: opts.warning,
      distanceHint: opts.distanceHint,
      laneAssist: opts.laneAssist,
      slowMode: opts.slowMode,
      records,
    });
  }

  function recordFinish(res) {
    if (!res || res.score === null || practiceSim) return;
    const rid = `${res.distanceMeters}-${res.score}-${sim.seed}`;
    if (rid === lastResultId) return;
    lastResultId = rid;
    const persona = pickArcadePersona(res);
    const summary = {
      id: rid,
      endedAt: Date.now(),
      score: res.score,
      grade: res.grade,
      reason: res.reason,
      distanceMeters: res.distanceMeters,
      damagePct: res.damagePct,
      avoided: res.avoidedCount,
      incidents: res.incidents.length,
      lastType: res.incident?.type ?? null,
      impacts: res.collisionCount,
      lastImpact: res.lastImpact,
      gameMode: res.gameMode,
      vehicle: res.vehicle,
      personaId: persona.id,
      funScore: res.funScore,
      topSpeedKmh: res.topSpeedKmh,
      maxCombo: res.maxCombo,
    };
    const best = records.best || { score: null, distanceMeters: 0, avoided: 0 };
    records = {
      version: 1,
      recent: [summary, ...(records.recent || [])].slice(0, 10),
      best: {
        score: Math.max(best.score ?? 0, summary.score),
        distanceMeters: Math.max(best.distanceMeters || 0, summary.distanceMeters),
        avoided: Math.max(best.avoided || 0, summary.avoided),
      },
    };
    cloud.patch({ records });
  }

  function layout() {
    layoutRects = computeDetailLayout(view.safe);
    // 将画布逻辑像素矩形换算到 WebGL 视口逻辑像素传给三面实时后视镜
    const m = layoutRects.driving.mirrors;
    mirrors.setRects({
      left: view.hudRectToViewport(m.left),
      center: view.hudRectToViewport(m.center),
      right: view.hudRectToViewport(m.right),
    });
    hudDirty = true;
  }

  function startDrive() {
    audio.unlock();
    audio.setActive(true);
    audio.reset();
    clearInput();
    if (practiceSim) {
      practiceSim.dispose();
      practiceSim = null;
    }
    sim = officialSim;
    lastResultId = '';
    policeSiren = false;
    sim.setSlowMode(opts.slowMode);
    sim.resetDrive(80, randomSeed(), PLAYER_VEHICLES[opts.vehicle]);
    sim.takeOver();
    cameraMode = 'chase';
    cameraRig.setMode('chase');
    cameraRig.snapOrientation();
    screen = 'driving';
    hudDirty = true;
  }

  function backHome() {
    clearInput();
    audio.reset();
    if (practiceSim) {
      practiceSim.dispose();
      practiceSim = null;
    }
    sim = officialSim;
    policeSiren = false;
    sim.startDemo(randomSeed(), PLAYER_VEHICLES[opts.vehicle]);
    cameraRig.setMode('chase');
    screen = 'home';
    hudDirty = true;
  }

  function retryLastIncident() {
    const res = officialSim.getReadonlyState().result;
    const lastInc = res?.incidents?.[res.incidents.length - 1];
    if (!lastInc) return;
    const nextPractice = officialSim.createPractice(lastInc.id, new HighwayPhysicsAdapter());
    if (!nextPractice) return;
    if (practiceSim) practiceSim.dispose();
    practiceSim = nextPractice;
    sim = practiceSim;
    clearInput();
    audio.reset();
    sim.setSlowMode(opts.slowMode);
    cameraRig.snapOrientation();
    screen = 'driving';
    hudDirty = true;
  }

  function mount() {
    mounted = true;
    opts.vehicle = sharedState.vehicle || opts.vehicle;
    carView.setVehicle(opts.vehicle);
    lightCtrl = view.applyDaylight(daylight, maps);
    audio.setActive(true);
    layout();
    if (screen === 'driving') {
      hudDirty = true;
    } else if (screen === 'home') {
      sim.startDemo(sim.seed, PLAYER_VEHICLES[opts.vehicle]);
      cameraRig.snap(carView.root, view.camera, sim.spec);
    }
    latestState = sim.getReadonlyState();
    redrawHud();
  }

  function unmount() {
    mounted = false;
    clearInput();
    audio.pauseLoops();
    audio.setActive(false);
    if (screen === 'driving') {
      screen = 'paused';
    }
  }

  function pause() {
    clearInput();
    audio.pauseLoops();
    if (screen === 'driving') {
      screen = 'paused';
      hudDirty = true;
    }
  }

  function resume() {
    if (mounted) audio.setActive(true);
    hudDirty = true;
  }

  function redrawHud() {
    const res = latestState.result;
    const persona = res ? pickArcadePersona(res) : null;
    const personaText = persona
      ? (opts.locale === 'en' ? persona.id : (PERSONA_ZH[persona.id] || '公路达人'))
      : '';
    const retryAvailable = !!res?.incidents?.length && !!officialSim.getReadonlyState().result;
    drawDetailHud(view.hudCtx, view.fontFamily, layoutRects, {
      screen,
      locale: opts.locale,
      sim: latestState,
      opts,
      pressed,
      mirrorsVisible: screen === 'driving' && cameraMode === 'chase',
      records,
      personaText,
      policeSiren,
      cameraMode,
      gapMeters,
      retryAvailable,
    });
    view.commitHud();
    hudDirty = false;
  }

  function handleTap(pt) {
    audio.unlock();
    const h = layoutRects.home;
    const d = layoutRects.driving;

    if (screen === 'home') {
      if (hitRect(pt.x, pt.y, h.topBgm)) {
        opts.bgm = !opts.bgm;
        audio.setBgmEnabled(opts.bgm);
        saveOpts();
        hudDirty = true;
        return;
      }
      if (hitRect(pt.x, pt.y, h.topLang)) {
        opts.locale = opts.locale === 'zh-CN' ? 'en' : 'zh-CN';
        saveOpts();
        hudDirty = true;
        return;
      }
      for (const vb of h.vehicleBtns) {
        if (hitRect(pt.x, pt.y, vb)) {
          opts.vehicle = vb.id;
          carView.setVehicle(vb.id);
          sim.startDemo(sim.seed, PLAYER_VEHICLES[vb.id]);
          saveOpts();
          hudDirty = true;
          return;
        }
      }
      if (hitRect(pt.x, pt.y, h.startBtn)) { startDrive(); return; }
      if (hitRect(pt.x, pt.y, h.homeNav.settings)) { returnScreen = 'home'; screen = 'settings'; hudDirty = true; return; }
      if (hitRect(pt.x, pt.y, h.homeNav.controls)) { returnScreen = 'home'; screen = 'controls'; hudDirty = true; return; }
      if (hitRect(pt.x, pt.y, h.homeNav.records)) { returnScreen = 'home'; screen = 'records'; hudDirty = true; return; }
      return;
    }

    if (screen === 'driving') {
      if (hitRect(pt.x, pt.y, d.btnPause)) { clearInput(); screen = 'paused'; audio.setBgmDucked(true); hudDirty = true; return; }
      if (hitRect(pt.x, pt.y, d.btnRecover)) { sim.recoverVehicle(); cameraRig.snapOrientation(); hudDirty = true; return; }
      if (opts.vehicle === 'police' && hitRect(pt.x, pt.y, d.btnSiren)) { policeSiren = !policeSiren; hudDirty = true; return; }
      if (hitRect(pt.x, pt.y, d.btnView)) {
        cameraMode = cameraMode === 'chase' ? 'cockpit' : 'chase';
        cameraRig.setMode(cameraMode);
        hudDirty = true;
        return;
      }
      if (opts.slowMode === 'manual' && hitRect(pt.x, pt.y, d.touchSlowmo)) {
        sim.activateSlowmo();
        hudDirty = true;
        return;
      }
      if (hitRect(pt.x, pt.y, d.touchItem)) {
        sim.useItem();
        hudDirty = true;
        return;
      }
      for (let i = 0; i < d.itemSlots.length; i++) {
        if (hitRect(pt.x, pt.y, d.itemSlots[i])) {
          sim.cycleItem(i);
          hudDirty = true;
          return;
        }
      }
      return;
    }

    if (screen === 'paused') {
      const b = layoutRects.pauseBtns;
      if (hitRect(pt.x, pt.y, b.resume)) { screen = 'driving'; audio.setBgmDucked(false); hudDirty = true; return; }
      if (hitRect(pt.x, pt.y, b.restart)) { startDrive(); return; }
      if (hitRect(pt.x, pt.y, b.settings)) { returnScreen = 'paused'; screen = 'settings'; hudDirty = true; return; }
      if (hitRect(pt.x, pt.y, b.lang)) { opts.locale = opts.locale === 'zh-CN' ? 'en' : 'zh-CN'; saveOpts(); hudDirty = true; return; }
      if (hitRect(pt.x, pt.y, b.bgm)) { opts.bgm = !opts.bgm; audio.setBgmEnabled(opts.bgm); saveOpts(); hudDirty = true; return; }
      if (hitRect(pt.x, pt.y, b.warning)) { opts.warning = !opts.warning; saveOpts(); hudDirty = true; return; }
      if (hitRect(pt.x, pt.y, b.home)) { backHome(); return; }
      return;
    }

    if (screen === 'settings') {
      const s = layoutRects.settingBtns;
      if (hitRect(pt.x, pt.y, s.warning)) { opts.warning = !opts.warning; saveOpts(); hudDirty = true; return; }
      if (hitRect(pt.x, pt.y, s.distanceHint)) { opts.distanceHint = !opts.distanceHint; saveOpts(); hudDirty = true; return; }
      if (hitRect(pt.x, pt.y, s.laneAssist)) { opts.laneAssist = !opts.laneAssist; saveOpts(); hudDirty = true; return; }
      if (hitRect(pt.x, pt.y, s.bgm)) { opts.bgm = !opts.bgm; audio.setBgmEnabled(opts.bgm); saveOpts(); hudDirty = true; return; }
      if (hitRect(pt.x, pt.y, s.slowMode)) {
        const order = ['manual', 'auto', 'off'];
        opts.slowMode = order[(order.indexOf(opts.slowMode) + 1) % order.length];
        sim.setSlowMode(opts.slowMode);
        saveOpts();
        hudDirty = true;
        return;
      }
      if (hitRect(pt.x, pt.y, s.back)) { screen = returnScreen; hudDirty = true; }
      return;
    }

    if (screen === 'controls' || screen === 'records') {
      if (hitRect(pt.x, pt.y, layoutRects.modalBack)) { screen = returnScreen; hudDirty = true; }
      return;
    }

    if (screen === 'result') {
      const b = layoutRects.resultBtns;
      const res = latestState.result;
      if (res?.incidents?.length && hitRect(pt.x, pt.y, b.retryIncident)) { retryLastIncident(); return; }
      if (hitRect(pt.x, pt.y, b.restart)) { startDrive(); return; }
      if (hitRect(pt.x, pt.y, b.home)) { backHome(); }
    }
  }

  function findDrivingControl(pt) {
    const d = layoutRects.driving;
    if (hitRect(pt.x, pt.y, d.touchLeft)) return 'left';
    if (hitRect(pt.x, pt.y, d.touchRight)) return 'right';
    if (hitRect(pt.x, pt.y, d.touchBrake)) return 'brake';
    if (hitRect(pt.x, pt.y, d.touchGas)) return 'throttle';
    return null;
  }

  function input(type, pt, event) {
    if (screen === 'driving') {
      if (type === 'pointerdown') {
        const ctrl = findDrivingControl(pt);
        if (ctrl) {
          audio.unlock();
          activePointers.set(event.pointerId, ctrl);
          syncPressedFromPointers();
          hudDirty = true;
          return;
        }
        handleTap(pt);
        return;
      }
      if (type === 'pointermove') {
        if (!activePointers.has(event.pointerId)) return;
        const cur = activePointers.get(event.pointerId);
        // 支持左手在左转/右转按键间直接滑动切换
        if (cur === 'left' || cur === 'right') {
          const d = layoutRects.driving;
          const next = hitRect(pt.x, pt.y, d.touchLeft) ? 'left' : (hitRect(pt.x, pt.y, d.touchRight) ? 'right' : cur);
          if (next !== cur) {
            activePointers.set(event.pointerId, next);
            syncPressedFromPointers();
            hudDirty = true;
          }
        }
        return;
      }
      if (type === 'pointerup' || type === 'pointercancel') {
        if (activePointers.has(event.pointerId)) {
          activePointers.delete(event.pointerId);
          syncPressedFromPointers();
          hudDirty = true;
        }
        return;
      }
      return;
    }

    if (type === 'pointerup') {
      handleTap(pt);
    }
  }

  function update(_time, dt) {
    const controls = {
      throttle: pressed.throttle ? 1 : 0,
      brake: pressed.brake ? 1 : 0,
      steer: (pressed.right ? 1 : 0) - (pressed.left ? 1 : 0),
      boost: false,
    };

    if (screen === 'driving' || screen === 'home') {
      if (screen === 'driving') sim.setInput(controls);
      latestState = sim.update(dt);
    }

    if (screen === 'driving' && latestState.result) {
      recordFinish(latestState.result);
      clearInput();
      screen = 'result';
      hudDirty = true;
    }

    // 同步 3D 场景与特效
    const st = latestState;
    const isHome = screen === 'home';
    carView.setVehicle(st.vehicle);
    carView.setCameraPerspective(cameraRig.inside, cameraRig.crossingRoof);
    carView.syncPose(
      st.prevPose,
      st.pose,
      st.alpha,
      st.distanceMeters,
      isHome ? st.realTime : st.simTime,
      false,
      isHome || policeSiren || st.policeAlert.status !== 'none',
    );
    carView.syncDamage(st.damage);

    const playerS = st.originOffsetZ - st.pose.position.z;
    const speedKmh = st.pose.speedKmh;
    const lane = Math.max(0, Math.min(2, Math.floor((st.pose.position.x - 1.25) / 3.75)));
    guides.position.set(1.25 + (lane + 0.5) * 3.75, 0, st.pose.position.z);
    guides.visible = opts.laneAssist && screen === 'driving';

    effects.count = 26;
    effects.update(st, 0);
    const { exposureBoost } = speedFx.update(
      dt,
      st,
      carView.root,
      'Q1',
      tunnelCover(playerS),
      screen === 'driving',
    );
    view.renderer.toneMappingExposure = Math.max(0.42, Math.min(1.9, 1.05 + exposureBoost));

    roadView.update(carView.root.position.z, st.originOffsetZ, speedKmh, screen === 'driving' ? st.distanceMeters : null);
    trafficView.update(
      st.traffic,
      st.originOffsetZ,
      st.alpha,
      playerS,
      st.cargo,
      325,
      isHome ? st.realTime : st.simTime,
      false,
      st.roadHazards,
    );
    combatView.update(st, false, screen === 'driving');
    lightCtrl.update(carView.root.position, tunnelCover(playerS), playerS, speedKmh);
    cameraRig.update(
      carView.root,
      view.camera,
      sim.spec,
      speedKmh,
      dt,
      isHome,
      undefined,
      false,
      !!st.pose.reversing,
    );
    effects.shake(view.camera);

    // 音频更新
    audio.update(st, opts.warning, controls.throttle, policeSiren, opts.locale);

    // 10 Hz 刷新驾驶 HUD（防止无谓重绘纹理）
    if (screen === 'driving') {
      hudTimer += dt;
      if (hudTimer >= 0.1) {
        hudTimer = 0;
        const gaps = st.traffic
          .filter((c) => c.direction === 1 && !c.smashed && Math.abs(c.x - st.pose.position.x) < 1.8 && c.s > playerS)
          .map((c) => Math.max(0, c.s - playerS - 4.5));
        gapMeters = gaps.length ? Math.min(...gaps) : null;
        hudDirty = true;
      }
    }

    if (hudDirty) redrawHud();
  }

  function renderExtra(viewW, viewH) {
    if (screen === 'driving' && cameraMode === 'chase') {
      mirrors.renderMirrors(carView.root, viewW, viewH);
    }
  }

  function dispose() {
    clearInput();
    audio.dispose();
    mirrors.dispose();
    speedFx.dispose();
    if (practiceSim) practiceSim.dispose();
    officialSim.dispose();
  }

  return {
    group,
    layout,
    mount,
    unmount,
    update,
    input,
    cancel: clearInput,
    pause,
    resume,
    renderExtra,
    dispose,
    getDebugState() {
      return {
        screen,
        vehicle: opts.vehicle,
        speedKmh: Math.round(latestState.pose.speedKmh),
        distanceMeters: Math.round(latestState.distanceMeters),
        damagePct: Math.round(latestState.damagePct),
        layoutRects,
      };
    },
  };
}
