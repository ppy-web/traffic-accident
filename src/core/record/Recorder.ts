import type { Damage } from '../model';
import type { TrafficCar } from '../traffic/TrafficSystem';
import type { CargoPose, ControlInput, RoadHazard, VehiclePose, VehicleSpec } from '../types';
import type { CombatState } from '../combat/CombatSystem';
import { copyCombat, FrameRing, IncidentSnapshotStore, type ReplaySample } from './FrameRing';

type ClipState = 'idle' | 'recording' | 'postRoll' | 'sealed';

/**
 * 录制与回放协调器（对应 architecture.md §5.7）
 * 1. frameRing：30 Hz × 30 s 实时环形缓存（单份 TypedArray 事实来源，不再双份拷贝）
 * 2. clip：最后一次险情的钉住片段（险情前 5 s + 险情全程 + 结束后 3 s），长时间平稳驾驶不会覆盖
 * 3. snapshots：每次险情触发前的物理与车流快照，供任意险情重试
 */
export class Recorder {
  readonly frameRing: FrameRing;
  readonly clip: FrameRing;
  readonly snapshots: IncidentSnapshotStore;
  readonly preRollSec: number;
  readonly postRollSec: number;

  private lastSampleSimTime = -1;
  private clipState: ClipState = 'idle';
  private postRollUntil = 0;

  constructor(options?: {
    sampleRateHz?: number;
    ringDurationSec?: number;
    clipMaxDurationSec?: number;
    maxActors?: number;
    maxSnapshots?: number;
    preRollSec?: number;
    postRollSec?: number;
  }) {
    const sampleRateHz = options?.sampleRateHz ?? 30;
    const maxActors = options?.maxActors ?? 40;
    this.frameRing = new FrameRing({
      sampleRateHz,
      durationSec: options?.ringDurationSec ?? 30,
      maxActors,
    });
    this.clip = new FrameRing({
      sampleRateHz,
      durationSec: options?.clipMaxDurationSec ?? 45,
      preserveStart: true,
      maxActors,
    });
    this.snapshots = new IncidentSnapshotStore(options?.maxSnapshots);
    this.preRollSec = options?.preRollSec ?? 5;
    this.postRollSec = options?.postRollSec ?? 3;
  }

  /** 按 30 Hz 采样当前模拟状态 */
  maybeSample(
    simTime: number,
    originOffsetZ: number,
    distanceMeters: number,
    damage: Damage,
    pose: VehiclePose,
    traffic: readonly TrafficCar[],
    cargo?: CargoPose | null,
    input?: ControlInput,
    exact = false,
    wrongWayMeters = 0,
    roadHazards?: readonly RoadHazard[],
    combat?: CombatState,
  ): void {
    if (!exact && simTime - this.lastSampleSimTime < 1 / this.frameRing.sampleRateHz - 1e-4) {
      return;
    }
    this.lastSampleSimTime = simTime;
    const frame = combat && copyCombat(combat);
    this.frameRing.pushState(simTime, originOffsetZ, distanceMeters, damage, pose, traffic, cargo, input, exact, wrongWayMeters, roadHazards, frame);

    if (this.clipState === 'recording' || this.clipState === 'postRoll') {
      this.clip.pushState(simTime, originOffsetZ, distanceMeters, damage, pose, traffic, cargo, input, exact, wrongWayMeters, roadHazards, frame);
      if (this.clipState === 'postRoll' && simTime >= this.postRollUntil) this.clipState = 'sealed';
    }
  }

  /** 险情开始：钉住前 preRollSec 秒并继续录制 */
  onIncidentStart(simTime: number): void {
    this.clip.copyFrom(this.frameRing, simTime - this.preRollSec);
    this.clipState = 'recording';
  }

  /** 险情结束：继续多录 postRollSec 秒，便于看清避险后的车身姿态 */
  onIncidentEnd(simTime: number): void {
    if (this.clipState === 'recording') {
      this.clipState = 'postRoll';
      this.postRollUntil = simTime + this.postRollSec;
    }
  }

  /**
   * 结束驾驶：
   * - 若正在录制险情或后摇，补录精确终局帧（防止落在 30 Hz 采样间隙的碰撞被漏掉）
   * - 若未触发随机险情却发生碰撞终局（forcedCrash），钉住最近 preRollSec 秒供回放
   */
  onSessionEnd(
    simTime: number,
    originOffsetZ: number,
    distanceMeters: number,
    damage: Damage,
    pose: VehiclePose,
    traffic: readonly TrafficCar[],
    forcedCrash: boolean,
    cargo?: CargoPose | null,
    input?: ControlInput,
    wrongWayMeters = 0,
    enforcement = false,
    roadHazards?: readonly RoadHazard[],
    combat?: CombatState,
  ): void {
    const frame = combat && copyCombat(combat);
    if (forcedCrash) {
      this.frameRing.pushState(simTime, originOffsetZ, distanceMeters, damage, pose, traffic, cargo, input, true, wrongWayMeters, roadHazards, frame);
    }
    // 执法终局必须能看到最后一次接触或逆行，不能播放很早之前已封存的险情。
    if (enforcement || (this.clipState === 'idle' && forcedCrash)) {
      this.clip.copyFrom(this.frameRing, simTime - (enforcement ? 10 : this.preRollSec));
      this.clipState = 'sealed';
    } else if (this.clipState === 'recording' || this.clipState === 'postRoll') {
      this.clip.pushState(simTime, originOffsetZ, distanceMeters, damage, pose, traffic, cargo, input, true, wrongWayMeters, roadHazards, frame);
      this.clipState = 'sealed';
    }
  }

  get hasReplay(): boolean {
    return this.clip.frameCount > 0;
  }

  getReplayRange(): { start: number; end: number } | null {
    return this.clip.getRange();
  }

  sampleReplay(time: number, spec: VehicleSpec): ReplaySample | null {
    return this.clip.sampleAt(time, spec);
  }

  clearRingOnly(): void {
    this.lastSampleSimTime = -1;
    this.frameRing.clear();
  }

  reset(): void {
    this.lastSampleSimTime = -1;
    this.clipState = 'idle';
    this.postRollUntil = 0;
    this.frameRing.clear();
    this.clip.clear();
    this.snapshots.clear();
  }
}
