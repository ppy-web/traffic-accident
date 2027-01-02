import { nearestPit, PIT_HALF, PIT_WIDTH, PIT_SERVICE_HALF } from '../world/PitStopTimeline';
import { TRUCK_LENGTH, vehicleHeight, vehicleLength, vehicleWidth, type TrafficCar } from '../traffic/TrafficSystem';
import { wheelCenter, wheelRadiusAt } from '../PlayerVehicles';
import { CARGO_EDGE, type CargoPose } from '../types';
import { HIGHWAY_SPEC, TOTAL_ROAD_WIDTH } from '../world/HighwayConfig';
import {
  GORE_WIDTH, RAMP_APPROACH, RAMP_HALF_WIDTH, RAMP_LENGTH, ROAD_EDGE, rampAt, rampCenterX, rampOuterX,
} from '../world/StageTimeline';
import RAPIER from '@dimforge/rapier3d-compat';
import type { ControlInput, VehiclePose, VehicleSpec, Vec3, WheelPose } from '../types';
import type { Impact, ImpactTargetKind, PhysicsAdapter, PhysicsSnapshot } from './PhysicsAdapter';
import { DriveControls, REVERSE_LIMIT_MS, type SlipperyKind } from './DriveControls';
import type { RoadPhysicsForces } from '../world/RoadCurve';

let rapierInitPromise: Promise<void> | null = null;

/** 按住加速键（Shift）时前进驱动力的倍率。 */
export const BOOST_ENGINE_MULTIPLIER = 1.6;

/**
 * Rapier 0.21 射线车辆物理适配器（对应 doc/architecture.md §1.3 & §5.1）
 * 坐标系约定（plan.md §2.3）：
 * - 前进方向：−Z
 * - 右侧方向：+X
 * - 上方方向：+Y
 */
export class RapierAdapter implements PhysicsAdapter {
  readonly engineName = 'Rapier 0.21 (WASM)';

  private world: RAPIER.World | null = null;
  private groundBody: RAPIER.RigidBody | null = null;
  private chassisBody: RAPIER.RigidBody | null = null;
  private cargoBody: RAPIER.RigidBody | null = null;
  private vehicle: RAPIER.DynamicRayCastVehicleController | null = null;
  private spec: VehicleSpec | null = null;

  private currentSteerAngle = 0;
  private currentBraking = false;
  private readonly controls = new DriveControls();
  private readonly traffic = new Map<number, RAPIER.RigidBody>();
  private readonly colliderToTrafficId = new Map<number, number>();
  private readonly guardrailHandles = new Set<number>();
  private groundHalfWidth = 30;
  private groundHalfLength = 2500;
  private rampSplitZ?: number;

  async init(): Promise<void> {
    rapierInitPromise ??= RAPIER.init();
    await rapierInitPromise;
    this.dispose();
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  }

  createRoadGround(width: number, length: number): void {
    const world = this.requireWorld();
    // 加宽同一个射线悬挂地面，避免连接处有台阶或重叠的接触面。
    this.groundHalfWidth = Math.max(width / 2, rampOuterX(RAMP_LENGTH) + 1);
    this.groundHalfLength = length / 2;

    const bodyDesc = RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0);
    this.groundBody = world.createRigidBody(bodyDesc);

