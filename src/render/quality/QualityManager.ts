import type { Viewer } from '@xviewer.js/core';
import type { QualityTier } from '../../app/UIStore';

export interface QualityPreset {
  tier: QualityTier;
  maxDpr: number;
  shadowsEnabled: boolean;
  shadowSize: number;
  sceneryDetail: number;
  trafficModelRange: number;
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
    shadowSize: 2048, sceneryDetail: 1, trafficModelRange: 62,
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
    shadowSize: 1024, sceneryDetail: 0.7, trafficModelRange: 48,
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
    shadowsEnabled: true,
    shadowSize: 512, sceneryDetail: 0.4, trafficModelRange: 28,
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
    shadowSize: 512, sceneryDetail: 0.2, trafficModelRange: 18,
    mirrorWidthCenter: 160,
    mirrorHeightCenter: 52,
    mirrorWidthSide: 112,
    mirrorHeightSide: 56,
    sideMirrorInterval: 2,
    farClip: 520,
  },
};

const TIER_ORDER: QualityTier[] = ['Q0', 'Q1', 'Q2', 'Q3'];

// 画质优先。30 FPS 是渲染预算，物理时钟另按 60 Hz 推进。
export const TARGET_FPS = 30;
const DOWN_FPS = TARGET_FPS - 2;
const UP_FPS = TARGET_FPS + 8;
const MONITOR_BIAS = 3; // 300 ms 窗口中包含首帧，计数约多 3 FPS。

/**
 * 自适应画质与性能统计（对应 doc/plan.md §10 & doc/architecture.md §5.15）
 * 只调整渲染开销，绝不干预核心模拟、物理步长或车流数量。
 */
export class QualityManager {
  readonly isMobile: boolean;
  private currentTier: QualityTier;
  private lastSwitchAt = 0;
  private lastIncreaseAt = -Infinity;
  private holdUntil = 0;
  private nextSample = 0;
  private sampleSum = 0;
  private tierSampleCount = 0;
  private tierElapsedMs = 0;
  private lateFrames = 0;
  private overloaded = false;
  private p95Ms = 0;
  private readonly frameSamplesMs: number[] = [];
  private readonly maxSamples = 180;
  private readonly listeners = new Set<(preset: QualityPreset) => void>();

  constructor(mobile?: boolean) {
    this.isMobile = mobile ?? (
      typeof navigator !== 'undefined' &&
      (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
        (typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches)));
    this.currentTier = this.isMobile ? 'Q1' : 'Q3';
  }

  get preset(): QualityPreset {
    return QUALITY_PRESETS[this.currentTier];
  }

  get targetBounds(): (refreshrate: number) => [number, number] {
    return () => {
      if (this.mobileHigh) return [43 + MONITOR_BIAS, 54 + MONITOR_BIAS];
      // 桌面恢复林带、近车和高清阴影前，先留出足够的帧率余量。
      const restore = !this.isMobile && (this.currentTier === 'Q1' || this.currentTier === 'Q2');
      return [DOWN_FPS + MONITOR_BIAS, (restore ? 46 : UP_FPS) + MONITOR_BIAS];
    };
  }

  /** 触屏升档会同时提高像素比，只有能保持接近 45 FPS 才保留高档。 */
  private get mobileHigh(): boolean {
    return this.isMobile && (this.currentTier === 'Q2' || this.currentTier === 'Q3');
  }

  /** 分散的慢帧也要计入负载。只基于当前档位的完整观察窗做决定。 */
  get sustainedOverload(): boolean {
    return this.overloaded;
  }

  recordFrame(realDtSec: number): { fps: number; p95Ms: number } {
    const ms = Math.max(1, Math.min(250, realDtSec * 1000));
    // 统计保留长帧，切档判断则限制单次加载、切视角等尖峰的权重。
    this.tierSampleCount++;
    this.tierElapsedMs += Math.min(80, ms);
    if (ms > 37) this.lateFrames++;
    this.overloaded = false;
    if (this.tierElapsedMs >= 3000) {
      const fps = this.tierSampleCount * 1000 / this.tierElapsedMs;
      // 连续慢帧拖低流畅度时退一档。稳定的 30 FPS 和孤立加载尖峰不受影响。
      const uneven = !this.isMobile && (this.currentTier === 'Q3' || this.currentTier === 'Q2') &&
        fps < 37 && this.lateFrames > this.tierSampleCount * .08;
      this.overloaded = uneven || fps < (this.mobileHigh ? 43 : DOWN_FPS);
      this.tierElapsedMs = this.tierSampleCount = this.lateFrames = 0;
    }
    this.sampleSum += ms - (this.frameSamplesMs[this.nextSample] ?? 0);
    this.frameSamplesMs[this.nextSample] = ms;
    this.nextSample = (this.nextSample + 1) % this.maxSamples;
    const n = this.frameSamplesMs.length;
    if (n < 12 || this.nextSample % 12 === 0) {
      this.p95Ms = [...this.frameSamplesMs].sort((a,b) => a-b)[Math.ceil(n * 0.95) - 1]!;
    }
    return { fps: 1000 * n / this.sampleSum, p95Ms: this.p95Ms };
  }

  /** 接收 PerformanceMonitor 完整观测窗口的方向信号。升档后立即过载时延长观察期。 */
  observe(direction: -1 | 1, now = performance.now()): boolean {
    if (now - this.lastSwitchAt < 3000) return false;
    if (direction > 0 && (now < this.holdUntil || now - this.lastSwitchAt < 8000)) return false;
    const next = TIER_ORDER[TIER_ORDER.indexOf(this.currentTier) + direction];
    if (!next) return false;
    if (direction < 0 && now - this.lastIncreaseAt < 15_000) this.holdUntil = now + 60_000;
    if (direction > 0) this.lastIncreaseAt = now;
    this.lastSwitchAt = now;
    this.currentTier = next;
    this.tierElapsedMs = this.tierSampleCount = this.lateFrames = 0;
    this.overloaded = false;
    return true;
  }

  applyToViewer(viewer: Viewer): void {
    const p = this.preset;
    const dpr = Math.min(window.devicePixelRatio || 1, p.maxDpr);
    viewer.renderer.setPixelRatio(dpr);
    // 阴影贴图使用同一着色器变体，Q0 停止整次深度绘制，避免切档编译阻塞。
    viewer.renderer.shadowMap.autoUpdate = p.shadowsEnabled;

    for (const listener of this.listeners) {
      listener(p);
    }
  }

  onChange(listener: (preset: QualityPreset) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
