import { damageLoad, damageTotal, emptyDamage, type Damage } from '../model';
import type { ImpactUpdate } from './ImpactAggregator';

/** 单次冲量与车重比值达到该阈值即判定为严重碰撞（待实机试玩校准的原型参数） */
export const SEVERE_IMPULSE_RATIO = 12;

/** 将单次碰撞峰值冲量换算为游戏内车损百分比（待试玩校准的原型公式） */
export function computeDamageAmount(impulse: number, massKg = 1200, scale = 6, maxSingle = 100): number {
  return Math.min(maxSingle, Math.max(1, (impulse / massKg - 0.1) * scale));
}

export interface DamageApplyOptions {
  /** 单次碰撞最大车损上限（%），默认 100；街机模式封顶防止撞一次大车直接报废 */
  maxSingleDamage?: number;
  /** 冲量转车损比例系数，默认 6 */
  scale?: number;
  /** 在最低值与上限确定后再应用车型减免。 */
  factor?: number;
}

export interface DamageApplyResult {
  /** 本次增量导致的车损上升量（%） */
  delta: number;
  severe: boolean;
  totaled: boolean;
}

/**
 * 车损模型（对应 plan.md §6.1 & architecture.md §5.5）
 * 只负责数值与分区记录，绝不干预车辆操控参数。
 */
export class DamageModel {
  private state: Damage = emptyDamage();

  constructor(public limit = 100) {}

  get load():number {
    return damageLoad(this.state);
  }

  get exhausted():boolean {
    return this.load >= this.limit - 1e-9;
  }

  get damage(): Damage {
    return this.state;
  }

  get total(): number {
    return damageTotal(this.state);
  }

  repair(points: number): void {
    const total = this.load;
    if (!total || points <= 0) return;
    const scale = Math.max(0, 1 - points / total);
    for (const key of ['front', 'rear', 'left', 'right'] as const) this.state[key] *= scale;
  }

  clone(): Damage {
    return { ...this.state };
  }

  setDamage(next: Damage): void {
    this.state = emptyDamage();
    for (const side of ['front','rear','left','right'] as const) {
      const value = Number.isFinite(next[side]) ? next[side] : 0;
      this.state[side] = Math.max(0, Math.min(this.limit-this.load, value));
    }
  }

  applyUpdate(update: ImpactUpdate, massKg = 1200, options?: DamageApplyOptions): DamageApplyResult {
    const rec = update.record;
    const beforeTotal = this.load;
    const prevApplied = rec.appliedDamage;
    const scale = options?.scale ?? 6;
    const maxSingle = options?.maxSingleDamage ?? 100;
    // 终局碰撞只分配剩余车损，四区之和应与累计记录一致。
    const raw = computeDamageAmount(rec.peakImpulse, massKg, scale, maxSingle);
    const targetAmount = Math.min(raw * (options?.factor ?? 1), prevApplied + this.limit - beforeTotal);

    if (update.isNew) {
      this.state[rec.region] = Math.min(this.limit, this.state[rec.region] + targetAmount);
    } else {
      // 同一次合并碰撞出现更高峰值：把旧区域已计数值迁到峰值区域并补差额
      if (update.prevRegion !== rec.region && prevApplied > 0) {
        this.state[update.prevRegion] = Math.max(0, this.state[update.prevRegion] - prevApplied);
        this.state[rec.region] = Math.min(this.limit, this.state[rec.region] + targetAmount);
      } else {
        const diff = Math.max(0, targetAmount - prevApplied);
        this.state[rec.region] = Math.min(this.limit, this.state[rec.region] + diff);
      }
    }
    rec.appliedDamage = Math.max(prevApplied, targetAmount);

    const afterTotal = this.load;
    const severe = rec.peakImpulse / massKg >= SEVERE_IMPULSE_RATIO;
    const totaled = this.exhausted;
    return {
      delta: Math.max(0, afterTotal - beforeTotal),
      severe,
      totaled,
    };
  }

  /** 得分目标造成的刮擦始终至少留 5 点，最后一击只能来自实际事故。 */
  applyReducedScratch(region: keyof Damage, amount: number): number {
    const applied = Math.min(Math.max(0, amount), Math.max(0,this.limit-5-this.load));
    this.state[region] += applied;
    return applied;
  }

  reset(): void {
    this.state = emptyDamage();
  }
}
