import type { ControlInput } from '../../core/types';

export interface EdgeActions {
  switchView: boolean;
  pause: boolean;
  slowmo: boolean;
  recover: boolean;
  siren: boolean;
}

export interface UnifiedInputFrame {
  controls: ControlInput;
  actions: EdgeActions;
}

/**
 * 统一输入层（对应 doc/plan.md §4 & doc/architecture.md §5.11）
 * 键盘与移动端触屏按钮同时可用、无需切换模式，支持左手转向同时右手制动/加速。
 */
export class InputSystem {
  private readonly taps = new Map<string, number>();
  private readonly keysDown = new Set<string>();
  private readonly touchState = {
    left: false,
    right: false,
    throttle: false,
    brake: false,
  };
  private pendingActions: EdgeActions = {
    switchView: false,
    pause: false,
    slowmo: false,
    recover: false,
    siren: false,
  };

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (e.target instanceof Element) {
      if (e.target.closest('dialog')) return;
      // 保留滑块的方向键和菜单按钮的空格行为。拖完回放进度仍可用 C 切镜。
      const replayView = e.code === 'KeyC' && e.target.matches('#replay-seek');
      if (!replayView && e.code !== 'Escape' && e.target.closest('input,select,#showroom')) return;
      if (e.code === 'Space' && e.target.closest('button') && !e.target.closest('.hud-layer')) return;
    }
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
    if (!e.repeat) {
      this.taps.set(e.code, performance.now() + 75);
      if (e.code === 'KeyC') this.pendingActions.switchView = true;
      if (e.code === 'Escape') this.pendingActions.pause = true;
      if (e.code === 'Space') this.pendingActions.slowmo = true;
      if (e.code === 'KeyR' && !e.ctrlKey && !e.metaKey && !e.altKey) this.pendingActions.recover = true;
      if (e.code === 'KeyH' && !e.ctrlKey && !e.metaKey && !e.altKey) this.pendingActions.siren = true;
    }
    this.keysDown.add(e.code);
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.keysDown.delete(e.code);
  };

  readonly clear = (): void => {
    this.taps.clear();
    this.pendingActions = { switchView: false, pause: false, slowmo: false, recover: false, siren: false };
    this.keysDown.clear();
    this.touchState.left = false;
    this.touchState.right = false;
    this.touchState.throttle = false;
    this.touchState.brake = false;
  };

  attach(target: Window = window): void {
    target.addEventListener('keydown', this.onKeyDown);
    target.addEventListener('keyup', this.onKeyUp);
    target.addEventListener('blur', this.clear);
  }

  detach(target: Window = window): void {
    target.removeEventListener('keydown', this.onKeyDown);
    target.removeEventListener('keyup', this.onKeyUp);
    target.removeEventListener('blur', this.clear);
  }

  setTouchButton(button: 'left' | 'right' | 'throttle' | 'brake', pressed: boolean): void {
    if (pressed && (button === 'left' || button === 'right')) this.taps.delete(button === 'left' ? 'right' : 'left');
    if (pressed) this.taps.set(button, performance.now() + 75);
    this.touchState[button] = pressed;
  }

  triggerAction(action: keyof EdgeActions): void {
    this.pendingActions[action] = true;
  }

  sample(): UnifiedInputFrame {
    const now = performance.now();
    const active = (key: string) => this.keysDown.has(key) || this.taps.has(key);
    const keyThrottle = active('KeyW') || active('ArrowUp');
    const keyBrake = active('KeyS') || active('ArrowDown');
    const keyLeft = active('KeyA') || active('ArrowLeft');
    const keyRight = active('KeyD') || active('ArrowRight');
    const keyBoost = active('ShiftLeft') || active('ShiftRight');

    const throttle = keyThrottle || this.touchState.throttle || active('throttle') ? 1 : 0;
    const brake = keyBrake || this.touchState.brake || active('brake') ? 1 : 0;
    const left = keyLeft || this.touchState.left || active('left') ? 1 : 0;
    const right = keyRight || this.touchState.right || active('right') ? 1 : 0;

    for (const [key, expiry] of this.taps) if (now >= expiry) this.taps.delete(key);
    const actions = { ...this.pendingActions };
    this.pendingActions.switchView = false;
    this.pendingActions.pause = false;
    this.pendingActions.slowmo = false;
    this.pendingActions.recover = false;
    this.pendingActions.siren = false;

    return {
      controls: {
        throttle,
        brake,
        steer: right - left, // -1 左转，+1 右转
        boost: keyBoost,
      },
      actions,
    };
  }
}
