/** 只随已完成的正式险情升级。画质、帧率与播放速度均不参与。 */
export function difficultyAt(completed: number) {
  const level = Math.min(7, Math.max(0, Math.floor(completed)));
  return { level, cars: 24 + level * 2, minGapSec: 13 - level };
}
