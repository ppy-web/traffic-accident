import type { Incident } from '../model';
import type { ScenarioDef, ScenarioInstance, TrafficOverride, TriggerPlan, WorldQuery } from './types';

class SuddenBrakeInstance implements ScenarioInstance {
  readonly incident: Incident;
  private firstInputReady: boolean;
  private hadCollision = false;
  private resolutionTime = 0;

  constructor(incident: Incident, firstInputReady: boolean) {
    this.incident = incident;
    this.firstInputReady = firstInputReady;
  }

  getTrafficOverrides(simTime: number): readonly TrafficOverride[] {
    if (this.incident.outcome !== 'active' || simTime - this.incident.start >= 4) {
      return [];
    }
    return [{ id: this.incident.targetId, braking: true, brakeDecel: -7 }];
  }

  onImpact(simTime: number, damageDelta: number): void {
    if (this.incident.outcome !== 'active') return;
    this.hadCollision = true;
    this.incident.contact ??= simTime;
    this.incident.damageDelta = Math.min(100, this.incident.damageDelta + damageDelta);
  }

  updateAfterStep(h: number, ctx: WorldQuery): void {
    const inc = this.incident;
    if (inc.outcome !== 'active') return;

    // 边沿触发：险情前一直踩着刹车/打着方向不直接算作"对险情的首次反应"
    if (ctx.input.brake < 0.05 && Math.abs(ctx.input.steer) < 0.05) {
      this.firstInputReady = true;
    }
    if (
      inc.firstInput === null &&
      this.firstInputReady &&
      (ctx.input.brake > 0.05 || Math.abs(ctx.input.steer) > 0.05)
    ) {
      inc.firstInput = ctx.simTime;
    }

    const target = ctx.traffic.find((car) => car.id === inc.targetId);
    const gap = target ? target.s - ctx.playerS : -100;
    const separated =
      !target || Math.abs(target.x - ctx.playerPose.position.x) > 3.5 || gap < -6;
    const stable =
      !!target &&
      ctx.simTime - inc.start > 4 &&
      (ctx.playerPose.forwardSpeedMs <= target.speed + 0.3 ||
        ctx.playerPose.forwardSpeedMs < 0.5);

    this.resolutionTime =
      (separated || stable) && ctx.simTime - inc.start > 1 ? this.resolutionTime + h : 0;

    if (this.resolutionTime >= 0.6) {
      inc.end = ctx.simTime;
      inc.outcome = this.hadCollision ? 'collision' : 'avoided';
    }
  }

  interrupt(simTime: number): void {
    if (this.incident.outcome !== 'active') return;
    this.incident.outcome = this.hadCollision ? 'collision' : 'interrupted';
    this.incident.end = simTime;
  }
}

/**
 * A 类险情：前车急刹（对应 plan.md §3.3 & §3.4）
 */
export const suddenBrakeScenario: ScenarioDef = {
  id: 'suddenBrake',
  cooldown: 10,

  canTrigger(ctx: WorldQuery): TriggerPlan | null {
    if (ctx.playerPose.speedKmh < 40) return null;
    const candidates = ctx.traffic.filter(
      (car) =>
        car.direction === 1 &&
        Math.abs(car.x - ctx.playerPose.position.x) < 1.5 &&
        car.s - ctx.playerS >= 28 &&
        car.s - ctx.playerS <= 70,
    );
    const target = candidates.sort((a, b) => a.s - b.s)[0];
    if (!target) return null;
    const targetId = target.id;
    const startTime = ctx.simTime;
    const damageAtStart = ctx.damagePct;
    const firstInputReady = ctx.input.brake < 0.05 && Math.abs(ctx.input.steer) < 0.05;
    return {
      start(incidentId: string): ScenarioInstance {
        const incident: Incident = {
          id: incidentId,
          type: 'suddenBrake',
          targetId,
          start: startTime,
          // 正前方 28–70 m 刹车灯即刻可见；M3 接入旁车与货车时补充视锥与遮挡判定
          firstVisible: startTime,
          firstInput: null,
          contact: null,
          end: null,
          outcome: 'active',
          damageAtStart,
          damageDelta: 0,
        };
        return new SuddenBrakeInstance(incident, firstInputReady);
      },
    };
  },

  stage(ctx: WorldQuery): boolean {
    if (ctx.playerPose.speedKmh < 40) return false;
    // 从雾外引入一辆同车道前车，不打扰视野内已有车辆
    const candidate = ctx.traffic.find(
      (car) =>
        car.direction === 1 &&
        Math.abs(car.x - ctx.playerPose.position.x) < 1.5 &&
        Math.abs(car.s - ctx.playerS) > 200,
    );
    if (!candidate) return false;
    const blocked = ctx.traffic.some(
      (car) =>
        car !== candidate &&
        Math.abs(car.x - ctx.playerPose.position.x) < 2 &&
        Math.abs(car.s - ctx.playerS - 200) < 55,
    );
    if (blocked) return false;
    candidate.s = candidate.prevS = ctx.playerS + 200;
    candidate.speed = candidate.cruise = Math.max(12, ctx.playerPose.forwardSpeedMs - 5);
    return true;
  },
};
