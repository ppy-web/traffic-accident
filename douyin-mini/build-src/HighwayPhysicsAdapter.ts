import {
  TRUCK_LENGTH,
  vehicleHeight,
  vehicleLength,
  vehicleWidth,
  type TrafficCar,
} from '../../src/core/traffic/TrafficSystem';
import { CARGO_EDGE, DEFAULT_SEDAN_SPEC, type CargoPose, type ControlInput, type Quat, type VehiclePose, type VehicleSpec, type Vec3, type WheelPose } from '../../src/core/types';
import { HIGHWAY_SPEC, TOTAL_ROAD_WIDTH } from '../../src/core/world/HighwayConfig';
import { GORE_WIDTH, RAMP_APPROACH, RAMP_HALF_WIDTH, RAMP_LENGTH, ROAD_EDGE, rampAt, rampCenterX, rampOuterX } from '../../src/core/world/StageTimeline';
import type { DamageRegion } from '../../src/core/model';
import type { Impact, PhysicsAdapter, PhysicsSnapshot } from '../../src/core/physics/PhysicsAdapter';
import { DriveControls, REVERSE_LIMIT_MS, type SlipperyKind } from '../../src/core/physics/DriveControls';

const BOOST_ENGINE_MULTIPLIER = 1.6;

interface CargoBody {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  wx: number;
  wy: number;
  wz: number;
  rot: Quat;
}

interface TrafficBox {
  id: number;
  x: number;
  z: number;
  prevX: number;
  prevZ: number;
  vx: number;
  vz: number;
  halfW: number;
  halfH: number;
  halfL: number;
  yaw: number;
  kind: string;
}

interface SavedState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  omegaY: number;
  pitch: number;
  roll: number;
  pitchVel: number;
  rollVel: number;
  steerAngle: number;
  wheelRoll: number;
  braking: boolean;
  controls: ReturnType<DriveControls['snapshot']>;
  cargo: CargoBody | null;
  distanceMeters: number;
  capturedAtSimTime: number;
  rampSplitZ?: number;
}

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

function encodeJsonBytes(obj: unknown): Uint8Array {
  const str = JSON.stringify(obj);
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) out[i] = str.charCodeAt(i) & 0xff;
  return out;
}

function decodeJsonBytes<T>(bytes: Uint8Array): T {
  let str = '';
  for (let i = 0; i < bytes.length; i++) str += String.fromCharCode(bytes[i]!);
  return JSON.parse(str) as T;
}

function quatFromEulerYXZ(pitch: number, yaw: number, roll: number): Quat {
  const cy = Math.cos(yaw * 0.5);
  const sy = Math.sin(yaw * 0.5);
  const cx = Math.cos(pitch * 0.5);
  const sx = Math.sin(pitch * 0.5);
  const cz = Math.cos(roll * 0.5);
  const sz = Math.sin(roll * 0.5);
  return {
    w: cy * cx * cz + sy * sx * sz,
    x: cy * sx * cz + sy * cx * sz,
    y: sy * cx * cz - cy * sx * sz,
    z: cy * cx * sz - sy * sx * cz,
  };
}

function mulQuat(a: Quat, b: Quat): Quat {
  return {
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
  };
}

function normalizeQuat(q: Quat): Quat {
  const len = Math.hypot(q.x, q.y, q.z, q.w) || 1;
  return { x: q.x / len, y: q.y / len, z: q.z / len, w: q.w / len };
}

/**
 * 纯 JS 高速公路四轮车辆物理适配器（零 WASM / 零 Base64）。
 * 实现完整 PhysicsAdapter 接口，保持与原版 RapierAdapter 一致的右手坐标系（前进 -Z，右侧 +X，上方 +Y）
 * 及相同量级的碰撞冲量、悬挂姿态、倒车/断刹/爆胎/侧滑手感和确定性快照恢复。
 */
export class HighwayPhysicsAdapter implements PhysicsAdapter {
  readonly engineName = 'PureJS HighwayPhysics 1.0';

  private spec: VehicleSpec = DEFAULT_SEDAN_SPEC;
  private groundHalfWidth = 30;
  private groundHalfLength = 2500;

  private x = 0;
  private y = 0.72;
  private z = 0;
  private vx = 0;
  private vy = 0;
  private vz = 0;
  private yaw = 0;
  private omegaY = 0;
  private pitch = 0;
  private roll = 0;
  private pitchVel = 0;
  private rollVel = 0;

