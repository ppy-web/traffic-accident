import type { ControlInput } from '../../core/types';

export type NavDirection = 'up' | 'down' | 'left' | 'right';

export interface GamepadEdgeActions {
  switchView: boolean;
  pause: boolean;
  slowmo: boolean;
  recover: boolean;
  siren: boolean;
  bgm: boolean;
  useItem: boolean;
  cycleItem: boolean;
}

export interface GamepadNavEvents {
  /** 本帧触发的方向导航（已含 D-Pad / 左摇杆连发节流） */
  direction: NavDirection | null;
  confirm: boolean;
  back: boolean;
  x: boolean;
  start: boolean;
  view: boolean;
  select: boolean;
  l3: boolean;
  r3: boolean;
  dpadDown: boolean;
  prevPaint: boolean;
  nextPaint: boolean;
  prevTab: boolean;
  nextTab: boolean;
  /** 左/右扳机模拟量（0..1，已应用死区），用于回放丝滑快退/快进 */
  lt: number;
  rt: number;
  /** 右摇杆（-1..1，已应用死区），X 用于结算页旋转 3D 展车，Y 用于滚动长列表 */
  rightStickX: number;
  rightStickY: number;
  /** 本帧是否产生了任意主动手柄操作（用于切换按钮提示与音频解锁） */
  anyActivity: boolean;
}

export interface GamepadSample {
  connected: boolean;
  id: string;
  controls: ControlInput;
  horn: boolean;
  actions: GamepadEdgeActions;
  nav: GamepadNavEvents;
  /** 当前活跃的手柄对象，供震动反馈模块复用 */
  gamepad: Gamepad | null;
}

export interface GamepadConfig {
  stickDeadzone: number;
  steerExponent: number;
  steerLinearBlend: number;
  axialAntiDrift: number;
  triggerDeadzone: number;
  triggerOuterSaturation: number;
  pedalExponent: number;
  pedalLinearBlend: number;
  navThreshold: number;
  navInitialDelayMs: number;
  navRepeatIntervalMs: number;
}

const DEFAULT_CONFIG: GamepadConfig = {
  stickDeadzone: 0.14,
  steerExponent: 2.15,
  steerLinearBlend: 0.18,
  axialAntiDrift: 0.025,
  triggerDeadzone: 0.06,
  triggerOuterSaturation: 0.96,
  pedalExponent: 1.65,
  pedalLinearBlend: 0.35,
  navThreshold: 0.55,
  navInitialDelayMs: 380,
  navRepeatIntervalMs: 130,
};

/** W3C Standard Gamepad（Xbox / 八位堂 XInput / DualSense 等）键位索引 */
export const PAD_BUTTON = {
  A: 0,
  B: 1,
  X: 2,
  Y: 3,
  LB: 4,
  RB: 5,
  LT: 6,
  RT: 7,
  VIEW: 8,
  MENU: 9,
  L3: 10,
  R3: 11,
  DPAD_UP: 12,
  DPAD_DOWN: 13,
  DPAD_LEFT: 14,
  DPAD_RIGHT: 15,
} as const;

const ACTIVITY_AXIS_THRESHOLD = 0.35;
const ACTIVITY_BUTTON_THRESHOLD = 0.25;
const TRIGGER_PRESS_THRESHOLD = 0.3;

export function applyTriggerDeadzone(raw: number, deadzone = DEFAULT_CONFIG.triggerDeadzone): number {
  if (!Number.isFinite(raw)) return 0;
  const clamped = Math.max(0, Math.min(1, raw));
  if (clamped <= deadzone) return 0;
  return Math.min(1, (clamped - deadzone) / (1 - deadzone));
}

export function applyRadialDeadzone(
  rawX: number,
  rawY: number,
  deadzone = DEFAULT_CONFIG.stickDeadzone,
): { x: number; y: number } {
  const x = Number.isFinite(rawX) ? rawX : 0;
  const y = Number.isFinite(rawY) ? rawY : 0;
  const mag = Math.hypot(x, y);
  if (mag <= deadzone) return { x: 0, y: 0 };
  const scaled = Math.min(1, (mag - deadzone) / (1 - deadzone)) / mag;
  return { x: x * scaled, y: y * scaled };
}

