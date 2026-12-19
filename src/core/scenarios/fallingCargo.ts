import { encounter, targetFor } from './encounter';
import type { ScenarioDef } from './types';

export const fallingCargoScenario: ScenarioDef = {
  id: 'fallingCargo',
  cooldown: 12,
  canTrigger(ctx, targetId) {
    if (ctx.cargo) return null;
    const truck = targetFor(ctx, this.id, targetId);
    if (!truck) return null;
    return encounter(ctx, this.id, truck, {
      control: t => t < 2 ? [{ id: truck.id }] : [],
      safe: q => !q.cargo || q.cargo.s < q.playerS - 3 ||
        (q.playerPose.speedKmh < 1.5 && q.cargo.s >= q.playerS),
    });
  },
};
