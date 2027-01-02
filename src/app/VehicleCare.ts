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
export const damageSides = ['front', 'rear', 'left', 'right'] as const;
export type DamageSide = typeof damageSides[number];
const regions = damageSides;
const key = 'hj_vehicle_care_v1';
const scarKey = 'hj_scars_v1';

/** 玩家主动留作纪念的战痕外观（上限 45，保留划痕和轻度磨损但不影响物理与计分）。 */
export type VehicleScars = Partial<Record<DamageSide, number>>;
export type FleetScars = Partial<Record<GarageModel, VehicleScars>>;
const SCAR_CAP = 45;

export function loadScars(): FleetScars {
  const scars: FleetScars = {};
  try {
    const saved = JSON.parse(localStorage.getItem(scarKey) ?? '{}');
    for (const id of Object.keys(saved)) {
      if (!isPlayerVehicle(id) || id === 'police') continue;
      const src = saved[id];
      if (!src || typeof src !== 'object') continue;
      const entry: VehicleScars = {};
      let any = false;
      for (const side of regions) {
        const val = bounded(src[side], SCAR_CAP);
        if (val > 0) {
          entry[side] = val;
          any = true;
        }
      }
      if (any) scars[id] = entry;
    }
  } catch { /* 无有效战痕存档时保持无战痕。 */ }
  return scars;
}

export function saveScars(scars: FleetScars): FleetScars {
  try { localStorage.setItem(scarKey, JSON.stringify(scars)); } catch { /* 保留本次会话战痕。 */ }
  return scars;
}

export function toggleSideScar(
  current: VehicleCondition,
  existing: VehicleScars | undefined,
  side: DamageSide,
): VehicleScars {
  const next: VehicleScars = { ...existing };
  if ((next[side] ?? 0) > 0) {
    delete next[side];
  } else if (current.damage[side] > 0) {
    next[side] = Math.min(SCAR_CAP, Math.max(14, Math.round(current.damage[side])));
  }
  return next;
}

export function applyScars(
  condition: VehicleCondition,
  scars?: VehicleScars,
  out = cleanCar(),
): VehicleCondition {
  for (const side of regions) {
    out.damage[side] = Math.max(condition.damage[side], scars?.[side] ?? 0);
  }
  out.dirt = condition.dirt;
  return out;
}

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
