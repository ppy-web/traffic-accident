/// <reference types="vite/client" />
import { DriveSession } from './app/DriveSession';
import {
  drivingProfile, garageModel, loadPaintMaterials, loadPaints, loadPlates, loadStickers, loadWheelStyles, savePaints, vehicleAssets, vehicleDetail,
  type GarageModel,
} from './app/Garage';
import { AudioEngine } from './platform/audio/AudioEngine';
import { TrafficView } from './render/views/TrafficView';
import './ui/styles/tokens.css';
import './ui/styles/hud.css';
import './ui/styles/screens.css';
import './ui/styles/review.css';

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Orientation, PerformanceMonitor, Viewer, type GLTFAsset } from '@xviewer.js/core';
import { saveResultPoster } from './platform/share/ResultPoster';
import { UIStore, type AppCommands } from './app/UIStore';
import { randomSeed } from './core/rng/SeededRandom';
import { Simulation, type GameMode, type ScenarioType } from './core/Simulation';
import { isPlayerVehicle, PLAYER_VEHICLES } from './core/PlayerVehicles';
import { AssetPipeline, vehicleAssetUrl, vehicleModelRequest } from './platform/assets/AssetPipeline';
import { VehicleAssetManager } from './platform/assets/VehicleAssetManager';
import { I18n } from './platform/i18n/I18n';
import { InputSystem } from './platform/input/InputSystem';
import { GamepadHaptics } from './platform/input/GamepadHaptics';
import { GamepadUiNavigator } from './platform/input/GamepadUiNavigator';
import { CameraRig } from './render/camera/CameraRig';
import {
  CameraRigComponent,
  InputComponent,
  MirrorComponent,
  PresenterComponent,
  SimulationComponent,
  SpeedPostComponent,
  type PipelineContext,
} from './render/components/PipelineComponents';
import { MirrorSystem } from './render/mirrors/MirrorSystem';
import { QUALITY_PRESETS, QualityManager } from './render/quality/QualityManager';
import { installColorGrading } from './render/effects/ColorGrading';
import { updateRoadCurveFrame } from './render/effects/RoadCurveShader';
import { CarView } from './render/views/CarView';
import { daylight, loadBillboards, loadLandscape } from './render/views/Landscape';
import { HighwayView } from './render/views/HighwayView';
import { installMissile } from './render/views/MissileMesh';
import { GameHud } from './ui/GameHud';
import { PerfOverlay } from './ui/PerfOverlay';

function parseSeedParam(raw: string | null): number | null {
  if (!raw) return null;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? (n >>> 0) : null;
}

function parseScenarioParam(raw: string | null): { scenario: ScenarioType | null; multiHazard: boolean } {
  if (!raw) return { scenario: null, multiHazard: false };
  const key = raw.trim().toLowerCase();
  if (key === 'a' || key === 'suddenbrake' || key === 'sudden_brake') return { scenario: 'suddenBrake', multiHazard: false };
  if (key === 'b' || key === 'cutin' || key === 'cut_in') return { scenario: 'cutIn', multiHazard: false };
  if (key === 'c' || key === 'fallingcargo' || key === 'falling_cargo') return { scenario: 'fallingCargo', multiHazard: false };
  if (key === 'd' || key === 'nail' || key === 'nailblowout' || key === 'nail_blowout') return { scenario: 'nailBlowout', multiHazard: false };
  if (key === 'f' || key === 'blockade' || key === 'slowblockade' || key === 'slow_blockade') return { scenario: 'slowBlockade', multiHazard: false };
  if (key === 'i' || key === 'tunnel' || key === 'tunnelaccident' || key === 'tunnel_accident') return { scenario: 'tunnelAccident', multiHazard: false };
  if (key === 'j' || key === 'reartruck' || key === 'rear_truck') return { scenario: 'rearTruck', multiHazard: false };
  if (key === 'k' || key === 'skid' || key === 'slippery' || key === 'slipperyskid' || key === 'slippery_skid') return { scenario: 'slipperySkid', multiHazard: false };
  if (key === 'l' || key === 'multi' || key === 'multihazard' || key === 'multi_hazard') return { scenario: null, multiHazard: true };
  if (key === 'm' || key === 'etrikeswerve' || key === 'etrike') return { scenario: 'etrikeSwerve', multiHazard: false };
  if (key === 'n' || key === 'ebikeweave' || key === 'ebike') return { scenario: 'ebikeWeave', multiHazard: false };
  if (key === 'o' || key === 'wrongway' || key === 'wrong_way') return { scenario: 'wrongWay', multiHazard: false };
  if (key === 'p' || key === 'reversingcar' || key === 'reversing') return { scenario: 'reversingCar', multiHazard: false };
  return { scenario: null, multiHazard: false };
}

