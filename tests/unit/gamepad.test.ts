import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SimReadonlyState } from '../../src/core/Simulation';
import {
  applyRadialDeadzone,
  applyTriggerDeadzone,
  curveSteering,
  GamepadDriver,
  PAD_BUTTON,
} from '../../src/platform/input/GamepadSupport';
import { GamepadHaptics } from '../../src/platform/input/GamepadHaptics';
import { findNextFocusable, resolveScreenKey } from '../../src/platform/input/GamepadUiNavigator';
import { InputSystem } from '../../src/platform/input/InputSystem';

function makePad(overrides: {
  index?: number;
  id?: string;
  mapping?: GamepadMappingType;
  connected?: boolean;
  axes?: number[];
  buttons?: Record<number, { pressed?: boolean; value?: number }>;
  vibrationActuator?: GamepadHapticActuator | null;
} = {}): Gamepad {
  const buttons: GamepadButton[] = Array.from({ length: 16 }, (_, i) => {
    const spec = overrides.buttons?.[i];
    const value = spec?.value ?? (spec?.pressed ? 1 : 0);
    return {
      pressed: spec?.pressed ?? value > 0.5,
      touched: value > 0,
      value,
    };
  });
  return {
    index: overrides.index ?? 0,
    id: overrides.id ?? '8BitDo Ultimate (STANDARD GAMEPAD)',
    mapping: overrides.mapping ?? 'standard',
    connected: overrides.connected ?? true,
    timestamp: 0,
    axes: overrides.axes ?? [0, 0, 0, 0],
    buttons,
    hapticActuators: [],
    vibrationActuator: (overrides.vibrationActuator ?? null) as GamepadHapticActuator,
  } as Gamepad;
}

function makeSimState(overrides: Partial<SimReadonlyState> = {}): SimReadonlyState {
  return {
    vehicle: 'sedan-v1',
    wrongWayMeters: 0,
    flipped: false,
    mode: 'arcade',
    demo: false,
    practice: false,
    biome: 'plain',
    cargo: null,
    roadHazards: [],
    slowRemaining: 0,
    avoidedCount: 0,
    traffic: [],
    simTime: 1,
    realTime: 1,
    timeScale: 1,
    distanceMeters: 100,
    originOffsetZ: 0,
    prevPose: {
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
      linearVelocity: { x: 0, y: 0, z: -20 },
      angularVelocity: { x: 0, y: 0, z: 0 },
      forwardSpeedMs: 20,
      speedKmh: 72,
      steerAngle: 0,
      braking: false,
      wheels: [],
    },
    pose: {
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
      linearVelocity: { x: 0, y: 0, z: -20 },
      angularVelocity: { x: 0, y: 0, z: 0 },
      forwardSpeedMs: 20,
      speedKmh: 72,
      steerAngle: 0,
      braking: false,
      wheels: [],
    },
    alpha: 1,
    snapshotCount: 0,
    snapshotBytes: 0,
    ringBytes: 0,
    damage: { front: 0, left: 0, right: 0, rear: 0 },
    damagePct: 0,
    incident: null,
    activeIncidents: [],
    incidents: [],
    impacts: [],
    result: null,
    replay: false,
    arcade: {
      funScore: 0,
      combo: 1,
      maxCombo: 1,
      comboTimer: 0,
      speedBand: 0,
      speedMult: 1,
      topSpeedKmh: 72,
      highSpeedSec: 0,
      nearMissCount: 0,
      rogueClearedCount: 0,
      popup: null,
    },
    policeAlert: { status: 'none', remaining: 0, duration: 0, seq: 0 },
    lastSmash: null,
    lastExplosion: null,
    ...overrides,
  };
}

