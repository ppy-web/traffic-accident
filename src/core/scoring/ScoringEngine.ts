import type { MergedImpact } from '../damage/ImpactAggregator';
import type { ArcadeStats, CollisionRisk, Damage, EndReason, GameMode, Incident, Result, ScoreDeduction } from '../model';
import { scoreToGrade } from './grades';
import { SEVERE_IMPULSE_RATIO } from '../damage/DamageModel';
import { rampAt, stageAt } from '../world/StageTimeline';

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
  stageReached?: Result['stageReached'];
  mission?: Result['mission'];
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

/** 判官积分受出口与终局类型影响，百分制评级只看执法、车况和战果。 */
function judgeResult(input: ScoreInput, stats: ArcadeStats, damagePct: number) {
  const exiting = input.reason === 'exit';
  const stageReached = input.stageReached ?? stageAt(
    exiting ? (rampAt(input.distanceMeters) ?? input.distanceMeters) - 1 : input.distanceMeters,
  );
  const exitedAt = exiting ? ([10, 20, 30] as const)[stageReached - 1] ?? null : null;
  const baseMultiplier = input.reason === 'severe' || input.reason === 'scrap' ? 0.5
    : stageReached === 4 ? 2.5 : exiting ? 1 + (stageReached - 1) * 0.5 : 1;
  const mission = input.mission && { ...input.mission };
  const stageMultiplier = round1(baseMultiplier + (mission?.completedAt !== undefined ? .3 : 0));
  const judgeScore = Math.max(0, Math.round(stats.funScore * stageMultiplier));
  const captureCount = stats.captureCount ?? 0;
  const validHitCount = stats.validHitCount ?? 0;
  // 每阶段 8 次有效命中拿满打击分；每阶段 6 次清理拿满战果，逮捕等价于 3 次清理。
  const judgeComponents = {
    strikes: round1(Math.min(40, 5 * validHitCount / stageReached)),
    condition: round1(30 * (1 - damagePct / 100)),
    achievements: round1(Math.min(30, 5 * (stats.rogueClearedCount + 3 * captureCount) / stageReached)),
  };
  const score = Math.round(judgeComponents.strikes + judgeComponents.condition + judgeComponents.achievements);
  return {
    stageReached, exitedAt, stageMultiplier, mission, judgeScore, judgeComponents, score,
    captureCount, validHitCount,
  };
}

/** 两种口径共享驾驶明细，追击的命中时刻不参与避险反应时间计算。 */
export function scoreSession(input: ScoreInput): Result {
  const massKg = input.massKg ?? 1200;
  const incidents = input.incidents.map((inc) => ({ ...inc }));
  const lastIncident = incidents.length ? incidents[incidents.length - 1]! : null;
  const hazards = incidents.filter(inc => inc.type !== 'pursuit');
  const avoidedCount = hazards.filter((inc) => inc.outcome === 'avoided').length;
  const damagePct = clamp(input.damagePct, 0, 100);
  const hasArcadeProgress = input.gameMode === 'arcade' && (
    input.distanceMeters >= 150 || (input.arcadeStats?.funScore ?? 0) !== 0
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
        driftPassCount: input.arcadeStats.driftPassCount,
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

  for (const incident of hazards) {
    incident.reactionPoints = round1(scoreIncidentReaction(incident));
    incident.maneuverPoints = round1(scoreIncidentManeuver(incident));
  }
  // 4. 紧急反应（10 分）：逐险情求平均
  const reaction = hazards.length
    ? hazards.reduce((sum, inc) => sum + inc.reactionPoints!, 0) / hazards.length
    : input.risk ? scoreIncidentReaction({ ...input.risk, start: input.risk.firstVisible, outcome: 'collision' }) : 0;

  // 5. 操作合理性（10 分）：逐险情求平均
  const maneuver = hazards.length
    ? hazards.reduce((sum, inc) => sum + inc.maneuverPoints!, 0) / hazards.length
    : clamp(6 - damagePct * 0.1, 0, 10);

  const components = [car, occupant, others, reaction, maneuver].map(round1);
  const judge = input.gameMode === 'arcade' && input.arcadeStats
    ? judgeResult(input, input.arcadeStats, damagePct) : undefined;
  const rawSum = round1(components.reduce((sum, value) => sum + value, 0));
  const total = judge?.score ?? clamp(Math.round(rawSum), 0, 100);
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
    ...judge,
    score: total,
    grade,
    components,
    deductions,
    reason: input.reason,
    severeImpact: input.reason === 'severe'
      || (input.reason === 'scrap' && input.impacts.length > 0)
      || (input.reason !== 'exit' && input.impacts.some(i => i.peakImpulse / massKg >= SEVERE_IMPULSE_RATIO)),
    ...collision,
    risk: input.risk,
    avoidedCount,
    replayAvailable: input.replayAvailable,
    ...arcadeExtra,
  };
}
