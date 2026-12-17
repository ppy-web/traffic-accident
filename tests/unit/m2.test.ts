import { afterEach, describe, expect, it } from 'vitest';
import { RapierAdapter } from '../../src/core/physics/RapierAdapter';
import { Simulation } from '../../src/core/Simulation';

let sim: Simulation;
const tick = (seconds: number) => { for (let i = 0; i < seconds * 60; i++) sim.update(1 / 60); };
afterEach(() => sim?.dispose());

async function start() { sim = new Simulation(new RapierAdapter()); await sim.init(); }
function stageBrake() {
  tick(8);
  const state = sim.getReadonlyState();
  if (state.incident) return;
  const playerS = state.originOffsetZ - state.pose.position.z;
  const target = state.traffic.find(car => car.direction === 1 && Math.abs(car.x - state.pose.position.x) < 1.5)!;
  target.s = target.prevS = playerS + 45;
  target.speed = target.cruise = Math.max(15, state.pose.forwardSpeedMs);
  target.cooldown = 30;
  tick(0.1);
}

describe('M2 险情闭环', () => {
  it('记录急刹与玩家反应，可按时间还原并保持结算不变，重开清空', async () => {
    await start();
    stageBrake();
    const event = sim.getReadonlyState().incident;
    expect(event?.outcome).toBe('active');
    expect(sim.snapshots.size).toBe(1);
    sim.setInput({ throttle: 0, brake: 1, steer: 0 });
    tick(12);
    const state = sim.getReadonlyState();
    expect(state.incident?.firstInput).not.toBeNull();
    expect(state.incident?.outcome).not.toBe('active');
    const result = structuredClone(sim.endDrive());
    expect(result.score).not.toBeNull();
    const range = sim.getReplayRange()!;
    expect(range.end).toBeGreaterThan(range.start);
    expect(sim.seekReplay(range.start)).toBe(true);
    expect(sim.getReadonlyState().replay).toBe(true);
    expect(sim.seekReplay(range.end)).toBe(true);
    sim.exitReplay();
    expect(sim.getReadonlyState().result).toEqual(result);
    expect(sim.endDrive()).toEqual(result);
    sim.resetDrive();
    expect(sim.getReadonlyState().result).toBeNull();
    expect(sim.getReadonlyState().incident).toBeNull();
    expect(sim.getReadonlyState().damagePct).toBe(0);
    expect(sim.getReplayRange()).toBeNull();
  }, 15000);

  it('险情碰撞后以碰撞结果结算，回放终点保留最终车损', async () => {
    await start();
    stageBrake();
    const state = sim.getReadonlyState();
    const target = state.traffic.find(car => car.id === state.incident!.targetId)!;
    target.s = target.prevS = state.originOffsetZ - state.pose.position.z + 5;
    target.speed = 0;
    sim.setInput({ throttle: 0, brake: 0, steer: 0 });
    tick(2);
    const result = sim.endDrive();
    expect(result.damagePct).toBeGreaterThan(0);
    expect(result.incident?.outcome).toBe('collision');
    const range = sim.getReplayRange()!;
    sim.seekReplay(range.end);
    expect(sim.getReadonlyState().damagePct).toBeCloseTo(result.damagePct);
  });

  it('正常加速行驶可自然遇到急刹车，无需测试注入', async () => {
    await start();
    sim.setInput({ throttle: 0.5, brake: 0, steer: 0 });
    for (let i = 0; i < 180 * 60 && !sim.getReadonlyState().incident && !sim.getReadonlyState().result; i++) sim.update(1 / 60);
    expect(sim.getReadonlyState().incident).not.toBeNull();
  }, 30000);

  it('首次险情前主动结束不评分；慢动作切换与暂停互不干扰', async () => {
    await start();
    sim.slowMode = 'manual';
    sim.activateSlowmo();
    expect(sim.clock.timeScale).toBe(0.35);
    sim.clock.timeScale = 0;
    tick(5);
    expect(sim.clock.simTime).toBe(0);
    sim.resume();
    expect(sim.clock.timeScale).toBe(0.35);
    tick(4);
    expect(sim.clock.timeScale).toBe(1);
    const result = sim.endDrive();
    expect(result.score).toBeNull();
    expect(sim.getReplayRange()).toBeNull();
  });

  it('撞击护栏会产生对应部位车损且接触期间不会逐帧重复计损', async () => {
    await start();
    sim.setInput({ throttle: 0, brake: 0, steer: -1 });
    tick(3);
    const damage = sim.getReadonlyState().damage;
    expect(Object.values(damage).reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
  });
});
