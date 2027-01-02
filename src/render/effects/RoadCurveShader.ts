import * as THREE from 'three';
import { roadBankAt, roadCurvatureAt, roadElevationAt, roadGradeAt } from '../../core/world/RoadCurve';

const LUT_COUNT = 65;
const LUT_BACK_SLOTS = 16; // 覆盖后方 -160 m 至前方 +480 m
const LUT_STEP = 10; // 每 10 m 一个精确积分节点
const LUT_MIN_U = -LUT_BACK_SLOTS * LUT_STEP; // -160 m
const LUT_MAX_U = (LUT_COUNT - 1 - LUT_BACK_SLOTS) * LUT_STEP; // +480 m

const curveTable: THREE.Vector4[] = Array.from({ length: LUT_COUNT }, () => new THREE.Vector4());
const curveSlopeEnd = new THREE.Vector4(); // .xy = 前向末尾切线(dx/du, dy/du), .zw = 后向末尾切线(dx/du, dy/du)

export const ROAD_CURVE_UNIFORMS = {
  uCurveEnabled: { value: 1 },
  uCurveOriginZ: { value: 0 },
  uCurveLUT: { value: curveTable },
  uCurveEndSlope: { value: curveSlopeEnd },
};

export interface RoadCurveSample {
  /** 水平弯曲偏移 dx（m） */
  dx: number;
  /** 垂直起伏偏移 dy（m） */
  dy: number;
  /** 相对参考点的道路切线偏航角（rad，正值表示向右弯转，绕 Y 轴角为 -yaw） */
  yaw: number;
  /** 相对参考点的道路纵坡角差（rad，正值表示抬头爬坡） */
  pitch: number;
  /** 相对参考点的弯道超高侧倾差（rad） */
  bank: number;
}

let enabledNow = true;
let originZNow = 0;
let refGradeNow = 0;
let refBankNow = 0;
const lutPitch = new Float32Array(LUT_COUNT);

/**
 * 每帧更新一次 65 点精确道路曲率与高程采样表（耗时 < 0.02 ms）。
 * GPU 静态大世界着色器与 CPU 动态车流/路灯共用同一份 LUT，保证车轮与路面零毫米误差。
 */
