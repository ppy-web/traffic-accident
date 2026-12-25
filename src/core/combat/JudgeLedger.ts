import type { Incident } from '../model';
import { vehicleKind, type TrafficCar } from '../traffic/TrafficSystem';
import { VEHICLE_KIND_SPECS } from '../traffic/VehicleKinds';

export type TargetIdentity = 'police' | 'wanted' | 'intruder' | 'rogue' | 'civilian';

/** 锁定预警与实际命中共用同一套优先级，警车绝不因临时路况变成可得分目标。 */
export function identifyTarget(car: TrafficCar, incidents: readonly Incident[] = []): TargetIdentity {
  if (car.kind === 'police') return 'police';
  if (car.bounty) return 'wanted';
  if (VEHICLE_KIND_SPECS[vehicleKind(car)].innateRogue) return 'intruder';
  if (car.rogue || car.wrongWay || car.reversing || car.blockade ||
      incidents.some(i => i.outcome === 'active' && (i.targetId === car.id || i.targetIds?.includes(car.id)))) {
    return 'rogue';
  }
  return 'civilian';
}

export function enforcementReward(car: TrafficCar, collision: boolean, frog: boolean) {
  const spec = VEHICLE_KIND_SPECS[vehicleKind(car)];
  const [key, base] = car.wrongWay ? ['bonusWrongWay', 500] as const
    : car.reversing ? ['bonusReversing', 400] as const
    : car.blockade ? ['bonusBlockade', 380] as const
    : car.kind === 'police' ? ['bonusStrike', 300] as const
    : !spec.innateRogue && !car.rogue ? ['bonusStrike', 240] as const
    : [spec.smashKey, spec.smashBonus] as const;
  return {
    key: frog ? 'bonusMilkFrog' : key,
    points: base * (collision ? 1.2 : 1) + (frog ? 100 : 0),
  };
}

export function captureReward(bounty: number, damage: number, elapsed: number): number {
  return bounty * (1 + (damage <= 0 ? 0.5 : 0) + (elapsed <= 30 ? 0.3 : 0));
}
