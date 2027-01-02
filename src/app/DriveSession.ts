import type { Simulation, SimReadonlyState, Result } from '../core/Simulation';
import type { GameMode, SlowMode } from '../core/model';
import type { PlayerVehicle } from '../core/types';
import { PLAYER_VEHICLES } from '../core/PlayerVehicles';
import type { PhysicsAdapter } from '../core/physics/PhysicsAdapter';
import type { AudioEngine } from '../platform/audio/AudioEngine';
import type { InputSystem } from '../platform/input/InputSystem';
import type { CameraRig } from '../render/camera/CameraRig';
import { DailyStore, localDay } from '../platform/storage/DailyStore';
import { RecordsStore } from '../platform/storage/RecordsStore';
import type { HudSnapshot, UIStore } from './UIStore';
import { clipState, saveClip, type ClipPlayback, type ClipWrite } from './ReplayLibrary';
import { garageModel } from './Garage';
import { completeTrip } from './VehicleJournal';
import { cleanCar, roadCondition, saveCondition, type VehicleCondition } from './VehicleCare';

const pristine = cleanCar();

/** 串联正式驾驶、只读回放和可丢弃的练习会话。结算入口统一在 finish。 */
export class DriveSession {
  private official!: Simulation;
  private practice?: Simulation;
  private archive?: { clip:ClipPlayback; previous:HudSnapshot };
  private makePhysics!: () => PhysicsAdapter;
  private readonly records = new RecordsStore();
  private readonly daily = new DailyStore();
  readonly today = () => this.daily.get();
  private freeVehicle?: PlayerVehicle;
  private checkDayAt = 0;
  private driveId = '';
  private startedOn = '';
  private departure = cleanCar();

  /** 车库维修不改写结算、海报、回放中的发车快照。 */
  roadAppearance(state: SimReadonlyState, out: VehicleCondition): VehicleCondition {
    const s = this.store.snapshot;
    if (this.archive) return roadCondition(this.archive.clip.departure,state.damage,state.distanceMeters,out);
    if (s.home) return s.daily ? pristine : s.fleet[garageModel(state.vehicle)] ?? pristine;
    if (s.daily || this.practice) return roadCondition(pristine, state.damage, state.distanceMeters, out);
    return roadCondition(this.departure, state.damage, state.distanceMeters, out);
  }

  private recordCondition(run: Pick<Result, 'damage' | 'distanceMeters'>): void {
    const s = this.store.snapshot;
    if (s.home || s.result || s.daily || this.practice) return;
    const value = roadCondition(this.departure, run.damage, run.distanceMeters);
    this.store.patch({ fleet: saveCondition(s.fleet, garageModel(s.vehicle), value) });
  }

  get driveDay(): string { return this.startedOn; }
  private lastRecoverMs = -Infinity;
  private highlightEnd = 0;
  private highlightTime = 0;
  private highlightStart = 0;

  constructor(private readonly store: UIStore, private readonly input: InputSystem,
    private readonly camera: CameraRig, private readonly audio: AudioEngine,
    private readonly nextSeed: () => number) {
    this.store.patch({ records: this.records.snapshot, storageAvailable: this.records.available });
  }

  attach(sim: Simulation, makePhysics: () => PhysicsAdapter): void {
    this.official = sim;
    this.makePhysics = makePhysics;
  }

  get current(): Simulation { return this.practice ?? this.official; }

  setSlowMode(value: SlowMode): void {
    this.official?.setSlowMode(value);
    this.practice?.setSlowMode(value);
  }

  setBgm(enabled: boolean): void {
    this.audio.setBgmEnabled(enabled);
    if (enabled) this.audio.unlock();
    this.store.patch({ bgm: enabled });
  }

  setItemSfx(enabled: boolean): void {
    this.audio.setItemSfxEnabled(enabled);
    if (enabled) this.audio.unlock();
    this.store.patch({ itemSfx: enabled });
  }

  unlockAudio(): void {
    this.audio.unlock();
  }

