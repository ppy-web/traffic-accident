import type { Incident, ScenarioType } from '../model';
import { vehicleKind, vehicleWidth, type Lane, type TrafficCar } from '../traffic/TrafficSystem';
import { VEHICLE_KIND_SPECS } from '../traffic/VehicleKinds';
import { biomeAt } from '../world/BiomeTimeline';
import { HIGHWAY_SPEC, getForwardLaneCenterX } from '../world/HighwayConfig';
import type { ScenarioInstance, TrafficOverride, WorldQuery } from './types';

export function currentLane(ctx: WorldQuery): 0 | 1 | 2 | null {
  const x = ctx.playerPose.position.x;
  const lane = Math.floor((x - HIGHWAY_SPEC.medianWidth / 2) / HIGHWAY_SPEC.laneWidth);
  if (lane !== 0 && lane !== 1 && lane !== 2) return null;
  return Math.abs(x - getForwardLaneCenterX(lane)) < 1.45 ? lane : null;
}

/** 在道路坐标中检查驾驶员向前视锥，以及视线至目标车之间是否有遮挡。 */
function visible(ctx: WorldQuery, target: TrafficCar): boolean {
  const ds = target.s - ctx.playerS;
  const dx = target.x - ctx.playerPose.position.x;
  const { x, y, z, w } = ctx.playerPose.rotation;
  const fx = -2 * (x * z + w * y);
  const fs = 1 - 2 * (x * x + y * y);
  if (ds * fs + dx * fx < Math.hypot(dx, ds) * 0.88) return false;
  return !ctx.traffic.some(c => {
    const along = c.s - ctx.playerS;
    if (c.smashed || c.direction < 0 || c === target || along <= 0 || along >= ds) return false;
    const rayX = ctx.playerPose.position.x + dx * along / ds;
    return Math.abs(c.x - rayX) < vehicleWidth(c) * 0.55;
  });
}

function isCandidate(c: TrafficCar, lane: 0 | 1 | 2, type: ScenarioType): boolean {
  if (c.smashed || c.direction < 0 || c.kind === 'police') return false;
  const kind = vehicleKind(c);
  if (type === 'etrikeSwerve') {
    return kind === 'etrike' && c.lane >= lane;
  }
  if (type === 'ebikeWeave') {
    return kind === 'ebike' && Math.abs(c.lane - lane) <= 1;
  }
  if (type === 'wrongWay') {
    return !!c.wrongWay && c.lane === lane;
  }
  if (type === 'reversingCar') {
    return !!c.reversing && c.lane === lane;
  }
  if (c.wrongWay || c.reversing || kind === 'etrike' || kind === 'ebike' || kind === 'tractor') return false;
  if (Math.abs(c.x - getForwardLaneCenterX(c.lane)) > 0.35) return false;
  if (type === 'cutIn') return !c.truck && kind !== 'bus' && Math.abs(c.lane - lane) === 1;
  return c.lane === lane && (type !== 'fallingCargo' || !!c.loaded);
}

function gapBounds(type: ScenarioType, speed: number): [number, number] {
  const high = speed > 40;
  if (type === 'cutIn') return [Math.max(14, speed * 0.5), Math.max(23, speed * (high ? 1.45 : 0.98))];
  if (type === 'fallingCargo') return [Math.max(28, speed * 0.98), Math.max(44, speed * (high ? 2.25 : 1.75))];
  if (type === 'etrikeSwerve' || type === 'ebikeWeave') {
    return [Math.max(32, speed * 1.45), Math.max(76, speed * 2.85)];
  }
  if (type === 'wrongWay') {
    const closing = speed + 22;
    return [Math.max(72, closing * 2.0), Math.max(145, closing * 4.1)];
  }
  if (type === 'reversingCar') {
    const closing = speed + 7.5;
    return [Math.max(44, closing * 1.7), Math.max(96, closing * 3.1)];
  }
  return [Math.max(28, speed * 1.1), Math.max(46, speed * (high ? 2.25 : 1.65))];
}

