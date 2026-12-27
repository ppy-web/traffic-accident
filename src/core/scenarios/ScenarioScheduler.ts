import { SeededRandom } from '../rng/SeededRandom';
import type { Incident, ScenarioType } from '../model';
import type { ScenarioDef, ScenarioInstance, TrafficOverride, WorldQuery } from './types';
import { areScenariosCompatible } from './advancedHazards';
import { approach } from './encounter';
import { difficultyAt } from './DifficultyCurve';
import { stageAt, tunnelBlockedByInterchange } from '../world/StageTimeline';
import { nextTunnelBounds } from '../world/BiomeTimeline';

export interface SchedulerOptions {
  /** 首次险情最早触发时间（s） */
  firstDelaySec?: number;
  /** 两次险情之间的最小安全间隔（s） */
  minGapSec?: number;
  /** 调试用：强制只调度某一类险情 */
  forcedScenario?: ScenarioType | null;
  /** 完整场景查找表（强制指定非当前模式默认池的场景时用于定位） */
  allDefs?: readonly ScenarioDef[];
  /** 首轮排除高危逆行与复杂事件，完成 1 次险情后再解锁 */
  unlockAfterFirst?: readonly ScenarioType[];
  /** L 多重险情：是否允许低概率并发第二个事件（硬上限同时 2 个） */
  enableMultiHazard?: boolean;
  /** L 多重险情触发概率（默认 0.18，较低概率） */
  multiHazardChance?: number;
  /** 完成多少次险情后允许随机触发双重险情（默认 2） */
  multiHazardMinCompleted?: number;
  /** 调试/测试用：强制每次主险情叠加第二个事件（上限 2 个） */
  forcedMultiHazard?: boolean;
}

const MAX_CONCURRENT = 2;

/** 仅用于无并发险情时发布的追击。保存调度游标，不把原局的计分事件带入练习。 */
export interface SchedulerSnapshot {
  dailySeed?: number;
  pending: ScenarioType | null;
  lastType: ScenarioType | null;
  lastEndedAt: number;
  lastEndedByType: [ScenarioType, number][];
  completedCount: number;
  drawn: ScenarioType[];
  seq: number;
  forcedScenario: ScenarioType | null;
  forcedMultiHazard: boolean;
  stageDistance: number;
}

function targetIdsOf(inc: Incident): Set<number> {
  const ids = new Set<number>();
  if (inc.targetId > 0) ids.add(inc.targetId);
  if (inc.targetIds) {
    for (const id of inc.targetIds) {
      if (id > 0) ids.add(id);
    }
  }
  return ids;
}

/**
 * 险情调度器（对应 plan.md §3.4 & architecture.md §5.4）
 * - 支持单局无限次连续触发，经典模式一次运行 1 个险情
 * - 街机模式开启 L 多重险情：较低概率同时叠加最多 2 个兼容事件
 * - 自动避免同类连续重复并遵守冷却；车流稀疏时允许从雾外自然引入目标车
 */
export class ScenarioScheduler {
  private readonly defs: readonly ScenarioDef[];
  private readonly allDefs: readonly ScenarioDef[];
  private readonly firstDelaySec: number;
  private readonly minGapSec?: number;
  private readonly unlockAfterFirst: ReadonlySet<ScenarioType>;
  private readonly enableMultiHazard: boolean;
  private readonly multiHazardChance: number;
  private readonly multiHazardMinCompleted: number;
  forcedScenario: ScenarioType | null;
  forcedMultiHazard: boolean;
  stageDistance = 0;

  private readonly activeInstances: ScenarioInstance[] = [];
  private readonly records: Incident[] = [];
  private readonly lastEndedByType = new Map<ScenarioType, number>();
  private lastType: ScenarioType | null = null;
  private lastEndedAt = -Infinity;
  private pending: ScenarioDef | null = null;
  private wantSecondary = false;
  private secondaryDeadline = 0;
  private readonly drawn = new Set<ScenarioType>();
  private seq = 0;
  private previousCompleted = 0;
  private dailySeed?: number;

  constructor(defs: readonly ScenarioDef[], options?: SchedulerOptions) {
    this.defs = defs;
    this.allDefs = options?.allDefs ?? defs;
    this.firstDelaySec = options?.firstDelaySec ?? 8;
    this.minGapSec = options?.minGapSec;
    this.unlockAfterFirst = new Set(options?.unlockAfterFirst ?? []);
    this.enableMultiHazard = options?.enableMultiHazard ?? false;
    this.multiHazardChance = options?.multiHazardChance ?? 0.18;
    this.multiHazardMinCompleted = options?.multiHazardMinCompleted ?? 2;
    this.forcedScenario = options?.forcedScenario ?? null;
    this.forcedMultiHazard = options?.forcedMultiHazard ?? false;
  }

