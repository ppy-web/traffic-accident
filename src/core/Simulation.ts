import { TrafficSystem, type TrafficCar } from './traffic/TrafficSystem';
import { SimClock } from './SimClock';
import type { Impact, PhysicsAdapter, PhysicsSnapshot } from './physics/PhysicsAdapter';
import { FrameRing, IncidentSnapshotStore } from './record/FrameRing';
import { DEFAULT_SEDAN_SPEC, type ControlInput, type VehiclePose, type VehicleSpec } from './types';
import { getForwardLaneCenterX, HIGHWAY_SPEC, TOTAL_ROAD_WIDTH } from './world/HighwayConfig';


export type DamageRegion = 'front' | 'rear' | 'left' | 'right';
export type Damage = Record<DamageRegion, number>;
export type SlowMode = 'auto' | 'manual' | 'off';
export interface Incident {
  id: string; targetId: number; start: number; end: number | null;
  firstInput: number | null; outcome: 'active' | 'avoided' | 'collision' | 'interrupted';
}
export interface ReplayFrame {
  time: number; pose: VehiclePose; traffic: TrafficCar[]; originOffsetZ: number;
  damage: Damage; distanceMeters: number;
}
export interface Result {
  distanceMeters: number; damage: Damage; damagePct: number; incident: Incident | null;
  score: number | null; components: number[]; reason: 'normal' | 'severe' | 'scrap';
}
const emptyDamage = (): Damage => ({ front: 0, rear: 0, left: 0, right: 0 });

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
  incident: Incident | null;
  result: Result | null;
  replay: boolean;
}

/**
 * 纯 TypeScript 模拟内核（不引用 three.js 或 xviewer.js）
 * 负责固定步长推进、80 km/h 一键接管、浮动原点平移、回放帧采样与快照管理。
 */
export class Simulation {
  readonly clock = new SimClock();
  readonly frameRing = new FrameRing({ sampleRateHz: 30, durationSec: 30, maxActors: 40 });
  readonly snapshots = new IncidentSnapshotStore(60);
  readonly spec: VehicleSpec;

  private demo = false;
  private readonly traffic = new TrafficSystem();
  private readonly physics: PhysicsAdapter;
  private input: ControlInput = { throttle: 0, brake: 0, steer: 0 };
  private distanceMeters = 0;
  private originOffsetZ = 0;
  private prevPose: VehiclePose;
  private currentPose: VehiclePose;
  private alpha = 1;
  private lastSampleSimTime = -1;
  private lastSnapshotId: string | null = null;
  private damage: Damage = emptyDamage();
  private incident: Incident | null = null;
  private result: Result | null = null;
  private recentFrames: ReplayFrame[] = [];
  private replayFrames: ReplayFrame[] = [];
  private replayFrame: ReplayFrame | null = null;
  private slowRemaining = 0;
  slowMode: SlowMode = 'auto';
  private staged = false;
  private firstInputReady = false;
  private incidentHadCollision = false;
  private resolutionTime = 0;

  constructor(physics: PhysicsAdapter, spec: VehicleSpec = DEFAULT_SEDAN_SPEC) {
    this.physics = physics;
    this.spec = spec;
    const emptyPose = this.physics.getVehiclePose();
    this.prevPose = emptyPose;
    this.currentPose = emptyPose;
  }

  async init(initialSpeedKmh = 80): Promise<void> {
    await this.physics.init();
    this.physics.createRoadGround(TOTAL_ROAD_WIDTH + 30, 5000);
    this.resetDrive(initialSpeedKmh);
  }

