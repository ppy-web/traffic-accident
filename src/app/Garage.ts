import type { PlayerVehicle } from '../core/types';
import type { Result } from '../core/model';
import { isPlayerVehicle } from '../core/PlayerVehicles';

export const finishes = {
  original: '', pearl: '#e4edf2', graphite: '#252c38', cobalt: '#1466df',
  jade: '#068c7d', amber: '#ffad19', ruby: '#d91b35', police: '',
};
export type Finish = keyof typeof finishes;
export type GarageModel = Exclude<PlayerVehicle, 'police'>;
export type Paints = Partial<Record<GarageModel, Finish>>;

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
        if (paint !== 'police' || id === 'sedan-v1') paints[id] = paint as Finish;
      }
    }
  } catch { /* 无存储或旧数据损坏时使用原厂色。 */ }
  return paints;
}

export function savePaints(paints: Paints): void {
  try { localStorage.setItem(key, JSON.stringify(paints)); } catch { /* 保留本次会话的颜色。 */ }
}
