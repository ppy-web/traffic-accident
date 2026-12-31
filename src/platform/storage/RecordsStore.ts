import type { EndReason, GameMode, Grade, JudgeSummary, Result, ScenarioType } from '../../core/model';
import type { ImpactTargetKind } from '../../core/physics/PhysicsAdapter';
import { isPlayerVehicle } from '../../core/PlayerVehicles';
import { isPersonaId, pickArcadePersona, type PersonaId } from '../../core/scoring/ArcadePersonas';

const judgeBests = ['judgeScore', 'stageReached', 'captureCount'] as const;
type JudgeBest = typeof judgeBests[number];

export interface DriveSummary extends JudgeSummary {
  id: string;
  endedAt: number;
  score: number;
  grade: Grade;
  distanceMeters: number;
  damagePct: number;
  avoided: number;
  reason: EndReason;
  lastType: ScenarioType | null;
  incidents: number;
  impacts: number;
  lastImpact: ImpactTargetKind | null;
  gameMode?: GameMode;
  vehicle?: Result['vehicle'];
  personaId?: PersonaId;
  funScore?: number;
  topSpeedKmh?: number;
  maxCombo?: number;
  newBests?: JudgeBest[];
}

export interface Records {
  version: 1;
  best: Pick<JudgeSummary, JudgeBest> & {
    score: number | null; distanceMeters: number; avoided: number; funScore?: number;
  };
  recent: DriveSummary[];
}

const key = 'cd_records_v1';
const blank = (): Records => ({
  version: 1, best: { score: null, distanceMeters: 0, avoided: 0 }, recent: [],
});
const nonnegative = (value: number) => Number.isFinite(value) && value >= 0;
const validCount = (value?: number) => value === undefined || (Number.isSafeInteger(value) && value >= 0);

function validJudge(item: JudgeSummary): boolean {
  return validCount(item.judgeScore) && validCount(item.captureCount) &&
    (item.stageReached === undefined || [1, 2, 3, 4].includes(item.stageReached)) &&
    (item.exitedAt === undefined || item.exitedAt === null || [10, 20, 30].includes(item.exitedAt));
}

function valid(item: DriveSummary): boolean {
  return !!item && typeof item.id === 'string' && nonnegative(item.endedAt) && item.endedAt < 8.64e15 &&
    Number.isInteger(item.score) && item.score >= 0 && item.score <= 100 &&
    ['S','A','B','C','D'].includes(item.grade) && nonnegative(item.distanceMeters) &&
    nonnegative(item.damagePct) && item.damagePct <= 100 && nonnegative(item.avoided) &&
    nonnegative(item.incidents) && nonnegative(item.impacts) &&
    (item.vehicle === undefined || isPlayerVehicle(item.vehicle)) &&
    (item.personaId === undefined || isPersonaId(item.personaId)) &&
    validJudge(item) &&
    (item.newBests === undefined || (Array.isArray(item.newBests) && item.newBests.every(b => judgeBests.includes(b)))) &&
    ['normal','severe','scrap','arrested','policeCrash','exit'].includes(item.reason) &&
    [null,'traffic','debris','guardrail','unknown'].includes(item.lastImpact) &&
    [
      null,
      'suddenBrake',
      'fallingCargo',
      'cutIn',
      'etrikeSwerve',
      'ebikeWeave',
      'wrongWay',
      'reversingCar',
      'nailBlowout',
      'slowBlockade',
      'tunnelAccident',
      'rearTruck',
      'slipperySkid',
      'pursuit',
    ].includes(item.lastType);
}

