import { DEFAULT_SEDAN_SPEC, type PlayerVehicle, type Vec3, type VehicleSpec } from './types';

// 仅用于游戏平衡。沿用轿车的四轮悬挂基准，按各车型的视觉轮心校准轴距和轮距。
export const PLAYER_VEHICLES: Record<PlayerVehicle, VehicleSpec> = {
  'sedan-v1': DEFAULT_SEDAN_SPEC,
  police: {
    ...DEFAULT_SEDAN_SPEC,
    id: 'police',
    maxEngineForce: 6100,
    maxBrakeForce: 125,
    maxSpeedKmh: 260,
  },
  lumin: {
    ...DEFAULT_SEDAN_SPEC,
    id: 'lumin',
    modelUrl: './assets/models/player-lumin.glb',
    // 长安 Lumin（糯玉米）三门版，3270 × 1700 × 1545 mm，轴距 1980 mm，165/70 R14。
    chassisSize: { width: 1.70, height: .68, length: 3.27 },
    wheelBaseHalf: .99,
    axleCenterZ: .025,
    wheelTrackHalf: .735,
    wheelRadius: .293,
    suspensionRestLength: .285,
    massKg: 840,
    maxEngineForce: 4950,
    maxBrakeForce: 92,
    startSpeedKmh: 80,
    maxSpeedKmh: 180,
    maxSteerRad: .49,
    steeringResponse: 1.6,
    highSpeedSteerScale: .94,
    frictionSlip: 2.05,
    sideFrictionStiffness: 1.72,
    chaseCameraOffset: { x: 0, y: 2.40, z: 6.28 },
    cockpitCameraOffset: { x: -.365, y: .68, z: .18 },
  },
  su7: {
    ...DEFAULT_SEDAN_SPEC,
    id: 'su7',
    modelUrl: './assets/models/player-su7.glb',
    // 2026 SU7 Max，前悬 975 mm，后悬 1022 mm，21 英寸前后配。
    chassisSize: { width: 1.963, height: 0.7, length: 4.997 },
    wheelBaseHalf: 1.5,
    axleCenterZ: -.0235,
    wheelTrackHalf: .8465,
    rearWheelTrackHalf: .841,
    wheelRadius: .35245,
    rearWheelRadius: .35945,
    massKg: 1550,
    maxEngineForce: 10600,
    maxBrakeForce: 185,
    startSpeedKmh: 120,
    maxSpeedKmh: 320,
    maxSteerRad: 0.49,
    steeringResponse: 1.5,
    highSpeedSteerScale: 1.22,
    frictionSlip: 2.25,
    sideFrictionStiffness: 1.8,
    chaseCameraOffset: { x: 0, y: 2.34, z: 7.75 },
  },
  'heavy-truck': {
    ...DEFAULT_SEDAN_SPEC,
    id: 'heavy-truck',
    modelUrl: './assets/models/player-howo.glb',
    chassisSize: { width: 2.4, height: 1.22, length: 7.74 },
    wheelTrackHalf: 1.025,
    wheelBaseHalf: 2.32,
    axleCenterZ: -.15,
    wheelRadius: .51,
    suspensionRestLength: .37,
    suspensionStiffness: 34,
    maxSuspensionForce: 81000,
    massKg: 5800,
    maxEngineForce: 22600,
    maxBrakeForce: 249,
    maxSteerRad: .39,
    highSpeedSteerScale: .91,
    steeringResponse: .77,
    frictionSlip: 2.1,
    sideFrictionStiffness: 1.82,
    startSpeedKmh: 65,
    maxSpeedKmh: 165,
    chaseCameraOffset: { x: 0, y: 4.45, z: 12.05 },
    cabOffset: { x: 0, y: 1.03, z: -2.47 },
    cockpitCameraOffset: { x: -.38, y: 1.72, z: -2.32 },
  },
  v800: {
    ...DEFAULT_SEDAN_SPEC,
    id: 'v800',
    modelUrl: './assets/models/player-v800.glb',
    chassisSize: { width: 2, height: 0.92, length: 5.5 },
    wheelBaseHalf: 1.78,
    axleCenterZ: -0.08,
    wheelTrackHalf: 0.84,
    wheelRadius: 0.409,
    massKg: 1950,
    maxEngineForce: 9400,
    // 长轴 MPV 的转向建立更缓，保留 150 km/h 以上的侧摆特性。
    steeringResponse: .89,
    highSpeedSteerScale: .96,
    startSpeedKmh: 95,
    maxSpeedKmh: 220,
    swayAboveKmh: 150,
    fragileBrakes: true,
    chaseCameraOffset: { x: 0, y: 2.82, z: 8.32 },
  },
};

/** 0、1 为前轮，2、3 为后轮。 */
export function wheelRadiusAt(spec: VehicleSpec, i: number): number {
  return i < 2 ? spec.wheelRadius : spec.rearWheelRadius ?? spec.wheelRadius;
}

/** 物理和回放共用轮心坐标。不同半径时补偿悬架挂点高度，让四个轮胎在同一平面接地。 */
export function wheelCenter(spec: VehicleSpec, i: number, suspensionLength = 0): Vec3 {
  const track = i < 2 ? spec.wheelTrackHalf : spec.rearWheelTrackHalf ?? spec.wheelTrackHalf;
  const rise = wheelRadiusAt(spec, i) - spec.wheelRadius;
  return {
    x: (i % 2 ? 1 : -1) * track,
    y: -spec.chassisSize.height * .22 + rise - suspensionLength,
    z: (spec.axleCenterZ ?? 0) + (i < 2 ? -1 : 1) * spec.wheelBaseHalf,
  };
}

export function isPlayerVehicle(value: unknown): value is PlayerVehicle {
  return typeof value === 'string' && Object.hasOwn(PLAYER_VEHICLES, value);
}

export const WRONG_WAY_LIMIT_METERS = 2_000;
