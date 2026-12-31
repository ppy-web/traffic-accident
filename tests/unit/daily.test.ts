import { describe, expect, it } from 'vitest';
import { ItemSystem, type Inventory } from '../../src/core/combat/ItemSystem';
import { announcePursuit, pursuitMilestone } from '../../src/core/combat/PursuitSystem';
import { RapierAdapter } from '../../src/core/physics/RapierAdapter';
import { PLAYER_VEHICLES } from '../../src/core/PlayerVehicles';
import { SeededRandom } from '../../src/core/rng/SeededRandom';
import { Simulation } from '../../src/core/Simulation';
import { TrafficSystem } from '../../src/core/traffic/TrafficSystem';
import { dailyChallenge } from '../../src/core/world/DailyChallenge';
import { DailyStore, localDay } from '../../src/platform/storage/DailyStore';

describe('每日挑战', () => {
  it('本地午夜换题，月底、闰日和跨年不跳车或重复', () => {
    for (const date of [new Date(2024, 1, 27), new Date(2026, 11, 29)]) {
      const cars = new Set();
      const first = dailyChallenge(localDay(date)).vehicle;
      for (let i = 0; i < 5; i++) {
        const day = localDay(date);
        const entry = dailyChallenge(day);
        expect(entry.seed).toBe(Number(day));
        cars.add(entry.vehicle);
        date.setHours(23, 59, 59, 999);
        expect(dailyChallenge(localDay(date))).toEqual(entry);
        date.setMilliseconds(1000);
        expect(localDay(date)).not.toBe(day);
      }
      expect(dailyChallenge(localDay(date)).vehicle).toBe(first);
      expect([...cars].sort()).toEqual(['heavy-truck', 'police', 'sedan-v1', 'su7', 'v800']);
    }
  });

  it('只计正式开局，跨日结算保存开局日最佳，其他标签页的成绩不被覆盖', () => {
    const data = new Map<string, string>([['cd_records_v1', 'untouched']]);
    const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => data.set(k, v) };
    const a = new DailyStore(storage), b = new DailyStore(storage);
    const date = '20261231', next = '20270101';
    expect(a.finish(date, 123)).toMatchObject({ bestScore: 0, attempts: 0 });
    expect(a.begin(date).attempts).toBe(1);
    b.begin(date);
    b.finish(date, 2900);
    a.begin(next);
    a.finish(date, 1700);
    expect(a.finish(date, undefined)).toMatchObject({ bestScore: 2900, attempts: 2, saved: true });
    expect(b.get(next)).toMatchObject({ bestScore: 0, attempts: 1 });
    b.finish(date, 7800);
    expect(new DailyStore(storage).get(date).bestScore).toBe(7800);
    expect(data.get('cd_records_v1')).toBe('untouched');
    for (let i = 2; i < 10; i++) a.begin('2027010' + i);
    expect(JSON.parse(data.get('cd_daily_v1')!).days).toHaveLength(7);
  });

  it('损坏、禁用或已满的存储不阻塞游戏，内存继续结算', () => {
    for (const raw of [null, '{broken', '{"version":1,"days":[null,{"day":"20261227","attempts":-5,"bestScore":123}]}']) {
      const store = new DailyStore({
        getItem() { if (raw === null) throw Error(); return raw; },
        setItem() { throw Error(); },
      });
      expect(store.begin('20261227')).toMatchObject({ attempts: 1, saved: false });
      store.finish('20261227', 2026);
      expect(store.get('20261227')).toMatchObject({ attempts: 1, bestScore: 2026, saved: false });
    }
  });

  it('日赛补给不受车道、追击、快修、险情和快照还原影响', () => {
    function route(changed: boolean) {
      const items = new ItemSystem();
      const inv: Inventory = { selected: 0, slots: [null, null, null], boxes: [] };
      const out = [];
      items.reset(20261227, true);
      for (let d = 0; d < 32_000; d += 13) {
        if (changed && d === 5005) items.restock(inv, d);
        if (changed && d === 10010) {
          const snap = items.save();
          items.reset(42);
          items.restore(snap);
        }
        items.supply(inv, d, d, changed ? 30 : 1, changed, changed);
        if (inv.boxes.length) out.push(inv.boxes.shift());
      }
      return out;
    }
    const expected = route(false);
    expect(expected.length).toBeGreaterThan(60);
    expect(route(true)).toEqual(expected);
  });

  it('每一波的通缉车型、血量、Boss 和奖金固定，换道或推迟发布也不换题', () => {
    for (let seed = 1; seed <= 64; seed++) {
      for (let index = 0; index < 8; index++) {
        const target = (delay: number) => {
          const traffic = new TrafficSystem();
          traffic.reset(new SeededRandom(seed), true);
          for (const car of traffic.cars) if (delay) car.s = 320 - car.s;
          const p = announcePursuit(traffic.cars, index, pursuitMilestone(index) + delay, 0, 0, 0, [], seed, true);
          if (!p) throw Error('日赛通缉缺少目标车');
          return [p.kind, p.boss, p.bounty, p.hp];
        };
        expect(target(10_000)).toEqual(target(0));
      }
    }
  });

  it('首页演示时长和调试参数不同，同日正式开局及重试仍逐帧复现', async () => {
    const { seed, vehicle } = dailyChallenge('20261227');
    const sim = new Simulation(new RapierAdapter(), undefined,
      { mode: 'arcade', seed: 7, forcedScenario: 'tunnelAccident', forcedMultiHazard: true });
    try {
      await sim.init(80);
      sim.setSlowMode('off');
      const play = (demoFrames: number) => {
        sim.startDemo(13 + demoFrames);
        for (let i = 0; i < demoFrames; i++) sim.update(1 / 60);
        sim.resetDrive(80, seed, PLAYER_VEHICLES[vehicle], true);
        sim.setInput({ throttle: .55, brake: 0, steer: 0 });
        const samples = [];
        for (let i = 0; i < 900; i++) {
          const s = sim.update(1 / 60);
          if (i % 120 === 0 || i === 899) {
            samples.push(structuredClone([s.pose, s.distanceMeters, s.traffic, s.incidents, s.combat]));
          }
        }
        expect(sim.getReadonlyState().incidents.length).toBeGreaterThan(0);
        expect(sim.getReadonlyState().incidents[0]!.type).not.toBe('tunnelAccident');
        return samples;
      };
      const a = play(2);
      sim.setForcedScenario(null);
      expect(play(180)).toEqual(a);
    } finally { sim.dispose(); }
  }, 20_000);
});
