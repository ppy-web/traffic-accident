import type { VehiclePose, VehicleSpec } from '../types';

/** 仅由物理步积累。结算、读档和练习各自持有副本，播放录像不会改变经历。 */
export interface DrivingHighlights {
  /** 从后向前越过同向车中心的次数。旧快照没有此字段。 */
  overtakes?: number;
  travelledMeters: number;
  reverseMeters: number;
  reverseWrongWayMeters: number;
  longestWrongWay: number;
  returnedToLane: boolean;
  reversing: boolean;
  brakeFailed: boolean;
  metersWithoutBrakes: number;
  swaySeconds: number;
  recovery: 'none' | 'sideways' | 'backingOut' | 'recovered';
  peakKmh: number;
}

export function emptyHighlights(): DrivingHighlights {
  return {
    travelledMeters: 0, reverseMeters: 0, reverseWrongWayMeters: 0, longestWrongWay: 0, returnedToLane: false,
    reversing: false, brakeFailed: false,
    metersWithoutBrakes: 0, swaySeconds: 0, recovery: 'none', peakKmh: 0, overtakes: 0,
  };
}

export function recordHighlights(stats: DrivingHighlights, spec: VehicleSpec, prev: VehiclePose,
  pose: VehiclePose, dt: number, wrongWayMeters: number, collided: boolean): void {
  stats.peakKmh = Math.max(stats.peakKmh, Math.round(pose.speedKmh));
  stats.longestWrongWay = Math.max(stats.longestWrongWay, wrongWayMeters);
  stats.returnedToLane = stats.longestWrongWay > 0 && wrongWayMeters === 0;
  stats.reversing = !!pose.reversing;
  // 采用换原点前的真实轮迹位移，避免用瞬时速度积分导致长距离倒车读数偏小。
  const deltaZ = pose.position.z - prev.position.z;
  const meters = Math.hypot(pose.position.x - prev.position.x, deltaZ);
  stats.travelledMeters += meters;
  if (!wrongWayMeters) stats.reverseWrongWayMeters = 0;
  if (pose.reversing && pose.forwardSpeedMs < 0) {
    stats.reverseMeters += meters;
    stats.reverseWrongWayMeters += Math.max(0, deltaZ);
  }
  if (pose.brakeFailed) {
    stats.brakeFailed = true;
    stats.metersWithoutBrakes += meters;
  }
  if (spec.swayAboveKmh && pose.speedKmh > spec.swayAboveKmh + .0001) stats.swaySeconds += dt;

  // 撞击后车头偏转、倒出、回正并重新加速三步齐全才算脱困。
  const { x, y } = pose.rotation;
  const heading = 1 - 2 * (x * x + y * y);
  if (stats.recovery === 'none' && collided && heading < .24) stats.recovery = 'sideways';
  if (stats.recovery === 'sideways' && pose.reversing && pose.forwardSpeedMs < -.7) stats.recovery = 'backingOut';
  if (stats.recovery === 'backingOut' && heading > .8 && !pose.reversing && -pose.linearVelocity.z > 4) {
    stats.recovery = 'recovered';
  }
}
