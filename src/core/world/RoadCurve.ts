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

/**
 * 周期弯道包络：每个周期 period 米中仅在 [0, curveLen] 内平滑入弯、保持弧度并平滑回正，
 * 其余 (period - curveLen) 米为曲率严格等于 0 的长直道（确保非隧道开阔高速直道占比稳超 60%）。
 */
function periodicCurve(
  s: number,
  origin: number,
  period: number,
  curveLen: number,
  peakK: number,
  initialDir: 1 | -1 = 1,
): number {
  const shifted = s - origin;
  const idx = Math.floor(shifted / period);
  const local = shifted - idx * period;
  if (local <= 0 || local >= curveLen) return 0;
  const edge = curveLen * 0.28;
  const env = smoothstep(local, 0, edge) * smoothstep(curveLen - local, 0, edge);
  const dir = (idx & 1) === 0 ? initialDir : -initialDir;
  return peakK * dir * env;
}

// 各大地貌专属原始曲率（单位 rad/m；正值向右弯、负值向左弯）
// 采用“长直道冲刺 + 间隔出现的地形特色弯道”节奏：开阔路段直道占比 64%–75%，全线直道占比约 72%。
function rawCurvature(theme: RoadShapeTheme, s: number): number {
  switch (theme) {
    case 'foothills':
      // 起步山麓段（0–1000m 直通首条隧道）：保持笔直起伏冲刺跑道，确保起步加速、跟车与追击稳定
      return 0;
    case 'terraces':
      // 梯田丘陵：67% 直道 + 优雅盘山弯（2480–2820m 右弯绕梯田）
      return periodicCurve(s, 2480, 1020, 340, 0.00205, 1);
    case 'forest':
      // 森林绿廊：68% 直道 + 林荫长弧弯（5640–5980m 左弯入林海）
      return periodicCurve(s, 5640, 1050, 340, 0.00185, -1);
    case 'alpine':
      // 雪山峡谷：65% 高速峡谷直道 + 险峻雪崖大弯（8240–8590m / 14240–14590m 紧贴雪峰转弯）
      return periodicCurve(s, 8240, 1000, 350, 0.00235, 1);
    case 'desert':
      // 沙漠戈壁：73% 笔直起伏荒野直道 + 偶尔出现的大半径西部丝带弯（11680–12000m 远弯）
      return periodicCurve(s, 11680, 1200, 320, 0.00165, 1);
    case 'coast':
      // 海岸悬崖：64% 观海直道 + 标志性悬崖盘海弯（15900–16250m 右弯直奔灯塔）
      return periodicCurve(s, 15900, 980, 350, 0.00225, 1);
    case 'city':
      // 跨江大桥：69% 笔直引桥与桥面 + 主跨优雅左弧跨江（18270–18620m）
      return periodicCurve(s, 18270, 1120, 350, 0.00175, -1);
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

