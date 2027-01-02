import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
export const { lerp, smoothstep } = THREE.MathUtils;

/** 不等距型线的三次 Hermite 插值。转折处使用零斜率，车身轮廓不会越过设计宽度。 */
export function profile(rows: readonly number[][], column: number) {
  const slope = (i: number) => (rows[i + 1]![column]! - rows[i]![column]!) / (rows[i + 1]![0]! - rows[i]![0]!);
  const last = rows.length - 1;
  const tangents = rows.map((_, i) => {
    if (i === 0 || i === last) return slope(i === 0 ? 0 : i - 1);
    const a = slope(i - 1), b = slope(i);
    return a * b <= 0 ? 0 : 2 * a * b / (a + b);
  });
  return (z: number) => {
    let i = 0;
    while (i < last - 1 && rows[i + 1]![0]! < z) i++;
    const a = rows[i]!, b = rows[i + 1]!;
    const span = b[0]! - a[0]!;
    const t = THREE.MathUtils.clamp((z - a[0]!) / span, 0, 1);
    return lerp(a[column]!, b[column]!, t * t * (3 - 2 * t))
      + t * (1 - t) * span * ((1 - t) * tangents[i]! - t * tangents[i + 1]!);
  };
}

export function finish(color: number, metalness = .4, roughness = .3, name = '') {
  return new THREE.MeshStandardMaterial({ color, metalness, roughness, name, side: THREE.DoubleSide });
}

/** 带汽车清漆层的物理材质（继承自 MeshStandardMaterial，与 BodyDamage 着色器完全兼容）。 */
export function clearcoatFinish(
  color: THREE.ColorRepresentation,
  metalness: number,
  roughness: number,
  clearcoat: number,
  clearcoatRoughness: number,
  name = '',
) {
  return new THREE.MeshPhysicalMaterial({
    color,
    metalness,
    roughness,
    clearcoat,
    clearcoatRoughness,
    name,
    side: THREE.DoubleSide,
  });
}

let cachedCarbonMap: THREE.CanvasTexture | undefined;

/** 程序化 2×2 斜纹编织湿碳纤维材质（零外链，自带清漆层）。 */
export function carbonFinish(repeatX = 10, repeatY = 3) {
  if (!cachedCarbonMap) {
    const s = 64;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = s;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#0e1116';
    ctx.fillRect(0, 0, s, s);
    // 2×2 斜纹碳纤维经纬交错块
    const cell = 8;
    for (let y = 0; y < s; y += cell) {
      for (let x = 0; x < s; x += cell) {
        const phase = ((x / cell) + (y / cell)) % 4;
        const grad = phase < 2
          ? ctx.createLinearGradient(x, y, x + cell, y)
          : ctx.createLinearGradient(x, y, x, y + cell);
        if (phase < 2) {
          grad.addColorStop(0, '#12161c');
          grad.addColorStop(0.5, '#343c47');
          grad.addColorStop(1, '#12161c');
        } else {
          grad.addColorStop(0, '#0c0f14');
          grad.addColorStop(0.5, '#222831');
          grad.addColorStop(1, '#0c0f14');
        }
        ctx.fillStyle = grad;
        ctx.fillRect(x + 0.5, y + 0.5, cell - 1, cell - 1);
      }
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 4;
    cachedCarbonMap = tex;
  }
  const map = cachedCarbonMap.clone();
  map.needsUpdate = true;
  map.repeat.set(repeatX, repeatY);
  const mat = new THREE.MeshPhysicalMaterial({
    map,
    color: 0xffffff,
    metalness: .36,
    roughness: .28,
    clearcoat: 1.0,
    clearcoatRoughness: .06,
    side: THREE.DoubleSide,
  });
  mat.envMapIntensity = 1.45;
  return mat;
}

/** 把折线顶点做小半径圆角细分，既保留锐利转折又不产生尖刺。 */
export function roundedLoop(pts: readonly (readonly [number, number])[], cornerRatio = 0.16, arcSteps = 3): THREE.Vector2[] {
  const n = pts.length;
  const out: THREE.Vector2[] = [];
  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n]!;
    const curr = pts[i]!;
    const next = pts[(i + 1) % n]!;
    const v1x = prev[0] - curr[0], v1y = prev[1] - curr[1];
    const v2x = next[0] - curr[0], v2y = next[1] - curr[1];
    const d1 = Math.hypot(v1x, v1y), d2 = Math.hypot(v2x, v2y);
    const r = Math.min(d1, d2) * cornerRatio;
    if (r < 1e-4) {
      out.push(new THREE.Vector2(curr[0], curr[1]));
      continue;
    }
    const p1x = curr[0] + (v1x / d1) * r, p1y = curr[1] + (v1y / d1) * r;
    const p2x = curr[0] + (v2x / d2) * r, p2y = curr[1] + (v2y / d2) * r;
    for (let s = 0; s <= arcSteps; s++) {
      const t = s / arcSteps;
      const omt = 1 - t;
      out.push(new THREE.Vector2(
        omt * omt * p1x + 2 * omt * t * curr[0] + t * t * p2x,
        omt * omt * p1y + 2 * omt * t * curr[1] + t * t * p2y,
      ));
    }
  }
  return out;
}

