import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { Simulation, type SimReadonlyState } from '../../src/core/Simulation';
import { RapierAdapter } from '../../src/core/physics/RapierAdapter';
import { PLAYER_VEHICLES } from '../../src/core/PlayerVehicles';
import { FrameRing } from '../../src/core/record/FrameRing';
import { emptyDamage, type ScenarioType } from '../../src/core/model';
import { DEFAULT_SEDAN_SPEC, type RoadHazard, type VehiclePose } from '../../src/core/types';
import { getForwardLaneCenterX } from '../../src/core/world/HighwayConfig';
import { nextTunnelBounds, tunnelCoverAt } from '../../src/core/world/BiomeTimeline';
import { tunnelAccidentSite } from '../../src/core/scenarios/encounter';
import { RecordsStore } from '../../src/platform/storage/RecordsStore';
import { SpeedFx } from '../../src/render/effects/SpeedFx';

let sim: Simulation | null = null;
const coast = { throttle: 0, brake: 0, steer: 0 };
const gas = { throttle: 0.85, brake: 0, steer: 0 };
const brake = { throttle: 0, brake: 1, steer: 0 };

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
  for (let i = 0; i < Math.round(seconds * 60) && !s.result && !(until?.(s)); i++) {
    drive.setInput(inputFn(s));
    s = drive.update(1 / 60);
  }
  return s;
}

function steerToX(targetX: number, throttle = 0.75) {
  return (s: SimReadonlyState) => {
    const steer = Math.max(-1, Math.min(1, 0.22 * (targetX - s.pose.position.x) - s.pose.linearVelocity.x * 0.30));
    return { throttle, brake: 0, steer };
  };
}

function clearForwardTraffic(drive: Simulation, keepPredicate?: (c: SimReadonlyState['traffic'][number]) => boolean) {
  for (const c of drive.getReadonlyState().traffic) {
    if (c.direction !== 1 || c.kind === 'police' || keepPredicate?.(c)) continue;
    c.lane = 2;
    c.x = c.prevX = getForwardLaneCenterX(2);
    c.s = c.prevS = (drive.getReadonlyState().originOffsetZ - drive.getReadonlyState().pose.position.z) - 240;
    c.cooldown = 120;
  }
}

