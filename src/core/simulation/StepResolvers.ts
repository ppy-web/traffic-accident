import type { DamageModel } from '../damage/DamageModel';
import type { PhysicsAdapter } from '../physics/PhysicsAdapter';
import type { SeededRandom } from '../rng/SeededRandom';
import type { ArcadeRewards } from '../scoring/ArcadeRewards';
import type { SmashCue } from '../Simulation';
import { vehicleKind, vehicleLength, vehicleWidth, type TrafficCar, type TrafficSystem } from '../traffic/TrafficSystem';
import { VEHICLE_KIND_SPECS } from '../traffic/VehicleKinds';
import type { CargoPose, ControlInput, RoadHazard, VehiclePose, VehicleSpec } from '../types';
import { getForwardLaneCenterX } from '../world/HighwayConfig';

/** 根据四元数判断车辆是否严重侧翻/四轮朝天（局部 +Y 轴的世界上分量 < 0.55，约倾斜 56° 以上）或异常离地 */
export function isPoseFlipped(pose: VehiclePose): boolean {
  const { x, z } = pose.rotation;
  const upY = 1 - 2 * (x * x + z * z);
  return upY < 0.55 || pose.position.y < -0.5 || pose.position.y > 4.5;
}

/** 优先在 3 条正向行车道（避开应急车道巡逻警车）中寻找安全复位位置 */
export function findSafeRecoverySpot(
  cars: readonly TrafficCar[],
  cargo: CargoPose | null,
  spec: VehicleSpec,
  currentX: number,
  playerS: number,
): { x: number; s: number } {
  const myHalfW = spec.chassisSize.width * 0.5;
  const myHalfL = spec.chassisSize.length * 0.5;
  const lanes: (0 | 1 | 2)[] = [0, 1, 2];

  const clearanceAt = (x: number, s: number): number => {
    let minGap = Infinity;
    for (const car of cars) {
      if (car.smashed || car.direction < 0) continue;
      if (Math.abs(car.x - x) < vehicleWidth(car) * 0.5 + myHalfW + 0.7) {
        const gap = Math.abs(car.s - s) - (vehicleLength(car) * 0.5 + myHalfL);
        if (gap < minGap) minGap = gap;
      }
    }
    if (cargo && Math.abs(cargo.x - x) < 0.65 + myHalfW + 0.6) {
      const gap = Math.abs(cargo.s - s) - (0.65 + myHalfL);
      if (gap < minGap) minGap = gap;
    }
    return minGap;
  };

  const candidates = lanes.map((lane) => {
    const x = getForwardLaneCenterX(lane);
    return { x, clearance: clearanceAt(x, playerS), dist: Math.abs(x - currentX) };
  });
  const comfortable = candidates.filter((c) => c.clearance >= 10).sort((a, b) => a.dist - b.dist);
  if (comfortable.length > 0) {
    return { x: comfortable[0]!.x, s: playerS };
  }

  candidates.sort((a, b) => b.clearance - a.clearance || a.dist - b.dist);
  let bestX = candidates[0]!.x;
  let bestS = playerS;
  let bestClearance = candidates[0]!.clearance;

  // 若三条车道同纵向断面都被近距离占满，优先小幅后退避开直接重叠（不前移刷里程）
  if (bestClearance < 3) {
    for (const offset of [-4, -8, -12, -16, 4]) {
      const s = playerS + offset;
      for (const lane of lanes) {
        const x = getForwardLaneCenterX(lane);
        const gap = clearanceAt(x, s);
        if (gap > bestClearance) {
          bestClearance = gap;
          bestX = x;
          bestS = s;
        }
      }
      if (bestClearance >= 8) break;
    }
  }

  return { x: bestX, s: bestS };
}

/** D / K 路面障碍物碾压判定：压中钉子触发延时爆胎，压中香蕉皮/积水/积雪触发明显侧滑失控 */
export function resolveRoadHazardStrikes(
  roadHazards: readonly RoadHazard[],
  spec: VehicleSpec,
  playerS: number,
  steppedPose: VehiclePose,
  steppedPlayerS: number,
  input: ControlInput,
  rng: SeededRandom,
  physics: PhysicsAdapter,
): boolean {
  if (!roadHazards.length) return false;
  let exact = false;
  const sMin = Math.min(playerS, steppedPlayerS) - spec.chassisSize.length * 0.45;
  const sMax = Math.max(playerS, steppedPlayerS) + spec.chassisSize.length * 0.45;
  const px = steppedPose.position.x;
  const halfCarW = spec.chassisSize.width * 0.46;
  for (const hz of roadHazards) {
    if (hz.triggered) continue;
    const halfL = hz.length * 0.5;
    const halfW = hz.width * 0.5 + halfCarW;
    if (hz.s + halfL >= sMin && hz.s - halfL <= sMax && Math.abs(hz.x - px) <= halfW) {
      hz.triggered = true;
      if (hz.kind === 'nails') {
        const side: -1 | 1 = rng.next() < 0.5 ? -1 : 1;
        physics.triggerNailPuncture(side, 2.2);
      } else {
        const dir: -1 | 1 = Math.abs(input.steer) > 0.1
          ? (input.steer < 0 ? 1 : -1)
          : (rng.next() < 0.5 ? -1 : 1);
        physics.triggerSkid(hz.kind, dir, hz.kind === 'banana' ? 2.6 : 3.0);
      }
      exact = true;
    }
  }
  return exact;
}

