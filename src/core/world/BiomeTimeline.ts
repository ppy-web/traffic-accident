import { HIGHWAY_SPEC } from './HighwayConfig';

export const BIOMES = ['plain', 'mountain', 'suburb'] as const;
export type Biome = typeof BIOMES[number];

export const BIOME_LENGTH = 4 * HIGHWAY_SPEC.chunkLength;
export const BIOME_CYCLE_LENGTH = BIOMES.length * BIOME_LENGTH;
export const TUNNEL_CHUNK_KEY = 5;
export const TUNNEL_CHUNK_COUNT = 5;
export const TUNNEL_HALF_LENGTH = TUNNEL_CHUNK_COUNT * HIGHWAY_SPEC.chunkLength / 2;
export const TUNNEL_CENTER_PHASE = TUNNEL_CHUNK_KEY * HIGHWAY_SPEC.chunkLength + TUNNEL_HALF_LENGTH;

function smoothstep(x: number, edge0: number, edge1: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

// 所有景观都按绝对里程取样。原点平移、回放跳转和重试无需重置路段状态。
export function biomeAt(s: number): Biome {
  const i = Math.floor(s / BIOME_LENGTH);
  return BIOMES[((i % 3) + 3) % 3]!;
}

export function biomeWeight(s: number, biome: Biome): number {
  const blend = HIGHWAY_SPEC.chunkLength;
  const phase = ((s % BIOME_LENGTH) + BIOME_LENGTH) % BIOME_LENGTH;
  const edge = Math.min(phase, BIOME_LENGTH - phase);
  const u = Math.min(1, edge / blend);
  const k = 0.5 * (1 + u * u * (3 - 2 * u));
  if (biomeAt(s) === biome) return k;
  const neighbor = phase < BIOME_LENGTH / 2 ? s - BIOME_LENGTH : s + BIOME_LENGTH;
  return biomeAt(neighbor) === biome ? 1 - k : 0;
}

/** 隧道覆盖度（0=洞外晴天，1=洞内深处），与 Scenery / SpeedFx / 隧道事故共用同一几何真源。 */
export function tunnelCoverAt(s: number): number {
  const phase = ((s % BIOME_CYCLE_LENGTH) + BIOME_CYCLE_LENGTH) % BIOME_CYCLE_LENGTH;
  return smoothstep(TUNNEL_HALF_LENGTH - Math.abs(phase - TUNNEL_CENTER_PHASE), -7, 12);
}

/** 返回距离当前里程 s 最近的“当前所在或即将进入”的隧道绝对里程范围。 */
export function nextTunnelBounds(s: number): { enterS: number; exitS: number; centerS: number } {
  const base = Math.floor(s / BIOME_CYCLE_LENGTH) * BIOME_CYCLE_LENGTH;
  const center = base + TUNNEL_CENTER_PHASE;
  const exit = center + TUNNEL_HALF_LENGTH;
  const chosenCenter = s <= exit + 15 ? center : center + BIOME_CYCLE_LENGTH;
  return {
    enterS: chosenCenter - TUNNEL_HALF_LENGTH,
    exitS: chosenCenter + TUNNEL_HALF_LENGTH,
    centerS: chosenCenter,
  };
}
