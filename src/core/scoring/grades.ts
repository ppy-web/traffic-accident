import type { Grade } from '../model';

/**
 * 按显示整数分判定字母等级（对应 plan.md §6.2 & T11）：
 * 95–100 S · 85–94 A · 70–84 B · 55–69 C · 0–54 D
 */
export function scoreToGrade(score: number): Grade {
  const s = Math.round(score);
  if (s >= 95) return 'S';
  if (s >= 85) return 'A';
  if (s >= 70) return 'B';
  if (s >= 55) return 'C';
  return 'D';
}
