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
  rally27: {
    ...DEFAULT_SEDAN_SPEC,
    id: 'rally27',
    modelUrl: './assets/models/player-rally27.glb',
    chassisSize: { width: 2.08, height: .74, length: 4.44 },
    wheelBaseHalf: 1.24,
    axleCenterZ: 0,
    wheelTrackHalf: .865,
    wheelRadius: .38,
    massKg: 1120,
    maxEngineForce: 7600,
    maxBrakeForce: 145,
    maxSpeedKmh: 240,
    maxSteerRad: .47,
    steeringResponse: 1.32,
    highSpeedSteerScale: .94,
    frictionSlip: 2.15,
    sideFrictionStiffness: 1.77,
    chaseCameraOffset: { x: 0, y: 2.53, z: 7.26 },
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
    maxSpeedKmh: 165,
    chaseCameraOffset: { x: 0, y: 4.45, z: 12.05 },
    cabOffset: { x: 0, y: 1.03, z: -2.47 },
    cockpitCameraOffset: { x: -.38, y: 1.72, z: -2.32 },
  },
  minivan: {
    ...DEFAULT_SEDAN_SPEC,
    id: 'minivan',
    chassisSize: { width: 1.76, height: .89, length: 4.42 },
    wheelTrackHalf: .738,
    wheelBaseHalf: 1.36,
    axleCenterZ: 0,
    wheelRadius: .328,
    massKg: 1430,
    maxEngineForce: 6750,
    maxBrakeForce: 132,
    maxSteerRad: .46,
    highSpeedSteerScale: 1.12,
    steeringResponse: 1.45,
    frictionSlip: 2.05,
    sideFrictionStiffness: 1.73,
    maxSpeedKmh: 210,
    chaseCameraOffset: { x: 0, y: 2.84, z: 8.21 },
    cabOffset: { x: 0, y: .23, z: -.57 },
    cockpitCameraOffset: { x: -.38, y: .92, z: -.42 },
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
