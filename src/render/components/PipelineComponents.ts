import type { TrafficView } from '../views/TrafficView';
import { WeatherFx } from '../effects/WeatherFx';
import { NightLights } from '../effects/NightLights';
import { CombatView } from '../views/CombatView';
import * as THREE from 'three';
import { Component } from '@xviewer.js/core';
import type { UIStore } from '../../app/UIStore';
import { drivingProfile, finishColors, garageModel, inResultGarage, type GaragePreview } from '../../app/Garage';
import { applyScars, cleanCar, damagePercent, jobProgress, serviceCar } from '../../app/VehicleCare';
import { vehicleProgress } from '../../app/VehicleJournal';
import { vehicles } from '../../platform/i18n/VehicleNames';
import { suspensionLoad } from '../../app/DriverControls';
import { wheelCenter } from '../../core/PlayerVehicles';
import type { VehiclePose } from '../../core/types';
import type { DriveSession } from '../../app/DriveSession';
import { setNeutralGrading } from '../effects/ColorGrading';
import { CollisionEffects } from '../effects/CollisionEffects';
import { WreckTrail } from '../effects/WreckTrail';
import { damageLoad } from '../../core/model';
import { SpeedFx } from '../effects/SpeedFx';
import { Showroom } from '../views/Showroom';
import { exitCoast } from '../views/ExitRamp';
import { vehicleLength } from '../../core/traffic/TrafficSystem';
import { HIGHWAY_SPEC } from '../../core/world/HighwayConfig';
import type { Simulation, SimReadonlyState } from '../../core/Simulation';
import type { InputSystem, UnifiedInputFrame } from '../../platform/input/InputSystem';
import type { GamepadHaptics } from '../../platform/input/GamepadHaptics';
import type { GamepadUiNavigator } from '../../platform/input/GamepadUiNavigator';
import type { I18n } from '../../platform/i18n/I18n';
import { nearestPit } from '../../core/world/PitStopTimeline';
import { roadBankAt, roadCurvatureAt, roadGradeAt, tunnelThemeAt } from '../../core/world/RoadCurve';
import { nextExit } from '../../core/world/StageTimeline';
import { weatherAt, type Weather } from '../../core/world/WeatherTimeline';
import { applyRoadCurveToMaterial, sampleRoadCurveAtWorldZ, updateRoadCurveFrame } from '../effects/RoadCurveShader';
import type { CameraRig } from '../camera/CameraRig';
import type { MirrorSystem } from '../mirrors/MirrorSystem';
import type { QualityManager } from '../quality/QualityManager';
import type { CarView } from '../views/CarView';
import type { HighwayView } from '../views/HighwayView';

export interface PipelineContext {
  input: InputSystem;
  gamepadNav?: GamepadUiNavigator;
  gamepadHaptics?: GamepadHaptics;
  sim: Simulation;
  carView: CarView;
  trafficLoaded: boolean;
  roadView: HighwayView;
  trafficView: TrafficView;
  cameraRig: CameraRig;
  mirrors: MirrorSystem;
  quality: QualityManager;
  uiStore: UIStore;
  i18n?: I18n;
  updateLighting: (s: number, speedKmh: number, exposureBoost: number, weather: Weather, time: number, showroom: boolean, seed?: number) => void;
  latestInput: UnifiedInputFrame;
  latestSimState: SimReadonlyState;
  executionOrderLog: string[];
  onToggleView: () => void;
  onTogglePause: () => void;
  onSlowmo: () => void;
  onRecover: () => void;
  onToggleSiren: () => void;
  onToggleBgm?: () => void;
  onEmptyItem?: () => void;
  onGarageCue?: (kind?: import('../../app/VehicleCare').GarageCue) => void;
  showroomOpaque?: boolean;
  onGamepadActivity?: () => void;
  onControlsSample?: (steer: number, throttle: number, brake: number, boost: boolean) => void;
  session: DriveSession;
  effects?: CollisionEffects;
  speedFx?: SpeedFx;
}

/**
 * 1. 输入采样组件（order = 0）
 */
export class InputComponent extends Component {
  order = 0;
  private readonly ctx: PipelineContext;
  private menuDialog: HTMLDialogElement | null = null;
  private timelineDialog: HTMLDialogElement | null = null;
  private padActive = false;

  constructor(ctx: PipelineContext) {
    super();
    this.ctx = ctx;
  }

