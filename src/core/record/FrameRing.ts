import type { CombatSnapshot, CombatState } from '../combat/CombatSystem';
import type { SchedulerSnapshot } from '../scenarios/ScenarioScheduler';
import type { Damage } from '../model';
import { wheelCenter } from '../PlayerVehicles';
import type { DrivingHighlights } from '../scoring/DrivingHighlights';
import type { PhysicsSnapshot } from '../physics/PhysicsAdapter';
import { indexToKind, kindToIndex } from '../traffic/VehicleKinds';
import type { Lane, TrafficCar } from '../traffic/TrafficSystem';
import type { CargoPose, ControlInput, Quat, RoadHazard, RoadHazardKind, VehiclePose, VehicleSpec, WheelPose } from '../types';

/**
 * 30 Hz 回放环形缓存与险情快照仓库（对应 doc/architecture.md §5.7 & §10）
 * 用紧凑 TypedArray 存储最多 40 个对象 × N 秒的运动状态、车损、原点偏移与里程，
 * 避免每秒 30 次 structuredClone / 数组拷贝引发 GC 卡顿；回放时直接二分查找并插值读取。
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
  flags: number; // bit0: braking, bit1: oncoming, bit2..3: lane
}

export interface ReplaySample {
  combat?: CombatState;
  time: number;
  originOffsetZ: number;
  distanceMeters: number;
  wrongWayMeters: number;
  damage: Damage;
  pose: VehiclePose;
  traffic: TrafficCar[];
  cargo: CargoPose | null;
  roadHazards: RoadHazard[];
  input: ControlInput;
}

/** 只导出有效采样。每帧索引依次记录时间、原点、里程和对象数。 */
export interface ReplayFrames {
  index: Float64Array;
  values: Float32Array;
  combat: (CombatState | undefined)[];
}

const FLOATS_PER_ACTOR = 10; // id, x, y, z, qx, qy, qz, qw, speedMs, flags
const DAMAGE_FLOATS = 4; // front, rear, left, right
const WHEELS_OFFSET = 19; // 转角、车速、接地位掩码、输入(3)、货物(9)、逆行距离、世界速度(3)
const HAZARDS_OFFSET = WHEELS_OFFSET + 4 * 2; // 27
const MAX_RECORDED_HAZARDS = 4;
const FLOATS_PER_HAZARD = 8; // id, kindIdx, lane, x, localZ, width, length, flags
const PLAYER_EXTRA_FLOATS = HAZARDS_OFFSET + MAX_RECORDED_HAZARDS * FLOATS_PER_HAZARD;

const HAZARD_KINDS: readonly RoadHazardKind[] = ['nails', 'banana', 'puddle', 'snow'];
const hazardKindToIdx = (kind: RoadHazardKind) => HAZARD_KINDS.indexOf(kind) + 1;
const idxToHazardKind = (idx: number): RoadHazardKind | null => HAZARD_KINDS[idx - 1] ?? null;
const skidKindToCode = (kind?: Exclude<RoadHazardKind, 'nails'>) =>
  kind === 'banana' ? 1 : kind === 'puddle' ? 2 : kind === 'snow' ? 3 : 0;
const codeToSkidKind = (code: number): Exclude<RoadHazardKind, 'nails'> | undefined =>
  code === 1 ? 'banana' : code === 2 ? 'puddle' : code === 3 ? 'snow' : undefined;

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpAngle(a: number, b: number, t: number): number {
  const diff = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  return a + diff * t;
}

function slerpQuat(
  ax: number,
  ay: number,
  az: number,
  aw: number,
  bx: number,
  by: number,
  bz: number,
  bw: number,
  t: number,
): Quat {
  let dot = ax * bx + ay * by + az * bz + aw * bw;
  if (dot < 0) {
    dot = -dot;
    bx = -bx;
    by = -by;
    bz = -bz;
    bw = -bw;
  }
  let x: number;
  let y: number;
  let z: number;
  let w: number;
  if (dot > 0.9995) {
    x = lerp(ax, bx, t);
    y = lerp(ay, by, t);
    z = lerp(az, bz, t);
    w = lerp(aw, bw, t);
  } else {
    const theta0 = Math.acos(Math.min(1, dot));
    const theta = theta0 * t;
    const sinTheta0 = Math.sin(theta0);
    const sinTheta = Math.sin(theta);
    const s0 = Math.cos(theta) - (dot * sinTheta) / sinTheta0;
    const s1 = sinTheta / sinTheta0;
    x = s0 * ax + s1 * bx;
    y = s0 * ay + s1 * by;
    z = s0 * az + s1 * bz;
    w = s0 * aw + s1 * bw;
  }
  const len = Math.hypot(x, y, z, w) || 1;
  return { x: x / len, y: y / len, z: z / len, w: w / len };
}

