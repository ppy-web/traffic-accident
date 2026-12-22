/**
 * 站内零依赖合成背景音乐引擎（Synthwave / 极速公路电子律动，124 BPM）
 * 全部复用常驻振荡器与单一噪声缓冲，播放过程中零额外节点分配、零 GC 抖动，
 * 支持全局开关、暂停柔化、以及随车速动态打开滤波器亮度。
 */
export class BgmEngine {
  private ctx?: AudioContext;
  private master?: GainNode;
  private bassOsc?: OscillatorNode;
  private bassFilter?: BiquadFilterNode;
  private bassGain?: GainNode;
  private arpOsc?: OscillatorNode;
  private arpFilter?: BiquadFilterNode;
  private arpGain?: GainNode;
  private padA?: OscillatorNode;
  private padB?: OscillatorNode;
  private padGain?: GainNode;
  private kickOsc?: OscillatorNode;
  private kickGain?: GainNode;
  private hatGain?: GainNode;
  private timer: number | null = null;
  private stepIndex = 0;
  private nextStepTime = 0;
  private enabled = true;
  private ducked = false;
  private speedIntensity = 0;

  // 16 步 Synthwave 经典推进（Am -> F -> C -> G，每小节 16 个十六分音符）
  private readonly bassRoots = [110.0, 87.31, 130.81, 98.0]; // A2, F2, C3, G2
  private readonly padChords: readonly [number, number][] = [
    [220.0, 261.63], // Am (A3, C4)
    [174.61, 220.0], // F  (F3, A3)
    [261.63, 329.63], // C  (C4, E4)
    [196.0, 246.94], // G  (G3, B3)
  ];
  private readonly arpOffsets = [1, 1.5, 2, 1.5, 1.2, 1.5, 2, 2.4];

  attach(ctx: AudioContext, destination: AudioNode, noiseBuffer: AudioBuffer): void {
    if (this.ctx === ctx) return;
    this.stopTimer();
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = 0;
    master.connect(destination);
    this.master = master;

    // 1. 律动低音贝斯（Sawtooth -> Lowpass）
    const bassOsc = ctx.createOscillator();
    bassOsc.type = 'sawtooth';
    bassOsc.frequency.value = 110;
    const bassFilter = ctx.createBiquadFilter();
    bassFilter.type = 'lowpass';
    bassFilter.frequency.value = 420;
    bassFilter.Q.value = 2.4;
    const bassGain = ctx.createGain();
    bassGain.gain.value = 0;
    bassOsc.connect(bassFilter).connect(bassGain).connect(master);
    bassOsc.start();
    this.bassOsc = bassOsc;
    this.bassFilter = bassFilter;
    this.bassGain = bassGain;

    // 2. 闪亮合成琶音（Triangle -> Lowpass）
    const arpOsc = ctx.createOscillator();
    arpOsc.type = 'triangle';
    arpOsc.frequency.value = 440;
    const arpFilter = ctx.createBiquadFilter();
    arpFilter.type = 'lowpass';
    arpFilter.frequency.value = 1600;
    const arpGain = ctx.createGain();
    arpGain.gain.value = 0;
    arpOsc.connect(arpFilter).connect(arpGain).connect(master);
    arpOsc.start();
    this.arpOsc = arpOsc;
    this.arpFilter = arpFilter;
    this.arpGain = arpGain;

    // 3. 公路氛围和弦铺底（双正弦/三角微失谐）
    const padA = ctx.createOscillator();
    const padB = ctx.createOscillator();
    padA.type = 'sine';
    padB.type = 'triangle';
    padA.frequency.value = 220;
    padB.frequency.value = 261.63;
    const padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.value = 780;
    const padGain = ctx.createGain();
    padGain.gain.value = 0;
    padA.connect(padFilter);
    padB.connect(padFilter);
    padFilter.connect(padGain).connect(master);
    padA.start();
    padB.start();
    this.padA = padA;
    this.padB = padB;
    this.padGain = padGain;

    // 4. 底鼓脉冲（常驻正弦扫频）
    const kickOsc = ctx.createOscillator();
    kickOsc.type = 'sine';
    kickOsc.frequency.value = 55;
    const kickGain = ctx.createGain();
    kickGain.gain.value = 0;
    kickOsc.connect(kickGain).connect(master);
    kickOsc.start();
    this.kickOsc = kickOsc;
    this.kickGain = kickGain;

    // 5. 轻快踩镲（复用噪声缓冲）
    const hatSrc = ctx.createBufferSource();
    hatSrc.buffer = noiseBuffer;
    hatSrc.loop = true;
    const hatFilter = ctx.createBiquadFilter();
    hatFilter.type = 'highpass';
    hatFilter.frequency.value = 6800;
    const hatGain = ctx.createGain();
    hatGain.gain.value = 0;
    hatSrc.connect(hatFilter).connect(hatGain).connect(master);
    hatSrc.start();
    this.hatGain = hatGain;

    this.nextStepTime = ctx.currentTime + 0.05;
    this.applyVolume();
    this.startTimer();
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.applyVolume();
  }