describe('原生手柄信号处理', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('扳机死区过滤轻微虚位，保护 V800 脆弱刹车并保持线性输出', () => {
    expect(applyTriggerDeadzone(0.04)).toBe(0);
    expect(applyTriggerDeadzone(0.06)).toBe(0);
    expect(applyTriggerDeadzone(0.53)).toBeCloseTo(0.5, 4);
    expect(applyTriggerDeadzone(1)).toBe(1);
    expect(applyTriggerDeadzone(Number.NaN)).toBe(0);
  });

  it('左摇杆圆形死区与转向曲线过滤对角漂移并可打满方向', () => {
    expect(applyRadialDeadzone(0.09, 0.09)).toEqual({ x: 0, y: 0 });
    const mid = applyRadialDeadzone(0.57, 0);
    expect(mid.x).toBeCloseTo(0.5, 3);
    expect(curveSteering(mid.x)).toBeLessThan(mid.x);
    expect(curveSteering(-1)).toBe(-1);
    expect(curveSteering(1)).toBe(1);
  });
});

describe('GamepadDriver 多手柄与防穿透', () => {
  it('L3、十字键下、扳机和车库工具只触发一次，切屏需释放后才能重新触发', () => {
    const held = makePad({buttons:{
      [PAD_BUTTON.L3]:{pressed:true}, [PAD_BUTTON.DPAD_DOWN]:{pressed:true},
      [PAD_BUTTON.LT]:{value:.86}, [PAD_BUTTON.RT]:{value:.92},
      [PAD_BUTTON.X]:{pressed:true}, [PAD_BUTTON.Y]:{pressed:true},
    }});
    let pad = held;
    const driver = new GamepadDriver({},()=>[pad]);
    const once = {l3:true,dpadDown:true,prevPaint:true,nextPaint:true,x:true,view:true};
    const none = {l3:false,dpadDown:false,prevPaint:false,nextPaint:false,x:false,view:false};
    expect(driver.sample(0).nav).toMatchObject(once);
    expect(driver.sample(500).nav).toMatchObject(none);
    driver.suppressHeld();
    const blocked = driver.sample(516);
    expect(blocked.nav).toMatchObject(none);
    expect(blocked.horn).toBe(false);
    expect(blocked.controls.throttle).toBe(0);
    pad = makePad();
    driver.sample(532);
    pad = held;
    expect(driver.sample(548).nav).toMatchObject(once);
  });

  it('槽位 0 为空闲虚拟手柄时，槽位 1 的真实手柄有输入即自动接管', () => {
    let pads: (Gamepad | null)[] = [
      makePad({ index: 0, id: 'Oray Virtual Game Controller' }),
      makePad({ index: 1, id: '8BitDo Ultimate' }),
    ];
    const driver = new GamepadDriver({}, () => pads);

    const first = driver.sample(0);
    expect(first.connected).toBe(true);
    expect(first.id).toContain('Oray');

    pads = [
      makePad({ index: 0, id: 'Oray Virtual Game Controller' }),
      makePad({
        index: 1,
        id: '8BitDo Ultimate',
        buttons: { [PAD_BUTTON.RT]: { value: 0.8 } },
      }),
    ];
    const second = driver.sample(16);
    expect(second.id).toContain('8BitDo');
    expect(second.controls.throttle).toBeGreaterThan(0.75);
  });

  it('正确映射模拟油门刹车、转向、加速与单帧动作边沿', () => {
    let pads: (Gamepad | null)[] = [
      makePad({
        axes: [-0.6, 0, 0, 0],
        buttons: {
          [PAD_BUTTON.RT]: { value: 0.53 },
          [PAD_BUTTON.LT]: { value: 0.25 },
          [PAD_BUTTON.A]: { pressed: true },
          [PAD_BUTTON.LB]: { pressed: true },
          [PAD_BUTTON.RB]: { pressed: true },
          [PAD_BUTTON.Y]: { pressed: true },
          [PAD_BUTTON.X]: { pressed: true },
          [PAD_BUTTON.VIEW]: { pressed: true },
          [PAD_BUTTON.B]: { pressed: true },
          [PAD_BUTTON.L3]: { pressed: true },
          [PAD_BUTTON.MENU]: { pressed: true },
          [PAD_BUTTON.R3]: { pressed: true },
        },
      }),
    ];
    const driver = new GamepadDriver({}, () => pads);

    const frame1 = driver.sample(0);
    expect(frame1.controls.throttle).toBeCloseTo(0.5, 3);
    expect(frame1.controls.brake).toBeGreaterThan(0.18);
    expect(frame1.controls.steer).toBeLessThan(0);
    expect(frame1.controls.boost).toBe(true);
    expect(frame1.horn).toBe(true);
    expect(frame1.actions).toEqual({
      switchView: true,
      pause: true,
      slowmo: true,
      recover: true,
      siren: true,
      bgm: true,
      useItem: true,
      cycleItem: true,
    });
    expect(frame1.nav.x).toBe(true);
    expect(frame1.nav.nextTab).toBe(true);
    expect(frame1.nav.back).toBe(true);
    expect(frame1.nav.select).toBe(true);
    expect(frame1.nav.r3).toBe(true);
    expect(frame1.nav.lt).toBeCloseTo(frame1.controls.brake, 5);
    expect(frame1.nav.rt).toBeCloseTo(frame1.controls.throttle, 5);

    // 持续按住下一帧不应重复触发边沿动作。
    const frame2 = driver.sample(16);
    expect(frame2.nav.nextTab).toBe(false);
    expect(frame2.nav.back).toBe(false);
    expect(frame2.controls.boost).toBe(true);
    expect(frame2.actions).toEqual({
      switchView: false,
      pause: false,
      slowmo: false,
      recover: false,
      siren: false,
      bgm: false,
      useItem: false,
      cycleItem: false,
    });

    // 松开后再次按下才触发新边沿。
    pads = [makePad({ buttons: {} })];
    driver.sample(32);
    pads = [makePad({ buttons: { [PAD_BUTTON.MENU]: { pressed: true } } })];
    expect(driver.sample(48).actions.pause).toBe(true);
  });

  it('suppressHeld 锁定当前按住的按键与轻踩扳机，避免暂停死循环与误触断刹', () => {
    let pads: (Gamepad | null)[] = [
      makePad({
        buttons: {
          [PAD_BUTTON.MENU]: { pressed: true },
          [PAD_BUTTON.LT]: { value: 0.15 },
          [PAD_BUTTON.A]: { pressed: true },
        },
      }),
    ];
    const driver = new GamepadDriver({}, () => pads);
    expect(driver.sample(0).actions.pause).toBe(true);

    // 模拟 DriveSession.togglePause() 调用 input.clear() -> suppressHeld()
    driver.suppressHeld();
    const held = driver.sample(16);
    expect(held.actions.pause).toBe(false);
    expect(held.nav.start).toBe(false);
    expect(held.nav.confirm).toBe(false);
    expect(held.controls.brake).toBe(0);
    expect(held.controls.boost).toBe(false);

    // 松开后恢复正常响应。
    pads = [makePad({})];
    driver.sample(32);
    pads = [makePad({ buttons: { [PAD_BUTTON.LT]: { value: 0.25 } } })];
    expect(driver.sample(48).controls.brake).toBeGreaterThan(0.15);
  });

  it('方向导航支持首按立即响应与长按连发节流', () => {
    const pad = makePad({ buttons: { [PAD_BUTTON.DPAD_DOWN]: { pressed: true } } });
    const driver = new GamepadDriver({ navInitialDelayMs: 380, navRepeatIntervalMs: 130 }, () => [pad]);
    expect(driver.sample(0).nav.direction).toBe('down');
    expect(driver.sample(200).nav.direction).toBeNull();
    expect(driver.sample(380).nav.direction).toBe('down');
    expect(driver.sample(450).nav.direction).toBeNull();
    expect(driver.sample(510).nav.direction).toBe('down');
  });
});