  /** 按指定初速重置玩家小轿车到中车道（默认 80 km/h 一键接管，也支持 0 km/h 静止起步验证） */
  resetDrive(initialSpeedKmh = 80): void {
    this.demo = false;
    this.damage = emptyDamage();
    this.pendingSevere = false;
    this.incident = null;
    this.result = null;
    this.recentFrames = [];
    this.replayFrames = [];
    this.replayFrame = null;
    this.slowRemaining = 0;
    this.staged = false;
    this.firstInputReady = false;
    this.incidentHadCollision = false;
    this.resolutionTime = 0;
    this.input = { throttle: 0, brake: 0, steer: 0 };
    this.traffic.reset();
    this.snapshots.clear();
    this.lastSnapshotId = null;
    this.clock.reset();
    this.distanceMeters = 0;
    this.originOffsetZ = 0;
    this.lastSampleSimTime = -1;
    this.frameRing.clear();

    const startX = getForwardLaneCenterX(1);
    this.physics.spawnPlayerVehicle(this.spec, { x: startX, y: 0, z: 0 }, initialSpeedKmh);
    this.currentPose = this.physics.getVehiclePose();
    this.prevPose = this.currentPose;
    this.alpha = 1;
  }

  startDemo(): void {
    this.resetDrive();
    this.demo = true;
  }

  takeOver(): void {
    if (!this.demo) return;
    this.demo = false;
    this.clock.reset();
    this.input = { throttle: 0, brake: 0, steer: 0 };
    this.prevPose = this.currentPose;
    this.alpha = 1;
  }

  setInput(input: ControlInput): void {
    if (!this.demo) this.input = input;
  }

  /** 推进一帧真实时间，返回只读状态供渲染层插值 */
  update(realDt: number): SimReadonlyState {
    if (this.result || this.replayFrame) return this.getReadonlyState();
    if (this.clock.timeScale > 0 && this.slowRemaining > 0) {
      this.slowRemaining = Math.max(0, this.slowRemaining - realDt);
      this.clock.timeScale = this.slowRemaining > 0 ? 0.35 : 1;
    }
    this.alpha = this.clock.advance(realDt, (h) => this.fixedStep(h));
    return this.getReadonlyState();
  }

  private fixedStep(h: number): void {
    if (this.result) return;
    this.prevPose = this.currentPose;
    const playerS = this.originOffsetZ - this.prevPose.position.z;
    this.updateIncidentBeforeStep(playerS);
    const brakingId = this.incident?.outcome === 'active' && this.clock.simTime - this.incident.start < 4
      ? this.incident.targetId : undefined;
    this.traffic.step(h, {
      s: playerS, x: this.prevPose.position.x, speed: -this.prevPose.linearVelocity.z,
    }, brakingId);
    this.physics.syncTraffic(this.traffic.cars, this.originOffsetZ, playerS);
    this.physics.setVehicleControls(this.input, h);
    this.physics.step(h);
    if (!this.demo) for (const impact of this.physics.getImpacts()) this.applyImpact(impact);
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
    this.updateIncidentAfterStep(h);

    // 30 Hz 回放环形缓存采样
    if (this.clock.simTime - this.lastSampleSimTime >= 1 / this.frameRing.sampleRateHz - 1e-4) {
      this.lastSampleSimTime = this.clock.simTime;
      const frame: ReplayFrame = {
        time: this.clock.simTime, pose: structuredClone(nextPose),
        traffic: this.traffic.cars.map(car => ({ ...car })), originOffsetZ: this.originOffsetZ,
        damage: { ...this.damage }, distanceMeters: this.distanceMeters,
      };
      this.recentFrames.push(frame);
      while (this.recentFrames.length > 900) this.recentFrames.shift();
      if (this.incident?.outcome === 'active') this.replayFrames.push(frame);
      this.frameRing.push(this.clock.simTime, [
        {
          id: 0,
          x: nextPose.position.x,
          y: nextPose.position.y,
          z: nextPose.position.z - this.originOffsetZ,
          qx: nextPose.rotation.x,
          qy: nextPose.rotation.y,
          qz: nextPose.rotation.z,
          qw: nextPose.rotation.w,
          speedMs: nextPose.forwardSpeedMs,
          flags: nextPose.braking ? 1 : 0,
        },
        ...this.traffic.cars.map(car => ({
          id: car.id, x: car.x, y: 0, z: -car.s, qx: 0, qy: Math.sin(car.yaw / 2),
          qz: 0, qw: Math.cos(car.yaw / 2), speedMs: car.speed, flags: car.braking ? 1 : 0,
        })),
      ]);
    }
    if (this.damagePct >= 100 && !this.result) this.endDrive('scrap');
    else if (this.pendingSevere && !this.result) this.endDrive('severe');
  }

