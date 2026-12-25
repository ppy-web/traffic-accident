import { afterEach, describe, expect, it } from 'vitest';
import { Simulation, type ScenarioType, type SimReadonlyState } from '../../src/core/Simulation';
import { RapierAdapter } from '../../src/core/physics/RapierAdapter';
import { FrameRing } from '../../src/core/record/FrameRing';
import { emptyDamage } from '../../src/core/model';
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

  it('街机模式生成电动三轮、电动二轮、面包车、大客车与 SUV，FrameRing 完整还原车种与特殊灯态', async () => {
    sim = new Simulation(new RapierAdapter(), undefined, { seed: 11, mode: 'arcade' });
    await sim.init(80);
    const kinds = new Set(sim.getReadonlyState().traffic.map(c => vehicleKind(c)));
    expect(kinds.has('etrike')).toBe(true);
    expect(kinds.has('ebike')).toBe(true);
    expect(kinds.has('van')).toBe(true);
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
      yaw: kind === 'van' ? Math.PI : 0,
      braking: false,
      cooldown: 0,
      truck: kind === 'truck',
      loaded: kind === 'truck',
      kind,
      hazardLights: kind === 'van' || kind === 'etrike',
      wrongWay: kind === 'van',
      reversing: kind === 'suv',
      rogue: kind === 'etrike' || kind === 'ebike' || kind === 'van',
      smashed: kind === 'ebike',
      launchY: kind === 'ebike' ? 2.4 : 0,
    }));
    ring.pushState(1.0, 0, 10, emptyDamage(), pose, sampleCars);
    const out = ring.sampleAt(1.0, DEFAULT_SEDAN_SPEC)!;
    expect(out.traffic.map(c => c.kind)).toEqual([...VEHICLE_KINDS]);
    expect(out.traffic[2]!.lane).toBe(3);
    expect(out.traffic[3]!.smashed).toBe(true);
    expect(out.traffic[3]!.launchY).toBeCloseTo(2.4, 2);
    expect(out.traffic[4]!.wrongWay).toBe(true);
    expect(out.traffic[4]!.hazardLights).toBe(true);
    expect(out.traffic[6]!.reversing).toBe(true);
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

  it('极速狂飙耐撞机制：撞一次大货车绝不直接结束，仅当累计车损满 100% 时报废结算，且主动结束正常计入里程与趣味分', async () => {
    sim = new Simulation(new RapierAdapter(), undefined, { seed: 3, mode: 'arcade' });
    await sim.init(180);
    sim.setSlowMode('off');

    // 在正前方放置一辆正常大货车，180 km/h 迎头撞上一次
    const s0 = sim.getReadonlyState();
    const pS = s0.originOffsetZ - s0.pose.position.z;
    const truck = s0.traffic.find(c => c.direction === 1 && c.truck && !c.rogue)!;
    const startTruckX = s0.pose.position.x;
    truck.lane = 1;
    truck.x = truck.prevX = startTruckX;
    truck.s = truck.prevS = pS + 20;
    truck.speed = truck.cruise = 18;
    truck.cooldown = 30;

    const afterOneHit = advance(sim, 1.0, () => gas, s => s.damagePct > 0);
    expect(afterOneHit.damagePct).toBeGreaterThan(0);
    expect(afterOneHit.damagePct).toBeLessThanOrEqual(20.5);
    expect(afterOneHit.result).toBeNull();
    // 大车被撞必须有偏离路线与车身摇晃反馈，不能纹丝不动（也不会飞天）
    const afterDeflect = advance(sim, 0.45, () => ({ throttle: 0, brake: 0.4, steer: 0 }));
    const hitTruck = afterDeflect.traffic.find(c => c.id === truck.id)!;
    expect(Math.abs(hitTruck.x - startTruckX)).toBeGreaterThan(0.5);
    expect(hitTruck.smashed).toBeFalsy();
    expect(hitTruck.hazardLights).toBe(true);

    // 验证普通小轿车被高速撞击时会被直接撞飞，而不是纹丝不动
    sim.resetDrive(150, 13);
    const sCar = sim.getReadonlyState();
    const sCarPlayerS = sCar.originOffsetZ - sCar.pose.position.z;
    const sedan = sCar.traffic.find(c => c.direction === 1 && c.kind === 'sedan' && !c.rogue)!;
    sedan.lane = 1;
    sedan.x = sedan.prevX = sCar.pose.position.x;
    sedan.s = sedan.prevS = sCarPlayerS + 18;
    sedan.speed = sedan.cruise = 16;
    sedan.cooldown = 30;
    const afterCarHit = advance(sim, 1.0, () => gas, s => !!s.traffic.find(c => c.id === sedan.id)?.smashed);
    const flewSedan = afterCarHit.traffic.find(c => c.id === sedan.id)!;
    expect(flewSedan.smashed).toBe(true);
    expect(afterCarHit.result).toBeNull();
    const afterCarAir = advance(sim, 0.25, () => gas);
    expect(afterCarAir.traffic.find(c => c.id === sedan.id)?.launchY ?? 0).toBeGreaterThan(0.8);

    // 重新切回多次重撞大车直至累计车损达到 100%，才自动结束为 scrap
    sim.resetDrive(180, 3);
    let hitCount = 0;
    let cur = sim.getReadonlyState();
    const centerX = getForwardLaneCenterX(1);
    // 连撞会把车转到逆向或顶住护栏。测试驾驶员先倒出、调头，再进行下一次撞击。
    let backingOut = false;
    const keepCenter = ({ pose }: SimReadonlyState) => {
      const heading = pose.rotation.y * pose.rotation.w;
      if (pose.speedKmh < 2 && Math.abs(heading) > 0.4) backingOut = true;
      if (pose.speedKmh > 12) backingOut = false;
      if (backingOut) return { throttle: 0, brake: 1, steer: heading > 0 ? -1 : 1 };
      const correction = (centerX - pose.position.x) * 0.13 + 2.4 * heading + pose.angularVelocity.y * 0.2;
      const steer = Math.abs(pose.rotation.y) > 0.7
        ? (pose.position.x > centerX ? 1 : -1)
        : Math.max(-0.6, Math.min(0.6, correction));
      return { throttle: 1, brake: 0, steer };
    };
    const moveTruckBehind = (id: number, s: SimReadonlyState) => {
      const t = s.traffic.find(c => c.id === id);
      if (t) {
        t.knockTimer = 0;
        t.knockVx = 0;
        t.s = t.prevS = (s.originOffsetZ - s.pose.position.z) - 80;
      }
    };
    while (!cur.result && hitCount < 14) {
      // 驶离碰撞体并重新提速，再把一辆大车摆在正前方高速撞击
      if (hitCount > 0) cur = advance(sim, 2.6, keepCenter);
      if (cur.result) break;
      const curS = cur.originOffsetZ - cur.pose.position.z;
      const nextTruck = cur.traffic.find(c => c.direction === 1 && c.truck && !c.rogue)!;
      nextTruck.knockTimer = 0;
      nextTruck.knockVx = 0;
      nextTruck.lane = 1;
      nextTruck.x = nextTruck.prevX = cur.pose.position.x;
      nextTruck.s = nextTruck.prevS = curS + 16;
      nextTruck.speed = nextTruck.cruise = 6;
      nextTruck.cooldown = 30;
      const before = cur.damagePct;
      cur = advance(sim, 1.5, keepCenter, s => s.damagePct > before + 0.5);
      moveTruckBehind(nextTruck.id, cur);
      hitCount++;
    }
    expect(cur.result).not.toBeNull();
    expect(cur.result!.reason).toBe('scrap');
    expect(cur.result!.damagePct).toBeCloseTo(100, 1);
    expect(cur.result!.collisionCount).toBeGreaterThanOrEqual(5);
    expect(cur.result!.distanceMeters).toBeGreaterThan(50);

    // 验证街机模式即使未触发险情，开出 200 米后主动结束也会产出有效结算并保存最高趣味分
    sim.resetDrive(120, 9);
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
