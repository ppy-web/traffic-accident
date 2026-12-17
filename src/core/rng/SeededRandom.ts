/**
 * 可复现的伪随机数（mulberry32）。
 * 同一种子 + 同一输入序列 → 同一局面，便于复现 bug、写确定性测试和险情重试（architecture.md §9）。
 */
export class SeededRandom {
  private state: number;

  constructor(seed = 1) {
    this.state = seed >>> 0;
  }

  /** [0, 1) 均匀分布 */
  next(): number {
    let t = (this.state = (this.state + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** [min, max) 均匀分布 */
  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  /** 从数组中等概率取一个元素 */
  pick<T>(items: readonly T[]): T | undefined {
    return items.length ? items[Math.floor(this.next() * items.length)] : undefined;
  }

  getState(): number {
    return this.state;
  }

  setState(state: number): void {
    this.state = state >>> 0;
  }
}

/** 生成新会话种子（仅在应用层调用，核心逻辑只消费传入的种子） */
export function randomSeed(): number {
  return (Math.random() * 0xffffffff) >>> 0;
}