  update(dt: number): void {
    if (this.ctx.executionOrderLog.length < 10) {
      this.ctx.executionOrderLog.push('Input(0)');
    }
    const s = this.ctx.uiStore.snapshot;
    if (!this.menuDialog) this.menuDialog = document.getElementById('menu') as HTMLDialogElement | null;
    if (!this.timelineDialog) this.timelineDialog = document.getElementById('timeline') as HTMLDialogElement | null;
    const dialogOpen = Boolean(this.menuDialog?.open || this.timelineDialog?.open);
    const uiActive = s.home || s.paused || !!s.result || s.highlight || s.replay || !!s.errorModule || dialogOpen;
    const frame = this.ctx.input.sample({ uiActive });
    this.ctx.latestInput = frame;

    const nav = this.ctx.input.latestGamepadNav;
    if (nav.anyActivity && document.documentElement.dataset.inputSource !== 'gamepad') {
      document.documentElement.dataset.inputSource = 'gamepad';
    }
    if (nav.anyActivity && !this.padActive) this.ctx.onGamepadActivity?.();
    this.padActive = nav.anyActivity;
    this.ctx.gamepadNav?.update(nav, uiActive, dt);

    if (frame.actions.switchView) {
      this.ctx.onToggleView();
    }
    if (frame.actions.cycleItem) this.ctx.sim.cycleItem();
    if (frame.actions.useItem) {
      const combat = this.ctx.latestSimState.combat;
      if (combat && !combat.slots[combat.selected]) this.ctx.onEmptyItem?.();
      this.ctx.sim.useItem();
    }
    if (frame.actions.slowmo) this.ctx.onSlowmo();
    if (frame.actions.recover) this.ctx.onRecover();
    if (frame.actions.siren) this.ctx.onToggleSiren();
    if (frame.actions.bgm) this.ctx.onToggleBgm?.();
    if (frame.actions.pause) {
      this.ctx.onTogglePause();
    }
  }
}

/**
 * 2. 模拟步进组件（order = 10）
 */
export class SimulationComponent extends Component {
  order = 10;
  private readonly ctx: PipelineContext;

  constructor(ctx: PipelineContext) {
    super();
    this.ctx = ctx;
  }

  update(dt: number): void {
    if (this.ctx.executionOrderLog.length < 10) {
      this.ctx.executionOrderLog.push('Simulation(10)');
    }
    if (!this.ctx.uiStore.snapshot.paused && !this.ctx.uiStore.snapshot.result) this.ctx.sim.setInput({
      ...this.ctx.latestInput.controls, sirenActive: this.ctx.uiStore.snapshot.policeSiren,
    });
    const activeHorn = !this.ctx.uiStore.snapshot.home && !this.ctx.uiStore.snapshot.paused &&
      !this.ctx.uiStore.snapshot.result && !this.ctx.uiStore.snapshot.replay &&
      !this.ctx.uiStore.snapshot.highlight && this.ctx.latestInput.horn;
    this.ctx.latestSimState = this.ctx.session.update(
      dt,
      this.ctx.latestInput.controls.throttle,
      activeHorn,
      this.ctx.latestInput.controls.brake,
    );
    const snap = this.ctx.uiStore.snapshot;
    const activeDrive = !snap.home && !snap.paused && !snap.result && !snap.highlight && !snap.replay;
    this.ctx.gamepadHaptics?.update(
      this.ctx.input.activeGamepad,
      this.ctx.latestSimState,
      activeDrive,
      snap.reducedMotion,
      performance.now(),
      this.ctx.latestInput.controls,
    );
  }
}

/**
 * 3. 视图同步组件（order = 30）：只读状态源 -> 插值写入 Three 对象
 */
export class PresenterComponent extends Component {
  order = 30;
  private readonly ctx: PipelineContext;
  private hudTimer = 0;
  private leftMirrorHold = 0;
  private rightMirrorHold = 0;
  private readonly pristine = cleanCar();
  private readonly appearance = cleanCar();
  private parked?: { preview?: GaragePreview; vehicle: SimReadonlyState['vehicle']; pose: VehiclePose };
  private readonly guides = new THREE.Group();
  private readonly combat = new CombatView();
  private readonly targetClip = new THREE.Vector4();
  private readonly targetCurve = { dx: 0, dy: 0, yaw: 0, pitch: 0, bank: 0 };
  private readonly weatherFx = new WeatherFx();
  private readonly lights = new NightLights();
  private readonly effects = new CollisionEffects();
  private readonly wreckTrail = new WreckTrail();
  private readonly speedFx = new SpeedFx();

  constructor(ctx: PipelineContext) {
    super();
    this.ctx = ctx;
  }