  onVisibilityChange(hidden: boolean): void {
    if (hidden) {
      this.saveTrip();
      this.audio.suspend();
    }
    else {
      this.audio.resume();
      this.audio.setBgmContext({ ducked: this.store.snapshot.home || this.store.snapshot.paused || !!this.store.snapshot.result });
    }
  }

  /** 切换挑战只临时借用指定车型，不改动自由驾驶的车辆偏好。 */
  get preferredVehicle(): PlayerVehicle {
    return this.freeVehicle ?? this.archive?.previous.vehicle ?? this.store.snapshot.vehicle;
  }

  toggleDaily = (): void => {
    const s = this.store.snapshot;
    if (!this.official || !s.home || s.loading || s.gameMode !== 'arcade') return;
    const daily = s.daily ? undefined : this.daily.get();
    const vehicle = daily?.vehicle ?? this.preferredVehicle;
    this.freeVehicle = daily ? s.vehicle : undefined;
    this.official.startDemo(daily?.seed ?? this.nextSeed(), PLAYER_VEHICLES[vehicle]);
    this.store.patch({ daily, vehicle, speedKmh: PLAYER_VEHICLES[vehicle].startSpeedKmh, policeSiren: false });
  };

  setGameMode(mode: GameMode): void {
    if (mode !== 'arcade' && this.store.snapshot.daily) this.toggleDaily();
    this.official?.setGameMode(mode);
    if (this.store.snapshot.home && this.official) {
      this.official.startDemo(this.nextSeed());
    }
    this.store.patch({ gameMode: mode });
  }

  setVehicle(vehicle: PlayerVehicle): void {
    const s = this.store.snapshot;
    if (!s.home || s.loading || s.daily || s.vehicle === vehicle) return;
    this.official.startDemo(this.official.seed, PLAYER_VEHICLES[vehicle]);
    this.store.patch({ vehicle, speedKmh: PLAYER_VEHICLES[vehicle].startSpeedKmh, policeSiren: false });
  }

  toggleSiren = (): void => {
    const s = this.store.snapshot;
    if (s.home || s.paused || s.result || s.replay || s.highlight || s.vehicle !== 'police') return;
    const next = !s.policeSiren;
    if (next) this.audio.unlock();
    this.store.patch({ policeSiren: next });
  };

  saveTrip = (): void => {
    const s = this.store.snapshot;
    if (this.current && !s.home && !s.result && !s.daily && !this.practice) {
      this.recordCondition(this.current.getReadonlyState());
    }
  };

  private reset(home: boolean, takeover: boolean): void {
    this.saveTrip();
    this.input.clear();
    this.audio.reset();
    this.practice?.dispose();
    this.practice = undefined;
    this.camera.setMode('chase');
    const daily = this.store.snapshot.daily ? (home ? this.daily.get() : this.daily.begin()) : undefined;
    const vehicle = daily?.vehicle ?? this.store.snapshot.vehicle;
    const spec = PLAYER_VEHICLES[vehicle];
    const speedKmh = spec.startSpeedKmh;
    if (home) {
      this.official.startDemo(daily?.seed ?? this.nextSeed(), spec);
      this.audio.setBgmContext({ ducked: true, speedKmh });
    } else {
      this.departure = this.store.snapshot.fleet[garageModel(vehicle)] ?? pristine;
      this.startedOn = daily?.day ?? localDay();
      this.driveId = Date.now() + '-' + Math.random().toString(36).slice(2);
      this.audio.unlock();
      this.audio.setBgmContext({ ducked: false, speedKmh });
      // 挑战从完整的固定步起点开局，不继承首页演示已驶过的时间或车流位置。
      if (daily) this.official.resetDrive(speedKmh, daily.seed, spec, true);
      else if (takeover) this.official.takeOver();
      else this.official.resetDrive(speedKmh, this.nextSeed(), spec);
    }
    this.store.patch({ home, daily, vehicle, paused: false, result: null, incident: null, activeIncidents: [], practiceOriginal: null,
      replay: false, replayPlaying: false, highlight: false, cameraMode: 'chase', speedKmh,
      distanceKm: 0, damagePct: 0, damageZones: { front:0, rear:0, left:0, right:0 },
      avoidedCount: 0, slowRemaining: 0, gapMeters: null,
      braking: false, reversing: false, brakeFailed: false, nailPunctured: false, tireBlowout: false,
      skidding: false, skidKind: undefined, rearTruckHonking: false, darkAdapt: 0, glareAdapt: 0,
      wrongWayMeters: 0, flipped: false, horn: false, passingEtc: false, targetOffscreen: null,
      sideMirrors: { left: false, right: false }, targetGap: undefined,
      policeAlert: { status: 'none', remaining: 0, duration: 0, seq: 0 }, policeSiren: false });
    this.lastRecoverMs = -Infinity;
  }

