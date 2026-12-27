import { TOTAL_ROAD_WIDTH } from './HighwayConfig';

export const PIT_HALF = 90;
export const PIT_SERVICE_HALF = 40;
export const PIT_WIDTH = 5.4;
export const PIT_CENTER_X = TOTAL_ROAD_WIDTH / 2 + PIT_WIDTH / 2;
export const PIT_LIMIT = 120;

export interface PitStop {
  center: number;
  elapsed: number;
  servicedAt?: number;
}

export function nearestPit(meters: number): number {
  return 5000 + 10000 * Math.max(0, Math.floor(meters / 10000));
}

/** 同一座快修站只结算一次。以顺行里程定位，停车、倒退、超速、出线都会打断读条。 */
export function serviceStep(pit: PitStop, meters: number, x: number, speed: number, delta: number, h: number, time: number): boolean {
  if (pit.servicedAt !== undefined) return false;
  const eligible = Math.abs(meters - pit.center) <= PIT_SERVICE_HALF && Math.abs(x - PIT_CENTER_X) <= 1.85 &&
    delta > 0 && speed <= PIT_LIMIT;
  pit.elapsed = eligible ? Math.min(1, pit.elapsed + h) : 0;
  if (pit.elapsed < 1 - 1e-8) return false;
  pit.servicedAt = time;
  return true;
}