/**
 * 渐进式扳机油门/刹车开度曲线：
 * - 低行程提供更细腻的定速巡航与轻踩点刹控制；
 * - 顶部保留外死区饱和（默认 0.96），确保略有磨损的实体扳机也能稳定踩满 100%。
 */
export function curvePedal(
  value: number,
  exponent = DEFAULT_CONFIG.pedalExponent,
  linearBlend = DEFAULT_CONFIG.pedalLinearBlend,
  outerSaturation = DEFAULT_CONFIG.triggerOuterSaturation,
): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  const sat = Math.max(0.1, Math.min(1, outerSaturation));
  const t = Math.min(1, value / sat);
  const blend = Math.max(0, Math.min(1, linearBlend));
  return Math.min(1, blend * t + (1 - blend) * Math.pow(t, exponent));
}

export function curveSteering(
  value: number,
  exponent = DEFAULT_CONFIG.steerExponent,
  linearBlend = DEFAULT_CONFIG.steerLinearBlend,
): number {
  if (!Number.isFinite(value) || value === 0) return 0;
  const clamped = Math.max(-1, Math.min(1, value));
  const abs = Math.abs(clamped);
  const blend = Math.max(0, Math.min(1, linearBlend));
  const mag = blend * abs + (1 - blend) * Math.pow(abs, exponent);
  return Math.sign(clamped) * Math.min(1, mag);
}

function emptyActions(): GamepadEdgeActions {
  return { switchView: false, pause: false, slowmo: false, recover: false, siren: false, bgm: false, useItem: false, cycleItem: false };
}

export function emptyNav(): GamepadNavEvents {
  return {
    direction: null,
    confirm: false,
    back: false,
    x: false,
    start: false,
    view: false,
    select: false,
    l3: false,
    r3: false,
    dpadDown: false,
    prevPaint: false,
    nextPaint: false,
    prevTab: false,
    nextTab: false,
    lt: 0,
    rt: 0,
    rightStickX: 0,
    rightStickY: 0,
    anyActivity: false,
  };
}

function emptySample(connected = false, id = '', gamepad: Gamepad | null = null): GamepadSample {
  return {
    connected,
    id,
    controls: { throttle: 0, brake: 0, steer: 0, boost: false },
    horn: false,
    actions: emptyActions(),
    nav: emptyNav(),
    gamepad,
  };
}

function buttonValue(pad: Gamepad, index: number): number {
  const b = pad.buttons[index];
  if (!b) return 0;
  if (Number.isFinite(b.value) && b.value > 0) return b.value;
  return b.pressed ? 1 : 0;
}

function buttonPressed(pad: Gamepad, index: number): boolean {
  const b = pad.buttons[index];
  if (!b) return false;
  return b.pressed || (Number.isFinite(b.value) && b.value > TRIGGER_PRESS_THRESHOLD);
}

function axisValue(pad: Gamepad, index: number): number {
  const v = pad.axes[index];
  return Number.isFinite(v) ? v! : 0;
}

function hasPadActivity(pad: Gamepad): boolean {
  for (let i = 0; i < pad.buttons.length; i++) {
    const b = pad.buttons[i];
    if (b && (b.pressed || (Number.isFinite(b.value) && b.value > ACTIVITY_BUTTON_THRESHOLD))) return true;
  }
  for (let i = 0; i < Math.min(pad.axes.length, 4); i++) {
    const v = pad.axes[i];
    if (v !== undefined && Number.isFinite(v) && Math.abs(v) > ACTIVITY_AXIS_THRESHOLD) return true;
  }
  return false;
}

/**
 * 原生 Gamepad API 驱动（零第三方依赖、与 InputComponent 同帧采样，不开独立 rAF 循环）。
 * - 自动在多手柄（如系统存在空闲虚拟手柄）中选择最近有操作的手柄；
 * - 左摇杆使用圆形死区 + 指数转向曲线，LT/RT 支持线性模拟量并规避 V800 轻微误触断刹；
 * - 通过 suppressedButtons 防止切换页面/暂停时按住不放导致输入穿透或死循环。
 */
