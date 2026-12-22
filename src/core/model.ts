import type { Biome } from './world/BiomeTimeline';
import type { ImpactTargetKind } from './physics/PhysicsAdapter';
import type { PlayerVehicle } from './types';
import type { DrivingHighlights } from './scoring/DrivingHighlights';
/**
 * 会话级共享数据结构（纯数据，便于记录、回放、评分与界面读取）。
 */
export type DamageRegion = 'front' | 'rear' | 'left' | 'right';
export type Damage = Record<DamageRegion, number>;
export type SlowMode = 'auto' | 'manual' | 'off';
export type GameMode = 'arcade' | 'classic';
export type ScenarioType =
  | 'suddenBrake'
  | 'cutIn'
  | 'fallingCargo'
  | 'etrikeSwerve'
  | 'ebikeWeave'
  | 'wrongWay'
  | 'reversingCar';
export type IncidentOutcome = 'active' | 'avoided' | 'collision' | 'interrupted';
export type EndReason = 'normal' | 'severe' | 'scrap' | 'arrested' | 'policeCrash';
export type Grade = 'S' | 'A' | 'B' | 'C' | 'D';

export interface RewardPopup {
  id: number;
  key: string;
  points: number;
  combo: number;
  mult: number;
  at: number;
  tone: 'speed' | 'nearMiss' | 'smash' | 'evade';
}

export interface ArcadeStats {
  funScore: number;
  combo: number;
  maxCombo: number;
  comboTimer: number;
  speedBand: 0 | 1 | 2 | 3 | 4;
  speedMult: number;
  topSpeedKmh: number;
  highSpeedSec: number;
  nearMissCount: number;
  rogueClearedCount: number;
  popup: RewardPopup | null;
}

export const emptyDamage = (): Damage => ({ front: 0, rear: 0, left: 0, right: 0 });
export function damageTotal(damage: Damage): number {
  const total = damage.front + damage.rear + damage.left + damage.right;
  return total >= 100 - 1e-9 ? 100 : total;
}

export interface Incident {
  id: string;
  type: ScenarioType;
  targetId: number;
  direction?: 'left' | 'front' | 'right';
  biome?: Biome;
  speedKmh?: number;
  action?: 'brake' | 'steerLeft' | 'steerRight';
  /** 每次险情两项独立原始分，整局取平均 */
  reactionPoints?: number;
  maneuverPoints?: number;
  severe?: boolean;
  /** 险情开始（模拟时间 s） */
  start: number;
  /** 玩家首次可感知时刻；反应时间从这里起算 */
  firstVisible: number | null;
  /** 首次有效制动或转向 */
  firstInput: number | null;
  /** 险情期间首次接触 */
  contact: number | null;
  end: number | null;
  outcome: IncidentOutcome;
  damageAtStart: number;
  damageDelta: number;
}

export interface ScoreDeduction {
  /** 词条键，界面按当前语言显示 */
  key: string;
  value: number;
}

export interface CollisionRisk {
  firstVisible: number;
  firstInput: number | null;
  contact: number;
  action?: Incident['action'];
}

export interface Result {
  vehicle?: PlayerVehicle;
  highlights?: DrivingHighlights;
  distanceMeters: number;
  damage: Damage;
  damagePct: number;
  /** 最后一次险情（兼容 M2 结算页） */
  incident: Incident | null;
  incidents: Incident[];
  score: number | null;
  grade: Grade | null;
  /** 自车完好 40 / 乘员 25 / 他车 15 / 反应 10 / 操作 10 */
  components: number[];
  deductions: ScoreDeduction[];
  reason: EndReason;
  severeImpact: boolean;
  collisionCount: number;
  lastImpact: ImpactTargetKind | null;
  risk?: CollisionRisk;
  avoidedCount: number;
  replayAvailable: boolean;
  /** v1.1 极速与趣味统计（兼容旧版可选字段） */
  gameMode?: GameMode;
  funScore?: number;
  topSpeedKmh?: number;
  avgSpeedKmh?: number;
  highSpeedSec?: number;
  maxCombo?: number;
  nearMissCount?: number;
  rogueClearedCount?: number;
}
