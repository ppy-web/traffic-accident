import type { GameMode, Incident, ScenarioType } from '../model';
import type { SeededRandom } from '../rng/SeededRandom';
import type { Lane, TrafficCar } from '../traffic/TrafficSystem';
import type { CargoPose, ControlInput, RoadHazard, VehiclePose } from '../types';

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
  blockade?: boolean;
  honking?: boolean;
  wrecked?: boolean;
  fixedYaw?: number;
  /** 失控大货车等追逼目标忽略前方跟车减速，真正高速压近 */
  ignoreLeader?: boolean;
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
  roadHazards?: readonly RoadHazard[];
  damagePct: number;
  rng: SeededRandom;
  mode?: GameMode;
  activeIncidents?: readonly Incident[];
}

export interface ScenarioInstance {
  readonly incident: Incident;
  /** D / K 路面障碍险情在启动瞬间请求生成的路面障碍物定义 */
  readonly initialHazard?: Omit<RoadHazard, 'id'>;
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
  /** 可选环境/前提检查（如隧道事故仅在靠近隧道时加入随机候选，强制指定时跳过） */
  isAvailable?(ctx: WorldQuery): boolean;
  canTrigger(ctx: WorldQuery, targetId?: number, original?: Incident): TriggerPlan | null;
}
