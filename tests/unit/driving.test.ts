import { afterEach, describe, expect, it, vi } from 'vitest';
import { Simulation } from '../../src/core/Simulation';
import { RapierAdapter } from '../../src/core/physics/RapierAdapter';
import { TrafficSystem } from '../../src/core/traffic/TrafficSystem';
import { getForwardLaneCenterX, HIGHWAY_SPEC, TOTAL_ROAD_WIDTH } from '../../src/core/world/HighwayConfig';
import { computeTouchSteer, InputSystem } from '../../src/platform/input/InputSystem';

const h = 1 / 60;
const center = getForwardLaneCenterX(1);
let sim: Simulation;

afterEach(() => {
  sim?.dispose();
  vi.restoreAllMocks();
});

async function createDrive(speed = 80) {
  sim = new Simulation(new RapierAdapter());
  await sim.init(speed);
}

function advance(seconds: number) {
  for (let i = 0; i < seconds * 60; i++) sim.update(h);
  return sim.getReadonlyState();
}

describe('M1 演示与接管', () => {
  it('首页跨过两次原点平移，接管不跳车、不继承演示计时或里程', async () => {
    await createDrive();
    sim.startDemo();
    sim.setInput({ throttle: 0, brake: 1, steer: 1 });
    const demo = advance(186);
    expect(demo.originOffsetZ).toBeGreaterThanOrEqual(HIGHWAY_SPEC.floatingOriginThreshold * 2);
    expect(demo.pose.speedKmh).toBeCloseTo(80, 1);
    expect(demo.pose.position.x).toBeCloseTo(center, 2);
    expect(demo.simTime).toBe(0);
    expect(demo.distanceMeters).toBe(0);
    expect(sim.frameRing.frameCount).toBe(0);
    const positions = demo.traffic.map(car => car.s);
    sim.takeOver();
    const start = sim.getReadonlyState();
    expect(start.pose).toEqual(demo.pose);
    expect(start.traffic.map(car => car.s)).toEqual(positions);
    expect(start.demo).toBe(false);
    const driving = advance(1);
    expect(driving.distanceMeters).toBeGreaterThan(20);
    expect(driving.distanceMeters).toBeLessThan(23);
    expect(driving.simTime).toBeCloseTo(1);
    expect(sim.frameRing.frameCount).toBe(30);
    expect(driving.pose.wheels.every(w => w.inContact)).toBe(true);
  }, 15000);

  it('暂停冻结车流与玩家，恢复快照同时恢复原点及车流，回首页清空会话', async () => {
    await createDrive();
    sim.startDemo();
    advance(89);
    sim.takeOver();
    const snap = advance(0.5);
    const traffic = structuredClone(snap.traffic);
    sim.captureIncidentSnapshot('a');
    sim.clock.timeScale = 0;
    expect(advance(3).pose).toEqual(snap.pose);
    expect(sim.getReadonlyState().traffic).toEqual(traffic);
    sim.clock.timeScale = 1;
    const later = advance(3);
    expect(later.originOffsetZ).toBeGreaterThan(snap.originOffsetZ);
    expect(later.distanceMeters).toBeLessThan(90);
    expect(sim.restoreIncidentSnapshot('a')).toBe(true);
    const restored = sim.getReadonlyState();
    expect(restored.originOffsetZ).toBe(snap.originOffsetZ);
    expect(restored.traffic).toEqual(traffic);
    expect(restored.pose.position).toEqual(snap.pose.position);
    expect(advance(1).distanceMeters).toBeGreaterThan(snap.distanceMeters + 15);
    sim.startDemo();
    expect(sim.snapshots.size).toBe(0);
    expect(sim.restoreIncidentSnapshot()).toBe(false);
    expect(sim.getReadonlyState().distanceMeters).toBe(0);
  }, 10000);

  it.each([-1, 1])('持续转向 %i 时护栏阻挡跨越和驶离路面', async steer => {
    await createDrive();
    sim.setInput({ throttle: 0.4, brake: 0, steer });
    const { pose } = advance(3);
    expect(pose.position.y).toBeGreaterThan(0.4);
    expect(pose.position.x).toBeGreaterThan(HIGHWAY_SPEC.medianWidth / 2);
    expect(pose.position.x).toBeLessThan(TOTAL_ROAD_WIDTH / 2);
    expect(Math.abs(pose.position.x - center)).toBeGreaterThan(3);
  });
});