  get active(): Incident | null {
    const first = this.activeInstances.find(inst => inst.incident.outcome === 'active');
    return first ? first.incident : null;
  }

  get activeIncidents(): readonly Incident[] {
    return this.activeInstances
      .filter(inst => inst.incident.outcome === 'active')
      .map(inst => inst.incident);
  }

  get last(): Incident | null {
    if (this.activeInstances.length) {
      return this.activeInstances[this.activeInstances.length - 1]!.incident;
    }
    return this.records.length ? this.records[this.records.length - 1]! : null;
  }

  get history(): readonly Incident[] {
    return this.records;
  }

  get completedCount(): number {
    return this.previousCompleted + this.records.length - this.activeInstances.length;
  }

  snapshotSchedule(): SchedulerSnapshot {
    return {
      dailySeed: this.dailySeed,
      pending: this.pending?.id ?? null, lastType: this.lastType, lastEndedAt: this.lastEndedAt,
      lastEndedByType: [...this.lastEndedByType], completedCount: this.completedCount,
      drawn: [...this.drawn], seq: this.seq, stageDistance: this.stageDistance,
      forcedScenario: this.forcedScenario, forcedMultiHazard: this.forcedMultiHazard,
    };
  }

  restoreSchedule(snapshot: SchedulerSnapshot): void {
    this.reset(snapshot.dailySeed);
    this.pending = this.allDefs.find(def => def.id === snapshot.pending) ?? null;
    this.lastType = snapshot.lastType;
    this.lastEndedAt = snapshot.lastEndedAt;
    for (const [type, end] of snapshot.lastEndedByType) this.lastEndedByType.set(type, end);
    this.previousCompleted = snapshot.completedCount;
    for (const type of snapshot.drawn) this.drawn.add(type);
    this.seq = snapshot.seq;
    this.stageDistance = snapshot.stageDistance;
    this.forcedScenario = snapshot.forcedScenario;
    this.forcedMultiHazard = snapshot.forcedMultiHazard;
  }

  private available(def: ScenarioDef, ctx: WorldQuery): boolean {
    if (def.id === 'tunnelAccident' && ctx.mode === 'arcade') {
      const center = nextTunnelBounds(ctx.playerS).centerS;
      if (tunnelBlockedByInterchange(this.stageDistance + center - ctx.playerS)) return false;
    }
    return def.isAvailable?.(ctx) ?? true;
  }

  private eligibleDefs(ctx: WorldQuery): ScenarioDef[] {
    if (this.forcedScenario) {
      const forced = this.allDefs.find((d) => d.id === this.forcedScenario);
      return forced ? [forced] : [];
    }
    const unlocked = this.defs.filter(d =>
      (this.completedCount > 0 || !this.unlockAfterFirst.has(d.id)) &&
      this.available(d, ctx),
    );
    if (unlocked.length && unlocked.every(d => this.drawn.has(d.id))) this.drawn.clear();
    const ready = unlocked.filter((def) => {
      if (this.drawn.has(def.id)) return false;
      const prev = this.lastEndedByType.get(def.id);
      return prev === undefined || ctx.simTime - prev >= def.cooldown;
    });
    if (ready.length > 1 && this.lastType) {
      const nonRepeat = ready.filter((d) => d.id !== this.lastType);
      if (nonRepeat.length) return nonRepeat;
    }
    return ready;
  }

  /** 日赛按序号抽签。只挑无需特定地形的单一险情，等到车位和安全距离允许再启动。 */
  private nextDaily(seed: number): ScenarioDef | null {
    const defs = this.defs.filter(d => !d.isAvailable && (this.seq > 0 || !this.unlockAfterFirst.has(d.id)));
    if (defs.every(d => this.drawn.has(d.id))) this.drawn.clear();
    const pool = defs.filter(d => !this.drawn.has(d.id) && d.id !== this.lastType);
    const rng = new SeededRandom(seed ^ Math.imul(this.seq + 1, 0x7e119b));
    return rng.pick(pool) ?? null;
  }