function parseModeParam(raw: string | null): GameMode | null {
  if (!raw) return null;
  const key = raw.trim().toLowerCase();
  if (key === 'classic' || key === 'safety') return 'classic';
  if (key === 'arcade' || key === 'fun') return 'arcade';
  return null;
}

declare global {
  interface Window {
    __M0_DEBUG__?: {
      getSnapshot: () => UIStore['snapshot'];
      getSimulation: () => ReturnType<Simulation['getReadonlyState']>;
      getSeed: () => number;
      setSeed: (seed: number) => void;
      setForcedScenario: (scenario: ScenarioType | null) => void;
      setForcedMultiHazard: (enabled: boolean) => void;
      getOrderLog: () => string[];
      captureSnapshot: (id: string) => void;
      restoreSnapshot: (id?: string) => boolean;
      toggleView: () => void;
      toggleLanguage: () => void;
      toggleModelMode: () => void;
      recoverVehicle: () => void;
      setHorn: (active: boolean) => void;
      reset80: () => void;
      advanceForTest: (seconds: number, controls: { throttle: number; brake: number; steer: number }, untilIncident?: boolean) => void;
    };
  }
}

async function bootstrap(): Promise<void> {
  const params = new URLSearchParams(window.location.search);
  const fixedSeed = parseSeedParam(params.get('seed'));
  const { scenario: forcedScenario, multiHazard: forcedMultiHazard } = parseScenarioParam(params.get('scenario'));
  const urlMode = parseModeParam(params.get('mode'));
  const urlVehicle = params.get('vehicle');
  const perfEnabled = params.get('perf') === '1';
  const nextSeed = () => fixedSeed ?? randomSeed();
  const initialSeed = nextSeed();

  const uiStore = new UIStore();
  const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
  let motionOptIn = false;
  motionPreference.addEventListener('change', () => uiStore.patch({reducedMotion:motionOptIn || motionPreference.matches}));
  const paints = loadPaints();
  const i18n = new I18n();
  const assets = new AssetPipeline();
  const input = new InputSystem();
  const gamepadHaptics = new GamepadHaptics();
  const quality = new QualityManager();
  const cameraRig = new CameraRig();

  const audio = new AudioEngine();
  const session = new DriveSession(uiStore, input, cameraRig, audio, nextSeed);
  const perfOverlay = perfEnabled ? new PerfOverlay(uiStore,i18n,() => session.current?.seed ?? initialSeed) : null;
  let viewer: Viewer | null = null;
  let mirrorComponent: MirrorComponent;
  let mirrors: MirrorSystem | null = null;
  let slowModeCustom = false;
  try {
    const saved = JSON.parse(localStorage.getItem('cd_assists_v1') ?? '{}');
    motionOptIn = saved.reducedMotion === true;
    if (saved.vehicle === 'police' && paints['sedan-v1'] !== 'police') {
      paints['sedan-v1'] = 'police';
      savePaints(paints);
    }
    const bgm = saved.bgm !== false;
    const itemSfx = saved.itemSfx !== false;
    slowModeCustom = saved.slowModeCustom === true;
    const savedSlow = saved.slowMode;
    const slowMode = savedSlow === 'manual' || savedSlow === 'off'
      ? savedSlow
      : (savedSlow === 'auto' && slowModeCustom ? 'auto' : 'manual');
    const mirrorMode = saved.mirrorMode === 'always' || saved.mirrorMode === 'center' ? saved.mirrorMode : 'smart';
    audio.setBgmEnabled(bgm);
    audio.setItemSfxEnabled(itemSfx);
    uiStore.patch({
      warning: saved.warning !== false,
      distanceHint: saved.distanceHint === true,
      laneAssist: saved.laneAssist === true,
      garageHome: saved.garageHome === true,
      reducedMotion: motionOptIn || motionPreference.matches,
      bgm,
      itemSfx,
      vehicle: isPlayerVehicle(saved.vehicle) ? saved.vehicle : saved.vehicle === 'macaron' ? 'lumin' : 'sedan-v1',
      gameMode: urlMode ?? 'arcade',
      slowMode,
      mirrorMode,
    });
  } catch {
    if (urlMode) uiStore.patch({ gameMode: urlMode });
  }
  const requested = isPlayerVehicle(urlVehicle) ? urlVehicle : uiStore.snapshot.vehicle;
  const model = garageModel(requested);
  const selected = requested === 'police' ? requested : drivingProfile(model, paints[model]);
  uiStore.patch({
    paints, wheelStyles:loadWheelStyles(), plates: loadPlates(),
    paintMaterials: loadPaintMaterials(), stickers: loadStickers(),
    vehicle:selected, speedKmh:PLAYER_VEHICLES[selected].startSpeedKmh });
  const saveAssists = () => {
    try {
      const { warning, distanceHint, laneAssist, garageHome, bgm, itemSfx, gameMode, slowMode, mirrorMode } = uiStore.snapshot;
      localStorage.setItem('cd_assists_v1', JSON.stringify({
        warning, distanceHint, laneAssist, garageHome, reducedMotion:motionOptIn, bgm, itemSfx, gameMode, slowMode, slowModeCustom, mirrorMode,
        vehicle: garageModel(session.preferredVehicle),
      }));
    } catch { /* storage is optional */ }
  };
  let vehicleManager: VehicleAssetManager | null = null;
  const commands: AppCommands = {
    garageSound: cue => audio.garage(cue, uiStore.snapshot.garage?.vehicle),
    captureGaragePhoto: () => mirrorComponent.captureGaragePhoto(),
    retryVehicleLoad: () => { void vehicleManager?.retryCurrent({ cockpit: true }); },
    retryBoot: () => window.location.reload(),
    startDrive: session.start,
    backHome: session.home,
    endDrive: session.end,
    restart: session.restart,
    savePoster: async () => {
      const { result } = uiStore.snapshot;
      if (!result || result.score === null) throw Error('No scored result');
      const run = { day: session.driveDay, seed: session.current.seed };
      await saveResultPoster(mirrorComponent.captureCar(), result, run, i18n);
    },
    startReplay: session.startReplay,
    saveReplay: session.saveReplay,
    playClip: session.playClip,
    exitReplay: session.exitReplay,
    toggleReplay: session.toggleReplay,
    seekReplay: session.seekReplay,
    setReplayRate: session.setReplayRate,
    skipHighlight: session.skipHighlight,
    retryIncident: session.retry,
    exitPractice: session.exitPractice,
    toggleView: session.toggleView,
    togglePause: session.togglePause,
    toggleLanguage: () => i18n.toggle(),
    setAssist: (key, value) => {
      if (key === 'bgm') session.setBgm(value);
      else if (key === 'itemSfx') session.setItemSfx(value);
      else if (key === 'reducedMotion') {
        motionOptIn = value;
        uiStore.patch({reducedMotion:value || motionPreference.matches});
      } else uiStore.patch({ [key]: value });
      saveAssists();
    },
    setGameMode: mode => {
      session.setGameMode(mode);
      saveAssists();
    },
    setVehicle: vehicle => {
      session.setVehicle(vehicle);
      saveAssists();
    },
    setSlowMode: value => {
      slowModeCustom = true;
      session.setSlowMode(value);
      uiStore.patch({ slowMode: value });
      saveAssists();
    },
    setMirrorMode: value => {
      uiStore.patch({ mirrorMode: value });
      saveAssists();
    },
    slowmo: () => {
      const s = uiStore.snapshot;
      if (!s.paused && !s.result && s.slowMode === 'manual') session.current?.activateSlowmo();
    },
    recoverVehicle: session.recover,
    toggleSiren: session.toggleSiren,
    useItem: () => input.triggerAction('useItem'),
    selectItem: slot => {
      const s = uiStore.snapshot;
      if (!s.home && !s.paused && !s.result) session.current.cycleItem(slot);
    },
    setTouchButton: (button, pressed) => {
      input.setTouchButton(button, pressed);
    },
    setTouchSteer: (value) => {
      input.setTouchSteer(value);
    },
  };

  const hud = new GameHud(uiStore, i18n, commands);
  const toggleBgm = () => commands.setAssist('bgm', !uiStore.snapshot.bgm);
  const toggleSfx = () => commands.setAssist('itemSfx', !uiStore.snapshot.itemSfx);
  const gamepadNav = new GamepadUiNavigator({
    startDrive: commands.startDrive,
    togglePause: commands.togglePause,
    endDrive: commands.endDrive,
    skipHighlight: commands.skipHighlight,
    exitReplay: commands.exitReplay,
    toggleReplay: commands.toggleReplay,
    exitPractice: commands.exitPractice,
    backHome: commands.backHome,
    restart: commands.restart,
    toggleView: commands.toggleView,
    toggleLanguage: commands.toggleLanguage,
    toggleBgm,
    toggleSfx,
    feedback: kind => audio.feedback(kind),
    startReplay: commands.startReplay,
    openTimeline: () => hud.openTimeline(),
    openMenuPanel: panel => hud.openMenuPanel(panel),
    isHome: () => uiStore.snapshot.home,
    suppressHeld: () => input.suppressHeldGamepad(),
    onScreenChange: screen => hud.setGamepadScreen(screen),
  });

  try {
    // 1. 加载站内双语词条与资源清单（关键模块，缺失则阻断并显示重试页）
    uiStore.patch({ loadingProgress: 0.15, loadingStatus: 'loadingTitle' });
    await i18n.loadAll('./locales');
    i18n.applyToDom();
    i18n.onChange(() => audio.ensureLocale(i18n.current === 'en' ? 'en' : 'zh'));
    uiStore.patch({ loadingStatus: 'manifest' });
    await assets.loadManifest('./assets/manifest.json');
    const landscape = loadLandscape(id => assets.getEntry(id)?.path);

    // 2. 动态加载并初始化 Rapier 物理世界，避免首帧加载进度条被 4 MB WASM 阻塞
    uiStore.patch({ loadingProgress: 0.4, loadingStatus: 'loadStep3' });
    const { RapierAdapter } = await import('./core/physics/RapierAdapter');
    const activeSim = new Simulation(new RapierAdapter(), PLAYER_VEHICLES[uiStore.snapshot.vehicle], {
      seed: initialSeed,
      forcedScenario,
      forcedMultiHazard,
      mode: uiStore.snapshot.gameMode,
    });
    activeSim.slowMode = uiStore.snapshot.slowMode;
    session.attach(activeSim, () => new RapierAdapter());
    await activeSim.init();
    activeSim.startDemo(initialSeed);

    // 3. 初始化 xviewer.js（显式锁定站内 Draco / Basis 解码器路径，Orientation.AUTO 不强制旋转）
    uiStore.patch({ loadingProgress: 0.62, loadingStatus: 'loadStep2' });
    // 车内仪表与道路贴图也需要 Canvas。初始化失败时沿用双语重试界面。
    const maps = await landscape;
    const roadView = new HighwayView(maps);
    const carView = new CarView(maps['roadside-trees'],roadView.light);
    const trafficView = new TrafficView();
    const canvas = document.getElementById('canvas') as HTMLCanvasElement;
    // WebGL 上下文创建后不能切换 MSAA。小屏按最高档的像素数估算，限制平板显存开销。
    const maxPixels = window.innerWidth * window.innerHeight *
      Math.min(window.devicePixelRatio || 1,QUALITY_PRESETS.Q3.maxDpr) ** 2;
    installColorGrading();
    viewer = new Viewer({
      canvas,
      orientation: Orientation.AUTO,
      maxDPR: quality.preset.maxDpr,
      shadows: quality.preset.shadowsEnabled,
      antialias: !quality.isMobile || maxPixels <= 1920*1080,
      powerPreference: 'high-performance',
      colorSpace: THREE.SRGBColorSpace,
      toneMapping: THREE.CustomToneMapping,
      toneMappingExposure: 1.05,
      dracoPath: './vendor/draco/',
      basisPath: './vendor/basis/',
      resolveURL: (url) => new URL(url, document.baseURI).href,
      camera: {
        fov: 58,
        near: 0.15,
        far: quality.preset.farClip,
      },
    });

    viewer.renderer.shadowMap.type = THREE.PCFShadowMap;
    viewer.camera.layers.enable(3);

    // 4. 日间光照与相机方向一致的天空、环境反射
    const light = daylight(viewer.scene,viewer.renderer,maps,roadView.light);
    const sunLight = light.sun;

    // 与车模并行异步加载。大图提前上传，避免在高速驶近首块广告牌时阻塞绘制。
    const readyViewer = viewer;
    const missileUrl = assets.getEntry('impact')?.path ?? './assets/models/impact.glb';
    void readyViewer.resources.load<GLTFAsset>(vehicleModelRequest(missileUrl))
      .then(asset => installMissile(asset.scene))
      .catch(error => console.warn('[Impact] Using procedural mesh', error));
    void loadBillboards(id => assets.getEntry(id)?.path).then(list => {
      if (viewer !== readyViewer || !list.length) return;
      for (const map of list) readyViewer.renderer.initTexture(map);
      roadView.setBillboards(list);
    });

    // 5. 按需加载当前车型与车流（G2.2–G2.4：不预拉未选中车型，支持多精度切换与 LRU 淘汰）
    uiStore.patch({ loadingProgress: 0.82, loadingStatus: 'loadStep1' });
    const truckEntry = assets.getEntry(quality.isMobile ? 'traffic-truck-mobile' : 'traffic-truck');
    const gltfLoader = new GLTFLoader();
    gltfLoader.setDRACOLoader(viewer.resources.dracoLoader);
    const loadEvictableGlb = (url: string): Promise<THREE.Group> =>
      gltfLoader.loadAsync(new URL(vehicleAssetUrl(url), document.baseURI).href).then(gltf => gltf.scene);
    let koiPromise: Promise<THREE.Texture | undefined> | null = null;
    const loadV800Koi = () => {
      if (!koiPromise) {
        const v800KoiUrl = assets.getEntry(vehicleAssets.v800.lampMap!)?.path ?? './assets/textures/v800-koi.webp';
        koiPromise = new THREE.TextureLoader().loadAsync(v800KoiUrl).catch(() => {
          koiPromise = null;
          return undefined;
        });
      }
      return koiPromise;
    };
    vehicleManager = new VehicleAssetManager({
      maxCached: 3,
      loadBody: async (id, detail, assetId) => {
        const url = assets.getEntry(assetId)?.path ??
          (detail === 'standard' ? PLAYER_VEHICLES[id].modelUrl : './assets/models/' + assetId + '.glb');
        try {
          const scene = await loadEvictableGlb(url);
          if (id === 'sedan-v1') {
            const holder = carView.installSedanModel(scene, detail);
            roadView.light.reflect(holder);
            await readyViewer.compiler.add(holder);
          } else {
            const extraMap = id === 'v800' ? await loadV800Koi() : undefined;
            const body = carView.installBlenderBody(id, scene, detail, extraMap);
            roadView.light.reflect(body.root);
            await readyViewer.compiler.add(body.root);
          }
          return true;
        } catch (error) {
          console.warn('[CarView] 车模按需加载失败，保留备用外观。', id, detail, error);
          return false;
        }
      },
      loadCockpit: async (id, assetId) => {
        if (id === 'sedan-v1') return true;
        const url = assets.getEntry(assetId)?.path;
        if (!url) return false;
        try {
          const scene = await loadEvictableGlb(url);
          const thumb = id === 'su7' ? vehicleAssetUrl(vehicleAssets.su7.thumbnail) : undefined;
          const cockpit = carView.installBlenderCockpit(id, scene, thumb);
          await readyViewer.compiler.add(cockpit.root);
          return true;
        } catch (error) {
          console.warn('[CarView] 座舱按需加载失败，保留通用座舱。', id, error);
          return false;
        }
      },
      hasBody: (id, detail) => carView.hasVehicleBody(id, detail),
      hasCockpit: id => carView.hasCockpit(id),
      evictVehicle: id => {
        if (id === 'v800') koiPromise = null;
        carView.evictVehicle(id, true);
      },
      evictDetail: (id, detail) => carView.evictDetail(id, detail, true),
      onNotice: vehicleLoad => {
        const cur = uiStore.snapshot.vehicleLoad;
        if (cur?.vehicle === vehicleLoad?.vehicle && cur?.status === vehicleLoad?.status) return;
        uiStore.patch({ vehicleLoad });
      },
    });
    const initialModel = garageModel(uiStore.snapshot.vehicle);
    const initialDetail = vehicleDetail(quality.isMobile, quality.preset.tier);
    carView.setDetail(initialDetail === 'light');
    vehicleManager.setPinned([initialModel]);
    const [, trafficLoaded, initialVehicleLoaded] = await Promise.all([
      carView.loadFrog(viewer, assets.getEntry('milk-frog')?.path ?? './assets/models/milk-frog.glb'),
      trafficView.models.load(viewer, truckEntry?.path ?? './assets/models/traffic-truck-mobile.glb',
        assets.getEntry('traffic-sedan')?.path ?? './assets/models/traffic-sedan.glb', roadView.light),
      vehicleManager.select(initialModel, initialDetail, { cockpit: true }),
    ]);
    carView.setVehicle(uiStore.snapshot.vehicle);
    uiStore.patch({
      glbLoaded: initialVehicleLoaded && trafficLoaded,
      modelMode: carView.currentMode,
    });

    // 监听首页切车、车库浏览与出库事件，触发按需加载与出库释放。
    let lastDriveModel = initialModel;
    let lastGarageModel: GarageModel | undefined = uiStore.snapshot.garage?.vehicle;
    let wasInGarage = !!uiStore.snapshot.garage;
    uiStore.subscribe(s => {
      if (!vehicleManager) return;
      const driveModel = garageModel(s.vehicle);
      const previewModel = s.garage?.vehicle;
      const inGarage = !!s.garage;
      const detail = vehicleDetail(quality.isMobile, quality.preset.tier);
      const leaving = wasInGarage && !inGarage;
      wasInGarage = inGarage;
      if (driveModel !== lastDriveModel || previewModel !== lastGarageModel) {
        lastDriveModel = driveModel;
        lastGarageModel = previewModel;
        vehicleManager.setPinned(previewModel ? [driveModel, previewModel] : [driveModel]);
        void vehicleManager.select(previewModel ?? driveModel, detail, { cockpit: true });
      }
      if (leaving) {
        vehicleManager.releaseExtras(driveModel, detail);
      }
    });

    // 6. 装配三面实时后视镜与画质联动
    mirrors = new MirrorSystem(viewer, quality.preset);
    carView.mirrorFeed = mirrors.cabinFeed;
    mirrors.bindSlots(hud.getMirrorElements());
    quality.onChange((preset) => {
      mirrors?.applyQuality(preset);
      roadView.detail = preset.sceneryDetail;
      light.backdrop.setLowDetail(preset.tier === 'Q0');
      light.sunFlare.enabled = preset.tier === 'Q3' || preset.tier === 'Q2';
      trafficView.models.detailRange = preset.trafficModelRange;
      trafficView.setShadowsEnabled(preset.tier === 'Q3' || preset.tier === 'Q2');
      const nextDetail = vehicleDetail(quality.isMobile, preset.tier);
      carView.setDetail(nextDetail === 'light');
      const s = uiStore.snapshot;
      const targetModel = s.garage?.vehicle ?? garageModel(s.vehicle);
      if (nextDetail !== vehicleManager?.activeSelection?.detail) {
        void vehicleManager?.select(targetModel, nextDetail, { cockpit: true });
      }
      sunLight.shadow.intensity = preset.shadowsEnabled ? 1 : 0;
      if (sunLight.shadow.mapSize.x !== preset.shadowSize) {
        sunLight.shadow.map?.dispose();
        sunLight.shadow.map = null;
        sunLight.shadow.mapSize.set(preset.shadowSize,preset.shadowSize);
      }
      if (viewer?.camera instanceof THREE.PerspectiveCamera) {
        viewer.camera.far = preset.farClip;
        viewer.camera.updateProjectionMatrix();
      }
    });

    quality.applyToViewer(viewer);
    roadView.light.reflect(carView.root);
    roadView.light.reflect(trafficView.root);
    viewer.scene.add(trafficView.root);

    // 7. 对齐首帧姿态并按 architecture.md §3.2 的固定顺序挂载 xviewer 组件
    const initialState = activeSim.getReadonlyState();
    viewer.scene.add(carView.root);
    carView.syncPose(initialState.prevPose, initialState.pose, 1);
    if (viewer.camera instanceof THREE.PerspectiveCamera) {
      cameraRig.snap(carView.root, viewer.camera, activeSim.spec);
    }
    viewer.scene.add(roadView.root);
    updateRoadCurveFrame(carView.root.position.z, 0, true);
    roadView.prepare(carView.root.position.z);
    // compile 只遍历表面材质。把路段一起放进预热绘制，覆盖树冠的自定义深度材质。
    trafficView.models.warm(viewer.renderer, () => carView.warmCockpit(readyViewer));

    input.attach(window);
    gamepadNav.attach(window);
    let wasGamepadConnected = false;
    input.onGamepadChange((connected, pad) => {
      document.documentElement.classList.toggle('has-gamepad', connected);
      hud.setGamepadConnected(connected, pad?.id ?? '');
      if (connected) {
        gamepadNav.setInputMode('gamepad');
        if (!wasGamepadConnected) hud.showGamepadToast(true, pad?.id ?? '');
      } else {
        if (wasGamepadConnected) hud.showGamepadToast(false, '');
        gamepadNav.setInputMode('keyboard');
        gamepadHaptics.stop();
      }
      wasGamepadConnected = connected;
    });
    window.addEventListener('blur', () => gamepadHaptics.stop());
    // 任意首次交互即解锁 Web Audio 以便首页也能平滑响起全局背景音乐，M 键随时静音/恢复
    const unlockAudio = () => {
      if (uiStore.snapshot.bgm || uiStore.snapshot.itemSfx) {
        session.unlockAudio();
        audio.setBgmContext({ ducked: uiStore.snapshot.home || uiStore.snapshot.paused });
      }
    };
    let audioHintShown = false;
    const unlockFromPad = () => {
      unlockAudio();
      if (!audioHintShown && audio.waitingForGesture && !navigator.userActivation?.hasBeenActive) {
        hud.showGamepadToast(true,'',true);
        audioHintShown = true;
      }
    };
    const unlockOnce = () => {
      unlockAudio();
      if (audioHintShown) document.getElementById('gamepad-toast')!.hidden = true;
      window.removeEventListener('pointerdown', unlockOnce);
      window.removeEventListener('keydown', unlockOnce);
    };
    window.addEventListener('pointerdown', unlockOnce, { passive: true });
    window.addEventListener('keydown', unlockOnce, { passive: true });
    window.addEventListener('keydown', e => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === 'KeyM') commands.setAssist('bgm', !uiStore.snapshot.bgm);
      else if (e.code === 'KeyN') toggleSfx();
    });
    window.addEventListener('click', event => {
      const button = event.target instanceof Element ? event.target.closest('button') : null;
      if (!button || !button.closest('#home, #menu, #garage, #pause-overlay, #result-overlay, #replay-bar, #timeline')) return;
      if (button.matches('[data-paint],[data-car],#btn-garage,#btn-result-garage,#garage-repair,#garage-wash,#garage-poke')) return;
      const back = button.matches('#btn-close,#btn-close-timeline,#garage-back,#btn-home,#btn-result-home,#btn-result-details[aria-expanded=false]');
      audio.feedback(back ? 'back' : 'click');
    });
    window.addEventListener('pagehide', session.saveTrip);
    document.addEventListener('visibilitychange', () => {
      session.onVisibilityChange(document.hidden);
      if (!document.hidden) return;
      gamepadHaptics.stop();
      input.clear();
      const s = uiStore.snapshot;
      if (s.replay && s.replayPlaying) commands.toggleReplay();
      if (!s.home && !s.paused && !s.result) commands.togglePause();
    });

    const ctx: PipelineContext = {
      trafficLoaded,
      input,
      gamepadNav,
      gamepadHaptics,
      session,
      get sim() { return session.current; },
      carView,
      roadView,
      trafficView,
      cameraRig,
      mirrors,
      quality,
      uiStore,
      i18n,
      updateLighting: (s, speedKmh, exposureBoost, weather, time, showroom, seed = session.current.seed) => {
        const cover = showroom ? 0 : roadView.shelterAt(s);
        const maxFar = Math.min(quality.preset.farClip * 0.85, 460);
        light.update(carView.root.position, cover, s, speedKmh, maxFar, weather, time, uiStore.snapshot.reducedMotion, showroom, viewer?.camera, seed);
        if (viewer) viewer.renderer.toneMappingExposure = Math.max(0.32, Math.min(2.15, 1.05 + exposureBoost));
        carView.setReflections(cover,s,quality.preset.tier!=='Q0',uiStore.snapshot.reducedMotion,showroom);
      },
      latestInput: {
        controls: { throttle: 0, brake: 0, steer: 0 },
        horn: false,
        actions: { switchView: false, pause: false, slowmo: false, recover: false, siren: false, bgm: false, useItem: false, cycleItem: false },
      },
      latestSimState: initialState,
      executionOrderLog: [],
      onToggleView: commands.toggleView,
      onTogglePause: commands.togglePause,
      onSlowmo: commands.slowmo,
      onRecover: commands.recoverVehicle,
      onToggleSiren: commands.toggleSiren,
      onToggleBgm: toggleBgm,
      onEmptyItem: () => audio.feedback('empty'),
      onGarageCue: commands.garageSound,
      // 手柄在部分浏览器不一定被视为音频手势，因此不提前移除指针/键盘解锁监听。
      onGamepadActivity: unlockFromPad,
      onControlsSample: (steer, throttle, brake, boost) => hud.updateLiveControls(steer, throttle, brake, boost),
    };

    viewer.add(new InputComponent(ctx));
    viewer.add(new SimulationComponent(ctx));
    const presenter = new PresenterComponent(ctx);
    mirrorComponent = new MirrorComponent(ctx);
    mirrorComponent.prepare(viewer.scene,viewer.renderer);
    presenter.prepare(viewer.scene,viewer.renderer);
    viewer.add(presenter);
    viewer.add(new CameraRigComponent(ctx));
    viewer.add(new SpeedPostComponent(ctx));
    viewer.add(mirrorComponent);
    const adjustQuality = (direction: -1 | 1) => {
      const screen = uiStore.snapshot;
      if (!viewer || screen.paused || screen.result || screen.loading || document.hidden) return;
      if (quality.observe(direction)) quality.applyToViewer(viewer);
    };
    viewer.add(
      new PerformanceMonitor({
        bounds: quality.targetBounds,
        iterations: 8,
        ms: 300,
        onDecline: () => adjustQuality(-1),
        onIncline: () => adjustQuality(1),
      }),
    );

    if (import.meta.env.MODE === 'benchmark') {
      const { installBenchmark } = await import('../tests/e2e/benchmarkDriver');
      installBenchmark(ctx, viewer);
    }
    mirrors.prepare(carView.root);
    viewer.start();
    perfOverlay?.setBootMs(performance.now());
    uiStore.patch({ loading: false, loadingProgress: 1, loadingStatus: 'loadReady' });

    // 暴露轻量调试句柄供自动化验收检查组件执行顺序、快照与画质指标
    if (import.meta.env.DEV) window.__M0_DEBUG__ = {
      getSimulation: () => session.current.getReadonlyState(),
      getSeed: () => activeSim.seed,
      setSeed: (seed: number) => activeSim.setSeed(seed),
      setForcedScenario: (scenario: ScenarioType | null) => activeSim.setForcedScenario(scenario),
      setForcedMultiHazard: (enabled: boolean) => activeSim.setForcedMultiHazard(enabled),
      getSnapshot: () => uiStore.snapshot,
      getOrderLog: () => [...ctx.executionOrderLog],
      captureSnapshot: (id: string) => activeSim.captureIncidentSnapshot(id),
      restoreSnapshot: (id?: string) => {
        if (uiStore.snapshot.home || !activeSim.restoreIncidentSnapshot(id)) return false;
        input.clear();
        activeSim.clock.timeScale = uiStore.snapshot.paused ? 0 : 1;
        return true;
      },
      toggleView: commands.toggleView,
      recoverVehicle: commands.recoverVehicle,
      setHorn: (active: boolean) => input.setTouchButton('horn', active),
      toggleLanguage: commands.toggleLanguage,
      toggleModelMode: () => {
        carView.setMode(carView.currentMode === 'glb' ? 'fallback' : 'glb');
        carView.setCameraPerspective(cameraRig.currentMode === 'cockpit');
        uiStore.patch({ modelMode: carView.currentMode });
      },
      advanceForTest: (seconds, controls, untilIncident = false) => {
        const activeSim = session.current;
        activeSim.setInput(controls);
        for (let i = 0; i < seconds * 60; i++) {
          activeSim.update(1 / 60);
          if (activeSim.getReadonlyState().result || (untilIncident && activeSim.getReadonlyState().incident)) break;
        }
      },
      reset80: () => {
        commands.backHome();
        commands.startDrive();
      },
    };
  } catch (err) {
    console.error('[Boot Error]', err);
    uiStore.patch({
      loading: false,
      errorModule: i18n.t(uiStore.snapshot.loadingStatus),
    });
  }
}

void bootstrap();

if (
  import.meta.env.PROD &&
  'serviceWorker' in navigator &&
  (window.location.protocol === 'https:' ||
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1')
) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
  });
}
