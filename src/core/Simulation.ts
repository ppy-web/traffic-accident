import { CombatSystem, type CombatState, type PursuitState, emptyCombatState } from './combat/CombatSystem';
import { advanceRamp, EXIT_CONFIRM_METERS } from './world/StageTimeline';
import { DamageModel } from './damage/DamageModel';
import { EndConditionResolver } from './damage/EndConditionResolver';
import { ImpactAggregator, type MergedImpact } from './damage/ImpactAggregator';
import {
  damageTotal,
  type ArcadeStats,
  type Damage,
  type DamageRegion,
  type EndReason,
  type GameMode,
  type Grade,
  type Incident,
  type PoliceAlertState,
  type PoliceStatus,
  type Result,
  type ScenarioType,
  type SlowMode,
} from './model';
import type { PhysicsAdapter, PhysicsSnapshot } from './physics/PhysicsAdapter';
import type { FrameRing, IncidentSnapshotEntry, IncidentSnapshotStore, ReplaySample } from './record/FrameRing';
import { Recorder } from './record/Recorder';
import { traceRisk } from './record/traceRisk';
import { SeededRandom } from './rng/SeededRandom';
import { ScenarioScheduler } from './scenarios/ScenarioScheduler';
import { suddenBrakeScenario } from './scenarios/suddenBrake';
import { cutInScenario } from './scenarios/cutIn';
import { fallingCargoScenario } from './scenarios/fallingCargo';
import {
  ebikeWeaveScenario,
  etrikeSwerveScenario,
  reversingCarScenario,
  wrongWayScenario,
} from './scenarios/chineseRoad';
import {
  nailBlowoutScenario,
  rearTruckScenario,
  slipperySkidScenario,
  slowBlockadeScenario,
  tunnelAccidentScenario,
} from './scenarios/advancedHazards';
import { difficultyAt } from './scenarios/DifficultyCurve';
import { biomeAt, type Biome } from './world/BiomeTimeline';
import type { ScenarioInstance, WorldQuery } from './scenarios/types';
import { ArcadeRewards } from './scoring/ArcadeRewards';
import { emptyHighlights, recordHighlights } from './scoring/DrivingHighlights';
import { scoreSession } from './scoring/ScoringEngine';
import { SimClock } from './SimClock';
import { WRONG_WAY_LIMIT_METERS } from './PlayerVehicles';
import { TrafficSystem, vehicleKind, vehicleLength, vehicleWidth, type TrafficCar } from './traffic/TrafficSystem';
import { VEHICLE_KIND_SPECS } from './traffic/VehicleKinds';
import { DEFAULT_SEDAN_SPEC, type CargoPose, type ControlInput, type RoadHazard, type VehiclePose, type VehicleSpec } from './types';
import { getForwardLaneCenterX, HIGHWAY_SPEC, TOTAL_ROAD_WIDTH } from './world/HighwayConfig';

export type {
  ArcadeStats,
  Damage,
  DamageRegion,
  EndReason,
  GameMode,
  Grade,
  Incident,
  MergedImpact,
  PoliceAlertState,
  PoliceStatus,
  Result,
  ScenarioType,
  SlowMode,
};

/** 轻微剐蹭警车：红光轻微闪烁 + 警笛 + 「您已被通缉」持续秒数（可继续驾驶） */
export const POLICE_WANTED_SEC = 3.8;
/** 撞飞警车后：屏幕持续闪烁红光 + 警笛，经此延时后屏幕正中弹出「您已被逮捕」 */
export const POLICE_ARREST_DELAY_SEC = 2.4;
/** 屏幕正中「您已被逮捕」停留秒数，随后自动进入结算页 */
export const POLICE_ARREST_BANNER_SEC = 1.8;

const EMPTY_POLICE_ALERT: PoliceAlertState = { status: 'none', remaining: 0, duration: 0, seq: 0 };

export interface SimulationOptions {
  /** 随机种子（默认 1，保证测试默认可复现；正式游玩由应用层传入随机或 URL 种子） */
  seed?: number;
  /** 调试用：强制只触发指定类型的险情 */
  forcedScenario?: ScenarioType | null;
  /** 调试用：强制每次主险情叠加第二个兼容事件（L 多重险情，最多 2 个） */
  forcedMultiHazard?: boolean;
  /** 游玩模式：classic 保留首版三险情严谨口径；arcade 开启新路人、新险情与地平线式正向奖励 */
  mode?: GameMode;
}

export interface SmashCue {
  id: number;
  at: number;
  x: number;
  y: number;
  s: number;
  explosive: boolean;
  scale: number;
}

export interface SimReadonlyState {
  vehicle: VehicleSpec['id'];
  wrongWayMeters: number;
  flipped: boolean;
  mode: GameMode;
  demo: boolean;
  practice: boolean;
  biome: Biome;
  cargo: CargoPose | null;
  roadHazards: readonly RoadHazard[];
  slowRemaining: number;
  avoidedCount: number;
  traffic: readonly TrafficCar[];
  simTime: number;
  realTime: number;
  timeScale: number;
  distanceMeters: number;
  originOffsetZ: number;
  prevPose: VehiclePose;
  pose: VehiclePose;
  alpha: number;
  snapshotCount: number;
  snapshotBytes: number;
  ringBytes: number;
  damage: Damage;
  damagePct: number;
  /** 当前活跃或最近一次险情 */
  incident: Incident | null;
  /** 当前所有并发活跃险情（L 多重险情下最多 2 个） */
  activeIncidents: readonly Incident[];
  incidents: readonly Incident[];
  impacts: readonly MergedImpact[];
  result: Result | null;
  replay: boolean;
  arcade: ArcadeStats;
  combat?: CombatState;
  rampMeters?: number;
  policeAlert: PoliceAlertState;
  lastSmash: SmashCue | null;
  lastExplosion: SmashCue | null;
}

/**
 * 纯 TypeScript 模拟内核（不引用 three.js 或 xviewer.js）
 * 仅负责编排固定步长主循环、浮动原点平移与子模块协作；
 * 车流、险情调度、碰撞合并、车损、评分与回放录制分别由各自子模块承担。
 */
export class Simulation {
  readonly clock = new SimClock();
  private vehicleSpec: VehicleSpec;
  get spec(): VehicleSpec { return this.vehicleSpec; }

  private readonly physics: PhysicsAdapter;
  private readonly traffic = new TrafficSystem();
  private readonly rng: SeededRandom;
  private readonly impacts = new ImpactAggregator(0.3);
  private readonly damageModel = new DamageModel();
  private readonly endResolver = new EndConditionResolver();
  private readonly arcadeRewards = new ArcadeRewards();
  private readonly combat = new CombatSystem(this.traffic, this.arcadeRewards);
  private readonly pursuits: Incident[] = [];
  private pursuitPractice = false;
  private rampMeters = 0;
  private scheduler: ScenarioScheduler;
  private readonly recorder = new Recorder({
    sampleRateHz: 30,
    ringDurationSec: 30,
    clipMaxDurationSec: 45,
    maxActors: 44,
    preRollSec: 5,
    postRollSec: 3,
  });