  private currentSteerAngle = 0;
  private currentBraking = false;
  private wheelRoll = 0;
  private lastInput: ControlInput = { throttle: 0, brake: 0, steer: 0 };
  private longAccel = 0;
  private latAccel = 0;

  private readonly controls = new DriveControls();
  private readonly traffic = new Map<number, TrafficBox>();
  private cargo: CargoBody | null = null;
  private stepImpacts: Impact[] = [];
  private hitCooldown = new Map<number, number>();
  private rampSplitZ: number | undefined;

  async init(): Promise<void> {
    this.dispose();
  }

  createRoadGround(width: number, length: number): void {
    this.groundHalfWidth = width / 2;
    this.groundHalfLength = length / 2;
    this.rampSplitZ = undefined;
  }

  syncExitRamp(distanceMeters: number | null, playerZ: number): void {
    const exit = distanceMeters === null ? null : rampAt(distanceMeters);
    this.rampSplitZ = exit === null ? undefined : playerZ - (exit - distanceMeters!);
  }

  spawnPlayerVehicle(spec: VehicleSpec, position: Vec3, initialSpeedKmh: number): void {
    this.spec = spec;
    this.cargo = null;
    this.traffic.clear();
    this.stepImpacts = [];
    this.hitCooldown.clear();
    this.controls.reset();
    this.currentSteerAngle = 0;
    this.currentBraking = false;
    this.wheelRoll = 0;
    this.longAccel = 0;
    this.latAccel = 0;

    const chassisY = position.y > 0 ? position.y : spec.wheelRadius + spec.suspensionRestLength * 0.72 + 0.08;
    const speedMs = Math.min(initialSpeedKmh, spec.maxSpeedKmh) / 3.6;

    this.x = position.x;
    this.y = chassisY;
    this.z = position.z;
    this.vx = 0;
    this.vy = 0;
    this.vz = -speedMs;
    this.yaw = 0;
    this.omegaY = 0;
    this.pitch = 0;
    this.roll = 0;
    this.pitchVel = 0;
    this.rollVel = 0;
    this.lastInput = { throttle: 0, brake: 0, steer: 0 };
  }

  recoverVehicle(position: Vec3, speedMs = 12): void {
    const spec = this.spec;
    if (!spec) return;
    const chassisY = position.y > 0 ? position.y : spec.wheelRadius + spec.suspensionRestLength * 0.72 + 0.08;
    this.x = position.x;
    this.y = chassisY;
    this.z = position.z;
    this.vx = 0;
    this.vy = 0;
    this.vz = -Math.max(0, speedMs);
    this.yaw = 0;
    this.omegaY = 0;
    this.pitch = 0;
    this.roll = 0;
    this.pitchVel = 0;
    this.rollVel = 0;
    this.currentSteerAngle = 0;
    this.currentBraking = false;
    this.controls.recover();
    this.hitCooldown.clear();
  }

  cruise(speedMs: number): void {
    this.vx = 0;
    this.vy = 0;
    this.vz = -speedMs;
    this.yaw = 0;
    this.omegaY = 0;
  }

  triggerNailPuncture(side: -1 | 1, delaySec = 2.2): void {
    this.controls.triggerNailPuncture(side, delaySec);
  }

  triggerSkid(kind: SlipperyKind, dir: -1 | 1, durationSec = 2.8): void {
    this.controls.triggerSkid(kind, dir, durationSec);
  }

  triggerRearImpact(dir: -1 | 1, closingSpeedMs: number): void {
    this.controls.triggerRearImpact(dir, closingSpeedMs);
  }

  private getForwardDir(): { x: number; z: number } {
    return { x: -Math.sin(this.yaw), z: -Math.cos(this.yaw) };
  }

  private getRightDir(): { x: number; z: number } {
    return { x: Math.cos(this.yaw), z: -Math.sin(this.yaw) };
  }

  private getForwardSpeedMs(): number {
    const f = this.getForwardDir();
    return this.vx * f.x + this.vz * f.z;
  }

