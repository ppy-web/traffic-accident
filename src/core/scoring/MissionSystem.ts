import { SeededRandom } from '../rng/SeededRandom';

const goals = { frog: 3, near: 5, capture: 1, intercept: 4 } as const;
export type MissionKind = keyof typeof goals;
export interface Mission {
  kind: MissionKind;
  goal: number;
  progress: number;
  completedAt?: number;
}

export function drawMission(seed: number): Mission {
  const rng = new SeededRandom(seed ^ 0x1a58d77);
  const kind = rng.pick(Object.keys(goals) as MissionKind[])!;
  return { kind, goal: goals[kind], progress: 0 };
}

/** 复用已去重的计分事件。任务完成时刻只写一次，结算不得重复加成。 */
export function creditMission(m: Mission, kind: MissionKind, time: number, count = 1): Mission {
  if (m.kind !== kind || m.completedAt !== undefined || count <= 0) return m;
  const progress = Math.min(m.goal, m.progress + count);
  return { ...m, progress, completedAt: progress === m.goal ? time : undefined };
}
