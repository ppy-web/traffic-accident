import type { MergedImpact } from '../damage/ImpactAggregator';
import type { ArcadeStats, CollisionRisk, Damage, EndReason, GameMode, Incident, Result, ScoreDeduction } from '../model';
import { scoreToGrade } from './grades';
import { SEVERE_IMPULSE_RATIO } from '../damage/DamageModel';

export interface ScoreInput {
  vehicle?: Result['vehicle'];
  highlights?: Result['highlights'];
  distanceMeters: number;
  damage: Damage;
  damagePct: number;
  incidents: readonly Incident[];
  impacts: readonly MergedImpact[];
  reason: EndReason;
  massKg?: number;
  replayAvailable: boolean;
  risk?: CollisionRisk;
  gameMode?: GameMode;
  arcadeStats?: ArcadeStats;
  durationSec?: number;
}

const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));
const round1 = (v: number): number => Math.round(v * 10) / 10;

function scoreIncidentReaction(inc: Pick<Incident, 'firstVisible' | 'firstInput' | 'start' | 'outcome'>): number {
  const base = inc.firstVisible ?? inc.start;
  if (inc.firstInput === null) {
    if (inc.outcome === 'avoided') return 7;
    if (inc.outcome === 'interrupted') return 5;
    return 0;
  }
  const rt = Math.max(0, inc.firstInput - base);
  // 只计模拟秒，排除暂停、特写和回放。
  return clamp(10 - Math.max(0, rt - 0.5) * 3, 0, 10);
}

function scoreIncidentManeuver(inc: Incident): number {
  if (inc.outcome === 'avoided') return 10;
  if (inc.outcome === 'interrupted') return 6;
  return clamp(6 - inc.damageDelta * 0.1, 0, 10);
}

/**
 * 纯函数五项评分引擎（对应 plan.md §6.2 & architecture.md §5.6）
 * 只读取结算快照数据，无副作用，便于单元测试与后续试玩校准。
 */
