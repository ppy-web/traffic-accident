import type { MergedImpact } from '../damage/ImpactAggregator';
import type { Damage, EndReason, Incident, Result, ScoreDeduction } from '../model';
import { scoreToGrade } from './grades';

export interface ScoreInput {
  distanceMeters: number;
  damage: Damage;
  damagePct: number;
  incidents: readonly Incident[];
  impacts: readonly MergedImpact[];
  reason: EndReason;
  massKg?: number;
  replayAvailable: boolean;
}

const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));
const round1 = (v: number): number => Math.round(v * 10) / 10;

function scoreIncidentReaction(inc: Incident): number {
  const base = inc.firstVisible ?? inc.start;
  if (inc.firstInput === null) {
    if (inc.outcome === 'avoided') return 7;
    if (inc.outcome === 'interrupted') return 5;
    return 0;
  }
  const rt = Math.max(0, inc.firstInput - base);
  // 0.5 秒内为宽限期，超出后每秒扣 3 分（待试玩校准的原型参数）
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
  const scored = incidents.length > 0 || input.reason !== 'normal';

  if (!scored) {
    return {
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
      avoidedCount: 0,
      replayAvailable: input.replayAvailable,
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

  // 4. 紧急反应（10 分）：逐险情求平均
  const reaction = incidents.length
    ? incidents.reduce((sum, inc) => sum + scoreIncidentReaction(inc), 0) / incidents.length
    : 0;

  // 5. 操作合理性（10 分）：逐险情求平均
  const maneuver = incidents.length
    ? incidents.reduce((sum, inc) => sum + scoreIncidentManeuver(inc), 0) / incidents.length
    : clamp(6 - damagePct * 0.1, 0, 10);

  const components = [car, occupant, others, reaction, maneuver].map(round1);
  const total = clamp(Math.round(car + occupant + others + reaction + maneuver), 0, 100);
  const grade = scoreToGrade(total);

  const deductions: ScoreDeduction[] = [];
  if (car < 40) deductions.push({ key: 'deductCarDamage', value: round1(40 - car) });
  if (occupant < 25) deductions.push({ key: 'deductCabinImpact', value: round1(25 - occupant) });
  if (others < 15) deductions.push({ key: 'deductOtherTraffic', value: round1(15 - others) });
  if (reaction < 10) deductions.push({ key: 'deductSlowReaction', value: round1(10 - reaction) });
  if (maneuver < 10) deductions.push({ key: 'deductManeuver', value: round1(10 - maneuver) });

  return {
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
    avoidedCount,
    replayAvailable: input.replayAvailable,
  };
}