    const colliderDesc = RAPIER.ColliderDesc.cuboid(
      this.groundHalfWidth,
      0.5,
      this.groundHalfLength,
    )
      .setFriction(1.2)
      .setRestitution(0.0);
    world.createCollider(colliderDesc, this.groundBody);
    // 固定路面覆盖整个浮动原点窗口，护栏与路面共用一个静态刚体。
    this.guardrailHandles.clear();
    this.rampSplitZ = undefined;
    for (const x of [HIGHWAY_SPEC.medianWidth / 2 - 0.1, TOTAL_ROAD_WIDTH / 2 + 0.1]) {
      const rail = world.createCollider(RAPIER.ColliderDesc.cuboid(0.1, 2.2, this.groundHalfLength)
        .setTranslation(x, 2.2, 0).setFriction(0.05), this.groundBody);
      this.guardrailHandles.add(rail.handle);
    }
  }

  repairVehicle(): void {
    this.controls.repair();
  }

  syncExitRamp(distanceMeters: number | null, playerZ: number): void {
    const ground = this.groundBody;
    if (!ground) return;
    // 距离开口还有 20 m 时安装护栏，给最快车辆也留足车头和 CCD 检测距离。
    const exit = distanceMeters === null ? null : rampAt(distanceMeters + 20) ?? rampAt(distanceMeters);
    const pit = distanceMeters === null ? 0 : nearestPit(distanceMeters);
    const isPit = distanceMeters !== null && Math.abs(pit - distanceMeters) <= PIT_HALF + 20;
    const split = distanceMeters === null || (!isPit && exit === null) ? undefined
      : playerZ + distanceMeters - (exit ?? pit);
    if (split === this.rampSplitZ || (split !== undefined && this.rampSplitZ !== undefined &&
      Math.abs(split - this.rampSplitZ) < 0.01)) return;
    this.rampSplitZ = split;
    const world = this.requireWorld();
    // 地面和中央护栏始终保持原句柄，只在进入、离开、换原点或倒车时重定位外侧护栏。
    for (let i = ground.numColliders() - 1; i >= 2; i--) {
      const col = ground.collider(i);
      this.guardrailHandles.delete(col.handle);
      world.removeCollider(col, true);
    }
    const rail = (x0: number, z0: number, x1: number, z1: number) => {
      const yaw = Math.atan2(x0 - x1, z0 - z1);
      const desc = RAPIER.ColliderDesc.cuboid(.1, 2.2, Math.hypot(x1 - x0, z1 - z0) / 2)
        .setTranslation((x0 + x1) / 2, 2.2, (z0 + z1) / 2)
        .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }).setFriction(.05);
      this.guardrailHandles.add(world.createCollider(desc, ground).handle);
    };
    const edge = ROAD_EDGE + .1;
    if (split === undefined) {
      rail(edge, this.groundHalfLength, edge, -this.groundHalfLength);
      return;
    }
    if (isPit) {
      rail(edge, this.groundHalfLength, edge, split + PIT_HALF);
      rail(edge, split + PIT_HALF, edge + PIT_WIDTH, split + PIT_SERVICE_HALF);
      rail(edge + PIT_WIDTH, split + PIT_SERVICE_HALF, edge + PIT_WIDTH, split - PIT_SERVICE_HALF);
      rail(edge + PIT_WIDTH, split - PIT_SERVICE_HALF, edge, split - PIT_HALF);
      rail(edge, split - PIT_HALF, edge, -this.groundHalfLength);
      return;
    }
    const start = split + RAMP_APPROACH;
    const end = split - RAMP_LENGTH;
    rail(edge, this.groundHalfLength, edge, start);
    rail(edge, split, edge, -this.groundHalfLength);
    rail(edge, start, rampOuterX(0) + .1, split);
    rail(rampOuterX(0) + .1, split, rampOuterX(RAMP_LENGTH) + .1, end);
    rail(rampCenterX(0) - RAMP_HALF_WIDTH - .1, split, rampCenterX(RAMP_LENGTH) - RAMP_HALF_WIDTH - .1, end);
    const buffer = RAPIER.ColliderDesc.cuboid(GORE_WIDTH / 2, .65, 1.6)
      .setTranslation(ROAD_EDGE + GORE_WIDTH / 2, 1.15, split - .5).setFriction(.18);
    this.guardrailHandles.add(world.createCollider(buffer, ground).handle);
  }

  spawnPlayerVehicle(spec: VehicleSpec, position: Vec3, initialSpeedKmh: number): void {
    const world = this.requireWorld();
    this.spec = spec;
    this.removeCargo();
    for (const body of this.traffic.values()) world.removeRigidBody(body);
    this.traffic.clear();
    this.colliderToTrafficId.clear();
    this.currentSteerAngle = 0;
    this.currentBraking = false;
    this.controls.reset();

    if (this.vehicle) {
      world.removeVehicleController(this.vehicle);
      this.vehicle = null;
    }
    if (this.chassisBody) {
      world.removeRigidBody(this.chassisBody);
      this.chassisBody = null;
    }

    // 车辆静止高度：轮半径 + 略压缩后的悬挂长度 + 半底盘偏移
    const chassisY = position.y > 0 ? position.y : spec.wheelRadius + spec.suspensionRestLength * 0.72 + 0.08;
    const speedMs = Math.min(initialSpeedKmh, spec.maxSpeedKmh) / 3.6;

    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(position.x, chassisY, position.z)
      .setLinvel(0, 0, -speedMs)
      .setLinearDamping(0.04)
      .setAngularDamping(0.55)
      .setCcdEnabled(true)
      .setCanSleep(false);

    this.chassisBody = world.createRigidBody(bodyDesc);

    const { width, height, length } = spec.chassisSize;
    // 适当降低质心并设置准确质量，避免高速变道翻车同时保留可见侧倾
    const colliderDesc = RAPIER.ColliderDesc.cuboid(width / 2, height / 2, length / 2)
      .setMass(spec.massKg)
      .setFriction(0.4)
      .setRestitution(0.1);

    world.createCollider(colliderDesc, this.chassisBody);

    const controller = this.attachVehicleController(spec);

    // 预先结算悬挂接触，避免 80 km/h 接管首帧因悬挂未接地出现速度抖动
    controller.updateVehicle(1 / 60);
    this.chassisBody.setLinvel({ x: 0, y: 0, z: -speedMs }, true);
  }

  recoverVehicle(position: Vec3, speedMs = 0): void {
    if (!this.chassisBody || !this.vehicle || !this.spec) return;
    const spec = this.spec;
    const chassisY = position.y > 0 ? position.y : spec.wheelRadius + spec.suspensionRestLength * 0.72 + 0.12;
    this.currentSteerAngle = 0;
    this.currentBraking = false;
    this.controls.recover();

    this.chassisBody.resetForces(true);
    this.chassisBody.resetTorques(true);
    this.chassisBody.setTranslation({ x: position.x, y: chassisY, z: position.z }, true);
    this.chassisBody.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
    this.chassisBody.setLinvel({ x: 0, y: 0, z: -speedMs }, true);
    this.chassisBody.setAngvel({ x: 0, y: 0, z: 0 }, true);

    for (let i = 0; i < 4; i++) {
      this.vehicle.setWheelSteering(i, 0);
      this.vehicle.setWheelEngineForce(i, 0);
      this.vehicle.setWheelBrake(i, 0);
    }
    this.vehicle.updateVehicle(1 / 60);
    this.chassisBody.setLinvel({ x: 0, y: 0, z: -speedMs }, true);
    this.chassisBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }

  private attachVehicleController(spec: VehicleSpec): RAPIER.DynamicRayCastVehicleController {
    const world = this.requireWorld();
    if (!this.chassisBody) {
      throw new Error('底盘刚体尚未创建，无法挂载射线车辆控制器。');
    }

    const controller = world.createVehicleController(this.chassisBody);
    controller.indexUpAxis = 1;
    controller.setIndexForwardAxis = 2;

    const directionCs = { x: 0, y: -1, z: 0 };
    const axleCs = { x: -1, y: 0, z: 0 };

    for (let idx = 0; idx < 4; idx++) {
      controller.addWheel(wheelCenter(spec, idx), directionCs, axleCs, spec.suspensionRestLength, wheelRadiusAt(spec, idx));
      controller.setWheelSuspensionStiffness(idx, spec.suspensionStiffness);
      controller.setWheelSuspensionCompression(idx, spec.suspensionCompression);
      controller.setWheelSuspensionRelaxation(idx, spec.suspensionRelaxation);
      controller.setWheelMaxSuspensionTravel(idx, spec.maxSuspensionTravel);
      controller.setWheelMaxSuspensionForce(idx, spec.maxSuspensionForce);
      controller.setWheelFrictionSlip(idx, spec.frictionSlip);
      controller.setWheelSideFrictionStiffness(idx, spec.sideFrictionStiffness);
    }

    this.vehicle = controller;
    return controller;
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

  setVehicleControls(input: ControlInput, dt: number, roadGrip = 1, roadCurve?: RoadPhysicsForces): void {
    if (!this.vehicle || !this.chassisBody || !this.spec) return;

    const spec = this.spec;
    const forwardSpeedMs = this.computeForwardSpeedMs();
    const {
      drive,
      brake,
      sway,
      blowoutPull,
      blowoutActive,
      blowoutSide,
      skidFactor,
      skidDir,
      skidKind,
      skidImpulse,
      impactSpinFactor,
      impactSpinDir,
      impactSpinStrength,
      impactSpinImpulse,
    } = this.controls.step(input, forwardSpeedMs, spec, dt);
    // 碰撞反弹时仍用起步扭矩脱困，挂入倒挡后按倒车速度计算转角与阻力。
    const speedKmh = Math.max(0, this.controls.reversing ? -forwardSpeedMs : forwardSpeedMs) * 3.6;

    // 低速大转角方便调头，前进、倒车均由同一套轮胎接触力决定实际方向。
    const baseSteer = spec.maxSteerRad / (1 + (speedKmh / 30) ** 2);
    const highSpeedSteer = (0.014 + 0.007 * clamp(1 - (speedKmh - 120) / 130, 0, 1))
      * (spec.highSpeedSteerScale ?? 1);
    const fullLock = clamp((Math.abs(input.steer) - 0.7) / 0.3, 0, 1);
    const effectiveMaxSteer = Math.max(baseSteer, highSpeedSteer)
      + 0.30 * fullLock * clamp(1 - (speedKmh / 36) ** 2, 0, 1);

    // input.steer: −1 左转（正绕 Y 轴角）, +1 右转（负绕 Y 轴角）
    const steer = clamp(input.steer, -1, 1);
    let targetSteer = -steer * effectiveMaxSteer + sway + blowoutPull;
    if (sway && !blowoutActive && Math.abs(steer) < .1) {
      // 消除连续半摆积累的单侧航向偏差，玩家转向时完全让出控制权。
      const fwd = this.getChassisForwardDir();
      targetSteer += clamp(-fwd.x * fwd.z * .16, -.009, .009) * (1 - 10 * Math.abs(steer));
    }
    const steerRate = (Math.abs(input.steer) > 0.01 ? 5.5 : 8.0) * (spec.steeringResponse ?? 1);
    const blend = 1 - Math.exp(-steerRate * Math.max(dt, 1 / 240));
    this.currentSteerAngle += (targetSteer - this.currentSteerAngle) * blend;

    this.currentBraking = brake > 0.05;

    // 根据爆胎/侧滑动态调整四轮抓地力，结束后恢复车型标称抓地（独立于碰撞车损）
    for (let i = 0; i < 4; i++) {
      let slip = spec.frictionSlip * roadGrip;
      let sideStiff = spec.sideFrictionStiffness;
      if (blowoutActive) {
        const isBlownSide = blowoutSide < 0 ? (i === 0 || i === 2) : (i === 1 || i === 3);
        if (isBlownSide) {
          slip *= 0.62;
          sideStiff *= 0.58;
        }
      }
      if (skidFactor > 0) {
        const rearDrop = skidKind === 'banana' ? 0.74 : skidKind === 'snow' ? 0.66 : 0.62;
        const frontDrop = skidKind === 'banana' ? 0.45 : 0.42;
        const drop = i < 2 ? frontDrop : rearDrop;
        slip *= 1 - drop * skidFactor;
        sideStiff *= 1 - Math.min(0.8, (drop + 0.08) * skidFactor);
      }
      if (impactSpinFactor > 0) {
        // 追尾甩尾独立于路面障碍，后轮抓地力短暂降低后自然恢复。
        const drop = i < 2 ? 0.25 : 0.72;
        slip *= 1 - drop * impactSpinFactor;
        sideStiff *= 1 - drop * impactSpinFactor;
      }
      this.vehicle.setWheelFrictionSlip(i, Math.max(0.25, slip));
      this.vehicle.setWheelSideFrictionStiffness(i, Math.max(0.22, sideStiff));
    }

    // 压上香蕉皮 / 积水 / 积雪瞬间施加偏航甩尾与横向滑移脉冲
    if (skidImpulse && speedKmh > 25) {
      const av = this.chassisBody.angvel();
      const lv = this.chassisBody.linvel();
      const intensity = skidKind === 'banana' ? 1.15 : skidKind === 'snow' ? 0.92 : 0.84;
      const speedScale = clamp(speedKmh / 110, 0.55, 1.35);
      this.chassisBody.setAngvel(
        { x: av.x, y: av.y + skidDir * 0.78 * intensity * speedScale, z: av.z },
        true,
      );
      this.chassisBody.setLinvel(
        { x: lv.x - skidDir * 2.2 * intensity * speedScale, y: lv.y, z: lv.z },
        true,
      );
    }

    if (impactSpinImpulse) {
      const av = this.chassisBody.angvel();
      const lv = this.chassisBody.linvel();
      this.chassisBody.setAngvel({ x: av.x, y: av.y + impactSpinDir * 0.9 * impactSpinStrength, z: av.z }, true);
      this.chassisBody.setLinvel({ x: lv.x - impactSpinDir * 2.8 * impactSpinStrength, y: lv.y, z: lv.z }, true);
    }
    if (impactSpinFactor > 0 && speedKmh > 15) {
      const av = this.chassisBody.angvel();
      const spin = impactSpinDir * 0.7 * impactSpinStrength * impactSpinFactor;
      this.chassisBody.setAngvel({ x: av.x, y: av.y + (spin - av.y) * Math.min(1, dt * 9), z: av.z }, true);
    }

    // 多段动力曲线，115 km/h 以上逐步切入高速挡。
    const lowCurve = Math.max(0, 1 - Math.pow(speedKmh / (180 * 1.1), 2));
    const highBand = clamp((speedKmh - 115) / 68, 0, 1);
    const highCurve = speedKmh >= spec.maxSpeedKmh
      ? 0
      : (1.75 + highBand * 1.25) * Math.max(0.68, 1 - Math.pow(speedKmh / (spec.maxSpeedKmh * 1.35), 2));
    const engineScale = speedKmh <= 115 ? lowCurve : lowCurve * (1 - highBand) + highCurve * highBand;
    // Rapier indexForwardAxis = 2 (+Z)，因此 −Z 向前驱动力取负值；分配到后驱动轮
    const reverseForce = spec.massKg * 3.2 * clamp((REVERSE_LIMIT_MS + forwardSpeedMs) / 2, 0, 1);
    const boostScale = input.boost && drive > 0 ? BOOST_ENGINE_MULTIPLIER : 1;
    const enginePerWheel = -drive * 0.5 * (drive < 0 ? reverseForce : spec.maxEngineForce * engineScale * boostScale);

    // 高速段增加制动力
    const brakeBoost = speedKmh > 110 ? 1 + clamp((speedKmh - 110) / 139, 0, 1) * 1.4 : 1;
    const brakePerWheel = brake * spec.maxBrakeForce * brakeBoost;

    // 前轮转向（索引 0, 1）
    this.vehicle.setWheelSteering(0, this.currentSteerAngle);
    this.vehicle.setWheelSteering(1, this.currentSteerAngle);

    // 后驱（索引 2, 3）+ 四轮制动，高速制动更稳定
    this.vehicle.setWheelEngineForce(0, 0);
    this.vehicle.setWheelEngineForce(1, 0);
    this.vehicle.setWheelEngineForce(2, enginePerWheel);
    this.vehicle.setWheelEngineForce(3, enginePerWheel);

    for (let i = 0; i < 4; i++) {
      // 前轮分配 65% 制动力，后轮 35%
      const bias = i < 2 ? 0.65 : 0.35;
      this.vehicle.setWheelBrake(i, brakePerWheel * bias);
    }

    // E 彩蛋优化：V800 断刹后大幅降低滚阻与线性阻尼，滑行距离明显拉长
    this.chassisBody.setLinearDamping(this.controls.brakeFailed ? 0.008 : 0.04);

    // 每固定步清空上一帧外力再施加空气阻力、滚阻与高速下压力（Rapier addForce 默认跨步持久化）
    this.chassisBody.resetForces(true);
    if (speedKmh > 0.72) {
      const aeroBlend = clamp((speedKmh - 110) / 90, 0, 1);
      const dragCoeff = 0.36 - aeroBlend * 0.1;
      const coastScale = this.controls.brakeFailed ? 0.32 : 1;
      const flatTireDrag = blowoutActive ? 420 : 0;
      const dragForce = Math.sign(forwardSpeedMs)
        * ((dragCoeff * forwardSpeedMs * forwardSpeedMs + 120) * coastScale + flatTireDrag);
      const downforce = forwardSpeedMs > 30 ? 0.55 * (forwardSpeedMs - 30) ** 2 : 0;
      const forwardDir = this.getChassisForwardDir();
      const lateralSkidPush = skidFactor > 0.15 && speedKmh > 25
        ? -skidDir * spec.massKg * 1.55 * skidFactor
        : 0;
      // 真实弯道离心力与纵坡重力分量（正向行驶且非演示起步段生效）：
      // 右弯 (curvature > 0) 产生向左外侧离心推力，玩家需顺弯打方向压弯；上坡略增阻力、下坡自然加速。
      let curveLatForce = 0;
      let gradeLongForce = 0;
      if (roadCurve && forwardSpeedMs > 8 && !this.controls.reversing) {
        const rawCentrifugal = -forwardSpeedMs * forwardSpeedMs * roadCurve.curvature * 0.24;
        const clampedAccel = clamp(rawCentrifugal, -2.6, 2.6);
        // 靠护栏内 1.3m 时衰减推向护栏方向的离心力，避免把未打方向的车硬挤穿墙
        const px = this.chassisBody.translation().x;
        const leftWall = HIGHWAY_SPEC.medianWidth / 2 + spec.chassisSize.width * 0.5;
        const rightWall = TOTAL_ROAD_WIDTH / 2 - spec.chassisSize.width * 0.5;
        const edgeRelief = clampedAccel < 0
          ? clamp((px - leftWall) / 1.3, 0, 1)
          : clamp((rightWall - px) / 1.3, 0, 1);
        curveLatForce = spec.massKg * clampedAccel * edgeRelief;
        // 纵坡重力沿行驶方向分量（正坡上坡减速、负坡下坡加速）
        gradeLongForce = -spec.massKg * 9.81 * clamp(roadCurve.grade, -0.09, 0.09) * 0.72;
      }
      this.chassisBody.addForce(
        {
          x: -forwardDir.x * dragForce + forwardDir.x * gradeLongForce + lateralSkidPush + curveLatForce,
          y: -downforce,
          z: -forwardDir.z * dragForce + forwardDir.z * gradeLongForce,
        },
        true,
      );
    }

    // 极低速松开油门且踩刹车时直接停稳，避免微速蠕动
    if (brake > 0.2 && Math.abs(forwardSpeedMs) < 0.35) {
      const lv = this.chassisBody.linvel();
      this.chassisBody.setLinvel({ x: lv.x * 0.5, y: lv.y, z: lv.z * 0.5 }, true);
    }
  }

  step(dt: number): void {
    const world = this.requireWorld();
    world.timestep = dt;

    if (this.vehicle) {
      this.vehicle.updateVehicle(dt);
    }
    world.step();
    // 只限制车身纵向速度。撞击造成的反弹不属于挂倒挡，保留原始冲量。
    if (this.chassisBody && this.spec) {
      const maxSpeedMs = this.spec.maxSpeedKmh / 3.6;
      const fwdMs = this.computeForwardSpeedMs();
      const excess = fwdMs - clamp(fwdMs, this.controls.reversing ? -REVERSE_LIMIT_MS : -Infinity, maxSpeedMs);
      if (excess !== 0) {
        const lv = this.chassisBody.linvel();
        const fwd = this.getChassisForwardDir();
        this.chassisBody.setLinvel(
          { x: lv.x - fwd.x * excess, y: lv.y - fwd.y * excess, z: lv.z - fwd.z * excess },
          true,
        );
      }
    }
  }

  cruise(speedMs: number): void {
    this.chassisBody?.setLinvel({ x: 0, y: 0, z: -speedMs }, true);
  }

  dropCargo(truck: TrafficCar, origin: number): void {
    this.removeCargo();
    const world = this.requireWorld();
    const r = CARGO_EDGE / 2;
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(truck.x, 1.65 + r, origin - truck.s + TRUCK_LENGTH / 2 + r + 0.02)
      .setLinvel(0.25, -0.35, -truck.speed * 0.67)
      .setAngvel({ x: 2.5, y: 0.32, z: -0.17 })
      .setLinearDamping(0.26).setAngularDamping(0.8).setCcdEnabled(true));
    world.createCollider(RAPIER.ColliderDesc.cuboid(r, r, r)
      .setMass(360).setFriction(0.85).setRestitution(0.14), body);
    this.cargoBody = body;
  }

  launchCargo(playerX:number, speedMs:number):void {
    const box = this.cargoBody;
    if (!box) return;
    const side = box.translation().x < playerX ? -1 : 1;
    box.setLinvel({x:side*7,y:12,z:-Math.max(26,speedMs+14)},true);
    box.setAngvel({x:6,y:side*4,z:side*8},true);
  }

  readCargo(origin: number): CargoPose | null {
    if (!this.cargoBody) return null;
    const { x, y, z } = this.cargoBody.translation();
    return { x, y, s: origin - z, rotation: this.cargoBody.rotation(), speed: -this.cargoBody.linvel().z };
  }

  removeCargo(): void {
    if (this.cargoBody) this.requireWorld().removeRigidBody(this.cargoBody);
    this.cargoBody = null;
  }

  syncTraffic(cars: readonly TrafficCar[], origin: number, playerS: number, softRogue = false, shield = false, ramAll = false): void {
    const world = this.requireWorld();
    const syncRange = Math.max(150, Math.abs(this.computeForwardSpeedMs()) * 3.5);
    for (const car of cars) {
      if (car.direction < 0) continue;
      let body = this.traffic.get(car.id);
      const skipBody = ramAll || (shield && car.kind !== 'police' && !car.bounty) || !!car.smashed || (softRogue && !!car.rogue) || Math.abs(car.s - playerS) > syncRange;
      const shape = car.boss ?? car.kind;
      if (skipBody || (body && body.userData !== shape)) {
        if (body) {
          for (let i = 0; i < body.numColliders(); i++) {
            this.colliderToTrafficId.delete(body.collider(i).handle);
          }
          world.removeRigidBody(body);
          this.traffic.delete(car.id);
          body = undefined;
        }
        if (skipBody) continue;
      }
      const halfH = vehicleHeight(car) / 2;
      if (!body) {
        body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased()
          .setTranslation(car.prevX, halfH, origin - car.prevS)
          .setRotation({ x: 0, y: Math.sin(car.yaw / 2), z: 0, w: Math.cos(car.yaw / 2) }));
        const col = world.createCollider(RAPIER.ColliderDesc.cuboid(vehicleWidth(car) / 2, Math.max(0.3, halfH - 0.16), vehicleLength(car) / 2), body);
        this.colliderToTrafficId.set(col.handle, car.id);
        this.traffic.set(car.id, body);
      } else {
        // 回收或重排的车辆有新的起点，不能让运动学刚体在一步内横穿玩家并将其弹飞。
        const last = body.translation();
        if (Math.abs(last.z - (origin - car.prevS)) > 1 || Math.abs(last.x - car.prevX) > 1) {
          body.setTranslation({ x: car.prevX, y: halfH, z: origin - car.prevS }, true);
        }
      }
      body.userData = shape;
      body.setNextKinematicTranslation({ x: car.x, y: halfH, z: origin - car.s });
      body.setNextKinematicRotation({ x: 0, y: Math.sin(car.yaw / 2), z: 0, w: Math.cos(car.yaw / 2) });
    }
  }

  getImpacts(): Impact[] {
    const world = this.requireWorld();
    const chassis = this.chassisBody;
    if (!chassis) return [];
    const collider = chassis.collider(0);
    const impacts: Impact[] = [];
    world.contactPairsWith(collider, other => {
      if (this.groundBody && other.handle === this.groundBody.collider(0).handle) return;
      let impulse = 0;
      let touching = false;
      let maxPointImpulse = -1;
      let point: { x: number; y: number; z: number } | null = null;
      let worldPoint: Vec3 | undefined;
      let sideContact: boolean | undefined;
      world.contactPair(collider, other, (manifold, flipped) => {
        for (let i = 0; i < manifold.numContacts(); i++) {
          const ci = manifold.contactImpulse(i);
          if (manifold.contactDist(i) <= 0) touching = true;
          impulse += ci;
          if (ci > maxPointImpulse) {
            maxPointImpulse = ci;
            point = flipped ? manifold.localContactPoint2(i) : manifold.localContactPoint1(i);
            const normal = flipped ? manifold.localNormal2() : manifold.localNormal1();
            sideContact = Math.abs(normal.x) > Math.abs(normal.z);
            if (manifold.numSolverContacts() > 0) {
              const contact = manifold.solverContactPoint(Math.min(i,manifold.numSolverContacts() - 1));
              if (contact) worldPoint = { x: contact.x, y: contact.y, z: contact.z };
            }
          }
        }
      });
      // 警车连轻擦也要上报。不能把尚有间隙的预测接触当成真实碰撞。
      if (impulse <= 100 && !(other.parent()?.userData === 'police' && (touching || impulse > 0))) return;
      const p = point as { x: number; y: number; z: number } | null;
      const region = !p || !sideContact
        ? (p && p.z > 0 ? 'rear' : 'front') : (p.x < 0 ? 'left' : 'right');
      const actorId = this.colliderToTrafficId.get(other.handle);
      const kind: ImpactTargetKind = actorId !== undefined
        ? 'traffic'
        : this.guardrailHandles.has(other.handle)
          ? 'guardrail'
          : other.handle === this.cargoBody?.collider(0).handle ? 'debris' : 'unknown';
      impacts.push({ id: other.handle, kind, actorId, impulse, region, point: worldPoint, localY: p?.y, localZ: p?.z });
    });
    return impacts;
  }

  getVehiclePose(): VehiclePose {
    if (!this.chassisBody || !this.vehicle) {
      return {
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0, w: 1 },
        linearVelocity: { x: 0, y: 0, z: 0 },
        angularVelocity: { x: 0, y: 0, z: 0 },
        forwardSpeedMs: 0,
        speedKmh: 0,
        steerAngle: 0,
        braking: false,
        wheels: [],
      };
    }

    const p = this.chassisBody.translation();
    const r = this.chassisBody.rotation();
    const lv = this.chassisBody.linvel();
    const av = this.chassisBody.angvel();
    const forwardSpeedMs = this.computeForwardSpeedMs();

    const wheels: WheelPose[] = [];
    const numWheels = this.vehicle.numWheels();
    for (let i = 0; i < numWheels; i++) {
      const conn = this.vehicle.wheelChassisConnectionPointCs(i) ?? { x: 0, y: 0, z: 0 };
      const susp = this.vehicle.wheelSuspensionLength(i) ?? (this.spec?.suspensionRestLength ?? 0.32);
      const steer = this.vehicle.wheelSteering(i) ?? 0;
      const rot = this.vehicle.wheelRotation(i) ?? 0;
      const inContact = this.vehicle.wheelIsInContact(i);
      wheels.push({
        localPosition: {
          x: conn.x,
          y: conn.y - susp,
          z: conn.z,
        },
        steering: steer,
        rotation: rot,
        suspensionLength: susp,
        inContact,
      });
    }

    return {
      position: { x: p.x, y: p.y, z: p.z },
      rotation: { x: r.x, y: r.y, z: r.z, w: r.w },
      linearVelocity: { x: lv.x, y: lv.y, z: lv.z },
      angularVelocity: { x: av.x, y: av.y, z: av.z },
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

  shiftOrigin(offsetZ: number): void {
    const world = this.requireWorld();
    world.forEachRigidBody((body) => {
      if (body.isFixed()) return;
      const t = body.translation();
      body.setTranslation({ x: t.x, y: t.y, z: t.z + offsetZ }, true);
    });
  }

  takeSnapshot(distanceMeters: number, simTime: number): PhysicsSnapshot {
    const world = this.requireWorld();
    if (!this.chassisBody) {
      throw new Error('未生成玩家车辆，无法拍摄物理快照。');
    }
    return {
      worldBytes: world.takeSnapshot(),
      cargoHandle: this.cargoBody?.handle,
      trafficHandles: Array.from(this.traffic, ([id, body]) => [id, body.handle]),
      controls: this.controls.snapshot(),
      braking: this.currentBraking,
      chassisHandle: this.chassisBody.handle,
      steerAngle: this.currentSteerAngle,
      distanceMeters,
      capturedAtSimTime: simTime,
      rampSplitZ: this.rampSplitZ,
    };
  }

  restoreSnapshot(snapshot: PhysicsSnapshot, spec: VehicleSpec): void {
    if (!rapierInitPromise) {
      throw new Error('Rapier 尚未初始化，无法恢复快照。');
    }
    this.dispose();

    const restored = RAPIER.World.restoreSnapshot(snapshot.worldBytes);
    this.world = restored;
    if (snapshot.cargoHandle !== undefined) this.cargoBody = restored.getRigidBody(snapshot.cargoHandle);
    this.spec = spec;
    this.currentSteerAngle = snapshot.steerAngle;
    this.currentBraking = snapshot.braking;
    this.controls.reset(snapshot.controls);
    for (const [id, handle] of snapshot.trafficHandles) {
      const body = restored.getRigidBody(handle);
      if (!body) continue;
      this.traffic.set(id, body);
      for (let i = 0; i < body.numColliders(); i++) {
        this.colliderToTrafficId.set(body.collider(i).handle, id);
      }
    }

    const chassis = restored.getRigidBody(snapshot.chassisHandle);
    if (!chassis) {
      throw new Error(`快照中找不到底盘刚体句柄 ${snapshot.chassisHandle}。`);
    }
    this.chassisBody = chassis;
    this.chassisBody.setLinearDamping(this.controls.brakeFailed ? 0.008 : 0.04);

    // 恢复固定地面与护栏引用（0 路面，1 中央护栏，其余为主路与匝道护栏）。
    this.groundBody = null;
    this.rampSplitZ = snapshot.rampSplitZ;
    this.guardrailHandles.clear();
    restored.forEachRigidBody((body) => {
      if (body.isFixed()) {
        this.groundBody = body;
        this.groundHalfLength = body.collider(0).halfExtents()?.z ?? this.groundHalfLength;
        for (let i = 1; i < body.numColliders(); i++) {
          this.guardrailHandles.add(body.collider(i).handle);
        }
      }
    });

    // Rapier 快照不序列化 VehicleController，恢复后按同一 VehicleSpec 重挂（architecture.md §1.3）
    this.attachVehicleController(spec);
  }

  dispose(): void {
    if (this.world) {
      if (this.vehicle) {
        this.world.removeVehicleController(this.vehicle);
      }
      this.world.free();
    }
    this.traffic.clear();
    this.colliderToTrafficId.clear();
    this.guardrailHandles.clear();
    this.world = null;
    this.cargoBody = null;
    this.vehicle = null;
    this.chassisBody = null;
    this.groundBody = null;
  }

  private requireWorld(): RAPIER.World {
    if (!this.world) {
      throw new Error('RapierAdapter.init() 尚未调用。');
    }
    return this.world;
  }

  /** 计算底盘在世界坐标系中的前进方向单位向量（本地 −Z 经四元数旋转） */
  private getChassisForwardDir(): Vec3 {
    if (!this.chassisBody) return { x: 0, y: 0, z: -1 };
    const { x, y, z, w } = this.chassisBody.rotation();
    // q * (0, 0, -1) * q^-1
    return {
      x: -2 * (x * z + w * y),
      y: -2 * (y * z - w * x),
      z: -(1 - 2 * (x * x + y * y)),
    };
  }

  private computeForwardSpeedMs(): number {
    if (!this.chassisBody) return 0;
    const lv = this.chassisBody.linvel();
    const fwd = this.getChassisForwardDir();
    return lv.x * fwd.x + lv.y * fwd.y + lv.z * fwd.z;
  }
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}
