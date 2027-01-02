import type { HudSnapshot, QualityTier, UIStore } from '../app/UIStore';
import type { I18n } from '../platform/i18n/I18n';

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
  private frameTimes: number[] = [];
  private previous = 0;
  private raf = 0;
  private label = 'perfStart';
  private summary = '';
  private tierHistory: string[] = [];
  private lastTier: QualityTier | null = null;
  private lastSnap: HudSnapshot;
  private lastReport: string | null = null;

  constructor(store: UIStore, private readonly i18n: I18n, private readonly seed: () => number) {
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
      // 让浮层下方的菜单和驾驶控件仍能接收点击。
      pointerEvents: 'none',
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
    this.btn.textContent = i18n.t('perfStart');
    Object.assign(this.btn.style, {
      pointerEvents: 'auto',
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
    i18n.onChange(() => this.update(this.lastSnap));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.sampling) this.finishSample();
    });
  }

  setBootMs(ms: number): void {
    this.bootMs = Math.round(ms);
    this.update(this.lastSnap);
  }

  private onButtonClick(): void {
    if (this.sampling) return this.finishSample();
    if (this.lastReport && this.label === 'perfCopy') {
      void this.copyReport(this.lastReport);
      return;
    }
    this.root.querySelector('pre')?.remove();
    this.sampling = true;
    this.summary = '';
    this.lastReport = null;
    this.sampleStart = performance.now();
    this.previous = 0;
    this.frameTimes = [];
    this.lastTier = this.lastSnap.qualityTier;
    this.tierHistory = ['0s ' + this.lastTier];
    this.label = 'perfRunning';
    this.update(this.lastSnap);
    this.raf = requestAnimationFrame(this.frame);
  }

  /** 从每一帧的实际时间间隔计算 P95，不能再对 HUD 窗口内的百分位求百分位。 */
  private readonly frame = (now: number): void => {
    if (!this.sampling) return;
    if (this.previous) this.frameTimes.push(now - this.previous);
    else this.sampleStart = now;
    this.previous = now;
    if (now - this.sampleStart >= this.sampleDurationMs) this.finishSample();
    else this.raf = requestAnimationFrame(this.frame);
  };

  private finishSample(): void {
    this.sampling = false;
    cancelAnimationFrame(this.raf);
    const times = this.frameTimes;
    if (!times.length) {
      this.label = 'perfStart';
      this.update(this.lastSnap);
      return;
    }
    const duration = times.reduce((a,b) => a+b,0);
    times.sort((a,b) => a-b);
    const avgFps = +(times.length * 1000 / duration).toFixed(2);
    const p95Ms = +times[Math.ceil(times.length * 0.95) - 1]!.toFixed(2);
    const report = {
      ua: navigator.userAgent,
      viewport: window.innerWidth + 'x' + window.innerHeight,
      dpr: window.devicePixelRatio || 1,
      model: this.lastSnap.modelMode,
      seed: this.seed(),
      bootMs: this.bootMs,
      durationSec: +(duration / 1000).toFixed(3),
      frames: times.length, avgFps, p95Ms, maxMs: +times.at(-1)!.toFixed(2),
      tiers: this.tierHistory,
      ringMb: this.lastSnap.ringMb,
      snapshotKb: this.lastSnap.snapshotKb,
    };
    this.lastReport = JSON.stringify(report, null, 2);
    this.summary = '\n' + report.durationSec + ' s · ' + avgFps + ' FPS · P95 ' + p95Ms + ' ms';
    this.label = 'perfCopy';
    this.update(this.lastSnap);
  }

  private async copyReport(text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      this.label = 'perfCopied';
    } catch {
      this.label = 'perfManual';
      const pre = document.createElement('pre');
      Object.assign(pre.style, {
        margin: '4px 0 0', maxHeight:'140px', overflow:'auto', fontSize:'11px', whiteSpace:'pre-wrap',
        userSelect: 'text', webkitUserSelect: 'text', webkitTouchCallout: 'default', touchAction: 'pan-y',
      });
      pre.textContent = text;
      this.root.appendChild(pre);
    }
    this.update(this.lastSnap);
  }

  private update(snap: HudSnapshot): void {
    this.lastSnap = snap;
    this.root.hidden = snap.loading || !!snap.errorModule;
    if (this.root.hidden) return;
    const elapsed = Math.max(0,Math.floor((performance.now() - this.sampleStart) / 1000));
    if (this.sampling && snap.qualityTier !== this.lastTier) {
      this.lastTier = snap.qualityTier;
      this.tierHistory.push(elapsed + 's ' + this.lastTier);
    }
    this.btn.textContent = this.i18n.t(this.label, { elapsed });
    const dpr = (window.devicePixelRatio || 1).toFixed(2);
    this.line.textContent =
      'FPS ' + snap.fps + ' | P95 ' + snap.p95Ms + ' ms | ' + snap.qualityTier + ' | ' + snap.modelMode + '\n' +
      this.i18n.t('perfBoot') + ' ' + (this.bootMs ?? '…') + ' ms | ' + window.innerWidth + '×' + window.innerHeight +
      '@' + dpr + ' | ' + snap.ringMb + ' MiB' + this.summary;
    this.line.style.whiteSpace = 'pre-wrap';
  }
}