export class GamepadDriver {
  private readonly cfg: GamepadConfig;
  private readonly getPads: () => readonly (Gamepad | null)[];
  private activeIndex: number | null = null;
  private activePad: Gamepad | null = null;
  private prevButtons: boolean[] = [];
  private suppressedButtons = new Set<number>();
  private lastDir: NavDirection | null = null;
  private nextRepeatAt = 0;
  /** 记录非标准手柄已观察到负向休息位的模拟扳机轴（-1..+1 -> 0..1），防止普通摇杆轴误触发油门/刹车。 */
  private readonly analogTriggerAxes = new Set<number>();
  private readonly connectionListeners = new Set<(connected: boolean, pad: Gamepad | null) => void>();

  private readonly onConnected = (e: GamepadEvent): void => {
    const pad = e.gamepad;
    if (this.activeIndex === null) {
      this.selectPad(pad);
    }
    this.notifyConnection();
  };

  private readonly onDisconnected = (e: GamepadEvent): void => {
    if (this.activeIndex === e.gamepad.index) {
      this.activeIndex = null;
      this.activePad = null;
      this.resetTracking();
    }
    this.notifyConnection();
  };

  constructor(
    config: Partial<GamepadConfig> = {},
    getPads: () => readonly (Gamepad | null)[] = () => {
      if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return [];
      try {
        return navigator.getGamepads() ?? [];
      } catch {
        return [];
      }
    },
  ) {
    this.cfg = { ...DEFAULT_CONFIG, ...config };
    this.getPads = getPads;
  }

  get connected(): boolean {
    return this.activePad !== null;
  }

  get activeGamepad(): Gamepad | null {
    return this.activePad;
  }

  onConnectionChange(listener: (connected: boolean, pad: Gamepad | null) => void): () => void {
    this.connectionListeners.add(listener);
    listener(this.connected, this.activePad);
    return () => this.connectionListeners.delete(listener);
  }

  attach(target: Window = window): void {
    target.addEventListener('gamepadconnected', this.onConnected as EventListener);
    target.addEventListener('gamepaddisconnected', this.onDisconnected as EventListener);
    // 若加载前已连接并曾激活过手柄，挂载时立即探测一次。
    const pad = this.resolveActivePad(this.getPads());
    if (pad) this.notifyConnection();
  }

  detach(target: Window = window): void {
    target.removeEventListener('gamepadconnected', this.onConnected as EventListener);
    target.removeEventListener('gamepaddisconnected', this.onDisconnected as EventListener);
    this.activeIndex = null;
    this.activePad = null;
    this.resetTracking();
  }

  /**
   * 锁定当前仍按住的手柄按键直到松开，防止暂停/复位/切页后同一次按键继续触发下一界面或驾驶动作。
   * 保留 prevButtons 以避免下帧把持续按住误判为新的按下边沿。
   */
  suppressHeld(): void {
    const pad = this.activePad;
    if (!pad) {
      this.suppressedButtons.clear();
      return;
    }
    for (let i = 0; i < pad.buttons.length; i++) {
      const isTrigger = i === PAD_BUTTON.LT || i === PAD_BUTTON.RT;
      const held = isTrigger
        ? applyTriggerDeadzone(buttonValue(pad, i), this.cfg.triggerDeadzone) > 0
        : buttonPressed(pad, i);
      if (held) this.suppressedButtons.add(i);
    }
  }

  private resetTracking(): void {
    this.prevButtons = [];
    this.suppressedButtons.clear();
    this.analogTriggerAxes.clear();
    this.lastDir = null;
    this.nextRepeatAt = 0;
  }

  private readTrigger(pad: Gamepad, buttonIndex: number, fallbackAxisIndex: number): number {
    const btnVal = buttonValue(pad, buttonIndex);
    if (pad.mapping === 'standard' || btnVal > 0 && btnVal < 1) return btnVal;
    const rawAxis = pad.axes[fallbackAxisIndex];
    if (rawAxis !== undefined && Number.isFinite(rawAxis)) {
      if (rawAxis < -0.5) this.analogTriggerAxes.add(fallbackAxisIndex);
      if (this.analogTriggerAxes.has(fallbackAxisIndex)) {
        return Math.max(btnVal, Math.max(0, Math.min(1, (rawAxis + 1) * 0.5)));
      }
    }
    return btnVal;
  }

  private selectPad(pad: Gamepad): void {
    if (this.activeIndex === pad.index) {
      this.activePad = pad;
      return;
    }
    this.activeIndex = pad.index;
    this.activePad = pad;
    this.resetTracking();
  }

