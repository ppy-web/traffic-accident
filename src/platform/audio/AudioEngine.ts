import type { SimReadonlyState, MergedImpact } from '../../core/Simulation';
import type { ItemKind } from '../../core/combat/ItemSystem';
import { weatherAt } from '../../core/world/WeatherTimeline';
import { tunnelCoverAt } from '../../core/world/BiomeTimeline';
import { nextExit } from '../../core/world/StageTimeline';
import { BgmEngine } from './BgmEngine';
import { loadAudio } from './loadAudio';
import type { GarageCue } from '../../app/VehicleCare';
import { laughs, type FrogPoke } from '../../app/FrogPoke';
import { HORN_IMPACT_SEC } from '../../app/DriverControls';

const YELLS = ['yell-1', 'yell-2', 'yell-3'] as const;
const EFFECTS = [
  ...YELLS,
  'engine', 'asphalt', 'dent', 'crash', 'metal', 'glass', 'blast', 'squeal', 'flyby',
  'airhorn', 'snap', 'blowout', 'splash', 'snow', 'slip', 'emp', 'rocket', 'capture', 'cheer', 'frog',
  'garage-step', 'garage-paint', 'garage-repair', 'garage-wash', 'garage-depart', 'garage-arrive',
] as const;

const SPEECH = [
  'exit', 'voice-wanted', 'voice-captured', 'voice-escaped', 'voice-pickup',
  'voice-endless', 'voice-wrongway', 'voice-brakefail', 'voice-blowout', 'voice-maxspeed',
] as const;

type Speech = typeof SPEECH[number];
type CueName = typeof EFFECTS[number] | `${Speech}-${'zh' | 'en'}`;
type CueGroup = 'item' | 'garage' | 'impact' | 'effect';