function replayWheels(spec: VehicleSpec, steer: number, data: Float32Array, a: number, b: number, t: number): WheelPose[] {
  const mask = data[(t < 1 ? a : b) + 2]!;
  const wheels: WheelPose[] = [];
  for (let i = 0; i < 4; i++) {
    const k = WHEELS_OFFSET + i * 2;
    const length = lerp(data[a + k + 1]!, data[b + k + 1]!, t);
    const suspensionLength = Number.isFinite(length) ? length : spec.suspensionRestLength;
    wheels.push({
      localPosition: wheelCenter(spec, i, suspensionLength),
      steering: i < 2 ? steer : 0,
      // 高速时相邻录像帧可相差超过半圈，按累计角度插值，不能取最短弧。
      rotation: lerp(data[a + k]!, data[b + k]!, t),
      suspensionLength,
      inContact: !!(mask & (1 << i)),
    });
  }
  return wheels;
}

export class FrameRing {
  readonly sampleRateHz: number;
  readonly durationSec: number;
  readonly maxActors: number;
  readonly capacity: number;

  private readonly timestamps: Float64Array;
  private readonly originOffsets: Float64Array;
  private readonly distances: Float64Array;
  private readonly actorCounts: Uint16Array;
  private readonly damages: Float32Array;
  private readonly playerExtra: Float32Array;
  private readonly data: Float32Array;
  private readonly combat: (CombatState | undefined)[];
  private readonly pinned?: Uint8Array;
  private writeIndex = 0;
  private count = 0;

  constructor(options?: { sampleRateHz?: number; durationSec?: number; maxActors?: number; preserveStart?: boolean }) {
    this.sampleRateHz = options?.sampleRateHz ?? 30;
    this.durationSec = options?.durationSec ?? 30;
    this.maxActors = options?.maxActors ?? 40;
    this.capacity = Math.ceil(this.sampleRateHz * this.durationSec);

    this.combat = new Array(this.capacity);
    this.timestamps = new Float64Array(this.capacity);
    this.originOffsets = new Float64Array(this.capacity);
    this.distances = new Float64Array(this.capacity);
    this.actorCounts = new Uint16Array(this.capacity);
    this.damages = new Float32Array(this.capacity * DAMAGE_FLOATS);
    this.playerExtra = new Float32Array(this.capacity * PLAYER_EXTRA_FLOATS);
    this.data = new Float32Array(this.capacity * this.maxActors * FLOATS_PER_ACTOR);
    if (options?.preserveStart && this.capacity >= 8) this.pinned = new Uint8Array(this.capacity);
  }

  private slotAt(logicalIndex: number): number {
    return (this.writeIndex - this.count + logicalIndex + this.capacity) % this.capacity;
  }

  private nextWriteSlot(simTime: number): { slot: number; overwrite: boolean } {
    if (this.count > 0) {
      const lastSlot = this.slotAt(this.count - 1);
      if (Math.abs(this.timestamps[lastSlot]! - simTime) < 1e-6) {
        return { slot: lastSlot, overwrite: true };
      }
    }
    if (this.pinned && this.count === this.capacity) this.thinClip();
    return { slot: this.writeIndex, overwrite: false };
  }

  /** 极长险情只在钉住的片段中稀疏采样。保留起点、精确动作和接触帧，实时环仍按原速滚动。 */
  private thinClip(): void {
    const pinned = this.pinned!;
    const stride = this.maxActors * FLOATS_PER_ACTOR;
    // 每次将写满的连续数组原地压缩。异常连续冲击占满所有槽位时仍留出新帧空间。
    const dense = pinned.reduce((sum,v) => sum + v,0) >= this.capacity * 0.75;
    let write = 1;
    let skip = true;
    for (let read=1; read<this.capacity; read++) {
      if (read < this.capacity - 1 && (!pinned[read] || dense)) {
        skip = !skip;
        if (!skip) continue;
      }
      this.timestamps[write] = this.timestamps[read]!;
      this.originOffsets[write] = this.originOffsets[read]!;
      this.distances[write] = this.distances[read]!;
      this.actorCounts[write] = this.actorCounts[read]!;
      this.combat[write] = this.combat[read];
      pinned[write] = pinned[read]!;
      this.damages.copyWithin(write * DAMAGE_FLOATS, read * DAMAGE_FLOATS, (read+1) * DAMAGE_FLOATS);
      this.playerExtra.copyWithin(write * PLAYER_EXTRA_FLOATS, read * PLAYER_EXTRA_FLOATS, (read+1) * PLAYER_EXTRA_FLOATS);
      this.data.copyWithin(write * stride, read * stride, (read+1) * stride);
      write++;
    }
    this.count = this.writeIndex = write;
  }

