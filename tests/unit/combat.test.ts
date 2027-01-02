import { Simulation } from '../../src/core/Simulation';
import { PLAYER_VEHICLES } from '../../src/core/PlayerVehicles';
import { RapierAdapter } from '../../src/core/physics/RapierAdapter';
import { describe, expect, it } from 'vitest';
import { CombatSystem, emptyCombatState, type CombatContext } from '../../src/core/combat/CombatSystem';
import { ItemSystem, ITEM_KINDS } from '../../src/core/combat/ItemSystem';
import { captureReward, identifyTarget } from '../../src/core/combat/JudgeLedger';
import { aimMissile, aimNet, fire, stepProjectiles, type Projectile } from '../../src/core/combat/Projectiles';
import type { Incident } from '../../src/core/model';
import { ArcadeRewards } from '../../src/core/scoring/ArcadeRewards';
import { TrafficSystem, type TrafficCar } from '../../src/core/traffic/TrafficSystem';
import { VEHICLE_KINDS } from '../../src/core/traffic/VehicleKinds';
import { getForwardLaneCenterX } from '../../src/core/world/HighwayConfig';

const x = getForwardLaneCenterX(1);
const h = 1 / 60;
const car = (id: number, s: number, props: Partial<TrafficCar> = {}): TrafficCar => ({
  id, direction: 1, x, prevX: x, s, prevS: s, lane: 1, speed: 20, cruise: 20, yaw: 0,
  braking: false, cooldown: 0, kind: 'sedan', ...props,
});
const ctx: CombatContext = { x, s: 0, speed: 0, damage: 0, distance: 0, time: 0, incidents: [] };

describe('执法身份与记账', () => {
  it('覆盖全部车种及临时肇事者，警车、通缉车优先于普通违规', () => {
    const roles = VEHICLE_KINDS.map(kind => [kind, identifyTarget(car(1, 10, { kind }))]);
    expect(Object.fromEntries(roles)).toEqual({
      sedan: 'civilian', truck: 'civilian', bus: 'civilian', suv: 'civilian',
      etrike: 'intruder', ebike: 'intruder', tractor: 'intruder', police: 'police',
    });
    for (const key of ['rogue', 'wrongWay', 'reversing', 'blockade']) {
      expect(identifyTarget(car(1, 10, { [key]: true }))).toBe('rogue');
    }
    const active: Incident = {
      id: 'brake', type: 'suddenBrake', outcome: 'active', start: 3, end: null, firstVisible: 3, contact: null,
      firstInput: null, damageAtStart: 0, damageDelta: 0, targetId: 5, targetIds: [5, 6],
    };
    for (const id of [5, 6]) expect(identifyTarget(car(id, 10), [active])).toBe('rogue');
    expect(identifyTarget(car(5, 10), [{ ...active, outcome: 'avoided' }])).toBe('civilian');
    expect(identifyTarget(car(5, 10, { kind: 'police', rogue: true }), [active])).toBe('police');
    expect(identifyTarget(car(5, 10, { bounty: 4000, rogue: true }), [active])).toBe('wanted');
  });

  it('奖励应用速度与连击倍率，任意车辆命中均得正分且无误伤扣分', () => {
    const rewards = new ArcadeRewards();
    const rogue = car(1, 40, { rogue: true, smashed: true });
    const civilian = car(2, 50, { smashed: true });
    const police = car(3, 60, { kind: 'police', smashed: true });
    rewards.step(0, 0, 170, 0, 0, x, [], true);
    expect(rewards.onRogueSmash(rogue, 0, false).points).toBe(320 * 1.5);
    expect(rewards.onRogueSmash(rogue, 1).points).toBe(320 * 1.2 * 1.5 * 2);
    expect(rewards.onRogueSmash(civilian, 2, false)).toMatchObject({ key: 'bonusStrike', points: 240 * 1.5 * 3, tone: 'smash' });
    expect(rewards.onRogueSmash(police, 3, false, true)).toMatchObject({ key: 'bonusMilkFrog', points: 400 * 1.5 * 4, tone: 'smash' });
    expect(rewards.snapshot()).toMatchObject({ validHitCount: 4, combo: 4, funScore: 480 + 1152 + 1080 + 2400 });
    expect(captureReward(2000, false, 30)).toBe(3600);
    expect(captureReward(4000, false, 31)).toBe(6000);
    expect(captureReward(4000, true, 30)).toBe(5200);
    expect(captureReward(4000, true, 31)).toBe(4000);
  });
});

