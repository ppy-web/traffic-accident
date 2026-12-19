import { describe, expect, it } from 'vitest';
import { computeDamageAmount, DamageModel } from '../../src/core/damage/DamageModel';
import { EndConditionResolver } from '../../src/core/damage/EndConditionResolver';
import { ImpactAggregator } from '../../src/core/damage/ImpactAggregator';
import { emptyDamage, type Incident } from '../../src/core/model';
import { RapierAdapter } from '../../src/core/physics/RapierAdapter';
import { FrameRing } from '../../src/core/record/FrameRing';
import { Recorder } from '../../src/core/record/Recorder';
import { SeededRandom } from '../../src/core/rng/SeededRandom';
import { ScenarioScheduler } from '../../src/core/scenarios/ScenarioScheduler';
import type { ScenarioDef, ScenarioInstance, WorldQuery } from '../../src/core/scenarios/types';
import { scoreToGrade } from '../../src/core/scoring/grades';
import { scoreSession } from '../../src/core/scoring/ScoringEngine';
import { Simulation } from '../../src/core/Simulation';
import { DEFAULT_SEDAN_SPEC, type VehiclePose } from '../../src/core/types';
import type { TrafficCar } from '../../src/core/traffic/TrafficSystem';

function makePose(x: number, z: number, speedMs = 22, yaw = 0): VehiclePose {
  return {
    position: { x, y: 0.75, z },
    rotation: { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) },
    linearVelocity: { x: 0, y: 0, z: -speedMs },
    angularVelocity: { x: 0, y: 0, z: 0 },
    forwardSpeedMs: speedMs,
    speedKmh: speedMs * 3.6,
    steerAngle: 0,
    braking: false,
    wheels: [],
  };
}

function makeCar(id: number, s: number, x = 5.625, direction: 1 | -1 = 1): TrafficCar {
  return {
    id,
    lane: 1,
    direction,
    s,
    prevS: s,
    x,
    prevX: x,
    speed: 22,
    cruise: 22,
    yaw: direction === 1 ? 0 : Math.PI,
    braking: false,
    cooldown: 0,
  };
}

function makeStubScenario(id: 'suddenBrake' | 'cutIn', cooldown = 2): ScenarioDef {
  return {
    id,
    cooldown,
    canTrigger(ctx) {
      const start = ctx.simTime;
      return {
        start(incidentId: string): ScenarioInstance {
          const incident: Incident = {
            id: incidentId,
            type: id,
            targetId: 1,
            start,
            firstVisible: start,
            firstInput: start + 0.3,
            contact: null,
            end: null,
            outcome: 'active',
            damageAtStart: ctx.damagePct,
            damageDelta: 0,
          };
          return {
            incident,
            getTrafficOverrides: () => [],
            onImpact: () => {},
            updateAfterStep(_h, q) {
              if (q.simTime - start >= 0.5) {
                incident.outcome = 'avoided';
                incident.end = q.simTime;
              }
            },
            interrupt(t) {
              incident.outcome = 'interrupted';
              incident.end = t;
            },
          };
        },
      };
    },
  };
}

describe('碰撞合并、车损与终局单次锁', () => {
  it('0.3 秒内同一物体的连续接触合并为一次，并以峰值增量更新车损', () => {
    const agg = new ImpactAggregator(0.3);
    const model = new DamageModel();

    // 第 1 帧轻触（冲量 1200），第 2 帧（0.05 s 后）重击（冲量 9600），第 3 帧减弱（2400）
    const u1 = agg.ingest(1.0, [{ id: 10, kind: 'traffic', actorId: 2, impulse: 1200, region: 'front' }]);
    const u2 = agg.ingest(1.05, [{ id: 10, kind: 'traffic', actorId: 2, impulse: 9600, region: 'front' }]);
    const u3 = agg.ingest(1.15, [{ id: 10, kind: 'traffic', actorId: 2, impulse: 2400, region: 'front' }]);

    expect(agg.records).toHaveLength(1);
    expect(u1).toHaveLength(1);
    expect(u2).toHaveLength(1);
    expect(u2[0]!.isNew).toBe(false);
    expect(u3).toHaveLength(0);

    model.applyUpdate(u1[0]!, 1200);
    model.applyUpdate(u2[0]!, 1200);
    // 车损应严格等于峰值 9600 对应的单次损伤，而非 1200 + 9600 叠加
    expect(model.total).toBeCloseTo(computeDamageAmount(9600, 1200), 5);

    // 超过 0.3 s 后的新接触算作第二次独立碰撞
    const u4 = agg.ingest(1.6, [{ id: 10, kind: 'traffic', actorId: 2, impulse: 2400, region: 'front' }]);
    expect(u4).toHaveLength(1);
    expect(agg.records).toHaveLength(2);
  });

  it('严重碰撞与累计车损满 100% 同时触发时仅结算一次', () => {
    const resolver = new EndConditionResolver();
    resolver.markSevere();
    resolver.markTotaled();
    expect(resolver.resolve(100)).toBe('scrap');
    expect(resolver.resolve(100)).toBeNull();
    expect(resolver.lock('severe')).toBe('scrap');
  });
});