  private mergeOverrides(simTime: number): TrafficOverride[] {
    if (this.activeInstances.length === 1) {
      return [...this.activeInstances[0]!.getTrafficOverrides(simTime)];
    }
    const merged: TrafficOverride[] = [];
    const claimed = new Set<number>();
    for (const inst of this.activeInstances) {
      for (const ov of inst.getTrafficOverrides(simTime)) {
        if (claimed.has(ov.id)) continue;
        claimed.add(ov.id);
        merged.push(ov);
      }
    }
    return merged;
  }

  private tryTriggerSecondary(
    ctx: WorldQuery,
    onBeforeStart: (incidentId: string) => void,
    onStarted: (incident: Incident, instance: ScenarioInstance) => void,
  ): void {
    if (!this.wantSecondary || this.activeInstances.length !== 1 || this.activeInstances.length >= MAX_CONCURRENT) return;
    const primary = this.activeInstances[0]!.incident;
    if (ctx.simTime > this.secondaryDeadline) {
      this.wantSecondary = false;
      return;
    }
    // 稍微错开 0.45 秒再叠第二个事件，避免同一帧瞬间信息过载
    if (ctx.simTime - primary.start < 0.45) return;

    const usedTargets = targetIdsOf(primary);
    const pool = (this.forcedMultiHazard ? this.allDefs : this.defs).filter(def => {
      if (!areScenariosCompatible(primary.type, def.id)) return false;
      if (!this.available(def, ctx)) return false;
      const prev = this.lastEndedByType.get(def.id);
      return prev === undefined || ctx.simTime - prev >= def.cooldown * 0.5;
    });
    if (!pool.length) return;

    // 优先尝试立即可触发且不与主险情抢目标车的兼容险情（如路面障碍/加塞/急刹/后方大货车）
    const startIdx = Math.floor(ctx.rng.next() * pool.length);
    for (let offset = 0; offset < pool.length; offset++) {
      const def = pool[(startIdx + offset) % pool.length]!;
      const plan = !ctx.cargo || def.id !== 'fallingCargo' ? def.canTrigger(ctx) : null;
      if (!plan) continue;
      const secId = `${def.id}-${this.seq + 1}`;
      const preview = plan.start(secId);
      const secTargets = targetIdsOf(preview.incident);
      let conflict = false;
      for (const id of secTargets) {
        if (usedTargets.has(id)) {
          conflict = true;
          break;
        }
      }
      if (conflict) continue;

      this.seq++;
      onBeforeStart(secId);
      preview.incident.pairedWith = primary.id;
      primary.pairedWith = secId;
      this.activeInstances.push(preview);
      this.records.push(preview.incident);
      this.drawn.add(def.id);
      this.wantSecondary = false;
      onStarted(preview.incident, preview);
      return;
    }
  }

  /**
   * 物理步前调用：若当前无活跃险情且间隔已到，尝试触发下一个；
   * 若已开启 L 多重险情且已有 1 个活跃险情，低概率尝试叠加第 2 个兼容险情（上限 2 个）。
   * 触发瞬间回调 onBeforeStart（用于拍下触发前快照和钉住回放前摇）。
   */
  beforeStep(
    ctx: WorldQuery,
    onBeforeStart: (incidentId: string) => void,
    onStarted: (incident: Incident, instance: ScenarioInstance) => void,
  ): readonly TrafficOverride[] {
    if (this.activeInstances.length > 0) {
      if (this.activeInstances.length === 1 && !ctx.playerPose.reversing && ctx.playerPose.linearVelocity.z <= 0.1) {
        this.tryTriggerSecondary(ctx, onBeforeStart, onStarted);
      }
      return this.mergeOverrides(ctx.simTime);
    }
    // 预备险情只在正常顺行时布置，逆行时车尾方向的车辆不能充当前方目标。
    if (ctx.playerPose.reversing || ctx.playerPose.linearVelocity.z > .1) return [];

    const gap = this.minGapSec ?? difficultyAt(this.completedCount).minGapSec;
    const due = this.completedCount === 0 ? this.firstDelaySec : this.lastEndedAt + gap;
    const remaining = due - ctx.simTime;
    if (this.completedCount && ctx.simTime - this.lastEndedAt < Math.min(2, gap)) return [];
    if (this.dailySeed !== undefined) {
      this.pending ??= this.nextDaily(this.dailySeed);
    } else {
      if (this.forcedScenario && this.pending?.id !== this.forcedScenario) this.pending = null;
      if (!this.forcedScenario && this.pending && !this.available(this.pending, ctx)) this.pending = null;
      this.pending ??= ctx.rng.pick(this.eligibleDefs(ctx)) ?? null;
    }
    if (!this.pending) return [];
    const def = this.pending;
    const plan = remaining <= 1e-6 && (!ctx.cargo || def.id !== 'fallingCargo') ? def.canTrigger(ctx) : null;
    if (!plan) return approach(ctx, def.id, remaining);

    const incidentId = `${def.id}-${++this.seq}`;
    onBeforeStart(incidentId);
    const instance = plan.start(incidentId);
    this.activeInstances.push(instance);
    this.records.push(instance.incident);
    this.drawn.add(def.id);
    this.pending = null;

    // L 多重险情：较低概率在本轮主险情后叠加第二个兼容事件（经典模式关闭，保证零额外 RNG 消耗）
    if (this.dailySeed !== undefined) {
      this.wantSecondary = false;
    } else if (this.forcedMultiHazard) {
      this.wantSecondary = true;
      this.secondaryDeadline = ctx.simTime + 3.2;
    } else if (this.enableMultiHazard && !this.forcedScenario && this.completedCount >= this.multiHazardMinCompleted) {
      const chance = this.multiHazardChance * (stageAt(this.stageDistance) >= 3 ? 1.75 : 1);
      this.wantSecondary = ctx.rng.next() < chance;
      this.secondaryDeadline = ctx.simTime + 2.4;
    } else {
      this.wantSecondary = false;
    }

    onStarted(instance.incident, instance);
    return this.mergeOverrides(ctx.simTime);
  }