describe('InputSystem 合并键盘/触屏/手柄', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('uiActive 为 true 时隔离驾驶输出与动作，避免菜单按键穿透到驾驶', () => {
    const pad = makePad({
      axes: [1, 0, 0, 0],
      buttons: {
        [PAD_BUTTON.RT]: { value: 1 },
        [PAD_BUTTON.B]: { pressed: true },
        [PAD_BUTTON.L3]: { pressed: true },
        [PAD_BUTTON.MENU]: { pressed: true },
      },
    });
    vi.stubGlobal('navigator', { getGamepads: () => [pad] });
    const input = new InputSystem();

    const uiFrame = input.sample({ uiActive: true, now: 0 });
    expect(uiFrame.controls).toEqual({ throttle: 0, brake: 0, steer: 0, boost: false });
    expect(uiFrame.horn).toBe(false);
    expect(uiFrame.actions.siren).toBe(false);
    expect(uiFrame.actions.pause).toBe(false);
    expect(input.latestGamepadNav.back).toBe(true);
    expect(input.latestGamepadNav.start).toBe(true);

    // 切回驾驶后模拟输出立即可用（未 suppressed 的 RT/转向/喇叭）。
    const driveFrame = input.sample({ uiActive: false, now: 16 });
    expect(driveFrame.controls.throttle).toBe(1);
    expect(driveFrame.controls.steer).toBe(1);
    expect(driveFrame.horn).toBe(true);
  });
});

