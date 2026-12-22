import type { SimReadonlyState, MergedImpact } from '../../core/Simulation';
import { BgmEngine } from './BgmEngine';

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
  private readonly bgm = new BgmEngine();
  private warned: string | null = null;
  private lastRewardId = 0;
  private lastExplosionId = 0;
  private played = 0;
  private muted = true;
  private bgmEnabled = true;

  setBgmEnabled(enabled: boolean): void {
    this.bgmEnabled = enabled;
    this.bgm.setEnabled(enabled);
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
    this.warned = null;
    this.lastRewardId = 0;
    this.lastExplosionId = 0;
    this.played = 0;
    this.mute();
  }

  pause(): void {
    this.mute();
    this.bgm.setState({ ducked: true });
  }

  suspend(): void {
    this.mute();
    this.bgm.setEnabled(false);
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

  /** 独立立体声爆炸轰鸣（当场爆或飞行途中二次爆炸均实时触发） */
  private playExplosion(pan: number, scale: number): void {
    const c = this.ctx!;
    const t = c.currentTime;
    const gainScale = Math.min(1.25, 0.75 + scale * 0.28);
    // 低频爆轰冲击波
    const boom = this.makeNoise(this.bus!, 'lowpass', 460, false);
    boom.pan.pan.value = pan;
    boom.gain.gain.setValueAtTime(0.85 * gainScale, t);
    boom.gain.gain.exponentialRampToValueAtTime(0.001, t + 0.68);
    boom.source.stop(t + 0.74);
    // 中高频火焰爆裂噼啪
    const crackle = this.makeNoise(this.bus!, 'bandpass', 1750, false);
    crackle.pan.pan.value = pan;
    crackle.gain.gain.setValueAtTime(0.42 * gainScale, t + 0.02);
    crackle.gain.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
    crackle.source.stop(t + 0.46);
    // 深沉低音震动下潜
    this.pulse(pan, 148, 24, 0.65 * gainScale, 0.46);
    this.pulse(pan, 280, 58, 0.28 * gainScale, 0.22, 0.02);
  }

  update(state: SimReadonlyState, warning: boolean, throttle: number): void {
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
    const inc = state.incident;
    if (inc?.outcome === 'active' && inc.id !== this.warned) {
      this.warned = inc.id;
      if (warning) {
        const pan = inc.direction === 'left' ? -0.75 : inc.direction === 'right' ? 0.75 : 0;
        if (inc.type === 'wrongWay') {
          // 逆行紧急双音警报
          this.pulse(pan, 1180, 960, 0.22, 0.14);
          this.pulse(pan, 1340, 1120, 0.22, 0.14, 0.14);
          this.pulse(pan, 1480, 1240, 0.20, 0.16, 0.28);
        } else {
          this.pulse(pan, 910, 850, 0.19, 0.16);
          this.pulse(pan, 1050, 980, 0.15, 0.14, 0.15);
        }
      }
    }

    // 空中延时爆炸或当场爆炸的独立立体声轰鸣音效
    const exp = state.lastExplosion;
    if (exp && exp.id !== this.lastExplosionId) {
      this.lastExplosionId = exp.id;
      const dx = exp.x - state.pose.position.x;
      const pan = Math.max(-0.85, Math.min(0.85, dx / 8));
      this.playExplosion(pan, exp.scale);
    }

    // 地平线式正向奖励音效（清脆弹飞 / 擦肩超车 / 极速突破）
    const popup = state.arcade.popup;
    if (popup && popup.id !== this.lastRewardId) {
      this.lastRewardId = popup.id;
      const comboLift = 1 + (popup.combo - 1) * 0.08;
      if (popup.tone === 'smash') {
        // 清脆撞飞弹射音 + 欢快凯旋三和弦（若触发爆炸则会同步叠加上方的轰鸣音效）
        const thwack = this.makeNoise(this.bus!, 'bandpass', 1050, false);
        thwack.gain.gain.setValueAtTime(0.45, t);
        thwack.gain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
        thwack.source.stop(t + 0.2);
        this.pulse(0, 210, 74, 0.36, 0.14);
        this.pulse(0, 523 * comboLift, 587 * comboLift, 0.16, 0.13, 0.04);
        this.pulse(0, 659 * comboLift, 784 * comboLift, 0.17, 0.15, 0.11);
        this.pulse(0, 1046 * comboLift, 1175 * comboLift, 0.16, 0.24, 0.18);
      } else if (popup.tone === 'nearMiss') {
        // 擦肩超车清脆两连音
        this.pulse(0, 660 * comboLift, 880 * comboLift, 0.13, 0.11);
        this.pulse(0, 990 * comboLift, 1174 * comboLift, 0.12, 0.14, 0.07);
      } else {
        // 极速突破 / 完美避险提示音
        this.pulse(0, 587 * comboLift, 880 * comboLift, 0.14, 0.16);
      }
    }
  }
}
