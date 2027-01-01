import { HIGHWAY_SPEC } from './HighwayConfig';
import type { Biome } from './BiomeTimeline';

export type RouteBiome =
  | 'suburb'
  | 'plain'
  | 'windhills'
  | 'mountain'
  | 'watertown'
  | 'bridge'
  | 'logistics'
  | 'plateau';

export interface SignLegend {
  code: string;
  left: string;
  right: string;
  en1: string;
  en2: string;
}

export interface RouteSegment {
  chunkIndex: number;
  key: number;
  routeBiome: RouteBiome;
  coarseBiome: Biome;
  variant: number;
  hasTunnel: boolean;
  isTunnelEntrance: boolean;
  isTunnelExit: boolean;
  hasOverpass: boolean;
  hasFarmland: boolean;
  hasBridgeSpan: boolean;
  hasEtcGantry: boolean;
  hasVms: boolean;
  hasSolarBarrier: boolean;
  hasSpeedPole: boolean;
  hasDistanceMarkings: boolean;
  signLegend: SignLegend | null;
}

export interface RouteBackdropWeights {
  mountain: number;
  suburb: number;
  plain: number;
  plateau: number;
}

const CHUNK = HIGHWAY_SPEC.chunkLength; // 200 m
export const TUNNEL_HALF_LENGTH = 2.5 * CHUNK;
const TUNNELS = [1000, 6200, 12800, 20800, 26800];
const OVERPASSES = new Set([-2,4,10,16,23,29,42,53,59,73,83,105,114,117,126,132,139,145]);
const ETC = new Set([3,15,28,40,51,63,77,89,101,113,127,141]);

/** 出口外 15 m 仍沿用刚驶出的洞，保证遮雨与曝光插值连续。 */
export function nextTunnelBounds(s: number) {
  let enterS = TUNNELS.find(start => s <= start + 2*TUNNEL_HALF_LENGTH + 15);
  if (enterS === undefined) {
    const first = 30600;
    enterS = first + Math.max(0, Math.ceil((s - first - 2*TUNNEL_HALF_LENGTH - 15) / 6000)) * 6000;
  }
  return { enterS, centerS: enterS + TUNNEL_HALF_LENGTH, exitS: enterS + 2*TUNNEL_HALF_LENGTH };
}

interface RouteSpan {
  startM: number;
  endM: number;
  biome: RouteBiome;
}

// 0–30 km 线性路线剧本：确保 0–10 km 即可体验城郊/平原/风电丘陵/山区隧道，10–20 km 过渡到江南水乡与跨江大桥，20–30 km 为物流园与环城高架，30 km+ 进入高原雪山循环。
const ROUTE_SPANS: readonly RouteSpan[] = [
  { startM: 0, endM: 1000, biome: 'suburb' },
  { startM: 1000, endM: 2000, biome: 'mountain' },
  { startM: 2000, endM: 4400, biome: 'plain' },
  { startM: 4400, endM: 5400, biome: 'suburb' },
  { startM: 5400, endM: 8600, biome: 'windhills' },
  { startM: 8600, endM: 10000, biome: 'plain' },
  { startM: 10000, endM: 12600, biome: 'windhills' },
  { startM: 12600, endM: 15000, biome: 'mountain' },
  { startM: 15000, endM: 17800, biome: 'watertown' },
  { startM: 17800, endM: 20000, biome: 'bridge' },
  { startM: 20000, endM: 25600, biome: 'logistics' },
  { startM: 25600, endM: 30000, biome: 'suburb' },
];

const PLATEAU_CYCLE: readonly RouteBiome[] = ['plateau', 'mountain', 'plateau', 'plateau', 'windhills', 'plateau'];
const PLATEAU_STEP = 1000; // 每 1 km 切换一节，6 km 一轮

function positiveMod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

function hashChunk(index: number): number {
  let h = Math.imul(index | 0, 0x45d9f3b) ^ 0x27d4eb2d;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  return (h ^ (h >>> 13)) >>> 0;
}