  private mode: GameMode;
  private currentSeed: number;
  private demo = false;
  private practice = false;
  private practiceTrigger: ScenarioInstance | null = null;
  private completedBefore = 0;
  private avoidedCount = 0;
  private cargo: CargoPose | null = null;
  private cargoBreakTime = Infinity;
  private readonly roadHazards: RoadHazard[] = [];
  private hazardSeq = 0;
  private input: ControlInput = { throttle: 0, brake: 0, steer: 0 };
  private distanceMeters = 0;
  private wrongWayMeters = 0;
  private flippedSec = 0;
  private highlights = emptyHighlights();
  private originOffsetZ = 0;
  private prevPose: VehiclePose;
  private currentPose: VehiclePose;
  private alpha = 1;
  private lastSnapshotId: string | null = null;
  private result: Result | null = null;
  private replaySample: ReplaySample | null = null;
  private slowRemaining = 0;
  private slowFloor = 0.35;
  private smashSeq = 0;
  private lastSmash: SmashCue | null = null;
  private lastExplosion: SmashCue | null = null;
  private policeAlert: PoliceAlertState = { ...EMPTY_POLICE_ALERT };
  slowMode: SlowMode = 'manual';

  constructor(
    physics: PhysicsAdapter,
    spec: VehicleSpec = DEFAULT_SEDAN_SPEC,
    options?: SimulationOptions,
  ) {
    this.physics = physics;
    this.vehicleSpec = spec;
    this.mode = options?.mode ?? 'classic';
    this.impacts.setWindow(this.mode === 'arcade' ? 1.2 : 0.3);
    this.currentSeed = (options?.seed ?? 1) >>> 0;
    this.rng = new SeededRandom(this.currentSeed);
    this.scheduler = this.createScheduler(options?.forcedScenario ?? null, options?.forcedMultiHazard ?? false);
    const emptyPose = this.physics.getVehiclePose();
    this.prevPose = emptyPose;
    this.currentPose = emptyPose;
  }

  private createScheduler(forcedScenario: ScenarioType | null, forcedMultiHazard = false): ScenarioScheduler {
    const allDefs = [
      cutInScenario,
      fallingCargoScenario,
      suddenBrakeScenario,
      etrikeSwerveScenario,
      ebikeWeaveScenario,
      wrongWayScenario,
      reversingCarScenario,
      nailBlowoutScenario,
      slowBlockadeScenario,
      tunnelAccidentScenario,
      rearTruckScenario,
      slipperySkidScenario,
    ];
    const defs = this.mode === 'arcade'
      ? allDefs
      : [cutInScenario, fallingCargoScenario, suddenBrakeScenario];
    return new ScenarioScheduler(defs, {
      firstDelaySec: 8,
      forcedScenario,
      forcedMultiHazard,
      allDefs,
      enableMultiHazard: this.mode === 'arcade',
      multiHazardChance: 0.18,
      multiHazardMinCompleted: 2,
      unlockAfterFirst: this.mode === 'arcade'
        ? ['wrongWay', 'reversingCar', 'slowBlockade', 'rearTruck', 'tunnelAccident', 'nailBlowout', 'slipperySkid']
        : [],
    });
  }

  get gameMode(): GameMode {
    return this.mode;
  }

  setGameMode(mode: GameMode): void {
    if (this.mode === mode) return;
    const forced = this.scheduler.forcedScenario;
    const multi = this.scheduler.forcedMultiHazard;
    this.mode = mode;
    this.impacts.setWindow(mode === 'arcade' ? 1.2 : 0.3);
    this.scheduler = this.createScheduler(forced, multi);
  }

  setForcedMultiHazard(enabled: boolean): void {
    this.scheduler.forcedMultiHazard = enabled;
  }

  get seed(): number {
    return this.currentSeed;
  }

  get frameRing(): FrameRing {
    return this.recorder.frameRing;
  }

  get snapshots(): IncidentSnapshotStore {
    return this.recorder.snapshots;
  }

  get damagePct(): number {
    return this.damageModel.total;
  }

  setForcedScenario(scenario: ScenarioType | null): void {
    this.scheduler.forcedScenario = scenario;
  }

  setSeed(seed: number): void {
    this.currentSeed = seed >>> 0;
  }

  async init(initialSpeedKmh = 80): Promise<void> {
    await this.physics.init();
    this.physics.createRoadGround(TOTAL_ROAD_WIDTH + 30, 5000);
    this.resetDrive(initialSpeedKmh);
  }

  /** 按指定初速重置玩家小轿车到中车道（默认 80 km/h 一键接管，也支持 0 km/h 静止起步验证） */
  resetDrive(initialSpeedKmh = 80, seed?: number, spec = this.spec): void {
    this.vehicleSpec = spec;
    if (seed !== undefined) this.currentSeed = seed >>> 0;
    this.rng.setState(this.currentSeed);
    this.demo = false;
    this.practice = false;
    this.practiceTrigger = null;
    this.completedBefore = 0;
    this.avoidedCount = 0;
    this.cargo = null;
    this.cargoBreakTime = Infinity;
    this.roadHazards.length = 0;
    this.hazardSeq = 0;
    this.damageModel.reset();
    this.impacts.reset();
    this.endResolver.reset();
    this.arcadeRewards.reset();
    this.combat.reset(this.currentSeed);
    this.pursuits.length = 0;
    this.pursuitPractice = false;
    this.rampMeters = 0;
    this.scheduler.reset();
    this.recorder.reset();
    this.result = null;
    this.replaySample = null;
    this.slowRemaining = 0;
    this.lastSmash = null;
    this.lastExplosion = null;
    this.policeAlert = { ...EMPTY_POLICE_ALERT };
    this.input = { throttle: 0, brake: 0, steer: 0 };
    this.traffic.reset(this.rng, this.mode === 'arcade');
    this.lastSnapshotId = null;
    this.clock.reset();
    this.distanceMeters = 0;
    this.wrongWayMeters = 0;
    this.flippedSec = 0;
    this.highlights = emptyHighlights();
    this.originOffsetZ = 0;

    const startX = getForwardLaneCenterX(1);
    this.physics.spawnPlayerVehicle(this.spec, { x: startX, y: 0, z: 0 }, initialSpeedKmh);
    this.currentPose = this.physics.getVehiclePose();
    this.prevPose = this.currentPose;
    this.alpha = 1;
  }

  startDemo(seed?: number, spec = this.spec): void {
    this.resetDrive(80, seed, spec);
    this.demo = true;
  }

