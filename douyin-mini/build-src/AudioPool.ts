import type { SimReadonlyState } from '../../src/core/Simulation';

const SFX_FILES: Record<string, string> = {
  crash: 'detail/assets/audio/crash.mp3',
  glassCrash: 'detail/assets/audio/glass-crash.mp3',
  explosion: 'detail/assets/audio/explosion.mp3',
  warn: 'detail/assets/audio/warn.mp3',
  rewardSmash: 'detail/assets/audio/reward-smash.mp3',
  rewardMiss: 'detail/assets/audio/reward-miss.mp3',
  horn: 'detail/assets/audio/horn.mp3',
  brakeSnap: 'detail/assets/audio/brake-snap.mp3',
  brakeBeep: 'detail/assets/audio/brake-beep.mp3',
  nailHiss: 'detail/assets/audio/nail-hiss.mp3',
  blowout: 'detail/assets/audio/blowout.mp3',
  skid: 'detail/assets/audio/skid.mp3',
};

const POOL_SIZE = 2;

/**
 * 预制 44.1 kHz MP3 固定池化音频播放器（零 Web Audio 实时合成节点）。
 * 每个音效最多创建 POOL_SIZE 个音频槽位并复播，彻底避免内存泄漏与 runtime-audio 拦截。
 */
export class AudioPool {
  private unlocked = false;
  private bgmEnabled = true;
  private active = false;
  private ducked = false;
  private bgm: HTMLAudioElement | null = null;
  private engine: HTMLAudioElement | null = null;
  private siren: HTMLAudioElement | null = null;
  private readonly pools = new Map<string, { items: HTMLAudioElement[]; cursor: number }>();

  private readonly warnedIds = new Set<string>();
  private played = 0;
  private lastRewardId = 0;
  private lastExplosionId = 0;
  private prevBrakeFailed = false;
  private lastBrakeAlarmAt = -Infinity;
  private prevPunctured = false;
  private prevBlowout = false;
  private prevSkidding = false;
  private lastHornAt = -Infinity;

  private makeAudio(src: string, loop = false, volume = 0.5): HTMLAudioElement | null {
    try {
      if (typeof Audio === 'undefined') return null;
      const el = new Audio(src);
      el.loop = loop;
      el.volume = volume;
      return el;
    } catch {
      return null;
    }
  }

  private ensureInit(): void {
    if (this.bgm) return;
    this.bgm = this.makeAudio('detail/assets/audio/bgm-loop.mp3', true, 0.34);
    this.engine = this.makeAudio('detail/assets/audio/engine-loop.mp3', true, 0.16);
    this.siren = this.makeAudio('detail/assets/audio/siren-loop.mp3', true, 0.24);
    for (const [key, src] of Object.entries(SFX_FILES)) {
      const items: HTMLAudioElement[] = [];
      for (let i = 0; i < POOL_SIZE; i++) {
        const a = this.makeAudio(src, false, 0.6);
        if (a) items.push(a);
      }
      this.pools.set(key, { items, cursor: 0 });
    }
  }

  unlock(): void {
    this.ensureInit();
    this.unlocked = true;
    this.syncBgm();
  }

  setBgmEnabled(enabled: boolean): void {
    this.bgmEnabled = enabled;
    this.syncBgm();
  }

  setBgmDucked(ducked: boolean): void {
    this.ducked = ducked;
    this.syncBgm();
  }