  /** 重试只恢复选中的那一辆目标车/障碍物和事件，不能重新抽签。 */
  startPractice(ctx: WorldQuery, original: Incident): ScenarioInstance {
    const def = this.allDefs.find(d => d.id === original.type);
    const plan = def?.canTrigger(ctx, original.targetId || undefined, original);
    if (!plan) throw new Error('Invalid incident snapshot');
    const instance = plan.start(original.id);
    this.activeInstances.length = 0;
    this.activeInstances.push(instance);
    this.records.push(instance.incident);
    this.wantSecondary = false;
    return instance;
  }

  onImpact(simTime: number, damageDelta: number): void {
    for (const inst of this.activeInstances) {
      inst.onImpact(simTime, damageDelta);
    }
  }

  afterStep(h: number, ctx: WorldQuery): Incident | null {
    const ended = this.afterStepAll(h, ctx);
    return ended.length ? ended[ended.length - 1]! : null;
  }

  afterStepAll(h: number, ctx: WorldQuery): Incident[] {
    if (!this.activeInstances.length) return [];
    const endedList: Incident[] = [];
    for (let i = this.activeInstances.length - 1; i >= 0; i--) {
      const inst = this.activeInstances[i]!;
      if (inst.incident.outcome !== 'active') continue;
      inst.updateAfterStep(h, ctx);
      if (inst.incident.outcome !== 'active') {
        const ended = inst.incident;
        this.lastType = ended.type;
        this.lastEndedAt = ended.end ?? ctx.simTime;
        this.lastEndedByType.set(ended.type, this.lastEndedAt);
        this.activeInstances.splice(i, 1);
        endedList.push(ended);
      }
    }
    if (!this.activeInstances.length) this.wantSecondary = false;
    return endedList;
  }

  interruptActive(simTime: number): Incident | null {
    if (!this.activeInstances.length) return null;
    let lastEnded: Incident | null = null;
    for (const inst of this.activeInstances) {
      if (inst.incident.outcome !== 'active') continue;
      inst.interrupt(simTime);
      lastEnded = inst.incident;
      this.lastType = lastEnded.type;
      this.lastEndedAt = simTime;
      this.lastEndedByType.set(lastEnded.type, simTime);
    }
    this.activeInstances.length = 0;
    this.wantSecondary = false;
    return lastEnded;
  }

  reset(dailySeed?: number): void {
    this.dailySeed = dailySeed;
    this.activeInstances.length = 0;
    this.records.length = 0;
    this.lastEndedByType.clear();
    this.lastType = null;
    this.lastEndedAt = -Infinity;
    this.pending = null;
    this.wantSecondary = false;
    this.secondaryDeadline = 0;
    this.drawn.clear();
    this.seq = 0;
    this.stageDistance = 0;
    this.previousCompleted = 0;
  }
}
