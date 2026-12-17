import type { Incident, ScenarioType } from '../model';
import type { SeededRandom } from '../rng/SeededRandom';
import type { TrafficCar } from '../traffic/TrafficSystem';
import type { ControlInput, VehiclePose } from '../types';

/** 险情脚本对指定交通车的临时接管指令 */
export interface TrafficOverride {
  id: number;
  braking?: boolean;
  brakeDecel?: number;
  targetLane?: 0 | 1 | 2;
}

export interface WorldQuery {
  simTime: number;
  playerS: number;
  playerPose: VehiclePose;
  input: ControlInput;
  traffic: readonly TrafficCar[];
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
  /** 同类险情最小间隔（模拟时间 s） */
  readonly cooldown: number;
  /** 检查当前车速、车道与周边车辆是否满足自然触发条件 */
  canTrigger(ctx: WorldQuery): TriggerPlan | null;
  /** 车流稀疏时，尝试从雾外自然引入目标车；返回是否成功引入 */
  stage?(ctx: WorldQuery): boolean;
}
