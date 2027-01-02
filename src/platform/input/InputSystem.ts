import type { ControlInput } from '../../core/types';
import { emptyNav, GamepadDriver, type GamepadNavEvents } from './GamepadSupport';

export interface EdgeActions {
  switchView: boolean;
  pause: boolean;
  slowmo: boolean;
  recover: boolean;
  siren: boolean;
  bgm: boolean;
  useItem: boolean;
  cycleItem: boolean;
}

export interface UnifiedInputFrame {
  controls: ControlInput;
  horn: boolean;
  actions: EdgeActions;
}

/**
 * 将触屏转向区的归一化横向偏移 [-1..1] 映射为渐进精细转向值 [-1..1]：
 * - 中心死区防误抖，便于直行微调回正；
 * - 内侧区域线性与幂次混合，高速下可做 5%~40% 精细微调；
 * - 外侧边缘区域（>= fullLockAt）舒适满舵，紧急变道不拖沓。
 */
export function computeTouchSteer(
  offsetNorm: number,
  deadzone = 0.08,
  fullLockAt = 0.88,
  exponent = 1.55,
): number {
  if (!Number.isFinite(offsetNorm)) return 0;
  const clamped = Math.max(-1, Math.min(1, offsetNorm));
  const abs = Math.abs(clamped);
  if (abs <= deadzone) return 0;
  const span = Math.max(0.01, fullLockAt - deadzone);
  const t = Math.min(1, (abs - deadzone) / span);
  const mag = 0.36 * t + 0.64 * Math.pow(t, exponent);
  return Math.sign(clamped) * Math.min(1, mag);
}

/**
 * 统一输入层（对应 doc/plan.md §4 & doc/architecture.md §5.11）
 * 键盘、移动端触屏与原生手柄同时可用、无需切换模式，支持左手转向同时右手制动/加速。
 */
