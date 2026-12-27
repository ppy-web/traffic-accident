export interface Weather {
  /** 0 表示白天，每个阶段在通过出口后的 400 m 内渐变。 */
  dusk: number;
  night: number;
  rain: number;
  aurora: number;
  grip: number;
}

function enter(distance: number, boundary: number): number {
  const x = Math.max(0, Math.min(1, (distance - boundary) / 400));
  return x * x * (3 - 2 * x);
}

/** 只依赖已记录的里程，重试、回放跳转以及浮动原点切换都不改变天气。 */
export function weatherAt(meters: number): Weather {
  const night = enter(meters, 20000);
  const aurora = enter(meters, 30000);
  const rain = night - aurora;
  return { dusk: enter(meters, 10000) - night, night, rain, aurora, grip: 1 - 0.12 * rain };
}
