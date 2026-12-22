import type { Biome } from '../world/BiomeTimeline';

export type VehicleKind =
  | 'sedan'
  | 'truck'
  | 'etrike'
  | 'ebike'
  | 'van'
  | 'bus'
  | 'suv'
  | 'tractor'
  | 'police';

export const VEHICLE_KINDS: readonly VehicleKind[] = [
  'sedan',
  'truck',
  'etrike',
  'ebike',
  'van',
  'bus',
  'suv',
  'tractor',
  'police',
] as const;

export interface VehicleKindSpec {
  readonly kind: VehicleKind;
  readonly length: number;
  readonly width: number;
  readonly height: number;
  readonly cruiseKmh: readonly [number, number];
  /** 允许出现的车道（0=快车道, 1=中车道, 2=慢车道, 3=应急车道） */
  readonly allowedLanes: readonly (0 | 1 | 2 | 3)[];
  /** 是否天生属于“违规误入高速”的非机动车/农机（街机模式下撞飞给正向清理奖励） */
  readonly innateRogue: boolean;
  /** 轻型脆弱目标（电动三轮/二轮：撞飞零车损，纯爽感清理） */
  readonly lightTarget: boolean;
  /** 横向自然摇摆幅度（米）与频率（rad/s） */
  readonly wobbleAmp: number;
  readonly wobbleFreq: number;
  /** 街机模式清理奖励基础分 */
  readonly smashBonus: number;
  /** 街机模式清理奖励文案键 */
  readonly smashKey: string;
  /** 街机“正义执行”撞飞后的极轻车损（%），远低于奖励收益 */
  readonly justiceDamagePct: number;
  /** 撞击时是否默认触发高燃爆炸特效 */
  readonly explosiveSmash: boolean;
}

export const VEHICLE_KIND_SPECS: Record<VehicleKind, VehicleKindSpec> = {
  police: {
    kind: 'police',
    length: 4.4,
    width: 1.82,
    height: 1.52,
    cruiseKmh: [72, 72],
    allowedLanes: [3],
    innateRogue: false,
    lightTarget: false,
    wobbleAmp: 0,
    wobbleFreq: 0,
    smashBonus: 0,
    smashKey: '',
    justiceDamagePct: 0,
    explosiveSmash: false,
  },
  sedan: {
    kind: 'sedan',
    length: 4.4,
    width: 1.82,
    height: 1.44,
    cruiseKmh: [82, 118],
    allowedLanes: [0, 1, 2],
    innateRogue: false,
    lightTarget: false,
    wobbleAmp: 0,
    wobbleFreq: 0,
    smashBonus: 320,
    smashKey: 'bonusCutIn',
    justiceDamagePct: 3,
    explosiveSmash: true,
  },
  truck: {
    kind: 'truck',
    length: 8.17,
    width: 2.34,
    height: 2.76,
    cruiseKmh: [72, 92],
    allowedLanes: [1, 2],
    innateRogue: false,
    lightTarget: false,
    wobbleAmp: 0,
    wobbleFreq: 0,
    smashBonus: 360,
    smashKey: 'bonusRogue',
    justiceDamagePct: 4,
    explosiveSmash: true,
  },
  etrike: {
    kind: 'etrike',
    length: 2.65,
    width: 1.24,
    height: 1.56,
    cruiseKmh: [26, 40],
    allowedLanes: [2, 3],
    innateRogue: true,
    lightTarget: true,
    wobbleAmp: 0.24,
    wobbleFreq: 1.9,
    smashBonus: 280,
    smashKey: 'bonusEtrike',
    justiceDamagePct: 2,
    explosiveSmash: true,
  },
  ebike: {
    kind: 'ebike',
    length: 1.85,
    width: 0.78,
    height: 1.48,
    cruiseKmh: [32, 52],
    allowedLanes: [2, 3],
    innateRogue: true,
    lightTarget: true,
    wobbleAmp: 0.42,
    wobbleFreq: 2.6,
    smashBonus: 260,
    smashKey: 'bonusEbike',
    justiceDamagePct: 1,
    explosiveSmash: true,
  },
  van: {
    kind: 'van',
    length: 4.35,
    width: 1.72,
    height: 1.96,
    cruiseKmh: [78, 102],
    allowedLanes: [1, 2],
    innateRogue: false,
    lightTarget: false,
    wobbleAmp: 0.05,
    wobbleFreq: 0.9,
    smashBonus: 340,
    smashKey: 'bonusRogue',
    justiceDamagePct: 3,
    explosiveSmash: true,
  },
  bus: {
    kind: 'bus',
    length: 10.6,
    width: 2.52,
    height: 3.35,
    cruiseKmh: [80, 96],
    allowedLanes: [1, 2],
    innateRogue: false,
    lightTarget: false,
    wobbleAmp: 0,
    wobbleFreq: 0,
    smashBonus: 380,
    smashKey: 'bonusRogue',
    justiceDamagePct: 4,
    explosiveSmash: true,
  },
  suv: {
    kind: 'suv',
    length: 4.72,
    width: 1.96,
    height: 1.76,
    cruiseKmh: [98, 130],
    allowedLanes: [0, 1],
    innateRogue: false,
    lightTarget: false,
    wobbleAmp: 0,
    wobbleFreq: 0,
    smashBonus: 320,
    smashKey: 'bonusCutIn',
    justiceDamagePct: 3,
    explosiveSmash: true,
  },
  tractor: {
    kind: 'tractor',
    length: 4.2,
    width: 1.82,
    height: 1.92,
    cruiseKmh: [20, 30],
    allowedLanes: [2, 3],
    innateRogue: true,
    lightTarget: false,
    wobbleAmp: 0.14,
    wobbleFreq: 1.4,
    smashBonus: 350,
    smashKey: 'bonusTractor',
    justiceDamagePct: 3,
    explosiveSmash: true,
  },
};