export class InputSystem {
  private readonly taps = new Map<string, number>();
  private readonly keysDown = new Set<string>();
  private readonly gamepad = new GamepadDriver();
  private latestNav = emptyNav();
  private touchAnalogSteer: number | null = null;
  private touchAnalogTap: { value: number; expiry: number } | null = null;
  private readonly touchState = {
    left: false,
    right: false,
    throttle: false,
    brake: false,
    horn: false,
  };
  private pendingActions: EdgeActions = {
    switchView: false,
    pause: false,
    slowmo: false,
    recover: false,
    siren: false,
    bgm: false,
    useItem: false,
    cycleItem: false,
  };

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (e.target instanceof Element) {
      if (e.target.closest('dialog')) return;
      // 保留滑块的方向键和菜单按钮的空格行为。拖完回放进度仍可用 C 切镜。
      const replayView = e.code === 'KeyC' && e.target.matches('#replay-seek');
      if (!replayView && e.code !== 'Escape' && e.target.closest('input,select,#showroom,#result-sheet')) return;
      if (e.code === 'Space' && e.target.closest('button') && !e.target.closest('.hud-layer')) return;
    }
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
    if (!e.repeat) {
      this.taps.set(e.code, performance.now() + 75);
      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.code === 'KeyF') this.pendingActions.useItem = true;
        if (e.code === 'KeyQ') this.pendingActions.cycleItem = true;
      }
      if (e.code === 'KeyC') this.pendingActions.switchView = true;
      if (e.code === 'Escape') this.pendingActions.pause = true;
      if (e.code === 'Space') this.pendingActions.slowmo = true;
      if (e.code === 'KeyR' && !e.ctrlKey && !e.metaKey && !e.altKey) this.pendingActions.recover = true;
      if (e.code === 'KeyH' && !e.ctrlKey && !e.metaKey && !e.altKey) this.pendingActions.siren = true;
      if (e.code === 'KeyE' && !e.ctrlKey && !e.metaKey && !e.altKey) this.taps.set('KeyE', performance.now() + 95);
    }
    this.keysDown.add(e.code);
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.keysDown.delete(e.code);
  };

  readonly clear = (): void => {
    this.taps.clear();
    this.pendingActions = { switchView: false, pause: false, slowmo: false, recover: false, siren: false, bgm: false, useItem: false, cycleItem: false };
    this.keysDown.clear();
    this.touchAnalogSteer = null;
    this.touchAnalogTap = null;
    this.touchState.left = false;
    this.touchState.right = false;
    this.touchState.throttle = false;
    this.touchState.brake = false;
    this.touchState.horn = false;
    // 保留手柄 prevButtons，仅锁定当前按住的按键直至松开，避免暂停/恢复循环触发。
    this.gamepad.suppressHeld();
  };

  get gamepadConnected(): boolean {
    return this.gamepad.connected;
  }

  get activeGamepad(): Gamepad | null {
    return this.gamepad.activeGamepad;
  }

  get latestGamepadNav(): GamepadNavEvents {
    return this.latestNav;
  }

  suppressHeldGamepad(): void {
    this.gamepad.suppressHeld();
  }

  onGamepadChange(listener: (connected: boolean, pad: Gamepad | null) => void): () => void {
    return this.gamepad.onConnectionChange(listener);
  }

  attach(target: Window = window): void {
    target.addEventListener('keydown', this.onKeyDown);
    target.addEventListener('keyup', this.onKeyUp);
    target.addEventListener('blur', this.clear);
    this.gamepad.attach(target);
  }

  detach(target: Window = window): void {
    target.removeEventListener('keydown', this.onKeyDown);
    target.removeEventListener('keyup', this.onKeyUp);
    target.removeEventListener('blur', this.clear);
    this.gamepad.detach(target);
  }

  setTouchButton(button: 'left' | 'right' | 'throttle' | 'brake' | 'horn', pressed: boolean): void {
    if (pressed && (button === 'left' || button === 'right')) {
      this.taps.delete(button === 'left' ? 'right' : 'left');
      this.touchAnalogSteer = null;
      this.touchAnalogTap = null;
    }
    if (pressed) this.taps.set(button, performance.now() + (button === 'horn' ? 95 : 75));
    this.touchState[button] = pressed;
  }

  /** 设置移动端精细模拟转向输入（-1 左满舵 .. 0 直行 .. +1 右满舵；null 表示抬手释放）。 */
  setTouchSteer(value: number | null): void {
    if (value === null || !Number.isFinite(value)) {
      this.touchAnalogSteer = null;
      return;
    }
    const clamped = Math.max(-1, Math.min(1, value));
    this.touchState.left = false;
    this.touchState.right = false;
    this.taps.delete('left');
    this.taps.delete('right');
    this.touchAnalogSteer = clamped;
    if (Math.abs(clamped) > 0.01) {
      this.touchAnalogTap = { value: clamped, expiry: performance.now() + 75 };
    } else {
      this.touchAnalogTap = null;
    }
  }

  triggerAction(action: keyof EdgeActions): void {
    this.pendingActions[action] = true;
  }

  sample(options?: { uiActive?: boolean; now?: number }): UnifiedInputFrame {
    const now = options?.now ?? performance.now();
    const uiActive = options?.uiActive === true;
    const pad = this.gamepad.sample(now);
    this.latestNav = pad.nav;

    const active = (key: string) => this.keysDown.has(key) || this.taps.has(key);
    const keyThrottle = active('KeyW') || active('ArrowUp');
    const keyBrake = active('KeyS') || active('ArrowDown');
    const keyLeft = active('KeyA') || active('ArrowLeft');
    const keyRight = active('KeyD') || active('ArrowRight');
    const keyBoost = active('ShiftLeft') || active('ShiftRight');
    const keyHorn = active('KeyE');

    const padThrottle = uiActive ? 0 : pad.controls.throttle;
    const padBrake = uiActive ? 0 : pad.controls.brake;
    const padSteer = uiActive ? 0 : pad.controls.steer;
    const padBoost = !uiActive && !!pad.controls.boost;
    const padHorn = !uiActive && pad.horn;

    const digitalThrottle = keyThrottle || this.touchState.throttle || active('throttle') ? 1 : 0;
    const digitalBrake = keyBrake || this.touchState.brake || active('brake') ? 1 : 0;
    const left = keyLeft || this.touchState.left || active('left') ? 1 : 0;
    const right = keyRight || this.touchState.right || active('right') ? 1 : 0;
    const digitalSteer = right - left;
    const touchSteer = uiActive
      ? 0
      : this.touchAnalogSteer !== null
        ? this.touchAnalogSteer
        : this.touchAnalogTap && now < this.touchAnalogTap.expiry
          ? this.touchAnalogTap.value
          : 0;
    if (this.touchAnalogTap && now >= this.touchAnalogTap.expiry) {
      this.touchAnalogTap = null;
    }
    const horn = !uiActive && (keyHorn || this.touchState.horn || active('horn') || padHorn);

    const throttle = Math.max(digitalThrottle, padThrottle);
    const brake = Math.max(digitalBrake, padBrake);
    const steer = Math.max(-1, Math.min(1, digitalSteer + touchSteer + padSteer));

    for (const [key, expiry] of this.taps) if (now >= expiry) this.taps.delete(key);
    const actions = {
      switchView: this.pendingActions.switchView || (!uiActive && pad.actions.switchView),
      pause: this.pendingActions.pause || (!uiActive && pad.actions.pause),
      slowmo: this.pendingActions.slowmo || (!uiActive && pad.actions.slowmo),
      recover: this.pendingActions.recover || (!uiActive && pad.actions.recover),
      siren: this.pendingActions.siren || (!uiActive && pad.actions.siren),
      useItem: !uiActive && (this.pendingActions.useItem || pad.actions.useItem),
      cycleItem: !uiActive && (this.pendingActions.cycleItem || pad.actions.cycleItem),
      bgm: this.pendingActions.bgm || (!uiActive && pad.actions.bgm),
    };
    this.pendingActions.switchView = false;
    this.pendingActions.pause = false;
    this.pendingActions.slowmo = false;
    this.pendingActions.recover = false;
    this.pendingActions.siren = false;
    this.pendingActions.bgm = false;
    this.pendingActions.useItem = false;
    this.pendingActions.cycleItem = false;

    return {
      controls: {
        throttle,
        brake,
        steer, // -1 左转，+1 右转
        boost: keyBoost || padBoost,
      },
      horn,
      actions,
    };
  }
}