  setVehicleControls(input: ControlInput, dt: number): void {
    const spec = this.spec;
    if (!spec) return;
    this.lastInput = { ...input };

    const forwardSpeedMs = this.getForwardSpeedMs();
    const speedKmh = Math.abs(forwardSpeedMs) * 3.6;

    const {
      drive,
      brake,
      sway,
      blowoutPull,
      blowoutActive,
      skidFactor,
      skidDir,
      skidKind,
      skidImpulse,
      impactSpinFactor,
      impactSpinDir,
      impactSpinStrength,
      impactSpinImpulse,
    } = this.controls.step(input, forwardSpeedMs, spec, dt);
    this.currentBraking = brake > 0.05;

  // 对齐 RapierAdapter 速度敏感转向曲线：低速大转角好调头，高速收窄防一碰就撞墙；
  // 同时也与 DriveControls 的 sway/blowoutPull 幅值（~0.01-0.023 rad）保持同一量级。
    const steerSpeedKmh = Math.max(0, this.controls.reversing ? -forwardSpeedMs : forwardSpeedMs) * 3.6;
    const baseSteer = spec.maxSteerRad / (1 + (steerSpeedKmh / 30) ** 2);
    const highSpeedSteer = (0.014 + 0.007 * clamp(1 - (steerSpeedKmh - 120) / 130, 0, 1))
      * (spec.highSpeedSteerScale ?? 1);
    const steer = clamp(input.steer, -1, 1);
    const fullLock = clamp((Math.abs(steer) - 0.7) / 0.3, 0, 1);
    const effectiveMaxSteer = Math.max(baseSteer, highSpeedSteer)
      + 0.30 * fullLock * clamp(1 - (steerSpeedKmh / 36) ** 2, 0, 1);

    let targetSteer = -steer * effectiveMaxSteer + sway + blowoutPull;
    if (sway && !blowoutActive && Math.abs(steer) < 0.1) {
      const fwd = this.getForwardDir();
      targetSteer += clamp(-fwd.x * fwd.z * 0.16, -0.009, 0.009) * (1 - 10 * Math.abs(steer));
    }
    const steerRate = (Math.abs(steer) > 0.01 ? 5.5 : 8.0) * (spec.steeringResponse ?? 1);
    const steerBlend = 1 - Math.exp(-steerRate * Math.max(dt, 1 / 240));
    this.currentSteerAngle += (targetSteer - this.currentSteerAngle) * steerBlend;

    // 香蕉皮/积水/积雪瞬时甩尾脉冲
    if (skidImpulse && speedKmh > 25) {
      const intensity = skidKind === 'banana' ? 1.15 : skidKind === 'snow' ? 0.92 : 0.84;
      const speedScale = clamp(speedKmh / 110, 0.55, 1.35);
      this.omegaY += skidDir * 0.78 * intensity * speedScale;
      this.vx -= skidDir * 2.2 * intensity * speedScale;
    }

    // 失控货车追尾甩尾脉冲
    if (impactSpinImpulse) {
      this.omegaY += impactSpinDir * 0.9 * impactSpinStrength;
      this.vx -= impactSpinDir * 2.8 * impactSpinStrength;
    }
    if (impactSpinFactor > 0 && speedKmh > 15) {
      const spin = impactSpinDir * 0.7 * impactSpinStrength * impactSpinFactor;
      this.omegaY += (spin - this.omegaY) * Math.min(1, dt * 9);
    }

    // 纵向驱动力与制动力（对齐 RapierAdapter 多段动力曲线）
    const lowCurve = Math.max(0, 1 - Math.pow(speedKmh / (180 * 1.1), 2));
    const highBand = clamp((speedKmh - 115) / 68, 0, 1);
    const highCurve = speedKmh >= spec.maxSpeedKmh
      ? 0
      : (1.75 + highBand * 1.25) * Math.max(0.68, 1 - Math.pow(speedKmh / (spec.maxSpeedKmh * 1.35), 2));
    const engineScale = speedKmh <= 115 ? lowCurve : lowCurve * (1 - highBand) + highCurve * highBand;
    const reverseForce = spec.massKg * 3.2 * clamp((REVERSE_LIMIT_MS + forwardSpeedMs) / 2, 0, 1);
    const boostScale = input.boost && drive > 0 ? BOOST_ENGINE_MULTIPLIER : 1;
    const totalEngine = drive * (drive < 0 ? reverseForce : spec.maxEngineForce * engineScale * boostScale);

    const brakeBoost = speedKmh > 110 ? 1 + clamp((speedKmh - 110) / 139, 0, 1) * 1.4 : 1;
    // Rapier 的 maxBrakeForce 是单轮制动脉冲（110~185），纯 JS 适配器需换算为整车制动力（N）
    const totalBrake = brake * spec.maxBrakeForce * 120 * brakeBoost;

    const aeroBlend = clamp((speedKmh - 110) / 90, 0, 1);
    const dragCoeff = 0.36 - aeroBlend * 0.1;
    const coastScale = this.controls.brakeFailed ? 0.32 : 1;
    const flatTireDrag = blowoutActive ? 420 : 0;
    const dragForce = speedKmh > 0.72
      ? Math.sign(forwardSpeedMs) * ((dragCoeff * forwardSpeedMs * forwardSpeedMs + 120) * coastScale + flatTireDrag)
      : 0;

    let brakeForceSigned = 0;
    if (brake > 0.01 && Math.abs(forwardSpeedMs) > 0.05) {
      brakeForceSigned = -Math.sign(forwardSpeedMs) * Math.min(totalBrake, Math.abs(forwardSpeedMs) * spec.massKg / Math.max(dt, 1e-3));
    }
    const netFwdForce = totalEngine + brakeForceSigned - dragForce;
    const fwdAccel = netFwdForce / spec.massKg;
    this.longAccel = fwdAccel;

    const f = this.getForwardDir();
    const r = this.getRightDir();
    const vFwd = this.vx * f.x + this.vz * f.z;
    let vLat = this.vx * r.x + this.vz * r.z;

    let nextVFwd = vFwd + fwdAccel * dt;
    if (brake > 0.2 && Math.abs(nextVFwd) < 0.35 && Math.abs(drive) < 0.05) {
      nextVFwd = 0;
    }
    const maxSpeedMs = spec.maxSpeedKmh / 3.6;
    nextVFwd = clamp(nextVFwd, this.controls.reversing ? -REVERSE_LIMIT_MS : -Infinity, maxSpeedMs);

    // 侧向抓地力与阿克曼转向模型
    const wheelBase = Math.max(2.2, spec.wheelBaseHalf * 2);
    const gripBase = (spec.frictionSlip ?? 1.6) * 6.0;
    const skidDrop = skidFactor > 0
      ? (skidKind === 'banana' ? 0.72 : skidKind === 'snow' ? 0.64 : 0.58) * skidFactor
      : 0;
    const effectiveGrip = gripBase * (1 - skidDrop);

    const targetOmega = (nextVFwd / wheelBase) * Math.tan(this.currentSteerAngle);
    const yawResp = Math.max(1.2, 8.5 * (1 - skidDrop * 0.75));
    this.omegaY += (targetOmega - this.omegaY) * Math.min(1, yawResp * dt);

    // 旋转惯性产生的侧滑速度与轮胎抓地回正
    const latPush = skidFactor > 0.15 && speedKmh > 25 ? -skidDir * 1.55 * skidFactor : 0;
    const centripetal = nextVFwd * this.omegaY * 0.22;
    vLat += (latPush - centripetal) * dt;
    vLat *= Math.exp(-effectiveGrip * dt);
    this.latAccel = (this.vx * r.x + this.vz * r.z - vLat) / Math.max(dt, 1e-3);

    // 轻度自动回正阻尼（防止碰撞后无限打转）
    if (Math.abs(input.steer) < 0.02 && skidFactor < 0.1 && !blowoutActive) {
      this.omegaY *= Math.exp(-3.6 * dt);
    }

    this.vx = f.x * nextVFwd + r.x * vLat;
    this.vz = f.z * nextVFwd + r.z * vLat;
    this.vy = 0;

    // 悬挂俯仰与侧倾目标（加减速抬头/点头 + 急转弯侧倾 + 爆胎单侧微塌陷）
    const blowoutRoll = blowoutActive ? -this.controls.blowoutSide * 0.042 : 0;
    const targetPitch = clamp(fwdAccel * 0.0085, -0.065, 0.055);
    const targetRoll = clamp(nextVFwd * this.omegaY * 0.0052 + blowoutRoll, -0.14, 0.14);
    this.pitchVel += ((targetPitch - this.pitch) * 65 - this.pitchVel * 11) * dt;
    this.rollVel += ((targetRoll - this.roll) * 58 - this.rollVel * 10) * dt;
    this.pitch += this.pitchVel * dt;
    this.roll += this.rollVel * dt;

    // 车轮滚动角累计
    this.wheelRoll += (nextVFwd / Math.max(0.25, spec.wheelRadius)) * dt;
  }