export function scoreSession(input: ScoreInput): Result {
  const massKg = input.massKg ?? 1200;
  const incidents = input.incidents.map((inc) => ({ ...inc }));
  const lastIncident = incidents.length ? incidents[incidents.length - 1]! : null;
  const avoidedCount = incidents.filter((inc) => inc.outcome === 'avoided').length;
  const damagePct = clamp(input.damagePct, 0, 100);
  const hasArcadeProgress = input.gameMode === 'arcade' && (
    input.distanceMeters >= 150 || (input.arcadeStats?.funScore ?? 0) > 0
  );
  const scored = incidents.length > 0 || input.reason !== 'normal' || hasArcadeProgress;
  const collision = { collisionCount: input.impacts.length, lastImpact: input.impacts.at(-1)?.kind ?? null };
  const driving = input.highlights ? { vehicle: input.vehicle, highlights: { ...input.highlights } } : {};

  // 均速包含倒车与逆行，里程纪录仍只计算顺行距离。
  const travel = input.highlights?.travelledMeters ?? input.distanceMeters;
  const avgSpeedKmh = input.durationSec && input.durationSec > 0.5
    ? Math.round((travel / input.durationSec) * 3.6)
    : undefined;
  const arcadeExtra = input.arcadeStats
    ? {
        gameMode: input.gameMode,
        funScore: input.arcadeStats.funScore,
        topSpeedKmh: input.arcadeStats.topSpeedKmh,
        ...(avgSpeedKmh !== undefined ? { avgSpeedKmh } : {}),
        highSpeedSec: input.arcadeStats.highSpeedSec,
        maxCombo: input.arcadeStats.maxCombo,
        nearMissCount: input.arcadeStats.nearMissCount,
        rogueClearedCount: input.arcadeStats.rogueClearedCount,
      }
    : {
        ...(input.gameMode ? { gameMode: input.gameMode } : {}),
        ...(avgSpeedKmh !== undefined ? { avgSpeedKmh } : {}),
      };

  if (!scored) {
    return {
      ...driving,
      distanceMeters: input.distanceMeters,
      damage: { ...input.damage },
      damagePct,
      incident: null,
      incidents,
      score: null,
      grade: null,
      components: [],
      deductions: [],
      reason: input.reason,
      severeImpact: false,
      ...collision,
      avoidedCount: 0,
      replayAvailable: input.replayAvailable,
      ...arcadeExtra,
    };
  }

  // 1. 自车完好程度（40 分）
  const car = clamp(40 * (1 - damagePct / 100), 0, 40);

  // 2. 车内人员安全（25 分）：按乘员舱加权冲击估算，不推断真实伤情
  const cabinPenalty = input.impacts.reduce(
    (sum, imp) => sum + (imp.peakImpulse / massKg) * imp.cabinFactor * 2.0,
    0,
  );
  const occupant = clamp(25 - cabinPenalty, 0, 25);

  // 3. 其他车辆及人员安全（15 分）：仅对涉及交通车的碰撞扣分，撞护栏不扣此项
  const othersPenalty = input.impacts
    .filter((imp) => imp.kind === 'traffic')
    .reduce((sum, imp) => sum + 3 + (imp.peakImpulse / massKg) * 1.2, 0);
  const others = clamp(15 - othersPenalty, 0, 15);

  for (const incident of incidents) {
    incident.reactionPoints = round1(scoreIncidentReaction(incident));
    incident.maneuverPoints = round1(scoreIncidentManeuver(incident));
  }
  // 4. 紧急反应（10 分）：逐险情求平均
  const reaction = incidents.length
    ? incidents.reduce((sum, inc) => sum + inc.reactionPoints!, 0) / incidents.length
    : input.risk ? scoreIncidentReaction({ ...input.risk, start: input.risk.firstVisible, outcome: 'collision' }) : 0;

  // 5. 操作合理性（10 分）：逐险情求平均
  const maneuver = incidents.length
    ? incidents.reduce((sum, inc) => sum + inc.maneuverPoints!, 0) / incidents.length
    : clamp(6 - damagePct * 0.1, 0, 10);

  const components = [car, occupant, others, reaction, maneuver].map(round1);
  // 极速狂飙“正义执行”正向加分：清理违规车/非机动车每次 +4 分、高速/擦肩额外奖励，净收益远大于轻微刮擦车损
  const justiceBonus = input.gameMode === 'arcade' && input.arcadeStats
    ? Math.min(20, input.arcadeStats.rogueClearedCount * 4 + Math.min(6, input.arcadeStats.nearMissCount * 0.8))
    : 0;
  const rawSum = round1(components.reduce((sum, value) => sum + value, 0)) + justiceBonus;
  const total = clamp(Math.round(rawSum), 0, 100);
  const grade = scoreToGrade(total);

  const deductions: ScoreDeduction[] = [];
  if (car < 40) deductions.push({ key: 'deductCarDamage', value: round1(40 - car) });
  if (occupant < 25) deductions.push({ key: 'deductCabinImpact', value: round1(25 - occupant) });
  if (others < 15) deductions.push({ key: 'deductOtherTraffic', value: round1(15 - others) });
  if (reaction < 10) deductions.push({ key: 'deductSlowReaction', value: round1(10 - reaction) });
  if (maneuver < 10) deductions.push({ key: 'deductManeuver', value: round1(10 - maneuver) });

  return {
    ...driving,
    distanceMeters: input.distanceMeters,
    damage: { ...input.damage },
    damagePct,
    incident: lastIncident,
    incidents,
    score: total,
    grade,
    components,
    deductions,
    reason: input.reason,
    severeImpact: input.reason === 'severe'
      || (input.reason === 'scrap' && input.impacts.length > 0)
      || input.impacts.some(i => i.peakImpulse / massKg >= SEVERE_IMPULSE_RATIO),
    ...collision,
    risk: input.risk,
    avoidedCount,
    replayAvailable: input.replayAvailable,
    ...arcadeExtra,
  };
}
