import type { Incident, ScenarioType } from '../model';
import type { SlipperyKind } from '../physics/DriveControls';
import type { RoadHazard } from '../types';
import { vehicleKind, type TrafficCar } from '../traffic/TrafficSystem';
import { VEHICLE_KIND_SPECS } from '../traffic/VehicleKinds';
import { biomeAt, nextTunnelBounds } from '../world/BiomeTimeline';
import { getForwardLaneCenterX } from '../world/HighwayConfig';
import { currentLane, tunnelAccidentSite } from './encounter';
import type { ScenarioDef, ScenarioInstance, TrafficOverride, WorldQuery } from './types';

function recordFirstInput(incident: Incident, prev: WorldQuery['input'], cur: WorldQuery['input'], simTime: number): void {
  if (incident.firstInput !== null || incident.contact !== null) return;
  if (cur.brake > 0.05 && prev.brake <= 0.05) incident.action = 'brake';
  else if (Math.abs(cur.steer) > 0.05 && (Math.abs(prev.steer) <= 0.05 || prev.steer * cur.steer < 0)) {
    incident.action = cur.steer < 0 ? 'steerLeft' : 'steerRight';
  }
  if (incident.action) incident.firstInput = simTime;
}

/**
 * D 险情：前方车道出现钉子障碍（所在车道提供红色提示带，玩家可提前变道躲避）；
 * 若碾压钉子，几秒后正式触发爆胎，车身拉偏与颠簸（独立于碰撞车损）。
 */
export const nailBlowoutScenario: ScenarioDef = {
  id: 'nailBlowout',
  cooldown: 14,
  canTrigger(ctx, _targetId, original) {
    const lane = original?.hazardLane ?? currentLane(ctx);
    const speed = -ctx.playerPose.linearVelocity.z;
    if (lane === null || speed < 14 || Math.abs(ctx.playerPose.linearVelocity.x) > 3.2) return null;
    if (ctx.roadHazards?.some(h => Math.abs(h.s - ctx.playerS) < 95)) return null;
    const ahead = Math.max(54, Math.min(185, speed * 2.75));
    const hazardSpec: Omit<RoadHazard, 'id'> = {
      kind: 'nails',
      lane,
      x: getForwardLaneCenterX(lane),
      s: ctx.playerS + ahead,
      width: 2.9,
      length: 2.4,
      redLaneHint: true,
    };
    return {
      start(incidentId: string): ScenarioInstance {
        const incident: Incident = {
          id: incidentId,
          type: 'nailBlowout',
          targetId: 0,
          hazardKind: 'nails',
          hazardLane: lane,
          direction: 'front',
          biome: biomeAt(ctx.playerS),
          speedKmh: Math.round(ctx.playerPose.speedKmh),
          damageAtStart: ctx.damagePct,
          damageDelta: 0,
          start: ctx.simTime,
          firstVisible: ctx.simTime,
          firstInput: null,
          contact: null,
          end: null,
          outcome: 'active',
        };
        let previous = ctx.input;
        let stableTime = 0;
        let triggeredAt: number | null = null;
        function finish(time: number, interrupted: boolean) {
          incident.end = time;
          incident.outcome = incident.contact !== null ? 'collision' : interrupted ? 'interrupted' : 'avoided';
        }
        return {
          incident,
          initialHazard: hazardSpec,
          getTrafficOverrides: () => [],
          onImpact(t, delta) {
            incident.contact ??= t;
            incident.damageDelta = Math.min(100, incident.damageDelta + delta);
          },
          interrupt: time => finish(time, true),
          updateAfterStep(h, q) {
            recordFirstInput(incident, previous, q.input, q.simTime);
            previous = q.input;
            const elapsed = q.simTime - incident.start;
            const hazard = q.roadHazards?.find(item => item.id === incident.hazardId);
            if (hazard?.triggered && triggeredAt === null) triggeredAt = q.simTime;
            const hit = incident.contact !== null && q.simTime - incident.contact > 0.3;
            let safe = false;
            if (triggeredAt !== null) {
              // 压中钉子：保持事件活跃直至延时爆胎与失控处置阶段完成（或超时保底）
              const faultOngoing = !!q.playerPose.nailPunctured || !!q.playerPose.tireBlowout;
              safe = (!faultOngoing && q.simTime - triggeredAt > 2.5) || q.simTime - triggeredAt > 9.0;
            } else {
              // 玩家提前变道躲过了钉子
              safe = elapsed > 0.8 && (!hazard || hazard.s < q.playerS - 6);
            }
            stableTime = hit || safe ? stableTime + h : 0;
            if (stableTime >= 0.5) finish(q.simTime, false);
          },
        };
      },
    };
  },
};

