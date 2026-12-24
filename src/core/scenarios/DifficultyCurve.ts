import { stageAt } from '../world/StageTimeline';

/** 第二段起提高车流密度，保留 44 个录像槽中的 1 个自车槽。 */
export function difficultyAt(completed: number, distanceMeters = 0) {
  const level = Math.min(7, Math.max(0, Math.floor(completed)));
  const extra = stageAt(distanceMeters) >= 2 ? 2 : 0;
  return { level, cars: 24 + level * 2 + extra, minGapSec: 13 - level };
}
