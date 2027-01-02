import type { TrafficCar } from '../traffic/TrafficSystem';
import type { CargoPose, ControlInput, VehiclePose, VehicleSpec, Vec3 } from '../types';
import type { DamageRegion } from '../model';
import type { DriveControlsState, SlipperyKind } from './DriveControls';
import type { RoadPhysicsForces } from '../world/RoadCurve';

/**
 * 碰撞对象分类（用于区分"他车安全"与护栏擦碰等扣分项）
 */
export type ImpactTargetKind = 'traffic' | 'guardrail' | 'debris' | 'unknown';

/**
 * 物理引擎抽象接口（对应 doc/architecture.md §1.3）
 * 首选 Rapier 0.21；若后续需要，可在不影响上层的情况下替换为 cannon-es。
 */
export interface PhysicsSnapshot {
  worldBytes: Uint8Array;
  chassisHandle: number;
  steerAngle: number;
  trafficHandles: [number, number][];
  braking: boolean;
  controls?: DriveControlsState;
  distanceMeters: number;
  capturedAtSimTime: number;
  rampSplitZ?: number;
  cargoHandle?: number;
}

export interface Impact {
  /** 对方碰撞体句柄 */
  id: number;
  kind: ImpactTargetKind;
  /** 仅当 kind === 'traffic' 时提供对应交通车 ID */
  actorId?: number;
  impulse: number;
  region: DamageRegion;
  /** 接触解算点，使用当前浮动原点下的物理坐标。 */
  point?: Vec3;
  /** 碰撞点相对自车局部坐标（用于估算是否靠近乘员舱） */
  localY?: number;
  localZ?: number;
}

export interface PhysicsAdapter {
  readonly engineName: string;
  init(): Promise<void>;
  createRoadGround(width: number, length: number): void;
  /** 用顺行里程把出口安放在当前物理坐标系。null 表示普通主路。 */
  repairVehicle?(): void;
  syncExitRamp?(distanceMeters: number | null, playerZ: number): void;
  spawnPlayerVehicle(spec: VehicleSpec, position: Vec3, initialSpeedKmh: number): void;
  /** 将翻覆或卡住的玩家车辆一键摆正到指定安全位置，不重置车流与车损 */
  recoverVehicle(position: Vec3, speedMs?: number): void;
  syncTraffic(cars: readonly TrafficCar[], origin: number, playerS: number, softRogue?: boolean, shield?: boolean, ramAll?: boolean): void;
  launchCargo?(playerX:number, speedMs:number):void;
  dropCargo(truck: TrafficCar, origin: number): void;
  readCargo(origin: number): CargoPose | null;
  removeCargo(): void;
  cruise(speedMs: number): void;
  setVehicleControls(input: ControlInput, dt: number, roadGrip?: number, roadCurve?: RoadPhysicsForces): void;
  /** D 险情：碾压钉子触发延时爆胎 */
  triggerNailPuncture(side: -1 | 1, delaySec?: number): void;
  /** K 险情：碾压香蕉皮/积水/积雪触发侧滑失控 */
  triggerSkid(kind: SlipperyKind, dir: -1 | 1, durationSec?: number): void;
  /** 后车追尾时触发车身偏航与短暂的轮胎失抓。 */
  triggerRearImpact(dir: -1 | 1, closingSpeedMs: number): void;
  step(dt: number): void;
  getVehiclePose(): VehiclePose;
  /** 返回当前固定步中所有有效接触（去重与合并由 ImpactAggregator 负责） */
  getImpacts(): Impact[];
  /** 浮动原点平移：防止长距离无尽驾驶浮点抖动 */
  shiftOrigin(offsetZ: number): void;
  /** 拍下物理世界快照（服务 §6.5 任意险情重试） */
  takeSnapshot(distanceMeters: number, simTime: number): PhysicsSnapshot;
  /** 从快照恢复物理世界并自动重挂射线车辆控制器 */
  restoreSnapshot(snapshot: PhysicsSnapshot, spec: VehicleSpec): void;
  dispose(): void;
}