interface CueOptions {
  group?: CueGroup;
  pan?: number;
  rate?: number;
  offset?: number;
}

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
  private engine?: Voice;
  private road?: Voice;
  private tyre?: Voice;
  private braking = false;
  private lastSquealAt = -Infinity;
  private wind?: Voice;
  private rain?: Voice;
  private passing: Voice[] = [];
  private siren?: { osc1: OscillatorNode; osc2: OscillatorNode; filter: BiquadFilterNode; gain: GainNode };
  private playerHorn?: { osc1: OscillatorNode; osc2: OscillatorNode; filter: BiquadFilterNode; gain: GainNode };
  private readonly bgm = new BgmEngine();
  private readonly cues = new Map<CueName, AudioBuffer>();
  private readonly loadedLangs = new Set<'zh' | 'en'>();
  private readonly playing = new Map<AudioScheduledSourceNode, CueGroup>();
  private voiceNode?: AudioBufferSourceNode;
  private voicePriority = 0;
  private lastShot = 0;
  private lastItemTotal = 0;
  private lastPickupVoiceAt = -Infinity;
  private lastWrongWayVoiceAt = -Infinity;
  private lastMaxSpeedVoiceAt = -Infinity;
  private endlessSpoken = false;
  private readonly warnedIds = new Set<string>();
  private lastRewardId = 0;
  private lastExplosionId = 0;
  private lastRamId = 0;
  private nextYellAt = 0;
  private yellIndex = 0;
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
  private pendingGarage?: {name: CueName; started: number; poke?: FrogPoke};
  private readonly laughs = new Map<number, AudioBufferSourceNode>();
  private lastPit?: number;
  private lastSlot?: number;
  private inReverse = false;
  private slowing = false;

  get isBgmEnabled(): boolean {
    return this.bgmEnabled;
  }

  get isItemSfxEnabled(): boolean {
    return this.itemSfxEnabled;
  }

  get waitingForGesture(): boolean {
    return this.ctx?.state === 'suspended';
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
    if (!enabled) this.stopCues('items');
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

  reset(keepImpactTail = false): void {
    this.stopCues(keepImpactTail ? 'exceptImpacts' : 'all');
    this.lastShot = 0;
    this.lastItemTotal = 0;
    this.lastPickupVoiceAt = -Infinity;
    this.lastWrongWayVoiceAt = -Infinity;
    this.lastMaxSpeedVoiceAt = -Infinity;
    this.endlessSpoken = false;
    this.warnedIds.clear();
    this.lastRewardId = 0;
    this.lastExplosionId = 0;
    this.lastRamId = this.nextYellAt = this.yellIndex = 0;
    this.played = 0;
    this.braking = false;
    this.lastSquealAt = -Infinity;
    this.prevBrakeFailed = false;
    this.lastBrakeAlarmAt = -Infinity;
    this.prevPunctured = false;
    this.prevBlowout = false;
    this.prevSkidding = false;
    this.lastHornAt = -Infinity;
    this.prevPlayerHorn = false;
    this.hornHoldUntil = -Infinity;
    this.lastSlapAt = -Infinity;
    this.lastSlot = this.lastPit = undefined;
    this.inReverse = this.slowing = false;
    this.mute();
  }

  private cue(
    name: CueName, volume: number, { group = 'effect', pan = 0, rate = 1, offset = 0 }: CueOptions = {},
  ): AudioBufferSourceNode | undefined {
    const isItem = group === 'item' || group === 'garage';
    if (isItem && !this.itemSfxEnabled) return;
    const ctx = this.ctx;
    const bus = isItem ? this.itemBus : this.bus;
    const buffer = this.cues.get(name);
    if (!ctx || !bus || !buffer) return;
    const node = ctx.createBufferSource();
    const gain = ctx.createGain();
    node.buffer = buffer;
    node.playbackRate.value = rate;
    if (offset > 0) {
      gain.gain.setValueAtTime(0, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(volume, ctx.currentTime + 0.012);
    } else gain.gain.value = volume;
    node.connect(gain);
    if (pan) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      gain.connect(panner).connect(bus);
    } else gain.connect(bus);
    this.track(node, group);
    node.start(0, offset);
    return node;
  }

  cheer(): void { this.cue('cheer', 0.82); }

  garage(kind?: GarageCue, vehicle?: import('../../app/Garage').GarageModel): void {
    if (typeof kind !== 'object' || kind.starts.length === 1) this.stopCues('garage');
    if (!kind || !this.itemSfxEnabled) return;
    this.unlock();
    if (!this.ctx) return;
    if (kind === 'latch') {
      this.playGarageLatch(this.ctx);
      return;
    }
    if (kind === 'horn') {
      if (vehicle === 'lumin') this.doubleBeep(this.ctx, this.itemBus ?? this.ctx.destination);
      else this.playGarageHorn(this.ctx);
      return;
    }
    this.pendingGarage = typeof kind === 'object' ? {name:'frog', started:kind.hit, poke:kind}
      : {name:`garage-${kind}`, started:performance.now()};
    this.playPendingGarage();
  }

  private playGarageLatch(ctx: AudioContext): void {
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(165, t);
    osc.frequency.exponentialRampToValueAtTime(52, t + 0.085);
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.24, t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.095);
    osc.connect(gain);
    gain.connect(this.itemBus ?? ctx.destination);
    osc.start(t);
    osc.stop(t + 0.1);
  }

  /** 短按完整播放两声，长按在行驶中重复。音色与普通双音汽笛分开。 */
  private doubleBeep(ctx: AudioContext, output: AudioNode): void {
    for (const offset of [0, .145]) {
      const t = ctx.currentTime + offset;
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(895, t);
      osc.frequency.exponentialRampToValueAtTime(810, t + .095);
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(.29, t + .006);
      gain.gain.setValueAtTime(.25, t + .078);
      gain.gain.exponentialRampToValueAtTime(.001, t + .112);
      osc.connect(gain).connect(output);
      osc.start(t);
      osc.stop(t + .115);
    }
  }

  private playGarageHorn(ctx: AudioContext): void {
    const t = ctx.currentTime;
    for (const freq of [405, 508]) {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, t);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1650, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.14, t + 0.02);
      gain.gain.setValueAtTime(0.13, t + 0.24);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.itemBus ?? ctx.destination);
      osc.start(t);
      osc.stop(t + 0.35);
    }
  }

  private laugh(ctx: AudioContext, buffer: AudioBuffer, poke: FrogPoke): void {
    const now = performance.now();
    poke.starts.forEach((start, index) => {
      const clip = laughs[index]!;
      const full = index === 2;
      const end = full ? poke.until : start + clip.duration;
      if (end <= now) return;
      const until = ctx.currentTime + (end-now)/1000;
      const existing = this.laughs.get(index);
      if (existing) {
        // Web Audio 允许更新已排定的停止时间，连续戳时保留正在播的同一个声源。
        if (full) existing.stop(until);
        return;
      }
      const elapsed = Math.max(0,now-start) % clip.duration;
      const when = ctx.currentTime + Math.max(0,start-now)/1000;
      const gain = ctx.createGain();
      const level = full ? .76 : index === 0 ? .52 : .64;
      gain.gain.setValueAtTime(0,when);
      gain.gain.linearRampToValueAtTime(level,Math.min(when+.016,until));
      if (!full && until-when > .08) {
        gain.gain.setValueAtTime(level,until-.055);
        gain.gain.linearRampToValueAtTime(0,until);
      }
      const node = ctx.createBufferSource();
      node.buffer = buffer;
      node.loop = full;
      node.connect(gain).connect(this.itemBus!);
      this.track(node,'garage');
      this.laughs.set(index,node);
      node.start(when, (clip.offset+elapsed)/1000);
      node.stop(until);
    });
  }

  // 音频解码与浏览器播放许可可能先后到达，只补播当前动作的剩余部分。
  private playPendingGarage(): void {
    if (!this.pendingGarage || this.ctx?.state !== 'running') return;
    const {name,started,poke} = this.pendingGarage;
    const buffer = this.cues.get(name);
    if (!buffer) return;
    this.pendingGarage = undefined;
    if (poke) return this.laugh(this.ctx, buffer, poke);
    const offset = Math.max(0,performance.now()-started)/1000;
    if (offset < buffer.duration) this.cue(name, .92, {group:'garage',offset});
  }

  feedback(kind: 'click' | 'back' | 'recover' | 'empty'): void {
    if (this.ctx?.state !== 'running' || !this.itemBus || !this.itemSfxEnabled) return;
    if (kind === 'recover') {
      this.pulse(0, 96, 330, .12, .25, 0, this.itemBus);
      this.cue('snap', .25, {group:'item',rate:1.4});
    } else if (kind === 'empty') {
      this.pulse(0, 165, 78, .1, .105, 0, this.itemBus);
    } else {
      this.pulse(0, kind === 'back' ? 490 : 880, 260, .066, .058, 0, this.itemBus);
    }
  }

  private clearVoice(): void {
    this.voiceNode = undefined;
    this.voicePriority = 0;
    this.bgm.setSpeaking(false);
  }

  private speak(key: Speech): void {
    const isItem = key === 'voice-pickup';
    const priority = ['voice-blowout', 'voice-brakefail', 'voice-wrongway'].includes(key) ? 3
      : isItem || key === 'voice-maxspeed' ? 1 : 2;
    if (priority < this.voicePriority) return;
    const lang = document.documentElement.lang === 'en' ? 'en' : 'zh';
    this.ensureLocale(lang);
    // 英文出口录音比其余提示轻约 13 dB，开头有 780 ms 空白。
    const quietExit = key === 'exit' && lang === 'en';
    const node = this.cue(`${key}-${lang}`, quietExit ? 3.7 : 0.88, {
      group: isItem ? 'item' : 'effect',
      offset: quietExit ? 0.73 : 0.09,
    });
    if (!node) return;
    this.voiceNode?.stop();
    this.voiceNode = node;
    this.voicePriority = priority;
    this.bgm.setSpeaking(true);
  }

  private launch(kind: ItemKind): void {
    if (!this.itemSfxEnabled || !this.itemBus) return;
    if (kind === 'juggernaut') {
      this.pulse(0, 82, 196, 0.26, 0.47, 0, this.itemBus);
      this.pulse(0, 392, 784, 0.15, 0.56, 0.045, this.itemBus);
      this.pulse(0, 988, 1175, 0.11, 0.65, 0.11, this.itemBus);
      return;
    }
    if (kind === 'grapple-net') {
      this.cue('snap', 0.72, { group: 'item', rate: 1.52 });
      this.pulse(0, 155, 1040, 0.21, 0.29, 0, this.itemBus);
      return;
    }
    if (kind === 'oil-banana') {
      this.cue('slip', 0.84, { group: 'item', rate: 0.82 });
      this.pulse(0, 600, 160, 0.19, 0.33, 0, this.itemBus);
      return;
    }
    if (kind === 'frog') {
      this.cue('frog', 0.7, { group: 'item', rate: 0.98 + Math.random() * 0.07 });
      return;
    }
    const emp = kind === 'emp';
    this.cue(emp ? 'emp' : 'rocket', 0.91, { group: 'item', rate: 0.96 + Math.random() * 0.08 });
    this.pulse(0, emp ? 410 : 230, 46, 0.24, emp ? 0.41 : 0.25, 0, this.itemBus);
  }

  private track(node: AudioScheduledSourceNode, group: CueGroup): void {
    this.playing.set(node, group);
    node.onended = () => {
      this.playing.delete(node);
      if (group === 'garage') {
        for (const [index,source] of this.laughs) if (source === node) this.laughs.delete(index);
      }
      if (this.voiceNode === node) this.clearVoice();
    };
  }

  stopCues(which: 'all' | 'items' | 'garage' | 'exceptImpacts' = 'all'): void {
    this.pendingGarage = undefined;
    this.laughs.clear();
    for (const [node, group] of this.playing) {
      if (which === 'garage' && group !== 'garage') continue;
      if (which === 'items' && group !== 'item' && group !== 'garage') continue;
      if (which === 'exceptImpacts' && group === 'impact') continue;
      node.stop();
      this.playing.delete(node);
      if (this.voiceNode === node) this.clearVoice();
    }
  }

  private judgeSounds(state: SimReadonlyState): void {
    const t = state.simTime;
    const pit = state.combat?.pit?.servicedAt;
    if (pit !== undefined && pit !== this.lastPit) {
      this.lastPit = pit;
      if (t-pit < .4) this.cue('garage-repair', .61, {group:'item',rate:1.65,offset:.3});
    }
    const slot = state.combat?.selected;
    const autoSwitch = t - (state.combat?.lastLaunch?.at ?? -Infinity) < .25;
    if (this.lastSlot !== undefined && slot !== this.lastSlot && !autoSwitch) {
      this.feedback('click');
    }
    this.lastSlot = slot;
    const exit = nextExit(state.distanceMeters);
    if (exit && exit - state.distanceMeters <= 500 && !this.warnedIds.has('exit' + exit)) {
      this.warnedIds.add('exit' + exit);
      this.speak('exit');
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
        this.cue('capture', 0.64);
        this.speak('voice-captured');
      } else if (p.status === 'escaped' && !this.warnedIds.has('esc-' + p.id)) {
        this.warnedIds.add('esc-' + p.id);
        this.speak('voice-escaped');
      }
    }
    const total = (state.combat?.slots ?? []).reduce((sum, s) => sum + (s?.count ?? 0), 0);
    if (total > this.lastItemTotal && this.itemSfxEnabled) {
      this.pulse(0, 690, 740, 0.12, 0.1, 0, this.itemBus);
      this.pulse(0, 932, 1108, 0.11, 0.16, 0.075, this.itemBus);
      if (t - this.lastPickupVoiceAt >= 6) {
        this.lastPickupVoiceAt = t;
        this.speak('voice-pickup');
      }
    }
    this.lastItemTotal = total;
    // 贴身发射时弹体可能在一个物理步内命中并消失。
    const launch = state.combat?.lastLaunch;
    if (launch && launch.id > this.lastShot && t - launch.at < 0.25 &&
        !state.combat?.projectiles.some(shot => shot.id === launch.id)) {
      this.lastShot = launch.id;
      this.launch(launch.kind);
    }
    for (const shot of state.combat?.projectiles ?? []) {
      if (this.lastShot < shot.id) {
        this.lastShot = shot.id;
        if (!this.itemSfxEnabled) continue;
        this.launch(shot.kind);
      }
    }
  }

  pause(): void {
    this.stopCues();
    this.mute();
    this.bgm.setState({ ducked: true });
  }

  resume(): void {
    if (this.ctx) this.unlock();
  }

  suspend(): void {
    this.stopCues();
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

  private loadCue(ctx: AudioContext, name: CueName): void {
    void loadAudio(ctx, name).then(buffer => {
      if (ctx !== this.ctx) return;
      if (name === 'engine' || name === 'asphalt') {
        const loop = this.makeVoice(this.running!, 'lowpass', 1600, true, buffer);
        if (name === 'engine') this.engine = loop;
        else this.road = loop;
      } else this.cues.set(name, buffer);
      if (this.pendingGarage?.name === name) this.playPendingGarage();
    }).catch(() => { /* 保留合成层和画面反馈 */ });
  }

  /** 按当前语言懒加载对应语音包，避免首屏同时下载并解码中英文两套音频。 */
  ensureLocale(lang?: 'zh' | 'en'): void {
    if (!this.ctx) return;
    const target = lang ?? (document.documentElement.lang === 'en' ? 'en' : 'zh');
    if (this.loadedLangs.has(target)) return;
    this.loadedLangs.add(target);
    for (const key of SPEECH) this.loadCue(this.ctx, `${key}-${target}`);
  }

  private build(ctx: AudioContext): void {
    this.ctx = ctx;
    ctx.onstatechange = () => this.playPendingGarage();
    this.bus = ctx.createGain();
    this.bus.gain.value = 0.65;
    const compressor = ctx.createDynamicsCompressor();
    // 峰值留给撞击和爆炸，避免默认压缩器把持续车声反复抬高。
    compressor.threshold.value = -12;
    compressor.knee.value = 9;
    compressor.ratio.value = 6;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.16;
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
    this.rain = this.makeVoice(this.running, 'bandpass', 3200);
    this.wind = this.makeVoice(this.running, 'lowpass', 410);
    this.tyre = this.makeVoice(this.running, 'bandpass', 1200);
    for (let i = 0; i < 4; i++) this.passing.push(this.makeVoice(this.running, 'bandpass', 260));
    // 警笛持续声道（供巡逻警车通缉/逮捕警报与玩家警车专属警笛开关共用，暂停/结束时随 running 静音）
    const sirenFilter = ctx.createBiquadFilter();
    sirenFilter.type = 'lowpass';
    sirenFilter.frequency.value = 1850;
    sirenFilter.Q.value = 0.2;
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
    hornFilter.Q.value = 0.4;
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
    this.bgm.setEnabled(this.bgmEnabled);
    this.bgm.attach(ctx, this.bus);
    for (const name of EFFECTS) this.loadCue(ctx, name);
    this.ensureLocale();
  }

  private makeVoice(bus: AudioNode, type: BiquadFilterType, frequency: number, loop = true, buffer = this.noise!): Voice {
    const c = this.ctx!;
    const source = c.createBufferSource();
    source.buffer = buffer;
    source.loop = loop;
    const filter = c.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    const gain = c.createGain();
    gain.gain.value = 0;
    const pan = c.createStereoPanner();
    source.connect(filter).connect(gain).connect(pan).connect(bus);
    if (!loop) this.track(source, 'effect');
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
    g.gain.linearRampToValueAtTime(volume, start + 0.006);
    g.gain.setValueAtTime(volume * 0.78, start + length * 0.18);
    g.gain.exponentialRampToValueAtTime(0.001,start + length);
    p.pan.value = pan;
    o.connect(g).connect(p).connect(targetBus);
    this.track(o, targetBus === this.itemBus ? 'item' : 'effect');
    o.start(start);
    o.stop(start + length);
  }

  private impact(hit: MergedImpact): void {
    const pan = hit.region === 'left' ? -0.78 : hit.region === 'right' ? 0.78 : 0;
    const strength = Math.min(1, hit.peakImpulse / 14500);
    const rate = 1.08 - strength * 0.21 + Math.random() * 0.07;
    const sample = hit.kind === 'guardrail' ? 'metal' : strength > 0.42 ? 'crash' : 'dent';
    this.cue(sample, 0.42 + 0.58 * strength, {
      group: 'impact', pan, rate: hit.kind === 'debris' ? rate * 1.3 : rate,
    });
    this.pulse(pan, hit.region === 'rear' ? 102 : 152, 34, 0.12 + strength * 0.32, 0.26);
    if (hit.appliedDamage >= 22) this.cue('glass', 0.72, { group: 'impact', pan: pan * 0.7, rate });
  }

  private playExplosion(pan: number, scale: number, fromItem = false): void {
    const gain = Math.min(1.1, 0.56 + scale * 0.19);
    this.cue('blast', gain, {
      group: fromItem ? 'item' : 'effect', pan, rate: Math.max(0.74, 1.17 - scale * 0.11),
    });
    this.pulse(pan, 130, 32, 0.36 * gain, 0.4, 0, fromItem ? this.itemBus : this.bus);
  }

  private playRamYell(state: SimReadonlyState, now: number): void {
    const hit = state.lastRam;
    if (!hit || hit.id === this.lastRamId) return;
    this.lastRamId = hit.id;
    // 连撞时只听一声，跳过的事件不排队。用音频时钟避免慢动作拉长冷却。
    if (now < this.nextYellAt || state.simTime - hit.at > .35) return;
    const truck = state.vehicle === 'heavy-truck';
    const name = YELLS[(this.yellIndex + (truck ? 2 : 0)) % YELLS.length]!;
    const rate = 1.06 + Math.random() * .12;
    const pan = Math.max(-.65, Math.min(.65, (hit.x - state.pose.position.x) / 4));
    const node = this.cue(name, truck ? .94 : .8, {group: hit.fromItem ? 'item' : 'impact', pan, rate});
    if (!node?.buffer) return;
    // 随车辆飞远降调。
    const duration = node.buffer.duration;
    node.playbackRate.setValueAtTime(rate, now + .18);
    node.playbackRate.linearRampToValueAtTime(.86, now + duration);
    this.nextYellAt = now + duration + .2;
    this.yellIndex++;
  }

  /** E 尊界 V800 断刹瞬间机械崩断 + 驾驶舱双音警报 */
  private playBrakeSnapAlarm(): void {
    this.cue('snap', 0.8);
    this.pulse(0, 320, 75, 0.24, 0.16);
    this.playBrakeBeep();
  }

  /** E 尊界 V800 断刹周期性仪表盘声音报警 */
  private playBrakeBeep(): void {
    this.pulse(0, 1175, 1155, 0.13, 0.16, 0.06);
    this.pulse(0, 880, 870, 0.11, 0.18, 0.22);
    this.pulse(0, 1175, 1155, 0.12, 0.16, 0.39);
  }

  /** D 压到钉子泄气嘶嘶声 */
  private playNailHiss(): void {
    const c = this.ctx!;
    const t = c.currentTime;
    const hiss = this.makeVoice(this.bus!, 'highpass', 3400, false);
    hiss.gain.gain.linearRampToValueAtTime(0.16, t + 0.018);
    hiss.gain.gain.exponentialRampToValueAtTime(0.001, t + 0.65);
    hiss.source.stop(t + 0.7);
    this.pulse(0, 760, 420, 0.14, 0.16);
  }

  /** D 延时爆胎瞬间剧烈爆响 */
  private playTireBlowout(side: -1 | 1): void {
    const pan = side * 0.68;
    this.cue('blowout', 0.82, { pan });
    this.pulse(pan, 185, 38, 0.36, 0.28);
    this.pulse(pan, 118, 52, 0.18, 0.12, 0.28);
    this.pulse(pan, 114, 48, 0.15, 0.12, 0.47);
  }

  private playSkidCue(kind?: 'banana' | 'puddle' | 'snow'): void {
    if (kind === 'banana') {
      this.cue('slip', 0.78);
      this.pulse(0, 950, 295, 0.15, 0.32);
    } else if (kind) {
      this.cue(kind === 'puddle' ? 'splash' : 'snow', 0.9);
    }
    this.cue('squeal', kind === 'banana' ? 0.52 : 0.31, { rate: kind === 'snow' ? 0.68 : 1.12 });
  }

  private playTruckAirHorn(pan: number, distance: number): void {
    const proximity = Math.max(0.22, Math.min(1, 1.15 - distance / 135));
    this.cue('airhorn', 0.92 * proximity, { pan, rate: 0.98 + proximity * 0.06 });
  }

  /** 拍方向盘瞬间的手掌闷响（搭配双音汽车喇叭一起触发） */
  private playHornSlap(): void {
    const c = this.ctx;
    if (!c || !this.bus) return;
    const t = c.currentTime + HORN_IMPACT_SEC;
    const thump = this.makeVoice(this.bus, 'bandpass', 340, false);
    thump.filter.Q.value = 1.4;
    thump.gain.gain.setValueAtTime(0.32, t);
    thump.gain.gain.exponentialRampToValueAtTime(0.001, t + 0.075);
    thump.source.stop(t + 0.09);
    this.pulse(0, 128, 52, 0.28, 0.085, HORN_IMPACT_SEC);
  }

  update(
    state: SimReadonlyState,
    warning: boolean,
    throttle: number,
    playerSiren = false,
    playerHorn = false,
    brake?: number,
  ): void {
    const c = this.ctx;
    if (!c || c.state !== 'running' || state.demo || state.replay) return;
    // 连环相撞时同一帧只突出最重一击，防止多层玻璃和低音叠成一团。
    let strongest: MergedImpact | undefined;
    while (this.played < state.impacts.length) {
      const hit = state.impacts[this.played++]!;
      if (!strongest || hit.peakImpulse > strongest.peakImpulse) strongest = hit;
    }
    if (strongest) this.impact(strongest);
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
    if (this.inReverse !== !!state.pose.reversing) {
      this.inReverse = !!state.pose.reversing;
      if (this.itemSfxEnabled) this.pulse(0, this.inReverse ? 650 : 340,
        this.inReverse ? 440 : 590, .09, .16, 0, this.itemBus);
    }
    if (this.slowing !== (state.slowRemaining > 0)) {
      this.slowing = state.slowRemaining > 0;
      if (this.itemSfxEnabled) this.pulse(0, this.slowing ? 415 : 80,
        this.slowing ? 58 : 288, .09, .29, 0, this.itemBus);
    }
    const speed = state.pose.speedKmh;
    const load = Math.min(1.6, speed / 130);
    const highLoad = Math.max(0, Math.min(1, (speed - 120) / 129));
    const rate = Math.max(0.48, Math.sqrt(state.timeScale));
    const gear = speed > 208 ? 6 : speed > 162 ? 5 : speed > 118 ? 4 : speed > 76 ? 3 : speed > 38 ? 2 : 1;
    const electric = state.vehicle === 'su7' || state.vehicle === 'lumin';
    const pitch = (electric
      ? 46 + speed * 0.76 + throttle * 14
      : 35 + speed * 2.05 / (0.65 + gear * 0.58) + 10 * throttle + highLoad * 18) * rate;
    this.motor.forEach(({ osc, gain }, i) => {
      smooth(osc.frequency, pitch * (i + 1) + i * 0.45);
      smooth(gain.gain, (0.032 + Math.min(1, load) * 0.016 + highLoad * 0.009 + throttle * 0.038) / (i + 1));
    });
    // 电驱车型保持平滑的高频电机声，燃油车按挡位混入排气脉冲。
    if (this.engine) {
      const ratio = state.vehicle === 'heavy-truck' ? .62 : state.vehicle === 'v800' ? 0.82 : state.vehicle === 'police' ? 1.08 : 1;
      smooth(this.engine.source.playbackRate, Math.max(0.3, pitch * ratio / 158));
      smooth(this.engine.filter.frequency, 840 + 1800 * throttle + 640 * highLoad);
      smooth(this.engine.gain.gain, electric ? 0 : 0.24 + 0.18 * throttle + 0.07 * highLoad);
    }
    if (this.road) {
      smooth(this.road.source.playbackRate, (0.73 + load * 0.32) * rate);
      smooth(this.road.gain.gain, Math.min(0.39, load * 0.32));
      smooth(this.road.filter.frequency, (1400 + load * 2200) * rate);
    }
    const rain = state.mode === 'arcade' ? weatherAt(state.distanceMeters).rain : 0;
    const spray = rain * (1 - .93 * tunnelCoverAt(state.originOffsetZ - state.pose.position.z));
    smooth(this.rain!.gain.gain, spray * (.042 + .021 * load));
    smooth(this.rain!.filter.frequency, (2650 + load * 530) * rate);
    smooth(this.wind!.gain.gain, Math.min(0.19, load * load * 0.08 + highLoad * 0.04));
    smooth(this.wind!.filter.frequency, (300 + 620 * Math.min(1.5, load) + highLoad * 420) * rate);
    const brakeLevel = brake !== undefined ? Math.max(0, Math.min(1, brake)) : (state.pose.braking ? 1 : 0);
    const hardBraking = state.pose.braking && brakeLevel >= 0.45;
    smooth(this.tyre!.gain.gain, Math.min(1.2, load) * (state.pose.braking ? 0.048 + 0.112 * brakeLevel : 0.048));
    smooth(this.tyre!.filter.frequency, (620 + Math.min(1.5, load) * 690) * rate);
    if (hardBraking && !this.braking && !state.pose.skidding && speed > 75 && t - this.lastSquealAt > 1.7) {
      this.lastSquealAt = t;
      this.cue('squeal', (0.21 + 0.22 * highLoad) * (0.65 + 0.35 * brakeLevel), { rate: 1.36 - 0.24 * highLoad });
    }
    this.braking = hardBraking;

    const s = state.originOffsetZ - state.pose.position.z;
    const { x, y, z, w } = state.pose.rotation;
    const rightX = 1 - 2 * (y*y + z*z);
    const rightS = 2 * (w*y - x*z);
    const near = state.traffic.filter(car => !car.smashed && Math.abs(car.s - s) < 58)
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
      const proximity = Math.max(0, 1 - distance / 60);
      smooth(voice.gain.gain, Math.min(0.34, (car.truck ? 3.1 : 2.2) / (3 + distance) * proximity));
      smooth(voice.filter.frequency, (car.truck ? 265 : 470) * Math.max(0.38, 1 + closing / 170) * rate);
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
        this.siren.gain.gain.setTargetAtTime(0.115, t, 0.04);
      } else if (wantedSiren) {
        const cycle = 0.5 - 0.5 * Math.cos(t * Math.PI * 2.3);
        const hz = 650 + cycle * 710;
        const fade = Math.min(1, alert.remaining / 0.45);
        this.siren.osc1.frequency.setTargetAtTime(hz, t, 0.025);
        this.siren.osc2.frequency.setTargetAtTime(hz * 1.006, t, 0.025);
        this.siren.filter.frequency.setTargetAtTime(1400 + hz * 0.6, t, 0.03);
        this.siren.gain.gain.setTargetAtTime(0.085 * fade, t, 0.04);
      } else if (ownSiren) {
        const cycle = 0.5 - 0.5 * Math.cos(t * Math.PI * 2.4);
        const hz = 640 + cycle * 700;
        this.siren.osc1.frequency.setTargetAtTime(hz, t, 0.025);
        this.siren.osc2.frequency.setTargetAtTime(hz * 1.005, t, 0.025);
        this.siren.filter.frequency.setTargetAtTime(1380 + hz * 0.6, t, 0.03);
        this.siren.gain.gain.setTargetAtTime(0.074, t, 0.045);
      } else {
        this.siren.gain.gain.setTargetAtTime(0, t, 0.045);
      }
    }

    // 不同车型有各自的双音，短按也会完整鸣笛。手掌闷响跟随拍盘触点。
    if (playerHorn && !this.prevPlayerHorn) {
      if (state.vehicle !== 'lumin') this.hornHoldUntil = Math.max(this.hornHoldUntil, t + 0.16);
      if (t - this.lastSlapAt >= 0.09) {
        this.lastSlapAt = t;
        this.playHornSlap();
      }
    }
    if (state.vehicle === 'lumin' && playerHorn && this.running && t >= this.hornHoldUntil) {
      this.doubleBeep(c, this.running);
      this.hornHoldUntil = t + .42;
    }
    this.prevPlayerHorn = playerHorn;
    if (this.playerHorn) {
      const hornActive = state.vehicle !== 'lumin' && (playerHorn || t < this.hornHoldUntil);
      if (hornActive) {
        const [f1, f2] = state.vehicle === 'su7'
          ? [440, 554]
          : state.vehicle === 'v800'
            ? [311, 392]
            : state.vehicle === 'heavy-truck' ? [196, 247]
              : state.vehicle === 'police' ? [370, 466] : [400, 500];
        this.playerHorn.osc1.frequency.setTargetAtTime(f1, t, 0.01);
        this.playerHorn.osc2.frequency.setTargetAtTime(f2, t, 0.01);
        this.playerHorn.filter.frequency.setTargetAtTime(3.5 * f1, t, 0.018);
        this.playerHorn.gain.gain.setTargetAtTime(0.17, t, 0.015);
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

    this.playRamYell(state, t);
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
      const comboLift = 2 ** ((popup.combo - 1) / 12);
      if (popup.tone === 'smash') {
        this.pulse(0, 210, 74, 0.2, 0.14, 0, rewardBus);
        this.pulse(0, 494 * comboLift, 523 * comboLift, 0.13, 0.12, 0.045, rewardBus);
        this.pulse(0, 622 * comboLift, 659 * comboLift, 0.14, 0.16, 0.11, rewardBus);
        this.pulse(0, 932 * comboLift, 988 * comboLift, 0.12, 0.28, 0.18, rewardBus);
      } else if (popup.tone === 'nearMiss') {
        const car = near[0];
        const pan = car ? Math.sign((car.x - state.pose.position.x) * rightX) * 0.76 : 0;
        this.cue('flyby', 0.58, {
          pan, rate: 1.2 + highLoad * 0.24, offset: 0.72, group: popup.fromItem ? 'item' : 'effect',
        });
        this.pulse(pan, 660 * comboLift, 880 * comboLift, 0.12, 0.11, 0, rewardBus);
        this.pulse(pan, 990 * comboLift, 1174 * comboLift, 0.12, 0.14, 0.07, rewardBus);
      } else {
        // 极速突破 / 完美避险提示音
        if (popup.key === 'bonusMaxSpeed' && t - this.lastMaxSpeedVoiceAt >= 15) {
          this.lastMaxSpeedVoiceAt = t;
          this.speak('voice-maxspeed');
        }
        this.pulse(0, 587 * comboLift, 880 * comboLift, 0.14, 0.16, 0, rewardBus);
        this.pulse(0, 880 * comboLift, 988 * comboLift, 0.12, 0.23, 0.1, rewardBus);
      }
    }
  }
}
