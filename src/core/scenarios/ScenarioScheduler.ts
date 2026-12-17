import type { Incident, ScenarioType } from '../model';
import type { ScenarioDef, ScenarioInstance, TrafficOverride, TriggerPlan, WorldQuery } from './types';

export interface SchedulerOptions {
  /** 首次险情最早触发时间（s） */
  firstDelaySec?: number;
  /** 两次险情之间的最小安全间隔（s） */
  minGapSec?: number;
  /** 调试用：强制只调度某一类险情 */
  forcedScenario?: ScenarioType | null;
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
  private readonly minGapSec: number;
  forcedScenario: ScenarioType | null;

  private activeInstance: ScenarioInstance | null = null;
  private readonly records: Incident[] = [];
  private readonly lastEndedByType = new Map<ScenarioType, number>();
  private lastType: ScenarioType | null = null;
  private lastEndedAt = -Infinity;
  private stagedForNext = false;
  private seq = 0;

  constructor(defs: readonly ScenarioDef[], options?: SchedulerOptions) {
    this.defs = defs;
    this.firstDelaySec = options?.firstDelaySec ?? 8;
    this.minGapSec = options?.minGapSec ?? 10;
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
    return this.records.filter((r) => r.outcome !== 'active').length;
  }

  private eligibleDefs(simTime: number): ScenarioDef[] {
    if (this.forcedScenario) {
      const forced = this.defs.find((d) => d.id === this.forcedScenario);
      return forced ? [forced] : [];
    }
    const ready = this.defs.filter((def) => {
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

    const canSchedule =
      this.records.length === 0
        ? ctx.simTime >= this.firstDelaySec
        : ctx.simTime - this.lastEndedAt >= this.minGapSec;

    if (!canSchedule || this.defs.length === 0) return [];

    const candidates = this.eligibleDefs(ctx.simTime);
    const triggerable: Array<{ def: ScenarioDef; plan: TriggerPlan }> = [];
    for (const def of candidates) {
      const plan = def.canTrigger(ctx);
      if (plan !== null) triggerable.push({ def, plan });
    }

    if (triggerable.length > 0) {
      const picked = ctx.rng.pick(triggerable)!;
      const incidentId = `${picked.def.id}-${++this.seq}`;
      onBeforeStart(incidentId);
      const instance = picked.plan.start(incidentId);
      this.activeInstance = instance;
      this.records.push(instance.incident);
      this.stagedForNext = false;
      onStarted(instance.incident);
      return instance.getTrafficOverrides(ctx.simTime);
    }

    if (!this.stagedForNext && candidates.length > 0) {
      const toStage = ctx.rng.pick(candidates)!;
      if (toStage.stage?.(ctx)) {
        this.stagedForNext = true;
      }
    }

    return [];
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
    this.stagedForNext = false;
    this.seq = 0;
  }
}
