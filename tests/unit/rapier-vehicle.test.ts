import { afterEach, describe, expect, it } from 'vitest';
import { RapierAdapter } from '../../src/core/physics/RapierAdapter';
import { Simulation } from '../../src/core/Simulation';

describe('M0 技术验证：Rapier 车辆手感、方向约定与 50 次快照内存', () => {
  let sim: Simulation | null = null;

  afterEach(() => {
    sim?.dispose();
    sim = null;
  });

  it('验证 80 km/h 一键接管无车速突变且沿 −Z 方向稳定直行', async () => {
    sim = new Simulation(new RapierAdapter());
    await sim.init(80);

    const startState = sim.getReadonlyState();
    expect(startState.pose.speedKmh).toBeGreaterThan(78);
    expect(startState.pose.speedKmh).toBeLessThan(82);

    // 轻踩维持巡航油门推进 1 秒
    sim.setInput({ throttle: 0.25, brake: 0, steer: 0 });
    for (let i = 0; i < 60; i++) {
      sim.update(1 / 60);
    }

    const after1s = sim.getReadonlyState();
    expect(after1s.pose.position.z).toBeLessThan(-18); // 沿 −Z 前进约 22m
    expect(after1s.pose.speedKmh).toBeGreaterThan(70);
    expect(after1s.pose.speedKmh).toBeLessThan(95);
    expect(Math.abs(after1s.pose.position.x - startState.pose.position.x)).toBeLessThan(0.5);
  });

  it('验证静止（0 km/h）起步加速、刹停后再次起步，以及左右转向正负方向', async () => {
    sim = new Simulation(new RapierAdapter());
    await sim.init(0);

    // 1. 静止起步油门 2 秒，应沿 −Z 加速
    sim.setInput({ throttle: 1, brake: 0, steer: 0 });
    for (let i = 0; i < 120; i++) {
      sim.update(1 / 60);
    }
    const launched = sim.getReadonlyState();
    expect(launched.pose.speedKmh).toBeGreaterThan(25);
    expect(launched.pose.position.z).toBeLessThan(-5);

    // 2. 全力制动 2.5 秒应明显减速至接近静止
    sim.setInput({ throttle: 0, brake: 1, steer: 0 });
    for (let i = 0; i < 150; i++) {
      sim.update(1 / 60);
    }
    const stopped = sim.getReadonlyState();
    expect(stopped.pose.speedKmh).toBeLessThan(5);

    // 3. 再次给油起步
    sim.setInput({ throttle: 1, brake: 0, steer: 0 });
    for (let i = 0; i < 90; i++) {
      sim.update(1 / 60);
    }
    const relaunched = sim.getReadonlyState();
    expect(relaunched.pose.speedKmh).toBeGreaterThan(15);

    // 4. 验证左转（steer = -1）向 −X 偏移，右转（steer = +1）向 +X 偏移
    const xBeforeLeft = relaunched.pose.position.x;
    sim.setInput({ throttle: 0.4, brake: 0, steer: -1 });
    for (let i = 0; i < 60; i++) {
      sim.update(1 / 60);
    }
    const afterLeft = sim.getReadonlyState();
    expect(afterLeft.pose.position.x).toBeLessThan(xBeforeLeft - 0.5);

    // 重置 80 km/h 再验证右转 +X 与松手回正
    sim.resetDrive(80);
    const xBeforeRight = sim.getReadonlyState().pose.position.x;
    sim.setInput({ throttle: 0.2, brake: 0, steer: 1 });
    for (let i = 0; i < 45; i++) {
      sim.update(1 / 60);
    }
    const afterRight = sim.getReadonlyState();
    expect(afterRight.pose.position.x).toBeGreaterThan(xBeforeRight + 0.5);

    // 松开方向键 1 秒，转向角平滑回正接近 0
    sim.setInput({ throttle: 0.2, brake: 0, steer: 0 });
    for (let i = 0; i < 60; i++) {
      sim.update(1 / 60);
    }
    expect(Math.abs(sim.getReadonlyState().pose.steerAngle)).toBeLessThan(0.01);
  });

  it('按住 Shift 加速键时起步加速明显更快', async () => {
    const normal = new Simulation(new RapierAdapter());
    const boosted = new Simulation(new RapierAdapter());
    try {
      await normal.init(0);
      await boosted.init(0);
      normal.setInput({ throttle: 1, brake: 0, steer: 0 });
      boosted.setInput({ throttle: 1, brake: 0, steer: 0, boost: true });
      for (let i = 0; i < 60; i++) {
        normal.update(1 / 60);
        boosted.update(1 / 60);
      }
      const normalSpeed = normal.getReadonlyState().pose.speedKmh;
      const boostedSpeed = boosted.getReadonlyState().pose.speedKmh;
      expect(boostedSpeed).toBeGreaterThan(normalSpeed + 5);
    } finally {
      normal.dispose();
      boosted.dispose();
    }
  });

  it('验证 Rapier 快照恢复及 50 次险情快照 + 30s 回放缓存内存可控（远低于 50 MB）', async () => {
    sim = new Simulation(new RapierAdapter());
    await sim.init(80);

    sim.setInput({ throttle: 0.25, brake: 0, steer: 0 });

    // 连续行驶并拍下 50 次险情快照
    for (let k = 0; k < 50; k++) {
      for (let f = 0; f < 10; f++) {
        sim.update(1 / 60);
      }
      sim.captureIncidentSnapshot(`inc-${k + 1}`);
    }

    const beforeRestore = sim.getReadonlyState();
    expect(beforeRestore.snapshotCount).toBe(50);

    const totalMemMB = (beforeRestore.snapshotBytes + beforeRestore.ringBytes) / (1024 * 1024);
    // architecture.md §10 目标 < 50 MB
    expect(totalMemMB).toBeLessThan(50);
    console.log(
      `[M0 内存验证] 50 次 Rapier 快照 = ${(beforeRestore.snapshotBytes / 1024).toFixed(1)} KB, ` +
        `30s×40对象回放环 = ${(beforeRestore.ringBytes / (1024 * 1024)).toFixed(2)} MB, 合计 = ${totalMemMB.toFixed(2)} MB`,
    );

    // 恢复最早的第 1 次险情快照，确认位置与里程精确回退且仍可继续驾驶
    const ok = sim.restoreIncidentSnapshot('inc-1');
    expect(ok).toBe(true);
    const restored = sim.getReadonlyState();
    expect(restored.distanceMeters).toBeLessThan(beforeRestore.distanceMeters);

    const zAfterRestore = restored.pose.position.z;
    sim.setInput({ throttle: 0.5, brake: 0, steer: 0 });
    for (let i = 0; i < 60; i++) {
      sim.update(1 / 60);
    }
    expect(sim.getReadonlyState().pose.position.z).toBeLessThan(zAfterRestore - 15);
  });
});