  /** 在首帧前挂载，夜间粒子、挡风玻璃和灯光随场景一起编译。 */
  prepare(scene: THREE.Scene,renderer: THREE.WebGLRenderer): void {
    this.speedFx.prepare(renderer);
    for (const side of [-1, 1]) {
      const mat = applyRoadCurveToMaterial(new THREE.MeshBasicMaterial({
        color: 0x70d7ff, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide,
      }));
      const line = new THREE.Mesh(new THREE.PlaneGeometry(0.10, 45, 1, 14), mat);
      line.rotation.x = -Math.PI / 2;
      line.position.set(side * HIGHWAY_SPEC.laneWidth / 2, 0.035, -23);
      line.frustumCulled = false;
      line.layers.set(3);
      this.guides.add(line);
    }
    this.ctx.carView.root.add(this.weatherFx.windshield);
    // 第一次碰撞才写入实例颜色的碎片也要预编译 USE_INSTANCING_COLOR 变体。
    for (const mesh of this.effects.root.children) {
      if (mesh instanceof THREE.InstancedMesh && mesh.material instanceof THREE.MeshStandardMaterial &&
          !mesh.instanceColor) mesh.setColorAt(0,new THREE.Color());
    }
    this.weatherFx.rain.layers.set(3);
    scene.add(this.weatherFx.rain, this.weatherFx.spray, this.lights.root, this.combat.root, this.guides, this.effects.root, this.wreckTrail.root, this.speedFx.streaks);
  }

