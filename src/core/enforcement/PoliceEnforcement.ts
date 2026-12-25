import type { PoliceAlertState } from '../model';

/** 轻微剐蹭警车：红光轻微闪烁 + 警笛 + 「您已被通缉」持续秒数（可继续驾驶） */
export const POLICE_WANTED_SEC = 3.8;
/** 撞飞警车后：屏幕持续闪烁红光 + 警笛，经此延时后屏幕正中弹出「您已被逮捕」 */
export const POLICE_ARREST_DELAY_SEC = 2.4;
/** 屏幕正中「您已被逮捕」停留秒数，随后自动进入结算页 */
export const POLICE_ARREST_BANNER_SEC = 1.8;

export const EMPTY_POLICE_ALERT: PoliceAlertState = { status: 'none', remaining: 0, duration: 0, seq: 0 };

/**
 * 巡逻警车通缉 / 撞飞逮捕倒计时状态机。
 */
export class PoliceEnforcement {
  private current: PoliceAlertState = { ...EMPTY_POLICE_ALERT };

  get status(): PoliceAlertState['status'] {
    return this.current.status;
  }

  get isArrestActive(): boolean {
    return this.current.status === 'arresting' || this.current.status === 'arrested';
  }

  get isArrestPending(): boolean {
    return this.current.status === 'arresting'
      || (this.current.status === 'arrested' && this.current.remaining > 0);
  }

  get isArrestDone(): boolean {
    return this.current.status === 'arrested' && this.current.remaining <= 0;
  }

  snapshot(): PoliceAlertState {
    return { ...this.current };
  }

  reset(): void {
    this.current = { ...EMPTY_POLICE_ALERT };
  }

  triggerWanted(): void {
    if (this.isArrestActive) return;
    this.current = {
      status: 'wanted',
      remaining: POLICE_WANTED_SEC,
      duration: POLICE_WANTED_SEC,
      seq: this.current.seq + 1,
    };
  }

  triggerArrest(): void {
    if (this.isArrestActive) return;
    this.current = {
      status: 'arresting',
      remaining: POLICE_ARREST_DELAY_SEC,
      duration: POLICE_ARREST_DELAY_SEC,
      seq: this.current.seq + 1,
    };
  }

  /** 推进一步警报倒计时；返回 true 表示本帧刚进入 arrested 状态（需精确采样）。 */
  step(h: number): boolean {
    if (this.current.status === 'wanted') {
      this.current.remaining = Math.max(0, this.current.remaining - h);
      if (this.current.remaining <= 0) {
        this.current = { status: 'none', remaining: 0, duration: 0, seq: this.current.seq };
      }
      return false;
    }
    if (this.current.status === 'arresting') {
      this.current.remaining = Math.max(0, this.current.remaining - h);
      if (this.current.remaining <= 0) {
        this.current = {
          status: 'arrested',
          remaining: POLICE_ARREST_BANNER_SEC,
          duration: POLICE_ARREST_BANNER_SEC,
          seq: this.current.seq + 1,
        };
        return true;
      }
      return false;
    }
    if (this.current.status === 'arrested') {
      this.current.remaining = Math.max(0, this.current.remaining - h);
    }
    return false;
  }
}
