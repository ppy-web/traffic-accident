import type { SimReadonlyState, MergedImpact } from '../../core/Simulation';
import { nextExit } from '../../core/world/StageTimeline';
import { BgmEngine } from './BgmEngine';

interface Voice {
  gain: GainNode;
  pan: StereoPannerNode;
  filter: BiquadFilterNode;
  source: AudioBufferSourceNode;
}

/** 驾驶声与本站提供的短音效共用总线。持续音复用声道，碰撞与警示仅在正式驾驶/练习的事件边沿播放。 */
export class AudioEngine {
  private ctx?: AudioContext;
  private bus?: GainNode;
  private itemBus?: GainNode;
  private running?: GainNode;
  private noise?: AudioBuffer;
  private motor: { osc: OscillatorNode; gain: GainNode }[] = [];
  private tyre?: Voice;
  private wind?: Voice;
  private passing: Voice[] = [];
  private siren?: { osc1: OscillatorNode; osc2: OscillatorNode; filter: BiquadFilterNode; gain: GainNode };
  private playerHorn?: { osc1: OscillatorNode; osc2: OscillatorNode; filter: BiquadFilterNode; gain: GainNode };
  private readonly bgm = new BgmEngine();
  private readonly cues = new Map<string, AudioBuffer>();
  private readonly loadedLangs = new Set<'zh' | 'en'>();
  private readonly playing = new Set<AudioBufferSourceNode>();
  private readonly itemPlaying = new Set<AudioBufferSourceNode>();
  private voiceNode?: AudioBufferSourceNode;
  private lastShot = 0;
  private lastItemTotal = 0;
  private lastPickupVoiceAt = -Infinity;
  private lastWrongWayVoiceAt = -Infinity;
  private lastMaxSpeedVoiceAt = -Infinity;
  private endlessSpoken = false;
  private readonly warnedIds = new Set<string>();
  private lastRewardId = 0;
  private lastExplosionId = 0;
  private played = 0;
  private muted = true;
  private bgmEnabled = true;
  private itemSfxEnabled = true;
  private prevBrakeFailed = false;
  private lastBrakeAlarmAt = -Infinity;
  private prevPunctured = false;
  private prevBlowout = false;
  private prevSkidding = false;
  private lastHornAt = -Infinity;
  private prevPlayerHorn = false;
  private hornHoldUntil = -Infinity;
  private lastSlapAt = -Infinity;

  get isBgmEnabled(): boolean {
    return this.bgmEnabled;
  }

  get isItemSfxEnabled(): boolean {
    return this.itemSfxEnabled;
  }

  setBgmEnabled(enabled: boolean): void {
    this.bgmEnabled = enabled;
    this.bgm.setEnabled(enabled);
  }

  setItemSfxEnabled(enabled: boolean): void {
    this.itemSfxEnabled = enabled;
    if (this.ctx && this.itemBus) {
      this.itemBus.gain.setTargetAtTime(enabled ? 1 : 0, this.ctx.currentTime, 0.02);
    }
    if (!enabled) this.stopItemCues();
  }

  setBgmContext(opts: { ducked?: boolean; speedKmh?: number }): void {
    this.bgm.setState(opts);
  }

  unlock(): void {
    try {
      if (!this.ctx) this.build(new AudioContext());
      void this.ctx?.resume().catch(() => {});
      this.bgm.setEnabled(this.bgmEnabled);
    } catch {
      // 禁止自动播放、静音环境或不支持 Web Audio 时保留所有视觉反馈。
      this.ctx = undefined;
    }
  }

  reset(): void {
    this.stopCues();
    this.lastShot = 0;
    this.lastItemTotal = 0;
    this.lastPickupVoiceAt = -Infinity;
    this.lastWrongWayVoiceAt = -Infinity;
    this.lastMaxSpeedVoiceAt = -Infinity;
    this.endlessSpoken = false;
    this.warnedIds.clear();
    this.lastRewardId = 0;
    this.lastExplosionId = 0;
    this.played = 0;
    this.prevBrakeFailed = false;
    this.lastBrakeAlarmAt = -Infinity;
    this.prevPunctured = false;
    this.prevBlowout = false;
    this.prevSkidding = false;
    this.lastHornAt = -Infinity;
    this.prevPlayerHorn = false;
    this.hornHoldUntil = -Infinity;
    this.lastSlapAt = -Infinity;
    this.mute();
  }