  step(dt: number): void {
    const spec = this.spec;
    if (!spec) return;
    this.stepImpacts = [];
    for (const [k, v] of this.hitCooldown) {
      if (v <= dt) this.hitCooldown.delete(k);
      else this.hitCooldown.set(k, v - dt);
    }

    // 位置与朝向积分
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    this.yaw += this.omegaY * dt;

    // 车身高度保持在悬挂平衡位置
    const restY = spec.wheelRadius + spec.suspensionRestLength * 0.72 + 0.08;
    const blowoutDrop = this.controls.tireBlowout ? 0.035 : 0;
    this.y = restY - blowoutDrop;

    // 护栏硬边界检测与反弹
    const halfW = spec.chassisSize.width / 2;
    const halfL = spec.chassisSize.length / 2;
    const cosY = Math.abs(Math.cos(this.yaw));
    const sinY = Math.abs(Math.sin(this.yaw));
    const pHalfX = halfW * cosY + halfL * sinY;
    const leftRailX = HIGHWAY_SPEC.medianWidth / 2;
    let rightRailX = TOTAL_ROAD_WIDTH / 2;
    if (this.rampSplitZ !== undefined) {
      const start = this.rampSplitZ + RAMP_APPROACH;
      const end = this.rampSplitZ - RAMP_LENGTH;
      if (this.z <= start && this.z >= this.rampSplitZ) {
        rightRailX = rampOuterX(this.z - this.rampSplitZ);
      } else if (this.z < this.rampSplitZ && this.z >= end) {
        const offset = this.rampSplitZ - this.z;
        const inner = rampCenterX(offset) - RAMP_HALF_WIDTH;
        const outer = rampOuterX(offset);
        if (this.x > ROAD_EDGE + GORE_WIDTH * 0.5) {
          if (this.x - pHalfX < inner) {
            this.x = inner + pHalfX;
            if (this.vx < 0) this.vx = -this.vx * 0.25;
          }
          rightRailX = outer;
        }
      }
    }

    if (this.x - pHalfX < leftRailX) {
      const pen = leftRailX - (this.x - pHalfX);
      this.x += pen;
      if (this.vx < 0) {
        const impulse = Math.max(240, Math.abs(this.vx) * spec.massKg * 1.15);
        this.vx = -this.vx * 0.35 + 1.2;
        this.omegaY *= 0.65;
        this.yaw -= Math.min(0.08, pen * 0.1);
        this.stepImpacts.push({
          id: -1,
          kind: 'guardrail',
          impulse,
          region: 'left',
          point: { x: leftRailX, y: this.y, z: this.z },
          localY: 0,
          localZ: 0,
        });
      }
    } else if (this.x + pHalfX > rightRailX) {
      const pen = (this.x + pHalfX) - rightRailX;
      this.x -= pen;
      if (this.vx > 0) {
        const impulse = Math.max(240, Math.abs(this.vx) * spec.massKg * 1.15);
        this.vx = -this.vx * 0.35 - 1.2;
        this.omegaY *= 0.65;
        this.yaw += Math.min(0.08, pen * 0.1);
        this.stepImpacts.push({
          id: -2,
          kind: 'guardrail',
          impulse,
          region: 'right',
          point: { x: rightRailX, y: this.y, z: this.z },
          localY: 0,
          localZ: 0,
        });
      }
    }

    // 与交通车碰撞检测（AABB 近似 + 局部接触部位判断）
    const pHalfZ = halfL * cosY + halfW * sinY;
    for (const car of this.traffic.values()) {
      const dx = this.x - car.x;
      const dz = this.z - car.z;
      const sumX = pHalfX + car.halfW;
      const sumZ = pHalfZ + car.halfL;
      const ox = sumX - Math.abs(dx);
      const oz = sumZ - Math.abs(dz);
      if (ox <= 0 || oz <= 0) continue;

      const relVx = this.vx - car.vx;
      const relVz = this.vz - car.vz;
      const isPolice = car.kind === 'police';
      const cd = this.hitCooldown.get(car.id) ?? 0;

      // 计算接触点在自车局部坐标系中的位置，确定撞击部位
      const localX = dx < 0 ? pHalfX : -pHalfX;
      const localZ = dz < 0 ? pHalfZ : -pHalfZ;
      const cY = Math.cos(-this.yaw);
      const sY = Math.sin(-this.yaw);
      const rlx = -(dx * cY - dz * sY);
      const rlz = -(dx * sY + dz * cY);

      let region: DamageRegion;
      if (ox < oz) {
        // 侧面刮擦
        this.x += (dx >= 0 ? ox : -ox) * 0.92;
        region = rlx < 0 ? 'left' : 'right';
        const normalSpeed = Math.abs(relVx);
        const impulse = Math.max(isPolice ? 120 : 180, (normalSpeed + Math.abs(relVz) * 0.25) * spec.massKg * 0.95);
        this.vx = car.vx + (dx >= 0 ? Math.max(2.6, normalSpeed * 0.48) : -Math.max(2.6, normalSpeed * 0.48));
        this.omegaY += (dx >= 0 ? -0.35 : 0.35) * Math.min(1.5, normalSpeed * 0.1 + 0.3);
        if (cd <= 0 || isPolice) {
          this.stepImpacts.push({
            id: car.id,
            kind: 'traffic',
            actorId: car.id,
            impulse,
            region,
            point: { x: (this.x + car.x) * 0.5, y: this.y, z: (this.z + car.z) * 0.5 },
            localY: 0,
            localZ: rlz,
          });
          this.hitCooldown.set(car.id, 0.16);
        }
      } else {
        // 前后追尾/迎头碰撞
        this.z += (dz >= 0 ? oz : -oz) * 0.92;
        region = rlz > 0 ? 'rear' : 'front';
        const normalSpeed = Math.abs(relVz);
        const impulse = Math.max(isPolice ? 120 : 280, normalSpeed * spec.massKg * 1.15);
        const bounceDir = dz >= 0 ? 1 : -1;
        // 保留撞击冲击感，让街机撞飞时速度不会瞬间归零
        this.vz = car.vz + bounceDir * Math.max(3.5, normalSpeed * 0.42);
        this.vx += (dx >= 0 ? 1 : -1) * Math.min(3.5, normalSpeed * 0.16);
        this.omegaY += (dx >= 0 ? 1 : -1) * Math.min(0.6, normalSpeed * 0.03);
        this.pitchVel += bounceDir * 0.9;
        if (cd <= 0 || isPolice) {
          this.stepImpacts.push({
            id: car.id,
            kind: 'traffic',
            actorId: car.id,
            impulse,
            region,
            point: { x: (this.x + car.x) * 0.5, y: this.y, z: (this.z + car.z) * 0.5 },
            localY: 0,
            localZ: localZ * Math.sign(rlz || 1),
          });
          this.hitCooldown.set(car.id, 0.18);
        }
      }
    }

    // 掉落货物物理积分与碰撞
    if (this.cargo) {
      const c = this.cargo;
      const r = CARGO_EDGE / 2;
      c.vy -= 9.81 * dt;
      c.vx *= Math.exp(-0.26 * dt);
      c.vz *= Math.exp(-0.26 * dt);
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.z += c.vz * dt;
      if (c.y < r) {
        c.y = r;
        if (c.vy < -0.5) c.vy = -c.vy * 0.22;
        else c.vy = 0;
        c.vx *= Math.exp(-3.6 * dt);
        c.vz *= Math.exp(-2.8 * dt);
        c.wx *= Math.exp(-4.0 * dt);
        c.wy *= Math.exp(-4.0 * dt);
        c.wz *= Math.exp(-4.0 * dt);
      }
      const wLen = Math.hypot(c.wx, c.wy, c.wz);
      if (wLen > 1e-4) {
        const ang = wLen * dt * 0.5;
        const s = Math.sin(ang) / wLen;
        c.rot = normalizeQuat(mulQuat({ w: Math.cos(ang), x: c.wx * s, y: c.wy * s, z: c.wz * s }, c.rot));
      }

      // 玩家车与掉落货物碰撞
      const dx = this.x - c.x;
      const dz = this.z - c.z;
      const ox = (pHalfX + r) - Math.abs(dx);
      const oz = (pHalfZ + r) - Math.abs(dz);
      if (ox > 0 && oz > 0 && c.y < this.y + spec.chassisSize.height * 0.65) {
        const relV = Math.hypot(this.vx - c.vx, this.vz - c.vz);
        const impulse = Math.max(400, relV * 420);
        c.vx = this.vx * 1.1 + (dx >= 0 ? -4.5 : 4.5);
        c.vz = this.vz * 1.15 - 3.0;
        c.vy = Math.max(c.vy, 3.8 + relV * 0.14);
        c.wx += 3.5;
        c.wy += (dx >= 0 ? -2.8 : 2.8);
        this.vx *= 0.86;
        this.vz *= 0.88;
        if ((this.hitCooldown.get(-99) ?? 0) <= 0) {
          this.stepImpacts.push({
            id: -99,
            kind: 'debris',
            impulse,
            region: Math.abs(dx) > Math.abs(dz) ? (dx < 0 ? 'left' : 'right') : (dz > 0 ? 'front' : 'rear'),
            point: { x: c.x, y: c.y, z: c.z },
            localY: 0,
            localZ: -halfL * 0.8,
          });
          this.hitCooldown.set(-99, 0.25);
        }
      }
    }
  }

