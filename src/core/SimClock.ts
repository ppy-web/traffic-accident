/**
 * 固定步长模拟时钟（对应 doc/architecture.md §3.1）
 * 物理永远按 1/60s 推进，与屏幕帧率解耦；慢动作只改 timeScale，暂停时 timeScale = 0。
 */
export class SimClock {
  realTime = 0;
  simTime = 0;
  timeScale = 1;
  readonly step = 1 / 60;
  private accumulator = 0;
  private readonly maxFrameDt = 0.1;
  private readonly maxSubSteps = 5;

  advance(realDt: number, stepFn: (h: number) => void): number {
    const safeDt = Math.max(0, realDt);
    this.realTime += safeDt;

    if (this.timeScale <= 0) {
      return this.accumulator / this.step;
    }

    this.accumulator += Math.min(safeDt, this.maxFrameDt) * this.timeScale;
    let subSteps = 0;
    const epsilon = 1e-9;
    while (this.timeScale > 0 && this.accumulator + epsilon >= this.step && subSteps < this.maxSubSteps) {
      stepFn(this.step);
      this.accumulator = Math.max(0, this.accumulator - this.step);
      this.simTime += this.step;
      subSteps++;
    }

    // 防止低帧率卡顿时累加器无限增长导致“死亡螺旋”
    if (subSteps === this.maxSubSteps && this.accumulator > this.step) {
      this.accumulator = this.step * 0.5;
    }

    return Math.min(1, this.accumulator / this.step);
  }

  reset(): void {
    this.realTime = 0;
    this.simTime = 0;
    this.accumulator = 0;
    this.timeScale = 1;
  }
}
