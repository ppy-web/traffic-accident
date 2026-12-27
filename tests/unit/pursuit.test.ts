import { describe, expect, it } from 'vitest';
import { CombatSystem, type CombatContext, type ItemKind } from '../../src/core/combat/CombatSystem';
import { chooseCounter } from '../../src/core/combat/PursuitSystem';
import { RapierAdapter } from '../../src/core/physics/RapierAdapter';
import { SeededRandom } from '../../src/core/rng/SeededRandom';
import { ArcadeRewards } from '../../src/core/scoring/ArcadeRewards';
import { Simulation } from '../../src/core/Simulation';
import { TrafficSystem } from '../../src/core/traffic/TrafficSystem';
import { getForwardLaneCenterX } from '../../src/core/world/HighwayConfig';

const h = 1 / 60;

function chase(seed = 1, distance = 1900) {
  const traffic = new TrafficSystem();
  const rewards = new ArcadeRewards();
  const combat = new CombatSystem(traffic, rewards);
  combat.reset(seed);
  traffic.reset(new SeededRandom(seed), true);
  const p = combat.announce(distance, 0, 0, 0, [])!;
  const car = traffic.cars.find(c => c.id === p.targetId)!;
  const ctx: CombatContext = { x: car.x, s: 0, speed: 40, distance, time: 0, damage: 0, incidents: [] };
  return { combat, traffic, car, p, ctx, rewards };
}

