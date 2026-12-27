import { describe, expect, it } from 'vitest';
import { emptyDamage, type ArcadeStats, type Incident } from '../../src/core/model';
import { creditMission, drawMission } from '../../src/core/scoring/MissionSystem';
import { scoreSession, type ScoreInput } from '../../src/core/scoring/ScoringEngine';
import { RecordsStore } from '../../src/platform/storage/RecordsStore';

const stats: ArcadeStats = {
  funScore: 999, speedBand: 0, speedMult: 1, combo: 1, comboTimer: 0, maxCombo: 1,
  highSpeedSec: 0, topSpeedKmh: 80, nearMissCount: 0, rogueClearedCount: 3, popup: null,
  validHitCount: 8, captureCount: 1,
};
const base: ScoreInput = {
  vehicle: 'sedan-v1', distanceMeters: 10080, gameMode: 'arcade', arcadeStats: stats,
  incidents: [], impacts: [], damage: emptyDamage(), damagePct: 0, reason: 'exit', replayAvailable: true,
};
const pursuit: Incident = {
  id: 'p1', type: 'pursuit', targetId: 1, start: 10, firstVisible: 10, firstInput: 21, end: 35,
  outcome: 'avoided', pursuitOutcome: 'capture', damageAtStart: 0, damageDelta: 0, contact: null,
};

describe('判官积分与百分制评级', () => {
  it.each([
    [10080, 'exit', 1, 10, 1, 999],
    [20080, 'exit', 2, 20, 1.5, 1499],
    [30080, 'exit', 3, 30, 2, 1998],
    [30500, 'normal', 4, null, 2.5, 2498],
    [21200, 'normal', 3, null, 1, 999],
    [31400, 'scrap', 4, null, 0.5, 500],
    [20100, 'severe', 3, null, 0.5, 500],
  ] as const)('%i m · %s', (distanceMeters, reason, stageReached, exitedAt, stageMultiplier, judgeScore) => {
    expect(scoreSession({ ...base, distanceMeters, reason })).toMatchObject({
      stageReached, exitedAt, stageMultiplier, judgeScore, funScore: 999,
    });
  });

  it('种子任务独立抽取、进度封顶，完成后仅判官倍率加 0.3', () => {
    const missions = Array.from({ length: 64 }, (_, seed) => drawMission(seed));
    expect(new Set(missions.map(m => m.kind)).size).toBe(4);
    for (const [seed, m] of missions.entries()) {
      expect(drawMission(seed)).toEqual(m);
      const wrong = m.kind === 'frog' ? 'near' : 'frog';
      expect(creditMission(m, wrong, 1)).toBe(m);
      const done = creditMission(m, m.kind, 2, 99);
      expect(done.progress).toBe(m.goal);
      expect(creditMission(done, m.kind, 6)).toBe(done);
      expect(scoreSession({ ...base, mission: m }).stageMultiplier).toBe(1);
      expect(scoreSession({ ...base, mission: done })).toMatchObject({ judgeScore: 1299, stageMultiplier: 1.3, score: 100 });
      expect(scoreSession({ ...base, mission: done, reason: 'scrap' }).stageMultiplier).toBe(.8);
    }
  });

  it('打击表现、车况及按阶段归一的战果独立计分，各分项封顶', () => {
    expect(scoreSession(base)).toMatchObject({ score: 100, grade: 'S',
      judgeComponents: { strikes: 40, condition: 30, achievements: 30 } });
    const result = scoreSession({ ...base, distanceMeters: 20080, damagePct: 20,
      arcadeStats: { ...stats, validHitCount: 6 } });
    expect(result).toMatchObject({ score: 54, grade: 'D', validHitCount: 6,
      captureCount: 1, judgeComponents: { strikes: 15, condition: 24, achievements: 15 } });
    expect(scoreSession({ ...base, arcadeStats: { ...stats, validHitCount: 40, captureCount: 20 } }).score).toBe(100);
  });

  it('未命中不奖励打击分，提前结束无进度时不计分，负分保底为 0', () => {
    const empty = { ...stats, validHitCount: 0, rogueClearedCount: 0, captureCount: 0, funScore: 0 };
    expect(scoreSession({ ...base, arcadeStats: empty })).toMatchObject({ score: 30, grade: 'D' });
    const early = { ...base, reason: 'normal' as const, distanceMeters: 50, arcadeStats: empty };
    expect(scoreSession(early).score).toBeNull();
    expect(scoreSession({ ...early, arcadeStats: { ...empty, funScore: -150 } }))
      .toMatchObject({ score: 30, judgeScore: 0, funScore: -150 });
  });

  it('追击保留首击与结果，不影响避险次数和五项驾驶分', () => {
    const hazard: Incident = { ...pursuit, id: 'h1', type: 'cutIn', firstInput: 10.2 };
    const result = scoreSession({ ...base, incidents: [hazard, pursuit] });
    expect(result.avoidedCount).toBe(1);
    expect(result.components).toEqual([40, 25, 15, 10, 10]);
    expect(result.incident).toEqual(pursuit);
    expect(result.incident?.reactionPoints).toBeUndefined();
  });
});

describe('新版摘要与 v1 存档共存', () => {
  it('保留旧局，独立更新三种新纪录，排除练习、重复结算与同分', () => {
    const map = new Map<string,string>();
    const storage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => { map.set(k, v); },
      removeItem: (k: string) => { map.delete(k); },
    };
    const legacy = {
      version: 1, best: { score: 87, distanceMeters: 12345, avoided: 5, funScore: 3000 },
      recent: [{ id: 'legacy', endedAt: 0, reason: 'normal', score: 87, grade: 'A',
        distanceMeters: 12345, damagePct: 10, avoided: 5, incidents: 5, impacts: 1,
        lastImpact: 'traffic', lastType: 'cutIn', gameMode: 'arcade', funScore: 3000, friendlyFireCount: 2 }],
    };
    storage.setItem('cd_records_v1', JSON.stringify(legacy));
    const store = new RecordsStore(storage);
    const first = scoreSession({ ...base, incidents: [pursuit] });
    expect(store.finish('first', first, 'official')).toBe(true);
    expect(store.snapshot.recent[0]).toMatchObject({ newBests: ['judgeScore', 'stageReached', 'captureCount'] });
    const second = scoreSession({ ...base, distanceMeters: 30080, arcadeStats: {
      ...stats, funScore: 3, captureCount: 3,
    } });
    expect(store.finish('practice', second, 'practice')).toBe(false);
    expect(store.finish('first', second, 'official')).toBe(false);
    expect(store.finish('second', second, 'official')).toBe(true);
    expect(store.finish('tie', second, 'official')).toBe(true);
    const saved = new RecordsStore(storage).snapshot;
    expect(saved.best).toMatchObject({ judgeScore: 999, stageReached: 3, captureCount: 3, funScore: 3000 });
    expect(saved.recent[0]?.newBests).toEqual([]);
    expect(saved.recent[1]).toMatchObject({ reason: 'exit', exitedAt: 30, judgeScore: 6, stageReached: 3,
      captureCount: 3, newBests: ['stageReached', 'captureCount'] });
    expect(saved.recent[2]?.lastType).toBe('pursuit');
    expect(saved.recent[3]).toEqual(legacy.recent[0]);
    expect(saved.recent).toHaveLength(4);
  });
});