const SLIPPERY_KINDS: readonly SlipperyKind[] = ['banana', 'puddle', 'snow'] as const;

/**
 * K 险情：前方车道出现可躲避的滑溜障碍（香蕉皮、积水或积雪）；
 * 压上后车辆抓地力骤降并产生明显横向侧滑失控。
 */
export const slipperySkidScenario: ScenarioDef = {
  id: 'slipperySkid',
  cooldown: 14,
  canTrigger(ctx, _targetId, original) {
    const lane = original?.hazardLane ?? currentLane(ctx);
    const speed = -ctx.playerPose.linearVelocity.z;
    if (lane === null || speed < 14 || Math.abs(ctx.playerPose.linearVelocity.x) > 3.2) return null;
    if (ctx.roadHazards?.some(h => Math.abs(h.s - ctx.playerS) < 95)) return null;
    const kind: SlipperyKind = (original?.hazardKind && original.hazardKind !== 'nails')
      ? original.hazardKind
      : ctx.rng.pick(SLIPPERY_KINDS)!;
    const ahead = Math.max(48, Math.min(175, speed * 2.55));
    const width = kind === 'banana' ? 2.2 : kind === 'puddle' ? 3.1 : 3.3;
    const length = kind === 'banana' ? 2.2 : kind === 'puddle' ? 9.0 : 11.0;
    const hazardSpec: Omit<RoadHazard, 'id'> = {
      kind,
      lane,
      x: getForwardLaneCenterX(lane),
      s: ctx.playerS + ahead,
      width,
      length,
      redLaneHint: false,
    };
    return {
      start(incidentId: string): ScenarioInstance {
        const incident: Incident = {
          id: incidentId,
          type: 'slipperySkid',
          targetId: 0,
          hazardKind: kind,
          hazardLane: lane,
          direction: 'front',
          biome: biomeAt(ctx.playerS),
          speedKmh: Math.round(ctx.playerPose.speedKmh),
          damageAtStart: ctx.damagePct,
          damageDelta: 0,
          start: ctx.simTime,
          firstVisible: ctx.simTime,
          firstInput: null,
          contact: null,
          end: null,
          outcome: 'active',
        };
        let previous = ctx.input;
        let stableTime = 0;
        let triggeredAt: number | null = null;
        function finish(time: number, interrupted: boolean) {
          incident.end = time;
          incident.outcome = incident.contact !== null ? 'collision' : interrupted ? 'interrupted' : 'avoided';
        }
        return {
          incident,
          initialHazard: hazardSpec,
          getTrafficOverrides: () => [],
          onImpact(t, delta) {
            incident.contact ??= t;
            incident.damageDelta = Math.min(100, incident.damageDelta + delta);
          },
          interrupt: time => finish(time, true),
          updateAfterStep(h, q) {
            recordFirstInput(incident, previous, q.input, q.simTime);
            previous = q.input;
            const elapsed = q.simTime - incident.start;
            const hazard = q.roadHazards?.find(item => item.id === incident.hazardId);
            if (hazard?.triggered && triggeredAt === null) triggeredAt = q.simTime;
            const hit = incident.contact !== null && q.simTime - incident.contact > 0.3;
            let safe = false;
            if (triggeredAt !== null) {
              safe = (!q.playerPose.skidding && q.simTime - triggeredAt > 0.8) || q.simTime - triggeredAt > 5.5;
            } else {
              safe = elapsed > 0.8 && (!hazard || hazard.s < q.playerS - hazard.length * 0.5 - 5);
            }
            stableTime = hit || safe ? stableTime + h : 0;
            if (stableTime >= 0.5) finish(q.simTime, false);
          },
        };
      },
    };
  },
};