  setState(opts: { ducked?: boolean; speedKmh?: number }): void {
    if (opts.ducked !== undefined) this.ducked = opts.ducked;
    if (opts.speedKmh !== undefined) {
      this.speedIntensity = Math.max(0, Math.min(1, (opts.speedKmh - 80) / 169));
    }
    this.applyVolume();
  }

  private applyVolume(): void {
    if (!this.ctx || !this.master) return;
    const target = !this.enabled ? 0 : this.ducked ? 0.14 : 0.34;
    this.master.gain.setTargetAtTime(target, this.ctx.currentTime, 0.08);
  }

  private startTimer(): void {
    if (this.timer !== null || typeof window === 'undefined') return;
    this.timer = window.setInterval(() => this.schedule(), 70);
  }

  private stopTimer(): void {
    if (this.timer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.timer);
      this.timer = null;
    }
  }

  private schedule(): void {
    const c = this.ctx;
    if (!c || c.state !== 'running' || !this.enabled) return;
    const stepDur = 60 / 124 / 4; // 124 BPM 十六分音符 ≈ 0.121 s
    const horizon = c.currentTime + 0.18;
    if (this.nextStepTime < c.currentTime - 0.1) {
      this.nextStepTime = c.currentTime + 0.04;
    }
    while (this.nextStepTime < horizon) {
      this.triggerStep(this.stepIndex, this.nextStepTime, stepDur);
      this.nextStepTime += stepDur;
      this.stepIndex = (this.stepIndex + 1) % 64;
    }
  }

  private triggerStep(step: number, t: number, dur: number): void {
    const bar = Math.floor(step / 16) % 4;
    const beat16 = step % 16;
    const root = this.bassRoots[bar]!;
    const chord = this.padChords[bar]!;
    const bright = this.speedIntensity;

    // 铺底和弦每小节切换一次
    if (beat16 === 0 && this.padA && this.padB && this.padGain) {
      this.padA.frequency.setValueAtTime(chord[0], t);
      this.padB.frequency.setValueAtTime(chord[1], t);
      this.padGain.gain.setValueAtTime(0.085, t);
    }

    // 八分音符弹跳低音
    if (beat16 % 2 === 0 && this.bassOsc && this.bassGain && this.bassFilter) {
      const octave = beat16 % 4 === 2 ? 2 : 1;
      this.bassOsc.frequency.setValueAtTime(root * octave, t);
      this.bassFilter.frequency.setValueAtTime(340 + bright * 460, t);
      this.bassGain.gain.cancelScheduledValues(t);
      this.bassGain.gain.setValueAtTime(0.001, t);
      this.bassGain.gain.linearRampToValueAtTime(0.18, t + 0.01);
      this.bassGain.gain.exponentialRampToValueAtTime(0.004, t + dur * 1.8);
    }

    // 十六分音符合成琶音（高速时更清脆律动）
    if (this.arpOsc && this.arpGain && this.arpFilter) {
      const mult = this.arpOffsets[beat16 % this.arpOffsets.length]!;
      const note = chord[0] * mult;
      this.arpOsc.frequency.setValueAtTime(note, t);
      this.arpFilter.frequency.setValueAtTime(1100 + bright * 1800, t);
      this.arpGain.gain.cancelScheduledValues(t);
      this.arpGain.gain.setValueAtTime(0.001, t);
      this.arpGain.gain.linearRampToValueAtTime(0.07 + bright * 0.045, t + 0.008);
      this.arpGain.gain.exponentialRampToValueAtTime(0.002, t + dur * 0.92);
    }

    // 四拍稳健底鼓
    if (beat16 % 4 === 0 && this.kickOsc && this.kickGain) {
      this.kickOsc.frequency.cancelScheduledValues(t);
      this.kickOsc.frequency.setValueAtTime(126, t);
      this.kickOsc.frequency.exponentialRampToValueAtTime(42, t + 0.09);
      this.kickGain.gain.cancelScheduledValues(t);
      this.kickGain.gain.setValueAtTime(0.32, t);
      this.kickGain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    }

    // 反拍踩镲
    if (beat16 % 2 === 1 && this.hatGain) {
      this.hatGain.gain.cancelScheduledValues(t);
      this.hatGain.gain.setValueAtTime(beat16 % 4 === 2 ? 0.07 : 0.045, t);
      this.hatGain.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    }
  }

  dispose(): void {
    this.stopTimer();
    this.ctx = undefined;
  }
}
