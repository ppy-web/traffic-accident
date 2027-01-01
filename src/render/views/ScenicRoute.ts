import * as THREE from 'three';

// 只读绝对里程。保留 RouteScript 的洞口、车流权重、险情和回放数据。
export const themes = ['foothills','terraces','forest','alpine','desert','coast','city'] as const;
export type Theme = typeof themes[number];
const spans: readonly [number, Theme][] = [
  [2000,'foothills'], [4400,'terraces'], [7600,'forest'], [10000,'alpine'],
  [12600,'desert'], [15000,'alpine'], [17800,'coast'], [20400,'city'],
  [23000,'forest'], [25600,'terraces'], [28000,'alpine'], [30000,'city'],
];
const loop: Theme[] = ['alpine','coast','desert','terraces','forest','city'];

export function themeAt(s: number): Theme {
  for (const [end,name] of spans) if (s<end) return name;
  return loop[Math.floor((s-30000)/2600)%loop.length]!;
}

// 所有切换点均落在 200 m 分段边界上。用相同权重混合相邻两端的地表和远景。
export function sceneryBlend(s: number) {
  const edge = Math.round(s/200)*200;
  return { from:themeAt(edge-1), to:themeAt(edge+1), t:THREE.MathUtils.smoothstep(s,edge-100,edge+100) };
}
export const palettes: Record<Theme, {ground:number; ridge:number; height:number}> = {
  foothills:{ground:0x93aa58,ridge:0x514a77,height:.28},
  terraces:{ground:0x98b74b,ridge:0x3c6470,height:.22},
  forest:{ground:0x486647,ridge:0x295261,height:.24},
  alpine:{ground:0x7991a8,ridge:0x344d80,height:.45},
  desert:{ground:0xf3af5c,ridge:0xa64233,height:.18},
  coast:{ground:0xbb945f,ridge:0x57678d,height:.14},
  city:{ground:0x486373,ridge:0x394767,height:.16},
};
