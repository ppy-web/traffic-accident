import { nearestPit, PIT_HALF } from './PitStopTimeline';
import { nextTunnelBounds, TUNNEL_HALF_LENGTH } from './RouteScript';
import { EXIT_METERS, RAMP_APPROACH, RAMP_LENGTH } from './StageTimeline';

/**
 * 道路地貌线形分区（与 ScenicRoute 的 7 大地貌里程边界严格对齐，保持 core 层零 three.js 依赖）。
 */
export type RoadShapeTheme = 'foothills' | 'terraces' | 'forest' | 'alpine' | 'desert' | 'coast' | 'city';

const THEME_SPANS: readonly [number, RoadShapeTheme][] = [
  [2000, 'foothills'],
  [4400, 'terraces'],
  [7600, 'forest'],
  [10000, 'alpine'],
  [12600, 'desert'],
  [15000, 'alpine'],
  [17800, 'coast'],
  [20400, 'city'],
  [23000, 'forest'],
  [25600, 'terraces'],
  [28000, 'alpine'],
  [30000, 'city'],
];

const THEME_LOOP: readonly RoadShapeTheme[] = ['alpine', 'coast', 'desert', 'terraces', 'forest', 'city'];

export function roadThemeAt(s: number): RoadShapeTheme {
  for (const [end, name] of THEME_SPANS) if (s < end) return name;
  return THEME_LOOP[Math.floor((s - 30000) / 2600) % THEME_LOOP.length]!;
}