  private commitWrite(overwrite: boolean): void {
    if (overwrite) return;
    this.writeIndex = (this.writeIndex + 1) % this.capacity;
    if (this.count < this.capacity) {
      this.count++;
    }
  }

  /** 零临时对象写入当前帧完整模拟状态（位置统一存相对当前 originOffsetZ 的局部 z，防长距离精度丢失） */
  pushState(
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
    const { slot, overwrite } = this.nextWriteSlot(simTime);
    if (this.pinned && (!overwrite || exact)) this.pinned[slot] = Number(exact);
    const n = Math.min(1 + traffic.length, this.maxActors);

    this.timestamps[slot] = simTime;
    this.originOffsets[slot] = originOffsetZ;
    this.distances[slot] = distanceMeters;
    this.actorCounts[slot] = n;
    this.combat[slot] = combat;

    const dBase = slot * DAMAGE_FLOATS;
    this.damages[dBase] = damage.front;
    this.damages[dBase + 1] = damage.rear;
    this.damages[dBase + 2] = damage.left;
    this.damages[dBase + 3] = damage.right;

    const pBase = slot * PLAYER_EXTRA_FLOATS;
    this.playerExtra[pBase] = pose.steerAngle;
    this.playerExtra[pBase + 1] = pose.speedKmh;
    let contactMask = 0;
    for (let i = 0; i < 4; i++) {
      const wheel = pose.wheels[i];
      const k = pBase + WHEELS_OFFSET + i * 2;
      this.playerExtra[k] = wheel?.rotation ?? 0;
      this.playerExtra[k + 1] = wheel?.suspensionLength ?? NaN;
      if (wheel?.inContact) contactMask |= 1 << i;
    }
    this.playerExtra[pBase + 2] = contactMask;
    this.playerExtra[pBase + 3] = input?.throttle ?? 0;
    this.playerExtra[pBase + 4] = input?.brake ?? 0;
    this.playerExtra[pBase + 5] = input?.steer ?? 0;
    this.playerExtra[pBase + 6] = cargo ? 1 : 0;
    this.playerExtra[pBase + 15] = wrongWayMeters;
    this.playerExtra[pBase + 16] = pose.linearVelocity.x;
    this.playerExtra[pBase + 17] = pose.linearVelocity.y;
    this.playerExtra[pBase + 18] = pose.linearVelocity.z;
    if (cargo) {
      this.playerExtra[pBase + 7] = cargo.x;
      this.playerExtra[pBase + 8] = cargo.y;
      this.playerExtra[pBase + 9] = originOffsetZ - cargo.s;
      this.playerExtra[pBase + 10] = cargo.rotation.x;
      this.playerExtra[pBase + 11] = cargo.rotation.y;
      this.playerExtra[pBase + 12] = cargo.rotation.z;
      this.playerExtra[pBase + 13] = cargo.rotation.w;
      this.playerExtra[pBase + 14] = cargo.speed;
    }
    for (let hIdx = 0; hIdx < MAX_RECORDED_HAZARDS; hIdx++) {
      const hz = roadHazards?.[hIdx];
      const ho = pBase + HAZARDS_OFFSET + hIdx * FLOATS_PER_HAZARD;
      if (!hz) {
        this.playerExtra[ho + 1] = 0;
        continue;
      }
      this.playerExtra[ho] = hz.id;
      this.playerExtra[ho + 1] = hazardKindToIdx(hz.kind);
      this.playerExtra[ho + 2] = hz.lane;
      this.playerExtra[ho + 3] = hz.x;
      this.playerExtra[ho + 4] = originOffsetZ - hz.s;
      this.playerExtra[ho + 5] = hz.width;
      this.playerExtra[ho + 6] = hz.length;
      this.playerExtra[ho + 7] = (hz.redLaneHint ? 1 : 0) | (hz.triggered ? 2 : 0);
    }

    // 槽位 0：玩家自车（id = 0）
    const base = slot * this.maxActors * FLOATS_PER_ACTOR;
    this.data[base] = 0;
    this.data[base + 1] = pose.position.x;
    this.data[base + 2] = pose.position.y;
    this.data[base + 3] = pose.position.z;
    this.data[base + 4] = pose.rotation.x;
    this.data[base + 5] = pose.rotation.y;
    this.data[base + 6] = pose.rotation.z;
    this.data[base + 7] = pose.rotation.w;
    this.data[base + 8] = pose.forwardSpeedMs;
    this.data[base + 9] =
      (input?.sirenActive ? 512 : 0) |
      (pose.braking ? 1 : 0) |
      (pose.reversing ? 2 : 0) |
      (pose.brakeFailed ? 4 : 0) |
      (pose.nailPunctured ? 8 : 0) |
      (pose.tireBlowout ? 16 : 0) |
      ((pose.blowoutSide ?? 1) > 0 ? 32 : 0) |
      (pose.skidding ? 64 : 0) |
      ((skidKindToCode(pose.skidKind) & 0x3) << 7);

    // 槽位 1..n-1：交通车
    for (let i = 1; i < n; i++) {
      const car = traffic[i - 1]!;
      const o = base + i * FLOATS_PER_ACTOR;
      const flags =
        (car.braking ? 1 : 0) |
        (car.direction < 0 ? 2 : 0) |
        ((car.lane & 0x3) << 2) |
        (car.truck ? 16 : 0) |
        (car.loaded ? 32 : 0) |
        ((kindToIndex(car.kind ?? (car.truck ? 'truck' : 'sedan')) & 0xf) << 6) |
        (car.hazardLights ? 1024 : 0) |
        (car.reversing ? 2048 : 0) |
        (car.wrongWay ? 4096 : 0) |
        (car.rogue ? 8192 : 0) |
        (car.smashed ? 16384 : 0) |
        (car.honking ? 32768 : 0) |
        (car.blockade ? 65536 : 0) |
        (car.tethered ? 2097152 : 0) |
        (car.indicator === -1 ? 524288 : car.indicator === 1 ? 1048576 : 0) |
        (car.wrecked ? 131072 : 0) | (car.exploded ? 262144 : 0);
      this.data[o] = car.id;
      this.data[o + 1] = car.x;
      this.data[o + 2] = car.launchY ?? 0;
      this.data[o + 3] = originOffsetZ - car.s;
      this.data[o + 4] = car.launchPitch ?? 0;
      this.data[o + 5] = Math.sin(car.yaw * 0.5);
      this.data[o + 6] = car.launchRoll ?? 0;
      this.data[o + 7] = Math.cos(car.yaw * 0.5);
      this.data[o + 8] = car.speed;
      this.data[o + 9] = flags;
    }

    this.commitWrite(overwrite);
  }

