import type { PlayerVehicle } from '../types';

export interface DailyChallenge {
  day: string;
  seed: number;
  vehicle: PlayerVehicle;
}

// 固定轮换表，避免新增车型或配置重排改变同一日期的选择。
const rotation: readonly PlayerVehicle[] = ['sedan-v1', 'minivan', 'police', 'heavy-truck', 'su7', 'v800'];

/** 本地自然日由平台传入。仅用 UTC 换算日序，跨时区或夏令时，同一个日历日参数不变。 */
export function dailyChallenge(day: string): DailyChallenge {
  const year = Number(day.slice(0, 4)), month = Number(day.slice(4, 6)), date = Number(day.slice(6));
  const ordinal = Date.UTC(year, month - 1, date) / 86_400_000;
  const vehicle = rotation[((ordinal % rotation.length) + rotation.length) % rotation.length]!;
  return { day, seed: Number(day), vehicle };
}