describe('M1 车流与输入', () => {
  it('停车时车流独立行驶，后车识别停止车辆并选择空闲邻道绕行', () => {
    const traffic = new TrafficSystem();
    traffic.reset();
    const rear = traffic.cars.find(car => car.x === center && car.s === -54)!;
    const oncoming = traffic.cars.find(car => car.direction < 0)!;
    const before = oncoming.s;
    const player = { x: center, s: 0, speed: 0 };
    traffic.step(h, player);
    expect(rear.braking).toBe(true);
    expect(oncoming.s).toBeLessThan(before);
    let overlap = false;
    for (let i = 0; i < 600; i++) {
      traffic.step(h, player);
      if (Math.abs(rear.x - player.x) < 1.82 && Math.abs(rear.s) < 4.4) overlap = true;
    }
    expect(overlap).toBe(false);
    expect(Math.abs(rear.x - player.x)).toBeGreaterThan(3);
    expect(rear.s).toBeGreaterThan(0);
    expect(traffic.cars).toHaveLength(24);
  });

  it('多点触控可同时转向和制动，短按至少采样一次，失焦清空输入', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(0);
    const input = new InputSystem();
    input.setTouchButton('right', true);
    input.setTouchButton('brake', true);
    input.setTouchButton('brake', false);
    now.mockReturnValue(90);
    expect(input.sample().controls).toEqual({ throttle: 0, brake: 1, steer: 1, boost: false });
    expect(input.sample().controls.brake).toBe(0);
    input.triggerAction('switchView');
    input.clear();
    const frame = input.sample();
    expect(frame.controls.steer).toBe(0);
    expect(frame.actions.switchView).toBe(false);
  });

  it('按住左右 Shift 均输出加速键状态，松开或失焦后清除', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(0);
    vi.stubGlobal('Element', class {});
    const target = new EventTarget();
    const input = new InputSystem();
    input.attach(target as unknown as Window);
    const key = (type: 'keydown' | 'keyup', code: string) => {
      const event = new Event(type) as KeyboardEvent;
      Object.defineProperty(event, 'code', { value: code });
      target.dispatchEvent(event);
    };

    key('keydown', 'ShiftLeft');
    now.mockReturnValue(100);
    expect(input.sample().controls.boost).toBe(true);
    key('keyup', 'ShiftLeft');
    expect(input.sample().controls.boost).toBe(false);
    key('keydown', 'ShiftRight');
    key('keydown', 'KeyW');
    expect(input.sample().controls).toMatchObject({ throttle: 1, boost: true });
    input.clear();
    expect(input.sample().controls).toMatchObject({ throttle: 0, boost: false });
    now.mockRestore();
    vi.unstubAllGlobals();
  });

  it('移动端精细转向映射支持中心死区、低幅细腻微调、外缘满舵与同时踩踏板', () => {
    expect(computeTouchSteer(0)).toBe(0);
    expect(computeTouchSteer(0.06)).toBe(0);
    expect(computeTouchSteer(-0.07)).toBe(0);
    expect(computeTouchSteer(Number.NaN)).toBe(0);

    const fine = computeTouchSteer(0.25);
    const mid = computeTouchSteer(0.5);
    const hard = computeTouchSteer(0.75);
    const full = computeTouchSteer(0.92);
    expect(fine).toBeGreaterThan(0.03);
    expect(fine).toBeLessThan(0.2);
    expect(mid).toBeGreaterThan(fine);
    expect(mid).toBeLessThan(0.55);
    expect(hard).toBeGreaterThan(mid);
    expect(full).toBe(1);
    expect(computeTouchSteer(-0.5)).toBeCloseTo(-mid, 6);
    expect(computeTouchSteer(-1.2)).toBe(-1);

    const now = vi.spyOn(performance, 'now').mockReturnValue(0);
    const input = new InputSystem();
    input.setTouchSteer(-0.28);
    input.setTouchButton('throttle', true);
    expect(input.sample().controls).toMatchObject({ throttle: 1, brake: 0, steer: -0.28 });

    // 平滑滑过中心到右转
    input.setTouchSteer(0);
    expect(input.sample().controls.steer).toBe(0);
    input.setTouchSteer(0.42);
    expect(input.sample().controls.steer).toBeCloseTo(0.42, 5);

    // 抬手释放回正，短促轻触至少保留一帧
    input.setTouchSteer(null);
    now.mockReturnValue(40);
    expect(input.sample().controls.steer).toBeCloseTo(0.42, 5);
    now.mockReturnValue(120);
    expect(input.sample().controls.steer).toBe(0);
    now.mockRestore();
  });
});
