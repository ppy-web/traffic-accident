import type { PlayerVehicle } from '../core/types';
import type { Result } from '../core/model';
import { isPlayerVehicle } from '../core/PlayerVehicles';

export const finishes = {
  original: '', pearl: '#e4edf2', graphite: '#252c38', cobalt: '#1466df',
  jade: '#068c7d', amber: '#ffad19', ruby: '#d91b35', police: '',
  v800_dawn: '#c5a670', v800_silver_red: '#5e1524', v800_ink_white: '#353b45',
  v800_azure: '#79a8b0', v800_starry_black: '#161a21',
};
export type Finish = keyof typeof finishes;
export const finishAccents: Partial<Record<Finish, string>> = {
  v800_dawn: '#171a20',
  v800_silver_red: '#d8dfe8',
  v800_ink_white: '#e6ebf0',
  v800_azure: '#e8efec',
  v800_starry_black: '#161a21',
};
export const V800_ORIGINAL_SWATCH = { top: '#dfd4c3', bottom: '#4b3527' } as const;

const COMMON_FINISHES: readonly Finish[] = [
  'original', 'pearl', 'graphite', 'cobalt', 'jade', 'amber', 'ruby',
];
const SEDAN_FINISHES: readonly Finish[] = [...COMMON_FINISHES, 'police'];
const V800_FINISHES: readonly Finish[] = [
  'original', 'v800_dawn', 'v800_silver_red', 'v800_ink_white', 'v800_azure', 'v800_starry_black',
];

export type GarageModel = Exclude<PlayerVehicle, 'police'>;
export type Paints = Partial<Record<GarageModel, Finish>>;

export function vehicleFinishes(model: GarageModel): readonly Finish[] {
  if (model === 'sedan-v1') return SEDAN_FINISHES;
  if (model === 'v800') return V800_FINISHES;
  return COMMON_FINISHES;
}

export function isFinishForVehicle(model: GarageModel, finish: Finish): boolean {
  return vehicleFinishes(model).includes(finish);
}

export function finishColors(finish: Finish): { body: string; accent: string } {
  return { body: finishes[finish], accent: finishAccents[finish] ?? '' };
}

// 选车和保存按车身归类。警用涂装沿用原驾驶配置，保持日赛、回放和历史纪录兼容。
export function garageModel(id: PlayerVehicle): GarageModel {
  return id === 'police' ? 'sedan-v1' : id;
}

export function drivingProfile(model: GarageModel, finish?: Finish): PlayerVehicle {
  return model === 'sedan-v1' && finish === 'police' ? 'police' : model;
}

export interface GaragePreview {
  vehicle: GarageModel;
  finish: Finish;
  lamps: 'off' | 'running' | 'full';
  special: boolean;
}

export function hasShowroom(result: Result): boolean {
  return result.score !== null || ['exit','severe','scrap'].includes(result.reason);
}

const key = 'hj_paints_v1';
export function loadPaints(): Paints {
  const paints: Paints = {};
  try {
    for (const [id, paint] of Object.entries(JSON.parse(localStorage.getItem(key) ?? '{}'))) {
      if (isPlayerVehicle(id) && id !== 'police' && typeof paint === 'string' && Object.hasOwn(finishes, paint)) {
        if (isFinishForVehicle(id, paint as Finish)) paints[id] = paint as Finish;
      }
    }
  } catch { /* 无存储或旧数据损坏时使用原厂色。 */ }
  return paints;
}

export function savePaints(paints: Paints): void {
  try { localStorage.setItem(key, JSON.stringify(paints)); } catch { /* 保留本次会话的颜色。 */ }
}