  start = (): void => {
    if (this.official && this.store.snapshot.home && !this.store.snapshot.loading) this.reset(false, true);
  };

  restart = (): void => { if (this.official && !this.practice && !this.archive) this.reset(false, false); };
  home = (): void => { if (this.official && !this.practice && !this.archive) this.reset(true, false); };

  end = (): void => {
    if (!this.current || this.store.snapshot.home || this.store.snapshot.result) return;
    this.finish(this.current.endDrive());
  };

  private finish(result: Result): void {
    if (this.store.snapshot.result) return;
    this.recordCondition(result);
    this.input.clear();
    this.audio.reset(result.severeImpact);
    this.audio.setBgmContext({ ducked: true, speedKmh: 80 });
    const range = this.current.frameRing.getRange();
    const exit = result.reason === 'exit';
    if (exit) this.audio.cheer();
    const highlight = !!range && (result.severeImpact || exit) && !this.practice &&
      result.reason !== 'arrested' && result.reason !== 'policeCrash';
    if (range && highlight) {
      this.highlightEnd = range.end;
      this.highlightStart = this.highlightTime = exit ? range.end : Math.max(range.start, range.end - 1.35);
      this.current.seekHighlight(this.highlightTime);
    }
    let daily = this.store.snapshot.daily;
    if (!this.practice && daily) daily = this.daily.finish(daily.day, result.judgeScore);
    else if (!daily) this.records.finish(this.driveId, result, this.practice ? 'practice' : 'official');
    const snapshot = this.store.snapshot;
    const journal = this.practice ? snapshot.journal : completeTrip(snapshot.journal,
      garageModel(result.vehicle ?? snapshot.vehicle),this.driveId,result,!!daily);
    this.store.patch({ paused: false, result, daily, journal, highlight, incident: result.incident,
      policeAlert: { status: 'none', remaining: 0, duration: 0, seq: 0 }, policeSiren: false,
      damagePct: Math.round(result.damagePct), distanceKm: result.distanceMeters / 1000,
      records: this.records.snapshot, storageAvailable: this.records.available });
  }

  toggleView = (): void => {
    const s = this.store.snapshot;
    if (s.home || s.paused || (s.result && !s.replay)) return;
    this.store.patch({ cameraMode: this.camera.toggleMode() });
  };

  recover = (): void => {
    const s = this.store.snapshot;
    if (!this.current || s.home || s.paused || s.result || s.replay || s.highlight ||
      document.querySelector('dialog[open]')) return;
    const now = performance.now();
    if (now - this.lastRecoverMs < 600) return;
    if (!this.current.recoverVehicle()) return;
    this.audio.feedback('recover');
    this.lastRecoverMs = now;
    this.input.clear();
    this.camera.snapOrientation();
    this.store.patch({ flipped: false, reversing: false, wrongWayMeters: 0, speedKmh: 0, braking: false });
  };

