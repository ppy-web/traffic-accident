import { describe, expect, it } from 'vitest';
import { SimClock } from '../../src/core/SimClock';

describe('SimClock 固定步长与慢动作时钟', () => {
  it('按 1/60s 固定步长推进，与渲染帧率解耦', () => {
    const clock = new SimClock();
    let steps = 0;

    // 模拟手机 30 FPS（每帧约 33.33ms）连续 30 帧 = 1 秒
    for (let i = 0; i < 30; i++) {
      clock.advance(1 / 30, () => {
        steps++;
      });
    }

    expect(steps).toBe(60);
    expect(clock.simTime).toBeCloseTo(1.0, 5);
  });

  it('暂停时 timeScale = 0 不推进 simTime，但仍记录 realTime', () => {
    const clock = new SimClock();
    let steps = 0;
    clock.timeScale = 0;
    clock.advance(0.5, () => {
      steps++;
    });

    expect(steps).toBe(0);
    expect(clock.simTime).toBe(0);
    expect(clock.realTime).toBeCloseTo(0.5, 5);
  });

  it('慢动作按倍率同步缩放模拟时间', () => {
    const clock = new SimClock();
    clock.timeScale = 0.35;
    let steps = 0;
    for (let i = 0; i < 60; i++) {
      clock.advance(1 / 60, () => {
        steps++;
      });
    }

    expect(steps).toBe(21);
    expect(clock.simTime).toBeCloseTo(21 / 60, 4);
  });
});
