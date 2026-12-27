import { describe, expect, it } from 'vitest';
import { EndConditionResolver } from '../../src/core/damage/EndConditionResolver';
import { RapierAdapter } from '../../src/core/physics/RapierAdapter';
import { difficultyAt } from '../../src/core/scenarios/DifficultyCurve';
import { Simulation } from '../../src/core/Simulation';
import { getForwardLaneCenterX } from '../../src/core/world/HighwayConfig';
import {
  advanceRamp, EXIT_METERS, nextExit, rampAt, rampCenterX, ROAD_EDGE, stageAt, tunnelBlockedByInterchange,
} from '../../src/core/world/StageTimeline';
import { exitCoast } from '../../src/render/views/ExitRamp';

describe('阶段、匝道与无尽', () => {
  it('10/20/30 km 依次升级，第三出口后不再生成匝道，车流预算封顶', () => {
    expect([0, 9999, 10000, 20000, 30000, 500000].map(stageAt)).toEqual([1, 1, 2, 3, 4, 4]);
    expect([0, 10000, 20000, 30000, 40000].map(nextExit)).toEqual([10000, 20000, 30000, null, null]);
    expect(rampAt(40000)).toBeNull();
    expect(difficultyAt(7, 10000).cars).toBeGreaterThan(difficultyAt(7).cars);
    expect(difficultyAt(7, 30000)).toEqual(difficultyAt(1000, 250000));
    expect(difficultyAt(7, 30000).cars + 3).toBeLessThanOrEqual(43);
  });

  it('出口预告牌或匝道与一公里隧道任意位置重合时，整条隧道一致让开', () => {
    expect(tunnelBlockedByInterchange(1500)).toBe(false);
    expect(tunnelBlockedByInterchange(8500)).toBe(true);
    expect(tunnelBlockedByInterchange(10200)).toBe(true);
    expect(tunnelBlockedByInterchange(35000)).toBe(true); // 无尽快修站
    expect(tunnelBlockedByInterchange(37000)).toBe(false);
  });

  it('压导流线、回到主路或倒车不触发驶出，跨越分流点时只计过线部分', () => {
    expect(advanceRamp(0, 9999, rampCenterX(0), 2)).toBe(0);
    expect(advanceRamp(0, 10000.5, rampCenterX(0), 2)).toBe(.5);
    expect(advanceRamp(79, 10080, ROAD_EDGE, 2)).toBe(0);
    expect(advanceRamp(70, 10070, rampCenterX(70), -3)).toBe(67);
    expect(advanceRamp(0, 10080, rampCenterX(80), 2)).toBe(2);
    expect(advanceRamp(79, 10080, rampCenterX(80), 2)).toBe(80);
    expect(advanceRamp(79, 40080, rampCenterX(80), 2)).toBe(0);
  });

  it('同帧报废或重撞优先，后续固定步不会重复触发', () => {
    const resolver = new EndConditionResolver();
    expect(resolver.resolve(100, undefined, true)).toBe('scrap');
    expect(resolver.resolve(100, undefined, true)).toBeNull();
    resolver.reset();
    resolver.markSevere();
    expect(resolver.resolve(0, undefined, true)).toBe('severe');
    resolver.reset();
    expect(resolver.resolve(0, undefined, true)).toBe('exit');
    expect(resolver.resolve(100)).toBeNull();
  });

  it.each(EXIT_METERS)('从 %i m 出口前驶入，换原点后行满 80 m，重试与回放保持原局', async exit => {
    const physics = new RapierAdapter();
    const sim = new Simulation(physics, undefined, { mode: 'arcade', seed: 21 });
    try {
      await sim.init();
      // 设置出发点到出口前 108 m，恰好在分流口换原点。全程用普通油门和转向行驶。
      const shoulder = getForwardLaneCenterX(3);
      physics.recoverVehicle({ x: shoulder, y: 0, z: -1900 }, 32);
      sim.captureIncidentSnapshot('approach').distanceMeters = exit - 108;
      expect(sim.restoreIncidentSnapshot('approach')).toBe(true);
      const drive = (save: boolean) => {
        let state = sim.getReadonlyState();
        for (let i = 0; i < 520 && !state.result; i++) {
          const offset = state.distanceMeters - exit;
          const goal = offset < 0
            ? shoulder + (rampCenterX(0) - shoulder) * Math.max(0, (offset + 85) / 85)
            : rampCenterX(offset);
          const pose = state.pose;
          const targetVx = offset < -85 ? 0 : offset < 0 ? 2.4 : 1.4;
          const steer = Math.max(-1, Math.min(1,
            .24 * (goal - pose.position.x) - .29 * (pose.linearVelocity.x - targetVx)));
          sim.setInput({ throttle: .44, brake: 0, steer });
          state = sim.update(1 / 60);
          if (save && (state.rampMeters ?? 0) >= 30 && !sim.snapshots.get('mid')) {
            sim.captureIncidentSnapshot('mid');
          }
        }
        return state;
      };
      const end = drive(true);
      expect(end.result).toMatchObject({ reason: 'exit', exitedAt: exit / 1000, stageReached: exit / 10000,
        damagePct: 0, captureCount: 0 });
      expect(end.result?.incidents.find(i => i.type === 'pursuit')?.pursuitOutcome).toBe('escaped');
      expect(end.originOffsetZ).toBeGreaterThanOrEqual(2000);
      expect(end.distanceMeters - exit).toBeGreaterThanOrEqual(80);
      expect(end.distanceMeters - exit).toBeLessThan(81);
      expect(sim.endDrive()).toBe(end.result);
      const pose = exitCoast(end.pose, end.distanceMeters, 1, sim.spec.wheelRadius);
      expect(pose.speedKmh).toBe(0);
      expect(pose.position.z).toBeLessThan(end.pose.position.z);
      expect(sim.seekHighlight(sim.frameRing.getRange()!.end)).toBe(true);
      sim.exitReplay();
      expect(sim.restoreIncidentSnapshot('mid')).toBe(true);
      expect(sim.getReadonlyState().rampMeters).toBeGreaterThanOrEqual(30);
      const retry = drive(false);
      expect(retry.result?.reason).toBe('exit');
      expect(retry.distanceMeters).toBeCloseTo(end.distanceMeters, 2);
    } finally {
      sim.dispose();
    }
  });
});
