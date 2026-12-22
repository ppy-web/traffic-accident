import { currentLane, encounter, targetFor } from './encounter';
import type { ScenarioDef } from './types';

export const cutInScenario: ScenarioDef = {
  id: 'cutIn',
  cooldown: 11,
  canTrigger(ctx, targetId) {
    const target = targetFor(ctx, this.id, targetId);
    const lane = currentLane(ctx);
    if (!target || lane === null) return null;
    return encounter(ctx, this.id, target, {
      control: t => t < 2.5 ? [{ id: target.id, targetLane: lane, lateralSpeed: 3.2,
        braking: t < 1.9, brakeDecel: -3.6, rogue: true }] : [],
      safe: (q, t, c) => !c || !!c.smashed || (t > 1.65 && (Math.abs(c.x - q.playerPose.position.x) > 2.65 ||
        c.s < q.playerS - 6 || q.playerPose.forwardSpeedMs <= c.speed + 0.3)),
    });
  },
};
