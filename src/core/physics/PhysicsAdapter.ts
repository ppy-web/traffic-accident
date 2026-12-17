import type { TrafficCar } from '../traffic/TrafficSystem';
import type { ControlInput, VehiclePose, VehicleSpec, Vec3 } from '../types';

/**
 * 物理引擎抽象接口（对应 doc/architecture.md §1.3）
 * 首选 Rapier 0.21；若 M0 试驾手感不达标，可在不影响上层的情况下替换为 cannon-es。
 */
export interface PhysicsSnapshot {
  worldBytes: Uint8Array;
  chassisHandle: number;
  steerAngle: number;
  trafficHandles: [number, number][];
  braking: boolean;
  distanceMeters: number;
  capturedAtSimTime: number;
}

export interface Impact { id: number; impulse: number; region: 'front' | 'rear' | 'left' | 'right'; }

export interface PhysicsAdapter {
  readonly engineName: string;
  init(): Promise<void>;
  createRoadGround(width: number, length: number): void;
  spawnPlayerVehicle(spec: VehicleSpec, position: Vec3, initialSpeedKmh: number): void;
  syncTraffic(cars: readonly TrafficCar[], origin: number, playerS: number): void;
  cruise(speedMs: number): void;
  setVehicleControls(input: ControlInput, dt: number): void;
  step(dt: number): void;
  getVehiclePose(): VehiclePose;
  getImpacts(): Impact[];
  /** 浮动原点平移：防止长距离无尽驾驶浮点抖动 */
  shiftOrigin(offsetZ: number): void;
  /** 拍下物理世界快照（服务 §6.5 任意险情重试） */
  takeSnapshot(distanceMeters: number, simTime: number): PhysicsSnapshot;
  /** 从快照恢复物理世界并自动重挂射线车辆控制器 */
  restoreSnapshot(snapshot: PhysicsSnapshot, spec: VehicleSpec): void;
  dispose(): void;
}