function findBlockadeWall(ctx: WorldQuery, original?: Incident): TrafficCar[] | null {
  const speed = -ctx.playerPose.linearVelocity.z;
  const near = Math.max(36, speed * 1.45);
  const far = Math.max(110, speed * 3.4);
  if (original?.targetIds?.length === 3) {
    const cars = original.targetIds
      .map(id => ctx.traffic.find(c => c.id === id))
      .filter((c): c is TrafficCar => !!c && !c.smashed);
    return cars.length === 3 ? cars : null;
  }
  const byLane: [TrafficCar[], TrafficCar[], TrafficCar[]] = [[], [], []];
  for (const c of ctx.traffic) {
    if (c.direction < 0 || c.smashed || c.wrecked || c.kind === 'police') continue;
    if (c.wrongWay || c.reversing || (VEHICLE_KIND_SPECS[vehicleKind(c)].innateRogue && !c.blockade)) continue;
    if (c.lane !== 0 && c.lane !== 1 && c.lane !== 2) continue;
    const ds = c.s - ctx.playerS;
    if (ds >= near && ds <= far) byLane[c.lane].push(c);
  }
  for (const list of byLane) {
    list.sort((x, y) => Number(!!y.blockade) - Number(!!x.blockade));
  }
  for (const a of byLane[0]) {
    for (const b of byLane[1]) {
      if (Math.abs(a.s - b.s) > 28) continue;
      for (const c of byLane[2]) {
        if (Math.abs(a.s - c.s) <= 28 && Math.abs(b.s - c.s) <= 28) {
          const midS = (a.s + b.s + c.s) / 3;
          // 保证最右侧应急车道附近没有巡逻警车刚好并排堵死唯一超车路线
          const patrolNear = ctx.traffic.some(p =>
            p.kind === 'police' && p.s > midS - 38 && p.s < midS + 58);
          if (patrolNear) continue;
          return [a, b, c];
        }
      }
    }
  }
  return null;
}

/**
 * F 险情：多车龟速并排堵死全部三条行车道；
 * 玩家可以选择一脚油门创飞其中一辆车开路，或者切到最右侧应急车道超车。
 */
export const slowBlockadeScenario: ScenarioDef = {
  id: 'slowBlockade',
  cooldown: 18,
  canTrigger(ctx, _targetId, original) {
    const lane = currentLane(ctx);
    const speed = -ctx.playerPose.linearVelocity.z;
    if (lane === null || speed < 15 || Math.abs(ctx.playerPose.linearVelocity.x) > 3.2) return null;
    const wall = findBlockadeWall(ctx, original);
    if (!wall) return null;
    const wallIds = wall.map(c => c.id);
    const primaryId = wall[1]!.id;
    const isArcade = ctx.mode === 'arcade';
    return {
      start(incidentId: string): ScenarioInstance {
        const incident: Incident = {
          id: incidentId,
          type: 'slowBlockade',
          targetId: primaryId,
          targetIds: wallIds,
          direction: 'front',
          biome: biomeAt(ctx.playerS),
          speedKmh: Math.round(ctx.playerPose.speedKmh),
          damageAtStart: ctx.damagePct,
          damageDelta: 0,
          start: ctx.simTime,
          firstVisible: ctx.simTime,
          firstInput: null,
          contact: null,
          end: null,
          outcome: 'active',
        };
        let previous = ctx.input;
        let stableTime = 0;
        let lastSimTime = ctx.simTime;
        let cachedCars = wall;
        function finish(time: number, interrupted: boolean) {
          incident.end = time;
          incident.outcome = incident.contact !== null ? 'collision' : interrupted ? 'interrupted' : 'avoided';
        }
        return {
          incident,
          getTrafficOverrides(simTime): readonly TrafficOverride[] {
            const elapsed = simTime - incident.start;
            if (elapsed > 8.5) return [];
            const live = cachedCars.filter(c => !c.smashed);
            if (!live.length) return [];
            const avgS = live.reduce((sum, c) => sum + c.s, 0) / live.length;
            return wallIds.map((id, idx) => {
              const c = cachedCars[idx];
              const align = c ? Math.max(-4.5, Math.min(4.5, (avgS - c.s) * 0.75)) : 0;
              return {
                id,
                targetLane: idx as 0 | 1 | 2,
                approachSpeed: Math.max(11, 13.8 + align),
                lateralSpeed: 2.6,
                blockade: true,
                rogue: isArcade,
              };
            });
          },
          onImpact(t, delta) {
            incident.contact ??= t;
            incident.damageDelta = Math.min(100, incident.damageDelta + delta);
          },
          interrupt: time => finish(time, true),
          updateAfterStep(h, q) {
            recordFirstInput(incident, previous, q.input, q.simTime);
            previous = q.input;
            lastSimTime = q.simTime;
            cachedCars = wallIds
              .map(id => q.traffic.find(c => c.id === id))
              .filter((c): c is TrafficCar => !!c);
            const elapsed = lastSimTime - incident.start;
            const smashedAny = cachedCars.some(c => c.smashed);
            const maxS = cachedCars.length ? Math.max(...cachedCars.map(c => c.s)) : -Infinity;
            const passedAll = q.playerS > maxS + 5;
            const hit = incident.contact !== null && q.simTime - incident.contact > 0.3;
            const safe = smashedAny || passedAll || (elapsed > 8.2 && q.playerPose.forwardSpeedMs <= 15);
            stableTime = hit || (elapsed > 0.7 && safe) ? stableTime + h : 0;
            if (stableTime >= 0.5) finish(q.simTime, false);
          },
        };
      },
    };
  },
};

