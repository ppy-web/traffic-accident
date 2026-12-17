import type { Viewer } from '@xviewer.js/core';
import type { QualityTier } from '../../app/UIStore';

export interface QualityPreset {
  tier: QualityTier;
  maxDpr: number;
  shadowsEnabled: boolean;
  mirrorWidthCenter: number;
  mirrorHeightCenter: number;
  mirrorWidthSide: number;
  mirrorHeightSide: number;
  /** 侧镜跳帧间隔：1=每帧更新，2=隔帧轮换 */
  sideMirrorInterval: number;
  farClip: number;
}

export const QUALITY_PRESETS: Record<QualityTier, QualityPreset> = {
  Q3: {
    tier: 'Q3',
    maxDpr: 2.0,
    shadowsEnabled: true,
    mirrorWidthCenter: 320,
    mirrorHeightCenter: 100,
    mirrorWidthSide: 220,
    mirrorHeightSide: 110,
    sideMirrorInterval: 1,
    farClip: 1200,
  },
  Q2: {
    tier: 'Q2',
    maxDpr: 1.5,
    shadowsEnabled: true,
    mirrorWidthCenter: 256,
    mirrorHeightCenter: 80,
    mirrorWidthSide: 176,
    mirrorHeightSide: 88,
    sideMirrorInterval: 1,
    farClip: 900,
  },
  Q1: {
    tier: 'Q1',
    maxDpr: 1.0,
    shadowsEnabled: false,
    mirrorWidthCenter: 200,
    mirrorHeightCenter: 64,
    mirrorWidthSide: 144,
    mirrorHeightSide: 72,
    sideMirrorInterval: 2,
    farClip: 680,
  },
  Q0: {
    tier: 'Q0',
    maxDpr: 0.75,
    shadowsEnabled: false,
    mirrorWidthCenter: 160,
    mirrorHeightCenter: 52,
    mirrorWidthSide: 112,
    mirrorHeightSide: 56,
    sideMirrorInterval: 2,
    farClip: 520,
  },
};

const TIER_ORDER: QualityTier[] = ['Q0', 'Q1', 'Q2', 'Q3'];

/**
 * 自适应画质与性能统计（对应 doc/plan.md §10 & doc/architecture.md §5.15）
 * 只调整渲染开销，绝不干预核心模拟、物理步长或车流数量。
 */
export class QualityManager {
  readonly isMobile: boolean;
  private currentTier: QualityTier;
  private lastSwitchAt = 0;
  private readonly frameSamplesMs: number[] = [];
  private readonly maxSamples = 180;
  private readonly listeners = new Set<(preset: QualityPreset) => void>();

  constructor() {
    this.isMobile =
      typeof navigator !== 'undefined' &&
      (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
        (typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches));
    this.currentTier = this.isMobile ? 'Q1' : 'Q3';
  }

  get preset(): QualityPreset {
    return QUALITY_PRESETS[this.currentTier];
  }

  get targetBounds(): (refreshrate: number) => [number, number] {
    return () => (this.isMobile ? [26, 31] : [50, 60]);
  }

  recordFrame(realDtSec: number): { fps: number; p95Ms: number } {
    const ms = Math.max(1, Math.min(250, realDtSec * 1000));
    this.frameSamplesMs.push(ms);
    if (this.frameSamplesMs.length > this.maxSamples) {
      this.frameSamplesMs.shift();
    }

    const n = this.frameSamplesMs.length;
    let sum = 0;
    for (let i = 0; i < n; i++) sum += this.frameSamplesMs[i]!;
    const avgMs = sum / n;
    const fps = avgMs > 0 ? 1000 / avgMs : 0;

    const sorted = [...this.frameSamplesMs].sort((a, b) => a - b);
    const p95Idx = Math.min(n - 1, Math.floor(n * 0.95));
    const p95Ms = sorted[p95Idx] ?? avgMs;

    return { fps, p95Ms };
  }

  /** 根据 xviewer PerformanceMonitor 的 0..1 因子自适应升降档（两次切换至少间隔 3 秒） */
  applyMonitorFactor(factor: number, viewer: Viewer): void {
    const now = performance.now();
    if (now - this.lastSwitchAt < 3000) return;

    const idx = Math.max(0, Math.min(3, Math.round(factor * 3)));
    const nextTier = TIER_ORDER[idx] ?? this.currentTier;
    if (nextTier === this.currentTier) return;

    this.currentTier = nextTier;
    this.lastSwitchAt = now;
    this.applyToViewer(viewer);
  }

  applyToViewer(viewer: Viewer): void {
    const p = this.preset;
    const dpr = Math.min(window.devicePixelRatio || 1, p.maxDpr);
    viewer.renderer.setPixelRatio(dpr);
    viewer.renderer.shadowMap.enabled = p.shadowsEnabled;

    for (const listener of this.listeners) {
      listener(p);
    }
  }

  onChange(listener: (preset: QualityPreset) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