  takeOver(): void {
    if (!this.demo) return;
    this.demo = false;
    this.clock.reset();
    this.damageModel.reset();
    this.impacts.reset();
    this.endResolver.reset();
    this.arcadeRewards.reset();
    this.combat.reset(this.currentSeed);
    this.pursuits.length = 0;
    this.pursuitPractice = false;
    this.rampMeters = 0;
    this.scheduler.reset();
    this.recorder.reset();
    this.roadHazards.length = 0;
    this.distanceMeters = 0;
    this.wrongWayMeters = 0;
    this.flippedSec = 0;
    this.highlights = emptyHighlights();
    this.lastSnapshotId = null;
    this.lastSmash = null;
    this.lastExplosion = null;
    this.policeAlert = { ...EMPTY_POLICE_ALERT };
    this.input = { throttle: 0, brake: 0, steer: 0 };
    this.prevPose = this.currentPose;
    this.alpha = 1;
  }

  useItem(): void {
    if (this.mode === 'arcade' && !this.demo && !this.result && !this.replaySample) this.combat.use();
  }

  cycleItem(slot?: number): void {
    if (this.mode === 'arcade' && !this.demo && !this.result && !this.replaySample) this.combat.cycle(slot);
  }

  setInput(input: ControlInput): void {
    if (!this.demo) this.input = input;
  }

  /** 推进一帧真实时间，返回只读状态供渲染层插值 */
  update(realDt: number): SimReadonlyState {
    if (this.result || this.replaySample) return this.getReadonlyState();
    if (this.clock.timeScale > 0 && this.slowRemaining > 0) {
      this.slowRemaining = Math.max(0, this.slowRemaining - realDt);
      this.clock.timeScale = 1 - (1 - this.slowFloor) * Math.min(1, this.slowRemaining / 0.55);
    }
    this.alpha = this.clock.advance(realDt, (h) => this.fixedStep(h));
    return this.getReadonlyState();
  }

  private buildWorldQuery(pose: VehiclePose): WorldQuery {
    return {
      simTime: this.clock.simTime,
      playerS: this.originOffsetZ - pose.position.z,
      playerPose: pose,
      input: this.input,
      traffic: this.combat.state.pursuit?.end === null
        ? this.traffic.cars.filter(c => !c.bounty) : this.traffic.cars,
      cargo: this.cargo,
      roadHazards: this.roadHazards,
      damagePct: this.damageModel.total,
      rng: this.rng,
      mode: this.mode,
      activeIncidents: this.scheduler.activeIncidents,
    };
  }

  private beginIncident(incident: Incident, instance?: ScenarioInstance): void {
    if (incident.type === 'fallingCargo') {
      const truck = this.traffic.cars.find(c => c.id === incident.targetId)!;
      this.physics.dropCargo(truck, this.originOffsetZ);
      this.cargoBreakTime = Infinity;
      truck.loaded = false;
      this.cargo = this.physics.readCargo(this.originOffsetZ);
    }
    if (instance?.initialHazard) {
      const hz: RoadHazard = { ...instance.initialHazard, id: ++this.hazardSeq };
      this.roadHazards.push(hz);
      incident.hazardId = hz.id;
    }
    if (this.slowMode === 'auto') this.activateSlowmo();
  }

  private combatContext(pose: VehiclePose) {
    return {
      time: this.clock.simTime, distance: this.distanceMeters,
      s: this.originOffsetZ - pose.position.z, x: pose.position.x,
      speed: pose.forwardSpeedMs, damage: this.damageModel.total, incidents: this.scheduler.activeIncidents,
    };
  }

  private registerPursuit(p: PursuitState): void {
    this.pursuits.push({
      id: p.id, type: 'pursuit', targetId: p.targetId, bounty: p.bounty === 4000 ? 2 : 1,
      start: p.start, firstVisible: p.start, firstInput: null, contact: null, end: null, outcome: 'active',
      damageAtStart: this.damagePct, damageDelta: 0, speedKmh: this.currentPose.speedKmh,
    });
    this.recorder.onIncidentStart(p.start);
  }

  private updatePursuit(): boolean {
    const p = this.combat.state.pursuit;
    const event = this.pursuits.at(-1);
    if (!p || !event || event.id !== p.id || event.end !== null) return false;
    event.firstInput = p.firstHit;
    event.damageDelta = this.damagePct - event.damageAtStart;
    if (p.end === null) return false;
    event.end = p.end;
    event.pursuitOutcome = p.status === 'capture' ? 'capture' : 'escaped';
    event.outcome = p.status === 'capture' ? 'avoided' : 'interrupted';
    if (!this.scheduler.active) this.recorder.onIncidentEnd(p.end);
    return true;
  }

  private get history(): readonly Incident[] {
    return this.pursuits.length
      ? [...this.scheduler.history, ...this.pursuits].sort((a, b) => a.start - b.start)
      : this.scheduler.history;
  }

