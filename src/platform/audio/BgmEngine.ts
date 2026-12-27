import { loadAudio } from './loadAudio';

/** Redline · 150 BPM，60 小节。让音频线程处理采样级循环，不依赖游戏帧或定时器。 */
export class BgmEngine {
  private ctx?: AudioContext;
  private master?: GainNode;
  private filter?: BiquadFilterNode;
  private dialogue?: GainNode;
  private source?: AudioBufferSourceNode;
  private loading = false;
  private enabled = true;
  private ducked = false;
  private speedKmh = 80;
  private cutoff = 0;

  attach(ctx: AudioContext, destination: AudioNode): void {
    if (this.ctx === ctx) return;
    this.ctx = ctx;
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.Q.value = -3;
    this.dialogue = ctx.createGain();
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.filter.connect(this.dialogue).connect(this.master).connect(destination);
    this.updateFilter();
    this.applyVolume();
  }

  private async startLoop(): Promise<void> {
    const ctx = this.ctx;
    if (!ctx || !this.filter || this.source || this.loading || !this.enabled) return;
    this.loading = true;
    try {
      const buffer = await loadAudio(ctx, 'redline');
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.connect(this.filter);
      source.start();
      this.source = source;
    } catch {
      // 音乐加载失败不阻塞驾驶。下次用户主动开启时可以重试。
    } finally {
      this.loading = false;
    }
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.applyVolume();
  }

  setState(opts: { ducked?: boolean; speedKmh?: number }): void {
    if (opts.ducked !== undefined && this.ducked !== opts.ducked) {
      this.ducked = opts.ducked;
      this.applyVolume();
    }
    if (opts.speedKmh !== undefined) this.speedKmh = opts.speedKmh;
    this.updateFilter();
  }

  /** 旁白避让独立于暂停和静音，语音结束不会误开音乐。 */
  setSpeaking(active: boolean): void {
    if (!this.dialogue || !this.ctx) return;
    this.dialogue.gain.setTargetAtTime(active ? 0.43 : 1, this.ctx.currentTime, active ? 0.025 : 0.18);
  }

  private updateFilter(): void {
    if (!this.ctx || !this.filter) return;
    const cutoff = this.ducked ? 5200 : 10500 + Math.min(80, Math.floor(this.speedKmh / 3)) * 100;
    if (cutoff === this.cutoff) return;
    this.cutoff = cutoff;
    this.filter.frequency.setTargetAtTime(Math.min(this.ctx.sampleRate * 0.48, cutoff), this.ctx.currentTime, 0.18);
  }

  private applyVolume(): void {
    if (!this.ctx || !this.master) return;
    const target = !this.enabled ? 0 : this.ducked ? 0.2 : 0.5;
    this.master.gain.setTargetAtTime(target, this.ctx.currentTime, this.enabled ? 0.1 : 0.02);
    if (this.enabled) void this.startLoop();
  }
}