describe('空间导航与震动反馈', () => {
  it('findNextFocusable 优先选择同排/同列最近方向控件', () => {
    const box = (x: number, y: number, w = 80, h = 40) =>
      ({ getBoundingClientRect: () => ({ left: x, top: y, right: x + w, bottom: y + h, width: w, height: h }) } as HTMLElement);
    const a = box(100, 100);
    const rightSameRow = box(220, 100);
    const rightDiagonal = box(200, 220);
    const below = box(100, 220);
    expect(findNextFocusable(a, [a, rightSameRow, rightDiagonal, below], 'right')).toBe(rightSameRow);
    expect(findNextFocusable(a, [a, rightSameRow, rightDiagonal, below], 'down')).toBe(below);
    expect(findNextFocusable(a, [a, rightSameRow, rightDiagonal, below], 'left')).toBeNull();
  });

  it('resolveScreenKey 正确识别驾驶、主页面与弹窗子页签', () => {
    expect(resolveScreenKey(null, false)).toBe('drive');
    expect(resolveScreenKey(null, true)).toBeNull();
    expect(resolveScreenKey({ id: 'home' } as HTMLElement, true)).toBe('home');
    expect(resolveScreenKey({ id: 'pause-overlay' } as HTMLElement, true)).toBe('pause');
    expect(resolveScreenKey({ id: 'replay-bar' } as HTMLElement, true)).toBe('replay');
    expect(resolveScreenKey({ id: 'result-overlay' } as HTMLElement, true)).toBe('result');
    const menuScope = {
      id: 'menu',
      querySelector: (sel: string) => ({ hidden: sel !== '#records' }),
    } as unknown as HTMLElement;
    expect(resolveScreenKey(menuScope, true)).toBe('menu:records');
  });

  it('GamepadHaptics 在碰撞/爆胎/奖励时震动，在减弱动效或暂停时停振', () => {
    const playEffect = vi.fn();
    const reset = vi.fn();
    const pad = { vibrationActuator: { playEffect, reset } };
    const haptics = new GamepadHaptics();

    const base = makeSimState();
    haptics.update(pad, base, true, false, 0);
    expect(playEffect).not.toHaveBeenCalled();

    // 碰撞震动
    const crashed = makeSimState({
      impacts: [{
        id: '1',
        targetId: 10,
        kind: 'traffic',
        region: 'front',
        peakImpulse: 10000,
        firstAt: 1,
        lastAt: 1,
        cabinFactor: 0.6,
        appliedDamage: 12,
      }],
    });
    haptics.update(pad, crashed, true, false, 16);
    expect(playEffect).toHaveBeenCalledTimes(1);
    expect(playEffect).toHaveBeenLastCalledWith('dual-rumble', expect.objectContaining({ strongMagnitude: expect.any(Number) }));

    // 开启减弱动效后不再触发新震动
    const blown = makeSimState({
      impacts: crashed.impacts,
      pose: { ...base.pose, tireBlowout: true },
    });
    haptics.update(pad, blown, true, true, 32);
    expect(playEffect).toHaveBeenCalledTimes(1);

    // 暂停时调用 reset 停振
    haptics.update(pad, blown, false, false, 48);
    expect(reset).toHaveBeenCalled();
  });
});
