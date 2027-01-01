import { afterEach, describe, expect, it } from 'vitest';
import { Simulation, type ScenarioType, type SimReadonlyState } from '../../src/core/Simulation';
import { RapierAdapter } from '../../src/core/physics/RapierAdapter';
import { FrameRing } from '../../src/core/record/FrameRing';
import { ARCADE_DAMAGE_LIMIT, damageLoad, emptyDamage } from '../../src/core/model';
import { DEFAULT_SEDAN_SPEC, type VehiclePose } from '../../src/core/types';
import { PLAYER_VEHICLES } from '../../src/core/PlayerVehicles';
import { vehicleKind, type TrafficCar } from '../../src/core/traffic/TrafficSystem';
import { VEHICLE_KINDS } from '../../src/core/traffic/VehicleKinds';
import { getForwardLaneCenterX } from '../../src/core/world/HighwayConfig';

let sim: Simulation | null = null;
const gas = { throttle: 1, brake: 0, steer: 0 };

afterEach(() => {
  sim?.dispose();
  sim = null;
});

function advance(
  drive: Simulation,
  seconds: number,
  inputFn: (s: SimReadonlyState) => { throttle: number; brake: number; steer: number },
  until?: (s: SimReadonlyState) => boolean,
): SimReadonlyState {
  let s = drive.getReadonlyState();
  for (let i = 0; i < seconds * 60 && !s.result && !(until?.(s)); i++) {
    drive.setInput(inputFn(s));
    s = drive.update(1 / 60);
  }
  return s;
}

