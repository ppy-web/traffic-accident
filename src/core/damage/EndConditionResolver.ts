import type { EndReason } from '../model';

/**
 * 终局单次结算锁（对应 plan.md §3.1 & T08）
 * 同一固定步内触发多种条件时只结算一次，经典、极速各用自己的报废值。
 */
export class EndConditionResolver {
  private pendingSevere = false;
  private pendingTotaled = false;
  private lockedReason: EndReason | null = null;

  get isLocked(): boolean {
    return this.lockedReason !== null;
  }

  markSevere(): void {
    if (!this.lockedReason) this.pendingSevere = true;
  }

  markTotaled(): void {
    if (!this.lockedReason) this.pendingTotaled = true;
  }

  /** 在当前固定步末尾检查是否需要结束驾驶 */
  resolve(load: number, enforcement?: 'policeCrash' | 'arrested', exited = false, limit = 100): EndReason | null {
    if (this.lockedReason) return null;
    if (enforcement) return this.lock(enforcement);
    if (this.pendingTotaled || load >= limit-1e-9) return this.lock('scrap');
    if (this.pendingSevere) return this.lock('severe');
    if (exited) return this.lock('exit');
    return null;
  }

  lock(reason: EndReason): EndReason {
    this.lockedReason ??= reason;
    return this.lockedReason;
  }

  reset(): void {
    this.pendingSevere = false;
    this.pendingTotaled = false;
    this.lockedReason = null;
  }
}