/**
 * I 险情：隧道明暗视觉适应 + 前方事故车。
 * - enter 变体：刚从刺眼阳光切进昏暗隧道，前方躺着双闪事故车；
 * - exit  变体：刚冲出隧道遭遇强光闪眼，视野慢慢恢复过程中前方出现事故车。
 */
export const tunnelAccidentScenario: ScenarioDef = {
  id: 'tunnelAccident',
  cooldown: 16,
  isAvailable(ctx) {
    return tunnelAccidentSite(ctx.playerS, -ctx.playerPose.linearVelocity.z) !== null;
  },
  canTrigger(ctx, targetId, original) {
    const lane = currentLane(ctx);
    const speed = -ctx.playerPose.linearVelocity.z;
    if (lane === null || speed < 12 || Math.abs(ctx.playerPose.linearVelocity.x) > 3.2) return null;
    const tunnel = nextTunnelBounds(ctx.playerS);
    const near = Math.max(34, speed * 1.35);
    const far = Math.max(125, speed * 3.5);
    const wreck = ctx.traffic.find(c => {
      if (targetId !== undefined && c.id !== targetId) return false;
      if (c.direction < 0 || c.smashed || !c.wrecked || c.lane !== lane) return false;
      const ds = c.s - ctx.playerS;
      if (ds < near || ds > far) return false;
      return c.s >= tunnel.enterS + 20 && c.s <= tunnel.exitS + 115;
    });
    if (!wreck) return null;
    const tunnelPhase: 'enter' | 'exit' = original?.tunnelPhase ?? (wreck.s > tunnel.exitS - 8 ? 'exit' : 'enter');
    // 尽量在玩家正要入洞或即将出洞的明暗切换窗口触发
    if (original === undefined) {
      if (tunnelPhase === 'enter' && ctx.playerS < tunnel.enterS - Math.max(75, speed * 2.2)) return null;
      if (tunnelPhase === 'exit' && ctx.playerS < tunnel.centerS - 25) return null;
    }
    const fixedYaw = wreck.yaw || (tunnelPhase === 'exit' ? -0.32 : 0.34);
    return {
      start(incidentId: string): ScenarioInstance {
        const incident: Incident = {
          id: incidentId,
          type: 'tunnelAccident',
          targetId: wreck.id,
          tunnelPhase,
          direction: 'front',
          biome: biomeAt(ctx.playerS),
          speedKmh: Math.round(ctx.playerPose.speedKmh),
          damageAtStart: ctx.damagePct,
          damageDelta: 0,
          start: ctx.simTime,
          firstVisible: ctx.simTime,
          firstInput: null,
          contact: null,
          end: null,
          outcome: 'active',
        };
        let previous = ctx.input;
        let stableTime = 0;
        function finish(time: number, interrupted: boolean) {
          incident.end = time;
          incident.outcome = incident.contact !== null ? 'collision' : interrupted ? 'interrupted' : 'avoided';
        }
        return {
          incident,
          getTrafficOverrides: simTime => simTime - incident.start < 9 ? [{
            id: wreck.id,
            wrecked: true,
            hazardLights: true,
            fixedYaw,
          }] : [],
          onImpact(t, delta) {
            incident.contact ??= t;
            incident.damageDelta = Math.min(100, incident.damageDelta + delta);
          },
          interrupt: time => finish(time, true),
          updateAfterStep(h, q) {
            recordFirstInput(incident, previous, q.input, q.simTime);
            previous = q.input;
            const elapsed = q.simTime - incident.start;
            const car = q.traffic.find(c => c.id === wreck.id);
            const hit = incident.contact !== null && q.simTime - incident.contact > 0.3;
            const safe = !car || !!car.smashed || car.s < q.playerS - 6 ||
              (q.playerPose.speedKmh < 2 && car.s > q.playerS) ||
              (elapsed > 1.2 && Math.abs(car.x - q.playerPose.position.x) > 2.75 && car.s < q.playerS + 14);
            stableTime = hit || (elapsed > 0.8 && safe) ? stableTime + h : 0;
            if (stableTime >= 0.55) finish(q.simTime, false);
          },
        };
      },
    };
  },
};

