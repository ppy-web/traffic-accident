import type { SimReadonlyState } from '../../core/Simulation';

interface VibrationLike {
  playEffect?: (
    type: 'dual-rumble',
    params: { startDelay?: number; duration: number; weakMagnitude: number; strongMagnitude: number },
  ) => Promise<unknown> | unknown;
  reset?: () => Promise<unknown> | unknown;
}

type RumblePad = { vibrationActuator?: VibrationLike | null } | null;

/**
 * 原生双马达震动反馈（安全特性检测，无震动能力时静默降级）。
 * - 碰撞、爆炸、断刹、扎钉、爆胎、侧滑与奖励反馈均复用 Simulation 状态边沿；
 * - 遵循「减弱速度动效」设置，暂停/结束/失焦时立即停振。
 */
export class GamepadHaptics {
  private lastImpactCount = 0;
  private lastExplosionId = 0;
  private lastRewardId = 0;
  private prevBrakeFailed = false;
  private prevPunctured = false;
  private prevBlowout = false;
  private prevSkidding = false;
  private lastContinuousAt = -Infinity;
  private lastPad: RumblePad = null;

  reset(state?: SimReadonlyState): void {
    this.stop();
    this.lastImpactCount = state ? state.impacts.length : 0;
    this.lastExplosionId = state?.lastExplosion?.id ?? 0;
    this.lastRewardId = state?.arcade.popup?.id ?? 0;
    this.prevBrakeFailed = !!state?.pose.brakeFailed;
    this.prevPunctured = !!state?.pose.nailPunctured;
    this.prevBlowout = !!state?.pose.tireBlowout;
    this.prevSkidding = !!state?.pose.skidding;
    this.lastContinuousAt = -Infinity;
  }

  stop(pad: RumblePad = this.lastPad): void {
    try {
      const result = pad?.vibrationActuator?.reset?.();
      if (result && typeof (result as Promise<unknown>).catch === 'function') {
        void (result as Promise<unknown>).catch(() => {});
      }
    } catch {
      // 忽略不支持或已断开的手柄震动异常
    }
  }

  update(
    pad: RumblePad,
    state: SimReadonlyState,
    activeDrive: boolean,
    reducedMotion: boolean,
    now = performance.now(),
    controls?: { throttle: number; brake: number; boost?: boolean },
  ): void {
    if (this.lastPad && this.lastPad !== pad) this.stop(this.lastPad);
    this.lastPad = pad;

    if (!activeDrive || state.demo || state.replay || state.result || state.timeScale === 0) {
      this.stop(pad);
      this.syncBaselines(state);
      return;
    }

    // 若新局/练习重置导致数组长度变小，先对齐计数避免漏检或误震。
    if (state.impacts.length < this.lastImpactCount) this.lastImpactCount = 0;
    const hasNewImpact = this.lastImpactCount < state.impacts.length;
    let maxImpulse = 0;
    while (this.lastImpactCount < state.impacts.length) {
      const hit = state.impacts[this.lastImpactCount++]!;
      if (hit.peakImpulse > maxImpulse) maxImpulse = hit.peakImpulse;
    }

    const exp = state.lastExplosion;
    const newExplosion = !!exp && exp.id !== this.lastExplosionId;
    if (exp) this.lastExplosionId = exp.id;

    const popup = state.arcade.popup;
    const newReward = !!popup && popup.id !== this.lastRewardId;
    if (popup) this.lastRewardId = popup.id;

    const brakeFailed = !!state.pose.brakeFailed;
    const newBrakeFail = brakeFailed && !this.prevBrakeFailed;
    this.prevBrakeFailed = brakeFailed;

    const punctured = !!state.pose.nailPunctured;
    const newPuncture = punctured && !this.prevPunctured;
    this.prevPunctured = punctured;

    const blowout = !!state.pose.tireBlowout;
    const newBlowout = blowout && !this.prevBlowout;
    this.prevBlowout = blowout;

    const skidding = !!state.pose.skidding;
    const newSkid = skidding && !this.prevSkidding;
    this.prevSkidding = skidding;

    if (!pad?.vibrationActuator?.playEffect || reducedMotion) return;

    const brakeOpening = controls?.brake ?? 0;
    const throttleOpening = controls?.throttle ?? 0;
    const absBrake = !brakeFailed && brakeOpening > 0.72 && state.pose.speedKmh > 65;
    const boostSurge = !!controls?.boost && throttleOpening > 0.5 && state.pose.speedKmh > 120;

    // 优先级：爆炸 > 碰撞 > 爆胎 > 断刹 > 侧滑触发 > 扎钉 > 奖励轻震 > 持续路感与踏板微震
    if (newExplosion) {
      this.pulse(pad, 360, 0.95, 0.8);
    } else if (hasNewImpact) {
      const strength = Math.max(0.22, Math.min(1, maxImpulse / 14000));
      this.pulse(pad, Math.round(110 + strength * 210), strength, Math.min(1, strength * 0.85));
    } else if (newBlowout) {
      this.pulse(pad, 320, 0.88, 0.72);
    } else if (newBrakeFail) {
      this.pulse(pad, 240, 0.7, 0.45);
    } else if (newSkid) {
      this.pulse(pad, 200, 0.36, 0.6);
    } else if (newPuncture) {
      this.pulse(pad, 95, 0.2, 0.55);
    } else if (newReward && popup) {
      if (popup.tone === 'smash') this.pulse(pad, 150, 0.55, 0.45);
      else if (popup.tone === 'nearMiss') this.pulse(pad, 65, 0.08, 0.28);
    } else if ((skidding || blowout) && state.pose.speedKmh > 18 && now - this.lastContinuousAt >= 160) {
      this.lastContinuousAt = now;
      if (blowout) this.pulse(pad, 110, 0.28, 0.18);
      else this.pulse(pad, 110, 0.1, 0.24);
    } else if (absBrake && now - this.lastContinuousAt >= 140) {
      this.lastContinuousAt = now;
      const intensity = Math.min(1, (brakeOpening - 0.72) / 0.28);
      this.pulse(pad, 75, 0.08 + intensity * 0.16, 0.14 + intensity * 0.18);
    } else if (boostSurge && now - this.lastContinuousAt >= 180) {
      this.lastContinuousAt = now;
      this.pulse(pad, 95, 0.06 + throttleOpening * 0.08, 0.05 + throttleOpening * 0.06);
    }
  }

  private syncBaselines(state: SimReadonlyState): void {
    this.lastImpactCount = state.impacts.length;
    this.lastExplosionId = state.lastExplosion?.id ?? 0;
    this.lastRewardId = state.arcade.popup?.id ?? 0;
    this.prevBrakeFailed = !!state.pose.brakeFailed;
    this.prevPunctured = !!state.pose.nailPunctured;
    this.prevBlowout = !!state.pose.tireBlowout;
    this.prevSkidding = !!state.pose.skidding;
  }

  private pulse(pad: RumblePad, duration: number, strongMagnitude: number, weakMagnitude: number): void {
    try {
      const result = pad?.vibrationActuator?.playEffect?.('dual-rumble', {
        startDelay: 0,
        duration,
        strongMagnitude: Math.max(0, Math.min(1, strongMagnitude)),
        weakMagnitude: Math.max(0, Math.min(1, weakMagnitude)),
      });
      if (result && typeof (result as Promise<unknown>).catch === 'function') {
        void (result as Promise<unknown>).catch(() => {});
      }
    } catch {
      // 忽略浏览器权限或设备断开抛出的异常
    }
  }
}
