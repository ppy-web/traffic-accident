import type { Biome } from './world/BiomeTimeline';
import type { ImpactTargetKind } from './physics/PhysicsAdapter';
import type { PlayerVehicle, RoadHazardKind } from './types';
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
  | 'reversingCar'
  | 'nailBlowout'
  | 'slowBlockade'
  | 'tunnelAccident'
  | 'rearTruck'
  | 'slipperySkid'
  | 'pursuit';
export type IncidentOutcome = 'active' | 'avoided' | 'collision' | 'interrupted';
export type EndReason = 'normal' | 'severe' | 'scrap' | 'arrested' | 'policeCrash' | 'exit';
export type Grade = 'S' | 'A' | 'B' | 'C' | 'D';
export type PoliceStatus = 'none' | 'wanted' | 'arresting' | 'arrested';

export interface PoliceAlertState {
  status: PoliceStatus;
  /** 当前通缉/逮捕阶段剩余时长（秒） */
  remaining: number;
  /** 当前阶段总时长（秒） */
  duration: number;
  /** 触发序号（每次重新触发递增） */
  seq: number;
}

export interface RewardPopup {
  id: number;
  key: string;
  points: number;
  combo: number;
  mult: number;
  at: number;
  tone: 'speed' | 'nearMiss' | 'smash' | 'evade';
  fromItem?: boolean;
}

export interface ArcadeStats {
  captureCount?: number;
  validHitCount?: number;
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
/** 极速模式车损满格后保留最后一段结构耐久。分区原值随快照和回放保存。 */
export const ARCADE_DAMAGE_LIMIT = 180;
export function damageLoad(damage:Damage):number {
  return damage.front+damage.rear+damage.left+damage.right;
}

/** 回放帧存储为 float32，满损边界允许一个取整误差。 */
export function wreckReserve(damage:Damage):number|null {
  const load = damageLoad(damage);
  if (load<100-1e-5) return null;
  return Math.max(0,Math.ceil(ARCADE_DAMAGE_LIMIT-load-1e-5));
}

/** 评分、车况百分比和历史记录沿用 0–100。 */
export function damageTotal(damage: Damage): number {
  const total = damageLoad(damage);
  return total >= 100 - 1e-9 ? 100 : total;
}

export interface Incident {
  id: string;
  type: ScenarioType;
  pursuitOutcome?: 'capture' | 'escaped';
  bounty?: 1 | 2 | 3;
  targetId: number;
  /** 多车类险情（如 F 龟速并排堵路）涉及的全部目标车 ID */
  targetIds?: number[];
  /** 路面障碍类险情（D 钉子 / K 香蕉皮积水积雪）关联的障碍元数据 */
  hazardId?: number;
  hazardKind?: RoadHazardKind;
  hazardLane?: 0 | 1 | 2;
  /** I 隧道事故子类型：进洞暗适应事故 / 出洞强光闪眼事故 */
  tunnelPhase?: 'enter' | 'exit';
  /** L 多重险情配对标识：指向同时并发的另一事件 ID */
  pairedWith?: string;
  direction?: 'left' | 'front' | 'right' | 'rear';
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

/** V2 的本机摘要。旧局没有这些字段，null 表示本局没有驶出。 */
export interface JudgeSummary {
  stageReached?: 1 | 2 | 3 | 4;
  exitedAt?: 10 | 20 | 30 | null;
  captureCount?: number;
  judgeScore?: number;
}

export interface Result extends JudgeSummary {
  vehicle?: PlayerVehicle;
  highlights?: DrivingHighlights;
  distanceMeters: number;
  damage: Damage;
  damagePct: number;
  /** 最后一次险情（兼容 M2 结算页） */
  incident: Incident | null;
  incidents: Incident[];
  /** 评级用的百分制分数。街机模式的最终判官积分见 judgeScore。 */
  score: number | null;
  grade: Grade | null;
  stageMultiplier?: number;
  mission?: import('./scoring/MissionSystem').Mission;
  validHitCount?: number;
  judgeComponents?: { strikes: number; condition: number; achievements: number };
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