  update(dt: number): void {
    if (this.ctx.executionOrderLog.length < 10) {
      this.ctx.executionOrderLog.push('Presenter(30)');
    }
    const state = this.ctx.latestSimState;
    const lane = Math.max(0, Math.min(2, Math.floor((state.pose.position.x - HIGHWAY_SPEC.medianWidth / 2) / HIGHWAY_SPEC.laneWidth)));
    this.guides.position.set(HIGHWAY_SPEC.medianWidth / 2 + (lane + 0.5) * HIGHWAY_SPEC.laneWidth, 0, state.pose.position.z);
    this.guides.visible = this.ctx.uiStore.snapshot.laneAssist && !this.ctx.uiStore.snapshot.home && !this.ctx.uiStore.snapshot.result;
    const screen = this.ctx.uiStore.snapshot;
    const signalTime = screen.home ? state.realTime : state.simTime;
    const preview = screen.garage;
    const lobby = screen.home && screen.garageHome && !preview && !screen.loading;
    const car = this.ctx.carView;
    car.setVehicle(preview ? drivingProfile(preview.vehicle, preview.finish) : state.vehicle);
    car.setRimStyle(preview?.rims ?? screen.archived?.rims ?? screen.wheelStyles?.[garageModel(car.spec.id)] ?? 'factory');
    const activeModel = garageModel(car.spec.id);
    const activePlate = preview ? preview.plate : screen.archived ? screen.archived.plate : screen.plates?.[activeModel];
    car.setPlate(activePlate);
    const activePaintMat = preview?.paintMaterial ?? screen.archived?.paintMaterial ?? screen.paintMaterials?.[activeModel] ?? 'gloss';
    const activeSticker = preview?.sticker ?? screen.archived?.sticker ?? screen.stickers?.[activeModel] ?? 'none';
    car.setPaintStyle(activePaintMat, activeSticker);
    const finish = state.vehicle === 'police' ? 'police' : screen.paints?.[state.vehicle] ?? 'original';
    const paint = finishColors(preview?.finish ?? screen.archived?.finish ?? finish);
    const job = preview?.job;
    const progress = job ? THREE.MathUtils.smoothstep(jobProgress(job, performance.now()), .16, .84) : 1;
    car.setPaint(paint.body, paint.accent, job?.kind === 'paint' ? job.from : undefined, progress);
    const sirenLightsOn = screen.home || state.sirenActive || screen.policeSiren || state.policeAlert.status !== 'none';
    const coasting = screen.result?.reason === 'exit' && !screen.replay && !preview &&
      (screen.highlight || !this.ctx.showroomOpaque);
    const pose = coasting ? exitCoast(state.pose, state.distanceMeters, this.ctx.session.highlightProgress,
      this.ctx.sim.spec.wheelRadius, this.ctx.sim.spec.rearWheelRadius) : state.pose;
    if ((preview && !preview.departing) || lobby) {
      // 克隆独立展台前先点亮静止车辆的仪表，避免沿用上一局的读数和后视镜。
      if (preview?.inspect === 'cabin') car.setCameraPerspective(true,false,true);
      // 预览不改模拟状态。使用当前展示车型的静态轮心，避免继承上局翻滚和悬架形变。
      if (!this.parked || this.parked.preview !== preview || this.parked.vehicle !== car.spec.id) {
        const suspensionLength = car.spec.suspensionRestLength - .073;
        this.parked = { preview, vehicle:car.spec.id, pose: {
          ...pose, speedKmh: 0,
          braking: false, reversing: false, steerAngle: 0,
          wheels: [0,1,2,3].map(i => ({
            localPosition: wheelCenter(car.spec,i,suspensionLength),
            steering: 0, rotation: 0, suspensionLength, inContact: true,
          })),
        }};
      }
      const parked = this.parked.pose;
      car.syncPose(parked, parked, 1, 0, performance.now() / 1000, screen.reducedMotion, preview?.special ?? false,
        preview?.vehicle === 'su7' && preview.special);
    } else car.syncPose(
      coasting ? pose : state.prevPose,
      pose,
      state.alpha,
      state.distanceMeters,
      signalTime,
      screen.reducedMotion,
      sirenLightsOn,
      screen.home,
    );
    const activeHorn = !screen.home && !screen.paused && !screen.result && !screen.replay && !screen.highlight &&
      this.ctx.latestInput.horn;
    this.ctx.carView.updateHorn(activeHorn, dt, screen.reducedMotion);
    this.ctx.carView.reactToDrive(state, screen.reducedMotion);
    let condition = preview ? screen.fleet[preview.vehicle] ?? this.pristine
      : this.ctx.session.roadAppearance(state, this.appearance);
    if (job && job.kind !== 'paint') condition = serviceCar(condition, job.kind, progress, this.appearance);
    if (!screen.archived) {
      const scarSet = screen.scars?.[activeModel];
      if (scarSet && Object.keys(scarSet).length > 0) {
        condition = applyScars(condition, scarSet, this.appearance);
      }
    }
    const showroom = !!preview || lobby || inResultGarage(screen);
    const driving = !showroom && !screen.home;
    const flutter = driving && !screen.reducedMotion && damageLoad(condition.damage)>52
      ? Math.min(1,pose.speedKmh/86)*(.68*Math.sin(state.simTime*24)+.32*Math.sin(state.simTime*39)) : 0;
    car.syncDamage(condition.damage, condition.dirt, preview ? condition.damage : state.damage, flutter);
    this.wreckTrail.update(state,condition.damage,car.spec,car.root,driving && !this.ctx.cameraRig.inside,
      screen.reducedMotion,!this.ctx.quality.preset.shadowsEnabled);
    const roadVisible = !showroom || !this.ctx.showroomOpaque || !!preview?.departing;
    const studio = showroom && !roadVisible;
    const carZ = this.ctx.carView.root.position.z;
    const carS = state.originOffsetZ - carZ;
    // 在所有道路、车流、道具与灯光同步前，先更新本帧 65 点全地形弯道与纵坡投影表！
    updateRoadCurveFrame(carZ, carS, !studio);
    this.ctx.carView.root.visible = this.ctx.roadView.root.visible = this.ctx.trafficView.root.visible = roadVisible;
    this.effects.count = this.ctx.quality.preset.shadowsEnabled ? 54 : 26;
    const viewOffset = this.ctx.cameraRig.inside ? car.cockpitEye ?? car.spec.cockpitCameraOffset : car.spec.chaseCameraOffset;
    this.combat.update(state, screen.reducedMotion, !showroom && !screen.highlight, viewOffset.z);
    this.effects.update(state, this.ctx.uiStore.snapshot.highlight ? this.ctx.session.impactTail : 0);
    this.ctx.effects = this.effects;
    this.ctx.speedFx = this.speedFx;
    this.speedFx.reducedMotion = screen.reducedMotion;
    const speedKmh = state.pose.speedKmh;
    const playerS = state.originOffsetZ - state.pose.position.z;
    // 插值后车身比物理帧滞后，抵消这段差值使出口在世界坐标中保持固定。
    this.ctx.roadView.update(carZ, state.originOffsetZ, speedKmh,
      state.mode === 'arcade' && !state.demo ? state.distanceMeters + state.pose.position.z - carZ : null);
    const { shelterAt } = this.ctx.roadView;
    const activeDrive = !screen.home && !screen.paused && !screen.highlight && (!screen.result || screen.replay);
    if (activeDrive && !screen.replay) {
      const c = this.ctx.latestInput.controls;
      this.ctx.onControlsSample?.(c.steer, c.throttle, c.brake, !!c.boost);
    } else {
      this.ctx.onControlsSample?.(0, 0, 0, false);
    }
    const { exposureBoost, darkAdapt, glareAdapt } = this.speedFx.update(
      dt,
      state,
      this.ctx.carView.root,
      this.ctx.quality.preset.tier,
      shelterAt(playerS),
      activeDrive,
    );
    const viewRange = 325 + Math.max(0, Math.min(1, (speedKmh - 120) / 129)) * 155;
    const weather = weatherAt(state.mode === 'arcade' && !state.demo ? state.distanceMeters : 0);
    const shelter = shelterAt(carS);
    const tier = this.ctx.quality.preset.tier;
    this.ctx.roadView.setWeather(weather,car.root,state.originOffsetZ,tier !== 'Q0');
    // S6 动态生命层（高铁/风机/飞鸟/航空灯/城市光带）
    this.ctx.roadView.dynamicLife.setReducedMotion(screen.reducedMotion);
    this.ctx.roadView.dynamicLife.setLowDetail(tier === 'Q0');
    this.ctx.roadView.dynamicLife.update(signalTime, carS, carZ, state.originOffsetZ, weather, shelter > 0.35);
    // S4 LED 可变情报板动态文案
    const tr = (key: string, params?: Record<string, string | number>) => this.ctx.i18n?.t(key, params) ?? key;
    const distM = state.distanceMeters;
    const nextPitM = nearestPit(distM) - distM;
    const nextExitM = nextExit(distM);
    const liveTarget = state.combat?.pursuit?.end === null
      ? state.traffic.find(c => c.id === state.combat!.pursuit!.targetId)
      : undefined;
    const targetGap = liveTarget ? liveTarget.s - playerS : undefined;
    const round50 = (m: number) => Math.max(50, Math.round(m / 50) * 50);
    if (targetGap !== undefined && targetGap > 0) {
      this.ctx.roadView.setVmsMessage(tr('vmsPursuit', { meters: round50(targetGap) }), '#ff5252');
    } else if (state.combat && nextPitM > 0 && nextPitM <= 1000 && state.combat.pit?.servicedAt === undefined) {
      this.ctx.roadView.setVmsMessage(tr('vmsPit', { meters: round50(nextPitM) }), '#4ade80');
    } else if (nextExitM !== null && nextExitM - distM <= 800 && state.mode === 'arcade') {
      this.ctx.roadView.setVmsMessage(tr('vmsExit', { meters: round50(nextExitM - distM) }), '#fbbf24');
    } else if (weather.rain > 0.2) {
      this.ctx.roadView.setVmsMessage(tr('vmsRain'), '#38bdf8');
    } else if (weather.aurora > 0.3) {
      this.ctx.roadView.setVmsMessage(tr('vmsAurora'), '#2dd4bf');
    } else if (weather.dusk > 0.3) {
      this.ctx.roadView.setVmsMessage(tr('vmsDusk'), '#fb923c');
    } else {
      this.ctx.roadView.setVmsMessage(tr('vmsDefault'), '#ffb020');
    }
    this.ctx.trafficView.update(
      state.traffic,
      state.originOffsetZ,
      state.alpha,
      playerS,
      state.cargo,
      viewRange,
      signalTime,
      screen.reducedMotion,
      state.roadHazards,
      weather.night,
      state.vehicle,
      !!state.pose.reversing || screen.home || screen.highlight || state.flipped || Math.abs(car.root.quaternion.y) > .35,
      shelterAt,
    );
    const contacts = this.ctx.trafficView.contacts;
    const spec = car.spec;
    if (!state.flipped && !state.pose.reversing && car.root.position.y<spec.chassisSize.height+.82) {
      contacts.add(-1,car.root,speedKmh,state.pose.braking,shelter,spec.rearWheelTrackHalf ?? spec.wheelTrackHalf,
        (spec.axleCenterZ ?? 0)+spec.wheelBaseHalf+(state.vehicle==='heavy-truck' ? 1.08 : 0),
        spec.chassisSize.width*.345,spec.chassisSize.length*.5);
    }
    this.weatherFx.update(car, this.ctx.cameraRig.inside && !this.ctx.cameraRig.crossingRoof,
      carS, signalTime, speedKmh, studio ? 0 : weather.rain*(1-shelter),tier,screen.reducedMotion);
    this.weatherFx.updateSpray(contacts,signalTime,studio ? 0 : weather.rain,tier,screen.reducedMotion);
    const tunnelTheme = tunnelThemeAt(carS, this.ctx.sim.seed);
    this.lights.update(this.ctx.roadView.projection,state.originOffsetZ,weather.night,weather.rain,
      shelter,contacts,shelterAt,studio,screen.reducedMotion,weather.dusk,tunnelTheme);

    this.ctx.updateLighting(carS, speedKmh, studio ? 0 : exposureBoost,
      studio ? weatherAt(0) : weather, state.simTime, studio, this.ctx.sim.seed);

    // 采集真实帧耗时与 P95，并以 10 Hz 节流推送非车速 HUD 数据
    const perf = this.ctx.quality.recordFrame(dt);
    if (!screen.paused && !screen.result && !document.hidden && this.ctx.quality.sustainedOverload &&
        this.ctx.quality.observe(-1)) this.ctx.quality.applyToViewer(this.viewer);
    this.hudTimer += dt;
    const speedRounded = Math.round(state.pose.speedKmh);
    const rearTruckHonking = state.traffic.some(c => !!c.honking && !c.smashed);
    // U4 情境后视镜：邻道 30m 内后车、变道转向或后方险情/追击触发 1.5s 侧镜滑入
    const steerMag = this.ctx.latestInput.controls.steer;
    const pxMirror = state.pose.position.x;
    let nearLeft = steerMag < -0.15 || rearTruckHonking;
    let nearRight = steerMag > 0.15 || rearTruckHonking;
    for (let i = 0; i < state.traffic.length; i++) {
      const c = state.traffic[i]!;
      if (c.smashed) continue;
      const behind = playerS - c.s;
      if (behind <= 0 || behind > 30 || c.direction < 0) continue;
      const dx = c.x - pxMirror;
      if (dx < -1.2 && dx > -5.5) nearLeft = true;
      else if (dx > 1.2 && dx < 5.5) nearRight = true;
    }
    if (state.activeIncidents.some(inc=>inc.type === 'rearTruck') || state.policeAlert.status === 'wanted') {
      nearLeft = nearRight = true;
    }
    if (screen.home || screen.result && !screen.replay) {
      this.leftMirrorHold = this.rightMirrorHold = 0;
    } else if (!screen.paused) {
      if (screen.replay && (state.simTime < screen.simTime || state.simTime-screen.simTime > .5)) {
        this.leftMirrorHold = this.rightMirrorHold = 0;
      }
      this.leftMirrorHold = nearLeft ? 1.5 : Math.max(0, this.leftMirrorHold - dt);
      this.rightMirrorHold = nearRight ? 1.5 : Math.max(0, this.rightMirrorHold - dt);
    }
    const mirrorMode = screen.mirrorMode;
    const sideLeft = mirrorMode === 'always' || (mirrorMode === 'smart' && this.leftMirrorHold > 0);
    const sideRight = mirrorMode === 'always' || (mirrorMode === 'smart' && this.rightMirrorHold > 0);
    this.ctx.mirrors.setChannelVisibility(sideLeft, sideRight);
    const mirrorChanged = sideLeft !== screen.sideMirrors.left || sideRight !== screen.sideMirrors.right;

    // U3 通缉目标画面外方向提示（投影前应用道路弯道位移，与弯曲后的视觉坐标完全一致）
    let targetOffscreen: 'left' | 'right' | null = null;
    if (liveTarget) {
      const camera = this.viewer.camera;
      const tz = state.originOffsetZ - liveTarget.s;
      sampleRoadCurveAtWorldZ(tz, this.targetCurve);
      const clip = this.targetClip.set(liveTarget.x + this.targetCurve.dx, 1 + this.targetCurve.dy, tz, 1)
        .applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
      if (clip.w <= 0 || Math.abs(clip.x) > clip.w || Math.abs(clip.y) > clip.w || Math.abs(clip.z) > clip.w) {
        targetOffscreen = clip.x < 0 ? 'left' : 'right';
      }
    }

    const adaptChanged = Math.abs(darkAdapt - screen.darkAdapt) > 0.015 || Math.abs(glareAdapt - screen.glareAdapt) > 0.015 ||
      (darkAdapt === 0 && screen.darkAdapt !== 0) || (glareAdapt === 0 && screen.glareAdapt !== 0);
    const truckRamAt = state.vehicle === 'heavy-truck' ? state.lastRam?.at : undefined;
    const shouldPushHud =
      screen.truckRamAt !== truckRamAt ||
      speedRounded !== this.ctx.uiStore.snapshot.speedKmh || this.hudTimer >= 0.1 || adaptChanged || mirrorChanged ||
      screen.targetOffscreen !== targetOffscreen ||
      screen.horn !== activeHorn ||
      screen.reversing !== !!state.pose.reversing || screen.brakeFailed !== !!state.pose.brakeFailed ||
      screen.nailPunctured !== !!state.pose.nailPunctured || screen.tireBlowout !== !!state.pose.tireBlowout ||
      screen.skidding !== !!state.pose.skidding || screen.rearTruckHonking !== rearTruckHonking ||
      screen.flipped !== state.flipped ||
      screen.policeAlert.status !== state.policeAlert.status ||
      screen.policeAlert.seq !== state.policeAlert.seq ||
      screen.activeIncidents.length !== state.activeIncidents.length ||
      this.ctx.uiStore.snapshot.incident?.id !== state.incident?.id ||
      this.ctx.uiStore.snapshot.arcade.popup?.id !== state.arcade.popup?.id ||
      screen.damagePct !== Math.round(state.damagePct) ||
      (state.damagePct >= 100 && damageLoad(screen.damageZones) !== damageLoad(state.damage));

    if (shouldPushHud) {
      if (this.hudTimer >= 0.1) this.hudTimer = 0;
      this.ctx.uiStore.patch({
        glbLoaded: car.isGlbLoaded && this.ctx.trafficLoaded,
        modelMode: car.currentMode,
        speedKmh: speedRounded,
        damagePct: Math.round(state.damagePct),
        damageZones: { ...state.damage },
        targetOffscreen,
        sideMirrors: { left: sideLeft, right: sideRight },
        passingEtc: this.ctx.roadView.passingEtc && !state.pose.reversing,
        incident: state.incident,
        activeIncidents: state.activeIncidents,
        slowRemaining: state.slowRemaining, timeScale: state.timeScale,
        biome: state.biome, avoidedCount: state.avoidedCount,
        arcade: state.arcade,
        truckRamAt,
        combat: state.combat,
        rampMeters: state.rampMeters,
        targetGap: targetGap === undefined ? undefined : Math.round(targetGap),
        simTime: state.simTime,
        gapMeters: (() => {
          const s = state.originOffsetZ - state.pose.position.z;
          const px = state.pose.position.x;
          const halfPlayerLen = car.spec.chassisSize.length / 2;
          let minGap = Infinity;
          for (let i = 0; i < state.traffic.length; i++) {
            const c = state.traffic[i]!;
            if (c.direction !== 1 || c.smashed || c.s <= s || Math.abs(c.x - px) >= 1.8) continue;
            const g = c.s - s - (vehicleLength(c) / 2 + halfPlayerLen);
            if (g < minGap) minGap = g;
          }
          if (state.cargo && state.cargo.s > s && Math.abs(state.cargo.x - px) < 1.6) {
            const cg = state.cargo.s - s - 2.825;
            if (cg < minGap) minGap = cg;
          }
          return minGap === Infinity ? null : Math.max(0, minGap);
        })(),
        distanceKm: state.distanceMeters / 1000,
        braking: state.pose.braking,
        boost: !screen.replay && !!this.ctx.latestInput.controls.boost,
        axleLoad: state.vehicle==='heavy-truck' && !preview ? {
          front:suspensionLoad(spec,state.pose,0), rear:suspensionLoad(spec,state.pose,2),
        } : undefined,
        reversing: !!state.pose.reversing,
        brakeFailed: !!state.pose.brakeFailed,
        nailPunctured: !!state.pose.nailPunctured,
        tireBlowout: !!state.pose.tireBlowout,
        skidding: !!state.pose.skidding,
        skidKind: state.pose.skidKind,
        rearTruckHonking,
        darkAdapt,
        glareAdapt,
        wrongWayMeters: Math.floor(state.wrongWayMeters),
        flipped: state.flipped,
        horn: activeHorn,
        policeAlert: state.policeAlert,
        fps: Math.round(perf.fps),
        p95Ms: Number(perf.p95Ms.toFixed(1)),
        qualityTier: this.ctx.quality.preset.tier,
        snapshotCount: state.snapshotCount,
        snapshotKb: Number((state.snapshotBytes / 1024).toFixed(1)),
        ringMb: Number((state.ringBytes / (1024 * 1024)).toFixed(2)),
      });
    }
  }
}