describe('通缉、反击与逮捕', () => {
  it('每段两次，发布后进入 300m 内才追击，逃脱或碰撞清除目标标记并中断连击', () => {
    const { combat, car, p, ctx, rewards } = chase();
    expect(p).toMatchObject({ status: 'wanted', hp: 100, maxHp: 100, bounty: 2000 });
    car.s = car.prevS = 301;
    combat.beforeStep(h, ctx);
    combat.afterStep(h, ctx);
    expect(p.status).toBe('wanted');
    car.s = car.prevS = 299;
    combat.beforeStep(h, ctx);
    combat.afterStep(h, ctx);
    expect(p.status).toBe('chasing');
    expect(combat.announce(6650, 0, 1, 0, [])).toBeNull();
    rewards.onAvoided(1);
    rewards.onAvoided(2);
    car.s = -601;
    combat.afterStep(h, { ...ctx, time: 4 });
    expect(p).toMatchObject({ status: 'escaped', end: 4 });
    expect(car.bounty).toBeUndefined();
    expect(rewards.snapshot()).toMatchObject({ captureCount: 0, combo: 1, comboTimer: 0 });
    combat.beforeStep(h, { ...ctx, time: 7.1 });
    expect(combat.announce(6649, 0, 8, 0, [])).toBeNull();
    const second = combat.announce(6650, 0, 8, 0, [])!;
    expect(second.id).not.toBe(p.id);
    combat.finish(10);
    expect(second).toMatchObject({ status: 'escaped', end: 10 });
    combat.beforeStep(h, { ...ctx, time: 14 });
    expect(combat.announce(11900, 0, 14, 0, [])).toMatchObject({ bounty: 4000, hp: 160 });
  });

  it('无伤判定保留累计受伤记录，进站不能洗掉追击受损，快照还原任务', () => {
    for (const damaged of [true, false]) {
      const { combat, car, ctx, rewards } = chase();
      combat.state.mission = { kind: 'capture', goal: 1, progress: 0 };
      const clean = combat.snapshot();
      combat.beforeStep(h, ctx);
      combat.afterStep(h, { ...ctx, damage: damaged ? 2 : 0 });
      combat.state.pursuit!.hp = 1;
      combat.beforeStep(h, ctx);
      combat.ram(car, 1);
      combat.afterStep(h, ctx);
      expect(combat.state.mission.progress).toBe(damaged ? 0 : 1);
      expect(rewards.snapshot().popup?.points).toBe(2000 * (damaged ? 1.3 : 1.8));
      combat.restore(clean);
      expect(combat.state.mission.progress).toBe(0);
    }
  });

  it('先快修再受伤，哪怕总损伤低于追击起点也失去无伤奖励', () => {
    const { combat, car, p, ctx, rewards } = chase();
    p.damageAtStart = 50;
    combat.resupply(5000, 35);
    const saved = combat.snapshot();
    combat.restore(saved);
    combat.state.pursuit!.hp = 1;
    combat.beforeStep(h, { ...ctx, damage: 15 });
    combat.ram(car, 2);
    combat.afterStep(h, { ...ctx, damage: 16 });
    expect(combat.state.pursuit?.damaged).toBe(true);
    expect(rewards.snapshot().popup?.points).toBe(2600);
  });

  it('百吨王仅替代高级通缉，障碍可重试、可躲避，逮捕只给一次三车道奖励', () => {
    expect(chase(6, 1900).p.boss).toBeUndefined();
    const { car, p, ctx, combat, rewards } = chase(6, 12000);
    expect(p).toMatchObject({ boss: 'freight', kind: 'truck', hp: 240, bounty: 8000 });
    car.s = car.prevS = 58;
    car.counterCooldown = 0;
    combat.beforeStep(h, ctx);
    combat.afterStep(h, ctx);
    expect(p.counter).toBe('cargo');
    expect(combat.state.cargoDrops?.map(d => d.kind)).toEqual(['frog', 'crate', 'frog']);
    const original = combat.snapshot();
    const drop = combat.state.cargoDrops![1]!;
    drop.age = .65;
    ctx.s = drop.s;
    combat.beforeStep(h, ctx);
    expect(combat.afterStep(h, ctx).playerHit).toBe(true);
    combat.restore(original);
    expect(combat.snapshot()).toEqual(original);
    ctx.x = -10;
    combat.beforeStep(h, ctx);
    expect(combat.afterStep(h, ctx).playerHit).toBe(false);
    combat.state.pursuit!.hp = 1;
    combat.beforeStep(h, ctx);
    combat.ram(car, 2);
    combat.afterStep(h, ctx);
    expect(rewards.snapshot().popup?.points).toBe(8000 * 1.8); // 首击，连击倍率仍为 1
    combat.beforeStep(h, ctx);
    combat.afterStep(h, ctx);
    const prizes = combat.state.boxes.filter(b => b.reward);
    expect(prizes).toHaveLength(3);
    expect(new Set(prizes.map(b => b.x)).size).toBe(3);
    expect(rewards.snapshot().captureCount).toBe(1);
  });

  it('漂移王交战时可达 220 km/h，连续蛇行、烟幕只撒一次钉，控制道具打断', () => {
    const { combat, car, p, ctx } = chase(3, 21900);
    expect(p).toMatchObject({ boss: 'drift', hp: 180, bounty: 8000 });
    car.s = car.prevS = 48;
    car.counterCooldown = 0;
    ctx.speed = 85;
    ctx.time = .6;
    const a = combat.beforeStep(h, ctx)[0]!;
    expect(a.approachSpeed! * 3.6).toBeCloseTo(220);
    expect(combat.afterStep(h, ctx).nails).toBeTruthy();
    expect(p.counter).toBe('smoke');
    ctx.time += 1.15;
    const b = combat.beforeStep(h, ctx)[0]!;
    expect(a.targetX! - b.targetX!).toBeGreaterThan(6);
    expect(combat.afterStep(h, ctx).nails).toBeNull();
    car.disabledSec = 1;
    expect(combat.beforeStep(h, ctx)[0]!.targetX).toBeUndefined();
    expect(p.counter).toBeNull();
  });

  it('五种反击按相对车位互斥触发，撒钉和射击仅在开始帧发射，高级车才射击', () => {
    expect(chooseCounter(4, 3.5, false)).toBe('ram');
    expect(chooseCounter(9, 0, false)).toBe('brake');
    expect(chooseCounter(35, 0, false)).toBe('nails');
    expect(chooseCounter(16, 3.3, false)).toBe('weave');
    expect(chooseCounter(-24, 0, false)).toBeNull();
    expect(chooseCounter(-24, 0, true)).toBe('shot');
    const { car, p, ctx, combat } = chase(4, 12000);
    car.s = car.prevS = 38;
    car.counterCooldown = 0;
    combat.beforeStep(h, ctx);
    expect(combat.afterStep(h, ctx).nails).toEqual({ s: 34, x: car.x });
    expect(p.counter).toBe('nails');
    combat.beforeStep(h, ctx);
    expect(combat.afterStep(h, ctx).nails).toBeNull();
    car.s = car.prevS = -35;
    car.counterCooldown = 0;
    let hits = 0;
    for (let tick = 0; tick < 30; tick++) {
      ctx.time = 5 + tick * h;
      combat.beforeStep(h, ctx);
      if (combat.afterStep(h, ctx).playerHit) hits++;
    }
    expect(p.counter).toBe('shot');
    expect(hits).toBe(1);
  });

  it('冲击弹、奶蛙、脉冲伤害与持续时间，生命归零只爆炸和结算一次', () => {
    const { combat, car, p, ctx, rewards, traffic } = chase(11, 12000);
    traffic.cars.splice(0, traffic.cars.length, car);
    const hit = (kind: ItemKind, s: number) => {
      car.s = car.prevS = s;
      combat.state.slots[0] = { kind, count: 10 };
      combat.use();
      combat.beforeStep(h, ctx);
      combat.afterStep(h, ctx);
      ctx.time += h;
    };
    hit('missile', 4);
    expect(car.hp).toBe(125);
    hit('frog', 4);
    expect(car.hp).toBe(80);
    expect(car.slipSec).toBe(1.5);
    hit('emp', 7);
    expect(car.hp).toBe(55);
    expect(car.disabledSec).toBe(3.5);
    expect(rewards.snapshot().validHitCount).toBe(3);
    combat.beforeStep(h, ctx);
    combat.ram(car, 26);
    const fx = combat.afterStep(h, ctx);
    expect(fx.smash).toMatchObject({ exploded: true, smashed: true });
    expect(p).toMatchObject({ hp: 0, firstHit: 0, end: ctx.time, status: 'capture' });
    expect(rewards.snapshot()).toMatchObject({ captureCount: 1, validHitCount: 4,
      popup: { key: 'bonusCapture', points: 4000 * 1.8 * 4 } });
    combat.finish(ctx.time + 5);
    expect(p.status).toBe('capture');
    expect(rewards.snapshot().captureCount).toBe(1);
  });

  it('超时或目标意外消失都能结束，不产生幽灵奖励', () => {
    for (const lost of [true, false]) {
      const { combat, traffic, p, ctx, rewards } = chase();
      if (lost) traffic.cars.length = 0;
      ctx.time = lost ? 1 : 90;
      combat.beforeStep(h, ctx);
      combat.afterStep(h, ctx);
      expect(p.status).toBe('escaped');
      expect(rewards.snapshot().funScore).toBe(0);
    }
  });

  it('64 组 Boss 从满血到逮捕，快照还原最后一发不重复计分或掉箱', () => {
    const bosses = { freight: 0, drift: 0 };
    for (let seed = 1; seed <= 512 && bosses.freight + bosses.drift < 64; seed++) {
      const { combat, car, p, ctx, rewards, traffic } = chase(seed, 21900);
      if (!p.boss) continue;
      bosses[p.boss]++;
      const hp = p.boss === 'freight' ? 240 : 180;
      const hits = Math.ceil(hp / 35);
      expect(p).toMatchObject({ hp, maxHp: hp, bounty: 8000 });
      traffic.cars.splice(0, traffic.cars.length, car);
      car.s = car.prevS = 4;
      combat.state.slots[0] = { kind: 'missile', count: hits };
      const shoot = () => {
        combat.use();
        combat.beforeStep(h, ctx);
        return combat.afterStep(h, ctx);
      };
      for (let i = 1; i < hits; i++) {
        shoot();
        expect(p.hp).toBe(hp - 35 * i);
        expect(rewards.snapshot().captureCount).toBe(0);
        ctx.time += h;
      }
      const before = combat.snapshot(), target = structuredClone(car);
      const finish = () => {
        expect(shoot().smash?.exploded).toBe(true);
        expect(combat.state.pursuit).toMatchObject({ hp: 0, status: 'capture' });
        combat.beforeStep(h, ctx);
        combat.afterStep(h, ctx);
        expect(rewards.snapshot()).toMatchObject({ captureCount: 1, validHitCount: hits });
        expect(combat.state.boxes.filter(b => b.reward)).toHaveLength(p.boss === 'freight' ? 3 : 0);
        return combat.snapshot();
      };
      const result = finish();
      traffic.cars[0] = target;
      combat.restore(before);
      expect(finish()).toEqual(result);
    }
    expect(bosses.freight + bosses.drift).toBe(64);
    expect(Math.min(bosses.freight, bosses.drift)).toBeGreaterThan(0);
  });

  it('64 个种子的真实车流固定步回归，每场通缉都按时抓获或逃脱', () => {
    let captured = 0;
    let escaped = 0;
    for (let seed = 1; seed <= 64; seed++) {
      const start = seed <= 32 ? 1900 : 21900;
      const { combat, traffic, p, car, ctx } = chase(seed, start);
      const pursuing = seed % 2 === 0;
      for (let tick = 0; tick <= 5400 && p.end === null; tick++) {
        ctx.time = tick * h;
        ctx.speed = pursuing ? Math.min(58, Math.max(15, car.speed + (car.s - ctx.s - 42) * 0.45)) : 88;
        if (pursuing && car.s - ctx.s < 78 && tick % 20 === 0) {
          combat.state.slots[0] = { kind: 'missile', count: 10 };
          combat.use();
        }
        const overrides = combat.beforeStep(h, ctx);
        traffic.step(h, ctx, overrides);
        ctx.s += ctx.speed * h;
        ctx.distance += ctx.speed * h;
        combat.afterStep(h, ctx);
      }
      if (p.status === 'capture') captured++;
      if (p.status === 'escaped') escaped++;
      expect(p.end, 'seed ' + seed).not.toBeNull();
      expect(p.end!).toBeLessThanOrEqual(90);
    }
    expect(captured).toBeGreaterThan(0);
    expect(escaped).toBeGreaterThan(0);
    expect(captured + escaped).toBe(64);
  }, 40_000);

  it('Rapier 实局自动发布、回放采样和快照重试保留道具、血量、首次命中和逮捕结果', async () => {
    const sim = new Simulation(new RapierAdapter(), undefined, { seed: 42, mode: 'arcade', forcedScenario: 'pursuit' });
    let retry: Simulation | null = null;
    try {
      await sim.init(180);
      sim.setSlowMode('off');
      const gas = { throttle: 1, brake: 0, steer: 0 };
      let state = sim.getReadonlyState();
      // 将车流布置到其他车道，确保发布前能以稳定车速通过 1.9 km。
      for (let i = 0; i < 2700 && state.distanceMeters < 1900; i++) {
        for (const c of state.traffic) {
          if (c.direction < 0 || c.kind === 'police') continue;
          c.lane = 2;
          c.x = c.prevX = getForwardLaneCenterX(2);
          c.s = c.prevS = state.originOffsetZ - state.pose.position.z - 210;
        }
        sim.setInput(gas);
        state = sim.update(h);
      }
      expect(state.distanceMeters).toBeGreaterThanOrEqual(1900);
      const suspect = state.traffic.find(c => c.direction > 0 && c.kind === 'sedan')!;
      suspect.lane = 1;
      suspect.s = suspect.prevS = state.originOffsetZ - state.pose.position.z + 75;
      suspect.speed = 18;
      suspect.x = suspect.prevX = getForwardLaneCenterX(1);
      state.combat!.slots = [{ kind: 'missile', count: 10 }, { kind: 'frog', count: 10 }, null];
      state.combat!.selected = 0;
      const attempt = (drive: Simulation) => {
        drive.setInput(gas);
        drive.update(h);
        drive.useItem();
        drive.update(h);
        drive.cycleItem(1);
        drive.useItem();
        let next = drive.update(h);
        for (let i = 0; i < 360 && next.combat!.pursuit?.end === null; i++) next = drive.update(h);
        return next;
      };
      const after = attempt(sim);
      const p = after.combat!.pursuit!;
      expect(p.status).toBe('capture');
      expect(after.lastExplosion).not.toBeNull();
      const result = sim.endDrive();
      expect(result.incidents.find(i => i.id === p.id)).toMatchObject({ pursuitOutcome: 'capture', firstInput: p.firstHit });
      expect(sim.seekReplay(p.start + h * 4)).toBe(true);
      expect(sim.getReadonlyState().combat!.projectiles).toHaveLength(2);
      expect(sim.seekReplay(p.firstHit! + h)).toBe(true);
      expect(sim.getReadonlyState().combat!.pursuit?.hp).toBe(65);
      sim.exitReplay();
      retry = sim.createPractice(p.id, new RapierAdapter());
      expect(retry?.getReadonlyState().combat?.slots).toEqual([{ kind: 'missile', count: 10 }, { kind: 'frog', count: 10 }, null]);
      const repeated = attempt(retry!);
      expect(repeated.combat!.pursuit).toEqual(p);
      expect(repeated.arcade.funScore).toBe(after.arcade.funScore);
      expect(sim.getReadonlyState().result).toBe(result);
    } finally {
      retry?.dispose();
      sim.dispose();
    }
  }, 20_000);
});