  /** 将另一份环形缓存中 simTime >= minTime 的帧按时间顺序复制到当前缓存（用于钉住险情前 5 秒） */
  copyFrom(source: FrameRing, minTime: number): void {
    this.clear();
    if (source.count === 0 || source.maxActors !== this.maxActors) return;
    const stride = this.maxActors * FLOATS_PER_ACTOR;
    const startIdx = source.lowerBound(minTime);
    for (let i = startIdx; i < source.count; i++) {
      const srcSlot = source.slotAt(i);
      if (this.pinned && this.count === this.capacity) this.thinClip();
      const dstSlot = this.writeIndex;
      if (this.pinned) this.pinned[dstSlot] = 0;
      this.timestamps[dstSlot] = source.timestamps[srcSlot]!;
      this.originOffsets[dstSlot] = source.originOffsets[srcSlot]!;
      this.distances[dstSlot] = source.distances[srcSlot]!;
      this.combat[dstSlot] = source.combat[srcSlot];
      this.actorCounts[dstSlot] = source.actorCounts[srcSlot]!;

      const sd = srcSlot * DAMAGE_FLOATS;
      const dd = dstSlot * DAMAGE_FLOATS;
      this.damages.set(source.damages.subarray(sd, sd + DAMAGE_FLOATS), dd);

      const sp = srcSlot * PLAYER_EXTRA_FLOATS;
      const dp = dstSlot * PLAYER_EXTRA_FLOATS;
      this.playerExtra.set(source.playerExtra.subarray(sp, sp + PLAYER_EXTRA_FLOATS), dp);

      const sa = srcSlot * stride;
      const da = dstSlot * stride;
      this.data.set(source.data.subarray(sa, sa + stride), da);

      this.commitWrite(false);
    }
  }

  getRange(): { start: number; end: number } | null {
    if (this.count === 0) return null;
    return {
      start: this.timestamps[this.slotAt(0)]!,
      end: this.timestamps[this.slotAt(this.count - 1)]!,
    };
  }