  private fixedStep(h: number): void {
    if (this.result) return;
    this.prevPose = this.currentPose;
    const playerS = this.originOffsetZ - this.prevPose.position.z;
    if (this.practiceTrigger) {
      this.beginIncident(this.practiceTrigger.incident, this.practiceTrigger);
      this.practiceTrigger = null;
    }

    const isArcade = this.mode === 'arcade';
    const judging = isArcade && !this.demo;
    this.scheduler.stageDistance = judging ? this.distanceMeters : 0;
    if (!this.demo) {
      const difficulty = difficultyAt(this.completedBefore + this.scheduler.completedCount, this.scheduler.stageDistance);
      const targetCount = isArcade ? difficulty.cars + 3 : difficulty.cars;
      this.traffic.growTo(targetCount, playerS, this.rng, isArcade, biomeAt(playerS));
    }
    const announced = judging && !this.practice
      ? this.combat.announce(this.distanceMeters, playerS, this.clock.simTime, this.damagePct, this.scheduler.activeIncidents)
      : null;
    if (announced) {
      this.registerPursuit(announced);
      this.captureIncidentSnapshot(announced.id);
    }
    const hadActiveBefore = this.scheduler.activeIncidents.length > 0 || this.combat.state.pursuit?.end === null;
    const overrides = this.demo
      ? undefined
      : this.scheduler.beforeStep(
          this.buildWorldQuery(this.prevPose),
          (incidentId) => {
            this.captureIncidentSnapshot(incidentId);
            if (!hadActiveBefore) this.recorder.onIncidentStart(this.clock.simTime);
          },
          (incident, instance) => this.beginIncident(incident, instance),
        );

    this.traffic.step(
      h,
      {
        s: playerS,
        x: this.prevPose.position.x,
        speed: -this.prevPose.linearVelocity.z,
      },
      judging ? this.combat.beforeStep(h, this.combatContext(this.prevPose), overrides) : overrides,
      this.cargo,
    );
    this.physics.syncExitRamp?.(judging ? this.distanceMeters : null, this.prevPose.position.z);
    this.physics.syncTraffic(this.traffic.cars, this.originOffsetZ, playerS, isArcade);
    const activeInput = this.policeAlert.status === 'arrested'
      ? { throttle: 0, brake: this.spec.fragileBrakes ? 0 : 0.75, steer: 0 }
      : this.input;
    this.physics.setVehicleControls(activeInput, h);
    this.physics.step(h);

    const activeIncidents = this.scheduler.activeIncidents;
    const rearTruckId = activeIncidents.find(inc => inc.type === 'rearTruck')?.targetId;
    let exact = !!announced || activeIncidents.some(inc => inc.start === this.clock.simTime);
    const steppedPose = this.physics.getVehiclePose();
    const steppedPlayerS = this.originOffsetZ - steppedPose.position.z;

    // D / K 路面障碍物碾压判定：压中钉子触发几秒后延时爆胎，压中香蕉皮/积水/积雪触发明显侧滑失控
    if (!this.demo && this.roadHazards.length) {
      const sMin = Math.min(playerS, steppedPlayerS) - this.spec.chassisSize.length * 0.45;
      const sMax = Math.max(playerS, steppedPlayerS) + this.spec.chassisSize.length * 0.45;
      const px = steppedPose.position.x;
      const halfCarW = this.spec.chassisSize.width * 0.46;
      for (const hz of this.roadHazards) {
        if (hz.triggered) continue;
        const halfL = hz.length * 0.5;
        const halfW = hz.width * 0.5 + halfCarW;
        if (hz.s + halfL >= sMin && hz.s - halfL <= sMax && Math.abs(hz.x - px) <= halfW) {
          hz.triggered = true;
          if (hz.kind === 'nails') {
            const side: -1 | 1 = this.rng.next() < 0.5 ? -1 : 1;
            this.physics.triggerNailPuncture(side, 2.2);
          } else {
            const dir: -1 | 1 = Math.abs(this.input.steer) > 0.1
              ? (this.input.steer < 0 ? 1 : -1)
              : (this.rng.next() < 0.5 ? -1 : 1);
            this.physics.triggerSkid(hz.kind, dir, hz.kind === 'banana' ? 2.6 : 3.0);
          }
          exact = true;
        }
      }
    }

    // 街机模式“正义执行”：撞飞（主概率 60%）> 爆炸（约 40%，其中 25% 空中延时爆炸 + 15% 当场爆炸）
    // 飞出方向沿车头正前方高抛，车损大幅降低（1%–4%），奖励收益远大于车损！
    if (!this.demo && isArcade) {
      const sMin = Math.min(playerS, steppedPlayerS) - this.spec.chassisSize.length * 0.5;
      const sMax = Math.max(playerS, steppedPlayerS) + this.spec.chassisSize.length * 0.5;
      const px = steppedPose.position.x;
      for (const car of this.traffic.cars) {
        if (car.direction < 0 || !car.rogue || car.bounty || car.smashed) continue;
        if (car.id === rearTruckId) continue;
        const halfL = vehicleLength(car) * 0.5 + 0.15;
        const halfW = vehicleWidth(car) * 0.5 + this.spec.chassisSize.width * 0.5 + 0.08;
        if (car.s + halfL >= sMin && car.s - halfL <= sMax && Math.abs(car.x - px) <= halfW) {
          const spec = VEHICLE_KIND_SPECS[vehicleKind(car)];
          const reducedScratch = car.wrongWay ? 4 : car.reversing ? 3 : spec.justiceDamagePct;
          this.damageModel.applyReducedScratch('front', reducedScratch);
          // 撞飞概率（72% 纯高飞）显著高于爆炸概率（18% 飞行途中延时爆炸 + 10% 当场爆炸）
          const roll = this.rng.next();
          const explodeAtAge = roll < 0.72 ? undefined : roll < 0.90 ? this.rng.range(0.32, 0.62) : 0;
          this.traffic.launchRogue(car.id, Math.max(24, steppedPose.forwardSpeedMs), px, explodeAtAge);
          this.arcadeRewards.onRogueSmash(car, this.clock.simTime);
          const cue: SmashCue = {
            id: ++this.smashSeq,
            at: this.clock.simTime,
            x: car.x,
            y: 1.0,
            s: car.s,
            explosive: explodeAtAge === 0,
            scale: spec.lightTarget ? 1.15 : 1.65,
          };
          this.lastSmash = cue;
          if (explodeAtAge === 0) {
            car.exploded = true;
            this.lastExplosion = cue;
          }
          exact = true;
        }
      }

      // 检查正在往前飞的违规目标是否到达“空中延时爆炸”时刻
      for (const car of this.traffic.cars) {
        if (!car.smashed || car.exploded || car.explodeAtAge === undefined) continue;
        if ((car.launchAge ?? 0) >= car.explodeAtAge) {
          car.exploded = true;
          const spec = VEHICLE_KIND_SPECS[vehicleKind(car)];
          const boomCue: SmashCue = {
            id: ++this.smashSeq,
            at: this.clock.simTime,
            x: car.x,
            y: Math.max(0.85, car.launchY ?? 1.2),
            s: car.s,
            explosive: true,
            scale: spec.lightTarget ? 1.25 : 1.75,
          };
          this.lastExplosion = boomCue;
          this.lastSmash = boomCue;
          exact = true;
        }
      }
    }

    if (!this.demo) {
      const contacts = this.physics.getImpacts();
      const updates = this.impacts.ingest(this.clock.simTime, contacts, this.originOffsetZ);
      exact ||= updates.length > 0;
      for (const upd of updates) {
        const side = upd.record.region;
        upd.record.position ??= {
          x: this.prevPose.position.x + (side === 'left' ? -0.9 : side === 'right' ? 0.9 : 0),
          y: this.prevPose.position.y,
          s: playerS + (side === 'front' ? 2.16 : side === 'rear' ? -2.16 : 0),
        };
        if (upd.record.kind === 'debris') {
          this.cargoBreakTime = upd.record.firstAt + (isArcade ? 0.05 : 0.18);
          if (isArcade) {
            if (upd.isNew) {
              this.damageModel.applyReducedScratch('front', 1.5);
              this.arcadeRewards.onDebrisSmash(this.clock.simTime);
              const boom = this.rng.next() < 0.35;
              const cue: SmashCue = {
                id: ++this.smashSeq,
                at: this.clock.simTime,
                x: upd.record.position.x,
                y: upd.record.position.y + 0.5,
                s: upd.record.position.s,
                explosive: boom,
                scale: 1.1,
              };
              this.lastSmash = cue;
              if (boom) this.lastExplosion = cue;
            }
            continue;
          }
        }
        // 极速狂飙以好玩耐撞为主：单次撞普通车/大车最多 20%、蹭护栏最多 10%，扛 5 次以上重撞才会到 100% 报废
        const damageOptions = isArcade
          ? upd.record.kind === 'guardrail'
            ? { maxSingleDamage: 10, scale: 0.75 }
            : { maxSingleDamage: 20, scale: 1.15 }
          : undefined;
        const applied = this.damageModel.applyUpdate(upd, this.spec.massKg, damageOptions);
        const hitCar = upd.record.kind === 'traffic' && upd.record.actorId !== undefined
          ? this.traffic.cars.find(c => c.id === upd.record.actorId)
          : undefined;
        if (isArcade && hitCar && upd.isNew) {
          if (hitCar.bounty) this.combat.ram(hitCar, upd.record.peakImpulse / this.spec.massKg);
          else if (!hitCar.rogue && !hitCar.smashed) this.arcadeRewards.onNormalCollision();
        }
        const isPatrol = hitCar?.kind === 'police';
        const rearTruckImpact = !!hitCar && hitCar.id === rearTruckId && hitCar.prevS < playerS;
        if (rearTruckImpact && upd.isNew) {
          const offset = hitCar.x - this.prevPose.position.x;
          const roadCenter = (HIGHWAY_SPEC.medianWidth + TOTAL_ROAD_WIDTH) / 4;
          const direction: -1 | 1 = Math.abs(offset) > 0.12 ? (offset > 0 ? 1 : -1)
            : this.prevPose.position.x < roadCenter ? -1 : 1;
          const closingSpeed = Math.max(0, hitCar.speed + this.prevPose.linearVelocity.z);
          this.physics.triggerRearImpact(direction, closingSpeed);
          // 接触后货车减速，让被推开的玩家有空间甩尾，而不是被运动学碰撞体一直顶住。
          hitCar.speed = Math.min(hitCar.speed, Math.max(8, -steppedPose.linearVelocity.z - 6));
        }

        // 巡逻警车碰撞分级：轻微剐蹭触发红光闪烁 + 警笛 +「您已被通缉」（可继续开），重撞撞飞后数秒内弹出「您已被逮捕」
        if (isPatrol && upd.record.actorId !== undefined) {
          const reaction = this.traffic.reactToImpact(
            upd.record.actorId,
            Math.max(12, steppedPose.forwardSpeedMs),
            steppedPose.position.x,
            upd.record.peakImpulse / this.spec.massKg,
            upd.record.region,
          );
          if (reaction === 'launched') {
            const pos = upd.record.position;
            this.lastSmash = {
              id: ++this.smashSeq,
              at: this.clock.simTime,
              x: pos?.x ?? steppedPose.position.x,
              y: (pos?.y ?? 0.6) + 0.35,
              s: pos?.s ?? steppedPlayerS + 2,
              explosive: false,
              scale: 1.45,
            };
            this.triggerPoliceArrest();
            exact = true;
          } else if (reaction === 'deflected') {
            this.triggerPoliceWanted();
            exact = true;
          }
        }

        if (upd.isNew || applied.delta > 0) {
          this.scheduler.onImpact(this.clock.simTime, applied.delta);
          if (!isPatrol && !rearTruckImpact && !hitCar?.bounty && !hitCar?.smashed && isArcade && upd.record.kind === 'traffic') {
            if (upd.record.actorId !== undefined && (upd.isNew || applied.delta > 2)) {
              const reaction = this.traffic.reactToImpact(
                upd.record.actorId,
                Math.max(12, steppedPose.forwardSpeedMs),
                steppedPose.position.x,
                upd.record.peakImpulse / this.spec.massKg,
                upd.record.region,
              );
              if (reaction === 'launched') {
                const pos = upd.record.position;
                this.lastSmash = {
                  id: ++this.smashSeq,
                  at: this.clock.simTime,
                  x: pos?.x ?? steppedPose.position.x,
                  y: (pos?.y ?? 0.6) + 0.35,
                  s: pos?.s ?? steppedPlayerS + 2,
                  explosive: false,
                  scale: 1.35,
                };
              }
            }
          }
        }
        const arrestActive = this.policeAlert.status === 'arresting' || this.policeAlert.status === 'arrested';
        // 街机模式只有累计车损满 100% 才结束游戏，撞一次大车不会直接结束；经典安全模式保留单次重撞终局
        // 若正在播警车撞飞逮捕流程，优先完成红光闪烁与「您已被逮捕」提示，不被提前截断
        if (applied.severe) {
          if (!isArcade && !isPatrol && !arrestActive) this.endResolver.markSevere();
          for (const activeInc of this.scheduler.activeIncidents) activeInc.severe = true;
        }
        if (applied.totaled && !arrestActive) this.endResolver.markTotaled();
      }
    }
    if (this.demo) this.physics.cruise(80 / 3.6);

    let nextPose = this.demo ? this.physics.getVehiclePose() : steppedPose;
    const deltaZ = this.prevPose.position.z - nextPose.position.z;
    if (!this.demo) {
      // 用换原点前的道路位移判断方向。车头被撞反后挂 R 顺行也可解围。
      if (deltaZ > 0) this.distanceMeters += deltaZ;
      if (isArcade) this.rampMeters = advanceRamp(this.rampMeters, this.distanceMeters, nextPose.position.x, deltaZ);
      if (deltaZ < -0.001) this.wrongWayMeters -= deltaZ;
      else if (deltaZ > 0.005) this.wrongWayMeters = 0;
      recordHighlights(this.highlights, this.spec, this.prevPose, nextPose, h, this.wrongWayMeters, this.impacts.records.length > 0);
    }

    // 浮动原点：每前进超过 2000 m 将物理世界拉回原点附近，消除大坐标浮点抖动
    if (Math.abs(nextPose.position.z) >= HIGHWAY_SPEC.floatingOriginThreshold) {
      const shiftZ = -nextPose.position.z;
      this.physics.shiftOrigin(shiftZ);
      this.originOffsetZ += shiftZ;
      this.prevPose = {
        ...this.prevPose,
        position: {
          x: this.prevPose.position.x,
          y: this.prevPose.position.y,
          z: this.prevPose.position.z + shiftZ,
        },
      };
      nextPose = this.physics.getVehiclePose();
    }

    this.currentPose = nextPose;
    if (this.demo) return;
    if (isPoseFlipped(nextPose)) {
      this.flippedSec += h;
    } else {
      this.flippedSec = 0;
    }
    this.cargo = this.physics.readCargo(this.originOffsetZ);
    if (this.cargo && (this.cargo.s < playerS - 150 || this.cargo.y < -2 || this.clock.simTime >= this.cargoBreakTime)) {
      this.physics.removeCargo();
      this.cargo = null;
      exact = true;
    }

    const nextPlayerS = this.originOffsetZ - nextPose.position.z;
    let pursuitFinished = false;
    if (isArcade) {
      const fx = this.combat.afterStep(h, this.combatContext(nextPose));
      if (fx.nails) {
        const lane = ([0, 1, 2] as const).reduce((a, b) =>
          Math.abs(fx.nails!.x - getForwardLaneCenterX(a)) < Math.abs(fx.nails!.x - getForwardLaneCenterX(b)) ? a : b);
        this.roadHazards.push({ id: ++this.hazardSeq, kind: 'nails', lane, ...fx.nails,
          width: 2.5, length: 1.5, redLaneHint: true });
      }
      if (fx.playerHit) {
        const damage = this.damageModel.clone();
        damage.rear += Math.min(6, 100 - this.damagePct);
        this.damageModel.setDamage(damage);
        this.physics.triggerSkid('puddle', nextPose.position.x > getForwardLaneCenterX(1) ? -1 : 1, 0.65);
      }
      if (fx.policeHit) this.triggerPoliceWanted();
      if (fx.blast || fx.smash) {
        const x = fx.blast?.x ?? fx.smash!.x;
        const s = fx.blast?.s ?? fx.smash!.s;
        const explosive = fx.blast?.explosive ?? !!fx.smash?.exploded;
        const scale = fx.blast?.scale ?? (explosive ? 2.2 : 1.5);
        this.lastSmash = { id: ++this.smashSeq, at: this.clock.simTime, x, s, y: 1.1, explosive, scale };
        if (explosive) this.lastExplosion = this.lastSmash;
      }
      pursuitFinished = this.updatePursuit();
      exact ||= fx.changed || pursuitFinished;
    }
    this.arcadeRewards.step(
      h,
      this.clock.simTime,
      nextPose.speedKmh,
      nextPlayerS,
      playerS,
      nextPose.position.x,
      this.traffic.cars,
      isArcade && deltaZ > 0 && !nextPose.reversing,
    );

    const endedIncidents = this.scheduler.afterStepAll(h, this.buildWorldQuery(nextPose));
    exact ||= endedIncidents.length > 0 || this.scheduler.activeIncidents.some(inc => inc.firstInput === this.clock.simTime);
    if (endedIncidents.length > 0) {
      for (const endedIncident of endedIncidents) {
        if (endedIncident.outcome === 'avoided') {
          this.avoidedCount++;
          if (isArcade) {
            const target = this.traffic.cars.find(c => c.id === endedIncident.targetId);
            if (!target?.smashed) this.arcadeRewards.onAvoided(this.clock.simTime);
          }
        }
      }
      if (!this.scheduler.active && this.combat.state.pursuit?.end !== null) {
        this.recorder.onIncidentEnd(this.clock.simTime);
      }
    }

    // 清理已远远甩在身后的旧路面障碍物（保留仍被活跃险情引用的障碍物）
    if (this.roadHazards.length) {
      const activeHazardIds = new Set(this.scheduler.activeIncidents.map(i => i.hazardId).filter(Boolean));
      for (let i = this.roadHazards.length - 1; i >= 0; i--) {
        const hz = this.roadHazards[i]!;
        if (!activeHazardIds.has(hz.id) && hz.s < nextPlayerS - 140) {
          this.roadHazards.splice(i, 1);
        }
      }
    }

    // 推进警车通缉 / 撞飞逮捕倒计时状态机
    if (this.policeAlert.status === 'wanted') {
      this.policeAlert.remaining = Math.max(0, this.policeAlert.remaining - h);
      if (this.policeAlert.remaining <= 0) {
        this.policeAlert = { status: 'none', remaining: 0, duration: 0, seq: this.policeAlert.seq };
      }
    } else if (this.policeAlert.status === 'arresting') {
      this.policeAlert.remaining = Math.max(0, this.policeAlert.remaining - h);
      if (this.policeAlert.remaining <= 0) {
        this.policeAlert = {
          status: 'arrested',
          remaining: POLICE_ARREST_BANNER_SEC,
          duration: POLICE_ARREST_BANNER_SEC,
          seq: this.policeAlert.seq + 1,
        };
        exact = true;
      }
    } else if (this.policeAlert.status === 'arrested') {
      this.policeAlert.remaining = Math.max(0, this.policeAlert.remaining - h);
    }

    // 30 Hz 单份 TypedArray 环形缓存采样
    this.recorder.maybeSample(
      this.clock.simTime,
      this.originOffsetZ,
      this.distanceMeters,
      this.damageModel.damage,
      nextPose,
      this.traffic.cars,
      this.cargo,
      this.input,
      exact,
      this.wrongWayMeters,
      this.roadHazards,
      this.mode === 'arcade' ? this.combat.state : undefined,
    );

    const arrestDone = this.policeAlert.status === 'arrested' && this.policeAlert.remaining <= 0;
    const arrestPending = this.policeAlert.status === 'arresting'
      || (this.policeAlert.status === 'arrested' && this.policeAlert.remaining > 0);
    const enforcement = arrestDone ? 'policeCrash'
      : (!arrestPending && this.wrongWayMeters >= WRONG_WAY_LIMIT_METERS ? 'arrested' : undefined);
    const endReason = arrestPending ? null : this.endResolver.resolve(this.damageModel.total, enforcement, this.rampMeters >= EXIT_CONFIRM_METERS);
    if (endReason) {
      this.endDrive(endReason);
    } else if (!arrestPending && this.practice && (this.pursuitPractice ? pursuitFinished : endedIncidents.length > 0 && !this.scheduler.active)) {
      this.endDrive();
    }
  }