export interface RogueSmashResult {
  exact: boolean;
  smashSeq: number;
  ram?: SmashCue;
  lastSmash: SmashCue | null;
  lastExplosion: SmashCue | null;
}

/** 街机模式“正义执行”撞飞与空中延时爆炸判定（严格保持随机数调用顺序以保证确定性） */
export function resolveArcadeRogueSmashes(
  traffic: TrafficSystem,
  damageModel: DamageModel,
  arcadeRewards: ArcadeRewards,
  rng: SeededRandom,
  spec: VehicleSpec,
  playerS: number,
  steppedPose: VehiclePose,
  steppedPlayerS: number,
  rearTruckId: number | undefined,
  simTime: number,
  smashSeq: number,
  lastSmash: SmashCue | null,
  lastExplosion: SmashCue | null,
  shield = false,
): RogueSmashResult {
  let exact = false;
  let seq = smashSeq;
  let ram: SmashCue | undefined;
  let smash = lastSmash;
  let explosion = lastExplosion;

  const sMin = Math.min(playerS, steppedPlayerS) - spec.chassisSize.length * 0.5;
  const sMax = Math.max(playerS, steppedPlayerS) + spec.chassisSize.length * 0.5;
  const px = steppedPose.position.x;
  for (const car of traffic.cars) {
    if (car.direction < 0 || car.kind === 'police' || car.bounty || car.smashed) continue;
    if (!shield && (!car.rogue || car.id === rearTruckId)) continue;
    const halfL = vehicleLength(car) * 0.5 + 0.15;
    const halfW = vehicleWidth(car) * 0.5 + spec.chassisSize.width * 0.5 + 0.08;
    if (car.s + halfL >= sMin && car.s - halfL <= sMax && Math.abs(car.x - px) <= halfW) {
      const targetSpec = VEHICLE_KIND_SPECS[vehicleKind(car)];
      const reducedScratch = car.wrongWay ? 4 : car.reversing ? 3 : targetSpec.justiceDamagePct;
      if (!shield) damageModel.applyReducedScratch('front', reducedScratch * (spec.id === 'heavy-truck' ? .5 : 1));
      // 撞飞概率（72% 纯高飞）显著高于爆炸概率（18% 飞行途中延时爆炸 + 10% 当场爆炸）
      const roll = rng.next();
      const explodeAtAge = shield ? 0 : roll < 0.72 ? undefined : roll < 0.90 ? rng.range(0.32, 0.62) : 0;
      traffic.launchRogue(car.id, Math.max(24, steppedPose.forwardSpeedMs), px, explodeAtAge, false, shield ? 1.5 : spec.id === 'heavy-truck' ? 1.25 : 1);
      arcadeRewards.onRogueSmash(car, simTime, !shield);
      const cue: SmashCue = {
        id: ++seq,
        at: simTime,
        x: car.x,
        y: 1.0,
        s: car.s,
        explosive: explodeAtAge === 0,
        fromItem: shield,
        scale: targetSpec.lightTarget ? 1.15 : 1.65,
      };
      ram = smash = cue;
      if (explodeAtAge === 0) {
        car.exploded = true;
        explosion = cue;
      }
      exact = true;
    }
  }

  // 检查正在往前飞的违规目标是否到达“空中延时爆炸”时刻
  for (const car of traffic.cars) {
    if (!car.smashed || car.exploded || car.explodeAtAge === undefined) continue;
    if ((car.launchAge ?? 0) >= car.explodeAtAge) {
      car.exploded = true;
      const targetSpec = VEHICLE_KIND_SPECS[vehicleKind(car)];
      const boomCue: SmashCue = {
        id: ++seq,
        at: simTime,
        x: car.x,
        y: Math.max(0.85, car.launchY ?? 1.2),
        s: car.s,
        explosive: true,
        scale: targetSpec.lightTarget ? 1.25 : 1.75,
      };
      explosion = boomCue;
      smash = boomCue;
      exact = true;
    }
  }

  return { exact, smashSeq: seq, ram, lastSmash: smash, lastExplosion: explosion };
}
