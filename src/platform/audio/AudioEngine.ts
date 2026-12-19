import type { SimReadonlyState, MergedImpact } from '../../core/Simulation';

interface Voice {
  gain: GainNode;
  pan: StereoPannerNode;
  filter: BiquadFilterNode;
  source: AudioBufferSourceNode;
}

/** 音源全部本地合成。持续音复用声道，碰撞与警示仅在正式驾驶/练习的事件边沿播放。 */
export class AudioEngine {
  private ctx?: AudioContext;
  private bus?: GainNode;
  private running?: GainNode;
  private noise?: AudioBuffer;
  private motor: { osc: OscillatorNode; gain: GainNode }[] = [];
  private tyre?: Voice;
  private wind?: Voice;
  private passing: Voice[] = [];
  private warned: string | null = null;
  private played = 0;
  private muted = true;

  unlock(): void {
    try {
      if (!this.ctx) this.build(new AudioContext());
      void this.ctx?.resume().catch(() => {});
    } catch {
      // 禁止自动播放、静音环境或不支持 Web Audio 时保留所有视觉反馈。
      this.ctx = undefined;
    }
  }

  reset(): void {
    this.warned = null;
    this.played = 0;
    this.mute();
  }

  pause(): void {
    this.mute();
    void this.ctx?.suspend().catch(() => {});
  }

  private mute(): void {
    if (this.ctx && this.running) this.running.gain.setTargetAtTime(0, this.ctx.currentTime, 0.045);
    this.muted = true;
  }

  private build(ctx: AudioContext): void {
    this.ctx = ctx;
    this.bus = ctx.createGain();
    this.bus.gain.value = 0.46;
    const compressor = ctx.createDynamicsCompressor();
    this.bus.connect(compressor).connect(ctx.destination);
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

  private pulse(pan: number, hz: number, endHz: number, volume: number, length: number, delay = 0): void {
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
    o.connect(g).connect(p).connect(this.bus!);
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

  update(state: SimReadonlyState, warning: boolean, throttle: number): void {
    const c = this.ctx;
    if (!c || c.state !== 'running' || state.demo || state.replay) return;
    while (this.played < state.impacts.length) this.impact(state.impacts[this.played++]!);
    if (state.result || state.timeScale === 0) {
      if (!this.muted) this.mute();
      return;
    }
    const t = c.currentTime;
    const smooth = (param: AudioParam, value: number) => param.setTargetAtTime(value, t, 0.075);
    if (this.muted) {
      smooth(this.running!.gain, 1);
      this.muted = false;
    }
    const speed = state.pose.speedKmh;
    const load = Math.min(1, speed / 130);
    const rate = Math.max(0.48, Math.sqrt(state.timeScale));
    const gear = 1 + [28, 54, 86, 121].filter(limit => speed > limit).length;
    const pitch = (29 + speed * 1.91 / gear + 8 * throttle) * rate;
    this.motor.forEach(({ osc, gain }, i) => {
      smooth(osc.frequency, pitch * (i + 1) + i * 0.45);
      smooth(gain.gain, (0.048 + load * 0.022 + throttle * 0.054) / (i + 1));
    });
    smooth(this.wind!.gain.gain, load * load * 0.38);
    smooth(this.wind!.filter.frequency, (300 + 580 * load) * rate);
    smooth(this.tyre!.gain.gain, load * (state.pose.braking ? 0.33 : 0.16));
    smooth(this.tyre!.filter.frequency, (720 + load * 720) * rate);

    const s = state.originOffsetZ - state.pose.position.z;
    const near = state.traffic.filter(car => Math.abs(car.s - s) < 58)
      .sort((a,b) => Math.abs(a.s - s) - Math.abs(b.s - s));
    this.passing.forEach((voice,i) => {
      const car = near[i];
      if (!car) { smooth(voice.gain.gain, 0); return; }
      const dx = car.x - state.pose.position.x;
      const ds = car.s - s;
      const distance = Math.hypot(dx,ds);
      const closing = Math.sign(ds) * (state.pose.forwardSpeedMs - car.direction * car.speed);
      smooth(voice.pan.pan, dx / (distance + 0.5));
      smooth(voice.gain.gain, Math.min(0.5, (car.truck ? 4.5 : 3.2) / (3 + distance) * (1 - distance / 70)));
      smooth(voice.filter.frequency, (car.truck ? 220 : 420) * (1 + closing / 170) * rate);
      smooth(voice.source.playbackRate, (1 + closing / 340) * rate);
    });
    const inc = state.incident;
    if (inc?.outcome === 'active' && inc.id !== this.warned) {
      this.warned = inc.id;
      if (warning) {
        const pan = inc.direction === 'left' ? -0.75 : inc.direction === 'right' ? 0.75 : 0;
        this.pulse(pan, 910, 850, 0.19, 0.16);
        this.pulse(pan, 1050, 980, 0.15, 0.14, 0.15);
      }
    }
  }
}
