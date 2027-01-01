import { describe, expect, it } from 'vitest';
import { DamageModel } from '../../src/core/damage/DamageModel';
import { ImpactAggregator } from '../../src/core/damage/ImpactAggregator';
import { emptyDamage, type Incident } from '../../src/core/model';
import { scoreSession } from '../../src/core/scoring/ScoringEngine';
import { scoreToGrade } from '../../src/core/scoring/grades';
import { RecordsStore } from '../../src/platform/storage/RecordsStore';
import { QualityManager, QUALITY_PRESETS } from '../../src/render/quality/QualityManager';

const incident: Incident = { id:'a', type:'suddenBrake', outcome:'avoided', firstInput:5.5, firstVisible:5, start:5,
  end:9.6, action:'brake', targetId:7, damageAtStart:0, damageDelta:0, contact:null };
const base = { distanceMeters:500, damage:emptyDamage(), damagePct:0, incidents:[incident],
  impacts:[], reason:'normal' as const, replayAvailable:true };

describe('T08 / T11 · 车损与评分', () => {
  it('分项可核算，按事件平均，未产生反应时区分主动结束与发生碰撞', () => {
    const result = scoreSession({ ...base, damagePct:25, damage:{ ...emptyDamage(), right:25 },
      incidents:[incident,{ ...incident, id:'b', type:'cutIn', firstInput:7.5, outcome:'collision', damageDelta:25 }] });
    expect(result.components).toEqual([30,25,15,7,6.8]);
    expect(result.score).toBe(84);
    expect(result.grade).toBe('B');
    expect(result.incidents[1]).toMatchObject({ reactionPoints:4, maneuverPoints:3.5 });
    expect(incident.reactionPoints).toBeUndefined();
    expect(scoreSession({...base,incidents:[]}).score).toBeNull();
    const early = scoreSession({ ...base, incidents:[], reason:'severe', damagePct:72,
      risk:{firstVisible:1.1,firstInput:1.6,contact:2,action:'brake'} });
    expect(early.components[3]).toBe(10);
    expect(early.severeImpact).toBe(true);
  });
  it('等级按最终显示的整数判定', () => {
    expect([54,55,69,70,84,85,94,95].map(scoreToGrade)).toEqual(['D','C','C','B','B','A','A','S']);
    expect(scoreToGrade(94.5)).toBe('S');
    expect(scoreSession(base)).toMatchObject({score:100,grade:'S',components:[40,25,15,10,10]});
  });
  it('多次非重撞的区域车损累加到 100%，单次重撞也可在报废前终结', () => {
    const model = new DamageModel();
    const impacts = new ImpactAggregator();
    const hit = (id:number, impulse:number) => model.applyUpdate(impacts.ingest(id,
      [{ id, kind:'guardrail', region:id%2 ? 'left' : 'right', impulse }])[0]!);
    for (let i=0; i<4; i++) expect(hit(i,5000)).toMatchObject({ severe:false, totaled:false });
    expect(hit(4,5000)).toMatchObject({ severe:false, totaled:true });
    expect(Object.values(model.damage).reduce((a,b) => a+b)).toBeCloseTo(100);
    model.reset();
    expect(hit(5,14400)).toMatchObject({ severe:true, totaled:false });
  });
});

function memoryStorage() {
  const map = new Map<string,string>();
  return { getItem: (k:string) => map.get(k) ?? null, setItem: (k:string,v:string) => { map.set(k,v); },
    removeItem: (k:string) => { map.delete(k); } };
}

describe('T13 · 本地成绩', () => {
  it('11 局后保留最新十局及各自独立的最佳，跨实例读取、重复结算、练习均不多写', () => {
    const storage = memoryStorage();
    const db = new RecordsStore(storage);
    const result = scoreSession(base);
    for (let i=1; i<=11; i++) {
      const score = 101-i;
      expect(db.finish('run-'+i,{ ...result, score, grade:scoreToGrade(score), distanceMeters:i===7 ? 900 : 70,
        avoidedCount:i===2 ? 5 : 1 },'official',i)).toBe(true);
    }
    expect(db.finish('run-11',result,'official')).toBe(false);
    expect(db.finish('trial',result,'practice')).toBe(false);
    expect(db.finish('demo',result,'demo')).toBe(false);
    expect(db.finish('early',scoreSession({ ...base,incidents:[] }),'official')).toBe(false);
    const loaded = new RecordsStore(storage).snapshot;
    expect(loaded.best).toEqual({ score:100, distanceMeters:900, avoided:5 });
    expect(loaded.recent.map(r => r.endedAt)).toEqual([11,10,9,8,7,6,5,4,3,2]);
    expect(loaded.recent[0]?.lastType).toBe('suddenBrake');
    expect(storage.getItem('cd_records_v1')).not.toContain('damageAtStart');
  });
  it('旧车型或称号下线时保留有效成绩并忽略失效标签', () => {
    const storage = memoryStorage();
    const db = new RecordsStore(storage);
    db.finish('old', scoreSession(base), 'official', 100);
    const saved = db.snapshot;
    const old = { ...saved.recent[0], vehicle: 'retired', personaId: 'retired' };
    storage.setItem('cd_records_v1', JSON.stringify({ ...saved, recent: [old, { ...old, score: -1 }] }));
    expect(new RecordsStore(storage).snapshot).toEqual(saved);
  });
  it('损坏、拒绝读取或超过配额时仍能在本页保留和查看结算', () => {
    const store = memoryStorage();
    store.setItem('cd_records_v1','{');
    const db = new RecordsStore(store);
    expect(db.snapshot.best.score).toBeNull();
    store.setItem = () => { throw Error('quota'); };
    db.finish('first',scoreSession(base),'official');
    expect(db.available).toBe(false);
    expect(db.snapshot.recent).toHaveLength(1);
    const denied = new RecordsStore({ ...store, getItem: () => { throw Error('denied'); } });
    expect(denied.available).toBe(false);
    expect(denied.finish('second',scoreSession(base),'official')).toBe(true);
  });
});

