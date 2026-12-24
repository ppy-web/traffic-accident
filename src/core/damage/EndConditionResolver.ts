import type { EndReason } from '../model';

/**
 * 终局单次结算锁（对应 plan.md §3.1 & T08）
 * 同一固定步内同时触发"严重碰撞"和"累计车损满 100%"时，只产出一次终局原因。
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
  resolve(damagePct: number, enforcement?: 'policeCrash' | 'arrested', exited = false): EndReason | null {
    if (this.lockedReason) return null;
    if (enforcement) return this.lock(enforcement);
    if (this.pendingTotaled || damagePct >= 100) return this.lock('scrap');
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