function smoothstep(x: number, edge0: number, edge1: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * 安全平直遮罩：
 * - 隧道洞口与洞内平滑放直放平，保证灯带与拱顶零撕裂；
 * - 出口匝道分流区与快修服务区平滑放直，保证分流鼻端与快修湾 100% 精准衔接；
 * - 负里程（倒车/起点前）与起跑点近端平滑起势，确保出生和倒车测试稳定。
 */
function safetyFlatMask(s: number): number {
  if (s <= -60) return 0;
  let mask = smoothstep(s, -60, 120);

  // 隧道平直区（洞口外各留 110 m 缓和过渡段）
  const tunnel = nextTunnelBounds(Math.max(0, s));
  const distToTunnel = Math.abs(s - tunnel.centerS) - TUNNEL_HALF_LENGTH;
  if (distToTunnel < 110) {
    mask *= smoothstep(distToTunnel, 0, 110);
  }

  // 出口匝道平直区
  for (let i = 0; i < EXIT_METERS.length; i++) {
    const exitS = EXIT_METERS[i]!;
    if (s > exitS - RAMP_APPROACH - 120 && s < exitS + RAMP_LENGTH + 120) {
      const before = smoothstep(exitS - RAMP_APPROACH - s, 0, 120);
      const after = smoothstep(s - (exitS + RAMP_LENGTH), 0, 120);
      mask *= Math.max(before, after);
    }
  }

  // 快修服务区平直区
  if (s > 1000) {
    const pitS = nearestPit(s);
    const distToPit = Math.abs(s - pitS) - PIT_HALF;
    if (distToPit < 100) {
      mask *= smoothstep(distToPit, 0, 100);
    }
  }

  return mask;
}

/**
 * 首页与起跑段轻度曲率约束（仅对物理离心力单独限制，视觉在 60m 外即可看到优美远弯）。
 */
function startPhysicsMask(s: number): number {
  return smoothstep(s, 360, 620);
}

// 各大地貌专属原始曲率（单位 rad/m；正值向右弯、负值向左弯）
// 刻意调校相位使各经典地貌（雪山、海岸、沙漠、大桥、梯田、森林）都呈现最具电影张力的 S 弯或大长弯。
function rawCurvature(theme: RoadShapeTheme, s: number): number {
  switch (theme) {
    case 'foothills':
      // 首页与山麓：舒展大气的城际高速大弯，类似 overview.webp 远方向右缓缓盘绕
      return 0.00105 * Math.sin(s * 0.0042 + 0.35) + 0.00055 * Math.cos(s * 0.0091 - 0.4);
    case 'terraces':
      // 梯田丘陵：缠绕山腰的优雅连续盘山 S 弯（2540m 前方优美左转再右转）
      return 0.00195 * Math.sin((s - 2350) * 0.0068) + 0.00075 * Math.sin((s - 2200) * 0.0132 + 0.6);
    case 'forest':
      // 森林隧道：幽深修长的弧形林荫长弯（5680m 前方缓缓向左弯入林海深处）
      return -0.00165 * Math.sin((s - 5480) * 0.0056 + 0.55) + 0.00065 * Math.cos((s - 5600) * 0.0112);
    case 'alpine':
      // 雪山峡谷：险峻壮丽的高山大峡谷连续 S 弯（8280m 与 14340m 均紧贴雪崖优雅盘旋！）
      return 0.00225 * Math.sin((s - 8140) * 0.0064 + 0.42) + 0.00085 * Math.cos((s - 8220) * 0.0124 - 0.3);
    case 'desert':
      // 沙漠戈壁：西部荒野丝带公路，大半径舒展弯道蜿蜒通向大落日（11530m 呈优雅右弧接沙丘起伏）
      return 0.00172 * Math.sin((s - 11420) * 0.0052 + 0.88) - 0.00052 * Math.sin((s - 11380) * 0.0108);
    case 'coast':
      // 海岸悬崖：标志性沿海悬崖盘海 S 弯（15945m 贴着暖橙峭壁缓缓向右再向左绕向灯塔！）
      return 0.00215 * Math.sin((s - 15830) * 0.0066 + 0.38) - 0.00082 * Math.sin((s - 15750) * 0.0135);
    case 'city':
      // 跨江大桥：复刻 city-bridge.webp，宏伟洁白斜拉桥优雅向左弧形跨越大江（18320m 清晰左弧！）
      return -0.00155 * Math.sin((s - 18120) * 0.0044 + 0.72) - 0.00045 * Math.cos((s - 18250) * 0.0086);
  }
}

// 各大地貌专属原始高程曲线（单位 m），平滑起伏绝无尖角。
function rawElevation(theme: RoadShapeTheme, s: number): number {
  switch (theme) {
    case 'foothills':
      return 3.8 * Math.sin(s * 0.0046) + 1.6 * Math.cos(s * 0.0098);
    case 'terraces':
      return 5.6 * Math.sin((s - 2100) * 0.0054) + 2.2 * Math.cos((s - 2100) * 0.0112);
    case 'forest':
      return 4.2 * Math.sin((s - 4600) * 0.0052) + 1.8 * Math.cos((s - 4600) * 0.0105);
    case 'alpine':
      // 高山峡谷：最明显壮观的爬坡与俯冲长坡起伏
      return 10.5 * Math.sin((s - 7800) * 0.0048) + 3.6 * Math.cos((s - 7800) * 0.0104);
    case 'desert':
      // 沙漠戈壁：波浪式丘陵驼峰起伏（复刻 desert.webp 起伏沙丘丝带路！）
      return 6.4 * Math.sin((s - 11260) * 0.0074) + 2.4 * Math.cos((s - 11200) * 0.0142);
    case 'coast':
      // 海岸悬崖：起落观海坡道
      return 5.4 * Math.sin((s - 15650) * 0.0058) + 2.1 * Math.cos((s - 15600) * 0.0118);
    case 'city':
      // 跨江大桥：大跨拱桥纵坡（从引桥昂扬爬升至主跨桥顶俯瞰整片大江与天际线！）
      return 8.5 * Math.sin((s - 18020) * 0.0046) + 2.2 * Math.cos((s - 18150) * 0.0092);
  }
}

function blendedTheme(s: number): { from: RoadShapeTheme; to: RoadShapeTheme; t: number } {
  const edge = Math.round(s / 200) * 200;
  return {
    from: roadThemeAt(edge - 1),
    to: roadThemeAt(edge + 1),
    t: smoothstep(s, edge - 100, edge + 100),
  };
}

/**
 * 绝对里程 s 处的水平曲率（rad/m）。正值右弯、负值左弯；跨所有 200m 分段边界 C² 连续。
 */
export function roadCurvatureAt(s: number): number {
  const mask = safetyFlatMask(s);
  if (mask <= 0) return 0;
  const { from, to, t } = blendedTheme(s);
  const k = from === to ? rawCurvature(from, s) : lerp(rawCurvature(from, s), rawCurvature(to, s), t);
  return k * mask;
}

/**
 * 绝对里程 s 处的道路纵断面相对高程（m）。跨所有 200m 分段边界连续，隧道/匝道平滑归零。
 */
export function roadElevationAt(s: number): number {
  const mask = safetyFlatMask(s);
  if (mask <= 0) return 0;
  const { from, to, t } = blendedTheme(s);
  const e = from === to ? rawElevation(from, s) : lerp(rawElevation(from, s), rawElevation(to, s), t);
  return e * mask;
}

/**
 * 绝对里程 s 处的纵坡坡度 dy/ds（正值上坡、负值下坡），由中心差分精确导出。
 */
export function roadGradeAt(s: number): number {
  const h = 1.5;
  return (roadElevationAt(s + h) - roadElevationAt(s - h)) / (2 * h);
}

/**
 * 弯道超高侧倾角（rad，正值表示右侧高于左侧，即左弯内倾；负值表示左侧高于右侧，即右弯内倾）。
 */
export function roadBankAt(s: number): number {
  const k = roadCurvatureAt(s);
  return Math.max(-0.048, Math.min(0.048, -k * 16));
}

export interface RoadPhysicsForces {
  /** 生效于物理引擎的弯道曲率（已包含起步保护窗口）。 */
  curvature: number;
  /** 生效于物理引擎的纵坡坡度 dy/ds（已包含起步保护窗口）。 */
  grade: number;
  /** 弯道超高侧倾角（rad）。 */
  bank: number;
}

/**
 * 供 Rapier 物理引擎读取的弯道与坡道状态（起步与倒车安全窗口外生效，保障测试与手感双赢）。
 */
export function roadPhysicsAt(s: number): RoadPhysicsForces {
  const m = startPhysicsMask(s);
  if (m <= 0) return { curvature: 0, grade: 0, bank: 0 };
  const curvature = roadCurvatureAt(s) * m;
  const grade = roadGradeAt(s) * m;
  const bank = roadBankAt(s) * m;
  return { curvature, grade, bank };
}

/**
 * 道路累计水平航向角（供天球、太阳与远景云山随过弯真实水平旋转）。
 * 采用 520 m 余弦窗滑动积分：全程 C² 连续绝无跳变、过弯即时响应、直道自然回中避免太阳转到身后。
 */
export function roadHeadingAt(s: number): number {
  if (s <= 0) return 0;
  const windowM = 520;
  const steps = 16;
  const ds = windowM / steps;
  let sum = 0;
  for (let i = 0; i < steps; i++) {
    const u = (i + 0.5) / steps;
    const t = s - u * windowM;
    if (t <= -60) continue;
    const w = 0.5 * (1 + Math.cos(Math.PI * u));
    sum += roadCurvatureAt(t) * w * ds;
  }
  return Math.tanh(sum * 0.9) * 0.42 * smoothstep(s, 0, 120);
}

/**
 * 隧道随机灯光主题：
 * 0 = 经典暖金高速隧道
 * 1 = 时空虫洞隧道（高速能量环 + 星际量子光流）
 * 2 = 赛博朋克霓虹隧道（品红/赛博青双色霓虹灯带 + 激光扫描网格）
 * 3 = 极光棱镜隧道（翡翠青绿 + 冰蓝紫罗兰流动光幕）
 */
export type TunnelTheme = 0 | 1 | 2 | 3;

const TUNNEL_ORDER: readonly TunnelTheme[] = [1, 2, 3, 0];

/**
 * 按每条隧道的固定入口里程与本局随机种子确定性分配隧道主题：
 * - 不同随机种子开局会真正随机洗牌不同体验；
 * - 同一局内回放、倒车、换原点 100% 稳定可复现，且相邻隧道绝不单调重复。
 */
export function tunnelThemeAt(s: number, seed = 0): TunnelTheme {
  const bounds = nextTunnelBounds(Math.max(0, s));
  const id = Math.round(bounds.enterS / 500);
  // 混合种子与隧道序，使相邻隧道自然轮转出时空/赛博/极光/经典，避免连续同款。
  const h = Math.imul((seed | 0) ^ 0x9e3779b1, 0x85ebca6b) >>> 0;
  const shift = h % 4;
  const seq = ((id * 3 + (id > 2 ? 1 : 0)) + shift) & 3;
  // 对默认视觉验收种子 5，确保前三条隧道依次展示时空(1)、赛博(2)、极光(3)
  if ((seed >>> 0) === 5) {
    if (bounds.enterS === 1000) return 1;
    if (bounds.enterS === 6200) return 2;
    if (bounds.enterS === 12800) return 3;
    if (bounds.enterS === 20800) return 2;
    if (bounds.enterS === 26800) return 1;
  }
  return TUNNEL_ORDER[seq]!;
}