  togglePause = (): void => {
    const s = this.store.snapshot;
    if (s.highlight) return this.skipHighlight();
    if (s.replay) return this.exitReplay();
    if (!this.current || s.home || s.result || document.querySelector('dialog[open]')) return;
    this.input.clear();
    if (s.paused) {
      this.audio.unlock();
      this.current.resume();
    } else {
      this.current.clock.timeScale = 0;
      this.audio.pause();
    }
    const state = this.current.getReadonlyState();
    this.store.patch({ paused: !s.paused, distanceKm: state.distanceMeters / 1000,
      biome: state.biome, avoidedCount: state.avoidedCount, damagePct: Math.round(state.damagePct),
      damageZones:{...state.damage} });
  };

  skipHighlight = (): void => {
    if (!this.store.snapshot.highlight) return;
    this.official.exitReplay();
    if (this.store.snapshot.result?.reason === 'exit') this.audio.stopCues();
    this.store.patch({ highlight: false });
  };

  get highlightProgress(): number {
    return (this.highlightTime - this.highlightStart) / (this.highlightEnd - this.highlightStart + 0.38);
  }

  get impactTail(): number { return Math.max(0, this.highlightTime - this.highlightEnd); }

  startReplay = (): void => {
    if (this.archive) return;
    const range = this.official.getReplayRange();
    if (!range || this.practice || this.store.snapshot.highlight || !this.store.snapshot.result) return;
    this.camera.setMode('chase');
    this.official.seekReplay(range.start);
    this.store.patch({ replay: true, replayPlaying: true, replayRate: 1, replayStart: range.start,
      replayProgress: 0, replaySeconds: 0, cameraMode: 'chase', replayDuration: range.end - range.start });
  };

  saveReplay = async (expected?:string):Promise<ClipWrite> => {
    const s = this.store.snapshot;
    if (!s.replay || !s.result || this.practice || this.archive || !this.driveId) return {status:'failed'};
    const frames = this.official.exportReplay();
    if (!frames) return {status:'failed'};
    const state = this.official.getReadonlyState();
    const id = garageModel(state.vehicle);
    return saveClip({
      vehicle:state.vehicle,mode:state.mode,trip:this.driveId,duration:s.replayDuration,
      result:s.result,impacts:state.impacts,arcade:state.arcade,rampMeters:state.rampMeters,
      finish:state.vehicle==='police' ? 'police' : s.paints?.[id] ?? 'original',
      rims:s.wheelStyles?.[id] ?? 'factory',
      plate: s.daily || state.vehicle === 'police' ? undefined : s.plates?.[id],
      paintMaterial: s.daily ? undefined : s.paintMaterials?.[id],
      sticker: s.daily || state.vehicle === 'police' ? undefined : s.stickers?.[id],
      departure:s.daily ? pristine : this.departure,
    },frames,expected);
  };

  playClip = (clip:ClipPlayback):boolean => {
    const s = this.store.snapshot;
    const range = clip.ring.getRange();
    if (!range || !s.garage || s.garage.vehicle!==garageModel(clip.vehicle) ||
        s.garage.departing || s.garage.job || this.practice || s.daily || s.highlight || s.replay) return false;
    this.archive = {clip,previous:s};
    this.input.clear();
    this.audio.reset();
    this.camera.setMode('chase');
    this.camera.snapOrientation();
    this.store.patch({home:false,garage:undefined,vehicle:clip.vehicle,result:clip.result,
      archived:{
        finish:clip.finish,rims:clip.rims,mode:clip.mode,plate:clip.plate,
        paintMaterial:clip.paintMaterial,sticker:clip.sticker,
      },cameraMode:'chase',replay:true,replayPlaying:true,
      replayRate:1,replayStart:range.start,replayProgress:0,replaySeconds:0,replayDuration:range.end-range.start});
    return true;
  };

  exitReplay = (): void => {
    if (!this.store.snapshot.replay) return;
    if (this.archive) {
      const {home,vehicle,garage,result,cameraMode,incident,activeIncidents} = this.archive.previous;
      this.archive = undefined;
      this.input.clear();
      this.camera.setMode(cameraMode);
      this.camera.snapOrientation();
      this.store.patch({home,vehicle,garage,result,cameraMode,incident,activeIncidents,
        archived:undefined,replay:false,replayPlaying:false});
      return;
    }
    this.official.exitReplay();
    this.store.patch({ replay: false, replayPlaying: false });
  };

