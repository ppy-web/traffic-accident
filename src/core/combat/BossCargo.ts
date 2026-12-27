import type { TrafficCar } from '../traffic/TrafficSystem';
import { getForwardLaneCenterX as center } from '../world/HighwayConfig';

export interface BossCargo {
  kind: 'frog' | 'crate';
  s: number;
  x: number;
  vx: number;
  speed: number;
  age: number;
}

/** 后门向两边抛货，保留至少一条完整车道。纵向衰减模拟落地后的摩擦。 */
export function dropCargo(car: TrafficCar): BossCargo[] {
  return [-1, 0, 1].map((side, i) => ({
    kind: side ? 'frog' : 'crate',
    s: car.s - 7.4 - 1.65 * i,
    x: car.x + side * .53,
    vx: side * 2.65,
    speed: Math.min(21, car.speed * .55),
    age: 0,
  }));
}

export function cargoHeight(drop: BossCargo): number {
  const t = drop.age;
  if (t < .6) return 2.35 - 5 * t * t;
  const u = t - .6;
  return .55 + (drop.kind === 'frog' ? 1.32 : .33) * Math.abs(Math.sin(u * 5.6)) * Math.exp(-u * .91);
}

export function advanceCargo(drops: BossCargo[], h: number, prevS: number, s: number, x: number): boolean {
  let hit = false;
  for (let i = drops.length - 1; i >= 0; i--) {
    const d = drops[i]!;
    const gap = d.s - prevS;
    d.age += h;
    d.s += d.speed * h;
    d.x = Math.max(center(0) - .7, Math.min(center(2) + .7, d.x + d.vx * h));
    d.speed = Math.max(0, d.speed - h * (d.age < .6 ? 1.8 : 18));
    d.vx *= Math.exp(-h * 1.6);
    const next = d.s - s;
    if (Math.min(next, gap) <= 2.7 && Math.max(next, gap) >= -2.7 &&
        Math.abs(d.x - x) < 1.39 && cargoHeight(d) < 1.85) {
      hit = true;
      drops.splice(i, 1);
    } else if (d.age > 4 || next < -15) drops.splice(i, 1);
  }
  return hit;
}
