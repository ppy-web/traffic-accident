import { HIGHWAY_SPEC } from './HighwayConfig';
import { nextTunnelBounds, routeBiomeAt, toCoarseBiome, TUNNEL_HALF_LENGTH } from './RouteScript';

export { nextTunnelBounds, TUNNEL_HALF_LENGTH };
export const BIOMES = ['plain', 'mountain', 'suburb'] as const;
export type Biome = typeof BIOMES[number];

function smoothstep(x: number, edge0: number, edge1: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

// 所有景观都按绝对里程取样。原点平移、回放跳转和重试无需重置路段状态。
export function biomeAt(s: number): Biome {
  return toCoarseBiome(routeBiomeAt(s));
}

export function biomeWeight(s: number, biome: Biome): number {
  const half = HIGHWAY_SPEC.chunkLength / 2;
  const center = Math.round(s / (half*2)) * half*2;
  const k = smoothstep(s, center - half, center + half);
  return (biomeAt(center-half) === biome ? 1-k : 0) + (biomeAt(center+half) === biome ? k : 0);
}

export function tunnelCoverAt(s: number): number {
  const { centerS } = nextTunnelBounds(s);
  return smoothstep(TUNNEL_HALF_LENGTH - Math.abs(s - centerS), -7, 12);
}