/**
 * 4. 镜头驱动组件（order = 40）
 */
export class CameraRigComponent extends Component {
  order = 40;
  private readonly ctx: PipelineContext;

  constructor(ctx: PipelineContext) {
    super();
    this.ctx = ctx;
  }

  update(dt: number): void {
    if (this.ctx.executionOrderLog.length < 10) {
      this.ctx.executionOrderLog.push('CameraRig(40)');
    }
    const cam = this.viewer.camera;
    if (cam instanceof THREE.PerspectiveCamera) {
      if (this.ctx.uiStore.snapshot.highlight) {
        if (this.ctx.uiStore.snapshot.result?.reason === 'exit') {
          this.ctx.cameraRig.exitHighlight(this.ctx.carView.root, cam, this.ctx.session.highlightProgress,
            this.ctx.uiStore.snapshot.reducedMotion);
          this.ctx.carView.setCameraPerspective(false);
          return;
        }
        this.ctx.cameraRig.highlight(this.ctx.carView.root, cam, this.ctx.session.highlightProgress,
          this.ctx.latestSimState.impacts.at(-1)?.region ?? 'front');
        this.ctx.carView.setCameraPerspective(false);
        this.ctx.effects?.shake(cam);
        return;
      }
      const snap = this.ctx.uiStore.snapshot;
      const homeView = snap.home && !snap.garage?.departing;
      const camS = this.ctx.latestSimState.originOffsetZ - this.ctx.carView.root.position.z;
      const useCurveCam = !homeView && !snap.garage && !inResultGarage(snap);
      this.ctx.cameraRig.update(
        this.ctx.carView.root,
        cam,
        snap.archived ? this.ctx.carView.spec : this.ctx.sim.spec,
        this.ctx.latestSimState.pose.speedKmh,
        dt,
        homeView,
        this.ctx.carView.cockpitEye,
        snap.reducedMotion,
        this.ctx.latestSimState.pose.reversing,
        inResultGarage(snap),
        useCurveCam ? roadCurvatureAt(camS) : 0,
        useCurveCam ? roadGradeAt(camS) : 0,
        useCurveCam ? roadBankAt(camS) : 0,
      );
      if (snap.garage?.inspect === 'cabin') this.ctx.carView.setCameraPerspective(true,false,true);
      else this.ctx.carView.setCameraPerspective(this.ctx.cameraRig.inside,this.ctx.cameraRig.crossingRoof);
      const activeDrive = !snap.home && !snap.paused && !snap.highlight && (!snap.result || snap.replay);
      this.ctx.speedFx?.applyCameraMotion(
        cam,
        this.ctx.latestSimState.pose.speedKmh,
        activeDrive,
        !!this.ctx.latestSimState.pose.tireBlowout,
        this.ctx.latestSimState.pose.blowoutSide ?? 1,
      );
      this.ctx.effects?.shake(cam);
    }
  }
}