export function updateRoadCurveFrame(refZ: number, refS: number, enabled: boolean): void {
  enabledNow = enabled;
  originZNow = refZ;
  ROAD_CURVE_UNIFORMS.uCurveEnabled.value = enabled ? 1 : 0;
  ROAD_CURVE_UNIFORMS.uCurveOriginZ.value = refZ;

  if (!enabled) {
    refGradeNow = 0;
    refBankNow = 0;
    for (let i = 0; i < LUT_COUNT; i++) {
      curveTable[i]!.set(0, 0, 0, 0);
      lutPitch[i] = 0;
    }
    curveSlopeEnd.set(0, 0, 0, 0);
    return;
  }

  const e0 = roadElevationAt(refS);
  const g0 = roadGradeAt(refS);
  const b0 = roadBankAt(refS);
  refGradeNow = g0;
  refBankNow = b0;

  // 基准点 u = 0（索引 LUT_BACK_SLOTS）处位移、偏航、相对坡度与相对超高均为精确 0。
  curveTable[LUT_BACK_SLOTS]!.set(0, 0, 0, 0);
  lutPitch[LUT_BACK_SLOTS] = 0;

  // 向前（u > 0）二重数值积分：每 10 m 分 2 子步（5 m 梯形积分）确保 S 弯平滑无折点。
  let dx = 0;
  let yaw = 0;
  for (let i = LUT_BACK_SLOTS + 1; i < LUT_COUNT; i++) {
    const uPrev = (i - 1 - LUT_BACK_SLOTS) * LUT_STEP;
    const sub = 2;
    const h = LUT_STEP / sub;
    for (let j = 0; j < sub; j++) {
      const sMid = refS + uPrev + (j + 0.5) * h;
      const k = roadCurvatureAt(sMid);
      const yawNext = yaw + k * h;
      dx += Math.sin((yaw + yawNext) * 0.5) * h;
      yaw = yawNext;
    }
    const u = (i - LUT_BACK_SLOTS) * LUT_STEP;
    const s = refS + u;
    const dy = roadElevationAt(s) - e0 - u * g0;
    const relBank = roadBankAt(s) - b0;
    curveTable[i]!.set(dx, dy, yaw, relBank);
    lutPitch[i] = Math.atan(roadGradeAt(s) - g0);
  }

  // 向后（u < 0）二重数值积分（覆盖三面后视镜视野）。
  dx = 0;
  yaw = 0;
  for (let i = LUT_BACK_SLOTS - 1; i >= 0; i--) {
    const uPrev = (i + 1 - LUT_BACK_SLOTS) * LUT_STEP;
    const sub = 2;
    const h = LUT_STEP / sub;
    for (let j = 0; j < sub; j++) {
      const sMid = refS + uPrev - (j + 0.5) * h;
      const k = roadCurvatureAt(sMid);
      const yawNext = yaw - k * h;
      dx -= Math.sin((yaw + yawNext) * 0.5) * h;
      yaw = yawNext;
    }
    const u = (i - LUT_BACK_SLOTS) * LUT_STEP;
    const s = refS + u;
    const dy = roadElevationAt(s) - e0 - u * g0;
    const relBank = roadBankAt(s) - b0;
    curveTable[i]!.set(dx, dy, yaw, relBank);
    lutPitch[i] = Math.atan(roadGradeAt(s) - g0);
  }

  // 末端切线斜率，供超出 [-160m, +480m] 的极远地标/远山自然外推，防止边缘折断。
  const fLast = curveTable[LUT_COUNT - 1]!;
  const fPrev = curveTable[LUT_COUNT - 2]!;
  const bFirst = curveTable[0]!;
  const bNext = curveTable[1]!;
  curveSlopeEnd.set(
    (fLast.x - fPrev.x) / LUT_STEP,
    (fLast.y - fPrev.y) / LUT_STEP,
    (bNext.x - bFirst.x) / LUT_STEP,
    (bNext.y - bFirst.y) / LUT_STEP,
  );
}

/** CPU 端精确查询相对当前帧基准点在世界 z 处的弯曲偏移、切线角、坡度角与超高角。 */
export function sampleRoadCurveAtWorldZ(worldZ: number, out: RoadCurveSample): RoadCurveSample {
  if (!enabledNow) {
    out.dx = out.dy = out.yaw = out.pitch = out.bank = 0;
    return out;
  }
  const u = originZNow - worldZ;
  if (u <= LUT_MIN_U) {
    const du = u - LUT_MIN_U;
    const v = curveTable[0]!;
    out.dx = v.x + curveSlopeEnd.z * du;
    out.dy = v.y + curveSlopeEnd.w * du;
    out.yaw = v.z;
    out.pitch = lutPitch[0]!;
    out.bank = v.w;
    return out;
  }
  if (u >= LUT_MAX_U) {
    const du = u - LUT_MAX_U;
    const v = curveTable[LUT_COUNT - 1]!;
    out.dx = v.x + curveSlopeEnd.x * du;
    out.dy = v.y + curveSlopeEnd.y * du;
    out.yaw = v.z;
    out.pitch = lutPitch[LUT_COUNT - 1]!;
    out.bank = v.w;
    return out;
  }
  const f = (u - LUT_MIN_U) / LUT_STEP;
  const idx = Math.min(LUT_COUNT - 2, Math.max(0, Math.floor(f)));
  const frac = f - idx;
  const a = curveTable[idx]!;
  const b = curveTable[idx + 1]!;
  out.dx = a.x + (b.x - a.x) * frac;
  out.dy = a.y + (b.y - a.y) * frac;
  out.yaw = a.z + (b.z - a.z) * frac;
  out.pitch = lutPitch[idx]! + (lutPitch[idx + 1]! - lutPitch[idx]!) * frac;
  out.bank = a.w + (b.w - a.w) * frac;
  return out;
}

export function currentRoadFrameGrade(): number {
  return enabledNow ? refGradeNow : 0;
}

