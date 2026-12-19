import { encounter, targetFor } from './encounter';
import type { ScenarioDef } from './types';

export const suddenBrakeScenario: ScenarioDef = {
  id: 'suddenBrake',
  cooldown: 10,
  canTrigger(ctx, targetId) {
    const target = targetFor(ctx, this.id, targetId);
    if (!target) return null;
    return encounter(ctx, this.id, target, {
      control: t => t < 4 ? [{ id: target.id, braking: true, brakeDecel: -7 }] : [],
      safe: (q, t, c) => !c || Math.abs(c.x - q.playerPose.position.x) > 2.7 ||
        c.s < q.playerS - 7 || (t >= 4 && q.playerPose.forwardSpeedMs <= c.speed + 0.3),
    });
  },
};