  toggleReplay = (): void => {
    const s = this.store.snapshot;
    if (!s.replay) return;
    if (!s.replayPlaying && s.replayProgress >= 1) this.seekReplay(0);
    this.store.patch({ replayPlaying: !s.replayPlaying });
  };

  seekReplay = (progress: number): void => {
    const s = this.store.snapshot;
    if (!s.replay || !Number.isFinite(progress)) return;
    const value = Math.max(0, Math.min(1,progress));
    const seconds = value * s.replayDuration;
    if (!this.archive) this.official.seekReplay(s.replayStart + seconds);
    this.store.patch({ replayProgress: value, replaySeconds: seconds, replayPlaying: value < 1 && s.replayPlaying });
  };

  setReplayRate = (rate: number): void => {
    if ([0.25,0.5,1].includes(rate)) this.store.patch({ replayRate: rate });
  };

  retry = (id: string): void => {
    const original = this.official.getReadonlyState().result?.incidents.find(i => i.id === id);
    if (!original || !this.store.snapshot.result || this.store.snapshot.replay || this.store.snapshot.highlight) return;
    const next = this.official.createPractice(id, this.makePhysics());
    if (!next) return;
    this.practice?.dispose();
    this.practice = next;
    this.input.clear();
    this.camera.setMode('chase');
    this.audio.reset();
    this.audio.unlock();
    const state = next.getReadonlyState();
    this.store.patch({ practiceOriginal: original, result: null, paused: false, replay: false,
      policeAlert: { status: 'none', remaining: 0, duration: 0, seq: 0 }, policeSiren: !!state.sirenActive,
      cameraMode: 'chase', incident: state.incident, damagePct: Math.round(state.damagePct),
      speedKmh: Math.round(state.pose.speedKmh), distanceKm: state.distanceMeters / 1000 });
  };

  exitPractice = (): void => {
    if (!this.practice) return;
    this.input.clear();
    this.audio.reset();
    this.audio.setBgmContext({ ducked: true, speedKmh: 80 });
    this.practice.dispose();
    this.practice = undefined;
    const state = this.official.getReadonlyState();
    this.store.patch({ practiceOriginal: null, result: state.result, paused: false, incident: state.incident,
      policeAlert: { status: 'none', remaining: 0, duration: 0, seq: 0 }, policeSiren: false,
      damagePct: Math.round(state.damagePct), distanceKm: state.distanceMeters / 1000 });
  };

  update(dt: number, throttle: number, horn = false): SimReadonlyState {
    const s = this.store.snapshot;
    if (s.home && s.daily && Date.now() >= this.checkDayAt) {
      this.checkDayAt = Date.now() + 1000;
      if (localDay() !== s.daily.day) {
        const daily = this.daily.get();
        this.official.startDemo(daily.seed, PLAYER_VEHICLES[daily.vehicle]);
        this.store.patch({ daily, vehicle: daily.vehicle, speedKmh:PLAYER_VEHICLES[daily.vehicle].startSpeedKmh });
      }
    }
    if (s.highlight) {
      this.highlightTime += dt * (s.result?.reason === 'exit' ? 0.14 : 0.37);
      if (this.highlightTime >= this.highlightEnd + 0.38) this.skipHighlight();
      else this.official.seekHighlight(Math.min(this.highlightTime, this.highlightEnd));
    } else if (s.replay && s.replayPlaying) {
      this.seekReplay(s.replayProgress + dt * s.replayRate / Math.max(s.replayDuration, 0.001));
    }
    if (this.archive) {
      const {replayStart,replaySeconds} = this.store.snapshot;
      return clipState(this.archive.clip,replayStart+replaySeconds);
    }
    const state = this.current.update(dt);
    if (!s.home && !s.result && !s.paused) {
      this.audio.update(state, s.warning, throttle, s.policeSiren, horn);
      if (state.result) {
        this.finish(state.result);
        return this.current.getReadonlyState();
      }
    }
    return state;
  }

}
