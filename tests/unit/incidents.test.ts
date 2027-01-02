import { afterEach, describe, expect, it } from 'vitest';
import { Simulation, type ScenarioType, type SimReadonlyState } from '../../src/core/Simulation';
import { RapierAdapter } from '../../src/core/physics/RapierAdapter';
import { Recorder } from '../../src/core/record/Recorder';
import { emptyDamage } from '../../src/core/model';
import { difficultyAt } from '../../src/core/scenarios/DifficultyCurve';
import { biomeAt, BIOMES, biomeWeight } from '../../src/core/world/BiomeTimeline';
import { pilot } from '../support/pilot';

let sim: Simulation;
const coast = { throttle: 0, brake: 0, steer: 0 };
const gas = { ...coast, throttle: 0.5 };
const stop = { ...coast, brake: 1 };

async function start(seed = 1, forcedScenario?: ScenarioType) {
  sim = new Simulation(new RapierAdapter(), undefined, {seed, forcedScenario});
  await sim.init();
  sim.setSlowMode('off');
}

function advance(until: (s: SimReadonlyState) => boolean, seconds: number, input = pilot, drive = sim) {
  let s = drive.getReadonlyState();
  for (let i = 0; i < seconds * 60 && !until(s) && !s.result; i++) {
    drive.setInput(input(s));
    s = drive.update(1/60);
  }
  return s;
}

afterEach(() => sim?.dispose());

describe('T04 / T06 · 路段和真实车流中的随机险情', () => {
  it('各路段连续混合，跨越原点仍使用同一组全局坐标', () => {
    expect([-50,0,1400,2100,5000,8000,16000,21000,32000].map(biomeAt))
      .toEqual(['suburb','suburb','mountain','plain','suburb','mountain','plain','suburb','mountain']);
    for (const edge of [-200, 0, 1000, 2000, 4400, 5400, 15000, 17800, 20000, 30000]) {
      const weights = BIOMES.map(b => biomeWeight(edge, b));
      expect(weights.reduce((a,b) => a + b)).toBeCloseTo(1);
      for (const b of BIOMES) expect(biomeWeight(edge - 0.0001,b)).toBeCloseTo(biomeWeight(edge + 0.0001,b),5);
    }
    expect(difficultyAt(0)).toEqual({ level: 0, cars: 24, minGapSec: 13 });
    expect(difficultyAt(7)).toEqual({ level: 7, cars: 38, minGapSec: 6 });
    expect(difficultyAt(1000)).toEqual(difficultyAt(7));
  });

  it.each(['suddenBrake','cutIn','fallingCargo'] as const)('%s 在前方可见并有独立方向、动作和快照', async type => {
    await start(1,type);
    const s = advance(s => !!s.incident, 22, () => gas);
    const inc = s.incident!;
    expect(inc.type).toBe(type);
    expect(inc.start).toBeGreaterThan(7.9);
    const before = sim.snapshots.get(inc.id)!;
    const source = before.traffic.find(c => c.id === inc.targetId)!;
    const target = s.traffic.find(c => c.id === inc.targetId)!;
    expect(source.s - (s.originOffsetZ - s.pose.position.z)).toBeGreaterThan(10);
    if (type === 'fallingCargo') {
      expect(source.loaded && source.truck).toBe(true);
      expect(target.loaded).toBe(false);
      expect(s.cargo?.s).toBeLessThan(target.s);
      expect(s.cargo!.y).toBeGreaterThan(0.6);
    } else {
      expect(target.braking).toBe(true);
      expect(target.speed).toBeLessThan(source.speed);
      if (type === 'cutIn') {
        expect(inc.direction).toBe(source.x < s.pose.position.x ? 'left' : 'right');
        expect(Math.abs(target.x - s.pose.position.x)).toBeLessThan(Math.abs(source.x - s.pose.position.x));
      } else {
        expect(inc.direction).toBe('front');
        expect(source.braking).toBe(false);
      }
    }
    const resolved = advance(s => s.incident?.outcome !== 'active', 10, () => stop);
    expect(resolved.incident).toMatchObject({ action: 'brake', outcome: 'avoided', damageDelta: 0 });
    expect(resolved.avoidedCount).toBe(1);
    expect(resolved.result).toBeNull();
  });

  it('静止时不安排事件，重新加速后才进入可处置区间', async () => {
    await start();
    sim.resetDrive(0);
    expect(advance(() => false, 11, () => coast).incident).toBeNull();
    expect(advance(s => !!s.incident, 55, () => gas).incident?.speedKmh).toBeGreaterThanOrEqual(36);
  });

  it('同向车全在视距内时，仍能自然引入载货车辆并继续下一轮', async () => {
    await start(19);
    const state = advance(s => s.simTime >= 94, 95);
    const playerS = state.originOffsetZ - state.pose.position.z;
    expect(state.incidents).toHaveLength(5);
    const forward = state.traffic.filter(c => c.direction === 1);
    // 车流提速至 80+ km/h 后，94s 时偶有快车已拉出 330m；将其拉回视距内以构造“全车均在视野内”的严格前置条件。
    for (const c of forward) {
      if (Math.abs(c.s - playerS) >= 320) {
        let clamped = playerS + Math.sign(c.s - playerS) * 280;
        while (forward.some(o => o !== c && o.lane === c.lane && Math.abs(o.s - clamped) < 24)) clamped -= Math.sign(c.s - playerS) * 26;
        c.s = c.prevS = clamped;
      }
    }
    expect(forward.every(c => Math.abs(c.s - playerS) < 330)).toBe(true);
    expect(forward.some(c => c.lane === 1 && c.loaded && c.s > playerS)).toBe(false);
    const summary = new Map(forward.map(c => [c.id,{ s:c.s, truck:c.truck }]));
    let s = state;
    let recycled = false;
    for (let i=0; i<60*80 && s.incidents.length<8; i++) {
      const before = s.originOffsetZ - s.pose.position.z;
      sim.setInput(pilot(s));
      s = sim.update(1/60);
      for (const car of forward) {
        const previous = summary.get(car.id)!;
        if (Math.abs(previous.s - car.s) > 100 || car.truck !== previous.truck) {
          expect(Math.abs(previous.s - before)).toBeGreaterThan(320);
          expect(Math.abs(car.s - before)).toBeGreaterThan(320);
          if (car.loaded) recycled = true;
        }
        previous.s = car.s;
        previous.truck = car.truck;
      }
    }
    expect(recycled).toBe(true);
    expect(s.incidents[5]?.type).toBe('fallingCargo');
    expect(s.incidents).toHaveLength(8);
    expect(s.snapshotCount).toBe(8);
    expect(s.traffic).toHaveLength(38);
  }, 15_000);
});