/**
 * 4.5 速度感单通道后处理组件（order = 85，在主渲染后、三面后视镜 MirrorComponent(90) 之前执行）
 */
export class SpeedPostComponent extends Component {
  order = 85;
  private readonly ctx: PipelineContext;

  constructor(ctx: PipelineContext) {
    super();
    this.ctx = ctx;
  }

  render(): void {
    const s = this.ctx.uiStore.snapshot;
    const active = !s.home && !s.highlight && (!s.result || s.replay);
    this.ctx.speedFx?.renderPost(
      this.viewer.renderer,
      this.ctx.latestSimState.pose.speedKmh,
      this.ctx.quality.preset.tier,
      active,
    );
  }
}

/**
 * 5. 三面后视镜合成组件（order = 90，在 xviewer 内置 Renderer order=-1 之后执行）
 */
export class MirrorComponent extends Component {
  order = 90;
  private readonly showroom: Showroom;
  private readonly ctx: PipelineContext;
  private wasMirrorsVisible = false;

  prepare(scene: THREE.Scene,renderer: THREE.WebGLRenderer): void {
    this.showroom.prepare(renderer,this.ctx.carView,scene.environment);
  }

  captureGaragePhoto(): HTMLCanvasElement {
    if (!this.ctx.uiStore.snapshot.garage) throw Error('Garage is not open');
    setNeutralGrading();
    return this.showroom.capture(this.viewer.renderer,this.ctx.carView);
  }