  dropCargo(truck: TrafficCar, origin: number): void {
    const r = CARGO_EDGE / 2;
    this.cargo = {
      x: truck.x,
      y: 1.65 + r,
      z: origin - truck.s + TRUCK_LENGTH / 2 + r + 0.02,
      vx: 0.25,
      vy: -0.35,
      vz: -truck.speed * 0.67,
      wx: 2.5,
      wy: 0.32,
      wz: -0.17,
      rot: { x: 0, y: 0, z: 0, w: 1 },
    };
  }

  readCargo(origin: number): CargoPose | null {
    if (!this.cargo) return null;
    const c = this.cargo;
    return { x: c.x, y: c.y, s: origin - c.z, rotation: { ...c.rot }, speed: -c.vz };
  }

  removeCargo(): void {
    this.cargo = null;
  }

  syncTraffic(cars: readonly TrafficCar[], origin: number, playerS: number, softRogue = false): void {
    const syncRange = Math.max(150, Math.abs(this.getForwardSpeedMs()) * 3.5);
    const active = new Set<number>();
    for (const car of cars) {
      if (car.direction < 0) continue;
      if (car.smashed || (softRogue && car.rogue) || Math.abs(car.s - playerS) > syncRange) continue;
      active.add(car.id);
      const nextX = car.x;
      const nextZ = origin - car.s;
      const prevX = car.prevX;
      const prevZ = origin - car.prevS;
      const dtInv = 60;
      const existing = this.traffic.get(car.id);
      const vx = existing && Math.abs(existing.z - prevZ) < 1 ? (nextX - existing.x) * dtInv : (nextX - prevX) * dtInv;
      const vz = existing && Math.abs(existing.z - prevZ) < 1 ? (nextZ - existing.z) * dtInv : (nextZ - prevZ) * dtInv;
      this.traffic.set(car.id, {
        id: car.id,
        x: nextX,
        z: nextZ,
        prevX,
        prevZ,
        vx,
        vz,
        halfW: vehicleWidth(car) / 2,
        halfH: vehicleHeight(car) / 2,
        halfL: vehicleLength(car) / 2,
        yaw: car.yaw,
        kind: car.kind,
      });
    }
    for (const id of this.traffic.keys()) {
      if (!active.has(id)) this.traffic.delete(id);
    }
  }