/** 按材质合批，同一套轮辋几何可以在四个轮心复用。只在第一次选择车型时生成。 */
export class Coachwork {
  private readonly groups = new Map<THREE.Material, THREE.BufferGeometry[]>();
  readonly detailScale: number;

  constructor(readonly reduced = false, detailScale?: number) {
    this.detailScale = detailScale ?? (reduced ? 0.5 : 1);
  }

  add(mat: THREE.Material, geo: THREE.BufferGeometry): void {
    const batch = this.groups.get(mat) ?? [];
    // 合并前统一使用索引几何，避免把曲面网格展开成大量重复的顶点。
    if (!geo.index) geo.setIndex(Array.from({ length: geo.getAttribute('position').count }, (_, i) => i));
    batch.push(geo);
    this.groups.set(mat, batch);
  }

  box(mat: THREE.Material, center: THREE.Vector3, size: THREE.Vector3, corner = 0,
    rotation?: THREE.Euler): void {
    const useRounded = corner > 0 && (this.detailScale >= 0.5 || (Math.max(size.x, size.y, size.z) >= 1.5 && corner >= 0.06));
    const geo = useRounded
      ? new RoundedBoxGeometry(size.x, size.y, size.z, this.reduced ? 1 : 2, corner)
      : new THREE.BoxGeometry(size.x, size.y, size.z);
    if (rotation) geo.applyQuaternion(new THREE.Quaternion().setFromEuler(rotation));
    this.add(mat, geo.translate(center.x, center.y, center.z));
  }

