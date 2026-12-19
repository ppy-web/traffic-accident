import { HIGHWAY_SPEC } from './HighwayConfig';

export const BIOMES = ['plain', 'mountain', 'suburb'] as const;
export type Biome = typeof BIOMES[number];

export const BIOME_LENGTH = 4 * HIGHWAY_SPEC.chunkLength;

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