  getVehiclePose(): VehiclePose {
    const spec = this.spec ?? DEFAULT_SEDAN_SPEC;
    const forwardSpeedMs = this.getForwardSpeedMs();
    const wheels: WheelPose[] = [];
    const tw = spec.wheelTrackHalf;
    const wb = spec.wheelBaseHalf;
    const axleZ = spec.axleCenterZ ?? 0;
    const restSusp = spec.suspensionRestLength * 0.72;
    const coords: Array<[number, number]> = [
      [-tw, -wb + axleZ],
      [tw, -wb + axleZ],
      [-tw, wb + axleZ],
      [tw, wb + axleZ],
    ];
    for (let i = 0; i < 4; i++) {
      const [lx, lz] = coords[i]!;
      const front = i < 2;
      const right = i % 2 === 1;
      const pitchOff = (front ? 1 : -1) * Math.sin(this.pitch) * wb * 0.45;
      const rollOff = (right ? -1 : 1) * Math.sin(this.roll) * tw * 0.45;
      const susp = clamp(restSusp + pitchOff + rollOff, 0.08, spec.suspensionRestLength);
      wheels.push({
        localPosition: { x: lx, y: -susp, z: lz },
        steering: front ? this.currentSteerAngle : 0,
        rotation: this.wheelRoll,
        suspensionLength: susp,
        inContact: true,
      });
    }
    return {
      position: { x: this.x, y: this.y, z: this.z },
      rotation: quatFromEulerYXZ(this.pitch, this.yaw, this.roll),
      linearVelocity: { x: this.vx, y: this.vy, z: this.vz },
      angularVelocity: { x: this.pitchVel, y: this.omegaY, z: this.rollVel },
      forwardSpeedMs,
      speedKmh: Math.abs(forwardSpeedMs) * 3.6,
      reversing: this.controls.reversing,
      brakeFailed: this.controls.brakeFailed,
      nailPunctured: this.controls.nailPunctured,
      tireBlowout: this.controls.tireBlowout,
      blowoutSide: this.controls.blowoutSide,
      skidding: this.controls.skidding,
      skidKind: this.controls.skidKind,
      steerAngle: this.currentSteerAngle,
      braking: this.currentBraking,
      wheels,
    };
  }