  private cue(name: string, volume = 1, isItem = false): void {
    if (isItem && !this.itemSfxEnabled) return;
    const ctx = this.ctx;
    const targetBus = isItem ? (this.itemBus ?? this.bus) : this.bus;
    const buffer = this.cues.get(name);
    if (!ctx || !targetBus || !buffer) return;
    const node = ctx.createBufferSource();
    const gain = ctx.createGain();
    gain.gain.value = volume;
    node.buffer = buffer;
    node.connect(gain).connect(targetBus);
    this.playing.add(node);
    if (isItem) this.itemPlaying.add(node);
    node.onended = () => {
      this.playing.delete(node);
      this.itemPlaying.delete(node);
    };
    node.start();
  }

  cheer(): void { this.cue('cheer', 0.82); }

  private speak(key: string, volume = 0.95, isItem = false): void {
    if (isItem && !this.itemSfxEnabled) return;
    const lang = document.documentElement.lang === 'en' ? 'en' : 'zh';
    this.ensureLocale(lang);
    const targetBus = isItem ? (this.itemBus ?? this.bus) : this.bus;
    const buffer = this.cues.get(`${key}-${lang}`);
    if (!this.ctx || !targetBus || !buffer) return;
    if (this.voiceNode) {
      try { this.voiceNode.stop(); } catch { /* 已结束 */ }
      this.playing.delete(this.voiceNode);
      this.itemPlaying.delete(this.voiceNode);
      this.voiceNode = undefined;
    }
    const node = this.ctx.createBufferSource();
    const gain = this.ctx.createGain();
    gain.gain.value = volume;
    node.buffer = buffer;
    node.connect(gain).connect(targetBus);
    this.voiceNode = node;
    this.playing.add(node);
    if (isItem) this.itemPlaying.add(node);
    node.onended = () => {
      this.playing.delete(node);
      this.itemPlaying.delete(node);
      if (this.voiceNode === node) this.voiceNode = undefined;
    };
    node.start();
  }

  private playMissileLaunch(): void {
    if (!this.itemSfxEnabled || !this.ctx || !this.itemBus) return;
    const t = this.ctx.currentTime;
    const whoosh = this.makeNoise(this.itemBus, 'bandpass', 1100, false);
    whoosh.filter.frequency.exponentialRampToValueAtTime(280, t + 0.55);
    whoosh.gain.gain.setValueAtTime(0.58, t);
    whoosh.gain.gain.exponentialRampToValueAtTime(0.001, t + 0.58);
    whoosh.source.stop(t + 0.62);
    this.pulse(0, 260, 48, 0.52, 0.32, 0, this.itemBus);
  }

  private playEmpBlast(): void {
    if (!this.itemSfxEnabled || !this.ctx || !this.itemBus) return;
    const t = this.ctx.currentTime;
    const zap = this.makeNoise(this.itemBus, 'highpass', 1400, false);
    zap.gain.gain.setValueAtTime(0.36, t);
    zap.gain.gain.exponentialRampToValueAtTime(0.001, t + 0.65);
    zap.source.stop(t + 0.68);
    this.pulse(0, 420, 32, 0.72, 0.65, 0, this.itemBus);
    this.pulse(0, 1280, 160, 0.28, 0.42, 0.03, this.itemBus);
  }

  private stopItemCues(): void {
    for (const node of this.itemPlaying) {
      try { node.stop(); } catch { /* 已结束 */ }
      this.playing.delete(node);
      if (this.voiceNode === node) this.voiceNode = undefined;
    }
    this.itemPlaying.clear();
  }

  stopCues(): void {
    for (const node of this.playing) {
      try { node.stop(); } catch { /* 已结束 */ }
    }
    this.playing.clear();
    this.itemPlaying.clear();
    this.voiceNode = undefined;
  }

  private judgeSounds(state: SimReadonlyState): void {
    const t = state.simTime;
    const exit = nextExit(state.distanceMeters);
    if (exit && exit - state.distanceMeters <= 500 && !this.warnedIds.has('exit' + exit)) {
      this.warnedIds.add('exit' + exit);
      const lang = document.documentElement.lang === 'en' ? 'en' : 'zh';
      this.ensureLocale(lang);
      this.cue(`exit-${lang}`);
    }
    if (state.distanceMeters >= 30000 && !this.endlessSpoken) {
      this.endlessSpoken = true;
      this.speak('voice-endless');
    }
    const p = state.combat?.pursuit;
    if (p) {
      if (p.end === null && !this.warnedIds.has('wanted-' + p.id)) {
        this.warnedIds.add('wanted-' + p.id);
        this.speak('voice-wanted');
      } else if (p.status === 'capture' && !this.warnedIds.has(p.id)) {
        this.warnedIds.add(p.id);
        this.cue('capture', 0.82);
        this.speak('voice-captured');
      } else if (p.status === 'escaped' && !this.warnedIds.has('esc-' + p.id)) {
        this.warnedIds.add('esc-' + p.id);
        this.speak('voice-escaped');
      }
    }
    const total = (state.combat?.slots ?? []).reduce((sum, s) => sum + (s?.count ?? 0), 0);
    if (total > this.lastItemTotal && t - this.lastPickupVoiceAt >= 6) {
      this.lastPickupVoiceAt = t;
      if (this.itemSfxEnabled) this.speak('voice-pickup', 0.95, true);
    }
    this.lastItemTotal = total;
    for (const shot of state.combat?.projectiles ?? []) {
      if (this.lastShot < shot.id) {
        this.lastShot = shot.id;
        if (!this.itemSfxEnabled) continue;
        if (shot.kind === 'frog') this.cue('frog', 0.35, true);
        else if (shot.kind === 'emp') this.playEmpBlast();
        else this.playMissileLaunch();
      }
    }
  }

