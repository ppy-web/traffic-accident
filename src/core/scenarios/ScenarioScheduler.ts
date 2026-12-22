import type { Incident, ScenarioType } from '../model';
import type { ScenarioDef, ScenarioInstance, TrafficOverride, WorldQuery } from './types';
import { approach } from './encounter';
import { difficultyAt } from './DifficultyCurve';

export interface SchedulerOptions {
  /** 首次险情最早触发时间（s） */
  firstDelaySec?: number;
  /** 两次险情之间的最小安全间隔（s） */
  minGapSec?: number;
  /** 调试用：强制只调度某一类险情 */
  forcedScenario?: ScenarioType | null;
  /** 首轮排除高危逆行，完成 1 次险情后再解锁 */
  unlockAfterFirst?: readonly ScenarioType[];
}

/**
 * 险情调度器（对应 plan.md §3.4 & architecture.md §5.4）
 * - 支持单局无限次连续触发（一次只运行一个险情）
 * - 注册多类险情时自动避免同类连续重复并遵守冷却
 * - 车流稀疏时允许候选险情从雾外自然引入目标车
 */
export class ScenarioScheduler {
  private readonly defs: readonly ScenarioDef[];
  private readonly firstDelaySec: number;
  private readonly minGapSec?: number;
  private readonly unlockAfterFirst: ReadonlySet<ScenarioType>;
  forcedScenario: ScenarioType | null;

  private activeInstance: ScenarioInstance | null = null;
  private readonly records: Incident[] = [];
  private readonly lastEndedByType = new Map<ScenarioType, number>();
  private lastType: ScenarioType | null = null;
  private lastEndedAt = -Infinity;
  private pending: ScenarioDef | null = null;
  private readonly drawn = new Set<ScenarioType>();
  private seq = 0;

  constructor(defs: readonly ScenarioDef[], options?: SchedulerOptions) {
    this.defs = defs;
    this.firstDelaySec = options?.firstDelaySec ?? 8;
    this.minGapSec = options?.minGapSec;
    this.unlockAfterFirst = new Set(options?.unlockAfterFirst ?? []);
    this.forcedScenario = options?.forcedScenario ?? null;
  }

  get active(): Incident | null {
    return this.activeInstance?.incident.outcome === 'active'
      ? this.activeInstance.incident
      : null;
  }

  get last(): Incident | null {
    if (this.activeInstance) return this.activeInstance.incident;
    return this.records.length ? this.records[this.records.length - 1]! : null;
  }

  get history(): readonly Incident[] {
    return this.records;
  }

  get completedCount(): number {
    return this.records.length - (this.activeInstance ? 1 : 0);
  }

  private eligibleDefs(simTime: number): ScenarioDef[] {
    if (this.forcedScenario) {
      const forced = this.defs.find((d) => d.id === this.forcedScenario);
      return forced ? [forced] : [];
    }
    const unlocked = this.defs.filter(d => this.completedCount > 0 || !this.unlockAfterFirst.has(d.id));
    if (unlocked.every(d => this.drawn.has(d.id))) this.drawn.clear();
    const ready = unlocked.filter((def) => {
      if (this.drawn.has(def.id)) return false;
      const prev = this.lastEndedByType.get(def.id);
      return prev === undefined || simTime - prev >= def.cooldown;
    });
    if (ready.length > 1 && this.lastType) {
      const nonRepeat = ready.filter((d) => d.id !== this.lastType);
      if (nonRepeat.length) return nonRepeat;
    }
    return ready;
  }

  /**
   * 物理步前调用：若当前无活跃险情且间隔已到，尝试触发下一个；
   * 触发瞬间回调 onBeforeStart（用于拍下触发前快照和钉住回放前摇）。
   */
  beforeStep(
    ctx: WorldQuery,
    onBeforeStart: (incidentId: string) => void,
    onStarted: (incident: Incident) => void,
  ): readonly TrafficOverride[] {
    if (this.activeInstance && this.activeInstance.incident.outcome === 'active') {
      return this.activeInstance.getTrafficOverrides(ctx.simTime);
    }
    // 预备险情只在正常顺行时布置，逆行时车尾方向的车辆不能充当前方目标。
    if (ctx.playerPose.reversing || ctx.playerPose.linearVelocity.z > .1) return [];

    const gap = this.minGapSec ?? difficultyAt(this.completedCount).minGapSec;
    const due = this.records.length === 0 ? this.firstDelaySec : this.lastEndedAt + gap;
    const remaining = due - ctx.simTime;
    if (this.records.length && ctx.simTime - this.lastEndedAt < Math.min(2, gap)) return [];
    if (this.forcedScenario && this.pending?.id !== this.forcedScenario) this.pending = null;
    this.pending ??= ctx.rng.pick(this.eligibleDefs(ctx.simTime)) ?? null;
    if (!this.pending) return [];
    const def = this.pending;
    const plan = remaining <= 1e-6 && !ctx.cargo ? def.canTrigger(ctx) : null;
    if (!plan) return approach(ctx, def.id, remaining);
    const incidentId = `${def.id}-${++this.seq}`;
    onBeforeStart(incidentId);
    const instance = plan.start(incidentId);
    this.activeInstance = instance;
    this.records.push(instance.incident);
    this.drawn.add(def.id);
    this.pending = null;
    onStarted(instance.incident);
    return instance.getTrafficOverrides(ctx.simTime);
  }

  /** 重试只恢复选中的那一辆目标车和事件，不能重新抽签。 */
  startPractice(ctx: WorldQuery, original: Incident): Incident {
    const def = this.defs.find(d => d.id === original.type);
    const plan = def?.canTrigger(ctx, original.targetId);
    if (!plan) throw new Error('Invalid incident snapshot');
    this.activeInstance = plan.start(original.id);
    this.records.push(this.activeInstance.incident);
    return this.activeInstance.incident;
  }

  onImpact(simTime: number, damageDelta: number): void {
    this.activeInstance?.onImpact(simTime, damageDelta);
  }

  afterStep(h: number, ctx: WorldQuery): Incident | null {
    const inst = this.activeInstance;
    if (!inst || inst.incident.outcome !== 'active') return null;
    inst.updateAfterStep(h, ctx);
    if (inst.incident.outcome !== 'active') {
      const ended = inst.incident;
      this.lastType = ended.type;
      this.lastEndedAt = ended.end ?? ctx.simTime;
      this.lastEndedByType.set(ended.type, this.lastEndedAt);
      this.activeInstance = null;
      return ended;
    }
    return null;
  }

  interruptActive(simTime: number): Incident | null {
    const inst = this.activeInstance;
    if (!inst || inst.incident.outcome !== 'active') return null;
    inst.interrupt(simTime);
    const ended = inst.incident;
    this.lastType = ended.type;
    this.lastEndedAt = simTime;
    this.lastEndedByType.set(ended.type, simTime);
    this.activeInstance = null;
    return ended;
  }

  reset(): void {
    this.activeInstance = null;
    this.records.length = 0;
    this.lastEndedByType.clear();
    this.lastType = null;
    this.lastEndedAt = -Infinity;
    this.pending = null;
    this.drawn.clear();
    this.seq = 0;
  }
}