  getImpacts(): Impact[] {
    return this.stepImpacts;
  }

  shiftOrigin(offsetZ: number): void {
    this.z += offsetZ;
    if (this.rampSplitZ !== undefined) this.rampSplitZ += offsetZ;
    if (this.cargo) this.cargo.z += offsetZ;
    for (const box of this.traffic.values()) {
      box.z += offsetZ;
      box.prevZ += offsetZ;
    }
    void this.groundHalfWidth;
    void this.groundHalfLength;
    void this.lastInput;
    void this.longAccel;
    void this.latAccel;
  }

  takeSnapshot(distanceMeters: number, simTime: number): PhysicsSnapshot {
    const saved: SavedState = {
      x: this.x,
      y: this.y,
      z: this.z,
      vx: this.vx,
      vy: this.vy,
      vz: this.vz,
      yaw: this.yaw,
      omegaY: this.omegaY,
      pitch: this.pitch,
      roll: this.roll,
      pitchVel: this.pitchVel,
      rollVel: this.rollVel,
      steerAngle: this.currentSteerAngle,
      wheelRoll: this.wheelRoll,
      braking: this.currentBraking,
      controls: this.controls.snapshot(),
      cargo: this.cargo ? { ...this.cargo, rot: { ...this.cargo.rot } } : null,
      distanceMeters,
      capturedAtSimTime: simTime,
      rampSplitZ: this.rampSplitZ,
    };
    return {
      worldBytes: encodeJsonBytes(saved),
      chassisHandle: 1,
      steerAngle: this.currentSteerAngle,
      trafficHandles: [],
      braking: this.currentBraking,
      controls: saved.controls,
      distanceMeters,
      capturedAtSimTime: simTime,
      rampSplitZ: this.rampSplitZ,
      cargoHandle: this.cargo ? 2 : undefined,
    };
  }