  /** 二分查找首个时间戳 >= time 的逻辑下标 */
  private lowerBound(time: number): number {
    let lo = 0;
    let hi = this.count;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (this.timestamps[this.slotAt(mid)]! < time) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  /** 二分定位并在相邻两帧间线性/球面插值，返回可直接喂给渲染层的状态 */
  sampleAt(time: number, spec: VehicleSpec): ReplaySample | null {
    if (this.count === 0) return null;

    let idxA: number;
    let idxB: number;
    let t: number;

    const firstTime = this.timestamps[this.slotAt(0)]!;
    const lastTime = this.timestamps[this.slotAt(this.count - 1)]!;
    if (time <= firstTime || this.count === 1) {
      idxA = idxB = 0;
      t = 0;
    } else if (time >= lastTime) {
      idxA = idxB = this.count - 1;
      t = 0;
    } else {
      const hi = this.lowerBound(time);
      idxB = hi;
      const tB = this.timestamps[this.slotAt(idxB)]!;
      // 车辆增减在记录帧生效。刚好命中时不能继续沿用上一帧的车辆列表。
      idxA = time === tB ? hi : hi - 1;
      const tA = this.timestamps[this.slotAt(idxA)]!;
      t = tB > tA ? (time - tA) / (tB - tA) : 0;
    }

    const slotA = this.slotAt(idxA);
    const slotB = this.slotAt(idxB);
    const originA = this.originOffsets[slotA]!;
    const originB = this.originOffsets[slotB]!;
    const originOffsetZ = t < 0.5 ? originA : originB;
    const distanceMeters = lerp(this.distances[slotA]!, this.distances[slotB]!, t);

    const dA = slotA * DAMAGE_FLOATS;
    const dB = slotB * DAMAGE_FLOATS;
    // 碰撞计损为阶跃，正常采样间隔内不得提前显示下一帧损伤。
    const damageT = (this.pinned || this.timestamps[slotB]! - this.timestamps[slotA]! <= 0.05) && t < 1 ? 0 : t;
    const damage: Damage = {
      front: lerp(this.damages[dA]!, this.damages[dB]!, damageT),
      rear: lerp(this.damages[dA + 1]!, this.damages[dB + 1]!, damageT),
      left: lerp(this.damages[dA + 2]!, this.damages[dB + 2]!, damageT),
      right: lerp(this.damages[dA + 3]!, this.damages[dB + 3]!, damageT),
    };

    const pA = slotA * PLAYER_EXTRA_FLOATS;
    const pB = slotB * PLAYER_EXTRA_FLOATS;
    const steerAngle = lerp(this.playerExtra[pA]!, this.playerExtra[pB]!, t);
    const speedKmh = lerp(this.playerExtra[pA + 1]!, this.playerExtra[pB + 1]!, t);
    const e = this.playerExtra;
    const p = t < 1 ? pA : pB;
    const input = { throttle: e[p + 3]!, brake: e[p + 4]!, steer: e[p + 5]! };
    let cargo: CargoPose | null = null;
    if (e[p + 6]) {
      const a = e[pA + 6] ? pA : pB;
      const b = e[pB + 6] ? pB : pA;
      cargo = {
        x: lerp(e[a + 7]!, e[b + 7]!, t),
        y: lerp(e[a + 8]!, e[b + 8]!, t),
        s: lerp((a === pA ? originA : originB) - e[a + 9]!, (b === pB ? originB : originA) - e[b + 9]!, t),
        rotation: slerpQuat(e[a + 10]!, e[a + 11]!, e[a + 12]!, e[a + 13]!,
          e[b + 10]!, e[b + 11]!, e[b + 12]!, e[b + 13]!, t),
        speed: lerp(e[a + 14]!, e[b + 14]!, t),
      };
    }

    const stride = this.maxActors * FLOATS_PER_ACTOR;
    const baseA = slotA * stride;
    const baseB = slotB * stride;
    const countA = this.actorCounts[slotA]!;
    const countB = this.actorCounts[slotB]!;

    // 在 Float64 全局沿路坐标 s 下插值，跨浮动原点平移也不会跳帧
    const playerSA = originA - this.data[baseA + 3]!;
    const playerSB = originB - this.data[baseB + 3]!;
    const playerS = lerp(playerSA, playerSB, t);
    const forwardSpeedMs = lerp(this.data[baseA + 8]!, this.data[baseB + 8]!, t);
    const playerFlags = this.data[t < 1 ? baseA + 9 : baseB + 9]!;
    const rotation = slerpQuat(
      this.data[baseA + 4]!,
      this.data[baseA + 5]!,
      this.data[baseA + 6]!,
      this.data[baseA + 7]!,
      this.data[baseB + 4]!,
      this.data[baseB + 5]!,
      this.data[baseB + 6]!,
      this.data[baseB + 7]!,
      t,
    );

    const pose: VehiclePose = {
      position: {
        x: lerp(this.data[baseA + 1]!, this.data[baseB + 1]!, t),
        y: lerp(this.data[baseA + 2]!, this.data[baseB + 2]!, t),
        z: originOffsetZ - playerS,
      },
      rotation,
      linearVelocity: {
        x: lerp(e[pA + 16]!, e[pB + 16]!, t),
        y: lerp(e[pA + 17]!, e[pB + 17]!, t),
        z: lerp(e[pA + 18]!, e[pB + 18]!, t),
      },
      angularVelocity: { x: 0, y: 0, z: 0 },
      forwardSpeedMs,
      speedKmh,
      steerAngle,
      braking: (playerFlags & 1) !== 0,
      reversing: (playerFlags & 2) !== 0,
      brakeFailed: (playerFlags & 4) !== 0,
      nailPunctured: (playerFlags & 8) !== 0,
      tireBlowout: (playerFlags & 16) !== 0,
      blowoutSide: (playerFlags & 32) !== 0 ? 1 : -1,
      skidding: (playerFlags & 64) !== 0,
      skidKind: codeToSkidKind((playerFlags >> 7) & 0x3),
      wheels: replayWheels(spec, steerAngle, e, pA, pB, t),
    };

    const roadHazards: RoadHazard[] = [];
    const hOrigin = t < 1 ? originA : originB;
    for (let hIdx = 0; hIdx < MAX_RECORDED_HAZARDS; hIdx++) {
      const ho = p + HAZARDS_OFFSET + hIdx * FLOATS_PER_HAZARD;
      const kind = idxToHazardKind(Math.round(e[ho + 1]!));
      if (!kind) continue;
      const hFlags = Math.round(e[ho + 7]!);
      roadHazards.push({
        id: Math.round(e[ho]!),
        kind,
        lane: Math.max(0, Math.min(2, Math.round(e[ho + 2]!))) as 0 | 1 | 2,
        x: e[ho + 3]!,
        s: hOrigin - e[ho + 4]!,
        width: e[ho + 5]!,
        length: e[ho + 6]!,
        redLaneHint: (hFlags & 1) !== 0,
        triggered: (hFlags & 2) !== 0,
      });
    }

    const traffic: TrafficCar[] = [];
    for (let i = 1; i < countA; i++) {
      const oA = baseA + i * FLOATS_PER_ACTOR;
      const id = this.data[oA]!;
      let oB = -1;
      if (i < countB && this.data[baseB + i * FLOATS_PER_ACTOR] === id) {
        oB = baseB + i * FLOATS_PER_ACTOR;
      } else {
        for (let j = 1; j < countB; j++) {
          const cand = baseB + j * FLOATS_PER_ACTOR;
          if (this.data[cand] === id) {
            oB = cand;
            break;
          }
        }
      }

      const sA = originA - this.data[oA + 3]!;
      const xA = this.data[oA + 1]!;
      const yA = this.data[oA + 2]!;
      const pitchA = this.data[oA + 4]!;
      const rollA = this.data[oA + 6]!;
      const yawA = 2 * Math.atan2(this.data[oA + 5]!, this.data[oA + 7]!);
      const speedA = this.data[oA + 8]!;
      const flagsA = this.data[oA + 9]!;

      let s = sA;
      let x = xA;
      let launchY = yA;
      let launchPitch = pitchA;
      let launchRoll = rollA;
      let yaw = yawA;
      let speed = speedA;
      let flags = flagsA;

      if (oB !== -1) {
        const sB = originB - this.data[oB + 3]!;
        // 车流在雾外回收时会瞬间跨越数百米，此时直接切换而不横穿画面插值
        if (Math.abs(sB - sA) > 100) {
          if (t >= 0.5) {
            s = sB;
            x = this.data[oB + 1]!;
            launchY = this.data[oB + 2]!;
            launchPitch = this.data[oB + 4]!;
            launchRoll = this.data[oB + 6]!;
            yaw = 2 * Math.atan2(this.data[oB + 5]!, this.data[oB + 7]!);
            speed = this.data[oB + 8]!;
            flags = this.data[oB + 9]!;
          }
        } else {
          const yawB = 2 * Math.atan2(this.data[oB + 5]!, this.data[oB + 7]!);
          s = lerp(sA, sB, t);
          x = lerp(xA, this.data[oB + 1]!, t);
          launchY = lerp(yA, this.data[oB + 2]!, t);
          launchPitch = lerp(pitchA, this.data[oB + 4]!, t);
          launchRoll = lerp(rollA, this.data[oB + 6]!, t);
          yaw = lerpAngle(yawA, yawB, t);
          speed = lerp(speedA, this.data[oB + 8]!, t);
          flags = t < 1 ? flagsA : this.data[oB + 9]!;
        }
      }

      const direction: 1 | -1 = (flags & 2) !== 0 ? -1 : 1;
      const lane = ((flags >> 2) & 0x3) as Lane;
      const kind = indexToKind((flags >> 6) & 0xf);
      const isTruck = (flags & 16) !== 0 || kind === 'truck';
      traffic.push({
        id,
        lane,
        direction,
        s,
        prevS: s,
        x,
        prevX: x,
        speed,
        cruise: speed,
        yaw,
        braking: (flags & 1) !== 0,
        truck: isTruck,
        loaded: (flags & 32) !== 0,
        kind,
        hazardLights: (flags & 1024) !== 0,
        reversing: (flags & 2048) !== 0,
        wrongWay: (flags & 4096) !== 0,
        rogue: (flags & 8192) !== 0,
        smashed: (flags & 16384) !== 0,
        honking: (flags & 32768) !== 0,
        blockade: (flags & 65536) !== 0,
        wrecked: (flags & 131072) !== 0,
        exploded: (flags & 262144) !== 0,
        tethered: !!(flags & 2097152),
        indicator: flags & 524288 ? -1 : flags & 1048576 ? 1 : undefined,
        launchY,
        launchPitch,
        launchRoll,
        cooldown: 0,
      });
    }

    // 离散事件从发生帧起生效，飞行中的弹道按绝对路程插值。
    const older = this.combat[slotA];
    const newer = this.combat[slotB];
    const combat = older && copyCombat(older);
    if (combat?.pursuit) {
      const target = traffic.find(c => c.id === combat.pursuit!.targetId);
      if (target && (combat.pursuit.end === null || target.smashed)) target.boss = combat.pursuit.boss;
      if (target && combat.pursuit.end === null) {
        target.bounty = combat.pursuit.bounty;
        target.hp = combat.pursuit.hp;
      }
    }
    if (combat && newer) for (const shot of combat.projectiles) {
      const next = newer.projectiles.find(p => p.id === shot.id);
      if (next) {
        shot.s = lerp(shot.s, next.s, t);
        shot.x = lerp(shot.x, next.x, t);
        shot.age = lerp(shot.age, next.age, t);
      }
    }
    return {
      combat,
      time: lerp(this.timestamps[slotA]!, this.timestamps[slotB]!, t),
      originOffsetZ,
      distanceMeters,
      wrongWayMeters: lerp(e[pA + 15]!, e[pB + 15]!, t),
      damage,
      pose,
      traffic,
      cargo,
      roadHazards,
      input: playerFlags & 512 ? { ...input, sirenActive: true } : input,
    };
  }

  get frameCount(): number {
    return this.count;
  }

  exportFrames(): ReplayFrames {
    const index = new Float64Array(this.count*4);
    const combat: ReplayFrames['combat'] = [];
    let length = this.count*(DAMAGE_FLOATS+PLAYER_EXTRA_FLOATS);
    for (let i=0;i<this.count;i++) {
      const slot = this.slotAt(i), actors = this.actorCounts[slot]!;
      index.set([this.timestamps[slot]!,this.originOffsets[slot]!,this.distances[slot]!,actors],i*4);
      length += actors*FLOATS_PER_ACTOR;
      combat.push(this.combat[slot]);
    }
    const values = new Float32Array(length);
    let at = 0;
    const append = (array:Float32Array, start:number, size:number) => {
      values.set(array.subarray(start,start+size),at);
      at += size;
    };
    for (let i=0;i<this.count;i++) {
      const slot = this.slotAt(i);
      append(this.damages,slot*DAMAGE_FLOATS,DAMAGE_FLOATS);
      append(this.playerExtra,slot*PLAYER_EXTRA_FLOATS,PLAYER_EXTRA_FLOATS);
      append(this.data,slot*this.maxActors*FLOATS_PER_ACTOR,this.actorCounts[slot]!*FLOATS_PER_ACTOR);
    }
    return {index,values,combat};
  }

  /** v1 保存 30 Hz、最多 45 秒容量的片段。长险情沿用原始稀疏时间戳，仍可二分定位。 */
  static fromFrames({index,values,combat}:ReplayFrames): FrameRing {
    const count = index.length/4;
    const invalid = () => new Error('Invalid replay frames');
    if (!(index instanceof Float64Array) || !(values instanceof Float32Array) ||
      !Number.isInteger(count) || count<2 || count>1350 ||
      !Array.isArray(combat) || combat.length!==count) throw invalid();
    let maxActors = 1, total = 0;
    for (let i=0;i<count;i++) {
      const time = index[i*4]!, actors = index[i*4+3]!;
      if (!Number.isFinite(time) || time<0 || (i>0 && time<=index[i*4-4]!) ||
          !Number.isFinite(index[i*4+1]) || !Number.isFinite(index[i*4+2]) ||
          !Number.isInteger(actors) || actors<1 || actors>44) throw invalid();
      maxActors = Math.max(maxActors,actors);
      total += DAMAGE_FLOATS+PLAYER_EXTRA_FLOATS+actors*FLOATS_PER_ACTOR;
    }
    if (values.length!==total) throw invalid();
    // 与原录像使用同样的阶跃车损，长险情降采样后也不提前显示碰撞。
    const ring = new FrameRing({durationSec:Math.ceil(count/30),maxActors,preserveStart:true});
    let at = 0;
    const copy = (array:Float32Array, start:number, size:number) => {
      array.set(values.subarray(at,at+size),start);
      at += size;
    };
    for (let i=0;i<count;i++) {
      const actors = index[i*4+3]!;
      ring.timestamps[i] = index[i*4]!;
      ring.originOffsets[i] = index[i*4+1]!;
      ring.distances[i] = index[i*4+2]!;
      ring.actorCounts[i] = actors;
      const state = combat[i];
      ring.combat[i] = state ? copyCombat(state) : undefined;
      copy(ring.damages,i*DAMAGE_FLOATS,DAMAGE_FLOATS);
      copy(ring.playerExtra,i*PLAYER_EXTRA_FLOATS,PLAYER_EXTRA_FLOATS);
      copy(ring.data,i*maxActors*FLOATS_PER_ACTOR,actors*FLOATS_PER_ACTOR);
    }
    if (!ring.data.every(Number.isFinite) || !ring.damages.every(Number.isFinite)) throw invalid();
    for (let i=0;i<ring.playerExtra.length;i++) {
      const field = i%PLAYER_EXTRA_FLOATS;
      // 没有轮姿的旧采样允许悬挂长度使用 NaN，其余字段必须为有限值。
      if (field>WHEELS_OFFSET && field<HAZARDS_OFFSET && (field-WHEELS_OFFSET)%2===1) continue;
      if (!Number.isFinite(ring.playerExtra[i])) throw invalid();
    }
    ring.count = count;
    ring.writeIndex = count%ring.capacity;
    return ring;
  }

  /** 精确估算 TypedArray 占用字节数 */
  get byteLength(): number {
    return (
      this.timestamps.byteLength +
      this.originOffsets.byteLength +
      this.distances.byteLength +
      this.actorCounts.byteLength +
      this.damages.byteLength +
      this.playerExtra.byteLength +
      this.data.byteLength + (this.pinned?.byteLength ?? 0)
    );
  }

  clear(): void {
    this.combat.fill(undefined);
    this.writeIndex = 0;
    this.count = 0;
  }
}

/** 同一采样的两个回放缓冲区共享一份只读数据。 */
export function copyCombat(state: CombatState): CombatState {
  return {
    slots: [
      state.slots[0] ? { ...state.slots[0] } : null,
      state.slots[1] ? { ...state.slots[1] } : null,
      state.slots[2] ? { ...state.slots[2] } : null,
    ], selected: state.selected,
    boxes: state.boxes.map(box => ({ ...box, reward: box.reward && { ...box.reward } })),
    cargoDrops: state.cargoDrops?.map(d => ({ ...d })),
    mission: state.mission && { ...state.mission },
    pit: state.pit && { ...state.pit },
    shieldSec: state.shieldSec,
    lastLaunch: state.lastLaunch && { ...state.lastLaunch },
    projectiles: state.projectiles.map(p => ({ ...p })),
    pursuit: state.pursuit && { ...state.pursuit },
    lock: state.lock && { ...state.lock },
  };
}

export interface IncidentSnapshotEntry {
  sirenActive?: boolean;
  combat?: CombatSnapshot;
  schedule?: SchedulerSnapshot;
  rampMeters?: number;
  highlights?: DrivingHighlights;
  incidentId: string;
  wrongWayMeters?: number;
  physics: PhysicsSnapshot;
  originOffsetZ: number;
  traffic: TrafficCar[];
  roadHazards?: RoadHazard[];
  damage?: Damage;
  rngState?: number;
  completedCount?: number;
}

export class IncidentSnapshotStore {
  private readonly entries = new Map<string, IncidentSnapshotEntry>();
  private readonly maxEntries: number;

  private bytes = 0;

  constructor(maxEntries = Infinity) {
    this.maxEntries = maxEntries;
  }

  save(entry: IncidentSnapshotEntry): void {
    if (this.entries.size >= this.maxEntries && !this.entries.has(entry.incidentId)) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey !== undefined) {
        this.bytes -= this.entries.get(oldestKey)!.physics.worldBytes.byteLength;
        this.entries.delete(oldestKey);
      }
    }
    this.bytes -= this.entries.get(entry.incidentId)?.physics.worldBytes.byteLength ?? 0;
    this.bytes += entry.physics.worldBytes.byteLength;
    this.entries.set(entry.incidentId, entry);
  }

  get(incidentId: string): IncidentSnapshotEntry | undefined {
    return this.entries.get(incidentId);
  }

  get size(): number {
    return this.entries.size;
  }

  get totalBytes(): number {
    return this.bytes;
  }

  clear(): void {
    this.entries.clear();
    this.bytes = 0;
  }
}
