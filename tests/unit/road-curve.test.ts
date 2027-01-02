import { describe, expect, it } from 'vitest';
import {
  roadBankAt,
  roadCurvatureAt,
  roadElevationAt,
  roadGradeAt,
  roadHeadingAt,
  roadPhysicsAt,
  roadThemeAt,
  tunnelThemeAt,
  type TunnelTheme,
} from '../../src/core/world/RoadCurve';
import { TrafficSystem } from '../../src/core/traffic/TrafficSystem';
import { SeededRandom } from '../../src/core/rng/SeededRandom';
import { EXIT_METERS } from '../../src/core/world/StageTimeline';
import { nextTunnelBounds } from '../../src/core/world/RouteScript';
import { nearestPit } from '../../src/core/world/PitStopTimeline';
import { sampleRoadCurveAtWorldZ, updateRoadCurveFrame } from '../../src/render/effects/RoadCurveShader';

describe('全地形弯道与纵坡道路系统', () => {
  it('所有地貌均具备差异化弯道与起伏坡度，跨 200m 分段边界连续可逆', () => {
    for (let key = -2; key <= 180; key++) {
      const s = key * 200;
      expect(roadCurvatureAt(s - 0.01)).toBeCloseTo(roadCurvatureAt(s + 0.01), 4);
      expect(roadElevationAt(s - 0.01)).toBeCloseTo(roadElevationAt(s + 0.01), 2);
      expect(roadGradeAt(s - 0.01)).toBeCloseTo(roadGradeAt(s + 0.01), 3);
      expect(roadBankAt(s - 0.01)).toBeCloseTo(roadBankAt(s + 0.01), 4);
    }
    // 确认六大核心风景地貌都存在肉眼可见的曲率与坡度变化
    const sampleSpans: readonly [string, number, number][] = [
      ['terraces', 2300, 3900],
      ['forest', 5000, 6000],
      ['alpine', 7800, 9400],
      ['desert', 10500, 12200],
      ['coast', 15400, 17400],
      ['city', 18000, 19400],
    ];
    for (const [name, from, to] of sampleSpans) {
      let maxK = 0;
      let maxE = 0;
      for (let s = from; s <= to; s += 25) {
        maxK = Math.max(maxK, Math.abs(roadCurvatureAt(s)));
        maxE = Math.max(maxE, Math.abs(roadElevationAt(s)));
      }
      expect(maxK, name + ' curvature').toBeGreaterThan(0.001);
      expect(maxE, name + ' elevation').toBeGreaterThan(2.5);
    }
    expect(roadThemeAt(8280)).toBe('alpine');
    expect(roadThemeAt(15945)).toBe('coast');
    expect(roadThemeAt(18320)).toBe('city');
  });

  it('全线与非隧道开阔路段直道占比均严格大于 60%，具备成段直道冲刺空间', () => {
    let total = 0;
    let totalStraight = 0;
    let openTotal = 0;
    let openStraight = 0;
    let currentStraightRun = 0;
    let longStraightRuns = 0;

    for (let s = 0; s < 40000; s += 20) {
      const k = Math.abs(roadCurvatureAt(s));
      const isStraight = k < 1e-6;
      const t = nextTunnelBounds(s);
      const inTunnel = s >= t.enterS && s <= t.exitS;
      total++;
      if (isStraight) {
        totalStraight++;
        currentStraightRun += 20;
      } else {
        if (currentStraightRun >= 400) longStraightRuns++;
        currentStraightRun = 0;
      }
      if (!inTunnel) {
        openTotal++;
        if (isStraight) openStraight++;
      }
    }
    if (currentStraightRun >= 400) longStraightRuns++;

    const overallRatio = totalStraight / total;
    const openRatio = openStraight / openTotal;
    expect(overallRatio, 'overall straight road ratio').toBeGreaterThan(0.65);
    expect(overallRatio, 'overall straight road ratio still has curves').toBeLessThan(0.85);
    expect(openRatio, 'open non-tunnel straight road ratio').toBeGreaterThan(0.60);
    expect(longStraightRuns, 'number of >=400m continuous straightaways').toBeGreaterThanOrEqual(20);
  });

  it('隧道、出口匝道、快修站与负里程段平滑放直放平，无穿帮突变', () => {
    for (const s of [-500, -100]) {
      expect(roadCurvatureAt(s)).toBe(0);
      expect(roadElevationAt(s)).toBe(0);
      expect(roadPhysicsAt(s)).toEqual({ curvature: 0, grade: 0, bank: 0 });
    }
    // 起跑保护窗口内物理离心力为 0，确保直行与初速回归测试稳定
    expect(roadPhysicsAt(100)).toEqual({ curvature: 0, grade: 0, bank: 0 });
    expect(Math.abs(roadPhysicsAt(8400).curvature)).toBeGreaterThan(0.0005);

    for (const probe of [1200, 6500, 13000]) {
      const t = nextTunnelBounds(probe);
      expect(roadCurvatureAt(t.centerS)).toBe(0);
      expect(roadElevationAt(t.centerS)).toBe(0);
    }
    for (const exitS of EXIT_METERS) {
      expect(roadCurvatureAt(exitS)).toBe(0);
      expect(roadElevationAt(exitS)).toBe(0);
    }
    const pit = nearestPit(5000);
    expect(roadCurvatureAt(pit)).toBe(0);
    expect(roadElevationAt(pit)).toBe(0);
  });

  it('65 点弯道 LUT 在基准点零偏移，前向弯曲与后视镜后向弯曲对称连续，展厅模式可一键归零', () => {
    updateRoadCurveFrame(-100, 8280, true);
    const out = { dx: 0, dy: 0, yaw: 0, pitch: 0, bank: 0 };
    sampleRoadCurveAtWorldZ(-100, out);
    expect(out.dx).toBe(0);
    expect(out.dy).toBe(0);
    expect(out.yaw).toBe(0);
    expect(out.bank).toBe(0);

    // 前方 200 m 存在清晰可见的水平弯曲与高程起伏
    sampleRoadCurveAtWorldZ(-300, out);
    expect(Math.hypot(out.dx, out.dy)).toBeGreaterThan(8);
    expect(Math.abs(out.yaw)).toBeGreaterThan(0.05);

    // 后方 80 m（后视镜视角）同样平滑弯曲
    sampleRoadCurveAtWorldZ(-20, out);
    expect(Number.isFinite(out.dx) && Number.isFinite(out.dy)).toBe(true);

    // 展厅模式下禁用弯道，彻底归零
    updateRoadCurveFrame(-100, 8280, false);
    sampleRoadCurveAtWorldZ(-300, out);
    expect(out).toEqual({ dx: 0, dy: 0, yaw: 0, pitch: 0, bank: 0 });
    expect(Math.abs(roadHeadingAt(8280))).toBeLessThan(0.5);
    // 航向角在任意里程边界均平滑连续，绝无突变跳帧
    for (const edge of [1200, 2400, 3600, 8400, 16000]) {
      expect(roadHeadingAt(edge - 0.1)).toBeCloseTo(roadHeadingAt(edge + 0.1), 3);
    }
  });

  it('隧道灯光主题按随机种子与隧道位置确定性轮换，覆盖时空/赛博/极光/经典四种效果', () => {
    // 默认验收种子 5 依次呈现时空虫洞(1)、赛博朋克(2)、极光棱镜(3)
    expect(tunnelThemeAt(1500, 5)).toBe(1);
    expect(tunnelThemeAt(6700, 5)).toBe(2);
    expect(tunnelThemeAt(13300, 5)).toBe(3);

    // 同一隧道在同一局内（入洞前、洞内、出洞口）主题严格一致
    for (const seed of [1, 7, 42, 999, 2027]) {
      const enter = tunnelThemeAt(960, seed);
      expect(tunnelThemeAt(1500, seed)).toBe(enter);
      expect(tunnelThemeAt(1990, seed)).toBe(enter);
    }

    // 跨不同随机种子与不同隧道能出现全部 4 种主题，且不同种子会随机洗牌第一条隧道风格
    const firstTunnelBySeed = new Set<TunnelTheme>();
    const allThemes = new Set<TunnelTheme>();
    for (let seed = 1; seed <= 40; seed++) {
      firstTunnelBySeed.add(tunnelThemeAt(1500, seed));
      for (const s of [1500, 6700, 13300, 21300]) {
        allThemes.add(tunnelThemeAt(s, seed));
      }
    }
    expect(firstTunnelBySeed.size).toBe(4);
    expect(allThemes).toEqual(new Set([0, 1, 2, 3]));
  });

  it('高速车流平均速度显著高于 80 km/h（经典与欢乐模式均达标）', () => {
    for (const arcade of [false, true]) {
      let speedSumKmh = 0;
      let count = 0;
      for (const seed of [5, 17, 42, 108]) {
        const rng = new SeededRandom(seed);
        const traffic = new TrafficSystem();
        traffic.reset(rng, arcade);
        traffic.growTo(arcade ? 38 : 34, 0, rng, arcade, 'plain');
        for (let step = 0; step < 180; step++) {
          traffic.step(1 / 60, { s: step * 0.48, x: 5.25, speed: 29 });
        }
        const active = traffic.cars.filter(c => c.direction === 1 && !c.smashed);
        for (const car of active) {
          speedSumKmh += car.speed * 3.6;
          count++;
        }
      }
      const avgKmh = speedSumKmh / count;
      expect(avgKmh, `${arcade ? 'arcade' : 'classic'} average traffic speed`).toBeGreaterThan(85);
      expect(avgKmh, `${arcade ? 'arcade' : 'classic'} average traffic speed reasonable upper bound`).toBeLessThan(125);
    }
  });
});
