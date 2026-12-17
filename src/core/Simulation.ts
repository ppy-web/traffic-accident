import { DamageModel } from './damage/DamageModel';
import { EndConditionResolver } from './damage/EndConditionResolver';
import { ImpactAggregator, type MergedImpact } from './damage/ImpactAggregator';
import {
  damageTotal,
  type Damage,
  type DamageRegion,
  type EndReason,
  type Grade,
  type Incident,
  type Result,
  type ScenarioType,
  type SlowMode,
} from './model';
import type { PhysicsAdapter, PhysicsSnapshot } from './physics/PhysicsAdapter';
import type { FrameRing, IncidentSnapshotStore, ReplaySample } from './record/FrameRing';
import { Recorder } from './record/Recorder';
import { SeededRandom } from './rng/SeededRandom';
import { ScenarioScheduler } from './scenarios/ScenarioScheduler';
import { suddenBrakeScenario } from './scenarios/suddenBrake';
import type { WorldQuery } from './scenarios/types';
import { scoreSession } from './scoring/ScoringEngine';
import { SimClock } from './SimClock';
import { TrafficSystem, type TrafficCar } from './traffic/TrafficSystem';
import { DEFAULT_SEDAN_SPEC, type ControlInput, type VehiclePose, type VehicleSpec } from './types';
import { getForwardLaneCenterX, HIGHWAY_SPEC, TOTAL_ROAD_WIDTH } from './world/HighwayConfig';

export type {
  Damage,
  DamageRegion,
  EndReason,
  Grade,
  Incident,
  MergedImpact,
  Result,
  ScenarioType,
  SlowMode,
};

export interface SimulationOptions {
  /** 随机种子（默认 1，保证测试默认可复现；正式游玩由应用层传入随机或 URL 种子） */
  seed?: number;
  /** 调试用：强制只触发指定类型的险情 */
  forcedScenario?: ScenarioType | null;
}

export interface SimReadonlyState {
  demo: boolean;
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
  incidents: readonly Incident[];
  impacts: readonly MergedImpact[];
  result: Result | null;
  replay: boolean;
}

/**
 * 纯 TypeScript 模拟内核（不引用 three.js 或 xviewer.js）
 * 仅负责编排固定步长主循环、浮动原点平移与子模块协作；
 * 车流、险情调度、碰撞合并、车损、评分与回放录制分别由各自子模块承担。
 */
export class Simulation {
  readonly clock = new SimClock();
  readonly spec: VehicleSpec;

  private readonly physics: PhysicsAdapter;
  private readonly traffic = new TrafficSystem();
  private readonly rng: SeededRandom;
  private readonly impacts = new ImpactAggregator(0.3);
  private readonly damageModel = new DamageModel();
  private readonly endResolver = new EndConditionResolver();
  private readonly scheduler: ScenarioScheduler;
  private readonly recorder = new Recorder({
    sampleRateHz: 30,
    ringDurationSec: 30,
    clipMaxDurationSec: 45,
    maxActors: 40,
    maxSnapshots: 60,
    preRollSec: 5,
    postRollSec: 3,
  });

  private currentSeed: number;
  private demo = false;
  private input: ControlInput = { throttle: 0, brake: 0, steer: 0 };
  private distanceMeters = 0;
  private originOffsetZ = 0;
  private prevPose: VehiclePose;
  private currentPose: VehiclePose;
  private alpha = 1;
  private lastSnapshotId: string | null = null;
  private result: Result | null = null;
  private replaySample: ReplaySample | null = null;
  private slowRemaining = 0;
  slowMode: SlowMode = 'auto';