  private resolveActivePad(pads: readonly (Gamepad | null)[]): Gamepad | null {
    const connected: Gamepad[] = [];
    for (const p of pads) {
      if (p && p.connected !== false) connected.push(p);
    }
    if (!connected.length) {
      if (this.activePad) {
        this.activeIndex = null;
        this.activePad = null;
        this.resetTracking();
        this.notifyConnection();
      }
      return null;
    }

    const prevPad = this.activePad;
    // 若任意其他已连接手柄出现了主动输入，立即切换过去（规避系统空闲虚拟手柄占用 0 号槽）。
    const activeCandidate = connected.find(p => p.index !== this.activeIndex && hasPadActivity(p));
    const current = this.activeIndex !== null ? connected.find(p => p.index === this.activeIndex) : undefined;
    if (activeCandidate && (!current || !hasPadActivity(current))) {
      this.selectPad(activeCandidate);
      if (!prevPad || prevPad.index !== activeCandidate.index) this.notifyConnection();
      return activeCandidate;
    }

    if (current) {
      this.activePad = current;
      return current;
    }

    const preferred = connected.find(p => p.mapping === 'standard') ?? connected[0]!;
    this.selectPad(preferred);
    this.notifyConnection();
    return preferred;
  }

  private notifyConnection(): void {
    for (const listener of this.connectionListeners) {
      listener(this.connected, this.activePad);
    }
  }