  private triggerPoliceWanted(): void {
    if (this.policeAlert.status === 'arresting' || this.policeAlert.status === 'arrested') return;
    this.policeAlert = {
      status: 'wanted',
      remaining: POLICE_WANTED_SEC,
      duration: POLICE_WANTED_SEC,
      seq: this.policeAlert.seq + 1,
    };
  }

  private triggerPoliceArrest(): void {
    if (this.policeAlert.status === 'arresting' || this.policeAlert.status === 'arrested') return;
    this.policeAlert = {
      status: 'arresting',
      remaining: POLICE_ARREST_DELAY_SEC,
      duration: POLICE_ARREST_DELAY_SEC,
      seq: this.policeAlert.seq + 1,
    };
  }

  setSlowMode(mode: SlowMode): void {
    this.slowMode = mode;
    if (mode === 'off') {
      this.slowRemaining = 0;
      if (this.clock.timeScale > 0) this.clock.timeScale = 1;
    }
  }

  activateSlowmo(): void {
    if (this.slowMode === 'off' || this.result || this.demo) return;
    const speedKmh = this.currentPose.speedKmh;
    const highFactor = Math.max(0, Math.min(1, (speedKmh - 120) / 129));
    this.slowFloor = 0.35 - highFactor * 0.10;
    this.slowRemaining = 3;
    this.clock.timeScale = this.slowFloor;
  }

