import type { ArcadeStats, GameMode, Incident, PoliceAlertState, Result, SlowMode } from '../core/Simulation';
import { persona, personaValues, pickArcadePersona, type ArcadePersona } from '../core/scoring/ArcadePersonas';
import type { Biome } from '../core/world/BiomeTimeline';
import type { Records } from '../platform/storage/RecordsStore';
import type { PlayerVehicle, RoadHazardKind } from '../core/types';
import { loadFleet, loadScars, type Fleet, type FleetScars, type GarageCue } from './VehicleCare';
import { loadJournal, type VehicleJournal } from './VehicleJournal';
export { PLAYER_VEHICLES, WRONG_WAY_LIMIT_METERS } from '../core/PlayerVehicles';
export { ARCADE_DAMAGE_LIMIT, wreckReserve } from '../core/model';
export type { VehicleSpec } from '../core/types';
export { persona, personaValues, pickArcadePersona };
export type { ArcadePersona, ArcadeStats, GameMode, Incident, PoliceAlertState, Result, Biome, PlayerVehicle };
export type CameraMode = 'chase' | 'cockpit';
export type QualityTier = 'Q3' | 'Q2' | 'Q1' | 'Q0';
export type ModelMode = 'glb' | 'fallback';
export type MirrorMode = 'always' | 'smart' | 'center';

export { nextExit, stageAt } from '../core/world/StageTimeline';
export type { ItemKind } from '../core/combat/CombatSystem';

export interface HudSnapshot {
  fleet: Fleet;
  scars: FleetScars;
  journal: VehicleJournal;
  garage?: import('./Garage').GaragePreview;
  vehicleLoad?: import('../platform/assets/VehicleAssetManager').VehicleLoadNotice;
  paints?: import('./Garage').Paints;
  paintMaterials?: import('./Garage').PaintMaterials;
  stickers?: import('./Garage').VehicleStickers;
  wheelStyles?: import('./Garage').WheelStyles;
  plates?: import('./Garage').Plates;
  daily?: import('../platform/storage/DailyStore').DailyProgress;
  combat?: import('../core/combat/CombatSystem').CombatState;
  rampMeters?: number;
  targetGap?: number;
  loading: boolean;
  loadingProgress: number;
  loadingStatus: string;
  errorModule: string | null;
  speedKmh: number;
  distanceKm: number;
  damagePct: number;
  damageZones: { front: number; rear: number; left: number; right: number };
  targetOffscreen: 'left' | 'right' | null;
  sideMirrors: { left: boolean; right: boolean };
  passingEtc: boolean;
  mirrorMode: MirrorMode;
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
  boost?: boolean;
  axleLoad?: { front:number; rear:number };
  vehicle: PlayerVehicle;
  reversing: boolean;
  brakeFailed: boolean;
  nailPunctured: boolean;
  tireBlowout: boolean;
  skidding: boolean;
  skidKind?: Exclude<RoadHazardKind, 'nails'>;
  rearTruckHonking: boolean;
  darkAdapt: number;
  glareAdapt: number;
  wrongWayMeters: number;
  flipped: boolean;
  horn: boolean;
  policeAlert: PoliceAlertState;
  policeSiren: boolean;
  home: boolean;
  paused: boolean;
  result: Result | null;
  incident: Incident | null;
  activeIncidents: readonly Incident[];
  biome: Biome;
  avoidedCount: number;
  slowRemaining: number;
  timeScale: number;
  practiceOriginal: Incident | null;
  highlight: boolean;
  records: Records | null;
  storageAvailable: boolean;
  replay: boolean;
  archived?: Pick<import('./ReplayLibrary').ClipPlayback,'finish'|'rims'|'mode'|'plate'|'paintMaterial'|'sticker'>;
  replayPlaying: boolean;
  replayProgress: number;
  replaySeconds: number;
  replayStart: number;
  replayDuration: number;
  replayRate: number;
  warning: boolean;
  distanceHint: boolean;
  laneAssist: boolean;
  garageHome: boolean;
  reducedMotion: boolean;
  bgm: boolean;
  itemSfx: boolean;
  gameMode: GameMode;
  slowMode: SlowMode;
  gapMeters: number | null;
  arcade: ArcadeStats;
  simTime: number;
}