  constructor(
    physics: PhysicsAdapter,
    spec: VehicleSpec = DEFAULT_SEDAN_SPEC,
    options?: SimulationOptions,
  ) {
    this.physics = physics;
    this.spec = spec;
    this.currentSeed = (options?.seed ?? 1) >>> 0;
    this.rng = new SeededRandom(this.currentSeed);
    this.scheduler = new ScenarioScheduler([suddenBrakeScenario], {
      firstDelaySec: 8,
      minGapSec: 10,
      forcedScenario: options?.forcedScenario ?? null,
    });
    const emptyPose = this.physics.getVehiclePose();
    this.prevPose = emptyPose;
    this.currentPose = emptyPose;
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
  resetDrive(initialSpeedKmh = 80, seed?: number): void {
    if (seed !== undefined) this.currentSeed = seed >>> 0;
    this.rng.setState(this.currentSeed);
    this.demo = false;
    this.damageModel.reset();
    this.impacts.reset();
    this.endResolver.reset();
    this.scheduler.reset();
    this.recorder.reset();
    this.result = null;
    this.replaySample = null;
    this.slowRemaining = 0;
    this.input = { throttle: 0, brake: 0, steer: 0 };
    this.traffic.reset(this.rng);
    this.lastSnapshotId = null;
    this.clock.reset();
    this.distanceMeters = 0;
    this.originOffsetZ = 0;

    const startX = getForwardLaneCenterX(1);
    this.physics.spawnPlayerVehicle(this.spec, { x: startX, y: 0, z: 0 }, initialSpeedKmh);
    this.currentPose = this.physics.getVehiclePose();
    this.prevPose = this.currentPose;
    this.alpha = 1;
  }

  startDemo(seed?: number): void {
    this.resetDrive(80, seed);
    this.demo = true;
  }

  takeOver(): void {
    if (!this.demo) return;
    this.demo = false;
    this.clock.reset();
    this.damageModel.reset();
    this.impacts.reset();
    this.endResolver.reset();
    this.scheduler.reset();
    this.recorder.reset();
    this.distanceMeters = 0;
    this.lastSnapshotId = null;
    this.input = { throttle: 0, brake: 0, steer: 0 };
    this.prevPose = this.currentPose;
    this.alpha = 1;
  }

  setInput(input: ControlInput): void {
    if (!this.demo) this.input = input;
  }

  /** 推进一帧真实时间，返回只读状态供渲染层插值 */
  update(realDt: number): SimReadonlyState {
    if (this.result || this.replaySample) return this.getReadonlyState();
    if (this.clock.timeScale > 0 && this.slowRemaining > 0) {
      this.slowRemaining = Math.max(0, this.slowRemaining - realDt);
      this.clock.timeScale = this.slowRemaining > 0 ? 0.35 : 1;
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
      traffic: this.traffic.cars,
      damagePct: this.damageModel.total,
      rng: this.rng,
    };
  }

  private fixedStep(h: number): void {
    if (this.result) return;
    this.prevPose = this.currentPose;
    const playerS = this.originOffsetZ - this.prevPose.position.z;

    const overrides = this.demo
      ? undefined
      : this.scheduler.beforeStep(
          this.buildWorldQuery(this.prevPose),
          (incidentId) => {
            this.captureIncidentSnapshot(incidentId);
            this.recorder.onIncidentStart(this.clock.simTime);
          },
          () => {
            if (this.slowMode === 'auto') this.activateSlowmo();
          },
        );

    this.traffic.step(
      h,
      {
        s: playerS,
        x: this.prevPose.position.x,
        speed: -this.prevPose.linearVelocity.z,
      },
      overrides,
    );
    this.physics.syncTraffic(this.traffic.cars, this.originOffsetZ, playerS);
    this.physics.setVehicleControls(this.input, h);
    this.physics.step(h);

    if (!this.demo) {
      const updates = this.impacts.ingest(this.clock.simTime, this.physics.getImpacts());
      for (const upd of updates) {
        const applied = this.damageModel.applyUpdate(upd, this.spec.massKg);
        if (upd.isNew || applied.delta > 0) {
          this.scheduler.onImpact(this.clock.simTime, applied.delta);
        }
        if (applied.severe) this.endResolver.markSevere();
        if (applied.totaled) this.endResolver.markTotaled();
      }
    }
    if (this.demo) this.physics.cruise(80 / 3.6);

    let nextPose = this.physics.getVehiclePose();
    const deltaZ = this.prevPose.position.z - nextPose.position.z;
    if (!this.demo && deltaZ > 0) {
      this.distanceMeters += deltaZ;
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

    const endedIncident = this.scheduler.afterStep(h, this.buildWorldQuery(nextPose));
    if (endedIncident) {
      this.recorder.onIncidentEnd(this.clock.simTime);
    }

    // 30 Hz 单份 TypedArray 环形缓存采样
    this.recorder.maybeSample(
      this.clock.simTime,
      this.originOffsetZ,
      this.distanceMeters,
      this.damageModel.damage,
      nextPose,
      this.traffic.cars,
    );

    const endReason = this.endResolver.resolve(this.damageModel.total);
    if (endReason) {
      this.endDrive(endReason);
    }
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
    this.slowRemaining = 3;
    this.clock.timeScale = 0.35;
  }

  resume(): void {
    this.clock.timeScale = this.slowRemaining > 0 ? 0.35 : 1;
  }

  endDrive(reason: EndReason = 'normal'): Result {
    if (this.result) return this.result;
    const lockedReason = this.endResolver.lock(reason);
    this.scheduler.interruptActive(this.clock.simTime);

    this.recorder.onSessionEnd(
      this.clock.simTime,
      this.originOffsetZ,
      this.distanceMeters,
      this.damageModel.damage,
      this.currentPose,
      this.traffic.cars,
      lockedReason !== 'normal',
    );

    this.result = scoreSession({
      distanceMeters: this.distanceMeters,
      damage: this.damageModel.clone(),
      damagePct: this.damageModel.total,
      incidents: this.scheduler.history,
      impacts: this.impacts.records,
      reason: lockedReason,
      massKg: this.spec.massKg,
      replayAvailable: this.recorder.hasReplay,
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

  exitReplay(): void {
    this.replaySample = null;
  }

  captureIncidentSnapshot(incidentId: string): PhysicsSnapshot {
    const snap = this.physics.takeSnapshot(this.distanceMeters, this.clock.simTime);
    this.recorder.snapshots.save({
      incidentId,
      physics: snap,
      originOffsetZ: this.originOffsetZ,
      traffic: this.traffic.cars.map((car) => ({ ...car })),
      damage: this.damageModel.clone(),
      rngState: this.rng.getState(),
    });
    this.lastSnapshotId = incidentId;
    return snap;
  }

  restoreIncidentSnapshot(incidentId?: string): boolean {
    const targetId = incidentId ?? this.lastSnapshotId;
    if (!targetId) return false;
    const entry = this.recorder.snapshots.get(targetId);
    if (!entry) return false;

    this.physics.restoreSnapshot(entry.physics, this.spec);
    this.demo = false;
    this.clock.reset();
    this.recorder.clearRingOnly();
    this.impacts.clearActive();
    this.originOffsetZ = entry.originOffsetZ;
    this.traffic.cars.splice(
      0,
      this.traffic.cars.length,
      ...entry.traffic.map((car) => ({ ...car })),
    );
    if (entry.damage) this.damageModel.setDamage(entry.damage);
    if (entry.rngState !== undefined) this.rng.setState(entry.rngState);
    this.distanceMeters = entry.physics.distanceMeters;
    this.clock.simTime = entry.physics.capturedAtSimTime;
    this.currentPose = this.physics.getVehiclePose();
    this.prevPose = this.currentPose;
    this.alpha = 1;
    return true;
  }

  getReadonlyState(): SimReadonlyState {
    const replay = this.replaySample;
    const damage = replay?.damage ?? this.damageModel.damage;
    return {
      demo: this.demo,
      traffic: replay?.traffic ?? this.traffic.cars,
      simTime: this.demo ? 0 : this.clock.simTime,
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
      incidents: this.scheduler.history,
      impacts: this.impacts.records,
      result: this.result,
      replay: replay !== null,
    };
  }

  dispose(): void {
    this.physics.dispose();
    this.recorder.reset();
  }
}