describe('E / D / K / F / I / J / L · 全部剩余 7 项险情完整闭环', () => {
  it('E · 尊界 V800 断刹后滑行距离明显比正常空挡滑行更长，且保留断刹报警状态', async () => {
    sim = new Simulation(new RapierAdapter(), PLAYER_VEHICLES.v800, { seed: 4, mode: 'arcade' });
    await sim.init(140);
    sim.setSlowMode('off');
    clearForwardTraffic(sim);
    // 先在 140 km/h 长按刹车 0.6s 触发断刹，记录断刹时刻的车速
    const snapped = advance(sim, 0.6, () => brake);
    expect(snapped.pose.brakeFailed).toBe(true);
    const startSpeed = snapped.pose.speedKmh;
    const startDist = snapped.distanceMeters;
    const failedCoast = advance(sim, 4.5, () => coast);
    expect(failedCoast.pose.brakeFailed).toBe(true);
    const failedEndSpeed = failedCoast.pose.speedKmh;
    const failedDist = failedCoast.distanceMeters - startDist;

    // 重置到与断刹瞬间相同的车速，正常空挡滑行 4.5s 对比
    sim.resetDrive(startSpeed, 4, PLAYER_VEHICLES.v800);
    clearForwardTraffic(sim);
    const normalCoast = advance(sim, 4.5, () => coast);
    expect(failedEndSpeed).toBeGreaterThan(normalCoast.pose.speedKmh + 8);
    expect(failedDist).toBeGreaterThan(normalCoast.distanceMeters + 5);
  }, 15_000);

  it('D · 前方车道出现红标钉子障碍：变道可躲避；压到后先漏气提示、几秒后正式爆胎跑偏', async () => {
    // 1. 躲避分支
    sim = new Simulation(new RapierAdapter(), undefined, { seed: 2, mode: 'arcade', forcedScenario: 'nailBlowout' });
    await sim.init(100);
    sim.setSlowMode('off');
    clearForwardTraffic(sim);
    const triggered = advance(sim, 12, () => gas, s => !!s.incident);
    expect(triggered.incident?.type).toBe('nailBlowout');
    expect(triggered.roadHazards).toHaveLength(1);
    const nails = triggered.roadHazards[0]!;
    expect(nails.kind).toBe('nails');
    expect(nails.redLaneHint).toBe(true);
    expect(nails.lane).toBe(1);

    // 切到左车道（lane 0）成功躲过钉子
    const dodged = advance(sim, 6, steerToX(getForwardLaneCenterX(0)), s => s.incident?.outcome !== 'active');
    expect(dodged.incident?.outcome).toBe('avoided');
    expect(dodged.pose.nailPunctured).toBe(false);
    expect(dodged.pose.tireBlowout).toBe(false);

    // 2. 压中钉子 -> 延时几秒后正式爆胎分支 + 回放恢复
    sim.resetDrive(105, 2);
    clearForwardTraffic(sim);
    const spawned = advance(sim, 12, () => gas, s => !!s.incident);
    const hitState = advance(sim, 5, () => ({ throttle: 0.4, brake: 0, steer: 0 }), s => !!s.pose.nailPunctured);
    expect(hitState.pose.nailPunctured).toBe(true);
    expect(hitState.pose.tireBlowout).toBe(false);
    expect(hitState.roadHazards[0]?.triggered).toBe(true);

    // 1 秒后仍处于延时泄气阶段，尚未爆胎
    const midDelay = advance(sim, 1.0, () => ({ throttle: 0.35, brake: 0, steer: 0 }));
    expect(midDelay.pose.nailPunctured).toBe(true);
    expect(midDelay.pose.tireBlowout).toBe(false);

    // 再过 1.5 秒（总计超过 2.2 秒）正式爆胎，且产生横向跑偏
    const blown = advance(sim, 1.6, () => ({ throttle: 0.35, brake: 0, steer: 0 }), s => !!s.pose.tireBlowout);
    expect(blown.pose.nailPunctured).toBe(false);
    expect(blown.pose.tireBlowout).toBe(true);
    const xAtBlow = blown.pose.position.x;
    const drifted = advance(sim, 1.1, () => ({ throttle: 0.35, brake: 0, steer: 0 }));
    expect(Math.abs(drifted.pose.position.x - xAtBlow)).toBeGreaterThan(0.25);

    // 回放应完整还原钉子红标与爆胎状态
    const res = sim.endDrive();
    expect(res.replayAvailable).toBe(true);
    const range = sim.getReplayRange()!;
    expect(sim.seekReplay(spawned.simTime + 0.05)).toBe(true);
    expect(sim.getReadonlyState().roadHazards[0]).toMatchObject({ kind: 'nails', redLaneHint: true });
    expect(sim.seekReplay(Math.min(range.end, blown.simTime + 0.05))).toBe(true);
    expect(sim.getReadonlyState().pose.tireBlowout).toBe(true);
  }, 15_000);

  it('K · 香蕉皮 / 积水 / 积雪均可生成、可提前躲避，压上后产生明显侧滑失控', async () => {
    const seenKinds = new Set<string>();
    for (let seed = 1; seed <= 16; seed++) {
      sim?.dispose();
      sim = new Simulation(new RapierAdapter(), undefined, { seed, mode: 'arcade', forcedScenario: 'slipperySkid' });
      await sim.init(100);
      sim.setSlowMode('off');
      clearForwardTraffic(sim);
      const st = advance(sim, 11, () => gas, s => !!s.incident);
      const kind = st.roadHazards[0]?.kind;
      if (kind) seenKinds.add(kind);
      if (seenKinds.size === 3) break;
    }
    expect(seenKinds.has('banana')).toBe(true);
    expect(seenKinds.has('puddle')).toBe(true);
    expect(seenKinds.has('snow')).toBe(true);

    // 压上障碍触发侧滑失控与偏航甩尾
    sim!.resetDrive(110, 5);
    clearForwardTraffic(sim!);
    advance(sim!, 11, () => gas, s => !!s.incident);
    expect(sim!.getReadonlyState().roadHazards[0]?.redLaneHint).toBe(false);
    const skidding = advance(sim!, 5, () => ({ throttle: 0.4, brake: 0, steer: 0 }), s => !!s.pose.skidding);
    expect(skidding.pose.skidding).toBe(true);
    expect(['banana', 'puddle', 'snow']).toContain(skidding.pose.skidKind);
    const afterSlip = advance(sim!, 0.4, () => ({ throttle: 0.2, brake: 0, steer: 0 }));
    expect(
      Math.abs(afterSlip.pose.angularVelocity.y) + Math.abs(afterSlip.pose.linearVelocity.x),
    ).toBeGreaterThan(0.5);

    // 变道躲避不触发侧滑
    sim!.resetDrive(100, 5);
    clearForwardTraffic(sim!);
    advance(sim!, 11, () => gas, s => !!s.incident);
    const dodged = advance(sim!, 6, steerToX(getForwardLaneCenterX(0)), s => s.incident?.outcome !== 'active');
    expect(dodged.incident?.outcome).toBe('avoided');
    expect(dodged.pose.skidding).toBe(false);
  }, 20_000);

  it('F · 三车龟速并排堵死三条行车道：既可创飞一辆车开路，也可走最右侧应急车道超车', async () => {
    // 1. 创飞开路分支
    sim = new Simulation(new RapierAdapter(), undefined, { seed: 6, mode: 'arcade', forcedScenario: 'slowBlockade' });
    await sim.init(115);
    sim.setSlowMode('off');
    const started = advance(sim, 22, steerToX(getForwardLaneCenterX(1), 0.7), s => !!s.incident);
    expect(started.incident?.type).toBe('slowBlockade');
    expect(started.incident?.targetIds).toHaveLength(3);
    const wallSet = new Set(started.incident!.targetIds!);
    const wallCars = started.incident!.targetIds!.map(id => started.traffic.find(c => c.id === id)!);
    expect(new Set(wallCars.map(c => c.lane))).toEqual(new Set([0, 1, 2]));
    expect(wallCars.every(c => c.blockade && c.rogue)).toBe(true);
    // 移除非堵路编队的挡路杂车，专注验证直接创飞中车道龟速堵路车
    for (const c of started.traffic) {
      if (c.direction === 1 && !wallSet.has(c.id) && c.kind !== 'police' && c.lane === 1) {
        c.s = c.prevS = (started.originOffsetZ - started.pose.position.z) - 220;
      }
    }

    // 直冲创飞中车道龟速车
    const smashed = advance(sim, 8, steerToX(getForwardLaneCenterX(1), 0.9), s => s.incident?.outcome !== 'active');
    expect(smashed.incident?.outcome).toBe('avoided');
    expect(smashed.arcade.rogueClearedCount).toBeGreaterThanOrEqual(1);
    expect(smashed.arcade.popup?.key).toBe('bonusBlockade');

    // 2. 切最右侧应急车道无伤超车分支
    sim.resetDrive(115, 6);
    const started2 = advance(sim, 22, steerToX(getForwardLaneCenterX(1), 0.7), s => !!s.incident);
    expect(started2.incident?.type).toBe('slowBlockade');
    const wallSet2 = new Set(started2.incident!.targetIds!);
    for (const c of started2.traffic) {
      if (c.direction === 1 && !wallSet2.has(c.id) && (c.kind === 'police' || c.lane >= 2)) {
        c.s = c.prevS = (started2.originOffsetZ - started2.pose.position.z) - 220;
      }
    }
    const passed = advance(sim, 8, steerToX(getForwardLaneCenterX(3), 0.85), s => s.incident?.outcome !== 'active');
    expect(passed.incident?.outcome).toBe('avoided');
    expect(passed.incident?.damageDelta).toBe(0);
    expect(passed.result).toBeNull();
  }, 20_000);

  it('I · 一公里隧道分开调度入口与出口事故，洞内中段不会占用险情调度', () => {
    expect(tunnelAccidentSite(900, 30)?.s).toBe(1056);
    expect(tunnelAccidentSite(1030, 30)).toBeNull();
    expect(tunnelAccidentSite(1500, 30)).toBeNull();
    expect(tunnelAccidentSite(1900, 30)?.s).toBe(2058);
    expect(tunnelAccidentSite(3300, 30)).toBeFalsy();
    expect(tunnelAccidentSite(6100, 30)?.s).toBe(6256);
  });

  it('I · SpeedFx 回放暂停、倒拖与换原点下隧道曝光和擦肩侧推保持一致，且尊重互通遮挡', () => {
    const fx = new SpeedFx();
    const carRoot = new THREE.Object3D();
    const sample = (
      s: number,
      t: number,
      dt: number,
      opts: {
        origin?: number;
        speed?: number;
        distance?: number;
        nearCar?: boolean;
        reduced?: boolean;
        mode?: 'arcade' | 'classic';
        active?: boolean;
      } = {},
    ) => {
      const origin = opts.origin ?? 0;
      const speed = opts.speed ?? 120;
      const distance = opts.distance ?? s;
      const mode = opts.mode ?? 'arcade';
      const active = opts.active ?? true;
      fx.reducedMotion = opts.reduced ?? false;
      carRoot.position.set(6.825, 0, origin - s);
      const state = {
        simTime: t,
        originOffsetZ: origin,
        distanceMeters: distance,
        mode,
        demo: false,
        replay: true,
        pose: {
          speedKmh: speed,
          forwardSpeedMs: speed / 3.6,
          position: { x: 6.825, y: 0.5, z: origin - s },
          reversing: false,
        },
        traffic: opts.nearCar
          ? [{ id: 22, s: s + 0.5, x: 9.0, kind: 'sedan', speed: 21, direction: 1 }]
          : [],
      } as unknown as SimReadonlyState;
      const adapt = fx.update(dt, state, carRoot, 'Q3', tunnelCoverAt(s), active);
      const cam = new THREE.PerspectiveCamera();
      fx.applyCameraMotion(cam, speed, active);
      return {
        ...adapt,
        camX: cam.position.x,
        camY: cam.position.y,
        camRotZ: cam.rotation.z,
      };
    };

    try {
      const checkStable = (
        s: number,
        opts: Parameters<typeof sample>[3] = {},
      ) => {
        fx.reset();
        const first = sample(s, 7, 0.05, opts);
        const next = sample(s, 7, 1 / 60, opts);
        for (let i = 0; i < 60; i++) sample(s, 7, 1 / 30, opts);
        const held = sample(s, 7, 1 / 60, opts);
        const shifted = sample(s, 7, 1 / 60, { ...opts, origin: 2000 });
        sample(s + 240, 11, 0.02, opts);
        const rewound = sample(s, 7, 1 / 20, opts);
        for (const frame of [next, held, shifted, rewound]) {
          expect(frame.darkAdapt).toBeCloseTo(first.darkAdapt, 6);
          expect(frame.glareAdapt).toBeCloseTo(first.glareAdapt, 6);
          expect(frame.exposureBoost).toBeCloseTo(first.exposureBoost, 6);
          expect(frame.camX).toBeCloseTo(first.camX, 6);
          expect(frame.camY).toBeCloseTo(first.camY, 6);
          expect(frame.camRotZ).toBeCloseTo(first.camRotZ, 6);
        }
        return first;
      };

      const enter = checkStable(1008);
      expect(enter.darkAdapt).toBeGreaterThan(0.65);

      const exit = checkStable(2030, { distance: 31800 });
      expect(exit.glareAdapt).toBeGreaterThan(0.4);

      const blocked = checkStable(2030, { distance: 10530, mode: 'arcade' });
      expect(blocked.glareAdapt).toBe(0);

      const classicExit = checkStable(2020, { distance: 10520, mode: 'classic' });
      expect(classicExit.glareAdapt).toBeGreaterThan(0.5);

      const reduced = checkStable(2020, { distance: 10520, mode: 'classic', reduced: true });
      expect(reduced.glareAdapt).toBeCloseTo(classicExit.glareAdapt * 0.35, 6);
      expect(reduced.camX).toBe(0);

      const pass = checkStable(2150, { speed: 185, nearCar: true });
      const clear = checkStable(2150, { speed: 185, nearCar: false });
      expect(pass.camX).toBeLessThan(clear.camX - 0.01);

      const inactive = checkStable(2010, { active: false });
      expect(inactive.glareAdapt).toBe(0);
    } finally {
      fx.dispose();
    }
  });

  it('I · 隧道明暗适应（进洞黑洞暗适应 + 出洞强光闪眼慢慢恢复）与隧道事故车', async () => {
    // 1. 隧道坐标真源与 SpeedFx 进洞暗适应/出洞强光闪眼曲线校验
    const tunnel = nextTunnelBounds(0);
    expect(tunnel.enterS).toBe(1000);
    expect(tunnel.exitS).toBe(2000);
    expect(tunnelCoverAt(980)).toBe(0);
    expect(tunnelCoverAt(1100)).toBe(1);
    expect(tunnelCoverAt(2020)).toBe(0);

    const fx = new SpeedFx();
    const dummyObj = new THREE.Object3D();
    sim = new Simulation(new RapierAdapter(), undefined, { seed: 8, mode: 'arcade', forcedScenario: 'tunnelAccident' });
    await sim.init(110);
    sim.setSlowMode('off');
    const baseState = sim.getReadonlyState();
    const mkState = (s: number): SimReadonlyState => ({
      ...baseState,
      originOffsetZ: s,
      pose: { ...baseState.pose, position: { ...baseState.pose.position, z: 0 } },
    });
    // 洞外 -> 刚入洞：触发强暗适应并在 2 秒内缓慢恢复
    fx.update(1 / 60, mkState(986), dummyObj, 'Q0', tunnelCoverAt(986), true);
    const entered = fx.update(1 / 60, mkState(1008), dummyObj, 'Q0', tunnelCoverAt(1008), true);
    expect(entered.darkAdapt).toBeGreaterThan(0.85);
    expect(entered.exposureBoost).toBeLessThan(-0.5);
    let afterDark = entered;
    for (let i = 0; i < 60; i++) afterDark = fx.update(1 / 60, mkState(1031), dummyObj, 'Q0', 1, true);
    expect(afterDark.darkAdapt).toBeGreaterThan(0.25);
    expect(afterDark.darkAdapt).toBeLessThan(entered.darkAdapt);

    // 洞内 -> 刚出洞：触发强光闪眼并缓慢恢复（Q0 档也生效）
    fx.update(1 / 60, mkState(1989), dummyObj, 'Q0', tunnelCoverAt(1989), true);
    const exited = fx.update(1 / 60, mkState(2010), dummyObj, 'Q0', tunnelCoverAt(2010), true);
    expect(exited.glareAdapt).toBeGreaterThan(0.85);
    expect(exited.exposureBoost).toBeGreaterThan(0.6);
    let afterGlare = exited;
    for (let i = 0; i < 60; i++) afterGlare = fx.update(1 / 60, mkState(2044), dummyObj, 'Q0', 0, true);
    expect(afterGlare.glareAdapt).toBeGreaterThan(0.3);
    expect(afterGlare.glareAdapt).toBeLessThan(exited.glareAdapt);

    // 2. 真实驾驶进入山区隧道触发静止双闪事故车，清出邻道后变道成功避险
    const nearTunnel = advance(sim, 36, s => {
      for (const c of s.traffic) {
        if (c.direction === 1 && !c.wrecked && c.kind !== 'police' && c.lane === 1) {
          c.lane = 2;
          c.x = c.prevX = getForwardLaneCenterX(2);
        }
      }
      return steerToX(getForwardLaneCenterX(1), 0.72)(s);
    }, s => !!s.incident);
    expect(nearTunnel.incident?.type).toBe('tunnelAccident');
    expect(['enter', 'exit']).toContain(nearTunnel.incident?.tunnelPhase);
    const wreck = nearTunnel.traffic.find(c => c.id === nearTunnel.incident!.targetId)!;
    expect(wreck.wrecked).toBe(true);
    expect(wreck.hazardLights).toBe(true);
    expect(wreck.speed).toBe(0);
    // 避让前清出左车道常规车流，专注验证绕开隧道事故车
    for (const c of nearTunnel.traffic) {
      if (c.direction === 1 && c.id !== wreck.id && c.lane === 0) {
        c.s = c.prevS = (nearTunnel.originOffsetZ - nearTunnel.pose.position.z) - 220;
      }
    }
    const avoided = advance(sim, 8, steerToX(getForwardLaneCenterX(0), 0.55), s => s.incident?.outcome !== 'active');
    expect(avoided.incident?.outcome).toBe('avoided');
    expect(avoided.result).toBeNull();
  }, 25_000);

  it('J · 后方失控大货车鸣笛高速逼近：方向为 rear、持续鸣笛，变道后大货车呼啸超过并成功避险', async () => {
    sim = new Simulation(new RapierAdapter(), undefined, { seed: 9, mode: 'arcade', forcedScenario: 'rearTruck' });
    await sim.init(95);
    sim.setSlowMode('off');
    const started = advance(sim, 20, steerToX(getForwardLaneCenterX(1), 0.25), s => !!s.incident);
    expect(started.incident?.type).toBe('rearTruck');
    expect(started.incident?.direction).toBe('rear');
    const truck = started.traffic.find(c => c.id === started.incident!.targetId)!;
    const playerS = started.originOffsetZ - started.pose.position.z;
    expect(truck.truck).toBe(true);
    expect(truck.s).toBeLessThan(playerS);
    expect(truck.honking).toBe(true);
    expect(truck.hazardLights).toBe(true);
    expect(truck.speed).toBeGreaterThan(started.pose.forwardSpeedMs + 5);

    // 立刻向左变道躲避，后方大货车从原车道高速呼啸超车过去
    for (const c of started.traffic) {
      if (c.direction === 1 && c.id !== truck.id && c.lane === 0) {
        c.s = c.prevS = playerS - 220;
      }
    }
    const cleared = advance(sim, 7, steerToX(getForwardLaneCenterX(0), 0.25), s => s.incident?.outcome !== 'active');
    expect(cleared.incident?.outcome).toBe('avoided');
    const truckAfter = cleared.traffic.find(c => c.id === truck.id)!;
    expect(truckAfter.s).toBeGreaterThan(cleared.originOffsetZ - cleared.pose.position.z);
    expect(cleared.incident?.damageDelta).toBe(0);

    // 验证 FrameRing 还原 honking 标记与路面障碍
    const ring = new FrameRing({ sampleRateHz: 10, durationSec: 2, maxActors: 6 });
    const samplePose: VehiclePose = {
      ...started.pose,
      nailPunctured: false,
      tireBlowout: true,
      blowoutSide: -1,
      skidding: true,
      skidKind: 'snow',
    };
    const sampleHazards: RoadHazard[] = [
      { id: 7, kind: 'nails', lane: 1, x: getForwardLaneCenterX(1), s: 120, width: 2.9, length: 2.4, redLaneHint: true, triggered: false },
    ];
    ring.pushState(1, 0, 100, emptyDamage(), samplePose, [truck], null, coast, true, 0, sampleHazards);
    const out = ring.sampleAt(1, DEFAULT_SEDAN_SPEC)!;
    expect(out.traffic[0]?.honking).toBe(true);
    expect(out.pose.tireBlowout).toBe(true);
    expect(out.pose.blowoutSide).toBe(-1);
    expect(out.pose.skidding).toBe(true);
    expect(out.pose.skidKind).toBe('snow');
    expect(out.roadHazards[0]).toMatchObject({ id: 7, kind: 'nails', redLaneHint: true });
  }, 18_000);

  it('J · 后方货车追尾时玩家车辆被撞偏并甩尾，货车不会被当作违规车辆撞飞', async () => {
    sim = new Simulation(new RapierAdapter(), undefined, { seed: 9, mode: 'arcade', forcedScenario: 'rearTruck' });
    await sim.init(95);
    sim.setSlowMode('off');
    const started = advance(sim, 20, steerToX(getForwardLaneCenterX(1), 0.25), s => !!s.incident);
    expect(started.incident?.type).toBe('rearTruck');
    const truck = started.traffic.find(c => c.id === started.incident!.targetId)!;
    const playerS = started.originOffsetZ - started.pose.position.z;
    for (const car of started.traffic) {
      if (car.id === truck.id || car.direction < 0 || car.kind === 'police') continue;
      car.s = car.prevS = playerS - 240;
      car.lane = 2;
      car.x = car.prevX = getForwardLaneCenterX(2);
      car.cooldown = 30;
    }
    truck.s = truck.prevS = playerS - 13;
    truck.x = truck.prevX = started.pose.position.x;
    truck.speed = truck.cruise = started.pose.forwardSpeedMs + 25;
    // 原车可能残留违规状态；追尾事件应恢复为有物理碰撞体的货车。
    truck.rogue = true;
    truck.wrongWay = true;
    truck.reversing = true;
    truck.blockade = true;
    const initialX = started.pose.position.x;
    const hit = advance(sim, 3, () => coast, s => s.impacts.some(impact => impact.actorId === truck.id));
    expect(hit.impacts.some(impact => impact.actorId === truck.id)).toBe(true);
    expect(hit.incident?.contact).not.toBeNull();
    expect(hit.traffic.find(c => c.id === truck.id)).toMatchObject({ rogue: false, wrongWay: false });
    expect(hit.traffic.find(c => c.id === truck.id)?.smashed).toBeFalsy();
    expect(hit.arcade.rogueClearedCount).toBe(0);
    const after = advance(sim, 0.8, () => coast);
    expect(Math.abs(after.pose.position.x - initialX)).toBeGreaterThan(0.5);
    expect(Math.abs(after.pose.rotation.y)).toBeGreaterThan(0.03);
    expect(after.traffic.find(c => c.id === truck.id)?.smashed).toBeFalsy();
  }, 18_000);

  it('L · 多重险情最多同时叠加 2 个兼容事件且有独立快照；RecordsStore 兼容全部新险情类型', async () => {
    sim = new Simulation(new RapierAdapter(), undefined, {
      seed: 12,
      mode: 'arcade',
      forcedScenario: 'suddenBrake',
      forcedMultiHazard: true,
    });
    await sim.init(105);
    sim.setSlowMode('off');
    let peakConcurrent = 0;
    let dualSeen = false;
    const state = advance(sim, 18, steerToX(getForwardLaneCenterX(1), 0.35), s => {
      if (s.activeIncidents.length > peakConcurrent) peakConcurrent = s.activeIncidents.length;
      if (s.activeIncidents.length === 2) dualSeen = true;
      return dualSeen && s.simTime > s.activeIncidents[1]!.start + 0.2;
    });
    expect(dualSeen).toBe(true);
    expect(peakConcurrent).toBe(2);
    expect(state.activeIncidents).toHaveLength(2);
    const [a, b] = state.activeIncidents;
    expect(a!.type).not.toBe(b!.type);
    expect(a!.pairedWith).toBe(b!.id);
    expect(b!.pairedWith).toBe(a!.id);
    expect(sim.snapshots.get(a!.id)).toBeDefined();
    expect(sim.snapshots.get(b!.id)).toBeDefined();

    // 验证 RecordsStore 允许持久化全部新增险情类型
    const mem = new Map<string, string>();
    const storage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => { mem.set(k, v); },
      removeItem: (k: string) => { mem.delete(k); },
    };
    const db = new RecordsStore(storage);
    const newTypes: ScenarioType[] = ['nailBlowout', 'slowBlockade', 'tunnelAccident', 'rearTruck', 'slipperySkid'];
    for (const [idx, type] of newTypes.entries()) {
      expect(db.finish(`run-${idx}`, {
        distanceMeters: 1200,
        damage: emptyDamage(),
        damagePct: 0,
        incident: {
          id: `${type}-1`, type, targetId: 1, start: 8, firstVisible: 8,
          firstInput: 8.3, contact: null, end: 11, outcome: 'avoided', damageAtStart: 0, damageDelta: 0,
        },
        incidents: [],
        score: 95,
        grade: 'S',
        components: [40, 25, 15, 10, 5],
        deductions: [],
        reason: 'normal',
        severeImpact: false,
        collisionCount: 0,
        lastImpact: null,
        avoidedCount: 1,
        replayAvailable: true,
        gameMode: 'arcade',
        funScore: 1500,
      }, 'official', 1000 + idx)).toBe(true);
    }
    const reloaded = new RecordsStore(storage);
    expect(reloaded.snapshot.recent).toHaveLength(5);
    expect(reloaded.snapshot.recent.map(r => r.lastType).reverse()).toEqual(newTypes);
  }, 20_000);
});
