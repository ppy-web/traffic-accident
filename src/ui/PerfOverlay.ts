import type { HudSnapshot, QualityTier, UIStore } from '../app/UIStore';

/**
 * 轻量性能监控浮层（仅在 URL 携带 ?perf=1 时挂载，对应 architecture.md §9）
 * 方便在安卓/iOS 真机上查看冷启动耗时、FPS、P95、画质档位，并一键采样 60 秒复制测试报告。
 */
export class PerfOverlay {
  private readonly root: HTMLDivElement;
  private readonly line: HTMLDivElement;
  private readonly btn: HTMLButtonElement;
  private bootMs: number | null = null;
  private sampling = false;
  private sampleStart = 0;
  private readonly sampleDurationMs = 60_000;
  private fpsSamples: number[] = [];
  private p95Samples: number[] = [];
  private tierHistory: string[] = [];
  private lastTier: QualityTier | null = null;
  private lastSnap: HudSnapshot;
  private lastReport: string | null = null;

  constructor(store: UIStore, private readonly seed: number) {
    this.lastSnap = store.snapshot;
    this.root = document.createElement('div');
    this.root.id = 'perf-overlay';
    Object.assign(this.root.style, {
      position: 'fixed',
      zIndex: '9999',
      padding: '6px 8px',
      borderRadius: '4px',
      background: 'rgba(10, 14, 18, 0.78)',
      border: '1px solid rgba(112, 215, 255, 0.45)',
      color: '#e8f1f5',
      fontFamily: 'ui-monospace, Consolas, monospace',
      fontSize: '11px',
      lineHeight: '1.45',
      pointerEvents: 'auto',
      maxWidth: '300px',
      userSelect: 'text',
    });
    const applyPosition = () => {
      const portrait = window.innerWidth <= window.innerHeight && window.innerWidth < 700;
      if (portrait) {
        this.root.style.top = 'max(122px, calc(env(safe-area-inset-top) + 114px))';
        this.root.style.bottom = 'auto';
        this.root.style.left = 'max(8px, env(safe-area-inset-left))';
        this.root.style.transform = 'none';
      } else {
        // 横屏与桌面放底部正中，避开左右后视镜和两侧触控踏板
        this.root.style.top = 'auto';
        this.root.style.bottom = 'max(14px, env(safe-area-inset-bottom))';
        this.root.style.left = '50%';
        this.root.style.transform = 'translateX(-50%)';
      }
    };
    applyPosition();
    window.addEventListener('resize', applyPosition);

    this.line = document.createElement('div');
    this.btn = document.createElement('button');
    this.btn.type = 'button';
    this.btn.textContent = '开始 60s 采样';
    Object.assign(this.btn.style, {
      marginTop: '4px',
      padding: '2px 8px',
      fontSize: '11px',
      background: 'rgba(112, 215, 255, 0.18)',
      color: '#e8f1f5',
      border: '1px solid rgba(112, 215, 255, 0.55)',
      borderRadius: '3px',
      cursor: 'pointer',
    });

    this.btn.addEventListener('click', () => this.onButtonClick());
    this.root.append(this.line, this.btn);
    document.body.appendChild(this.root);

    store.subscribe((snap) => this.update(snap));
  }

  setBootMs(ms: number): void {
    this.bootMs = Math.round(ms);
    this.update(this.lastSnap);
  }

  private onButtonClick(): void {
    if (this.sampling) {
      this.finishSample();
      return;
    }
    if (this.lastReport && this.btn.dataset.mode === 'copy') {
      void this.copyReport(this.lastReport);
      return;
    }
    this.sampling = true;
    this.lastReport = null;
    this.sampleStart = performance.now();
    this.fpsSamples = [];
    this.p95Samples = [];
    this.lastTier = this.lastSnap.qualityTier;
    this.tierHistory = [`0s:${this.lastTier}`];
    this.btn.dataset.mode = 'stop';
    this.btn.textContent = '采样中 0/60s（点击结束）';
  }

  private finishSample(): void {
    this.sampling = false;
    const elapsedSec = Math.round((performance.now() - this.sampleStart) / 1000);
    const avgFps = this.fpsSamples.length
      ? this.fpsSamples.reduce((a, b) => a + b, 0) / this.fpsSamples.length
      : this.lastSnap.fps;
    const minFps = this.fpsSamples.length ? Math.min(...this.fpsSamples) : this.lastSnap.fps;
    const sortedP95 = [...this.p95Samples].sort((a, b) => a - b);
    const p95Ms = sortedP95.length
      ? sortedP95[Math.min(sortedP95.length - 1, Math.floor(sortedP95.length * 0.95))]!
      : this.lastSnap.p95Ms;

    const report = {
      ua: navigator.userAgent,
      viewport: `${window.innerWidth}x${window.innerHeight}`,
      dpr: Number((window.devicePixelRatio || 1).toFixed(2)),
      model: this.lastSnap.modelMode,
      seed: this.seed,
      bootMs: this.bootMs,
      durationSec: elapsedSec,
      avgFps: Number(avgFps.toFixed(1)),
      minFps: Number(minFps.toFixed(1)),
      p95Ms: Number(p95Ms.toFixed(1)),
      tiers: this.tierHistory.join(' -> '),
      ringMb: this.lastSnap.ringMb,
      snapshotKb: this.lastSnap.snapshotKb,
    };
    this.lastReport = JSON.stringify(report, null, 2);
    this.btn.dataset.mode = 'copy';
    this.btn.textContent = '复制报告';
    void this.copyReport(this.lastReport);
  }

  private async copyReport(text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      this.btn.textContent = '已复制（点此再测）';
      this.btn.dataset.mode = 'idle';
    } catch {
      this.btn.textContent = '请长按下方 JSON 复制';
      this.btn.dataset.mode = 'idle';
      let pre = this.root.querySelector('pre');
      if (!pre) {
        pre = document.createElement('pre');
        Object.assign(pre.style, {
          margin: '4px 0 0',
          maxHeight: '140px',
          overflow: 'auto',
          fontSize: '10px',
          whiteSpace: 'pre-wrap',
        });
        this.root.appendChild(pre);
      }
      pre.textContent = text;
    }
  }

  private update(snap: HudSnapshot): void {
    this.lastSnap = snap;
    if (this.sampling && snap.fps > 0) {
      const elapsed = performance.now() - this.sampleStart;
      this.fpsSamples.push(snap.fps);
      this.p95Samples.push(snap.p95Ms);
      if (snap.qualityTier !== this.lastTier) {
        this.lastTier = snap.qualityTier;
        this.tierHistory.push(`${Math.round(elapsed / 1000)}s:${this.lastTier}`);
      }
      if (elapsed >= this.sampleDurationMs) {
        this.finishSample();
      } else {
        this.btn.textContent = `采样中 ${Math.floor(elapsed / 1000)}/60s（点击结束）`;
      }
    }

    const dpr = (window.devicePixelRatio || 1).toFixed(2);
    const boot = this.bootMs === null ? '…' : `${this.bootMs} ms`;
    this.line.textContent =
      `FPS ${snap.fps} | P95 ${snap.p95Ms} ms | ${snap.qualityTier} | ${snap.modelMode}\n` +
      `启动 ${boot} | ${window.innerWidth}×${window.innerHeight}@${dpr} | 缓存 ${snap.ringMb} MB`;
    this.line.style.whiteSpace = 'pre';
  }
}
