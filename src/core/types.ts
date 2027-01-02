/**
 * 核心数学基础类型（纯 TS，不引入 three.js，遵守依赖边界）
 */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export const CARGO_EDGE = 1.25;
export interface CargoPose {
  x: number;
  y: number;
  /** 全局沿路坐标 */
  s: number;
  rotation: Quat;
  speed: number;
}

export type RoadHazardKind = 'nails' | 'banana' | 'puddle' | 'snow';

export interface RoadHazard {
  id: number;
  kind: RoadHazardKind;
  lane: 0 | 1 | 2;
  x: number;
  /** 全局沿路坐标 */
  s: number;
  width: number;
  length: number;
  /** 钉子障碍专用：所在车道红色提示带 */
  redLaneHint?: boolean;
  /** 玩家是否已碾压触发 */
  triggered?: boolean;
}

export interface WheelPose {
  /** 车轮中心相对于车身局部坐标的位置 */
  localPosition: Vec3;
  /** 转向角（弧度） */
  steering: number;
  /** 滚动角（弧度） */
  rotation: number;
  /** 悬挂当前长度 */
  suspensionLength: number;
  /** 是否接地 */
  inContact: boolean;
}

export interface VehiclePose {
  position: Vec3;
  rotation: Quat;
  linearVelocity: Vec3;
  angularVelocity: Vec3;
  /** 前进方向标量速度（m/s，前进 −Z 为正） */
  forwardSpeedMs: number;
  /** 仪表时速（km/h），倒挡也显示正读数。 */
  speedKmh: number;
  reversing?: boolean;
  brakeFailed?: boolean;
  /** D 险情：压中钉子后等待爆胎倒计时中 */
  nailPunctured?: boolean;
  /** D 险情：当前处于爆胎跑偏失控状态 */
  tireBlowout?: boolean;
  blowoutSide?: -1 | 1;
  /** K 险情：当前处于滑溜路面侧滑失控状态 */
  skidding?: boolean;
  skidKind?: Exclude<RoadHazardKind, 'nails'>;
  /** 当前转向输入（−1 右转 / +1 左转，或按标准右手系定义） */
  steerAngle: number;
  /** 刹车状态（供尾灯点亮） */
  braking: boolean;
  wheels: WheelPose[];
}

export interface ControlInput {
  /** 油门 0..1 */
  throttle: number;
  /** 刹车 0..1 */
  brake: number;
  /** 转向 −1（左）.. +1（右） */
  steer: number;
  /** 加速键（Shift）：按住时提高前进驱动力 */
  boost?: boolean;
  sirenActive?: boolean;
}

export type PlayerVehicle = 'sedan-v1' | 'police' | 'su7' | 'v800' | 'heavy-truck' | 'macaron';

export interface VehicleSpec {
  id: PlayerVehicle;
  massKg: number;
  chassisSize: { width: number; height: number; length: number };
  wheelTrackHalf: number;
  /** 异宽轮胎的后轴可独立指定，缺省时沿用前轴。 */
  rearWheelTrackHalf?: number;
  wheelBaseHalf: number;
  /** 前后轴中点相对车身中心的纵向偏移，负值表示前悬较短。 */
  axleCenterZ?: number;
  wheelRadius: number;
  rearWheelRadius?: number;
  suspensionRestLength: number;
  suspensionStiffness: number;
  suspensionCompression: number;
  suspensionRelaxation: number;
  maxSuspensionTravel: number;
  maxSuspensionForce: number;
  frictionSlip: number;
  sideFrictionStiffness: number;
  maxEngineForce: number;
  maxBrakeForce: number;
  maxSteerRad: number;
  steeringResponse?: number;
  highSpeedSteerScale?: number;
  swayAboveKmh?: number;
  fragileBrakes?: boolean;
  /** 演示巡航、直接接管和重新发车使用同一标定。 */
  startSpeedKmh: number;
  maxSpeedKmh: number;
  modelUrl: string;
  cabOffset?: Vec3;
  cockpitCameraOffset: Vec3;
  chaseCameraOffset: Vec3;
}

/**
 * 首版默认小轿车参数（沿用 doc/plan.md §2.3 原型初值并适配 Rapier）
 * 前进方向约定为 −Z。
 */
export const DEFAULT_SEDAN_SPEC: VehicleSpec = {
  id: 'sedan-v1',
  massKg: 1200,
  // 轩逸·经典，前后悬 908 / 1023 mm，轮胎 195/60 R16。
  chassisSize: { width: 1.76, height: 0.7, length: 4.631 },
  wheelTrackHalf: 0.77,
  wheelBaseHalf: 1.35,
  axleCenterZ: -0.0575,
  wheelRadius: 0.3202,
  suspensionRestLength: 0.32,
  suspensionStiffness: 30,
  suspensionCompression: 4.4,
  suspensionRelaxation: 4.8,
  maxSuspensionTravel: 0.22,
  maxSuspensionForce: 28000,
  frictionSlip: 1.8,
  sideFrictionStiffness: 1.5,
  maxEngineForce: 5400,
  maxBrakeForce: 110,
  maxSteerRad: 0.42,
  steeringResponse: 1.12,
  startSpeedKmh: 80,
  maxSpeedKmh: 180,
  modelUrl: './assets/models/player-sedan-draco.glb',
  cockpitCameraOffset: { x: -0.38, y: 0.69, z: 0.15 },
  chaseCameraOffset: { x: 0, y: 2.22, z: 7.15 },
};
