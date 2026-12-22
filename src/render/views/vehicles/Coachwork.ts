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

/** 按材质合批，同一套轮辋几何可以在四个轮心复用。只在第一次选择车型时生成。 */
export class Coachwork {
  private readonly groups = new Map<THREE.Material, THREE.BufferGeometry[]>();

  constructor(readonly reduced = false) {}

  add(mat: THREE.Material, geo: THREE.BufferGeometry): void {
    const batch = this.groups.get(mat) ?? [];
    // 合并前统一使用索引几何，避免把曲面网格展开成大量重复的顶点。
    if (!geo.index) geo.setIndex(Array.from({ length: geo.getAttribute('position').count }, (_, i) => i));
    batch.push(geo);
    this.groups.set(mat, batch);
  }

  box(mat: THREE.Material, center: THREE.Vector3, size: THREE.Vector3, corner = 0,
    rotation?: THREE.Euler): void {
    const geo = corner > 0
      ? new RoundedBoxGeometry(size.x, size.y, size.z, this.reduced ? 1 : 2, corner)
      : new THREE.BoxGeometry(size.x, size.y, size.z);
    if (rotation) geo.applyQuaternion(new THREE.Quaternion().setFromEuler(rotation));
    this.add(mat, geo.translate(center.x, center.y, center.z));
  }

  tube(mat: THREE.Material, points: THREE.Vector3[], radius: number, closed = false,
    segments = Math.max(3, points.length * 2)): void {
    const count = this.reduced ? Math.max(3, Math.round(segments * .55)) : segments;
    this.add(mat, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, closed), count, radius, this.reduced ? 4 : 6, closed));
  }

  line(mat: THREE.Material, n: number, radius: number, point: (t: number) => THREE.Vector3): void {
    this.tube(mat, Array.from({length: n + 1}, (_, i) => point(i / n)), radius, false, n);
  }

  skin(mat: THREE.Material, nx: number, ny: number, point: (u: number, t: number) => THREE.Vector3): void {
    if (this.reduced) {
      if (nx > 2) nx = Math.ceil(nx * .5);
      if (ny > 2) ny = Math.ceil(ny * .5);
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
}

/** 字标在本地绘制，投射到相应的曲面而不悬空。 */
export function badge(text: string, color: string, background = '', width = 768) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = 160;
  const ctx = canvas.getContext('2d')!;
  if (background) {
    ctx.fillStyle = background;
    ctx.beginPath();
    ctx.roundRect(0, 0, width, 160, width < 260 ? 46 : 12);
    ctx.fill();
    ctx.strokeStyle = '#dbe4e866';
    ctx.lineWidth = 6;
    if (width > 260) ctx.strokeRect(9, 9, width - 18, 142);
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 117px "Bahnschrift",Arial,sans-serif';
  ctx.fillStyle = color;
  ctx.fillText(text, width / 2, 85, width * (background ? .85 : .99));
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return new THREE.MeshStandardMaterial({ map, side: THREE.DoubleSide, alphaTest: .32, metalness: .24, roughness: .28 });
}
