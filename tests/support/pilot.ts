import type { SimReadonlyState } from '../../src/core/Simulation';
import type { ControlInput } from '../../src/core/types';
import { getForwardLaneCenterX } from '../../src/core/world/HighwayConfig';
import { roadPhysicsAt } from '../../src/core/world/RoadCurve';

/** 只通过正常输入巡航。货物关卡刻意过早松刹车，覆盖轻碰后继续行驶。 */
export function pilot(s: SimReadonlyState): ControlInput {
  const speed = s.pose.forwardSpeedMs;
  const playerS = s.originOffsetZ - s.pose.position.z;
  const front = s.traffic.filter(c => c.direction > 0 && Math.abs(c.x - s.pose.position.x) < 2.05 && c.s > playerS)
    .sort((a,b) => a.s - b.s)[0];
  const goal = getForwardLaneCenterX(1);
  const curveAssist = roadPhysicsAt(playerS).curvature * speed * 1.4;
  const steer = speed < 1 ? 0 : Math.max(-1, Math.min(1,
    0.22 * (goal - s.pose.position.x) - s.pose.linearVelocity.x * 0.30 + curveAssist));
  const inc = s.incident;
  if (inc?.outcome === 'active' && s.simTime - inc.start > 0.35 &&
      (inc.type !== 'fallingCargo' || s.simTime - inc.start < 1.2)) {
    return { steer, throttle: 0, brake: 1 };
  }
  if (front && speed > front.speed) {
    const gap = front.s - playerS;
    if (gap < 14 || gap / (speed - front.speed) < 1.7) return { steer, throttle: 0, brake: 0.75 };
  }
  return { steer, throttle: Math.min(1,Math.max(0,0.35 + (24 - speed) * 0.2)), brake: 0 };
}