  resume(): void {
    this.clock.timeScale = 1 - (1 - this.slowFloor) * Math.min(1, this.slowRemaining / 0.55);
  }

  /**
   * 车辆一键复位：把被撞翻、侧倾或卡住的玩家车辆摆正到最空旷的正向车道，
   * 保留当前里程、车损和故障状态，避免翻车后无法继续游戏。
   */
  recoverVehicle(): boolean {
    if (this.demo || this.result || this.replaySample || this.policeAlert.status === 'arrested') return false;
    const pose = this.currentPose;
    const playerS = this.originOffsetZ - pose.position.z;
    const { x: safeX, s: safeS } = this.findSafeRecoverySpot(pose.position.x, playerS);

    this.physics.recoverVehicle({ x: safeX, y: 0, z: this.originOffsetZ - safeS }, 0);
    this.flippedSec = 0;
    this.wrongWayMeters = 0;
    this.input = { throttle: 0, brake: 0, steer: 0 };
    this.currentPose = this.physics.getVehiclePose();
    this.prevPose = this.currentPose;
    this.alpha = 1;

    this.recorder.maybeSample(
      this.clock.simTime,
      this.originOffsetZ,
      this.distanceMeters,
      this.damageModel.damage,
      this.currentPose,
      this.traffic.cars,
      this.cargo,
      this.input,
      true,
      this.wrongWayMeters,
      this.roadHazards,
      this.mode === 'arcade' ? this.combat.state : undefined,
    );
    return true;
  }