export function routeBiomeAt(s: number): RouteBiome {
  const dist = Math.max(0, s);
  if (dist >= 30000) {
    const idx = Math.floor((dist - 30000) / PLATEAU_STEP);
    return PLATEAU_CYCLE[positiveMod(idx, PLATEAU_CYCLE.length)]!;
  }
  for (const span of ROUTE_SPANS) {
    if (dist >= span.startM && dist < span.endM) return span.biome;
  }
  return 'plain';
}

export function toCoarseBiome(biome: RouteBiome): Biome {
  switch (biome) {
    case 'mountain':
    case 'windhills':
    case 'plateau':
      return 'mountain';
    case 'suburb':
    case 'logistics':
      return 'suburb';
    case 'plain':
    case 'watertown':
    case 'bridge':
    default:
      return 'plain';
  }
}

const BIOME_LEGENDS: Record<RouteBiome, readonly SignLegend[]> = {
  suburb: [
    { code: 'G2', left: '京沪高速', right: '城北互通 2km', en1: 'Jinghu Expwy', en2: 'Chengbei 2km' },
    { code: 'G2', left: '环城高架', right: '上海方向', en1: 'Ring Viaduct', en2: 'Shanghai' },
  ],
  plain: [
    { code: 'G2', left: '京沪高速', right: '苏州 35km', en1: 'Jinghu Expwy', en2: 'Suzhou 35km' },
    { code: 'G2', left: '华东平原', right: '前方服务区', en1: 'East Plain', en2: 'Service Area' },
  ],
  windhills: [
    { code: 'G2', left: '清风岭风场', right: '注意横风', en1: 'Qingfeng Wind', en2: 'Crosswind' },
    { code: 'G2', left: '丘陵长坡', right: '控制车速', en1: 'Hill Grade', en2: 'Watch Speed' },
  ],
  mountain: [
    { code: 'G2', left: '青峰岭隧道', right: '开启近光灯', en1: 'Qingfengling Tun.', en2: 'Headlights On' },
    { code: 'G2', left: '山区高速', right: '保持安全车距', en1: 'Mountain Expwy', en2: 'Keep Distance' },
  ],
  watertown: [
    { code: 'G2', left: '江南水乡', right: '太湖枢纽 4km', en1: 'Jiangnan Water', en2: 'Taihu Hub 4km' },
    { code: 'G2', left: '运河大桥', right: '雨天路滑', en1: 'Canal Bridge', en2: 'Slippery Wet' },
  ],
  bridge: [
    { code: 'G2', left: '长江跨江大桥', right: '限速 100', en1: 'Yangtze Bridge', en2: 'Limit 100' },
    { code: 'G2', left: '主跨斜拉桥', right: '禁止停车', en1: 'Cable-Stayed', en2: 'No Stopping' },
  ],
  logistics: [
    { code: 'G2', left: '临港物流园', right: '货车靠右', en1: 'Logistics Park', en2: 'Trucks Right' },
    { code: 'G2', left: '保税港区', right: '上海方向', en1: 'Bonded Port', en2: 'Shanghai' },
  ],
  plateau: [
    { code: 'G6', left: '雪域天路', right: '海拔 3800m', en1: 'Plateau Expwy', en2: 'Elev. 3800m' },
    { code: 'G6', left: '念青雪山', right: '注意团雾', en1: 'Snowy Peaks', en2: 'Watch Fog' },
  ],
};

function signLegendForChunk(index: number, biome: RouteBiome, beforeTunnel: boolean): SignLegend | null {
  if (beforeTunnel) return {
    code: index >= 150 ? 'G6' : 'G2', left: '前方隧道', right: '保持车距',
    en1: 'Tunnel Ahead', en2: 'Keep Distance',
  };
  if (index % 4 !== 0 && index !== 2) return null;
  const list = BIOME_LEGENDS[biome];
  return list[positiveMod(Math.floor(index / 4), list.length)]!;
}

// 固定大小的直接映射缓存，地形网格对同一分段的密集采样不重复分配对象。
const segments: Array<RouteSegment | undefined> = new Array(256);

/**
 * 纯函数路线分段描述：严格由绝对分段索引 chunkIndex 决定，不消耗对局 RNG。
 * 隧道与跨线桥索引与 BiomeTimeline 保持同步，确保雨声遮蔽、曝光适应和隧道险情几何一致。
 */
