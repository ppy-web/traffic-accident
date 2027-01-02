import type { ControlInput, RoadHazardKind, VehicleSpec } from '../types';

export const REVERSE_LIMIT_MS = 32 / 3.6;
export const FRAGILE_BRAKE_MIN_KMH = 100;
export const FRAGILE_BRAKE_HOLD_SEC = 0.5;
/** 触发 V800 脆弱刹车计时的最小制动开度：轻踩点刹/带刹微调可避免误断，重刹稳定触发。 */
export const FRAGILE_BRAKE_PEDAL_THRESHOLD = 0.3;

export type SlipperyKind = Exclude<RoadHazardKind, 'nails'>;

export interface DriveControlsState {
  reversing: boolean;
  brakeFailed: boolean;
  brakeReinforced?: boolean;
  brakePressActive: boolean;
  brakePressHighSpeed: boolean;
  brakePressTime: number;
  reverseDelay: number;
  swayPhase: number;
  punctureTimer: number;
  blowoutTimer: number;
  blowoutSide: -1 | 1;
  blowoutPhase: number;
  skidTimer: number;
  skidDir: -1 | 1;
  skidKind: SlipperyKind | null;
  skidImpulsePending: boolean;
  impactSpinTimer: number;
  impactSpinDir: -1 | 1;
  impactSpinStrength: number;
  impactSpinImpulsePending: boolean;
}

export interface DriveStepOutput {
  drive: number;
  brake: number;
  sway: number;
  blowoutPull: number;
  blowoutActive: boolean;
  blowoutSide: -1 | 1;
  punctured: boolean;
  skidFactor: number;
  skidDir: -1 | 1;
  skidKind: SlipperyKind | null;
  skidImpulse: boolean;
  impactSpinFactor: number;
  impactSpinDir: -1 | 1;
  impactSpinStrength: number;
  impactSpinImpulse: boolean;
}

/** 换挡和故障只按物理步推进。油门、制动代表踏板意图，输出为带方向的驱动力比例、有效制动及临时故障扰动。 */
export class DriveControls {
  private state: DriveControlsState = this.initial();

  private initial(): DriveControlsState {
    return {
      reversing: false,
      brakeFailed: false,
      brakePressActive: false,
      brakePressHighSpeed: false,
      brakePressTime: 0,
      reverseDelay: 0.3,
      swayPhase: 0,
      punctureTimer: 0,
      blowoutTimer: 0,
      blowoutSide: 1,
      blowoutPhase: 0,
      skidTimer: 0,
      skidDir: 1,
      skidKind: null,
      skidImpulsePending: false,
      impactSpinTimer: 0,
      impactSpinDir: 1,
      impactSpinStrength: 0,
      impactSpinImpulsePending: false,
    };
  }

  get reversing() { return this.state.reversing; }
  get brakeFailed() { return this.state.brakeFailed; }
  get nailPunctured() { return this.state.punctureTimer > 0; }
  get tireBlowout() { return this.state.blowoutTimer > 0; }
  get blowoutSide() { return this.state.blowoutSide; }
  get skidding() { return this.state.skidTimer > 0; }
  get skidKind() { return this.state.skidTimer > 0 ? this.state.skidKind ?? undefined : undefined; }

  snapshot(): DriveControlsState { return { ...this.state }; }
  reset(saved?: Partial<DriveControlsState>): void {
    this.state = saved ? { ...this.initial(), ...saved } : this.initial();
  }

  /** D 险情：碾压钉子后开始延时漏气倒计时，几秒后正式爆胎。 */
  triggerNailPuncture(side: -1 | 1, delaySec = 2.2): void {
    if (this.state.punctureTimer > 0 || this.state.blowoutTimer > 0) return;
    this.state.blowoutSide = side;
    this.state.punctureTimer = Math.max(0.4, delaySec);
  }

  /** K 险情：碾压香蕉皮/积水/积雪触发明显横向侧滑失控。 */
  triggerSkid(kind: SlipperyKind, dir: -1 | 1, durationSec = 2.8): void {
    this.state.skidKind = kind;
    this.state.skidDir = dir;
    this.state.skidTimer = Math.max(this.state.skidTimer, durationSec);
    this.state.skidImpulsePending = true;
  }

  triggerRearImpact(dir: -1 | 1, closingSpeedMs: number): void {
    this.state.impactSpinDir = dir;
    this.state.impactSpinStrength = Math.max(0.55, Math.min(1.3, closingSpeedMs / 20));
    this.state.impactSpinTimer = 2.2;
    this.state.impactSpinImpulsePending = true;
  }

  repair(): void {
    if (this.state.brakeFailed) this.state.brakeReinforced = true;
    this.state.brakeFailed = false;
    this.recover();
  }

  /** 车辆一键复位时退出倒挡并清除临时失控抖动，但保留本局已触发的 V800 断刹状态。 */
  recover(): void {
    this.state.reversing = false;
    this.state.brakePressActive = false;
    this.state.brakePressHighSpeed = false;
    this.state.brakePressTime = 0;
    this.state.reverseDelay = 0.3;
    this.state.swayPhase = 0;
    this.state.punctureTimer = 0;
    this.state.blowoutTimer = 0;
    this.state.blowoutPhase = 0;
    this.state.skidTimer = 0;
    this.state.skidKind = null;
    this.state.skidImpulsePending = false;
    this.state.impactSpinTimer = 0;
    this.state.impactSpinImpulsePending = false;
  }