  private findSafeRecoverySpot(currentX: number, playerS: number): { x: number; s: number } {
    const myHalfW = this.spec.chassisSize.width * 0.5;
    const myHalfL = this.spec.chassisSize.length * 0.5;
    const lanes: (0 | 1 | 2)[] = [0, 1, 2];

    const clearanceAt = (x: number, s: number): number => {
      let minGap = Infinity;
      for (const car of this.traffic.cars) {
        if (car.smashed || car.direction < 0) continue;
        if (Math.abs(car.x - x) < vehicleWidth(car) * 0.5 + myHalfW + 0.7) {
          const gap = Math.abs(car.s - s) - (vehicleLength(car) * 0.5 + myHalfL);
          if (gap < minGap) minGap = gap;
        }
      }
      if (this.cargo && Math.abs(this.cargo.x - x) < 0.65 + myHalfW + 0.6) {
        const gap = Math.abs(this.cargo.s - s) - (0.65 + myHalfL);
        if (gap < minGap) minGap = gap;
      }
      return minGap;
    };

    // 优先在 3 条正向行车道（避开应急车道巡逻警车）中选净空充足且离当前位置最近的一条
    const candidates = lanes.map((lane) => {
      const x = getForwardLaneCenterX(lane);
      return { x, clearance: clearanceAt(x, playerS), dist: Math.abs(x - currentX) };
    });
    const comfortable = candidates.filter((c) => c.clearance >= 10).sort((a, b) => a.dist - b.dist);
    if (comfortable.length > 0) {
      return { x: comfortable[0]!.x, s: playerS };
    }

    candidates.sort((a, b) => b.clearance - a.clearance || a.dist - b.dist);
    let bestX = candidates[0]!.x;
    let bestS = playerS;
    let bestClearance = candidates[0]!.clearance;

    // 若三条车道同纵向断面都被近距离占满，优先小幅后退避开直接重叠（不前移刷里程）
    if (bestClearance < 3) {
      for (const offset of [-4, -8, -12, -16, 4]) {
        const s = playerS + offset;
        for (const lane of lanes) {
          const x = getForwardLaneCenterX(lane);
          const gap = clearanceAt(x, s);
          if (gap > bestClearance) {
            bestClearance = gap;
            bestX = x;
            bestS = s;
          }
        }
        if (bestClearance >= 8) break;
      }
    }

    return { x: bestX, s: bestS };
  }

  endDrive(reason: EndReason = 'normal'): Result {
    if (this.result) return this.result;
    const lockedReason = this.endResolver.lock(reason);
    const enforcement = lockedReason === 'arrested' || lockedReason === 'policeCrash';
    this.scheduler.interruptActive(this.clock.simTime);
    this.combat.finish(this.clock.simTime);
    this.updatePursuit();

    this.recorder.onSessionEnd(
      this.clock.simTime,
      this.originOffsetZ,
      this.distanceMeters,
      this.damageModel.damage,
      this.currentPose,
      this.traffic.cars,
      lockedReason !== 'normal',
      this.cargo,
      this.input,
      this.wrongWayMeters,
      enforcement || lockedReason === 'exit',
      this.roadHazards,
      this.mode === 'arcade' ? this.combat.state : undefined,
    );

    this.result = scoreSession({
      vehicle: this.spec.id,
      highlights: this.highlights,
      distanceMeters: this.distanceMeters,
      damage: this.damageModel.clone(),
      damagePct: this.damageModel.total,
      incidents: this.history,
      impacts: this.impacts.records,
      reason: lockedReason,
      massKg: this.spec.massKg,
      replayAvailable: this.recorder.hasReplay,
      gameMode: this.mode === 'arcade' ? 'arcade' : undefined,
      arcadeStats: this.mode === 'arcade' ? this.arcadeRewards.snapshot() : undefined,
      durationSec: this.clock.simTime,
      risk: !this.history.length && lockedReason !== 'exit' && lockedReason !== 'normal' && lockedReason !== 'arrested'
        ? traceRisk(this.frameRing, this.spec, this.impacts.records.at(-1))
        : undefined,
    });
    this.clock.timeScale = 0;
    return this.result;
  }

  getReplayRange(): { start: number; end: number } | null {
    return this.recorder.getReplayRange();
  }

  seekReplay(time: number): boolean {
    if (!this.result || !this.recorder.hasReplay) return false;
    this.replaySample = this.recorder.sampleReplay(time, this.spec);
    return this.replaySample !== null;
  }

  /** 特写取终局前的实时环，独立于已封存的上一场险情。 */
  seekHighlight(time: number): boolean {
    if (!this.result?.severeImpact && this.result?.reason !== 'exit') return false;
    this.replaySample = this.frameRing.sampleAt(time, this.spec);
    return !!this.replaySample;
  }

  exitReplay(): void {
    this.replaySample = null;
  }

  captureIncidentSnapshot(incidentId: string): PhysicsSnapshot {
    const snap = this.physics.takeSnapshot(this.distanceMeters, this.clock.simTime);
    this.recorder.snapshots.save({
      highlights: { ...this.highlights },
      incidentId,
      combat: this.mode === 'arcade' ? this.combat.snapshot() : undefined,
      schedule: this.combat.state.pursuit?.id === incidentId ? this.scheduler.snapshotSchedule() : undefined,
      rampMeters: this.rampMeters,
      wrongWayMeters: this.wrongWayMeters,
      physics: snap,
      originOffsetZ: this.originOffsetZ,
      traffic: this.traffic.cars.map((car) => ({ ...car })),
      roadHazards: this.roadHazards.map((hz) => ({ ...hz })),
      damage: this.damageModel.clone(),
      rngState: this.rng.getState(),
      completedCount: this.scheduler.completedCount,
    });
    this.lastSnapshotId = incidentId;
    return snap;
  }