export function segmentAt(chunkIndex: number): RouteSegment {
  const cached = segments[chunkIndex & 255];
  if (cached?.chunkIndex === chunkIndex) return cached;
  const key = chunkIndex;
  const centerS = (key + 0.5) * CHUNK;
  const routeBiome = routeBiomeAt(centerS);
  const coarseBiome = toCoarseBiome(routeBiome);
  const variant = hashChunk(key) & 7;
  const { enterS, exitS } = nextTunnelBounds(centerS);
  const hasTunnel = centerS >= enterS && centerS < exitS;
  const isTunnelEntrance = centerS === enterS + CHUNK/2;
  const isTunnelExit = centerS === exitS - CHUNK/2;
  const beforeTunnel = centerS === enterS - CHUNK/2;
  const hasBridgeSpan = routeBiome === 'bridge';
  const hasOverpass = !hasTunnel && !hasBridgeSpan && (OVERPASSES.has(key) || key >= 150 && variant === 4 && key % 15 !== 2);
  const hasFarmland = routeBiome === 'plain' && variant !== 0 || routeBiome === 'watertown';
  const clear = !hasTunnel && !hasOverpass;
  const hasEtcGantry = clear && (ETC.has(key) || key >= 150 && key % 15 === 2);
  const hasVms = clear && !hasEtcGantry && !beforeTunnel && positiveMod(key, 7) === 0;
  const hasSolarBarrier = !hasTunnel && (routeBiome === 'suburb' || routeBiome === 'logistics');
  const hasSpeedPole = clear && !hasEtcGantry && variant <= 2;
  const hasDistanceMarkings = clear && !hasEtcGantry && (key === 2 || variant === 3);

  return segments[key & 255] = Object.freeze({
    chunkIndex,
    key,
    routeBiome,
    coarseBiome,
    variant,
    hasTunnel,
    isTunnelEntrance,
    isTunnelExit,
    hasOverpass,
    hasFarmland,
    hasBridgeSpan,
    hasEtcGantry,
    hasVms,
    hasSolarBarrier,
    hasSpeedPole,
    hasDistanceMarkings,
    signLegend: hasTunnel || hasVms || hasEtcGantry ? null : signLegendForChunk(key, routeBiome, beforeTunnel),
  });
}

function biomeToBackdrop(biome: RouteBiome): RouteBackdropWeights {
  switch (biome) {
    case 'suburb':
      return { mountain: 0.15, suburb: 1.0, plain: 0.2, plateau: 0 };
    case 'logistics':
      return { mountain: 0.2, suburb: 0.78, plain: 0.3, plateau: 0 };
    case 'plain':
      return { mountain: 0.18, suburb: 0.08, plain: 1.0, plateau: 0 };
    case 'watertown':
      return { mountain: 0.35, suburb: 0.12, plain: 0.9, plateau: 0 };
    case 'bridge':
      return { mountain: 0.28, suburb: 0.32, plain: 0.85, plateau: 0 };
    case 'windhills':
      return { mountain: 0.78, suburb: 0.0, plain: 0.4, plateau: 0 };
    case 'mountain':
      return { mountain: 1.0, suburb: 0.0, plain: 0.1, plateau: 0.15 };
    case 'plateau':
      return { mountain: 1.0, suburb: 0.0, plain: 0.0, plateau: 1.0 };
  }
}

/** 平滑混合远景天际层权重（每 200 m 过渡，回放与倒车完全一致）。 */
export function routeBackdropWeights(s: number): RouteBackdropWeights {
  const step = 200;
  const dist = Math.max(0, s);
  const a = biomeToBackdrop(routeBiomeAt(dist - step * 0.5));
  const b = biomeToBackdrop(routeBiomeAt(dist + step * 0.5));
  const t = ((dist + step/2) % step) / step;
  const u = t * t * (3 - 2 * t);
  return {
    mountain: a.mountain + (b.mountain - a.mountain) * u,
    suburb: a.suburb + (b.suburb - a.suburb) * u,
    plain: a.plain + (b.plain - a.plain) * u,
    plateau: a.plateau + (b.plateau - a.plateau) * u,
  };
}