  private syncBgm(): void {
    if (!this.bgm || !this.unlocked) return;
    const shouldPlay = this.bgmEnabled && this.active;
    if (!shouldPlay) {
      this.bgm.pause();
      return;
    }
    this.bgm.volume = this.ducked ? 0.14 : 0.34;
    if (this.bgm.paused) {
      const p = this.bgm.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
  }

  setActive(active: boolean): void {
    this.active = active;
    if (!active) {
      this.pauseLoops();
    } else {
      this.syncBgm();
    }
  }

  pauseLoops(): void {
    try { this.bgm?.pause(); } catch {}
    try { this.engine?.pause(); } catch {}
    try { this.siren?.pause(); } catch {}
  }

  reset(): void {
    this.warnedIds.clear();
    this.played = 0;
    this.lastRewardId = 0;
    this.lastExplosionId = 0;
    this.prevBrakeFailed = false;
    this.lastBrakeAlarmAt = -Infinity;
    this.prevPunctured = false;
    this.prevBlowout = false;
    this.prevSkidding = false;
    this.lastHornAt = -Infinity;
    try { this.engine?.pause(); } catch {}
    try { this.siren?.pause(); } catch {}
  }

  playSfx(key: string, volume = 0.55): void {
    if (!this.unlocked || !this.active) return;
    const pool = this.pools.get(key);
    if (!pool || !pool.items.length) return;
    const audio = pool.items[pool.cursor % pool.items.length]!;
    pool.cursor++;
    try {
      audio.volume = Math.max(0, Math.min(1, volume));
      audio.currentTime = 0;
      const p = audio.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {
      // 忽略自动播放限制或槽位复用冲突
    }
  }

  update(state: SimReadonlyState, warning: boolean, throttle: number, playerSiren = false): void {
    if (!this.unlocked || !this.active || state.demo || state.replay) {
      try { this.engine?.pause(); } catch {}
      try { this.siren?.pause(); } catch {}
      return;
    }

    while (this.played < state.impacts.length) {
      const hit = state.impacts[this.played++]!;
      const strength = Math.min(1, hit.peakImpulse / 14500);
      if (hit.appliedDamage >= 22) this.playSfx('glassCrash', 0.48 + strength * 0.4);
      else this.playSfx('crash', 0.36 + strength * 0.48);
    }

    if (state.result || state.timeScale === 0) {
      try { this.engine?.pause(); } catch {}
      try { this.siren?.pause(); } catch {}
      this.setBgmDucked(true);
      return;
    }

    this.setBgmDucked(false);

    // 引擎循环音随车速和油门调整播放速率与音量
    if (this.engine) {
      const spd = state.pose.speedKmh;
      const rate = Math.max(0.6, Math.min(2.0, (0.72 + (spd / 220) * 1.15) * Math.max(0.55, Math.sqrt(state.timeScale))));
      try {
        this.engine.playbackRate = rate;
        this.engine.volume = Math.min(0.4, 0.08 + Math.min(1, spd / 160) * 0.16 + throttle * 0.12);
        if (this.engine.paused) {
          const p = this.engine.play();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        }
      } catch {}
    }

    // 警笛循环
    if (this.siren) {
      const alert = state.policeAlert;
      const on = alert.status === 'arresting' || alert.status === 'arrested' || alert.status === 'wanted' || (playerSiren && state.vehicle === 'police');
      try {
        if (on) {
          this.siren.volume = alert.status === 'wanted' ? 0.2 : 0.28;
          this.siren.playbackRate = alert.status === 'arresting' || alert.status === 'arrested' ? 1.35 : 1.0;
          if (this.siren.paused) {
            const p = this.siren.play();
            if (p && typeof p.catch === 'function') p.catch(() => {});
          }
        } else if (!this.siren.paused) {
          this.siren.pause();
        }
      } catch {}
    }

    const now = state.realTime;
    const activeList = state.activeIncidents.length
      ? state.activeIncidents
      : (state.incident?.outcome === 'active' ? [state.incident] : []);
    for (const inc of activeList) {
      if (this.warnedIds.has(inc.id)) continue;
      this.warnedIds.add(inc.id);
      if (warning) this.playSfx('warn', 0.45);
    }

    const honker = state.traffic.find(car => car.honking && !car.smashed);
    if (honker && now - this.lastHornAt >= 0.96) {
      this.lastHornAt = now;
      this.playSfx('horn', 0.46);
    }

    const brakeFailed = !!state.pose.brakeFailed;
    if (brakeFailed && !this.prevBrakeFailed) {
      this.playSfx('brakeSnap', 0.58);
      this.lastBrakeAlarmAt = now;
    } else if (brakeFailed && state.pose.speedKmh > 18 && now - this.lastBrakeAlarmAt >= 2.2) {
      this.playSfx('brakeBeep', 0.35);
      this.lastBrakeAlarmAt = now;
    }
    this.prevBrakeFailed = brakeFailed;

    const punctured = !!state.pose.nailPunctured;
    if (punctured && !this.prevPunctured) this.playSfx('nailHiss', 0.5);
    this.prevPunctured = punctured;

    const blowout = !!state.pose.tireBlowout;
    if (blowout && !this.prevBlowout) this.playSfx('blowout', 0.72);
    this.prevBlowout = blowout;

    const skidding = !!state.pose.skidding;
    if (skidding && !this.prevSkidding) this.playSfx('skid', 0.55);
    this.prevSkidding = skidding;

    const exp = state.lastExplosion;
    if (exp && exp.id !== this.lastExplosionId) {
      this.lastExplosionId = exp.id;
      this.playSfx('explosion', 0.75);
    }

    const popup = state.arcade.popup;
    if (popup && popup.id !== this.lastRewardId) {
      this.lastRewardId = popup.id;
      this.playSfx(popup.tone === 'smash' ? 'rewardSmash' : 'rewardMiss', 0.42);
    }
  }

  dispose(): void {
    this.pauseLoops();
    this.bgm = null;
    this.engine = null;
    this.siren = null;
    this.pools.clear();
  }
}