/**
 * J 险情：后方大货车失控逼近，后视镜可见压境并持续拉响大货车双音喇叭。
 */
export const rearTruckScenario: ScenarioDef = {
  id: 'rearTruck',
  cooldown: 16,
  canTrigger(ctx, targetId) {
    const lane = currentLane(ctx);
    const speed = -ctx.playerPose.linearVelocity.z;
    if (lane === null || speed < 10 || Math.abs(ctx.playerPose.linearVelocity.x) > 3.2) return null;
    const minBehind = 32;
    const maxBehind = Math.max(115, speed * 3.1);
    const truck = ctx.traffic.find(c => {
      if (targetId !== undefined && c.id !== targetId) return false;
      if (c.direction < 0 || c.smashed || c.wrecked || !c.truck || c.lane !== lane) return false;
      const behind = ctx.playerS - c.s;
      return behind >= minBehind && behind <= maxBehind;
    });
    if (!truck) return null;
    const chargeLane = lane;
    const chargeSpeed = Math.max(speed + 19, 49);
    return {
      start(incidentId: string): ScenarioInstance {
        const incident: Incident = {
          id: incidentId,
          type: 'rearTruck',
          targetId: truck.id,
          direction: 'rear',
          biome: biomeAt(ctx.playerS),
          speedKmh: Math.round(ctx.playerPose.speedKmh),
          damageAtStart: ctx.damagePct,
          damageDelta: 0,
          start: ctx.simTime,
          firstVisible: ctx.simTime,
          firstInput: null,
          contact: null,
          end: null,
          outcome: 'active',
        };
        let previous = ctx.input;
        let stableTime = 0;
        function finish(time: number, interrupted: boolean) {
          incident.end = time;
          incident.outcome = incident.contact !== null ? 'collision' : interrupted ? 'interrupted' : 'avoided';
        }
        return {
          incident,
          getTrafficOverrides: simTime => incident.contact === null && simTime - incident.start < 6.8 ? [{
            id: truck.id,
            targetLane: chargeLane,
            approachSpeed: chargeSpeed,
            lateralSpeed: 2.0,
            hazardLights: true,
            honking: true,
            wrongWay: false,
            reversing: false,
            blockade: false,
            rogue: false,
            ignoreLeader: true,
          }] : [],
          onImpact(t, delta) {
            incident.contact ??= t;
            incident.damageDelta = Math.min(100, incident.damageDelta + delta);
          },
          interrupt: time => finish(time, true),
          updateAfterStep(h, q) {
            recordFirstInput(incident, previous, q.input, q.simTime);
            previous = q.input;
            const elapsed = q.simTime - incident.start;
            const car = q.traffic.find(c => c.id === truck.id);
            const hit = incident.contact !== null && q.simTime - incident.contact > 0.3;
            const cleared = !car || !!car.smashed ||
              car.s > q.playerS + 8 ||
              (elapsed > 2.2 && Math.abs(car.x - q.playerPose.position.x) > 2.75 && car.s > q.playerS + 2) ||
              elapsed >= 6.6;
            stableTime = hit || (elapsed > 0.8 && cleared) ? stableTime + h : 0;
            if (stableTime >= 0.55) finish(q.simTime, false);
          },
        };
      },
    };
  },
};

/** L 多重险情（最多同时 2 个事件）兼容性校验：避免互相死锁或争抢同一目标车 */
export function areScenariosCompatible(a: ScenarioType, b: ScenarioType): boolean {
  if (a === b) return false;
  // 同一类路面障碍不重复叠在同一条车道
  const isRoad = (t: ScenarioType) => t === 'nailBlowout' || t === 'slipperySkid';
  if (isRoad(a) && isRoad(b)) return false;
  // 三车封路 F 不再叠加逆行/倒车/隧道事故，避免把所有逃生路线封死
  if ((a === 'slowBlockade' || b === 'slowBlockade') &&
      (a === 'wrongWay' || b === 'wrongWay' || a === 'reversingCar' || b === 'reversingCar' || a === 'tunnelAccident' || b === 'tunnelAccident')) {
    return false;
  }
  // 隧道事故可与路面障碍或后方大货车组合，不叠加掉落货箱以免洞内物理拥堵
  if ((a === 'tunnelAccident' || b === 'tunnelAccident') && (a === 'fallingCargo' || b === 'fallingCargo')) {
    return false;
  }
  return true;
}