  tube(mat: THREE.Material, points: THREE.Vector3[], radius: number, closed = false,
    segments = Math.max(3, points.length * 2)): void {
    if (this.detailScale < 0.5 && radius <= 0.0032) return;
    const scale = this.detailScale < 0.5 ? this.detailScale : this.reduced ? 0.55 : 1;
    const count = scale < 1 ? Math.max(3, Math.round(segments * scale)) : segments;
    const radial = this.detailScale < 0.5 ? 3 : this.reduced ? 4 : 6;
    this.add(mat, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, closed), count, radius, radial, closed));
  }

  line(mat: THREE.Material, n: number, radius: number, point: (t: number) => THREE.Vector3): void {
    if (this.detailScale < 0.5 && radius <= 0.0032) return;
    this.tube(mat, Array.from({ length: n + 1 }, (_, i) => point(i / n)), radius, false, n);
  }

  /** 用折线直接生成平滑圆管（避免 CatmullRom 在急转弯处过冲鼓包）。 */
  polyline(mat: THREE.Material, points: THREE.Vector3[], radius: number, closed = false): void {
    if (this.detailScale < 0.5 && radius <= 0.0032) return;
    const path = new THREE.CurvePath<THREE.Vector3>();
    const end = closed ? points.length : points.length - 1;
    for (let i = 0; i < end; i++) {
      const a = points[i]!;
      const b = points[(i + 1) % points.length]!;
      if (a.distanceToSquared(b) > 1e-8) path.add(new THREE.LineCurve3(a, b));
    }
    if (!path.curves.length) return;
    const radial = this.detailScale < 0.5 ? 3 : this.reduced ? 4 : 6;
    const scale = this.detailScale < 0.5 ? Math.max(0.45, this.detailScale * 1.4) : this.reduced ? 0.7 : 1;
    const segs = scale < 1 ? Math.max(4, Math.round(path.curves.length * scale)) : Math.max(4, path.curves.length);
    this.add(mat, new THREE.TubeGeometry(path, segs, radius, radial, closed));
  }

  skin(mat: THREE.Material, nx: number, ny: number, point: (u: number, t: number) => THREE.Vector3): void {
    if (this.detailScale < 1) {
      if (nx > 2) nx = Math.max(2, Math.ceil(nx * this.detailScale));
      if (ny > 2) ny = Math.max(2, Math.ceil(ny * this.detailScale));
    }
    const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
    for (let y = 0; y <= ny; y++) {
      for (let x = 0; x <= nx; x++) {
        const u = x / nx, t = y / ny;
        const p = point(u, t);
        positions.push(p.x, p.y, p.z);
        uvs.push(u, t);
        if (x && y) {
          const i = y * (nx + 1) + x;
          indices.push(i - nx - 2, i - nx - 1, i, i - nx - 2, i, i - 1);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    this.add(mat, geo);
  }

  /** 将带圆角的 2D 闭合多边形投影到车身曲面上，支持精确尖角与无畸变外缘框线。 */
  polygon(
    mat: THREE.Material,
    pts: readonly (readonly [number, number])[],
    project: (x: number, y: number, inset?: number) => THREE.Vector3,
    options?: { corner?: number; border?: THREE.Material; radius?: number; ringSteps?: number; radialSteps?: number },
  ): void {
    const raw = roundedLoop(pts, options?.corner ?? 0.16, this.reduced ? 1 : (options?.ringSteps ?? 3));
    // 过滤重合或极近顶点，彻底避免 TubeGeometry 在拐角处 Frenet 标架翻转形成黑疙瘩
    const loop: THREE.Vector2[] = [];
    for (const p of raw) {
      const prev = loop[loop.length - 1];
      if (!prev || prev.distanceToSquared(p) > 1e-6) loop.push(p);
    }
    if (loop.length > 2 && loop[0]!.distanceToSquared(loop[loop.length - 1]!) < 1e-6) loop.pop();
    const center = loop.reduce((s, p) => s.add(p), new THREE.Vector2()).multiplyScalar(1 / loop.length);
    const n = loop.length;
    const ny = this.detailScale < 0.5 ? 1 : (options?.radialSteps ?? 4);
    this.skin(mat, n, ny, (u, t) => {
      const idx = Math.round(u * n) % n;
      const edge = loop[idx]!;
      const k = 1 - (1 - t) ** 1.35;
      return project(lerp(center.x, edge.x, k), lerp(center.y, edge.y, k), 1 - k);
    });
    if (options?.border && !(this.detailScale < 0.5 && (options.radius ?? 0.006) <= 0.005)) {
      // 沿多边形外环构造无 Frenet 扭曲的均匀棱柱边框，彻底消除闭环拐角黑疙瘩
      const r = options.radius ?? 0.006;
      const borderPts = loop.map(p => project(p.x, p.y, 0));
      const innerPts = loop.map(p => project(lerp(p.x, center.x, 0.08), lerp(p.y, center.y, 0.08), 0));
      const sides = this.detailScale < 0.5 ? 3 : this.reduced ? 4 : 6;
      this.skin(options.border, n, sides, (u, t) => {
        const i = Math.round(u * n) % n;
        const p = borderPts[i]!;
        const prev = borderPts[(i - 1 + n) % n]!;
        const next = borderPts[(i + 1) % n]!;
        const tangent = next.clone().sub(prev);
        if (tangent.lengthSq() < 1e-10) tangent.set(1, 0, 0);
        else tangent.normalize();
        const inward = innerPts[i]!.clone().sub(p);
        // 垂直于切线的平面正交基（径向 + 表面法向）
        const radial = inward.addScaledVector(tangent, -inward.dot(tangent));
        if (radial.lengthSq() < 1e-10) radial.set(0, 1, 0);
        else radial.normalize();
        const normal = new THREE.Vector3().crossVectors(tangent, radial).normalize();
        const ang = t * Math.PI * 2;
        return p.clone()
          .addScaledVector(radial, Math.cos(ang) * r)
          .addScaledVector(normal, Math.sin(ang) * r);
      });
    }
  }

  build(parent: THREE.Group): void {
    for (const [material, geometries] of this.groups) {
      const mesh = new THREE.Mesh(geometries.length > 1 ? mergeGeometries(geometries) : geometries[0]!, material);
      mesh.name = material.name || 'BodyDetail';
      mesh.castShadow = material.name === 'Coachwork' || material.name === 'Glass' || material.name === 'Tire';
      mesh.receiveShadow = true;
      parent.add(mesh);
    }
    this.groups.clear();
  }

  /**
   * 将所有部件烘焙为“顶点色车身 + 独立刹车尾灯”两份合并几何体，供 NPC 实例化零额外着色器复用。
   * 跳过带贴图的文字徽标，并把玻璃压实为不透明深色反光玻璃，避免车流透明重绘开销。
   */
  buildBaked(): { body: THREE.BufferGeometry; tail: THREE.BufferGeometry } {
    const bodyParts: THREE.BufferGeometry[] = [];
    const tailParts: THREE.BufferGeometry[] = [];
    const tone = new THREE.Color();

    const normalize = (geo: THREE.BufferGeometry, color?: THREE.Color): THREE.BufferGeometry => {
      if (!geo.getAttribute('normal')) geo.computeVertexNormals();
      for (const key of Object.keys(geo.attributes)) {
        if (key !== 'position' && key !== 'normal') geo.deleteAttribute(key);
      }
      if (!geo.index) {
        geo.setIndex(Array.from({ length: geo.getAttribute('position').count }, (_, i) => i));
      }
      if (color) {
        const count = geo.getAttribute('position').count;
        const arr = new Float32Array(count * 3);
        for (let i = 0; i < count; i++) color.toArray(arr, i * 3);
        geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
      }
      return geo;
    };

    for (const [material, geometries] of this.groups) {
      if ('map' in material && material.map) {
        for (const geo of geometries) geo.dispose();
        continue;
      }
      if (material.name === 'Tail') {
        for (const geo of geometries) tailParts.push(normalize(geo));
        continue;
      }
      if (material.name === 'Glass') {
        tone.setHex(0x162430);
      } else if (material.name === 'Led') {
        tone.setHex(0xf5fcff);
      } else if ('color' in material && material.color instanceof THREE.Color) {
        tone.copy(material.color);
      } else {
        tone.setHex(0x88929a);
      }
      for (const geo of geometries) bodyParts.push(normalize(geo, tone));
    }
    this.groups.clear();

    const mergeAndDispose = (parts: THREE.BufferGeometry[]) => {
      if (!parts.length) return new THREE.BufferGeometry();
      const merged = parts.length === 1 ? parts[0]! : mergeGeometries(parts);
      if (parts.length > 1) {
        for (const geo of parts) geo.dispose();
      }
      return merged;
    };

    return {
      body: mergeAndDispose(bodyParts),
      tail: mergeAndDispose(tailParts),
    };
  }
}

export interface BadgeOptions {
  background?: string;
  width?: number;
  height?: number;
  fontSize?: number;
  weight?: number | string;
  fontStyle?: string;
  fontFamily?: string;
  border?: string;
  radius?: number;
  letterSpacing?: number;
  metalness?: number;
  roughness?: number;
}

/** 字标在本地绘制，投射到相应的曲面而不悬空。 */
export function badge(text: string, color: string, backgroundOrOpts: string | BadgeOptions = '', width = 768) {
  const opts: BadgeOptions = typeof backgroundOrOpts === 'string'
    ? { background: backgroundOrOpts, width }
    : backgroundOrOpts;
  const w = opts.width ?? 768;
  const h = opts.height ?? 160;
  const bg = opts.background ?? '';
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  if (bg) {
    const r = opts.radius ?? (w < 260 ? 44 : 12);
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.roundRect(0, 0, w, h, r);
    ctx.fill();
    if (opts.border !== 'none' && w > 260) {
      ctx.strokeStyle = opts.border ?? '#cfd8de88';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.roundRect(7, 7, w - 14, h - 14, Math.max(4, r - 4));
      ctx.stroke();
    }
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const fontSize = opts.fontSize ?? Math.round(h * 0.62);
  const weight = opts.weight ?? 600;
  const style = opts.fontStyle ? `${opts.fontStyle} ` : '';
  const family = opts.fontFamily ?? '"Bahnschrift","Segoe UI",Arial,sans-serif';
  ctx.font = `${style}${weight} ${fontSize}px ${family}`;
  ctx.fillStyle = color;
  if (opts.letterSpacing && opts.letterSpacing > 0) {
    const chars = [...text];
    const widths = chars.map(ch => ctx.measureText(ch).width);
    const total = widths.reduce((a, b) => a + b, 0) + opts.letterSpacing * (chars.length - 1);
    let x = (w - total) / 2;
    for (let i = 0; i < chars.length; i++) {
      ctx.fillText(chars[i]!, x + widths[i]! / 2, h * 0.53);
      x += widths[i]! + opts.letterSpacing;
    }
  } else {
    ctx.fillText(text, w / 2, h * 0.53, w * (bg ? .84 : .96));
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return new THREE.MeshStandardMaterial({
    map,
    side: THREE.DoubleSide,
    alphaTest: .24,
    metalness: opts.metalness ?? .32,
    roughness: opts.roughness ?? .24,
  });
}

/** 绘制小米 SU7 标志性的圆角方形白底 mi 徽标。 */
export function miBadge() {
  const s = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = s;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#eff5f7';
  ctx.beginPath();
  ctx.roundRect(10, 10, s - 20, s - 20, 62);
  ctx.fill();
  ctx.strokeStyle = '#c5d4d9';
  ctx.lineWidth = 6;
  ctx.stroke();

  // 几何圆角 mi 字形
  ctx.fillStyle = '#18212a';
  const yTop = 84, yBot = 176, sw = 20;
  // m 左竖 + 拱顶 + 右竖
  ctx.beginPath();
  ctx.roundRect(54, yTop, sw, yBot - yTop, 5);
  ctx.fill();
  ctx.beginPath();
  ctx.roundRect(54, yTop, 94, sw, 6);
  ctx.fill();
  ctx.beginPath();
  ctx.roundRect(128, yTop, sw, yBot - yTop, [0, 18, 5, 5]);
  ctx.fill();
  // m 中竖
  ctx.beginPath();
  ctx.roundRect(91, yTop + 34, sw, yBot - (yTop + 34), 4);
  ctx.fill();
  // i 竖条
  ctx.beginPath();
  ctx.roundRect(172, yTop, sw, yBot - yTop, 5);
  ctx.fill();

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return new THREE.MeshStandardMaterial({
    map,
    side: THREE.DoubleSide,
    alphaTest: .3,
    metalness: .28,
    roughness: .22,
  });
}

/** 绘制尊界 V800 实车前脸曜日纹发光水晶徽标（竖长六边形 + 水晶菱格切面 + 中央 MAEXTRO 横带）。 */
export function maextroEmblem() {
  const w = 256, h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const hexPath = (pad: number) => {
    const cx = w / 2, top = pad, bot = h - pad;
    const xL = pad + 18, xR = w - pad - 18;
    const shoulder = h * 0.21;
    ctx.beginPath();
    ctx.moveTo(cx, top);
    ctx.lineTo(xR, shoulder);
    ctx.lineTo(xR, h - shoulder);
    ctx.lineTo(cx, bot);
    ctx.lineTo(xL, h - shoulder);
    ctx.lineTo(xL, shoulder);
    ctx.closePath();
  };

  // 香槟银金属外框
  ctx.save();
  hexPath(8);
  const rimGrad = ctx.createLinearGradient(0, 0, w, h);
  rimGrad.addColorStop(0, '#e9dcc6');
  rimGrad.addColorStop(0.5, '#b8a588');
  rimGrad.addColorStop(1, '#ede2cf');
  ctx.fillStyle = rimGrad;
  ctx.fill();

  // 深色内槽边
  hexPath(22);
  ctx.fillStyle = '#18191e';
  ctx.fill();

  // 内部发光水晶底面
  hexPath(28);
  ctx.clip();
  const crystal = ctx.createRadialGradient(w / 2, h / 2, 18, w / 2, h / 2, h * 0.46);
  crystal.addColorStop(0, '#fffdf7');
  crystal.addColorStop(0.58, '#e8e4dc');
  crystal.addColorStop(1, '#a99d8c');
  ctx.fillStyle = crystal;
  ctx.fill();

  // 细腻水晶微棱格纹理
  ctx.strokeStyle = 'rgba(72, 66, 58, 0.26)';
  ctx.lineWidth = 2;
  for (let i = -12; i <= 12; i++) {
    ctx.beginPath();
    ctx.moveTo(0, h / 2 + i * 24 - 160);
    ctx.lineTo(w, h / 2 + i * 24 + 160);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, h / 2 + i * 24 + 160);
    ctx.lineTo(w, h / 2 + i * 24 - 160);
    ctx.stroke();
  }

  // 上下对称星芒棱骨线（对应官图双三角切面）
  ctx.strokeStyle = '#c8b698';
  ctx.lineWidth = 7;
  for (const dir of [-1, 1]) {
    const midY = h / 2 + dir * 48;
    const tipY = dir < 0 ? 34 : h - 34;
    const cornerY = dir < 0 ? h * 0.21 : h * 0.79;
    ctx.beginPath();
    ctx.moveTo(32, midY);
    ctx.lineTo(w - 32, midY);
    ctx.moveTo(32, cornerY);
    ctx.lineTo(w - 32, cornerY);
    ctx.moveTo(w / 2, tipY);
    ctx.lineTo(w / 2, midY);
    ctx.moveTo(w / 2, cornerY);
    ctx.lineTo(54, midY);
    ctx.moveTo(w / 2, cornerY);
    ctx.lineTo(w - 54, midY);
    ctx.moveTo(46, cornerY);
    ctx.lineTo(w / 2 - 22, midY);
    ctx.moveTo(w - 46, cornerY);
    ctx.lineTo(w / 2 + 22, midY);
    ctx.stroke();
  }

  // 中央深色圆纹横带 + MAEXTRO 字标
  const bandGrad = ctx.createLinearGradient(0, h / 2 - 42, 0, h / 2 + 42);
  bandGrad.addColorStop(0, '#2a2a2f');
  bandGrad.addColorStop(0.5, '#111216');
  bandGrad.addColorStop(1, '#2a2a2f');
  ctx.fillStyle = bandGrad;
  ctx.fillRect(26, h / 2 - 42, w - 52, 84);
  ctx.strokeStyle = '#d4c2a3';
  ctx.lineWidth = 4;
  ctx.strokeRect(26, h / 2 - 42, w - 52, 84);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 28px "Bahnschrift","Segoe UI",Arial,sans-serif';
  ctx.fillStyle = '#f8f2e6';
  ctx.fillText('MAEXTRO', w / 2, h / 2 + 2, w - 72);
  ctx.restore();

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return new THREE.MeshStandardMaterial({
    map,
    emissive: new THREE.Color(0xfff4df),
    emissiveMap: map,
    emissiveIntensity: 0.42,
    side: THREE.DoubleSide,
    alphaTest: .25,
    metalness: .55,
    roughness: .22,
  });
}