describe('评分引擎与等级边界（T11）', () => {
  it.each([
    [54, 'D'],
    [55, 'C'],
    [69, 'C'],
    [70, 'B'],
    [84, 'B'],
    [85, 'A'],
    [94, 'A'],
    [95, 'S'],
  ] as const)('%i 分对应等级 %s', (score, grade) => {
    expect(scoreToGrade(score)).toBe(grade);
  });

  it('撞护栏不扣他车安全分，撞交通车才扣；侧面乘员舱冲击比正面扣分更多', () => {
    const guardrail = scoreSession({
      distanceMeters: 1000,
      damage: { front: 0, rear: 0, left: 20, right: 0 },
      damagePct: 20,
      incidents: [],
      impacts: [
        { id: 'imp-1', targetId: 1, kind: 'guardrail', region: 'left', peakImpulse: 6000, firstAt: 1, lastAt: 1, cabinFactor: 1.0, appliedDamage: 20 },
      ],
      reason: 'severe',
      replayAvailable: true,
    });
    const trafficFront = scoreSession({
      distanceMeters: 1000,
      damage: { front: 20, rear: 0, left: 0, right: 0 },
      damagePct: 20,
      incidents: [],
      impacts: [
        { id: 'imp-1', targetId: 2, kind: 'traffic', actorId: 5, region: 'front', peakImpulse: 6000, firstAt: 1, lastAt: 1, cabinFactor: 0.6, appliedDamage: 20 },
      ],
      reason: 'severe',
      replayAvailable: true,
    });
    expect(guardrail.components[2]).toBe(15);
    expect(trafficFront.components[2]).toBeLessThan(15);
    expect(guardrail.components[1]!).toBeLessThan(trafficFront.components[1]!);
  });
});

describe('单份 FrameRing 插值、跨浮动原点与 Recorder 前后摇', () => {
  it('保留各轮的接地和悬挂，快转和倒拖回放都沿实际滚动方向插值', () => {
    const ring = new FrameRing({ sampleRateHz: 1, durationSec: 2 });
    for (const time of [0, 1, 2]) {
      const pose = makePose(0, -time);
      pose.steerAngle = 0.1 * time;
      pose.wheels = [0, 1, 2, 3].map(i => ({
        localPosition: { x: 0, y: 0, z: 0 },
        steering: i < 2 ? pose.steerAngle : 0,
        rotation: -time * (4 + i),
        suspensionLength: 0.2 + (time + i) * 0.02,
        inContact: i !== time,
      }));
      ring.pushState(time, 0, time, emptyDamage(), pose, []);
    }
    const clip = new FrameRing();
    clip.copyFrom(ring, 1);
    const at = (t: number) => clip.sampleAt(t, DEFAULT_SEDAN_SPEC)!.pose.wheels;
    expect(at(2).map(w => w.inContact)).toEqual([true, true, false, true]);
    const wheels = at(1.5);
    expect(wheels.map(w => w.rotation)).toEqual([-6, -7.5, -9, -10.5]);
    expect(wheels.map(w => w.inContact)).toEqual([true, false, true, true]);
    expect(wheels[0]!.steering).toBeCloseTo(0.15);
    expect(wheels[2]!.steering).toBe(0);
    expect(wheels[3]!.suspensionLength).toBeCloseTo(0.29);
    expect(wheels[3]!.localPosition.y).toBeCloseTo(-0.444);
  });

  it('拖到中间关键帧时使用该帧的车辆列表，前一帧已移除的车不会残留', () => {
    const ring = new FrameRing({ sampleRateHz: 1, durationSec: 3, maxActors: 5 });
    for (const [time, ids] of [[1], [1], [2, 3], [3]].entries()) {
      ring.pushState(time, 0, time * 20, emptyDamage(), makePose(0, -time * 20),
        ids.map(id => makeCar(id, id * 10 + time * 20)));
    }
    const actorsAt = (time: number) => ring.sampleAt(time, DEFAULT_SEDAN_SPEC)?.traffic.map(car => car.id);
    expect(actorsAt(1.99)).toEqual([1]);
    expect(actorsAt(2)).toEqual([2, 3]);
    expect(actorsAt(3)).toEqual([3]);
  });

  it('二分查找插值能平滑跨过浮动原点平移，并对雾外瞬移回收车直接切换', () => {
    const ring = new FrameRing({ sampleRateHz: 30, durationSec: 2, maxActors: 8 });
    // 第 1 帧：origin = 0, playerS = 1999 (local z = -1999)
    ring.pushState(0, 0, 1999, emptyDamage(), makePose(5.6, -1999, 30, 0), [
      makeCar(1, 2020),
      makeCar(2, 1600),
    ]);
    // 第 2 帧：原点平移 +2000，playerS = 2001 (local z = -1)；车 1 正常前移 2 m，车 2 被回收到 2500
    ring.pushState(1, 2000, 2001, { front: 10, rear: 0, left: 0, right: 0 }, makePose(6.0, -1, 30, 0.2), [
      makeCar(1, 2022),
      makeCar(2, 2500),
    ]);

    const mid = ring.sampleAt(0.5, DEFAULT_SEDAN_SPEC)!;
    expect(mid).not.toBeNull();
    const midPlayerS = mid.originOffsetZ - mid.pose.position.z;
    expect(midPlayerS).toBeCloseTo(2000, 3);
    expect(mid.pose.position.x).toBeCloseTo(5.8, 3);
    expect(mid.damage.front).toBeCloseTo(5, 3);
    expect(mid.traffic.find((c) => c.id === 1)!.s).toBeCloseTo(2021, 3);
    // 车 2 跨度 900 m，不应插值到 2050
    const warpedS = mid.traffic.find((c) => c.id === 2)!.s;
    expect(Math.abs(warpedS - 2050)).toBeGreaterThan(200);
  });

  it('Recorder 钉住险情前 5 秒与后 3 秒，后续平稳驾驶不会覆盖', () => {
    const rec = new Recorder({ sampleRateHz: 10, ringDurationSec: 20, clipMaxDurationSec: 30, preRollSec: 5, postRollSec: 3 });
    for (let i = 0; i <= 100; i++) {
      const t = i / 10;
      if (i === 80) rec.onIncidentStart(t);
      rec.maybeSample(t, 0, t * 20, emptyDamage(), makePose(5.6, -t * 20), []);
      if (i === 90) rec.onIncidentEnd(t);
    }
    // 继续行驶到 t = 30 s（超过后摇 3 s）
    for (let i = 101; i <= 300; i++) {
      const t = i / 10;
      rec.maybeSample(t, 0, t * 20, emptyDamage(), makePose(5.6, -t * 20), []);
    }
    const range = rec.getReplayRange()!;
    expect(range.start).toBeCloseTo(3.0, 2); // 8.0 - 5.0
    expect(range.end).toBeCloseTo(12.0, 2); // 9.0 + 3.0，未被后续 18 s 覆盖
  });
});