  sample(now = performance.now()): GamepadSample {
    const pad = this.resolveActivePad(this.getPads());
    if (!pad) return emptySample();

    const len = pad.buttons.length;
    const isPressed = (i: number): boolean => buttonPressed(pad, i);
    const isSuppressed = (i: number): boolean => this.suppressedButtons.has(i);
    const justPressed = (i: number): boolean => isPressed(i) && !this.prevButtons[i] && !isSuppressed(i);

    let anyButtonActivity = false;
    for (let i = 0; i < len; i++) {
      const isTrigger = i === PAD_BUTTON.LT || i === PAD_BUTTON.RT;
      const held = isTrigger
        ? applyTriggerDeadzone(buttonValue(pad, i), this.cfg.triggerDeadzone) > 0
        : isPressed(i);
      if (!held && this.suppressedButtons.has(i)) this.suppressedButtons.delete(i);
      if (isPressed(i) && !isSuppressed(i)) anyButtonActivity = true;
    }

    // 摇杆：左摇杆圆形死区，贴边滚动时附带微弱中心轴向防抖，驾驶转向叠加双段精细曲线。
    const leftStick = applyRadialDeadzone(axisValue(pad, 0), axisValue(pad, 1), this.cfg.stickDeadzone);
    const rightStick = applyRadialDeadzone(axisValue(pad, 2), axisValue(pad, 3), this.cfg.stickDeadzone);
    const steerAxisX = Math.abs(leftStick.y) > 0.55 && Math.abs(leftStick.x) <= this.cfg.axialAntiDrift
      ? 0
      : leftStick.x;

    const dpadUp = isPressed(PAD_BUTTON.DPAD_UP) && !isSuppressed(PAD_BUTTON.DPAD_UP);
    const dpadDown = isPressed(PAD_BUTTON.DPAD_DOWN) && !isSuppressed(PAD_BUTTON.DPAD_DOWN);
    const dpadLeft = isPressed(PAD_BUTTON.DPAD_LEFT) && !isSuppressed(PAD_BUTTON.DPAD_LEFT);
    const dpadRight = isPressed(PAD_BUTTON.DPAD_RIGHT) && !isSuppressed(PAD_BUTTON.DPAD_RIGHT);

    const analogSteer = curveSteering(steerAxisX, this.cfg.steerExponent, this.cfg.steerLinearBlend);
    const digitalSteer = (dpadRight ? 1 : 0) - (dpadLeft ? 1 : 0);
    const steer = Math.abs(digitalSteer) > Math.abs(analogSteer) ? digitalSteer : analogSteer;

    const rawThrottle = isSuppressed(PAD_BUTTON.RT)
      ? 0
      : applyTriggerDeadzone(this.readTrigger(pad, PAD_BUTTON.RT, 5), this.cfg.triggerDeadzone);
    const rawBrake = isSuppressed(PAD_BUTTON.LT)
      ? 0
      : applyTriggerDeadzone(this.readTrigger(pad, PAD_BUTTON.LT, 4), this.cfg.triggerDeadzone);
    const throttle = curvePedal(
      rawThrottle,
      this.cfg.pedalExponent,
      this.cfg.pedalLinearBlend,
      this.cfg.triggerOuterSaturation,
    );
    const brake = curvePedal(
      rawBrake,
      this.cfg.pedalExponent,
      this.cfg.pedalLinearBlend,
      this.cfg.triggerOuterSaturation,
    );
    const boost = isPressed(PAD_BUTTON.A) && !isSuppressed(PAD_BUTTON.A);
    const horn = isPressed(PAD_BUTTON.L3) && !isSuppressed(PAD_BUTTON.L3);

    const actions: GamepadEdgeActions = {
      switchView: justPressed(PAD_BUTTON.Y),
      pause: justPressed(PAD_BUTTON.MENU),
      slowmo: justPressed(PAD_BUTTON.X),
      cycleItem: justPressed(PAD_BUTTON.LB),
      useItem: justPressed(PAD_BUTTON.RB),
      recover: justPressed(PAD_BUTTON.VIEW),
      siren: justPressed(PAD_BUTTON.B),
      bgm: justPressed(PAD_BUTTON.R3),
    };

    // UI 方向导航（D-Pad 或左摇杆，含长按连发）。
    let rawDir: NavDirection | null = null;
    if (dpadUp) rawDir = 'up';
    else if (dpadDown) rawDir = 'down';
    else if (dpadLeft) rawDir = 'left';
    else if (dpadRight) rawDir = 'right';
    else if (Math.hypot(leftStick.x, leftStick.y) >= this.cfg.navThreshold) {
      if (Math.abs(leftStick.x) >= Math.abs(leftStick.y)) {
        rawDir = leftStick.x < 0 ? 'left' : 'right';
      } else {
        rawDir = leftStick.y < 0 ? 'up' : 'down';
      }
    }

    let direction: NavDirection | null = null;
    if (rawDir !== this.lastDir) {
      this.lastDir = rawDir;
      if (rawDir !== null) {
        direction = rawDir;
        this.nextRepeatAt = now + this.cfg.navInitialDelayMs;
      }
    } else if (rawDir !== null && now >= this.nextRepeatAt) {
      direction = rawDir;
      this.nextRepeatAt = now + this.cfg.navRepeatIntervalMs;
    }

    const nav: GamepadNavEvents = {
      direction,
      confirm: justPressed(PAD_BUTTON.A),
      back: justPressed(PAD_BUTTON.B),
      x: justPressed(PAD_BUTTON.X),
      start: justPressed(PAD_BUTTON.MENU),
      view: justPressed(PAD_BUTTON.Y),
      select: justPressed(PAD_BUTTON.VIEW),
      l3: justPressed(PAD_BUTTON.L3),
      r3: justPressed(PAD_BUTTON.R3),
      dpadDown: justPressed(PAD_BUTTON.DPAD_DOWN),
      prevPaint: justPressed(PAD_BUTTON.LT),
      nextPaint: justPressed(PAD_BUTTON.RT),
      prevTab: justPressed(PAD_BUTTON.LB),
      nextTab: justPressed(PAD_BUTTON.RB),
      lt: brake,
      rt: throttle,
      rightStickX: rightStick.x,
      rightStickY: rightStick.y,
      anyActivity:
        anyButtonActivity ||
        Math.abs(leftStick.x) > 0.25 ||
        Math.abs(leftStick.y) > 0.25 ||
        Math.abs(rightStick.x) > 0.25 ||
        Math.abs(rightStick.y) > 0.25 ||
        throttle > 0.05 ||
        brake > 0.05,
    };

    // 在采样结尾统一更新 prevButtons。
    this.prevButtons.length = len;
    for (let i = 0; i < len; i++) {
      this.prevButtons[i] = isPressed(i);
    }

    return {
      connected: true,
      id: pad.id || 'Gamepad',
      controls: { throttle, brake, steer, boost },
      horn,
      actions,
      nav,
      gamepad: pad,
    };
  }
}
