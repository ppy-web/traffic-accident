import type { Result } from '../core/model';
import type { GarageModel, StickerStyle } from './Garage';

export interface VehicleStats {
  trips: number;
  meters: number;
  cleanMeters: number;
  peakKmh: number;
  overtakes: number;
  collisions: number;
  bestJudge: number;
  bestClassic: number;
  dailyFinishes: number;
  captures: number;
  favorite: boolean;
}

export interface VehicleJournal {
  cars: Partial<Record<GarageModel,VehicleStats>>;
  lastTrip?: string;
  temporary?: boolean;
}

const storageKey = 'hj_vehicle_journal_v1';
const defaults = (): VehicleStats => ({
  trips:0, meters:0, cleanMeters:0, peakKmh:0, overtakes:0, collisions:0,
  bestJudge:0, bestClassic:0, dailyFinishes:0, captures:0, favorite:false,
});
const number = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;

export function loadJournal(): VehicleJournal {
  const journal: VehicleJournal = {cars:{}};
  try {
    const json = JSON.parse(localStorage.getItem(storageKey) ?? '{}');
    if (typeof json?.lastTrip === 'string') journal.lastTrip = json.lastTrip;
    for (const id of ['sedan-v1','su7','v800','heavy-truck'] as const) {
      const source = json?.cars?.[id];
      if (!source) continue;
      const stats = defaults();
      for (const key of Object.keys(stats) as (keyof VehicleStats)[]) {
        if (key !== 'favorite') stats[key] = number(source[key]);
      }
      stats.favorite = source.favorite === true;
      journal.cars[id] = stats;
    }
  } catch { /* 不可读的旧数据不影响车辆选择。 */ }
  return journal;
}

function save(journal: VehicleJournal, id: GarageModel, stats: VehicleStats): VehicleJournal {
  const next = {lastTrip:journal.lastTrip,cars:{...journal.cars,[id]:stats}};
  try {
    localStorage.setItem(storageKey,JSON.stringify(next));
    return next;
  } catch { return {...next,temporary:true}; }
}

export function favorite(journal: VehicleJournal, id: GarageModel): VehicleJournal {
  const stats = journal.cars[id] ?? defaults();
  return save(journal,id,{...stats,favorite:!stats.favorite});
}

/** 仅从正式结算入口调用。整局无碰撞才计入安全里程，快修不会抹掉碰撞。 */
export function completeTrip(journal: VehicleJournal, id: GarageModel, trip: string, result: Result, daily: boolean) {
  if (!trip || journal.lastTrip === trip || result.score === null) return journal;
  const prev = journal.cars[id] ?? defaults();
  const meters = number(result.distanceMeters);
  return save({...journal,lastTrip:trip},id,{
    ...prev, trips:prev.trips+1, meters:prev.meters+meters,
    cleanMeters:prev.cleanMeters+(result.collisionCount === 0 ? meters : 0),
    peakKmh:Math.max(prev.peakKmh,number(result.highlights?.peakKmh),number(result.topSpeedKmh)),
    overtakes:prev.overtakes+number(result.highlights?.overtakes),
    collisions:prev.collisions+number(result.collisionCount),
    bestJudge:Math.max(prev.bestJudge,number(result.judgeScore)),
    bestClassic:Math.max(prev.bestClassic,result.gameMode === 'arcade' ? 0 : result.score),
    dailyFinishes:prev.dailyFinishes+Number(daily),
    captures:prev.captures+number(result.captureCount),
  });
}

export function vehicleProgress(journal: VehicleJournal, id: GarageModel) {
  const stats = journal.cars[id] ?? defaults();
  const [value,goal] = ({
    'sedan-v1':[stats.captures,3],
    su7:[stats.peakKmh,250],
    v800:[stats.cleanMeters/1000,5],
    'heavy-truck':[stats.overtakes,20],
  } as const)[id];
  const rewards = [
    {finish:'reward_coast', label:'rewardDistance', value:stats.meters/1000, goal:10},
    {finish:'reward_sunset', label:'rewardGoal_'+id, value, goal},
    {finish:'reward_aurora', label:'rewardDaily', value:stats.dailyFinishes, goal:1},
  ] as const;
  return {stats,rewards};
}

/** 贴纸按车辆档案成就解锁：赛道条纹默认开放，其余随驾驶经历解锁。 */
export function stickerUnlocked(journal: VehicleJournal, id: GarageModel, style: StickerStyle): boolean {
  if (style === 'none' || style === 'stripe') return true;
  const stats = journal.cars[id] ?? defaults();
  if (style === 'frog') return stats.trips >= 1 || stats.meters >= 1000;
  if (style === 'judge') return stats.meters >= 5000 || stats.dailyFinishes >= 1;
  return stats.overtakes >= 5;
}