export function targetFor(ctx: WorldQuery, type: ScenarioType, targetId?: number): TrafficCar | undefined {
  const lane = currentLane(ctx);
  const speed = -ctx.playerPose.linearVelocity.z;
  if (lane === null || speed < 10 || Math.abs(ctx.playerPose.linearVelocity.x) > 3.2) return;
  const [near, far] = gapBounds(type, speed);
  return ctx.traffic.find(c => {
    if (targetId !== undefined && c.id !== targetId) return false;
    if (!isCandidate(c, lane, type)) return false;
    // 正式急刹的起点需要一次可见的制动灯变化。
    if (type === 'suddenBrake' && c.braking) return false;
    const ds = c.s - ctx.playerS;
    if (ds < near || ds > far) return false;
    if (type === 'suddenBrake' || type === 'cutIn' || type === 'fallingCargo') {
      if ((speed - c.speed) * 1.65 > ds - 7) return false;
      if (c.speed < 6 || c.speed > speed + (type === 'cutIn' ? 1 : 5)) return false;
      if (type === 'cutIn' && ctx.traffic.some(other => other !== c && other.direction > 0 &&
        other.lane === lane && Math.abs(other.s - c.s) < 14)) return false;
    }
    return visible(ctx, c);
  });
}

/** 同向车全在视距内且车速接近时，等自然回收可能永远没有空位。
 * 只调整车队末车或领车的速度，直到它驶出雾线。此时仍按正常跟车规则行驶。
 */
function freeDistantSlot(ctx: WorldQuery, speed: number): TrafficOverride[] {
  let rear: TrafficCar | undefined;
  let front: TrafficCar | undefined;
  for (const car of ctx.traffic) {
    if (car.direction < 0 || car.kind === 'police') continue;
    if (!rear || car.s < rear.s) rear = car;
    if (!front || car.s > front.s) front = car;
  }
  if (rear && rear.s < ctx.playerS - 45) {
    return [{ id: rear.id, approachSpeed: Math.max(7, speed - 12) }];
  }
  if (front && front.s > ctx.playerS + 45 && speed < 40) {
    return [{ id: front.id, approachSpeed: Math.min(42, speed + 10) }];
  }
  return [];
}

/** 候选车渐进调整车速。没有可用目标时只在雾外安排车辆，不改变视野内的车型或位置。 */
export function approach(ctx: WorldQuery, type: ScenarioType, remaining: number): TrafficOverride[] {
  const lane = currentLane(ctx);
  const speed = -ctx.playerPose.linearVelocity.z;
  if (lane === null || speed < 10) return [];
  const [near, far] = gapBounds(type, speed);
  const cars = ctx.traffic.filter(c => isCandidate(c, lane, type) && c.s - ctx.playerS > Math.min(9, near - 4));
  let target = cars.sort((a,b) => Math.abs(a.s - ctx.playerS - far) - Math.abs(b.s - ctx.playerS - far))[0];
  if (!target) {
    const dest: Lane = type === 'cutIn'
      ? (lane === 1 ? 0 : 1)
      : type === 'etrikeSwerve'
        ? (Math.min(3, lane + 1) as Lane)
        : lane;
    const x = getForwardLaneCenterX(dest);
    const spawnOffset = Math.max(330, speed * 7.5);
    target = ctx.traffic.find(c => c.direction > 0 && !c.smashed && c.kind !== 'police' &&
      Math.abs(c.s - ctx.playerS) > spawnOffset);
    if (!target) return remaining <= 0 ? freeDistantSlot(ctx, speed) : [];
    let s = ctx.playerS + spawnOffset;
    while (ctx.traffic.some(c => c !== target && !c.smashed && Math.abs(c.x - x) < 2 && Math.abs(c.s - s) < 45)) s += 48;
    target.lane = dest;
    target.x = target.prevX = x;
    target.s = target.prevS = s;
    target.wrongWay = false;
    target.reversing = false;
    target.hazardLights = false;
    target.rogue = false;
    if (type === 'etrikeSwerve') {
      target.kind = 'etrike';
      target.truck = target.loaded = false;
      target.rogue = true;
      target.speed = target.cruise = 9.5;
    } else if (type === 'ebikeWeave') {
      target.kind = 'ebike';
      target.truck = target.loaded = false;
      target.rogue = true;
      target.speed = target.cruise = 12.0;
    } else if (type === 'wrongWay') {
      target.kind = 'van';
      target.truck = target.loaded = false;
      target.wrongWay = true;
      target.hazardLights = true;
      target.rogue = true;
      target.speed = target.cruise = 22;
      target.yaw = Math.PI;
    } else if (type === 'reversingCar') {
      target.kind = 'sedan';
      target.truck = target.loaded = false;
      target.reversing = true;
      target.hazardLights = true;
      target.rogue = true;
      target.speed = target.cruise = 7.5;
    } else {
      target.kind = type === 'fallingCargo' ? 'truck' : 'sedan';
      target.truck = target.loaded = type === 'fallingCargo';
      target.speed = Math.max(9, speed - 11);
    }
  }
  const gap = target.s - ctx.playerS;
  const options: TrafficOverride[] = [];
  // 同车道前车挡住视线或占据切入空间时，先安全驶离或逐渐拉开间隔（不对慢速违规非机动车强行提速）。
  if (type !== 'suddenBrake') {
    const blocker = ctx.traffic.filter(c => c.direction === 1 && !c.smashed && c.kind !== 'police' &&
      !VEHICLE_KIND_SPECS[vehicleKind(c)].innateRogue && c !== target && c.lane === lane &&
      c.s > ctx.playerS && c.s < (type === 'cutIn' ? ctx.playerS + far + 20 : target.s))
      .sort((a,b) => a.s - b.s)[0];
    if (blocker) {
      const freeLane = ([0, 1, 2] as const).find(l => Math.abs(l - lane) === 1 &&
        l !== target.lane &&
        !ctx.traffic.some(c => c !== blocker && c.direction > 0 &&
          (c.lane === l || Math.abs(c.x - getForwardLaneCenterX(l)) < 2) && Math.abs(c.s - blocker.s) < 30));
      options.push({ id: blocker.id, targetLane: freeLane, approachSpeed: Math.min(40, speed + 7) });
    }
  }
  if (type === 'wrongWay') {
    options.push({ id: target.id, wrongWay: true, hazardLights: true, rogue: true, approachSpeed: 22 });
    return options;
  }
  if (type === 'reversingCar') {
    options.push({ id: target.id, reversing: true, hazardLights: true, rogue: true, approachSpeed: 7.5 });
    return options;
  }
  if (type === 'etrikeSwerve' || type === 'ebikeWeave') {
    const cap = type === 'etrikeSwerve' ? 10 : 12.5;
    options.push({ id: target.id, approachSpeed: Math.min(cap, Math.max(7, speed - 12)) });
    return options;
  }
  const closing = Math.max(-6, Math.min(14, (gap - (near + far) * 0.5) / Math.max(2.8, remaining)));
  options.push({ id: target.id, approachSpeed: Math.max(7, speed - closing) });
  return options;
}

