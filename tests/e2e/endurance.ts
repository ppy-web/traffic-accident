import { strict as assert } from 'node:assert';
import { Simulation } from '../../src/core/Simulation';
import { RapierAdapter } from '../../src/core/physics/RapierAdapter';
import { routeBiomeAt } from '../../src/core/world/RouteScript';
import { pilot } from '../support/pilot';

/** 每个种子自然调度三轮，逐一还原快照，制动到练习结束，检查原局记录隔离。 */
export async function mixedTraffic() {
  const sim = new Simulation(new RapierAdapter());
  await sim.init();
  const runs = 64;
  const counts: Record<string, number> = { suddenBrake: 0, cutIn: 0, fallingCargo: 0 };
  const ninthStarts: number[] = [];
  let retries = 0;
  try {
    sim.setSlowMode('off');
    for (let seed = 1; seed <= runs; seed++) {
      sim.resetDrive(80, seed);
      let s = sim.getReadonlyState();
      for (let i = 0; i < 235 * 60 && !s.result && s.incidents.length < 9; i++) {
        sim.setInput(pilot(s));
        s = sim.update(1 / 60);
      }
      assert.equal(s.incidents.length, 9, 'incomplete rotation, seed ' + seed);
      assert.equal(s.snapshotCount, 9);
      assert.equal(s.traffic.length, 38);
      const result = sim.endDrive();
      const original = structuredClone(result);
      ninthStarts.push(result.incident!.start);
      for (let i = 0; i < result.incidents.length; i++) {
        const inc = result.incidents[i]!;
        const label = 'seed ' + seed + ', ' + inc.id;
        if (i % 3 === 0) {
          assert.equal(new Set(result.incidents.slice(i, i+3).map(e => e.type)).size, 3, label);
        }
        if (i > 0) assert.notEqual(inc.type, result.incidents[i-1]!.type, label);
        counts[inc.type] = (counts[inc.type] ?? 0) + 1;
        const retry = sim.createPractice(inc.id, new RapierAdapter());
        assert(retry, label);
        try {
          let p = retry.getReadonlyState();
          assert.equal(p.incident?.targetId, inc.targetId, label);
          assert.equal(p.simTime, inc.start, label);
          assert.equal(p.damagePct, inc.damageAtStart, label);
          retry.setInput({ throttle: 0, brake: 1, steer: 0 });
          for (let step = 0; step < 600 && !p.result; step++) p = retry.update(1 / 60);
          assert.equal(p.result?.incident?.id, inc.id, label);
          retries++;
        } finally { retry.dispose(); }
      }
      assert.deepEqual(sim.getReadonlyState().result, original);
    }
    return { firstSeed: 1, lastSeed: runs, incidentsPerDrive: 9, counts, retries,
      ninthStartSeconds: { min: +Math.min(...ninthStarts).toFixed(2), max: +Math.max(...ninthStarts).toFixed(2) } };
  } finally { sim.dispose(); }
}

/** 多次跨浮动原点并越过旧版 60 条快照上限。只强制事件类型，所有驾驶都走正式物理输入。 */
export async function endurance() {
  const sim = new Simulation(new RapierAdapter(), undefined, { seed: 5, forcedScenario: 'suddenBrake' });
  await sim.init();
  try {
    sim.setSlowMode('off');
    const biomes = new Set<string>(), landscape = new Set<string>();
    let s = sim.getReadonlyState();
    let peak = 0;
    const budget = s.ringBytes;
    for (let i = 0; i < 4300 * 60 && (i < 1300*60 || s.distanceMeters < 32000); i++) {
      sim.setInput(pilot(s));
      s = sim.update(1/60);
      assert(!s.result, 'premature end');
      biomes.add(s.biome);
      landscape.add(routeBiomeAt(s.originOffsetZ - s.pose.position.z));
      peak = Math.max(peak, s.traffic.length);
      assert(s.traffic.length <= 38 && s.ringBytes === budget);
      assert(s.snapshotCount === s.incidents.length);
    }
    assert(s.distanceMeters >= 32000, 'distance '+s.distanceMeters+' at '+s.simTime);
    assert.deepEqual([...biomes], ['suburb','mountain','plain']);
    assert.deepEqual([...landscape], ['suburb','mountain','plain','windhills','watertown','bridge','logistics','plateau']);
    assert(s.originOffsetZ > 10_000 && s.snapshotCount > 60 && peak === 38);
    const saved = sim.endDrive();
    const first = saved.incidents[0]!;
    const retry = sim.createPractice(first.id, new RapierAdapter())!;
    assert(retry);
    try {
      const p = retry.getReadonlyState();
      assert.equal(first.start,p.simTime);
      assert.equal(p.incident?.targetId,first.targetId);
      retry.setInput({ throttle: 0, brake: 1, steer: 0 });
      for (let i = 0; i < 360; i++) retry.update(1/60);
      assert.equal(retry.getReadonlyState().result?.incident?.outcome, 'avoided');
    } finally { retry.dispose(); }
    assert.equal(sim.getReadonlyState().result,saved);
    const report = { seed: sim.seed, seconds: Math.round(s.simTime), distanceMeters: Math.round(s.distanceMeters),
      biomes: [...biomes], landscape: [...landscape], originOffsetZ: Math.round(s.originOffsetZ), traffic: peak,
      incidents: s.incidents.length, avoided: s.avoidedCount, snapshots: s.snapshotCount, physicsSnapshotBytes: s.snapshotBytes,
      replayBufferBytes: s.ringBytes, firstRetry: first.id };
    sim.resetDrive();
    assert.equal(sim.snapshots.totalBytes,0);
    assert.equal(sim.frameRing.frameCount,0);
    assert.equal(sim.getReplayRange(),null);
    assert.equal(sim.getReadonlyState().incidents.length,0);
    assert.equal(sim.getReadonlyState().pose.braking,false);
    assert.equal(sim.getReadonlyState().damagePct,0);
    return report;
  } finally { sim.dispose(); }
}