export function kindToIndex(kind: VehicleKind | undefined): number {
  const idx = kind ? VEHICLE_KINDS.indexOf(kind) : 0;
  return idx >= 0 ? idx : 0;
}

export function indexToKind(idx: number): VehicleKind {
  return VEHICLE_KINDS[idx] ?? 'sedan';
}

/** 按路段配比挑选街机模式新增车种（保持主体仍是常见车流，适度穿插中国特色路人与误入非机动车） */
export function pickArcadeKind(biome: Biome, roll: number, lane: 0 | 1 | 2 | 3, behind: boolean): VehicleKind {
  if (behind) {
    if (roll < 0.35) return 'suv';
    if (roll < 0.55) return 'van';
    return 'sedan';
  }
  if (lane === 3) {
    if (biome === 'plain' && roll < 0.25) return 'tractor';
    return roll < 0.56 ? 'etrike' : 'ebike';
  }
  if (lane === 0) {
    if (roll < 0.38) return 'suv';
    if (roll < 0.48) return 'van';
    return 'sedan';
  }
  if (lane === 1) {
    if (roll < 0.16) return 'van';
    if (roll < 0.28) return 'suv';
    if (roll < 0.36) return 'bus';
    if (roll < 0.48) return 'truck';
    return 'sedan';
  }
  // lane === 2（慢车道）
  if (biome === 'suburb') {
    if (roll < 0.14) return 'etrike';
    if (roll < 0.26) return 'ebike';
    if (roll < 0.42) return 'van';
    if (roll < 0.54) return 'bus';
    if (roll < 0.68) return 'truck';
    return 'sedan';
  }
  if (biome === 'plain') {
    if (roll < 0.08) return 'tractor';
    if (roll < 0.16) return 'etrike';
    if (roll < 0.22) return 'ebike';
    if (roll < 0.38) return 'van';
    if (roll < 0.52) return 'bus';
    if (roll < 0.68) return 'truck';
    return 'sedan';
  }
  // mountain
  if (roll < 0.09) return 'etrike';
  if (roll < 0.15) return 'ebike';
  if (roll < 0.32) return 'van';
  if (roll < 0.48) return 'bus';
  if (roll < 0.68) return 'truck';
  return 'sedan';
}
