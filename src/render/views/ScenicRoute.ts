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

export interface ThemePalette {
  ground: number;
  ridge: number;
  ridgeFar: number;
  height: number;
  skyLow: number;
  skyMid: number;
  skyHigh: number;
  fog: number;
  sunDir: readonly [number, number, number];
  sunSize: number;
  sunColor: number;
  sunGlow: number;
  sunLight: number;
  skyLight: number;
  groundLight: number;
  lightDir: readonly [number, number, number];
  cloudLit: number;
  cloudShadow: number;
  cloudRim: number;
  /** 0=常规群山, 1=雪山锯齿, 2=沙漠平顶方山, 3=海岸右侧开阔, 4=海湾低山 */
  snow: number;
  mesa: number;
  openRight: number;
  openLeft: number;
  duskWarmth: number;
}

export const palettes: Record<Theme, ThemePalette> = {
  // 对标 overview.webp：黄金暮光山麓、蜜桃地平线 + 暮紫蓝天空 + 优雅蓝紫群山 + 青翠起伏绿坡
  foothills: {
    ground: 0x7da34f,
    ridge: 0x4b5288,
    ridgeFar: 0x796d9f,
    height: 0.27,
    skyLow: 0xffb36c,
    skyMid: 0x7580c2,
    skyHigh: 0x354d8a,
    fog: 0xf1b288,
    sunDir: [0.22, 0.145, -1],
    sunSize: 0.046,
    sunColor: 0xffe49c,
    sunGlow: 0xff8f44,
    sunLight: 0xffdfad,
    skyLight: 0xc2d8ff,
    groundLight: 0x8f836d,
    lightDir: [42, 27, -30],
    cloudLit: 0xfff0e4,
    cloudShadow: 0x897ca8,
    cloudRim: 0xff9a58,
    snow: 0,
    mesa: 0,
    openRight: 0.22,
    openLeft: 0,
    duskWarmth: 0.68,
  },
  // 田园梯田：明媚暖阳晴空、柔和奶油山雾、青绿金黄层叠
  terraces: {
    ground: 0x86ad4a,
    ridge: 0x4c737c,
    ridgeFar: 0x799aa1,
    height: 0.25,
    skyLow: 0xffdfb0,
    skyMid: 0x6ba7df,
    skyHigh: 0x2968ae,
    fog: 0xebdcb9,
    sunDir: [0.25, 0.21, -1],
    sunSize: 0.044,
    sunColor: 0xfff5cb,
    sunGlow: 0xffcb70,
    sunLight: 0xfff2cf,
    skyLight: 0xc9e4ff,
    groundLight: 0x929b6d,
    lightDir: [46, 36, -24],
    cloudLit: 0xfffaf2,
    cloudShadow: 0x9ab5d4,
    cloudRim: 0xffe1aa,
    snow: 0,
    mesa: 0,
    openRight: 0,
    openLeft: 0,
    duskWarmth: 0.25,
  },
  // 森林隧道：苍翠林间晨光、清新蓝绿薄雾、穿透树冠的金色斜阳
  forest: {
    ground: 0x4d7b46,
    ridge: 0x2f6069,
    ridgeFar: 0x5c8c90,
    height: 0.26,
    skyLow: 0xd9f0d2,
    skyMid: 0x67aac8,
    skyHigh: 0x235f86,
    fog: 0xc7e0c8,
    sunDir: [0.16, 0.27, -1],
    sunSize: 0.040,
    sunColor: 0xfff9db,
    sunGlow: 0xd8f2a8,
    sunLight: 0xfff5cc,
    skyLight: 0xc2e6df,
    groundLight: 0x5d7f57,
    lightDir: [36, 40, -24],
    cloudLit: 0xf7fff6,
    cloudShadow: 0x8fb3c2,
    cloudRim: 0xe6f4c6,
    snow: 0,
    mesa: 0,
    openRight: 0,
    openLeft: 0,
    duskWarmth: 0.15,
  },
  // 对标 snow-canyon.webp：深冷冰川蓝阴影 + 纯净雪冠 + 远谷暖金琥珀霞光
  alpine: {
    ground: 0x9bb7d4,
    ridge: 0x2d487d,
    ridgeFar: 0x5b76a8,
    height: 0.48,
    skyLow: 0xffd2a8,
    skyMid: 0x7c9fd0,
    skyHigh: 0x2d4d85,
    fog: 0xc9d7ec,
    sunDir: [0.35, 0.155, -1],
    sunSize: 0.042,
    sunColor: 0xffebb8,
    sunGlow: 0xffa65e,
    sunLight: 0xffebd0,
    skyLight: 0xb5d6ff,
    groundLight: 0x5d78a6,
    lightDir: [48, 28, -26],
    cloudLit: 0xfff2e4,
    cloudShadow: 0x768fb8,
    cloudRim: 0xffb878,
    snow: 1,
    mesa: 0,
    openRight: 0,
    openLeft: 0,
    duskWarmth: 0.55,
  },
  // 对标 desert.webp：超大醇厚黄金落日居中、珊瑚玫瑰暮空、亮金沙丘与浓郁砖红岩柱
  desert: {
    ground: 0xf5be58,
    ridge: 0x9b3733,
    ridgeFar: 0xac5568,
    height: 0.24,
    skyLow: 0xffad52,
    skyMid: 0xd17278,
    skyHigh: 0x4c457d,
    fog: 0xf2a362,
    sunDir: [0.01, 0.148, -1],
    sunSize: 0.098,
    sunColor: 0xffd76b,
    sunGlow: 0xff8a36,
    sunLight: 0xffd896,
    skyLight: 0xe6c3e2,
    groundLight: 0xc9894c,
    lightDir: [44, 26, -26],
    cloudLit: 0xffcb94,
    cloudShadow: 0x7a4e7c,
    cloudRim: 0xff8644,
    snow: 0,
    mesa: 1,
    openRight: 0,
    openLeft: 0,
    duskWarmth: 0.92,
  },
  // 对标 coast-cliff.webp：暖金琥珀落日、清透柔和暮蓝、暖橙峭壁 + 宝石波浪大海
  coast: {
    ground: 0xc78950,
    ridge: 0x696d96,
    ridgeFar: 0x998aa8,
    height: 0.24,
    skyLow: 0xffd399,
    skyMid: 0x8ea9ce,
    skyHigh: 0x4c6b9e,
    fog: 0xf3c89f,
    sunDir: [0.33, 0.125, -1],
    sunSize: 0.056,
    sunColor: 0xfff1be,
    sunGlow: 0xffae63,
    sunLight: 0xffe7b8,
    skyLight: 0xc8deff,
    groundLight: 0xa18771,
    lightDir: [46, 26, -26],
    cloudLit: 0xfff4e0,
    cloudShadow: 0x9a8db3,
    cloudRim: 0xffb772,
    snow: 0,
    mesa: 0,
    openRight: 0.84,
    openLeft: 0,
    duskWarmth: 0.78,
  },
  // 对标 city-bridge.webp：深青黛高空 + 左侧炽热珊瑚红晚霞 + 蔚蓝大江与璀璨天际线
  city: {
    ground: 0x2c5678,
    ridge: 0x2f486d,
    ridgeFar: 0x4d5e80,
    height: 0.19,
    skyLow: 0xff8554,
    skyMid: 0x476585,
    skyHigh: 0x163950,
    fog: 0xd48e7e,
    sunDir: [-0.36, 0.088, -1],
    sunSize: 0.052,
    sunColor: 0xffe291,
    sunGlow: 0xff5f33,
    sunLight: 0xffcfa6,
    skyLight: 0x9bc4ed,
    groundLight: 0x5c6b8a,
    lightDir: [-44, 25, -26],
    cloudLit: 0xffa680,
    cloudShadow: 0x3b4d6e,
    cloudRim: 0xff6e40,
    snow: 0,
    mesa: 0,
    openRight: 0.55,
    openLeft: 0.35,
    duskWarmth: 0.92,
  },
};