  step(input: ControlInput, speedMs: number, spec: VehicleSpec, dt: number): DriveStepOutput {
    const s = this.state;
    const speedKmh = Math.abs(speedMs) * 3.6;
    const throttle = Math.max(0, Math.min(1, input.throttle));
    const pedal = Math.max(0, Math.min(1, input.brake));
    if (spec.fragileBrakes && !s.brakeFailed && !s.brakeReinforced) {
      if (pedal > FRAGILE_BRAKE_PEDAL_THRESHOLD) {
        if (!s.brakePressActive) {
          s.brakePressActive = true;
          // 按踩下瞬间的车速判定，避免 105~120 km/h 重刹途中减速到 100 以下导致无法触发。
          s.brakePressHighSpeed = speedKmh - FRAGILE_BRAKE_MIN_KMH > 0.0001;
          s.brakePressTime = 0;
        }
        s.brakePressTime += dt;
        if (s.brakePressHighSpeed && s.brakePressTime - FRAGILE_BRAKE_HOLD_SEC > 0.0001) {
          s.brakeFailed = true;
        }
      } else {
        s.brakePressActive = false;
        s.brakePressHighSpeed = false;
        s.brakePressTime = 0;
      }
    } else if (s.brakePressActive) {
      s.brakePressActive = false;
      s.brakePressHighSpeed = false;
      s.brakePressTime = 0;
    }

    // 刹停后继续踩住需稍等，避免急刹时误倒车；已挂入倒挡时允许轻踩踏板精细控制倒车速度。
    const wantReverse = !s.brakeFailed && throttle < 0.05 && pedal > (s.reversing ? 0.08 : 0.5);
    if (!wantReverse) s.reverseDelay = 0.3;
    else if (speedMs > 0.25) s.reverseDelay = 1.5;
    else s.reverseDelay = Math.max(0, s.reverseDelay - dt);

    if (speedMs > 0.25 || s.brakeFailed) s.reversing = false;
    else if (wantReverse && s.reverseDelay === 0) s.reversing = true;
    else if (throttle > 0.05 && speedMs >= -0.25) s.reversing = false;

    const brakingFromReverse = s.reversing && throttle > 0.05 && speedMs < -0.25;
    const reversePower = s.reversing && wantReverse;
    const brake = s.brakeFailed || reversePower ? 0 : Math.max(pedal, brakingFromReverse ? throttle : 0);
    // 轻踩点刹时平滑过渡驱动力，允许手柄带刹微调；深踩制动时完全切断油门。
    const brakeCutoff = brake <= 0.05 ? 1 : Math.max(0, 1 - (brake - 0.05) / 0.35);
    const drive = reversePower ? -pedal : throttle * brakeCutoff;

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

    // D 险情：钉子延时漏气 -> 倒计时归零触发持续爆胎跑偏与胎面拍打抖动
    if (s.punctureTimer > 0) {
      s.punctureTimer = Math.max(0, s.punctureTimer - dt);
      if (s.punctureTimer === 0) {
        s.blowoutTimer = 5.2;
        s.blowoutPhase = 0;
      }
    }
    let blowoutPull = 0;
    if (s.blowoutTimer > 0) {
      s.blowoutTimer = Math.max(0, s.blowoutTimer - dt);
      s.blowoutPhase += dt * Math.max(8, speedKmh * 0.22);
      if (speedKmh > 12) {
        const fade = Math.min(1, s.blowoutTimer / 1.0);
        // 持续向爆胎侧拉偏 + 周期性瘪胎拍打抖动；高车速下转向灵敏，需按速度自适应幅值保证玩家反打救得回
        const speedNorm = Math.min(1, speedKmh / 140);
        const steady = (0.013 + 0.008 * (1 - speedNorm)) * fade;
        const thump = Math.sin(s.blowoutPhase) * 0.0045 * fade;
        blowoutPull = -s.blowoutSide * (steady + thump);
      }
    }

    // K 险情：香蕉皮 / 积水 / 积雪低抓地侧滑失控
    let skidFactor = 0;
    const skidImpulse = s.skidImpulsePending && s.skidTimer > 0;
    s.skidImpulsePending = false;
    if (s.skidTimer > 0) {
      s.skidTimer = Math.max(0, s.skidTimer - dt);
      skidFactor = Math.min(1, s.skidTimer / 0.85);
      if (s.skidTimer === 0) s.skidKind = null;
    }

    const impactSpinImpulse = s.impactSpinImpulsePending && s.impactSpinTimer > 0;
    s.impactSpinImpulsePending = false;
    const impactSpinFactor = Math.min(1, s.impactSpinTimer / 0.9);
    s.impactSpinTimer = Math.max(0, s.impactSpinTimer - dt);

    return {
      drive,
      brake,
      sway,
      blowoutPull,
      blowoutActive: s.blowoutTimer > 0,
      blowoutSide: s.blowoutSide,
      punctured: s.punctureTimer > 0,
      skidFactor,
      skidDir: s.skidDir,
      skidKind: s.skidKind,
      skidImpulse,
      impactSpinFactor,
      impactSpinDir: s.impactSpinDir,
      impactSpinStrength: s.impactSpinStrength,
      impactSpinImpulse,
    };
  }
}
