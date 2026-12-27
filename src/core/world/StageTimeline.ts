import { HIGHWAY_SPEC, TOTAL_ROAD_WIDTH } from './HighwayConfig';
import { nearestPit, PIT_HALF } from './PitStopTimeline';
import { TUNNEL_HALF_LENGTH } from './BiomeTimeline';

export const EXIT_METERS = [10_000, 20_000, 30_000] as const;
export const RAMP_APPROACH = 85;
export const RAMP_LENGTH = 300;
export const EXIT_CONFIRM_METERS = 80;
export const RAMP_HALF_WIDTH = 3.8;
export const RAMP_SLOPE = 0.044;
export const ROAD_EDGE = TOTAL_ROAD_WIDTH / 2;
export const GORE_WIDTH = 1.4;
export const EXIT_SIGNS = [2000, 1000, 500, 0] as const;

export type Stage = 1 | 2 | 3 | 4;

/** 只读本局的顺行里程，演示里程、倒车和浮动原点均不影响出口。 */
export function stageAt(distanceMeters: number): Stage {
  if (distanceMeters < EXIT_METERS[0]) return 1;
  if (distanceMeters < EXIT_METERS[1]) return 2;
  if (distanceMeters < EXIT_METERS[2]) return 3;
  return 4;
}

export function nextExit(distanceMeters: number): number | null {
  return EXIT_METERS[stageAt(distanceMeters) - 1] ?? null;
}

/** 包含分流前的变道区和分流后的独立匝道路面。 */
export function rampAt(distanceMeters: number): number | null {
  for (const exit of EXIT_METERS) {
    if (distanceMeters >= exit - RAMP_APPROACH && distanceMeters <= exit + RAMP_LENGTH) return exit;
  }
  return null;
}

/** 分流区需要露天路面，预告牌也要避开隧道拱顶和桥梁。两个系统同取路段中心里程。 */
export function exitSection(centerMeters: number, covered: boolean): boolean {
  const reach = HIGHWAY_SPEC.chunkLength / 2 + 10;
  const pit = nearestPit(centerMeters) - centerMeters;
  if (Math.abs(pit) <= PIT_HALF + reach || Math.abs(pit - 1000) <= reach) return true;
  for (const exit of EXIT_METERS) {
    const gap = exit - centerMeters;
    if (gap > 2000 + reach || gap < -RAMP_LENGTH - reach) continue;
    if (gap < RAMP_APPROACH + reach || (covered && EXIT_SIGNS.some(m => Math.abs(gap - m) < 82))) return true;
  }
  return false;
}

/** 隧道是连续的整体；出口或预告牌占用其中一段时，整条隧道让开，避免悬空洞口。 */
export function tunnelBlockedByInterchange(centerMeters: number): boolean {
  const pit = nearestPit(centerMeters) - centerMeters;
  if (Math.abs(pit) < PIT_HALF + TUNNEL_HALF_LENGTH + 12 || Math.abs(pit - 1000) < TUNNEL_HALF_LENGTH + 70) return true;
  for (const exit of EXIT_METERS) {
    if (centerMeters + TUNNEL_HALF_LENGTH >= exit - RAMP_APPROACH - 10 &&
        centerMeters - TUNNEL_HALF_LENGTH <= exit + RAMP_LENGTH + 10) return true;
    if (EXIT_SIGNS.some(meters => Math.abs(centerMeters - (exit - meters)) <= TUNNEL_HALF_LENGTH + 85)) return true;
  }
  return false;
}

/** 分流点为 0，正值沿出口方向。物理护栏、渲染和判定共用同一坐标。 */
export function rampCenterX(offset: number): number {
  return ROAD_EDGE + GORE_WIDTH + RAMP_HALF_WIDTH + offset * RAMP_SLOPE;
}

export function rampOuterX(offset: number): number {
  const outer = rampCenterX(0) + RAMP_HALF_WIDTH;
  return offset >= 0 ? outer + offset * RAMP_SLOPE
    : ROAD_EDGE + (outer - ROAD_EDGE) * Math.max(0, 1 + offset / RAMP_APPROACH);
}

/** 压过导流线不计程。离开独立车道清零，倒车回扣进度，跨过分流点的首步只计过线部分。 */
export function advanceRamp(previous: number, distanceMeters: number, x: number, deltaZ: number): number {
  const exit = rampAt(distanceMeters);
  if (exit === null || distanceMeters < exit) return 0;
  const offset = distanceMeters - exit;
  if (Math.abs(x - rampCenterX(offset)) > RAMP_HALF_WIDTH) return 0;
  return Math.max(0, Math.min(EXIT_CONFIRM_METERS, offset, previous + deltaZ));
}