interface Behavior {
  control(elapsed: number): TrafficOverride[];
  safe(ctx: WorldQuery, elapsed: number, target?: TrafficCar): boolean;
}

/** 三种险情共用首次输入、接触和防抖判定，场景仅定义动作与解除条件。 */
export function encounter(ctx: WorldQuery, type: ScenarioType, target: TrafficCar, behavior: Behavior) {
  return {
    start(id: string): ScenarioInstance {
      const incident: Incident = {
        id, type, targetId: target.id, start: ctx.simTime, firstVisible: ctx.simTime,
        direction: type === 'cutIn' || type === 'etrikeSwerve'
          ? (target.x < ctx.playerPose.position.x ? 'left' : 'right')
          : 'front',
        biome: biomeAt(ctx.playerS), speedKmh: Math.round(ctx.playerPose.speedKmh),
        damageAtStart: ctx.damagePct, damageDelta: 0, firstInput: null, contact: null, end: null, outcome: 'active',
      };
      let stableTime = 0;
      let previous = ctx.input;
      function finish(time: number, interrupted: boolean) {
        incident.end = time;
        incident.outcome = incident.contact !== null ? 'collision' : interrupted ? 'interrupted' : 'avoided';
      }
      return {
        incident,
        getTrafficOverrides: t => behavior.control(t - incident.start),
        onImpact(t, delta) {
          incident.contact ??= t;
          incident.damageDelta = Math.min(100, incident.damageDelta + delta);
        },
        interrupt: time => finish(time, true),
        updateAfterStep(h, q) {
          const { brake, steer } = q.input;
          if (incident.firstInput === null && incident.contact === null) {
            if (brake > 0.05 && previous.brake <= 0.05) incident.action = 'brake';
            else if (Math.abs(steer) > 0.05 && (Math.abs(previous.steer) <= 0.05 || previous.steer * steer < 0)) {
              incident.action = steer < 0 ? 'steerLeft' : 'steerRight';
            }
            if (incident.action) incident.firstInput = q.simTime;
          }
          previous = q.input;
          const elapsed = q.simTime - incident.start;
          const car = q.traffic.find(c => c.id === incident.targetId);
          const hit = incident.contact !== null && q.simTime - incident.contact > 0.3;
          stableTime = hit || (elapsed > 0.8 && behavior.safe(q, elapsed, car)) ? stableTime + h : 0;
          if (stableTime >= 0.6) finish(q.simTime, false);
        },
      };
    },
  };
}
