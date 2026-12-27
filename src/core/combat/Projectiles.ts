import { vehicleLength, vehicleWidth, type TrafficCar } from '../traffic/TrafficSystem';
import { identifyTarget } from './JudgeLedger';
import type { ItemKind } from './ItemSystem';

export interface Projectile {
  id: number;
  s: number;
  x: number;
  age: number;
  kind: ItemKind;
  hostile: boolean;
  targetId?: number;
}

const missileSpeed = 150;
const missileRange = 150;
const frogSpeed = 115;
const frogRange = 140;
const empRadius = 28;
const empDuration = 0.85;

export function aimNet(cars: readonly TrafficCar[], s: number, x: number) {
  let closest = 80;
  let targetId: number | undefined;
  for (const car of cars) {
    const ds = car.s - s;
    const dx = Math.abs(car.x - x);
    if (ds <= 0 || ds > closest || dx > 1.4 + ds * 0.42 || car.smashed || car.direction < 0 || car.disabledSec) continue;
    const identity = identifyTarget(car);
    if (identity === 'civilian' || identity === 'police') continue;
    const distance = Math.hypot(ds, dx);
    if (distance <= closest) { closest = distance; targetId = car.id; }
  }
  return targetId === undefined ? null : { targetId };
}

export function aimMissile(cars: readonly TrafficCar[], s: number, x: number) {
  let closest = Infinity;
  let target: TrafficCar | undefined;
  for (const car of cars) {
    if (car.smashed || car.s <= s || Math.abs(car.x - x) > vehicleWidth(car) / 2 + 0.65) continue;
    const speed = car.wrongWay || car.reversing ? -car.speed : car.direction * car.speed;
    const eta = (car.s - s - 2.2 - vehicleLength(car) / 2) / (missileSpeed - speed);
    if (eta * missileSpeed <= missileRange && eta < closest) {
      target = car;
      closest = eta;
    }
  }
  return target ? { targetId: target.id } : null;
}

export function fire(
  shots: Projectile[], id: number, kind: ItemKind, s: number, x: number, hostile = false, targetId?: number,
): boolean {
  if (kind === 'juggernaut') return false;
  if (kind === 'grapple-net') {
    if (targetId === undefined || shots.some(p => p.targetId === targetId)) return false;
    shots.push({ id, kind, s, x, age: 0, hostile: false, targetId });
    return true;
  }
  const flies = kind === 'frog' || kind === 'missile';
  if (flies && shots.filter(p => p.kind === 'missile' || p.kind === 'frog').length >= 3) return false;
  if (kind === 'oil-banana' && shots.filter(p => p.kind === kind).length >= 3) return false;
  const offset = kind === 'oil-banana' ? -5 : flies ? 2.2 : 0;
  shots.push({ id, kind, s: s + offset, x, age: 0, hostile });
  return true;
}

/** 相对运动线段与目标包围盒的相交时间，避免高速对穿漏判或数组顺序决定命中。 */
function contactTime(from: number, to: number, halfLength: number): number {
  if (Math.abs(from) <= halfLength) return 0;
  if (from > halfLength && to <= halfLength) return (from - halfLength) / (from - to);
  if (from < -halfLength && to >= -halfLength) return (from + halfLength) / (from - to);
  return Infinity;
}

export function stepProjectiles(
  shots: Projectile[], h: number, cars: readonly TrafficCar[], prevS: number, s: number, x: number,
  hit: (car: TrafficCar, kind: ItemKind) => void,
): boolean {
  let playerHit = false;
  for (let i = shots.length - 1; i >= 0; i--) {
    const p = shots[i]!;
    const first = p.age === 0;
    p.age += h;
    if (p.kind === 'grapple-net') {
      const target = cars.find(c => c.id === p.targetId && !c.smashed);
      if (!target || p.age > 0.85) { shots.splice(i, 1); continue; }
      const ds = target.s - p.s;
      const dx = target.x - p.x;
      const fraction = Math.min(1, 190 * h / Math.max(0.01, Math.hypot(dx, ds)));
      p.x += dx * fraction;
      p.s += ds * fraction;
      if (fraction === 1) {
        hit(target, p.kind);
        shots.splice(i, 1);
      }
      continue;
    }
    if (p.kind === 'oil-banana') {
      // 固定在道路坐标，单次触发。跟车碾过油膜或 8 秒后回收。
      const target = cars.find(car => car.direction > 0 && !car.smashed && car.s < s &&
        Math.abs(car.x - p.x) < 1.5 + vehicleWidth(car) / 2 &&
        contactTime(car.prevS - p.s, car.s - p.s, 1.8 + vehicleLength(car) / 2) <= 1);
      if (target) hit(target, p.kind);
      if (target || p.age >= 8 - 1e-8) shots.splice(i, 1);
      continue;
    }
    if (p.kind === 'emp') {
      if (first) {
        for (const car of cars) {
          if (!car.smashed && Math.hypot(car.s - p.s, car.x - p.x) <= empRadius) hit(car, p.kind);
        }
      }
      if (p.age >= empDuration) shots.splice(i, 1);
      continue;
    }

    const frog = p.kind === 'frog';
    const speed = frog ? frogSpeed : missileSpeed;
    const duration = frog ? frogRange / speed : missileRange / speed;
    const start = p.s;
    p.s += speed * Math.min(h, duration - p.age + h);
    let closest = Infinity;
    let target: TrafficCar | undefined;
    if (p.hostile) {
      if (contactTime(start - prevS, p.s - s, 2.2) <= 1 && Math.abs(x - p.x) < 1.2) {
        playerHit = true;
        shots.splice(i, 1);
        continue;
      }
    } else {
      for (const car of cars) {
        if (car.smashed) continue;
        const t = contactTime(start - car.prevS, p.s - car.s, vehicleLength(car) / 2);
        if (t >= closest) continue;
        const dx = car.prevX + (car.x - car.prevX) * t - p.x;
        if (Math.abs(dx) > vehicleWidth(car) / 2 + (frog ? 1.45 : 0.65)) continue;
        closest = t;
        target = car;
      }
      if (target) hit(target, p.kind);
    }
    if (target || p.age >= duration - 1e-8) shots.splice(i, 1);
  }
  return playerHit;
}