function read(raw: string | null): Records {
  if (!raw) return blank();
  try {
    const { version, best, recent } = JSON.parse(raw) as Records;
    if (version !== 1 || !Array.isArray(recent) || !best ||
        !(best.score === null || (nonnegative(best.score) && best.score <= 100)) ||
        !(best.funScore === undefined || nonnegative(best.funScore)) || !validJudge(best) ||
        !nonnegative(best.distanceMeters) || !nonnegative(best.avoided)) return blank();
    // 旧版车型或称号下线后只去掉失效标签，仍按原规则校验并保留成绩。
    for (const item of recent) {
      if (typeof item?.vehicle === 'string' && !isPlayerVehicle(item.vehicle)) delete item.vehicle;
      if (typeof item?.personaId === 'string' && !isPersonaId(item.personaId)) delete item.personaId;
    }
    return { version, best, recent: recent.filter(valid).slice(0,10) };
  } catch { return blank(); }
}

/** 只存稳定类型及数值，不写入回放、快照或本地化文案。浏览器拒绝读写时保留会话内摘要。 */
export class RecordsStore {
  private storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  private records = blank();

  constructor(storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>) {
    try {
      this.storage = storage ?? window.localStorage;
      this.records = read(this.storage.getItem(key));
      this.storage.setItem(key + '_probe', '1');
      this.storage.removeItem(key + '_probe');
    } catch { this.storage = undefined; }
  }

  get available(): boolean { return !!this.storage; }
  get snapshot(): Records { return this.records; }

  finish(id: string, result: Result, kind: 'official' | 'practice' | 'demo', endedAt = Date.now()): boolean {
    if (kind !== 'official' || result.score === null || !result.grade) return false;
    if (this.storage) {
      try { this.records = read(this.storage.getItem(key)); }
      catch { this.storage = undefined; }
    }
    if (this.records.recent.some(r => r.id === id)) return false;
    const summary: DriveSummary = {
      id, endedAt, score: result.score, grade: result.grade, reason: result.reason,
      distanceMeters: result.distanceMeters, damagePct: result.damagePct, avoided: result.avoidedCount,
      incidents: result.incidents.length, lastType: result.incident?.type ?? null,
      impacts: result.collisionCount, lastImpact: result.lastImpact,
      ...(result.vehicle ? { vehicle: result.vehicle, personaId: pickArcadePersona(result).id } : {}),
      ...(result.gameMode ? { gameMode: result.gameMode } : {}),
      ...(result.funScore !== undefined ? { funScore: result.funScore } : {}),
      ...(result.topSpeedKmh !== undefined ? { topSpeedKmh: result.topSpeedKmh } : {}),
      ...(result.maxCombo !== undefined ? { maxCombo: result.maxCombo } : {}),
      ...(result.judgeScore !== undefined ? {
        stageReached: result.stageReached, exitedAt: result.exitedAt,
        judgeScore: result.judgeScore, captureCount: result.captureCount,
      } : {}),
    };
    const best = this.records.best;
    const hasFunBest = summary.funScore !== undefined || best.funScore !== undefined;
    const nextBest: Records['best'] = {
      ...best,
      score: Math.max(best.score ?? 0, summary.score),
      distanceMeters: Math.max(best.distanceMeters, summary.distanceMeters),
      avoided: Math.max(best.avoided, summary.avoided),
      ...(hasFunBest ? { funScore: Math.max(best.funScore ?? 0, summary.funScore ?? 0) } : {}),
    };
    if (summary.judgeScore !== undefined) {
      summary.newBests = judgeBests.filter(k => (summary[k] ?? 0) > (best[k] ?? 0));
      if (summary.stageReached !== undefined && summary.stageReached > (best.stageReached ?? 0)) {
        nextBest.stageReached = summary.stageReached;
      }
      nextBest.judgeScore = Math.max(best.judgeScore ?? 0, summary.judgeScore);
      nextBest.captureCount = Math.max(best.captureCount ?? 0, summary.captureCount ?? 0);
    }
    this.records = {
      version: 1, recent: [summary, ...this.records.recent].slice(0,10),
      best: nextBest,
    };
    try { this.storage?.setItem(key, JSON.stringify(this.records)); }
    catch { this.storage = undefined; }
    return true;
  }
}
