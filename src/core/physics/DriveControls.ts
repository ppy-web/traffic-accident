import type { ControlInput, VehicleSpec } from '../types';

export const REVERSE_LIMIT_MS = 32 / 3.6;

export interface DriveControlsState {
  reversing: boolean;
  brakeFailed: boolean;
  reverseDelay: number;
  swayPhase: number;
}

/** 换挡和故障只按物理步推进。油门、制动代表踏板意图，输出为带方向的驱动力比例和有效制动。 */
export class DriveControls {
  private state: DriveControlsState = this.initial();

  private initial(): DriveControlsState {
    return { reversing: false, brakeFailed: false, reverseDelay: 0.3, swayPhase: 0 };
  }

  get reversing() { return this.state.reversing; }
  get brakeFailed() { return this.state.brakeFailed; }

  snapshot(): DriveControlsState { return { ...this.state }; }
  reset(saved?: DriveControlsState): void { this.state = saved ? { ...saved } : this.initial(); }
  /** 车辆一键复位时退出倒挡并重置摇摆相位，但保留本局已触发的断刹挑战状态。 */
  recover(): void {
    this.state.reversing = false;
    this.state.reverseDelay = 0.3;
    this.state.swayPhase = 0;
  }

  step(input: ControlInput, speedMs: number, spec: VehicleSpec, dt: number) {
    const s = this.state;
    const speedKmh = Math.abs(speedMs) * 3.6;
    const throttle = Math.max(0, Math.min(1, input.throttle));
    const pedal = Math.max(0, Math.min(1, input.brake));
    if (spec.fragileBrakes && pedal > 0.05) s.brakeFailed = true;

    // 刹停后继续踩住需稍等，避免急刹时误倒车。停车后重新踩下会更快切换。
    const wantReverse = !s.brakeFailed && pedal > 0.5 && throttle < 0.05;
    if (!wantReverse) s.reverseDelay = 0.3;
    else if (speedMs > 0.25) s.reverseDelay = 1.5;
    else s.reverseDelay = Math.max(0, s.reverseDelay - dt);

    if (speedMs > 0.25 || s.brakeFailed) s.reversing = false;
    else if (wantReverse && s.reverseDelay === 0) s.reversing = true;
    else if (throttle > 0.05 && speedMs >= -0.25) s.reversing = false;

    const brakingFromReverse = s.reversing && throttle > 0.05 && speedMs < -0.25;
    const reversePower = s.reversing && wantReverse;
    const brake = s.brakeFailed || reversePower ? 0 : Math.max(pedal, brakingFromReverse ? throttle : 0);
    const drive = reversePower ? -pedal : brake > 0.05 ? 0 : throttle;

    // 对转向架施加左右交替的角度扰动，减速后立即撤销外部输入，方向盘自然回正。
    let sway = 0;
    // Rapier 的 float32 速度换算回 km/h 会有约 1e-5 的误差，避免在临界值误触发。
    if (spec.swayAboveKmh && speedKmh - spec.swayAboveKmh > .0001) {
      const strength = Math.min(1, (speedKmh - spec.swayAboveKmh) / 30);
      const amplitude = Math.min(1, strength * 10) * (0.010 + strength * 0.013);
      sway = Math.cos(s.swayPhase + dt * 2.3) * amplitude;
      s.swayPhase += dt * 4.6;
    } else {
      s.swayPhase = 0;
    }
    return { drive, brake, sway };
  }
}