describe('险情调度器多次触发与种子可复现', () => {
  it('支持单局多次触发，并避免同类险情连续重复', () => {
    const scheduler = new ScenarioScheduler(
      [makeStubScenario('suddenBrake', 1), makeStubScenario('cutIn', 1)],
      { firstDelaySec: 1, minGapSec: 1 },
    );
    const rng = new SeededRandom(7);
    const makeCtx = (simTime: number): WorldQuery => ({
      simTime,
      playerS: simTime * 25,
      playerPose: makePose(5.6, -simTime * 25),
      input: { throttle: 0.3, brake: 0, steer: 0 },
      traffic: [],
      damagePct: 0,
      rng,
    });
    for (let i = 0; i < 600; i++) {
      const t = i / 20;
      scheduler.beforeStep(makeCtx(t), () => {}, () => {});
      scheduler.afterStep(1 / 20, makeCtx(t));
    }
    expect(scheduler.history.length).toBeGreaterThanOrEqual(4);
    for (let i = 1; i < scheduler.history.length; i++) {
      expect(scheduler.history[i]!.type).not.toBe(scheduler.history[i - 1]!.type);
    }
  });

  it('同一种子初始化的两局 Simulation 车流与行驶位置一致，不同种子车流不同', async () => {
    const a = new Simulation(new RapierAdapter(), DEFAULT_SEDAN_SPEC, { seed: 42 });
    const b = new Simulation(new RapierAdapter(), DEFAULT_SEDAN_SPEC, { seed: 42 });
    const c = new Simulation(new RapierAdapter(), DEFAULT_SEDAN_SPEC, { seed: 99 });
    try {
      await Promise.all([a.init(80), b.init(80), c.init(80)]);
      expect(a.getReadonlyState().traffic.map((car) => car.s)).toEqual(
        b.getReadonlyState().traffic.map((car) => car.s),
      );
      expect(a.getReadonlyState().traffic.map((car) => car.s)).not.toEqual(
        c.getReadonlyState().traffic.map((car) => car.s),
      );
      const input = { throttle: 0.4, brake: 0, steer: 0.1 };
      a.setInput(input);
      b.setInput(input);
      for (let i = 0; i < 60; i++) {
        a.update(1 / 60);
        b.update(1 / 60);
      }
      expect(a.getReadonlyState().pose.position).toEqual(b.getReadonlyState().pose.position);
    } finally {
      a.dispose();
      b.dispose();
      c.dispose();
    }
  });

  it('SeededRandom 状态保存与恢复精确一致', () => {
    const rng = new SeededRandom(123);
    rng.next();
    const state = rng.getState();
    const seq1 = [rng.next(), rng.next(), rng.next()];
    rng.setState(state);
    const seq2 = [rng.next(), rng.next(), rng.next()];
    expect(seq2).toEqual(seq1);
  });
});