export interface AppCommands {
  garageSound(cue?: GarageCue): void;
  captureGaragePhoto(): HTMLCanvasElement;
  retryVehicleLoad(): void;
  retryBoot(): void;
  toggleView(): void;
  togglePause(): void;
  toggleLanguage(): void;
  startDrive(): void;
  toggleDaily(): void;
  backHome(): void;
  endDrive(): void;
  restart(): void;
  savePoster(): Promise<void>;
  startReplay(): void;
  saveReplay(expected?:string): Promise<import('./ReplayLibrary').ClipWrite>;
  playClip(clip:import('./ReplayLibrary').ClipPlayback): boolean;
  exitReplay(): void;
  toggleReplay(): void;
  seekReplay(progress: number): void;
  setReplayRate(rate: number): void;
  skipHighlight(): void;
  retryIncident(id: string): void;
  exitPractice(): void;
  setAssist(key: 'warning' | 'distanceHint' | 'laneAssist' | 'garageHome' | 'reducedMotion' | 'bgm' | 'itemSfx', value: boolean): void;
  setGameMode(mode: GameMode): void;
  setVehicle(vehicle: PlayerVehicle): void;
  setSlowMode(value: SlowMode): void;
  setMirrorMode(value: MirrorMode): void;
  slowmo(): void;
  recoverVehicle(): void;
  toggleSiren(): void;
  useItem(): void;
  selectItem(slot: number): void;
  setTouchButton(button: 'left' | 'right' | 'throttle' | 'brake' | 'horn', pressed: boolean): void;
}

/**
 * 轻量界面状态仓库（隔离 UI 与 Core/Render，遵守 architecture.md §5.12 依赖边界）
 */
export class UIStore {
  private state: HudSnapshot = {
    fleet: loadFleet(),
    scars: loadScars(),
    journal: loadJournal(),
    loading: true,
    loadingProgress: 0,
    loadingStatus: 'boot',
    errorModule: null,
    speedKmh: 80,
    distanceKm: 0,
    damagePct: 0,
    damageZones: { front: 0, rear: 0, left: 0, right: 0 },
    targetOffscreen: null,
    sideMirrors: { left: false, right: false },
    passingEtc: false,
    mirrorMode: 'smart',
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
    vehicle: 'sedan-v1', reversing: false, brakeFailed: false,
    nailPunctured: false, tireBlowout: false, skidding: false, rearTruckHonking: false,
    darkAdapt: 0, glareAdapt: 0,
    wrongWayMeters: 0, flipped: false, horn: false,
    policeAlert: { status: 'none', remaining: 0, duration: 0, seq: 0 },
    policeSiren: false,
    home: true,
    paused: false,
    result: null, incident: null, activeIncidents: [], replay: false, replayPlaying: false, replayProgress: 0, replaySeconds: 0,
    replayStart: 0, replayDuration: 0, replayRate: 1,
    biome: 'plain', avoidedCount: 0, slowRemaining: 0, timeScale: 1,
    practiceOriginal: null, highlight: false, records: null, storageAvailable: true,
    warning: true, distanceHint: false, laneAssist: false, garageHome:false, reducedMotion: false, bgm: true, itemSfx: true, gameMode: 'arcade',
    slowMode: 'manual', gapMeters: null, simTime: 0,
    arcade: {
      funScore: 0, combo: 1, maxCombo: 1, comboTimer: 0, speedBand: 0, speedMult: 1,
      topSpeedKmh: 0, highSpeedSec: 0, nearMissCount: 0, rogueClearedCount: 0, popup: null,
    },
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