export function currentRoadFrameBank(): number {
  return enabledNow ? refBankNow : 0;
}

/** 供自定义 ShaderMaterial 直接复用的 GLSL 弯道采样函数片段。 */
export const ROAD_CURVE_PARS_GLSL = /* glsl */ `
uniform float uCurveEnabled;
uniform float uCurveOriginZ;
uniform vec4 uCurveLUT[${LUT_COUNT}];
uniform vec4 uCurveEndSlope;

vec4 sampleRoadCurve(float u) {
  if (uCurveEnabled < 0.5) return vec4(0.0);
  if (u <= ${LUT_MIN_U.toFixed(1)}) {
    vec4 v = uCurveLUT[0];
    float du = u - ${LUT_MIN_U.toFixed(1)};
    return vec4(v.x + uCurveEndSlope.z * du, v.y + uCurveEndSlope.w * du, v.z, v.w);
  }
  if (u >= ${LUT_MAX_U.toFixed(1)}) {
    vec4 v = uCurveLUT[${LUT_COUNT - 1}];
    float du = u - ${LUT_MAX_U.toFixed(1)};
    return vec4(v.x + uCurveEndSlope.x * du, v.y + uCurveEndSlope.y * du, v.z, v.w);
  }
  float f = (u - ${LUT_MIN_U.toFixed(1)}) * ${(1 / LUT_STEP).toFixed(4)};
  int idx = int(floor(f));
  float frac = f - float(idx);
  return mix(uCurveLUT[idx], uCurveLUT[idx + 1], frac);
}

vec3 bendWorldPosition(vec3 wp) {
  vec4 rc = sampleRoadCurve(uCurveOriginZ - wp.z);
  float roadX = clamp(wp.x, -18.0, 18.0);
  return vec3(wp.x + rc.x, wp.y + rc.y + roadX * rc.w, wp.z);
}
`;

const bentMaterials = new WeakSet<THREE.Material>();

/**
 * 为标准 Three.js 内置材质（Lambert / Standard / Basic / Physical）安全注入全局弯道与纵坡投影。
 * 保留材质原有的 customProgramCacheKey 与 onBeforeCompile，不破坏自定义光照/标线/贴图逻辑。
 */
export function applyRoadCurveToMaterial<T extends THREE.Material>(mat: T): T {
  if (bentMaterials.has(mat)) return mat;
  bentMaterials.add(mat);
  const prevKey = mat.customProgramCacheKey.bind(mat);
  const prevCompile = mat.onBeforeCompile.bind(mat);
  mat.customProgramCacheKey = () => prevKey() + '-roadcurve-v1';
  mat.onBeforeCompile = (shader, renderer) => {
    prevCompile(shader, renderer);
    Object.assign(shader.uniforms, ROAD_CURVE_UNIFORMS);
    shader.vertexShader = ROAD_CURVE_PARS_GLSL + '\n' + shader.vertexShader.replace(
      '#include <project_vertex>',
      `
      vec4 rcWorld = vec4( transformed, 1.0 );
      #ifdef USE_INSTANCING
        rcWorld = instanceMatrix * rcWorld;
      #endif
      rcWorld = modelMatrix * rcWorld;
      rcWorld.xyz = bendWorldPosition(rcWorld.xyz);
      vec4 mvPosition = viewMatrix * rcWorld;
      gl_Position = projectionMatrix * mvPosition;
      `,
    );
  };
  mat.needsUpdate = true;
  return mat;
}

/**
 * 批量对整棵场景子树应用道路弯道投影，并可选关闭局部包围盒裁剪（防止急弯远处路段被误裁）。
 */
export function applyRoadCurveToObject(root: THREE.Object3D, disableFrustumCull = true): void {
  root.traverse(obj => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.Points) {
      if (disableFrustumCull) obj.frustumCulled = false;
      const mat = obj.material;
      if (Array.isArray(mat)) {
        for (const m of mat) applyRoadCurveToMaterial(m);
      } else if (mat) {
        applyRoadCurveToMaterial(mat);
      }
    }
  });
}