  pause(): void {
    this.stopCues();
    this.mute();
    this.bgm.setState({ ducked: true });
  }

  suspend(): void {
    this.mute();
    this.bgm.setEnabled(false);
    void this.ctx?.suspend().catch(() => {});
  }

  private mute(): void {
    if (this.ctx && this.running) {
      this.running.gain.setTargetAtTime(0, this.ctx.currentTime, 0.045);
      if (this.siren) this.siren.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.03);
      if (this.playerHorn) this.playerHorn.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.02);
    }
    this.muted = true;
  }

  private loadCue(ctx: AudioContext, name: string): void {
    void fetch('./assets/audio/' + name + '.mp3').then(r => r.arrayBuffer())
      .then(bytes => ctx.decodeAudioData(bytes))
      .then(buffer => this.cues.set(name, buffer)).catch(() => {});
  }

  /** 按当前语言懒加载对应语音包，避免首屏同时下载并解码中英文两套音频。 */
  ensureLocale(lang?: 'zh' | 'en'): void {
    if (!this.ctx) return;
    const target = lang ?? (document.documentElement.lang === 'en' ? 'en' : 'zh');
    if (this.loadedLangs.has(target)) return;
    this.loadedLangs.add(target);
    const localized = [
      'exit', 'voice-wanted', 'voice-captured', 'voice-escaped', 'voice-pickup',
      'voice-endless', 'voice-wrongway', 'voice-brakefail', 'voice-blowout', 'voice-maxspeed',
    ];
    for (const key of localized) this.loadCue(this.ctx, `${key}-${target}`);
  }

  private build(ctx: AudioContext): void {
    this.ctx = ctx;
    // 异步解码可选音效，网络或解码失败时保留 HUD，不能阻塞接管。
    for (const name of ['frog', 'cheer', 'capture']) this.loadCue(ctx, name);
    this.ensureLocale();
    this.bus = ctx.createGain();
    this.bus.gain.value = 0.46;
    const compressor = ctx.createDynamicsCompressor();
    this.bus.connect(compressor).connect(ctx.destination);
    this.itemBus = ctx.createGain();
    this.itemBus.gain.value = this.itemSfxEnabled ? 1 : 0;
    this.itemBus.connect(this.bus);
    this.running = ctx.createGain();
    this.running.gain.value = 0;
    this.running.connect(this.bus);
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    for (let i = 0; i < 3; i++) {
      const osc = ctx.createOscillator();
      osc.type = i === 0 ? 'triangle' : 'sine';
      const gain = ctx.createGain();
      gain.gain.value = 0;
      osc.connect(gain).connect(this.running);
      this.motor.push({ osc, gain });
      osc.start();
    }
    this.wind = this.makeNoise(this.running, 'lowpass', 410);
    this.tyre = this.makeNoise(this.running, 'bandpass', 1200);
    for (let i = 0; i < 4; i++) this.passing.push(this.makeNoise(this.running, 'bandpass', 260));
    // 警笛持续声道（供巡逻警车通缉/逮捕警报与玩家警车专属警笛开关共用，暂停/结束时随 running 静音）
    const sirenFilter = ctx.createBiquadFilter();
    sirenFilter.type = 'lowpass';
    sirenFilter.frequency.value = 1850;
    sirenFilter.Q.value = 2.0;
    const sirenGain = ctx.createGain();
    sirenGain.gain.value = 0;
    sirenFilter.connect(sirenGain).connect(this.running);
    const osc1 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.value = 680;
    osc1.connect(sirenFilter);
    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.value = 684;
    const osc2Gain = ctx.createGain();
    osc2Gain.gain.value = 0.45;
    osc2.connect(osc2Gain).connect(sirenFilter);
    osc1.start();
    osc2.start();
    this.siren = { osc1, osc2, filter: sirenFilter, gain: sirenGain };
    // 玩家主动按喇叭持续双音声道（随车型微调音高，挂在 running 下确保暂停/结束自动静音）
    const hornFilter = ctx.createBiquadFilter();
    hornFilter.type = 'lowpass';
    hornFilter.frequency.value = 1950;
    hornFilter.Q.value = 1.6;
    const hornGain = ctx.createGain();
    hornGain.gain.value = 0;
    hornFilter.connect(hornGain).connect(this.running);
    const hornOsc1 = ctx.createOscillator();
    hornOsc1.type = 'sawtooth';
    hornOsc1.frequency.value = 400;
    hornOsc1.connect(hornFilter);
    const hornOsc2 = ctx.createOscillator();
    hornOsc2.type = 'sawtooth';
    hornOsc2.frequency.value = 500;
    const hornOsc2Gain = ctx.createGain();
    hornOsc2Gain.gain.value = 0.85;
    hornOsc2.connect(hornOsc2Gain).connect(hornFilter);
    hornOsc1.start();
    hornOsc2.start();
    this.playerHorn = { osc1: hornOsc1, osc2: hornOsc2, filter: hornFilter, gain: hornGain };
    this.bgm.attach(ctx, this.bus, this.noise);
    this.bgm.setEnabled(this.bgmEnabled);
  }

  private makeNoise(bus: AudioNode, type: BiquadFilterType, frequency: number, loop = true): Voice {
    const c = this.ctx!;
    const source = c.createBufferSource();
    source.buffer = this.noise!;
    source.loop = loop;
    const filter = c.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    const gain = c.createGain();
    gain.gain.value = 0;
    const pan = c.createStereoPanner();
    source.connect(filter).connect(gain).connect(pan).connect(bus);
    source.start(0, Math.random() * 0.8);
    return { source, filter, gain, pan };
  }

  private pulse(
    pan: number,
    hz: number,
    endHz: number,
    volume: number,
    length: number,
    delay = 0,
    targetBus: AudioNode = this.bus!,
  ): void {
    const c = this.ctx!;
    const start = c.currentTime + delay;
    const o = c.createOscillator();
    const g = c.createGain();
    const p = c.createStereoPanner();
    o.frequency.setValueAtTime(hz, start);
    o.frequency.exponentialRampToValueAtTime(endHz,start + length);
    g.gain.setValueAtTime(0.001, start);
    g.gain.linearRampToValueAtTime(volume,start + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001,start + length);
    p.pan.value = pan;
    o.connect(g).connect(p).connect(targetBus);
    o.start(start);
    o.stop(start + length);
  }

  private impact(hit: MergedImpact): void {
    const pan = hit.region === 'left' ? -0.87 : hit.region === 'right' ? 0.87 : 0;
    const strength = Math.min(1, hit.peakImpulse / 14500);
    const c = this.ctx!;
    const t = c.currentTime;
    const crash = this.makeNoise(this.bus!, 'lowpass', hit.kind === 'debris' ? 850 : 1950, false);
    crash.pan.pan.value = pan;
    crash.gain.gain.setValueAtTime(0.4 + 1.6 * strength, t);
    crash.gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22 + strength * 0.5);
    crash.source.stop(t + 0.8);
    this.pulse(pan, hit.region === 'rear' ? 102 : 152, 34, 0.33 + strength, 0.33);
    if (hit.appliedDamage >= 22) {
      const glass = this.makeNoise(this.bus!, 'highpass', 4800, false);
      glass.pan.pan.value = pan;
      glass.gain.gain.setValueAtTime(0.3,t + 0.04);
      glass.gain.gain.exponentialRampToValueAtTime(0.001, t + 0.68);
      glass.source.stop(t + 0.7);
      for (let i = 0; i < 9; i++) {
        const pitch = 2300 + (i * 1193) % 4400;
        this.pulse(pan, pitch, pitch * 0.92, 0.07, 0.15, 0.03 + i * 0.03);
      }
    }
  }

  /** 独立立体声爆炸轰鸣（当场爆或飞行途中二次爆炸均实时触发） */
  private playExplosion(pan: number, scale: number, fromItem = false): void {
    const targetBus = fromItem ? (this.itemBus ?? this.bus!) : this.bus!;
    const c = this.ctx!;
    const t = c.currentTime;
    const gainScale = Math.min(1.25, 0.75 + scale * 0.28);
    // 低频爆轰冲击波
    const boom = this.makeNoise(targetBus, 'lowpass', 460, false);
    boom.pan.pan.value = pan;
    boom.gain.gain.setValueAtTime(0.85 * gainScale, t);
    boom.gain.gain.exponentialRampToValueAtTime(0.001, t + 0.68);
    boom.source.stop(t + 0.74);
    // 中高频火焰爆裂噼啪
    const crackle = this.makeNoise(targetBus, 'bandpass', 1750, false);
    crackle.pan.pan.value = pan;
    crackle.gain.gain.setValueAtTime(0.42 * gainScale, t + 0.02);
    crackle.gain.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
    crackle.source.stop(t + 0.46);
    // 深沉低音震动下潜
    this.pulse(pan, 148, 24, 0.65 * gainScale, 0.46, 0, targetBus);
    this.pulse(pan, 280, 58, 0.28 * gainScale, 0.22, 0.02, targetBus);
  }

  /** E 尊界 V800 断刹瞬间机械崩断 + 驾驶舱双音警报 */
  private playBrakeSnapAlarm(): void {
    const c = this.ctx!;
    const t = c.currentTime;
    const snap = this.makeNoise(this.bus!, 'bandpass', 2400, false);
    snap.gain.gain.setValueAtTime(0.45, t);
    snap.gain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    snap.source.stop(t + 0.16);
    this.pulse(0, 320, 75, 0.34, 0.16);
    this.playBrakeBeep();
  }

  /** E 尊界 V800 断刹周期性仪表盘声音报警 */
  private playBrakeBeep(): void {
    this.pulse(0, 1280, 1260, 0.17, 0.12);
    this.pulse(0, 960, 940, 0.17, 0.14, 0.15);
    this.pulse(0, 1280, 1260, 0.15, 0.12, 0.32);
  }

  /** D 压到钉子泄气嘶嘶声 */
  private playNailHiss(): void {
    const c = this.ctx!;
    const t = c.currentTime;
    const hiss = this.makeNoise(this.bus!, 'highpass', 3400, false);
    hiss.gain.gain.setValueAtTime(0.24, t);
    hiss.gain.gain.exponentialRampToValueAtTime(0.001, t + 0.65);
    hiss.source.stop(t + 0.7);
    this.pulse(0, 760, 420, 0.14, 0.16);
  }

  /** D 延时爆胎瞬间剧烈爆响 */
  private playTireBlowout(side: -1 | 1): void {
    const c = this.ctx!;
    const t = c.currentTime;
    const pan = side * 0.65;
    const bang = this.makeNoise(this.bus!, 'lowpass', 950, false);
    bang.pan.pan.value = pan;
    bang.gain.gain.setValueAtTime(0.88, t);
    bang.gain.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
    bang.source.stop(t + 0.42);
    this.pulse(pan, 195, 36, 0.68, 0.34);
    // 瘪胎连拍几下提醒
    this.pulse(pan, 118, 52, 0.24, 0.12, 0.22);
    this.pulse(pan, 114, 48, 0.22, 0.12, 0.42);
  }

  /** K 压上香蕉皮 / 积水 / 积雪的侧滑音效 */
  private playSkidCue(kind?: 'banana' | 'puddle' | 'snow'): void {
    const c = this.ctx!;
    const t = c.currentTime;
    if (kind === 'banana') {
      // 滑稽下滑哨音 + 轮胎啸叫
      this.pulse(0, 920, 310, 0.2, 0.26);
      this.pulse(0, 1480, 680, 0.12, 0.22, 0.08);
    } else if (kind === 'puddle') {
      // 车轮劈开深水的哗啦水花声
      const splash = this.makeNoise(this.bus!, 'bandpass', 1600, false);
      splash.gain.gain.setValueAtTime(0.42, t);
      splash.gain.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
      splash.source.stop(t + 0.6);
    }
    const screech = this.makeNoise(this.bus!, 'bandpass', kind === 'snow' ? 2200 : 2850, false);
    screech.filter.Q.value = 3.5;
    screech.gain.gain.setValueAtTime(0.28, t + 0.04);
    screech.gain.gain.exponentialRampToValueAtTime(0.001, t + 0.72);
    screech.source.stop(t + 0.78);
  }

  /** J 后方失控大货车双音气喇叭（低沉浑厚 185 Hz + 233 Hz 小三度共鸣） */
  private playTruckAirHorn(pan: number, distance: number): void {
    const c = this.ctx!;
    const t = c.currentTime;
    const prox = Math.max(0.22, Math.min(1, 1.15 - distance / 135));
    const dur = 0.72;
    const filter = c.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 980;
    const gain = c.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.26 * prox, t + 0.045);
    gain.gain.setValueAtTime(0.24 * prox, t + dur - 0.08);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    const p = c.createStereoPanner();
    p.pan.value = Math.max(-0.85, Math.min(0.85, pan));
    filter.connect(gain).connect(p).connect(this.bus!);
    for (const hz of [185, 233]) {
      const osc = c.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(hz, t);
      osc.connect(filter);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    }
  }

  /** 拍方向盘瞬间的手掌闷响（搭配双音汽车喇叭一起触发） */
  private playHornSlap(): void {
    const c = this.ctx;
    if (!c || !this.bus) return;
    const t = c.currentTime;
    const thump = this.makeNoise(this.bus, 'bandpass', 340, false);
    thump.filter.Q.value = 1.4;
    thump.gain.gain.setValueAtTime(0.32, t);
    thump.gain.gain.exponentialRampToValueAtTime(0.001, t + 0.075);
    thump.source.stop(t + 0.09);
    this.pulse(0, 128, 52, 0.28, 0.085);
  }

  update(state: SimReadonlyState, warning: boolean, throttle: number, playerSiren = false, playerHorn = false): void {
    const c = this.ctx;
    if (!c || c.state !== 'running' || state.demo || state.replay) return;
    while (this.played < state.impacts.length) this.impact(state.impacts[this.played++]!);
    if (state.result || state.timeScale === 0) {
      if (!this.muted) this.mute();
      return;
    }
    this.bgm.setState({ ducked: false, speedKmh: state.pose.speedKmh });
    const t = c.currentTime;
    const smooth = (param: AudioParam, value: number) => param.setTargetAtTime(value, t, 0.075);
    if (this.muted) {
      smooth(this.running!.gain, 1);
      this.muted = false;
    }
    if (state.mode === 'arcade') this.judgeSounds(state);
    const speed = state.pose.speedKmh;
    const load = Math.min(1.6, speed / 130);
    const highLoad = Math.max(0, Math.min(1, (speed - 120) / 129));
    const rate = Math.max(0.48, Math.sqrt(state.timeScale));
    const gear = 1 + [38, 76, 118, 162, 208].filter(limit => speed > limit).length;
    const pitch = (30 + speed * 2.05 / (0.65 + gear * 0.58) + 10 * throttle + highLoad * 18) * rate;
    this.motor.forEach(({ osc, gain }, i) => {
      smooth(osc.frequency, pitch * (i + 1) + i * 0.45);
      smooth(gain.gain, (0.032 + Math.min(1, load) * 0.016 + highLoad * 0.009 + throttle * 0.038) / (i + 1));
    });
    smooth(this.wind!.gain.gain, Math.min(0.68, load * load * 0.34 + highLoad * 0.22));
    smooth(this.wind!.filter.frequency, (300 + 620 * Math.min(1.5, load) + highLoad * 420) * rate);
    smooth(this.tyre!.gain.gain, Math.min(1.2, load) * (state.pose.braking ? 0.36 : 0.18));
    smooth(this.tyre!.filter.frequency, (720 + Math.min(1.5, load) * 760) * rate);

    const s = state.originOffsetZ - state.pose.position.z;
    const { x, y, z, w } = state.pose.rotation;
    const rightX = 1 - 2 * (y*y + z*z);
    const rightS = 2 * (w*y - x*z);
    const near = state.traffic.filter(car => Math.abs(car.s - s) < 58)
      .sort((a,b) => Math.abs(a.s - s) - Math.abs(b.s - s));
    this.passing.forEach((voice,i) => {
      const car = near[i];
      if (!car) { smooth(voice.gain.gain, 0); return; }
      const dx = car.x - state.pose.position.x;
      const ds = car.s - s;
      const distance = Math.hypot(dx,ds);
      // 车头调转后按道路坐标计算接近速度，左右声道随驾驶位一起转向。
      const trafficSpeed = car.wrongWay || car.reversing ? -car.speed : car.direction * car.speed;
      const closing = Math.sign(ds) * (-state.pose.linearVelocity.z - trafficSpeed);
      smooth(voice.pan.pan, (rightX * dx + rightS * ds) / (distance + 0.5));
      smooth(voice.gain.gain, Math.min(0.5, (car.truck ? 4.5 : 3.2) / (3 + distance) * (1 - distance / 70)));
      smooth(voice.filter.frequency, (car.truck ? 220 : 420) * (1 + closing / 170) * rate);
      smooth(voice.source.playbackRate, (1 + closing / 340) * rate);
    });
    // 同步处理全部并发活跃险情（支持 L 多重险情叠加提示）
    const activeList = state.activeIncidents.length
      ? state.activeIncidents
      : (state.incident?.outcome === 'active' ? [state.incident] : []);
    for (const inc of activeList) {
      if (this.warnedIds.has(inc.id)) continue;
      this.warnedIds.add(inc.id);
      if (warning) {
        const pan = inc.direction === 'left' ? -0.75 : inc.direction === 'right' ? 0.75 : 0;
        if (inc.type === 'wrongWay' || inc.type === 'rearTruck') {
          this.pulse(pan, 1180, 960, 0.22, 0.14);
          this.pulse(pan, 1340, 1120, 0.22, 0.14, 0.14);
          this.pulse(pan, 1480, 1240, 0.20, 0.16, 0.28);
        } else if (inc.type === 'nailBlowout' || inc.type === 'slipperySkid') {
          this.pulse(0, 1020, 820, 0.2, 0.13);
          this.pulse(0, 1240, 1020, 0.18, 0.15, 0.14);
        } else {
          this.pulse(pan, 910, 850, 0.19, 0.16);
          this.pulse(pan, 1050, 980, 0.15, 0.14, 0.15);
        }
      }
    }

    // 警笛驱动：撞飞警车追捕（急促高频）> 剐蹭通缉（告警长鸣）> 玩家警车专属警笛开关
    if (this.siren) {
      const alert = state.policeAlert;
      const arrestSiren = alert.status === 'arresting' || alert.status === 'arrested';
      const wantedSiren = alert.status === 'wanted';
      const ownSiren = playerSiren && state.vehicle === 'police';
      if (arrestSiren) {
        const cycle = 0.5 - 0.5 * Math.cos(t * Math.PI * 3.8);
        const hz = 690 + cycle * 790;
        this.siren.osc1.frequency.setTargetAtTime(hz, t, 0.02);
        this.siren.osc2.frequency.setTargetAtTime(hz * 1.006, t, 0.02);
        this.siren.filter.frequency.setTargetAtTime(1500 + hz * 0.65, t, 0.03);
        this.siren.gain.gain.setTargetAtTime(0.16, t, 0.04);
      } else if (wantedSiren) {
        const cycle = 0.5 - 0.5 * Math.cos(t * Math.PI * 2.3);
        const hz = 650 + cycle * 710;
        const fade = Math.min(1, alert.remaining / 0.45);
        this.siren.osc1.frequency.setTargetAtTime(hz, t, 0.025);
        this.siren.osc2.frequency.setTargetAtTime(hz * 1.006, t, 0.025);
        this.siren.filter.frequency.setTargetAtTime(1400 + hz * 0.6, t, 0.03);
        this.siren.gain.gain.setTargetAtTime(0.13 * fade, t, 0.04);
      } else if (ownSiren) {
        const cycle = 0.5 - 0.5 * Math.cos(t * Math.PI * 2.4);
        const hz = 640 + cycle * 700;
        this.siren.osc1.frequency.setTargetAtTime(hz, t, 0.025);
        this.siren.osc2.frequency.setTargetAtTime(hz * 1.005, t, 0.025);
        this.siren.filter.frequency.setTargetAtTime(1380 + hz * 0.6, t, 0.03);
        this.siren.gain.gain.setTargetAtTime(0.105, t, 0.045);
      } else {
        this.siren.gain.gain.setTargetAtTime(0, t, 0.045);
      }
    }

    // 玩家按喇叭（不同车型拥有专属双音和谐音高，按下瞬间触发手掌拍盘闷响并保底短促鸣笛）
    if (playerHorn && !this.prevPlayerHorn) {
      this.hornHoldUntil = Math.max(this.hornHoldUntil, t + 0.16);
      if (t - this.lastSlapAt >= 0.09) {
        this.lastSlapAt = t;
        this.playHornSlap();
      }
    }
    this.prevPlayerHorn = playerHorn;
    if (this.playerHorn) {
      const hornActive = playerHorn || t < this.hornHoldUntil;
      if (hornActive) {
        const [f1, f2] = state.vehicle === 'su7'
          ? [440, 554]
          : state.vehicle === 'v800'
            ? [311, 392]
            : state.vehicle === 'police'
              ? [370, 466]
              : [400, 500];
        this.playerHorn.osc1.frequency.setTargetAtTime(f1, t, 0.01);
        this.playerHorn.osc2.frequency.setTargetAtTime(f2, t, 0.01);
        this.playerHorn.gain.gain.setTargetAtTime(0.21, t, 0.012);
      } else {
        this.playerHorn.gain.gain.setTargetAtTime(0, t, 0.032);
      }
    }

    // J 险情：后方大货车失控逼近期间持续循环拉响重型气喇叭
    const honker = state.traffic.find(car => car.honking && !car.smashed);
    if (honker && t - this.lastHornAt >= 0.96) {
      this.lastHornAt = t;
      const dx = honker.x - state.pose.position.x;
      const ds = honker.s - s;
      const dist = Math.hypot(dx, ds);
      const pan = (rightX * dx + rightS * ds) / (dist + 0.5);
      this.playTruckAirHorn(pan, dist);
    }

    if (state.wrongWayMeters >= 15 && t - this.lastWrongWayVoiceAt >= 8) {
      this.lastWrongWayVoiceAt = t;
      this.speak('voice-wrongway');
    }
    // E 尊界 V800 断刹彩蛋声音报警：断裂瞬间崩断声 + 语音警告 + 周期性座舱报警音
    const brakeFailed = !!state.pose.brakeFailed;
    if (brakeFailed && !this.prevBrakeFailed) {
      this.playBrakeSnapAlarm();
      this.speak('voice-brakefail');
      this.lastBrakeAlarmAt = t;
    } else if (brakeFailed && speed > 18 && t - this.lastBrakeAlarmAt >= 2.2) {
      this.playBrakeBeep();
      this.lastBrakeAlarmAt = t;
    }
    this.prevBrakeFailed = brakeFailed;

    // D 险情：压中钉子泄气声 -> 延时爆胎爆响 + 语音警告
    const punctured = !!state.pose.nailPunctured;
    if (punctured && !this.prevPunctured) this.playNailHiss();
    this.prevPunctured = punctured;

    const blowout = !!state.pose.tireBlowout;
    if (blowout && !this.prevBlowout) {
      this.playTireBlowout(state.pose.blowoutSide ?? 1);
      this.speak('voice-blowout');
    }
    this.prevBlowout = blowout;

    // K 险情：压中香蕉皮 / 积水 / 积雪侧滑音效
    const skidding = !!state.pose.skidding;
    if (skidding && !this.prevSkidding) this.playSkidCue(state.pose.skidKind);
    this.prevSkidding = skidding;

    // 空中延时爆炸或当场爆炸的独立立体声轰鸣音效
    const exp = state.lastExplosion;
    if (exp && exp.id !== this.lastExplosionId) {
      this.lastExplosionId = exp.id;
      if (!(exp.fromItem && !this.itemSfxEnabled)) {
        const dx = exp.x - state.pose.position.x;
        const pan = Math.max(-0.85, Math.min(0.85, dx / 8));
        this.playExplosion(pan, exp.scale, !!exp.fromItem);
      }
    }

    // 地平线式正向奖励音效（清脆弹飞 / 擦肩超车 / 极速突破）
    const popup = state.arcade.popup;
    if (popup && popup.id !== this.lastRewardId) {
      this.lastRewardId = popup.id;
      if (popup.fromItem && !this.itemSfxEnabled) return;
      const rewardBus = popup.fromItem ? (this.itemBus ?? this.bus!) : this.bus!;
      const comboLift = 1 + (popup.combo - 1) * 0.08;
      if (popup.tone === 'smash') {
        // 清脆撞飞弹射音 + 欢快凯旋三和弦（若触发爆炸则会同步叠加上方的轰鸣音效）
        const thwack = this.makeNoise(rewardBus, 'bandpass', 1050, false);
        thwack.gain.gain.setValueAtTime(0.45, t);
        thwack.gain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
        thwack.source.stop(t + 0.2);
        this.pulse(0, 210, 74, 0.36, 0.14, 0, rewardBus);
        this.pulse(0, 523 * comboLift, 587 * comboLift, 0.16, 0.13, 0.04, rewardBus);
        this.pulse(0, 659 * comboLift, 784 * comboLift, 0.17, 0.15, 0.11, rewardBus);
        this.pulse(0, 1046 * comboLift, 1175 * comboLift, 0.16, 0.24, 0.18, rewardBus);
      } else if (popup.tone === 'nearMiss') {
        // 擦肩超车清脆两连音
        this.pulse(0, 660 * comboLift, 880 * comboLift, 0.13, 0.11);
        this.pulse(0, 990 * comboLift, 1174 * comboLift, 0.12, 0.14, 0.07);
      } else {
        // 极速突破 / 完美避险提示音
        if (popup.key === 'bonusMaxSpeed' && t - this.lastMaxSpeedVoiceAt >= 15) {
          this.lastMaxSpeedVoiceAt = t;
          this.speak('voice-maxspeed');
        }
        this.pulse(0, 587 * comboLift, 880 * comboLift, 0.14, 0.16);
      }
    }
  }
}
