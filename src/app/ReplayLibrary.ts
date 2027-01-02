import { FrameRing, type ReplayFrames } from '../core/record/FrameRing';
import { damageTotal, type GameMode, type Result } from '../core/model';
import { EMPTY_POLICE_ALERT } from '../core/enforcement/PoliceEnforcement';
import { isPoseFlipped } from '../core/simulation/StepResolvers';
import type { SimReadonlyState } from '../core/Simulation';
import { biomeAt } from '../core/world/BiomeTimeline';
import { isPlayerVehicle, PLAYER_VEHICLES } from '../core/PlayerVehicles';
import type { PlayerVehicle } from '../core/types';
import {
  garageModel, isFinishForVehicle, paintMaterials, rimStyles, stickerStyles,
  type Finish, type GarageModel, type PaintMaterial, type RimStyle, type StickerStyle,
} from './Garage';
import { validatePlate, type PlateConfig } from '../core/PlateFilter';
import type { VehicleCondition } from './VehicleCare';
import { readClip, writeClip, type ClipWrite } from '../platform/storage/ReplayStorage';

export { readClipInfo, type ClipInfo, type ClipWrite } from '../platform/storage/ReplayStorage';
export const clipVersion = 1;
const limit = 4*1024*1024;

interface ClipMetadata {
  vehicle: PlayerVehicle;
  mode: GameMode;
  finish: Finish;
  rims: RimStyle;
  plate?: PlateConfig;
  paintMaterial?: PaintMaterial;
  sticker?: StickerStyle;
  departure: VehicleCondition;
  result: Result;
  impacts: SimReadonlyState['impacts'];
  arcade: SimReadonlyState['arcade'];
  rampMeters?: number;
  trip: string;
  duration: number;
}

interface SavedClip {
  version:number;
  index:Float64Array;
  values:Float32Array;
  details:string;
}

export interface ClipPlayback extends ClipMetadata {
  ring:FrameRing;
}

export async function saveClip(meta:ClipMetadata, frames:ReplayFrames, expected?:string):Promise<ClipWrite> {
  try {
    const {index,values,combat} = frames;
    // 险情只保留本段的时间标记。物理快照与其它片段不进入跨局存储。
    const result = {...meta.result,incidents:[]};
    const start = index[0]!, end = index[index.length-4]!;
    const impacts = meta.impacts.filter(hit=>hit.lastAt>=start && hit.firstAt<=end);
    const details = JSON.stringify({...meta,result,impacts,combat});
    const bytes = index.byteLength+values.byteLength+new TextEncoder().encode(details).byteLength;
    if (bytes>limit) return {status:'tooLarge'};
    const info = {version:clipVersion,trip:meta.trip,date:Date.now(),duration:meta.duration,bytes};
    const data:SavedClip = {version:clipVersion,index,values,details};
    return await writeClip(garageModel(meta.vehicle),expected,{info,data});
  } catch { return {status:'failed'}; }
}

export function deleteClip(id:GarageModel,trip:string) {
  return writeClip(id,trip);
}

export async function loadClip(id:GarageModel,trip:string):Promise<ClipPlayback> {
  const data = await readClip(id) as SavedClip | undefined;
  if (data?.version!==clipVersion || typeof data.details!=='string' ||
      !(data.index instanceof Float64Array) || !(data.values instanceof Float32Array) ||
      data.index.byteLength+data.values.byteLength+data.details.length>limit) throw Error('Incompatible replay');
  const {combat,...meta} = JSON.parse(data.details) as ClipMetadata & Pick<ReplayFrames,'combat'>;
  if (meta.trip!==trip || !isPlayerVehicle(meta.vehicle) || garageModel(meta.vehicle)!==id ||
      !isFinishForVehicle(id,meta.finish) || !rimStyles.includes(meta.rims) ||
      !meta.departure?.damage || !meta.result?.damage || !Array.isArray(meta.impacts) || !meta.arcade ||
      !['classic','arcade'].includes(meta.mode)) throw Error('Invalid replay');
  const ring = FrameRing.fromFrames({index:data.index,values:data.values,combat});
  const plate = meta.plate && validatePlate(meta.plate).ok ? meta.plate : undefined;
  const paintMaterial = meta.paintMaterial && paintMaterials.includes(meta.paintMaterial) ? meta.paintMaterial : undefined;
  const sticker = meta.sticker && stickerStyles.includes(meta.sticker) ? meta.sticker : undefined;
  return {...meta,plate,paintMaterial,sticker,ring};
}

/** 只从收藏帧产生渲染输入。正式物理世界保持暂停，不能在这里推进、重试或结算。 */
export function clipState(clip:ClipPlayback, time:number):SimReadonlyState {
  const sample = clip.ring.sampleAt(time,PLAYER_VEHICLES[clip.vehicle])!;
  const {pose,originOffsetZ,distanceMeters,damage,cargo,roadHazards,traffic,combat,wrongWayMeters} = sample;
  return {
    vehicle:clip.vehicle,mode:clip.mode,demo:false,practice:false,replay:true,
    pose,prevPose:pose,alpha:1,originOffsetZ,distanceMeters,wrongWayMeters,damage,
    damagePct:damageTotal(damage),flipped:isPoseFlipped(pose),biome:biomeAt(originOffsetZ-pose.position.z),
    cargo,roadHazards,traffic,combat,arcade:clip.arcade,rampMeters:clip.rampMeters,
    simTime:sample.time,realTime:sample.time,timeScale:0,slowRemaining:0,
    snapshotCount:0,snapshotBytes:0,ringBytes:clip.ring.byteLength,
    result:clip.result,incident:clip.result.incident,incidents:[],activeIncidents:[],
    avoidedCount:clip.result.avoidedCount,impacts:clip.impacts,policeAlert:EMPTY_POLICE_ALERT,
    sirenActive:sample.input.sirenActive,lastSmash:null,lastExplosion:null,
  };
}