  restoreIncidentSnapshot(incidentId?: string): boolean {
    const targetId = incidentId ?? this.lastSnapshotId;
    if (!targetId) return false;
    const entry = this.recorder.snapshots.get(targetId);
    if (!entry) return false;
    this.restore(entry);
    return true;
  }

  /** 独立物理世界、时钟和日志。正式结算及其全部快照保持只读。 */
  createPractice(incidentId: string, physics: PhysicsAdapter): Simulation | null {
    const entry = this.snapshots.get(incidentId);
    const original = this.result?.incidents.find(i => i.id === incidentId);
    if (!entry || !original || this.practice) return null;
    const practice = new Simulation(physics, this.spec, { seed: this.seed, mode: this.mode });
    practice.restore(entry);
    practice.practice = true;
    practice.slowMode = this.slowMode;
    // 恢复时先展示触发前的原始车流。货物脱离与车流覆盖都从第一个驾驶步开始。
    if (original.type === 'pursuit') {
      practice.pursuitPractice = true;
      return practice;
    }
    practice.practiceTrigger = practice.scheduler.startPractice(practice.buildWorldQuery(practice.currentPose), original);
    return practice;
  }

  private restore(entry: IncidentSnapshotEntry): void {
    this.physics.restoreSnapshot(entry.physics, this.spec);
    this.demo = false;
    this.practiceTrigger = null;
    this.cargoBreakTime = Infinity;
    this.avoidedCount = 0;
    this.clock.reset();
    this.recorder.clearRingOnly();
    this.impacts.reset();
    this.endResolver.reset();
    this.arcadeRewards.reset();
    this.combat.reset(this.currentSeed);
    this.pursuits.length = 0;
    this.pursuitPractice = false;
    this.rampMeters = 0;
    this.scheduler.reset();
    this.lastSmash = null;
    this.lastExplosion = null;
    this.policeAlert = { ...EMPTY_POLICE_ALERT };
    this.input = { throttle: 0, brake: 0, steer: 0 };
    this.slowRemaining = 0;
    this.completedBefore = entry.completedCount ?? 0;
    this.result = null;
    this.replaySample = null;
    this.originOffsetZ = entry.originOffsetZ;
    this.cargo = this.physics.readCargo(this.originOffsetZ);
    this.traffic.cars.splice(
      0,
      this.traffic.cars.length,
      ...entry.traffic.map((car) => ({ ...car })),
    );
    this.roadHazards.splice(
      0,
      this.roadHazards.length,
      ...(entry.roadHazards ?? []).map((hz) => ({ ...hz })),
    );
    this.hazardSeq = this.roadHazards.reduce((m, h) => Math.max(m, h.id), 0);
    if (entry.damage) this.damageModel.setDamage(entry.damage);
    if (entry.rngState !== undefined) this.rng.setState(entry.rngState);
    this.distanceMeters = entry.physics.distanceMeters;
    this.wrongWayMeters = entry.wrongWayMeters ?? 0;
    this.flippedSec = 0;
    this.highlights = entry.highlights ? { ...entry.highlights } : emptyHighlights();
    this.rampMeters = entry.rampMeters ?? 0;
    if (entry.schedule) {
      this.scheduler.restoreSchedule(entry.schedule);
      this.completedBefore = 0;
    }
    if (entry.combat) this.combat.restore(entry.combat);
    this.clock.simTime = entry.physics.capturedAtSimTime;
    this.currentPose = this.physics.getVehiclePose();
    this.prevPose = this.currentPose;
    this.alpha = 1;
    const pursuit = this.combat.state.pursuit;
    if (pursuit && pursuit.id === entry.incidentId) this.registerPursuit(pursuit);
  }

  getReadonlyState(): SimReadonlyState {
    const replay = this.replaySample;
    const damage = replay?.damage ?? this.damageModel.damage;
    return {
      mode: this.mode,
      vehicle: this.spec.id,
      wrongWayMeters: replay?.wrongWayMeters ?? this.wrongWayMeters,
      flipped: replay ? isPoseFlipped(replay.pose) : this.flippedSec >= 0.35,
      demo: this.demo,
      practice: this.practice,
      avoidedCount: this.avoidedCount,
      biome: biomeAt((replay?.originOffsetZ ?? this.originOffsetZ) - (replay?.pose ?? this.currentPose).position.z),
      cargo: replay ? replay.cargo : this.cargo,
      roadHazards: replay ? replay.roadHazards : this.roadHazards,
      slowRemaining: this.slowRemaining,
      traffic: replay?.traffic ?? this.traffic.cars,
      simTime: this.demo ? 0 : (replay?.time ?? this.clock.simTime),
      realTime: this.clock.realTime,
      timeScale: this.clock.timeScale,
      distanceMeters: replay?.distanceMeters ?? this.distanceMeters,
      originOffsetZ: replay?.originOffsetZ ?? this.originOffsetZ,
      prevPose: replay?.pose ?? this.prevPose,
      pose: replay?.pose ?? this.currentPose,
      alpha: replay ? 1 : this.alpha,
      snapshotCount: this.recorder.snapshots.size,
      snapshotBytes: this.recorder.snapshots.totalBytes,
      ringBytes: this.recorder.frameRing.byteLength + this.recorder.clip.byteLength,
      damage,
      damagePct: damageTotal(damage),
      incident: this.scheduler.last,
      activeIncidents: this.scheduler.activeIncidents,
      incidents: this.history,
      combat: replay ? replay.combat ?? emptyCombatState() : this.combat.state,
      rampMeters: this.rampMeters,
      impacts: this.impacts.records,
      result: this.result,
      replay: replay !== null,
      arcade: this.arcadeRewards.snapshot(),
      policeAlert: replay ? { ...EMPTY_POLICE_ALERT } : { ...this.policeAlert },
      lastSmash: this.lastSmash,
      lastExplosion: this.lastExplosion,
    };
  }

  dispose(): void {
    this.physics.dispose();
    this.recorder.reset();
  }
}

/** 根据四元数判断车辆是否严重侧翻/四轮朝天（局部 +Y 轴的世界上分量 < 0.55，约倾斜 56° 以上）或异常离地 */
function isPoseFlipped(pose: VehiclePose): boolean {
  const { x, z } = pose.rotation;
  const upY = 1 - 2 * (x * x + z * z);
  return upY < 0.55 || pose.position.y < -0.5 || pose.position.y > 4.5;
}