  private pendingSevere = false;
  get damagePct(): number { return Math.min(100, Object.values(this.damage).reduce((a, b) => a + b, 0)); }

  private updateIncidentBeforeStep(playerS: number): void {
    if (this.demo || this.incident || this.clock.simTime < 8) return;
    const pose = this.prevPose;
    if (pose.speedKmh < 40) return;
    const candidates = this.traffic.cars.filter(car => car.direction === 1 &&
      Math.abs(car.x - pose.position.x) < 1.5 && car.s - playerS >= 28 && car.s - playerS <= 70);
    const target = candidates.sort((a, b) => a.s - b.s)[0];
    if (target) {
      this.captureIncidentSnapshot('brake-1');
      this.incident = { id: 'brake-1', targetId: target.id, start: this.clock.simTime,
        end: null, firstInput: null, outcome: 'active' };
      this.firstInputReady = this.input.brake < 0.05 && Math.abs(this.input.steer) < 0.05;
      this.replayFrames = this.recentFrames.filter(frame => frame.time >= this.clock.simTime - 2);
      if (this.slowMode === 'auto') this.activateSlowmo();
    } else if (!this.staged) {
      // Bring a lead vehicle in from beyond the fog, preserving traffic already in view.
      const candidate = this.traffic.cars.find(car => car.direction === 1 &&
        Math.abs(car.x - pose.position.x) < 1.5 && Math.abs(car.s - playerS) > 200);
      if (candidate && !this.traffic.cars.some(car => car !== candidate && Math.abs(car.x - pose.position.x) < 2 && Math.abs(car.s - playerS - 200) < 55)) {
        candidate.s = candidate.prevS = playerS + 200;
        candidate.speed = candidate.cruise = Math.max(12, pose.forwardSpeedMs - 5);
        this.staged = true;
      }
    }
  }

  private updateIncidentAfterStep(h: number): void {
    const incident = this.incident;
    if (!incident || incident.outcome !== 'active') return;
    if (this.input.brake < 0.05 && Math.abs(this.input.steer) < 0.05) this.firstInputReady = true;
    if (incident.firstInput === null && this.firstInputReady && (this.input.brake > 0.05 || Math.abs(this.input.steer) > 0.05)) incident.firstInput = this.clock.simTime;
    const target = this.traffic.cars.find(car => car.id === incident.targetId);
    const playerS = this.originOffsetZ - this.currentPose.position.z;
    const gap = target ? target.s - playerS : -100;
    const separated = !target || Math.abs(target.x - this.currentPose.position.x) > 3.5 || gap < -6;
    const stable = target && this.clock.simTime - incident.start > 4 &&
      (this.currentPose.forwardSpeedMs <= target.speed + 0.3 || this.currentPose.forwardSpeedMs < 0.5);
    this.resolutionTime = (separated || stable) && this.clock.simTime - incident.start > 1 ? this.resolutionTime + h : 0;
    if (this.resolutionTime >= 0.6) {
      incident.end = this.clock.simTime;
      incident.outcome = this.incidentHadCollision ? 'collision' : 'avoided';
    }
  }

