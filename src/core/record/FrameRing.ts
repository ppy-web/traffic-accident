import type { TrafficCar } from '../traffic/TrafficSystem';
import type { PhysicsSnapshot } from '../physics/PhysicsAdapter';

/**
 * 30 Hz 回放环形缓存与险情快照仓库（对应 doc/architecture.md §5.7 & §10 M0 内存验证）
 * 用紧凑 TypedArray 存储最多 40 个对象 × 30 s 的运动状态，避免产生大量短期 JS 对象引发 GC 卡顿。
 */
export interface ReplayActorSample {
  id: number;
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  speedMs: number;
  flags: number; // bit0: braking, bit1..3: damageLevel
}

const FLOATS_PER_ACTOR = 10; // id, x, y, z, qx, qy, qz, qw, speedMs, flags

export class FrameRing {
  readonly sampleRateHz: number;
  readonly durationSec: number;
  readonly maxActors: number;
  readonly capacity: number;

  private readonly timestamps: Float64Array;
  private readonly actorCounts: Uint16Array;
  private readonly data: Float32Array;
  private writeIndex = 0;
  private count = 0;

  constructor(options?: { sampleRateHz?: number; durationSec?: number; maxActors?: number }) {
    this.sampleRateHz = options?.sampleRateHz ?? 30;
    this.durationSec = options?.durationSec ?? 30;
    this.maxActors = options?.maxActors ?? 40;
    this.capacity = Math.ceil(this.sampleRateHz * this.durationSec);

    this.timestamps = new Float64Array(this.capacity);
    this.actorCounts = new Uint16Array(this.capacity);
    this.data = new Float32Array(this.capacity * this.maxActors * FLOATS_PER_ACTOR);
  }

  push(simTime: number, actors: readonly ReplayActorSample[]): void {
    const slot = this.writeIndex;
    const n = Math.min(actors.length, this.maxActors);
    this.timestamps[slot] = simTime;
    this.actorCounts[slot] = n;

    const base = slot * this.maxActors * FLOATS_PER_ACTOR;
    for (let i = 0; i < n; i++) {
      const a = actors[i]!;
      const o = base + i * FLOATS_PER_ACTOR;
      this.data[o] = a.id;
      this.data[o + 1] = a.x;
      this.data[o + 2] = a.y;
      this.data[o + 3] = a.z;
      this.data[o + 4] = a.qx;
      this.data[o + 5] = a.qy;
      this.data[o + 6] = a.qz;
      this.data[o + 7] = a.qw;
      this.data[o + 8] = a.speedMs;
      this.data[o + 9] = a.flags;
    }

    this.writeIndex = (this.writeIndex + 1) % this.capacity;
    if (this.count < this.capacity) {
      this.count++;
    }
  }

  get frameCount(): number {
    return this.count;
  }

  /** 精确估算 TypedArray 占用字节数 */
  get byteLength(): number {
    return this.timestamps.byteLength + this.actorCounts.byteLength + this.data.byteLength;
  }

  clear(): void {
    this.writeIndex = 0;
    this.count = 0;
  }
}

export interface IncidentSnapshotEntry {
  incidentId: string;
  physics: PhysicsSnapshot;
  originOffsetZ: number;
  traffic: TrafficCar[];
}

export class IncidentSnapshotStore {
  private readonly entries = new Map<string, IncidentSnapshotEntry>();
  private readonly maxEntries: number;

  constructor(maxEntries = 60) {
    this.maxEntries = maxEntries;
  }

  save(entry: IncidentSnapshotEntry): void {
    if (this.entries.size >= this.maxEntries && !this.entries.has(entry.incidentId)) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey !== undefined) {
        this.entries.delete(oldestKey);
      }
    }
    this.entries.set(entry.incidentId, entry);
  }

  get(incidentId: string): IncidentSnapshotEntry | undefined {
    return this.entries.get(incidentId);
  }

  get size(): number {
    return this.entries.size;
  }

  get totalBytes(): number {
    let bytes = 0;
    for (const entry of this.entries.values()) {
      bytes += entry.physics.worldBytes.byteLength;
    }
    return bytes;
  }

  clear(): void {
    this.entries.clear();
  }
}
