import { ARCADE_DAMAGE_LIMIT, damageTotal, emptyDamage, type Damage } from '../core/model';
import { isPlayerVehicle } from '../core/PlayerVehicles';
import type { Finish, GarageModel } from './Garage';

/** 跨局外观。物理、积分和战绩只读本局的 Damage。 */
export interface VehicleCondition {
  damage: Damage;
  dirt: number;
}
export type Fleet = Partial<Record<GarageModel, VehicleCondition>>;
export const cleanCar = (): VehicleCondition => ({ damage: emptyDamage(), dirt: 0 });
export const damagePercent = (condition: VehicleCondition): number => Math.ceil(damageTotal(condition.damage));
const regions = ['front', 'rear', 'left', 'right'] as const;
const key = 'hj_vehicle_care_v1';

function bounded(v: unknown, limit = 100): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(limit, v)) : 0;
}

export function loadFleet(): Fleet {
  const fleet: Fleet = {};
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
    for (const id of Object.keys(saved)) {
      if (!isPlayerVehicle(id) || id === 'police') continue;
      const item = saved[id];
      const damage = emptyDamage();
      for (const side of regions) damage[side] = bounded(item?.damage?.[side], ARCADE_DAMAGE_LIMIT);
      fleet[id] = { damage, dirt: bounded(item?.dirt) };
    }
  } catch { /* 无读档时车辆保持出厂状态。 */ }
  return fleet;
}

export function saveCondition(fleet: Fleet, id: GarageModel, value: VehicleCondition): Fleet {
  const next = { ...fleet, [id]: value };
  try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* 仅保留本次会话。 */ }
  return next;
}

// 从发车时的快照计算，回放、精彩镜头及重复渲染都不会重复累计。
export function roadCondition(base: VehicleCondition, damage: Damage, meters: number,
  out = cleanCar()): VehicleCondition {
  for (const side of regions) out.damage[side] = bounded(base.damage[side] + damage[side], ARCADE_DAMAGE_LIMIT);
  out.dirt = bounded(base.dirt + Math.max(0, meters) / 40 + damageTotal(damage) * .28);
  return out;
}

export type Service = 'repair' | 'wash';
export type GarageCue = Service | 'step' | 'paint' | 'depart' | 'arrive' | 'latch' | 'horn' | import('./FrogPoke').FrogPoke;
export interface GarageJob {
  kind: Service | 'paint';
  started: number;
  from: Finish;
  duration: number;
}

// Blender 工程为 24 fps，声效与出手、收手共用此时间轴。
export const jobFrames = { paint: 51, repair: 62, wash: 74 } as const;
export function jobProgress(job: GarageJob, now: number): number {
  return Math.min(1, Math.max(0, (now - job.started) / job.duration));
}

export function serviceCar(current: VehicleCondition, kind: Service, progress = 1,
  out = cleanCar()): VehicleCondition {
  const remaining = 1 - Math.max(0, Math.min(1, progress));
  for (const side of regions) out.damage[side] = current.damage[side] * (kind === 'repair' ? remaining : 1);
  out.dirt = current.dirt * (kind === 'wash' ? remaining : 1);
  return out;
}