  captureCar(): HTMLCanvasElement {
    const { result, highlight, replay, practiceOriginal } = this.ctx.uiStore.snapshot;
    if (!result || result.score === null || highlight || replay || practiceOriginal) {
      throw Error('No scored result');
    }
    setNeutralGrading();
    return this.showroom.capture(this.viewer.renderer, this.ctx.carView, result);
  }

  constructor(ctx: PipelineContext) {
    super();
    this.ctx = ctx;
    this.showroom = new Showroom(cue => ctx.onGarageCue?.(cue));
  }

  update(): void {
    const s = this.ctx.uiStore.snapshot;
    if ((s.garage || inResultGarage(s)) && this.showroom.windowOnly) {
      this.ctx.carView.root.visible = false;
    }
  }

  render(): void {
    if (this.ctx.executionOrderLog.length < 10) {
      this.ctx.executionOrderLog.push('MirrorRender(90)');
    }
    const s = this.ctx.uiStore.snapshot;
    if (s.home && s.garageHome && !s.garage && !s.loading) {
      this.wasMirrorsVisible = false;
      setNeutralGrading();
      this.showroom.renderLobby(this.viewer.renderer,this.ctx.carView,this.viewer.scene.environment,s.reducedMotion,
        this.ctx.quality.preset.tier);
      this.ctx.showroomOpaque = true;
      return;
    }
    if (s.garage || inResultGarage(s)) {
      this.wasMirrorsVisible = false;
      setNeutralGrading();
      const activeId = s.garage ? s.garage.vehicle : garageModel(this.ctx.carView.spec.id);
      const cond = s.fleet[activeId] ?? cleanCar();
      const { stats } = vehicleProgress(s.journal, activeId);
      const tr = (key: string) => this.ctx.i18n?.t(key) ?? key;
      const wall = {
        carName: tr(vehicles[s.garage ? drivingProfile(activeId, s.garage.finish) : this.ctx.carView.spec.id]),
        trips: stats.trips,
        km: (stats.meters / 1000).toFixed(1),
        peakKmh: Math.round(stats.peakKmh),
        bestJudge: Math.round(stats.bestJudge),
        cleanKm: (stats.cleanMeters / 1000).toFixed(1),
        hasClip: stats.trips > 0,
      };
      this.ctx.showroomOpaque = this.showroom.render(this.viewer.renderer,this.ctx.carView,
        this.viewer.camera,this.viewer.scene.environment,s.garage ? null : s.result,s.garage,s.reducedMotion,
        this.ctx.cameraRig.returnCover,this.ctx.quality.preset.tier,
        { wear: damagePercent(cond), dirt: cond.dirt }, wall);
      return;
    }
    this.ctx.showroomOpaque = false;
    this.showroom.reset();
    if (s.home || s.highlight || (s.result && !s.replay)) {
      this.wasMirrorsVisible = false;
      return;
    }
    if (!this.wasMirrorsVisible) {
      this.wasMirrorsVisible = true;
      this.ctx.mirrors.invalidateRects();
    }
    this.ctx.mirrors.renderMirrors(this.ctx.carView.root);
  }
}
