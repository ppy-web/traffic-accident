import type { Incident, ScenarioType } from '../model';
import type { SeededRandom } from '../rng/SeededRandom';
import type { Lane, TrafficCar } from '../traffic/TrafficSystem';
import type { CargoPose, ControlInput, VehiclePose } from '../types';

export interface TrafficOverride {
  id: number;
  braking?: boolean;
  brakeDecel?: number;
  targetLane?: Lane;
  targetX?: number;
  approachSpeed?: number;
  lateralSpeed?: number;
  hazardLights?: boolean;
  reversing?: boolean;
  wrongWay?: boolean;
  rogue?: boolean;
  wobbleAmp?: number;
  wobbleFreq?: number;
}

export interface WorldQuery {
  simTime: number;
  playerS: number;
  playerPose: VehiclePose;
  input: ControlInput;
  traffic: readonly TrafficCar[];
  cargo?: CargoPose | null;
  damagePct: number;
  rng: SeededRandom;
}

export interface ScenarioInstance {
  readonly incident: Incident;
  getTrafficOverrides(simTime: number): readonly TrafficOverride[];
  onImpact(simTime: number, damageDelta: number): void;
  updateAfterStep(h: number, ctx: WorldQuery): void;
  interrupt(simTime: number): void;
}

export interface TriggerPlan {
  start(incidentId: string): ScenarioInstance;
}

export interface ScenarioDef {
  readonly id: ScenarioType;
  readonly cooldown: number;
  canTrigger(ctx: WorldQuery, targetId?: number): TriggerPlan | null;
}
