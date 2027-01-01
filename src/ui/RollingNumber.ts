/** Only restart a count when the destination changes, even on a 60 Hz HUD. */
export class RollingNumber {
  private frame = 0;
  private displayed = 0;
  private target = NaN;

  show(node: Element, value: number, instant: boolean, locale: string): void {
    if (this.target === value && (!instant || this.displayed === value)) return;
    cancelAnimationFrame(this.frame);
    this.target = value;
    const start = this.displayed, at = performance.now();
    const paint = (now: number) => {
      const t = instant || Math.abs(value-start) < 2 ? 1 : Math.max(0,Math.min(1,(now-at)/300));
      this.displayed = Math.round(value+(start-value)*(1-t)**3);
      node.textContent = this.displayed.toLocaleString(locale);
      if (t<1) this.frame = requestAnimationFrame(paint);
    };
    paint(at);
  }

  reset(): void {
    cancelAnimationFrame(this.frame);
    this.target = NaN;
    this.displayed = 0;
  }
}