describe('T08 / T10 / T12 · 终局锁定、自由回放与独立练习', () => {
  it('长时间未解除的险情仍保留起始、首次制动与碰撞帧，缓存固定且不能提前计损', async () => {
    await start();
    const pose = sim.getReadonlyState().pose;
    const rec = new Recorder({ clipMaxDurationSec: 12 });
    const initial = rec.clip.byteLength;
    for (let i=0; i<=90*30; i++) {
      if (i === 240) rec.onIncidentStart(8);
      if (i === 87*30) rec.onIncidentEnd(87);
      rec.maybeSample(i/30,0,i,{...emptyDamage(),left:i>=904 ? 35 : 0},pose,[],null,
        i>=302 ? stop : coast,[240,302,904].includes(i));
    }
    expect(rec.clip.byteLength).toBe(initial);
    expect(rec.getReplayRange()).toEqual({start:3,end:90});
    expect(rec.sampleReplay(302/30,sim.spec)?.input.brake).toBe(1);
    expect(rec.sampleReplay(904/30-0.001,sim.spec)?.damage.left).toBe(0);
    expect(rec.sampleReplay(904/30,sim.spec)?.damage.left).toBe(35);
    expect(rec.frameRing.getRange()!.start).toBeGreaterThan(59);
  });

  it('自然触发 A B C，回看货物脱离和破碎，再重试全部三次且不影响原始结果', async () => {
    await start(3);
    const s = advance(s => s.incidents.length === 3 && s.incident?.outcome !== 'active', 100);
    expect(s.incidents.map(i => i.type)).toEqual(['suddenBrake','cutIn','fallingCargo']);
    expect(s.incidents.map(i => i.outcome)).toEqual(['avoided','avoided','collision']);
    expect(s.traffic.length).toBeGreaterThan(24);
    expect(s.result).toBeNull();
    expect(s.impacts.at(-1)?.kind).toBe('debris');
    expect(s.damagePct).toBeGreaterThan(0);
    const result = sim.endDrive();
    const saved = structuredClone(result);
    const c = result.incident!;
    const range = sim.getReplayRange()!;
    expect(range.start).toBeCloseTo(c.start - 5,1);
    for (const t of [c.contact!, c.start - 0.1, c.start + 0.1, c.contact! - 0.001, range.end]) {
      expect(sim.seekReplay(t)).toBe(true);
      const r = sim.getReadonlyState();
      const beforeContact = t < c.contact!;
      expect(r.damagePct).toBeCloseTo(beforeContact ? 0 : result.damagePct, 3);
      expect(r.traffic.find(a => a.id === c.targetId)?.loaded).toBe(t < c.start);
      expect(!!r.cargo).toBe(t >= c.start && t < c.contact! + 0.18);
      expect(r.simTime).toBeCloseTo(t, 4);
    }
    sim.exitReplay();
    for (const inc of result.incidents) {
      const trial = sim.createPractice(inc.id, new RapierAdapter())!;
      try {
        const snap = sim.snapshots.get(inc.id)!;
        const p = trial.getReadonlyState();
        expect(p.incident).toMatchObject({ id: inc.id, targetId: inc.targetId, start: inc.start, direction: inc.direction });
        expect(p.distanceMeters).toBe(snap.physics.distanceMeters);
        expect(p.damagePct).toBe(inc.damageAtStart);
        expect(p.traffic.map(a => [a.id,a.x,a.s])).toEqual(snap.traffic.map(a => [a.id,a.x,a.s]));
        expect(p.cargo).toBeNull();
        if (inc.type === 'fallingCargo') {
          expect(p.traffic.find(a => a.id === inc.targetId)?.loaded).toBe(true);
          trial.setInput(stop);
          expect(trial.update(1/60).cargo).not.toBeNull();
        }
        const end = advance(() => false, 12, () => stop, trial);
        expect(end.result?.incident).toMatchObject({ outcome: 'avoided', action: 'brake' });
        expect(end.damagePct).toBe(0);
        expect(trial.createPractice(inc.id,new RapierAdapter())).toBeNull();
      } finally { trial.dispose(); }
    }
    expect(sim.createPractice('unknown',new RapierAdapter())).toBeNull();
    expect(sim.getReadonlyState().result).toEqual(saved);
    expect(sim.getReplayRange()).toEqual(range);
    expect(sim.snapshots.size).toBe(3);
  }, 20_000);

  it('辅助关闭时重撞仍锁定终局，反复读取特写或回放不推进物理、计时或扣分', async () => {
    await start(1,'suddenBrake');
    const s = advance(() => false, 20, () => gas);
    expect(s.result).toMatchObject({ reason: 'scrap', severeImpact: true, damagePct: 100, collisionCount: 1 });
    expect(sim.seekHighlight(s.simTime - 1)).toBe(true);
    expect(sim.getReadonlyState().damagePct).toBe(0);
    sim.exitReplay();
    expect(sim.endDrive('normal')).toBe(s.result);
    expect(sim.update(1).simTime).toBe(s.simTime);
    expect(sim.getReadonlyState().damagePct).toBe(100);
    sim.resetDrive();
    expect(sim.getReadonlyState()).toMatchObject({ damagePct: 0, result: null, snapshotCount: 0, incidents: [], cargo: null });
    expect(sim.getReplayRange()).toBeNull();
    expect(sim.endDrive()).toMatchObject({ score: null, grade: null, components: [] });
  });

  it('主动中止正在进行的险情仍有成绩，不能算避险成功', async () => {
    await start(1,'cutIn');
    advance(s => !!s.incident, 20, () => gas);
    const result = sim.endDrive();
    expect(result.score).not.toBeNull();
    expect(result.avoidedCount).toBe(0);
    expect(result.incident?.outcome).toBe('interrupted');
  });

  it('首次险情前撞到低速车会截取实际风险、输入与接触时间，并生成五项成绩和回放', async () => {
    await start();
    const lead = sim.getReadonlyState().traffic.find(c => c.lane === 1 && c.direction === 1 && !c.truck)!;
    lead.s = lead.prevS = 22;
    lead.speed = lead.cruise = 3;
    lead.cooldown = 4;
    const state = advance(() => false, 4, s => s.simTime < 0.8 ? gas : stop);
    const result = state.result!;
    expect(result.severeImpact).toBe(true);
    expect(result.incidents).toHaveLength(0);
    expect(result.components).toHaveLength(5);
    expect(result.risk!.firstVisible).toBeLessThan(result.risk!.firstInput!);
    expect(result.risk!.action).toBe('brake');
    expect(result.risk!.contact).toBeGreaterThan(result.risk!.firstInput!);
    expect(result.replayAvailable).toBe(true);
    expect(sim.seekReplay(result.risk!.firstVisible)).toBe(true);
    expect(sim.getReadonlyState().damagePct).toBe(0);
  });
});