  restoreSnapshot(snapshot: PhysicsSnapshot, spec: VehicleSpec): void {
    this.spec = spec;
    const saved = decodeJsonBytes<SavedState>(snapshot.worldBytes);
    this.x = saved.x;
    this.y = saved.y;
    this.z = saved.z;
    this.vx = saved.vx;
    this.vy = saved.vy;
    this.vz = saved.vz;
    this.yaw = saved.yaw;
    this.omegaY = saved.omegaY;
    this.pitch = saved.pitch;
    this.roll = saved.roll;
    this.pitchVel = saved.pitchVel;
    this.rollVel = saved.rollVel;
    this.currentSteerAngle = saved.steerAngle;
    this.wheelRoll = saved.wheelRoll;
    this.currentBraking = saved.braking;
    this.controls.reset(saved.controls);
    this.rampSplitZ = saved.rampSplitZ ?? snapshot.rampSplitZ;
    this.cargo = saved.cargo ? { ...saved.cargo, rot: { ...saved.cargo.rot } } : null;
    this.traffic.clear();
    this.stepImpacts = [];
    this.hitCooldown.clear();
  }

  dispose(): void {
    this.traffic.clear();
    this.cargo = null;
    this.stepImpacts = [];
    this.hitCooldown.clear();
  }
}