describe('T15 · 画质不影响物理', () => {
  it('桌面高档频繁超过 37 ms 后回退，清空旧档慢帧并留出升档余量', () => {
    const q = new QualityManager(false);
    // 100 帧用时 3 秒，其中 20 帧超过预算。
    for (let i=0;i<100;i++) q.recordFrame(i%5===0 ? .05 : .025);
    expect(q.sustainedOverload).toBe(true);
    expect(q.observe(-1,3200)).toBe(true);
    expect(q.targetBounds(60)).toEqual([31,49]);
    for (let i=0;i<100;i++) q.recordFrame(.03);
    expect(q.sustainedOverload).toBe(false);
  });

  it('触屏升档后持续低于 43 FPS 才回退，回退后保留升档冷却', () => {
    const q = new QualityManager(true);
    expect(q.observe(1,10000)).toBe(true);
    expect(q.targetBounds(60)).toEqual([46,57]);
    for (let i=0;i<120;i++) q.recordFrame(1/40);
    expect(q.sustainedOverload).toBe(true);
    expect(q.observe(-1,13500)).toBe(true);
    expect(q.targetBounds(60)).toEqual([31,41]);
    expect(q.observe(1,28000)).toBe(false);
  });

  it.each([false, true])('画质优先，30 FPS 与单次卡顿不触发降档，持续过载才降低一级（移动端 %s）', mobile => {
    const q = new QualityManager(mobile);
    expect(q.targetBounds(60)).toEqual([31, 41]);
    expect(q.targetBounds(144)).toEqual([31, 41]);
    const sample = (fps: number, n: number) => {
      let signals = 0;
      for (let i = 0; i < n; i++) {
        q.recordFrame(1 / fps);
        if (q.sustainedOverload) signals++;
      }
      return signals;
    };
    expect(sample(45, 136)).toBe(0);
    q.recordFrame(0.4);
    expect(sample(30, 270)).toBe(0);
    expect(sample(24, 140)).toBeGreaterThan(0);
    expect(q.observe(-1, 18000)).toBe(true);
    expect(q.preset.tier).toBe(mobile ? 'Q0' : 'Q2');
    expect(sample(30, 182)).toBe(0);
  });

  it('逐档切换、持续观察、抑制来回抖动，所有档位三面镜随时可用且保留近车', () => {
    const q = new QualityManager(false);
    expect(q.preset.tier).toBe('Q3');
    expect(q.observe(-1,2900)).toBe(false);
    expect(q.observe(-1,3100)).toBe(true);
    expect(q.preset.tier).toBe('Q2');
    expect(q.observe(-1,6000)).toBe(false);
    expect(q.observe(1,12000)).toBe(true);
    expect(q.observe(-1,15500)).toBe(true);
    expect(q.observe(1,35000)).toBe(false);
    expect(q.observe(1,76000)).toBe(true);
    expect(new QualityManager(true).preset.tier).toBe('Q1');
    for (const tier of Object.values(QUALITY_PRESETS)) {
      expect(tier.mirrorWidthSide).toBeGreaterThan(0);
      expect(tier.mirrorWidthCenter).toBeGreaterThan(0);
      expect(tier.trafficModelRange).toBeGreaterThan(0);
    }
    for (let i=0; i<359; i++) q.recordFrame(i<180 ? 0.1 : 1/60);
    const metrics = q.recordFrame(1/60);
    expect(metrics.fps).toBeCloseTo(60);
    expect(metrics.p95Ms).toBeCloseTo(1000/60);
  });
});