describe('趣味性增强 · 极速、新路人、新险情与地平线正向奖励', () => {
  it('小米 SU7 可冲到 320 km/h 且严格硬封顶，高速段仍可稳定变道', async () => {
    sim = new Simulation(new RapierAdapter(), PLAYER_VEHICLES.su7, { seed: 7, mode: 'arcade' });
    await sim.init(80);
    sim.setSlowMode('off');
    // 把同向车辆移至右侧，测试纯直道 80 -> 320 km/h 极速加速与高速变道
    let maxObserved = 0;
    const reached = advance(sim, 22, s => {
      for (const c of s.traffic) {
        if (c.direction > 0 && c.kind !== 'police') {
          c.lane = 2;
          c.x = c.prevX = getForwardLaneCenterX(2);
        }
      }
      if (s.pose.speedKmh > maxObserved) maxObserved = s.pose.speedKmh;
      return gas;
    }, s => s.simTime >= 20);
    expect(maxObserved).toBeGreaterThanOrEqual(319.5);
    expect(maxObserved).toBeLessThanOrEqual(320.01);
    expect(reached.pose.speedKmh).toBeGreaterThanOrEqual(319.5);
    expect(reached.pose.speedKmh).toBeLessThanOrEqual(320.01);
    expect(reached.arcade.speedBand).toBe(4);
    expect(reached.arcade.speedMult).toBe(2.5);
    expect(reached.arcade.funScore).toBeGreaterThan(500);

    // 极速时向左变道 1.2 秒，应完成约一条车道的横移且不翻车
    const xBefore = reached.pose.position.x;
    const laneChanged = advance(sim, 1.2, () => ({ throttle: 1, brake: 0, steer: -1 }));
    expect(xBefore - laneChanged.pose.position.x).toBeGreaterThan(2.0);
    expect(laneChanged.pose.position.y).toBeGreaterThan(0.35);
    expect(laneChanged.result).toBeNull();
  }, 15_000);

  it('街机模式生成电动三轮、电动二轮、大客车与 SUV，FrameRing 完整还原车种与特殊灯态', async () => {
    sim = new Simulation(new RapierAdapter(), undefined, { seed: 11, mode: 'arcade' });
    await sim.init(80);
    const kinds = new Set(sim.getReadonlyState().traffic.map(c => vehicleKind(c)));
    expect(kinds.has('etrike')).toBe(true);
    expect(kinds.has('ebike')).toBe(true);
    expect(kinds.has('bus')).toBe(true);
    expect(kinds.has('suv')).toBe(true);

    // FrameRing 打包解包全部车种 + 双闪/倒车/逆行/违规/弹飞状态
    const ring = new FrameRing({ sampleRateHz: 10, durationSec: 2, maxActors: 12 });
    const pose: VehiclePose = {
      position: { x: 5.625, y: 0.75, z: -10 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
      linearVelocity: { x: 0, y: 0, z: -40 },
      angularVelocity: { x: 0, y: 0, z: 0 },
      forwardSpeedMs: 40,
      speedKmh: 144,
      steerAngle: 0,
      braking: false,
      wheels: [],
    };
    const sampleCars: TrafficCar[] = VEHICLE_KINDS.map((kind, idx) => ({
      id: idx + 1,
      lane: idx === 2 ? 3 : 1,
      direction: 1,
      s: 40 + idx * 12,
      prevS: 40 + idx * 12,
      x: getForwardLaneCenterX(idx === 2 ? 3 : 1),
      prevX: getForwardLaneCenterX(idx === 2 ? 3 : 1),
      speed: 12,
      cruise: 12,
      yaw: kind === 'sedan' ? Math.PI : 0,
      braking: false,
      cooldown: 0,
      truck: kind === 'truck',
      loaded: kind === 'truck',
      kind,
      hazardLights: kind === 'sedan' || kind === 'etrike',
      wrongWay: kind === 'sedan',
      reversing: kind === 'suv',
      rogue: kind === 'etrike' || kind === 'ebike' || kind === 'sedan',
      smashed: kind === 'ebike',
      launchY: kind === 'ebike' ? 2.4 : 0,
    }));
    ring.pushState(1.0, 0, 10, emptyDamage(), pose, sampleCars);
    const out = ring.sampleAt(1.0, DEFAULT_SEDAN_SPEC)!;
    expect(out.traffic.map(c => c.kind)).toEqual([...VEHICLE_KINDS]);
    expect(out.traffic[2]!.lane).toBe(3);
    expect(out.traffic[3]!.smashed).toBe(true);
    expect(out.traffic[3]!.launchY).toBeCloseTo(2.4, 2);
    expect(out.traffic.find(c => c.kind === 'sedan')).toMatchObject({ wrongWay: true, hazardLights: true });
    expect(out.traffic.find(c => c.kind === 'suv')?.reversing).toBe(true);
  });

  it('街机模式“正义执行”撞飞/引爆乱入三轮与拖拉机：车损大幅降低且奖励收益远大于车损', async () => {
    sim = new Simulation(new RapierAdapter(), undefined, { seed: 5, mode: 'arcade', forcedScenario: 'wrongWay' });
    await sim.init(110);
    sim.setSlowMode('off');

    // 在玩家正前方依次放置乱入电动三轮和拖拉机
    const s0 = sim.getReadonlyState();
    const playerS = s0.originOffsetZ - s0.pose.position.z;
    const trike = s0.traffic.find(c => c.kind === 'etrike')!;
    const tractor = s0.traffic.find(c => c.kind === 'tractor')!;
    trike.lane = 1;
    trike.x = trike.prevX = s0.pose.position.x;
    trike.s = trike.prevS = playerS + 20;
    trike.speed = 8;
    trike.rogue = true;
    tractor.lane = 1;
    tractor.x = tractor.prevX = s0.pose.position.x;
    tractor.s = tractor.prevS = playerS + 46;
    tractor.speed = 6;
    tractor.rogue = true;

    const afterSmash = advance(sim, 3.0, () => gas, s => s.arcade.rogueClearedCount >= 2);
    expect(afterSmash.arcade.rogueClearedCount).toBe(2);
    expect(afterSmash.arcade.funScore).toBeGreaterThan(700);
    expect(afterSmash.arcade.popup?.key).toBe('bonusTractor');
    // 车损仅轻微刮擦（三轮 2% + 拖拉机 3% = 5%，绝不重撞终局）
    expect(afterSmash.damagePct).toBeCloseTo(5, 1);
    expect(afterSmash.result).toBeNull();
    expect(trike.smashed).toBe(true);
    expect(tractor.smashed).toBe(true);
    // 飞出方向沿车头正前方（launchVz 远大于侧向 launchVx）且明显腾空
    expect(trike.launchVz ?? 0).toBeGreaterThan(35);
    expect(Math.abs(trike.launchVx ?? 0)).toBeLessThan((trike.launchVz ?? 0) * 0.35);
    expect(trike.launchY ?? 0).toBeGreaterThan(1.5);
    expect(afterSmash.lastSmash).not.toBeNull();

    // 统计多样本（覆盖不同随机种子）：纯撞飞（约 72%）显著高于爆炸（含飞行途中延时爆炸 + 当场爆炸，约 28%）
    let launchOnly = 0;
    let exploded = 0;
    let midAirExploded = 0;
    for (let trial = 0; trial < 40; trial++) {
      sim.resetDrive(130, 101 + trial * 7919);
      const st = sim.getReadonlyState();
      const ps = st.originOffsetZ - st.pose.position.z;
      const target = st.traffic.find(c => c.kind === 'etrike')!;
      target.lane = 1;
      target.x = target.prevX = st.pose.position.x;
      target.s = target.prevS = ps + 16;
      target.speed = 6;
      target.rogue = true;
      const endSt = advance(sim, 1.5, () => gas, s => !!s.lastExplosion);
      if (endSt.lastExplosion) {
        exploded++;
        if (endSt.simTime > 0.6) midAirExploded++;
      } else if (endSt.lastSmash) {
        launchOnly++;
      }
    }
    expect(launchOnly).toBeGreaterThan(exploded);
    expect(exploded).toBeGreaterThan(0);
    expect(midAirExploded).toBeGreaterThan(0);

    // 判官评级单独核算。5% 车损影响车况和驾驶明细，2 次清理计入战果。
    const { scoreSession } = await import('../../src/core/scoring/ScoringEngine');
    const scored = scoreSession({
      distanceMeters: 1200,
      damage: { front: 5, rear: 0, left: 0, right: 0 },
      damagePct: 5,
      incidents: [{
        id: 'm1', type: 'etrikeSwerve', targetId: trike.id, start: 8, firstVisible: 8,
        firstInput: 8.2, contact: null, end: 10, outcome: 'avoided', damageAtStart: 0, damageDelta: 0,
      }],
      impacts: [],
      reason: 'normal',
      replayAvailable: true,
      gameMode: 'arcade',
      arcadeStats: afterSmash.arcade,
    });
    expect(scored.components).toEqual([38, 25, 15, 10, 10]);
    expect(scored.judgeScore).toBe(afterSmash.arcade.funScore);
    expect(scored.judgeComponents).toEqual({ strikes: 10, condition: 28.5, achievements: 10 });
    expect(scored.score).toBe(49);
    expect(scored.grade).toBe('D');
  }, 12_000);

  it.each(['etrikeSwerve', 'ebikeWeave', 'wrongWay', 'reversingCar'] as ScenarioType[])(
    '中国路况险情 %s 能自然触发、产生快照并支持撞飞或避险结算',
    async type => {
      sim = new Simulation(new RapierAdapter(), undefined, { seed: 2, mode: 'arcade', forcedScenario: type });
      await sim.init(100);
      sim.setSlowMode('off');

      const triggered = advance(sim, 26, () => ({ throttle: 0.65, brake: 0, steer: 0 }), s => !!s.incident);
      expect(triggered.incident?.type).toBe(type);
      expect(sim.snapshots.size).toBe(1);

      // 保持直行或变道直至事件结束（撞飞或避开均算正向完成，绝不重撞终局）
      const resolved = advance(sim, 12, () => ({ throttle: 0.7, brake: 0, steer: 0 }), s => s.incident?.outcome !== 'active');
      expect(resolved.incident?.outcome).toBe('avoided');
      expect(resolved.result).toBeNull();

      const res = sim.endDrive();
      expect(res.gameMode).toBe('arcade');
      expect(res.score).not.toBeNull();
      expect(res.funScore).toBeGreaterThan(0);
      expect(res.topSpeedKmh).toBeGreaterThan(95);
    },
    18_000,
  );

  // 从同一条直道的碰撞前快照开始，排除随机车流、连撞后掉头及重新加速的影响。
  function prepareImpact(drive: Simulation, kind: 'truck' | 'sedan', initialDamage = 0) {
    const { pose, originOffsetZ } = drive.getReadonlyState();
    const x = pose.position.x;
    const s = originOffsetZ - pose.position.z + 20;
    drive.captureIncidentSnapshot('impact');
    const entry = drive.snapshots.get('impact')!;
    entry.traffic = [{
      id: 1, kind, truck: kind === 'truck', lane: 1, direction: 1,
      x, prevX: x, s, prevS: s, speed: 18, cruise: 18, yaw: 0, braking: false, cooldown: 30,
    }];
    entry.damage = { ...emptyDamage(), front: initialDamage };
    drive.restoreIncidentSnapshot('impact');
    return entry;
  }

  it('极速模式高速撞货车会受损并使对方偏移，撞小轿车会将其撞飞', async () => {
    sim = new Simulation(new RapierAdapter(), undefined, { seed: 3, mode: 'arcade' });
    await sim.init(180);
    sim.setSlowMode('off');
    prepareImpact(sim, 'truck');
    const startX = sim.getReadonlyState().pose.position.x;
    const hit = advance(sim, 1, () => gas, s => s.damagePct > 0);
    expect(hit.damagePct).toBeGreaterThan(0);
    expect(hit.result).toBeNull();
    const deflected = advance(sim, 1, () => ({ throttle: 0, brake: 0.4, steer: 0 }),
      s => Math.abs(s.traffic.find(c => c.id === 1)!.x - startX) > .5);
    const truck = deflected.traffic.find(c => c.id === 1)!;
    expect(Math.abs(truck.x - startX)).toBeGreaterThan(.5);
    expect(truck.smashed).toBeFalsy();
    expect(truck.hazardLights).toBe(true);

    sim.resetDrive(150, 13);
    prepareImpact(sim, 'sedan');
    const airborne = advance(sim, 1.5, () => gas, s => (s.traffic.find(c => c.id === 1)?.launchY ?? 0) > 0);
    expect(airborne.traffic.find(c => c.id === 1)?.smashed).toBe(true);
    expect(airborne.traffic.find(c => c.id === 1)?.launchY).toBeGreaterThan(0);
    expect(airborne.result).toBeNull();
  });

  it('极速模式满损后仍可行驶和受损，耗尽最后一点耐久才报废', async () => {
    sim = new Simulation(new RapierAdapter(), undefined, { seed: 3, mode: 'arcade' });
    await sim.init(180);
    sim.setSlowMode('off');
    const beforeImpact = prepareImpact(sim, 'truck', 100);
    const continuing = advance(sim, 1, () => gas, s => damageLoad(s.damage) > 100);
    expect(continuing.result).toBeNull();
    expect(continuing.damagePct).toBe(100);
    expect(damageLoad(continuing.damage)).toBeGreaterThan(100);
    expect(damageLoad(continuing.damage)).toBeLessThan(ARCADE_DAMAGE_LIMIT);

    beforeImpact.damage = { ...emptyDamage(), front: ARCADE_DAMAGE_LIMIT - 1 };
    sim.restoreIncidentSnapshot(beforeImpact.incidentId);
    const final = advance(sim, 1, () => gas);
    expect(final.result).toMatchObject({ reason: 'scrap', damagePct: 100 });
    expect(damageLoad(final.damage)).toBeCloseTo(ARCADE_DAMAGE_LIMIT);
  });

  it('极速模式主动结束后计入里程与最高趣味分', async () => {
    sim = new Simulation(new RapierAdapter(), undefined, { seed: 9, mode: 'arcade' });
    await sim.init(120);
    sim.setSlowMode('off');
    advance(sim, 6.5, () => gas);
    const manualRes = sim.endDrive('normal');
    expect(manualRes.score).not.toBeNull();
    expect(manualRes.distanceMeters).toBeGreaterThan(150);
    expect(manualRes.funScore).toBeGreaterThan(0);
    expect(manualRes.avgSpeedKmh).toBeGreaterThan(90);

    const { RecordsStore } = await import('../../src/platform/storage/RecordsStore');
    const storeMap = new Map<string, string>();
    const db = new RecordsStore({
      getItem: k => storeMap.get(k) ?? null,
      setItem: (k, v) => { storeMap.set(k, v); },
      removeItem: k => { storeMap.delete(k); },
    });
    expect(db.finish('arcade-run-1', manualRes, 'official', 1000)).toBe(true);
    expect(db.snapshot.best.funScore).toBe(manualRes.funScore);
    expect(db.snapshot.best.distanceMeters).toBeCloseTo(manualRes.distanceMeters, 2);
  }, 20_000);

  it('正向玩梗称号系统：覆盖模范司机、纽北冠军、菜鸟、老司机、高速判官、贴地飞行员与无伤大师', async () => {
    const { pickArcadePersona } = await import('../../src/core/scoring/ArcadePersonas');
    const base = {
      distanceMeters: 2000,
      damagePct: 30,
      avoidedCount: 1,
      collisionCount: 1,
      lastImpact: 'traffic' as const,
      topSpeedKmh: 165,
      avgSpeedKmh: 120,
      highSpeedSec: 0,
      nearMissCount: 2,
      maxCombo: 2,
      rogueClearedCount: 0,
    };
    expect(pickArcadePersona({ ...base, distanceMeters: 8500, avgSpeedKmh: 162 }).id).toBe('nurburgringChamp');
    expect(pickArcadePersona({ ...base, distanceMeters: 10500, damagePct: 0, collisionCount: 0, rogueClearedCount: 0, avgSpeedKmh: 112 }).id).toBe('modelDriver');
    expect(pickArcadePersona({ ...base, distanceMeters: 600, damagePct: 100 }).id).toBe('rookie');
    expect(pickArcadePersona({ ...base, distanceMeters: 5200 }).id).toBe('oldDriver');
    expect(pickArcadePersona({ ...base, distanceMeters: 9500 }).id).toBe('oldDriverLegend');
    expect(pickArcadePersona({ ...base, rogueClearedCount: 7 }).id).toBe('justiceLord');
    expect(pickArcadePersona({ ...base, rogueClearedCount: 4 }).id).toBe('justiceHero');
    expect(pickArcadePersona({ ...base, topSpeedKmh: 249, highSpeedSec: 12 }).id).toBe('hyperPilot');
    expect(pickArcadePersona({ ...base, nearMissCount: 10 }).id).toBe('nearMissAce');
    expect(pickArcadePersona({ ...base, damagePct: 0, avoidedCount: 2 }).id).toBe('cleanMaster');
    expect(pickArcadePersona({ ...base, lastImpact: 'guardrail', collisionCount: 3 }).id).toBe('railPolisher');
    expect(pickArcadePersona({ ...base, topSpeedKmh: 110, damagePct: 0, avoidedCount: 0 }).id).toBe('zenCruiser');
  });
});