describe('道具箱与判定', () => {
  it('首站不会提前解锁金钟罩或重复占格，后续站点按里程开放', () => {
    const items = new ItemSystem();
    const kinds = new Set();
    for (let seed = 0; seed < 64; seed++) {
      const inv = emptyCombatState();
      inv.slots = [{ kind: 'missile', count: 2 }, { kind: 'frog', count: 1 }, null];
      items.reset(seed);
      items.restock(inv, 5000);
      expect(['grapple-net', 'emp', 'oil-banana']).toContain(inv.slots[2]?.kind);
      inv.slots[2] = null;
      items.restock(inv, 15000);
      kinds.add(inv.slots.at(-1)?.kind);
    }
    expect(kinds.has('juggernaut')).toBe(true);
  });

  it('里程刷新可复现，追击加密，每次拾取 10 个，同类叠加至 99，两格异类满后不吞第三个箱子', () => {
    function supplies(chase: boolean) {
      const items = new ItemSystem();
      const state = emptyCombatState();
      items.reset(53);
      const boxes = new Map<number, number>();
      for (let s = 0; s < 8000; s++) {
        items.supply(state, s, s + 2300, x, chase && s > 2100, false);
        items.pickUp(state, s + 2299, s + 2300, x);
        for (const b of state.boxes) boxes.set(b.id, b.s - 2300);
      }
      return [...boxes.values()];
    }
    const base = supplies(false);
    expect(base).toEqual(supplies(false));
    expect(supplies(true).length).toBeGreaterThan(base.length + 8);
    for (let i = 0; i < 3; i++) {
      const gap = base[i]! - (base[i - 1] ?? 0);
      expect(gap).toBeGreaterThanOrEqual(600);
      expect(gap).toBeLessThanOrEqual(800);
    }
    const state = emptyCombatState();
    const items = new ItemSystem();
    for (const [id, kind] of ITEM_KINDS.slice(0, 3).entries()) {
      state.boxes.push({ id, kind, s: id * 10, x });
      expect(items.pickUp(state, id * 10 - 3, id * 10 + 3, x)).toBe(true);
    }
    expect(state.slots).toEqual([
      { kind: 'missile', count: 10 },
      { kind: 'emp', count: 10 },
      { kind: 'frog', count: 10 },
    ]);
    // 同类道具叠加 +10，上限 99
    state.boxes.push({ id: 99, kind: 'missile', s: 100, x });
    expect(items.pickUp(state, 97, 103, x)).toBe(true);
    expect(state.slots[0]).toEqual({ kind: 'missile', count: 20 });
    state.slots[0]!.count = 95;
    state.boxes.push({ id: 100, kind: 'missile', s: 120, x });
    expect(items.pickUp(state, 117, 123, x)).toBe(true);
    expect(state.slots[0]).toEqual({ kind: 'missile', count: 99 });
    state.boxes.push({ id: 101, kind: 'missile', s: 140, x });
    expect(items.pickUp(state, 137, 143, x)).toBe(false);
    expect(state.slots[0]).toEqual({ kind: 'missile', count: 99 });
  });

  it('冲击弹可锁定最近任意车辆（含普通车和对向车），跨步命中与数组顺序无关，同屏不超过三发飞弹', () => {
    const cars = [car(1, 45, { rogue: true }), car(2, 32)];
    expect(aimMissile(cars, 0, x)).toEqual({ targetId: 2 });
    cars[1]!.rogue = true;
    expect(aimMissile(cars, 0, x)).toEqual({ targetId: 2 });
    expect(aimMissile([car(3, 50, { direction: -1 })], 0, x)).toEqual({ targetId: 3 });
    expect(aimMissile([car(4, 152)], 0, x)).toBeNull();
    const shots: Projectile[] = [];
    const hits: number[] = [];
    fire(shots, 1, 'missile', 0, x);
    stepProjectiles(shots, 0.4, cars, 0, 0, x, c => hits.push(c.id));
    expect(hits).toEqual([2]);
    for (let i = 0; i < 4; i++) expect(fire(shots, i, 'frog', 0, x)).toBe(i < 3);
    expect(shots).toHaveLength(3);
  });

  it.each(ITEM_KINDS)('道具 %s 每次使用扣 1 个、用完自动切格，并在快照重试中复现', kind => {
    const traffic = new TrafficSystem();
    const rewards = new ArcadeRewards();
    const combat = new CombatSystem(traffic, rewards);
    combat.reset(9);
    combat.state.slots = [{ kind: 'missile', count: 10 }, { kind, count: 1 }, null];
    combat.cycle();
    combat.use();
    const snap = combat.snapshot();
    function run() {
      const target = car(1, kind === 'oil-banana' ? -7 : kind === 'emp' ? 12 : 72, { kind: 'etrike' });
      traffic.cars.splice(0, traffic.cars.length, target);
      let hitFrame = -1;
      for (let i = 0; i < 80; i++) {
        const frame = { ...ctx, time: i * h };
        combat.beforeStep(h, frame);
        const fx = combat.afterStep(h, frame);
        if (fx.changed) hitFrame = i;
      }
      return { reward: rewards.snapshot(), target, hitFrame, state: combat.snapshot() };
    }
    const first = run();
    combat.restore(snap);
    expect(run()).toEqual(first);
    expect(first.state.state.slots).toEqual([{ kind: 'missile', count: 10 }, null, null]);
    expect(first.state.state.selected).toBe(0);
    expect(snap.state.slots[1]).toEqual({ kind, count: 1 });
    if (kind === 'juggernaut') {
      expect(first.state.state.shieldSec).toBeCloseTo(5 - 79 * h);
      expect(first.reward.validHitCount).toBe(0);
      return;
    }
    expect(first.reward.validHitCount).toBe(1);
    if (kind === 'frog') expect(first.reward.popup?.key).toBe('bonusMilkFrog');
    if (kind === 'emp') expect(first.target.disabledSec).toBe(3.5);
    if (kind === 'grapple-net') {
      expect(first.target.tethered).toBe(true);
      expect(first.target.disabledSec).toBe(2.5);
    } else expect(first.target.smashed).toBe(true);
  });

  it('零巡航的静止车保持有限坐标，其他车辆能正常跟车', () => {
    const traffic = new TrafficSystem();
    traffic.cars.push(car(1, 36, { speed: 0, cruise: 0 }), car(2, 4, { speed: 12 }));
    for (let i = 0; i < 60; i++) traffic.step(h, { s: -40, x, speed: 0 }, []);
    expect(traffic.cars[0]).toMatchObject({ speed: 0, s: 36 });
    expect(traffic.cars[0]!.yaw).toBeCloseTo(0);
    expect(traffic.cars[1]!.s).toBeLessThan(36);
  });

  it('同速冲撞时重卡能撞飞目标且比轿车受损轻，撞违规车损伤更低', async () => {
    async function collide(vehicle: 'heavy-truck' | 'sedan-v1', target: 'sedan' | 'tractor') {
      const drive = new Simulation(new RapierAdapter(), PLAYER_VEHICLES[vehicle], { mode: 'arcade', seed: 9 });
      try {
        await drive.init(125);
        drive.setSlowMode('off');
        drive.captureIncidentSnapshot('ram');
        drive.snapshots.get('ram')!.traffic = [car(1, 10, { speed: 0, cruise: 0, kind: target })];
        drive.restoreIncidentSnapshot('ram');
        let state = drive.getReadonlyState();
        for (let i = 0; i < 60 && !state.damagePct; i++) state = drive.update(h);
        if (vehicle === 'heavy-truck') {
          expect(state.traffic.find(c => c.id === 1)?.smashed).toBe(true);
          expect(state.lastRam).toBeDefined();
          expect(state.lastRam).toBe(state.lastSmash);
          expect(state.arcade.rogueClearedCount).toBe(target === 'tractor' ? 1 : 0);
        }
        return state.damagePct;
      } finally { drive.dispose(); }
    }

    const sedan = await collide('sedan-v1', 'sedan');
    const truck = await collide('heavy-truck', 'sedan');
    const againstRogue = await collide('heavy-truck', 'tractor');
    expect(againstRogue).toBeGreaterThan(0);
    expect(againstRogue).toBeLessThan(truck);
    expect(truck).toBeLessThan(sedan);
  });

  it('实车穿过普通车时金钟罩保速免伤、弹飞目标，快照复现结果', async () => {
    const sim = new Simulation(new RapierAdapter(), undefined, { mode: 'arcade', seed: 9 });
    try {
      await sim.init(108);
      sim.captureIncidentSnapshot('shield');
      const entry = sim.snapshots.get('shield')!;
      entry.combat!.state.slots[0] = { kind: 'juggernaut', count: 1 };
      entry.traffic = [car(1, 9, { speed: 0 })];
      for (let i = 0; i < 2; i++) {
        sim.restoreIncidentSnapshot('shield');
        expect(sim.getReadonlyState().lastRam).toBeUndefined();
        sim.useItem();
        for (let k = 0; k < 30; k++) sim.update(h);
        const state = sim.getReadonlyState();
        expect(state.damagePct).toBe(0);
        expect(state.traffic[0]?.smashed).toBe(true);
        expect(state.pose.speedKmh).toBeGreaterThan(95);
        expect(state.arcade.popup?.fromItem).toBe(true);
        expect(state.lastRam?.fromItem).toBe(true);
      }
    } finally { sim.dispose(); }
  });

  it('金钟罩生效 5 秒，不允许重复扣库存刷新时长', () => {
    const combat = new CombatSystem(new TrafficSystem(), new ArcadeRewards());
    combat.reset(9);
    combat.state.slots[0] = { kind: 'juggernaut', count: 2 };
    combat.use();
    combat.beforeStep(h, ctx);
    expect(combat.state.shieldSec).toBe(5);
    combat.use();
    for (let i = 0; i < 301; i++) combat.beforeStep(h, ctx);
    expect(combat.state.shieldSec).toBe(0);
    expect(combat.state.slots[0].count).toBe(1);
  });

  it('拖网避开普通车和警车，只锁定扇区内最近的违规目标；无锁定不消耗', () => {
    const cars = [car(1, 12), car(2, 20, { kind: 'police' }), car(3, 81, { rogue: true })];
    expect(aimNet(cars, 0, x)).toBeNull();
    expect(fire([], 1, 'grapple-net', 0, x)).toBe(false);
    cars.push(car(4, 65, { rogue: true }), car(5, 50, { kind: 'etrike' }));
    expect(aimNet(cars, 0, x)).toEqual({ targetId: 5 });
  });

  it('香蕉只拦后车，未命中 8 秒后回收，同屏不超过三个', () => {
    const shots: Projectile[] = [];
    for (let id = 1; id <= 4; id++) expect(fire(shots, id, 'oil-banana', 20, x)).toBe(id < 4);
    expect(shots[0]?.s).toBe(15);
    for (let i = 0; i < 480; i++) stepProjectiles(shots, h, [car(1, 21)], 20, 20, x, () => { throw Error('front'); });
    expect(shots).toHaveLength(0);
  });

  it('导弹与奶蛙可击飞普通车、对向车和警车并给正分', () => {
    const traffic = new TrafficSystem();
    traffic.cars.push(
      car(1, 20),
      car(2, 35, { direction: -1, yaw: Math.PI }),
      car(3, 50, { kind: 'police' }),
    );
    const rewards = new ArcadeRewards();
    const combat = new CombatSystem(traffic, rewards);
    combat.reset(7);
    combat.state.slots = [{ kind: 'missile', count: 10 }, null, null];
    for (let i = 0; i < 3; i++) {
      combat.use();
      for (let tick = 0; tick < 30; tick++) {
        const frame = { ...ctx, time: (i * 30 + tick) * h };
        combat.beforeStep(h, frame);
        combat.afterStep(h, frame);
      }
    }
    expect(traffic.cars.map(c => c.smashed)).toEqual([true, true, true]);
    expect(combat.state.slots[0]).toEqual({ kind: 'missile', count: 7 });
    expect(rewards.snapshot()).toMatchObject({ validHitCount: 3, rogueClearedCount: 3, combo: 3 });
    expect(rewards.snapshot().funScore).toBeGreaterThan(0);
  });

  it('电磁脉冲波及半径 28m 内全部车辆（含对向车与警车），炸飞并全部正分', () => {
    const traffic = new TrafficSystem();
    traffic.cars.push(car(1, 25), car(2, -9, { kind: 'police' }), car(3, 2, { rogue: true }),
      car(4, 28.5), car(5, 0, { direction: -1 }));
    const rewards = new ArcadeRewards();
    const combat = new CombatSystem(traffic, rewards);
    combat.reset(32);
    combat.state.slots[0] = { kind: 'emp', count: 10 };
    combat.use();
    combat.beforeStep(h, ctx);
    expect(combat.afterStep(h, ctx).policeHit).toBe(true);
    expect(traffic.cars.map(c => c.disabledSec)).toEqual([3.5, 3.5, 3.5, undefined, 3.5]);
    expect(traffic.cars.map(c => !!c.smashed)).toEqual([true, true, true, false, true]);
    combat.beforeStep(h, ctx);
    expect(combat.afterStep(h, ctx).policeHit).toBe(false);
    expect(combat.state.slots[0]).toEqual({ kind: 'emp', count: 9 });
    expect(rewards.snapshot()).toMatchObject({ validHitCount: 4, combo: 4 });
    expect(rewards.snapshot().funScore).toBeGreaterThan(0);
  });
});
