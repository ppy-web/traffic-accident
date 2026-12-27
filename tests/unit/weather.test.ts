import { describe, expect, it } from 'vitest';
import { weatherAt } from '../../src/core/world/WeatherTimeline';

describe('里程天气', () => {
  it('出口之后才切换，夜雨时降低 12% 抓地力，进入极光后恢复', () => {
    expect(weatherAt(10000)).toEqual({ dusk: 0, night: 0, rain: 0, aurora: 0, grip: 1 });
    expect(weatherAt(15000).dusk).toBe(1);
    expect(weatherAt(20200)).toMatchObject({ dusk: .5, night: .5, rain: .5, grip: .94 });
    expect(weatherAt(30000).grip).toBe(.88);
    expect(weatherAt(30200)).toMatchObject({ aurora: .5, rain: .5, grip: .94 });
    expect(weatherAt(81000)).toMatchObject({ night: 1, rain: 0, aurora: 1, grip: 1 });
  });
  it('每个边界连续平滑，跳转后不残留前一帧的雨量', () => {
    for (const boundary of [10000, 20000, 30000]) {
      for (let i = 0; i <= 400; i++) {
        const a = weatherAt(boundary + i), b = weatherAt(boundary + i - 1);
        expect(Math.abs(a.rain - b.rain)).toBeLessThan(.004);
        expect(a.dusk + a.night).toBeLessThanOrEqual(1);
      }
    }
    expect(weatherAt(20000).grip).toBe(1);
  });
});
