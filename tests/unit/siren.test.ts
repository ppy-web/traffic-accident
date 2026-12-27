import { describe, expect, it } from 'vitest';
import { TrafficSystem, type TrafficCar } from '../../src/core/traffic/TrafficSystem';
import { getForwardLaneCenterX as center } from '../../src/core/world/HighwayConfig';
import { SeededRandom } from '../../src/core/rng/SeededRandom';

function ordinary(lane: 0 | 1 | 2, id = 10): TrafficCar {
  return {
    id, lane, direction: 1, x: center(lane), prevX: center(lane), s: 70, prevS: 70,
    cruise: 25, speed: 25, kind: 'sedan', yaw: 0, braking: false, cooldown: 4,
  };
}
const player = { s: 0, x: center(1), speed: 30, sirenActive: true };
describe('警笛让道', () => {
  it('仅守法车让道，先检查目标道前后间距，关闭后停止打灯', () => {
    const traffic = new TrafficSystem();
    const a = ordinary(1);
    const b = ordinary(0, 11);
    traffic.cars.push(a, b);
    traffic.step(1 / 60, player);
    expect(a.lane).toBe(2);
    expect(a.indicator).toBe(1);
    expect(a.x).toBeGreaterThan(player.x);
    expect(b.x).toBeLessThan(center(0));
    traffic.step(1 / 60, { ...player, sirenActive: false });
    expect(a.indicator).toBeUndefined();
    const target = { ...ordinary(1), bounty: 2000 as const };
    traffic.cars.splice(0, 2, target);
    traffic.step(1 / 60, player);
    expect(target.indicator).toBeUndefined();
    expect(target.lane).toBe(1);
  });

  it('64 个固定种子下车流保持前进，不使通缉车、反向车辆或巡逻车让道', () => {
    for (let seed = 1; seed <= 64; seed++) {
      const traffic = new TrafficSystem();
      traffic.reset(new SeededRandom(seed), true);
      for (let i = 0; i < 180; i++) {
        traffic.step(1 / 60, { ...player, s: i / 2 });
        for (const car of traffic.cars) {
          if (car.indicator && (car.rogue || car.direction < 0 || car.kind === 'police')) throw Error('invalid yield ' + seed);
          if (!Number.isFinite(car.x) || car.speed < 0) throw Error('invalid pose ' + seed);
        }
      }
      expect(traffic.cars.some(c => c.speed > 10 && c.direction > 0)).toBe(true);
    }
  });
});
