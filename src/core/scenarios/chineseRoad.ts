import { currentLane, encounter, targetFor } from './encounter';
import { getForwardLaneCenterX } from '../world/HighwayConfig';
import type { ScenarioDef } from './types';

/**
 * M：电动三轮误入高速，接近时突然不打灯向左并线
 */
export const etrikeSwerveScenario: ScenarioDef = {
  id: 'etrikeSwerve',
  cooldown: 11,
  canTrigger(ctx, targetId) {
    const lane = currentLane(ctx);
    const target = targetFor(ctx, this.id, targetId);
    if (!target || lane === null) return null;
    const goalLane = lane;
    return encounter(ctx, this.id, target, {
      control: t => t < 3.4 ? [{
        id: target.id,
        targetLane: goalLane,
        lateralSpeed: 2.7,
        approachSpeed: 9.5,
        hazardLights: true,
        rogue: true,
        wobbleAmp: 0.32,
        wobbleFreq: 2.2,
      }] : [],
      safe: (q, t, c) => !c || !!c.smashed || c.s < q.playerS - 5 ||
        (t > 1.2 && Math.abs(c.x - q.playerPose.position.x) > 2.6),
    });
  },
};

/**
 * N：外卖电动二轮误入高速，在车道线上大幅蛇形穿行
 */
export const ebikeWeaveScenario: ScenarioDef = {
  id: 'ebikeWeave',
  cooldown: 11,
  canTrigger(ctx, targetId) {
    const lane = currentLane(ctx);
    const target = targetFor(ctx, this.id, targetId);
    if (!target || lane === null) return null;
    const baseX = getForwardLaneCenterX(lane);
    return encounter(ctx, this.id, target, {
      control: t => t < 3.8 ? [{
        id: target.id,
        targetLane: lane,
        targetX: baseX,
        lateralSpeed: 4.2,
        approachSpeed: 12.0,
        rogue: true,
        wobbleAmp: 1.5,
        wobbleFreq: 3.1,
      }] : [],
      safe: (q, t, c) => !c || !!c.smashed || c.s < q.playerS - 4 ||
        (t > 1.2 && Math.abs(c.x - q.playerPose.position.x) > 2.5),
    });
  },
};

/**
 * O：逆行车辆在正向车道开双闪远光迎面驶来，接近时犹豫轻微横移
 */
export const wrongWayScenario: ScenarioDef = {
  id: 'wrongWay',
  cooldown: 16,
  canTrigger(ctx, targetId) {
    const lane = currentLane(ctx);
    const target = targetFor(ctx, this.id, targetId);
    if (!target || lane === null) return null;
    const baseX = getForwardLaneCenterX(lane);
    const hesitateDir = lane === 0 ? 1 : -1;
    return encounter(ctx, this.id, target, {
      control: t => t < 5.5 ? [{
        id: target.id,
        targetLane: lane,
        targetX: t > 1.3 ? baseX + hesitateDir * 0.65 : baseX,
        lateralSpeed: 1.9,
        approachSpeed: 22,
        wrongWay: true,
        hazardLights: true,
        rogue: true,
      }] : [],
      safe: (q, t, c) => !c || !!c.smashed || c.s < q.playerS - 8 ||
        (t > 1.4 && Math.abs(c.x - q.playerPose.position.x) > 2.9),
    });
  },
};

/**
 * P：错过出口的车辆在行车道打双闪、亮倒车灯高速倒车
 */
export const reversingCarScenario: ScenarioDef = {
  id: 'reversingCar',
  cooldown: 14,
  canTrigger(ctx, targetId) {
    const lane = currentLane(ctx);
    const target = targetFor(ctx, this.id, targetId);
    if (!target || lane === null) return null;
    return encounter(ctx, this.id, target, {
      control: t => t < 4.5 ? [{
        id: target.id,
        targetLane: lane,
        approachSpeed: 7.5,
        reversing: true,
        hazardLights: true,
        rogue: true,
      }] : [],
      safe: (q, t, c) => !c || !!c.smashed || c.s < q.playerS - 7 ||
        (t > 1.2 && Math.abs(c.x - q.playerPose.position.x) > 2.7),
    });
  },
};