  private applyImpact(impact: Impact): void {
    if (this.incident?.outcome === 'active') this.incidentHadCollision = true;
    const amount = Math.min(100, Math.max(1, (impact.impulse / 1200 - 0.1) * 6));
    this.damage[impact.region] = Math.min(100, this.damage[impact.region] + amount);
    if (impact.impulse / 1200 >= 12) this.pendingSevere = true;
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
  resume(): void { this.clock.timeScale = this.slowRemaining > 0 ? 0.35 : 1; }

  endDrive(reason: Result['reason'] = 'normal'): Result {
    if (this.result) return this.result;
    if (this.incident?.outcome === 'active') {
      // Always retain the terminal state, including impacts between 30 Hz samples.
      this.replayFrames.push({ time: this.clock.simTime, pose: structuredClone(this.currentPose),
        traffic: this.traffic.cars.map(car => ({ ...car })), originOffsetZ: this.originOffsetZ,
        damage: { ...this.damage }, distanceMeters: this.distanceMeters });
      this.incident.outcome = this.incidentHadCollision ? 'collision' : 'interrupted';
      this.incident.end = this.clock.simTime;
    }
    const damagePct = this.damagePct;
    const scored = !!this.incident || reason !== 'normal';
    const reaction = this.incident?.firstInput == null ? 0 : Math.max(0, 10 - Math.max(0, this.incident.firstInput - this.incident.start - 0.5) * 2);
    const components = [40 * (1 - damagePct / 100), Math.max(0, 25 - damagePct * 0.25),
      Math.max(0, 15 - damagePct * 0.15), reaction,
      this.incident?.outcome === 'avoided' ? 10 : Math.max(0, 6 - damagePct * 0.1)];
    this.result = { distanceMeters: this.distanceMeters, damage: { ...this.damage }, damagePct,
      incident: this.incident ? { ...this.incident } : null, score: scored ? Math.round(components.reduce((a, b) => a + b, 0)) : null,
      components, reason };
    this.clock.timeScale = 0;
    return this.result;
  }

  getReplayRange(): { start: number; end: number } | null {
    return this.replayFrames.length ? { start: this.replayFrames[0]!.time, end: this.replayFrames[this.replayFrames.length - 1]!.time } : null;
  }
  seekReplay(time: number): boolean {
    if (!this.result || !this.replayFrames.length) return false;
    this.replayFrame = this.replayFrames.reduce((best, frame) => Math.abs(frame.time - time) < Math.abs(best.time - time) ? frame : best);
    return true;
  }
  exitReplay(): void { this.replayFrame = null; }

  captureIncidentSnapshot(incidentId: string): PhysicsSnapshot {
    const snap = this.physics.takeSnapshot(this.distanceMeters, this.clock.simTime);
    this.snapshots.save({
      incidentId,
      physics: snap,
      originOffsetZ: this.originOffsetZ,
      traffic: this.traffic.cars.map(car => ({ ...car })),
    });
    this.lastSnapshotId = incidentId;
    return snap;
  }

  restoreIncidentSnapshot(incidentId?: string): boolean {
    const targetId = incidentId ?? this.lastSnapshotId;
    if (!targetId) return false;
    const entry = this.snapshots.get(targetId);
    if (!entry) return false;

    this.physics.restoreSnapshot(entry.physics, this.spec);
    this.demo = false;
    this.clock.reset();
    this.lastSampleSimTime = -1;
    this.frameRing.clear();
    this.originOffsetZ = entry.originOffsetZ;
    this.traffic.cars.splice(0, this.traffic.cars.length, ...entry.traffic.map(car => ({ ...car })));
    this.distanceMeters = entry.physics.distanceMeters;
    this.clock.simTime = entry.physics.capturedAtSimTime;
    this.currentPose = this.physics.getVehiclePose();
    this.prevPose = this.currentPose;
    this.alpha = 1;
    return true;
  }

  getReadonlyState(): SimReadonlyState {
    return {
      demo: this.demo,
      traffic: this.replayFrame?.traffic ?? this.traffic.cars,
      simTime: this.demo ? 0 : this.clock.simTime,
      realTime: this.clock.realTime,
      timeScale: this.clock.timeScale,
      distanceMeters: this.replayFrame?.distanceMeters ?? this.distanceMeters,
      originOffsetZ: this.replayFrame?.originOffsetZ ?? this.originOffsetZ,
      prevPose: this.replayFrame?.pose ?? this.prevPose,
      pose: this.replayFrame?.pose ?? this.currentPose,
      alpha: this.replayFrame ? 1 : this.alpha,
      snapshotCount: this.snapshots.size,
      snapshotBytes: this.snapshots.totalBytes,
      ringBytes: this.frameRing.byteLength,
      damage: this.replayFrame?.damage ?? this.damage,
      damagePct: this.replayFrame ? Object.values(this.replayFrame.damage).reduce((a, b) => a + b, 0) : this.damagePct,
      incident: this.incident, result: this.result, replay: !!this.replayFrame,
    };
  }

  dispose(): void {
    this.physics.dispose();
    this.snapshots.clear();
    this.frameRing.clear();
  }
}
