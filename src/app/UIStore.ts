import type { Incident, Result, SlowMode } from '../core/Simulation';
import type { Biome } from '../core/world/BiomeTimeline';
import type { Records } from '../platform/storage/RecordsStore';
export type { Incident, Result, Biome };
export type CameraMode = 'chase' | 'cockpit';
export type QualityTier = 'Q3' | 'Q2' | 'Q1' | 'Q0';
export type ModelMode = 'glb' | 'fallback';

export interface HudSnapshot {
  loading: boolean;
  loadingProgress: number;
  loadingStatus: string;
  errorModule: string | null;
  speedKmh: number;
  distanceKm: number;
  damagePct: number;
  cameraMode: CameraMode;
  modelMode: ModelMode;
  glbLoaded: boolean;
  fps: number;
  p95Ms: number;
  qualityTier: QualityTier;
  snapshotCount: number;
  snapshotKb: number;
  ringMb: number;
  braking: boolean;
  home: boolean;
  paused: boolean;
  result: Result | null;
  incident: Incident | null;
  biome: Biome;
  avoidedCount: number;
  slowRemaining: number;
  timeScale: number;
  practiceOriginal: Incident | null;
  highlight: boolean;
  records: Records | null;
  storageAvailable: boolean;
  replay: boolean;
  replayPlaying: boolean;
  replayProgress: number;
  replaySeconds: number;
  replayStart: number;
  replayDuration: number;
  replayRate: number;
  warning: boolean;
  distanceHint: boolean;
  laneAssist: boolean;
  slowMode: SlowMode;
  gapMeters: number | null;
}

export interface AppCommands {
  retryBoot(): void;
  toggleView(): void;
  togglePause(): void;
  toggleLanguage(): void;
  startDrive(): void;
  backHome(): void;
  endDrive(): void;
  restart(): void;
  startReplay(): void;
  exitReplay(): void;
  toggleReplay(): void;
  seekReplay(progress: number): void;
  setReplayRate(rate: number): void;
  skipHighlight(): void;
  retryIncident(id: string): void;
  exitPractice(): void;
  setAssist(key: 'warning' | 'distanceHint' | 'laneAssist', value: boolean): void;
  setSlowMode(value: SlowMode): void;
  slowmo(): void;
  setTouchButton(button: 'left' | 'right' | 'throttle' | 'brake', pressed: boolean): void;
}

/**
 * 轻量界面状态仓库（隔离 UI 与 Core/Render，遵守 architecture.md §5.12 依赖边界）
 */
export class UIStore {
  private state: HudSnapshot = {
    loading: true,
    loadingProgress: 0,
    loadingStatus: 'boot',
    errorModule: null,
    speedKmh: 80,
    distanceKm: 0,
    damagePct: 0,
    cameraMode: 'chase',
    modelMode: 'fallback',
    glbLoaded: false,
    fps: 0,
    p95Ms: 0,
    qualityTier: 'Q3',
    snapshotCount: 0,
    snapshotKb: 0,
    ringMb: 0,
    braking: false,
    home: true,
    paused: false,
    result: null, incident: null, replay: false, replayPlaying: false, replayProgress: 0, replaySeconds: 0,
    replayStart: 0, replayDuration: 0, replayRate: 1,
    biome: 'plain', avoidedCount: 0, slowRemaining: 0, timeScale: 1,
    practiceOriginal: null, highlight: false, records: null, storageAvailable: true,
    warning: true, distanceHint: false, laneAssist: false, slowMode: 'auto', gapMeters: null,
  };

  private readonly listeners = new Set<(state: HudSnapshot) => void>();

  get snapshot(): HudSnapshot {
    return this.state;
  }

  patch(partial: Partial<HudSnapshot>): void {
    this.state = { ...this.state, ...partial };
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  subscribe(listener: (state: HudSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }
}
