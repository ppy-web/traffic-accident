import * as THREE from 'three';
import type { SeededRandom } from '../../core/rng/SeededRandom';
import type { StaticBatch } from './StaticBatch';
import type { Theme } from './ScenicRoute';

type Point = [number,number,number];
const stone = new THREE.IcosahedronGeometry(1,0);
const oct = new THREE.OctahedronGeometry(1,0);
const drum = new THREE.CylinderGeometry(1,1,1,8);
const roof = new THREE.ConeGeometry(1,1,8);
const cone7 = new THREE.ConeGeometry(1,1,6,1,true);
const trunk = new THREE.CylinderGeometry(0.45, 0.72, 1, 5);
const _e1 = new THREE.Vector3();
const _e2 = new THREE.Vector3();
const _fn = new THREE.Vector3();

function triNormalY(a: Point, b: Point, c: Point): { ny: number; nx: number } {
  _e1.set(b[0]-a[0], b[1]-a[1], b[2]-a[2]);
  _e2.set(c[0]-a[0], c[1]-a[1], c[2]-a[2]);
  _fn.crossVectors(_e1, _e2).normalize();
  return { ny: _fn.y, nx: _fn.x };
}

// 阿尔卑斯锯齿雪山主峰：按真实刻面法线区分冰白雪冠、日照金雪与深蓝峭壁。
function snowPeak(batch: StaticBatch, rng: SeededRandom, x: number, z: number, r: number, h: number) {
  const n = 12;
  const leanX = rng.range(-0.22, 0.22) * r;
  const leanZ = rng.range(-0.18, 0.18) * r;
  const profile: readonly [number, number][] = [[0, 1.0], [0.28, 0.76], [0.54, 0.48], [0.78, 0.24]];
  let last: Point[] = [];
  profile.forEach(([yRatio, w], j) => {
    const ring = Array.from({ length: n }, (_, i): Point => {
      const a = (i * 2 * Math.PI) / n + j * 0.24;
      // 3-4 条突出的主山脊棱线，打造刀削峰体而非圆锥。
      const ridge = 1 + 0.24 * Math.sin(3 * a + j * 0.35) + 0.12 * Math.cos(5 * a);
      const rad = r * w * ridge * rng.range(0.86, 1.12);
      const yVar = j ? h * (yRatio + rng.range(-0.075, 0.075)) : -8;
      return [x + rad * Math.sin(a) + leanX * yRatio, yVar, z + rad * Math.cos(a) + leanZ * yRatio];
    });
    if (j) {
      for (let i = 0; i < n; i++) {
        const k = (i + 1) % n;
        const tris: readonly [Point, Point, Point][] = [
          [last[i]!, last[k]!, ring[i]!],
          [last[k]!, ring[k]!, ring[i]!],
        ];
        for (const [p0, p1, p2] of tris) {
          const { ny, nx } = triNormalY(p0, p1, p2);
          const avgY = (p0[1] + p1[1] + p2[1]) / (3 * h);
          const snow = avgY + ny * 0.42 > 0.56;
          const color = snow
            ? (nx > 0.28 && avgY > 0.48 ? 0xfff0d8 : avgY > 0.62 ? 0xf6fbff : 0xd3e8fc)
            : (avgY > 0.36 ? 0x4b6e9e : ny < 0.32 ? 0x1f355e : 0x314e7d);
          batch.triangle(p0, p1, p2, color);
        }
      }
    }
    last = ring;
  });
  const apex: Point = [x + leanX, h, z + leanZ];
  for (let i = 0; i < n; i++) {
    const p0 = last[i]!, p1 = last[(i + 1) % n]!;
    const { nx } = triNormalY(p0, p1, apex);
    batch.triangle(p0, p1, apex, nx > 0.2 ? 0xfff2dc : 0xf2f9ff);
  }
}

// 纪念碑谷阶梯红岩台地 / 巨石柱（Mesa & Butte）：浓郁砖红沉积层理，与亮金沙丘形成震撼明度对比。
function desertButte(batch: StaticBatch, rng: SeededRandom, x: number, z: number, r: number, h: number, spire: boolean) {
  const n = spire ? 7 : 10;
  const profile: readonly [number, number, number][] = spire
    ? [
      [0, 1.05, 0xb85232],
      [0.24, 0.56, 0x9c3629],
      [0.28, 0.42, 0xc75b34],
      [0.64, 0.38, 0x872b28],
      [0.68, 0.30, 0xc95f36],
      [0.98, 0.26, 0x9c3228],
    ]
    : [
      [0, 1.08, 0xc05b34],
      [0.28, 0.72, 0x9e3a2b],
      [0.34, 0.64, 0xcf6438],
      [0.66, 0.58, 0x822a28],
      [0.72, 0.52, 0xc25634],
      [0.98, 0.48, 0x98342a],
    ];
  let last: Point[] = [];
  const rot = rng.range(0, Math.PI * 2);
  const stretchZ = spire ? rng.range(0.75, 1.35) : rng.range(0.9, 1.55);
  profile.forEach(([yRatio, w, bandColor], j) => {
    const ring = Array.from({ length: n }, (_, i): Point => {
      const a = (i * 2 * Math.PI) / n + rot + (j % 2 ? 0.08 : 0);
      const rad = r * w * rng.range(0.86, 1.14);
      const yVal = j === 0 ? -5 : h * (yRatio + rng.range(-0.015, 0.015));
      return [x + rad * Math.sin(a), yVal, z + rad * Math.cos(a) * stretchZ];
    });
    if (j) {
      for (let i = 0; i < n; i++) {
        const k = (i + 1) % n;
        const c = bandColor;
        batch.triangle(last[i]!, last[k]!, ring[i]!, c);
        batch.triangle(last[k]!, ring[k]!, ring[i]!, c);
      }
    }
    last = ring;
  });
  const topCenter: Point = [x, h * (spire ? 1.02 : 0.99), z];
  for (let i = 0; i < n; i++) {
    batch.triangle(last[i]!, last[(i + 1) % n]!, topCenter, 0xd9743f);
  }
}

function smallPine(b: StaticBatch, x: number, y: number, z: number, h: number) {
  b.add(trunk, 0x5c4033, x, y + h * 0.16, z, h * 0.07, h * 0.34, h * 0.07);
  b.add(cone7, 0x1e5c45, x, y + h * 0.44, z, h * 0.28, h * 0.42, h * 0.28);
  b.add(cone7, 0x357d47, x, y + h * 0.68, z, h * 0.21, h * 0.36, h * 0.21);
  b.add(cone7, 0x62a246, x, y + h * 0.88, z, h * 0.13, h * 0.28, h * 0.13);
}

// 对标 coast-cliff.webp：红白条纹八角灯塔 + 守塔小屋 + 礁石海岬 + 盘旋海鸥。
function lighthouse(b: StaticBatch, z: number) {
  const x = 60;
  // 多层暖褐红海蚀礁岩半岛基座 + 翠绿草顶
  b.add(stone, 0x7c483a, x, -4.2, z, 28, 7.5, 22);
  b.add(stone, 0xa86041, x - 9, -2.5, z + 7, 15, 6.2, 13);
  b.add(stone, 0xb87049, x + 11, -3.2, z - 6, 16, 5.4, 15);
  b.add(stone, 0x6f9446, x, 0.9, z, 17, 4.4, 14);
  // 环岛浪花礁石
  b.add(stone, 0xd8f5fa, x - 18, -2.85, z + 11, 8.5, 0.65, 6.5);
  b.add(stone, 0xd8f5fa, x + 16, -2.85, z - 12, 9.0, 0.65, 7.5);
  // 岛上松树与精致白墙红顶守塔小屋
  smallPine(b, x - 10, 2.6, z + 4, 7.5);
  smallPine(b, x - 6.5, 3.0, z - 5, 6.2);
  smallPine(b, x + 8.5, 2.4, z + 5, 6.8);
  b.box(0xf8efe2, x - 6.2, 4.8, z + 1.5, 6.4, 3.6, 5.2);
  for (const dir of [-1, 1]) {
    b.beam(0xc63e2d, [x - 6.2, 7.9, z + 1.5], [x - 6.2 + dir * 3.8, 6.3, z + 1.5], 0.45, 5.8);
  }
  b.box(0xffc96b, x - 9.45, 5.0, z + 1.5, 0.12, 1.1, 1.4);
  // 高挑红白相间八角灯塔主身
  b.add(drum, 0x8e5642, x, 4.2, z, 4.8, 2.4, 4.8);
  for (let i = 0; i < 6; i++) {
    const w = 4.05 - 0.28 * i;
    b.add(drum, i % 2 ? 0xd93829 : 0xfff6e6, x, 7.2 + i * 3.6, z, w, 3.6, w);
  }
  // 观景挑台、深蓝铁栏、暖金玻璃灯室与锥形红顶
  b.add(drum, 0x263954, x, 27.3, z, 3.9, 0.85, 3.9);
  b.add(drum, 0xffe07d, x, 29.8, z, 2.35, 3.8, 2.35);
  b.add(roof, 0xc72c24, x, 33.4, z, 3.45, 3.8, 3.45);
  b.add(drum, 0xfff0b0, x, 35.6, z, 0.26, 1.3, 0.26);
  for (let i = 0; i < 8; i++) {
    b.box(0x28354a, x + 2.42 * Math.cos(i * 0.785), 29.8, z + 2.42 * Math.sin(i * 0.785), 0.22, 3.9, 0.22);
  }
  // 盘旋在灯塔与海岸线之间的白色低多边形海鸥群（大小富有透视感，清晰展翅滑翔）
  const gulls: readonly [number, number, number, number][] = [
    [26, 12.2, z + 64, 1.85],
    [39, 16.8, z + 42, 1.55],
    [48, 22.4, z + 20, 1.45],
    [33, 18.2, z + 6, 1.35],
    [54, 26.0, z - 12, 1.25],
    [24, 9.8, z + 30, 1.4],
  ];
  for (const [gx, gy, gz, s] of gulls) {
    for (const side of [-1, 1]) {
      b.beam(0xfffcf5, [gx, gy, gz], [gx + side * 1.55 * s, gy + 0.62 * s, gz], 0.22 * s, 0.55 * s);
      b.beam(0xe8edf2, [gx + side * 1.55 * s, gy + 0.62 * s, gz], [gx + side * 3.3 * s, gy + 0.14 * s, gz + 0.28 * s], 0.16 * s, 0.42 * s);
    }
    b.beam(0xfffaf0, [gx, gy - 0.06, gz + 0.85 * s], [gx, gy + 0.04, gz - 0.95 * s], 0.30 * s, 0.26 * s);
  }
}

// 诗意曲线层叠梯田（翡翠嫩绿、油菜金黄、明澈映天水田镜面交替）+ 田园农舍与稻草垛
function terraces(b: StaticBatch, key: number, side: number) {
  const soil = new THREE.Color(0x6b743d);
  const terraceColors = [0x7eb546, 0xf2cf52, 0x8ad0e8, 0x619944, 0xc3d14b, 0x99daf0, 0xefd260, 0x568c42];
  for (let i = 0; i < 8; i++) {
    const y = 1.4 + i * 3.35;
    const crop = new THREE.Color(terraceColors[i % terraceColors.length]!);
    const waterTier = i === 2 || i === 5;
    // 水田层上缘露出一条清晰浅天蓝水镜边，低跟车视角也能欣赏元阳梯田般的水光层次！
    const rimColor = waterTier ? new THREE.Color(0x98dcf2) : crop;
    const line = (z: number, k: number) => {
      const s = (key + 0.5) * 200 - z;
      return side * (30 + k * 9.5 + 8.5 * Math.sin(s * 0.036 + k * 0.52) + 3.2 * Math.cos(s * 0.072 - k * 0.25));
    };
    for (let j = 0; j < 14; j++) {
      const a = side * (100 - j * (200 / 14));
      const c = a - side * (200 / 14);
      const x = line(a, i), u = line(c, i);
      b.quad([x, y, a], [line(a, i + 1), y, a], [line(c, i + 1), y, c], [u, y, c], crop);
      b.quad([x, y - 3.6, a], [x, y - 1.15, a], [u, y - 1.15, c], [u, y - 3.6, c], soil, waterTier ? soil : crop);
      b.quad([x, y - 1.15, a], [x, y, a], [u, y, c], [u, y - 1.15, c], rimColor);
    }
  }
  const x = side * 41, z = side * 48 + 18 * Math.sin(key * 1.32);
  // 白墙赤瓦田园农舍 + 温暖亮窗 + 稻草垛
  b.box(0xfff4d8, x, 6.2, z, 10.6, 8.6, 7.6);
  b.box(0xd9cdb2, x, 2.3, z, 11.1, 1.4, 8.1);
  b.box(0x5b3f35, x - side * 5.32, 5.4, z, 0.14, 3.8, 2.0);
  for (const dir of [-1, 1]) {
    b.box(0xffd785, x + dir * 2.7, 7.9, z + 3.84, 1.65, 1.75, 0.12);
    b.box(0xffd785, x - side * 5.33, 7.9, z + dir * 2.3, 0.14, 1.65, 1.3);
    b.beam(0xb54b35, [x, 13.7, z], [x + dir * 6.4, 10.3, z], 0.62, 9.2);
  }
  b.box(0xd1b38f, x + 2.9, 12.6, z - 1.2, 1.05, 3.1, 1.25);
  for (const dir of [-1, 1]) {
    b.triangle([x - dir * 5.3, 10.5, z + dir * 3.8], [x + dir * 5.3, 10.5, z + dir * 3.8], [x, 13.6, z + dir * 3.8], 0xe5b17e);
  }
  // 农舍旁的金色稻草垛与暖秋果树
  b.add(drum, 0xe8bc4f, x - side * 9, 2.6, z + 6, 2.1, 2.2, 2.1);
  b.add(roof, 0xf2cd66, x - side * 9, 4.4, z + 6, 2.4, 1.8, 2.4);
}

// 海岸悬崖碎岩与浪花带、暖橙海蚀礁石与远海白帆（对标 coast-cliff.webp 护栏外嶙峋暖岩与绿丛）。
function shoreline(b: StaticBatch, key: number, rng: SeededRandom) {
  // 紧贴右护栏外的嶙峋暖橙/赤褐多面体崖岩与点缀野草灌木，打破平直斜坡感！
  for (let j = 0; j < 14; j++) {
    const z = -92 + j * 14 + rng.range(-3, 3);
    const x = rng.range(18.5, 25.5);
    const r = rng.range(1.6, 3.8);
    const col = j % 3 === 0 ? 0xd9864c : j % 3 === 1 ? 0xb55d37 : 0x8f4733;
    b.add(oct, col, x, -1.1 - (x - 18.5) * 0.25, z, r * 1.15, r * 1.1, r * 1.55);
    if (j % 2 === 0) {
      b.add(oct, 0x5d8c3e, x - 0.6, -0.35 - (x - 18.5) * 0.22, z + 1.4, r * 0.65, r * 0.48, r * 0.72);
    }
  }
  // 沿海岸线的多层洁白碎浪泡沫与落日碎金波光
  for (let j = 0; j < 64; j++) {
    const x = rng.range(26, 165), z = rng.range(-96, 96), w = rng.range(2.6, 8.8);
    const y = -2.35 + rng.range(-0.12, 0.14);
    const nearShore = x < 46;
    const color = nearShore ? 0xebfcff : j % 3 === 0 ? 0xffd58a : 0x8be0ed;
    b.triangle([x - w, y, z], [x + w, y, z + 0.55], [x + w * 0.28, y + 0.22, z - 2.1], color);
  }
  // 低矮温暖的赭橙色多面体海蚀礁石 + 宽大洁白环礁浪花（远离护栏，不遮挡镜头！）
  for (let j = 0; j < 4; j++) {
    const x = rng.range(42, 68), z = rng.range(-86, 86), r = rng.range(2.4, 4.6);
    b.add(stone, j % 2 ? 0xc27044 : 0x995239, x, -2.95, z, r * 1.15, r * 0.72, r * 1.35);
    b.add(stone, 0xe8fbff, x, -2.74, z, r * 1.65, 0.48, r * 1.85);
  }
  if (key % 3 !== 1) return;
  // 远海优雅低多边形帆船
  const x = 114, z = -46;
  b.add(stone, 0x263e57, x, -2.4, z, 2.6, 1.5, 8.2);
  b.box(0x6b5344, x, 5.2, z, 0.16, 13.5, 0.16);
  for (const side of [-1, 1]) {
    const tip: Point = [x, side > 0 ? 11.4 : 8.4, z];
    const base: Point = [x, -0.6, z];
    const clew: Point = [x + side * 1.6, 0.7, z + side * 6.2];
    const color = side > 0 ? 0xfff3d6 : 0xf27d49;
    b.triangle(base, clew, tip, color);
    b.triangle(base, tip, clew, color);
  }
}

// 对标 city-bridge.webp：
// 江面铺展落日金波，右侧近岸点缀低多边形绿树小岛与暖灯，远岸崛起细腻精致的现代 CBD 摩天楼天际线集群！
function cityHarbor(b: StaticBatch, rng: SeededRandom, side: number, gap: boolean) {
  // 暮色江面落日碎金波光三角片（匝道侧避开右侧净空区 x <= 58）
  for (let j = 0; j < 26; j++) {
    const minX = gap ? 74 : 24;
    const wx = side * rng.range(minX, 116), wz = rng.range(-95, 95), ww = rng.range(2.8, 8.5);
    const wy = -2.55 + rng.range(-0.08, 0.12);
    const col = j % 3 === 0 ? 0xffcb78 : j % 3 === 1 ? 0xef9460 : 0x3b7ab0;
    b.triangle([wx - ww, wy, wz], [wx + ww, wy, wz + 0.4], [wx + ww * 0.2, wy + 0.16, wz - 1.5], col);
  }
  if (side < 0) {
    // 左侧滨江低矮绿树小岛与岸边暖金路灯
    for (let j = 0; j < 2; j++) {
      const ix = -rng.range(68, 114), iz = -50 + j * 100 + rng.range(-18, 18);
      b.add(stone, 0x1a595c, ix, -2.8, iz, rng.range(16, 26), rng.range(3.4, 5.8), rng.range(24, 38));
      for (let t = 0; t < 4; t++) {
        smallPine(b, ix + rng.range(-11, 11), 0.1, iz + rng.range(-14, 14), rng.range(7.0, 12.5));
      }
      b.box(0xffc368, ix + 10, 0.6, iz + 4, 1.4, 1.1, 1.4);
      b.box(0xffc368, ix + 8, 0.6, iz - 8, 1.2, 1.0, 1.2);
    }
    return;
  }
  if (!gap) {
    // 右侧近江面精致绿树小岛（一比一呼应 city-bridge.webp 桥侧绿岛！）
    const ix = rng.range(48, 66), iz = rng.range(-48, 48);
    b.add(stone, 0x195e5e, ix, -2.6, iz, 19, 5.0, 29);
    b.add(stone, 0x2a7d66, ix + 2, -0.5, iz - 4, 12, 3.6, 17);
    for (let t = 0; t < 6; t++) {
      smallPine(b, ix + rng.range(-9, 9), 1.3, iz + rng.range(-15, 15), rng.range(8.0, 14.5));
    }
    for (let l = 0; l < 4; l++) {
      b.box(0xffce73, ix - 9 + rng.range(-3, 5), 0.8, iz - 13 + l * 8.5, 1.2, 1.0, 1.2);
    }
  }
  // 远岸低矮滨江堤岸 + 错落有致的现代玻璃摩天楼集群（精致细长尖塔 + 璀璨点状万家灯火）
  const baseX = gap ? 162 : 144;
  b.box(0x1b3450, baseX + 46, -1.6, 0, 110, 3.2, 200);
  for (let j = 0; j < 18; j++) {
    const z = -94 + j * 11 + rng.range(-2.5, 2.5);
    const x = baseX + rng.range(0, 96);
    const hero = j % 6 === 2 || j % 9 === 5;
    const w = hero ? rng.range(8, 12) : rng.range(7, 13);
    const d = hero ? rng.range(8, 12) : rng.range(7, 13);
    const h = hero ? rng.range(68, 118) : rng.range(18, 56);
    const bodyColor = j % 3 === 0 ? 0x1a3250 : j % 3 === 1 ? 0x234166 : 0x2b4e78;
    b.box(bodyColor, x, h / 2 - 2, z, w, h, d);
    // 顶部收分与现代尖塔（上海中心/金融塔剪影美感）
    if (hero) {
      b.box(0x213d61, x, h + 4, z, w * 0.62, 12, d * 0.62);
      b.add(roof, 0x2d507a, x, h + 16, z, w * 0.34, 15, d * 0.34);
      b.box(0xffd78a, x, h + 29, z, 0.45, 16, 0.45);
    } else if (j % 3 === 0) {
      b.box(0x1e3859, x, h - 0.5, z, w * 0.68, 6, d * 0.68);
    }
    // 细密璀璨的点状与短线状灯火（绝不画粗大生硬橙色块）
    for (let k = 4; k < h - 4; k += 4.6) {
      if (rng.next() < 0.38) continue;
      const winColor = rng.next() < 0.76 ? 0xffd27d : 0x7fd8f5;
      const cx = rng.range(-w * 0.25, w * 0.25);
      const cz = rng.range(-d * 0.25, d * 0.25);
      b.box(winColor, x + cx, k, z + d * 0.505, rng.range(1.4, w * 0.45), 0.58, 0.12);
      b.box(winColor, x - w * 0.505, k, z + cz, 0.12, 0.58, rng.range(1.4, d * 0.45));
    }
  }
}

// 对标 overview.webp：饱满多面体阔叶大树（向阳黄绿 + 深翠背阴 + 粗壮暖褐树干）
function broadleafTree(b: StaticBatch, x: number, y: number, z: number, s: number) {
  b.add(trunk, 0x6b4532, x, y + s * 0.25, z, s * 0.12, s * 0.54, s * 0.12);
  b.add(stone, 0x306e3f, x, y + s * 0.68, z, s * 0.42, s * 0.34, s * 0.40);
  b.add(stone, 0x5f993e, x + s * 0.16, y + s * 0.86, z + s * 0.08, s * 0.30, s * 0.26, s * 0.30);
  b.add(stone, 0x85b646, x - s * 0.18, y + s * 0.80, z - s * 0.10, s * 0.25, s * 0.22, s * 0.25);
}

// 对标 desert.webp 左下角：辐射状宽叶多瓣低多边形龙舌兰莲座
function agave(b: StaticBatch, x: number, y: number, z: number, s: number) {
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI * 2) / 8;
    const tx = x + Math.cos(a) * 1.85 * s;
    const tz = z + Math.sin(a) * 1.85 * s;
    const lx = x + Math.cos(a + 0.35) * 0.42 * s, lz = z + Math.sin(a + 0.35) * 0.42 * s;
    const rx = x + Math.cos(a - 0.35) * 0.42 * s, rz = z + Math.sin(a - 0.35) * 0.42 * s;
    const tipY = y + (i % 2 ? 1.15 : 0.78) * s;
    const col = i % 2 ? 0x436d45 : 0x5c8c4f;
    b.triangle([lx, y, lz], [rx, y, rz], [tx, tipY, tz], col);
    b.triangle([rx, y, rz], [lx, y, lz], [tx, tipY, tz], col);
  }
}

export function landmarks(b: StaticBatch, key: number, theme: Theme, interchange: boolean, rng: SeededRandom) {
  for (const side of [-1, 1]) {
    const gap = interchange && side > 0;
    if (theme === 'city') {
      cityHarbor(b, rng, side, gap);
      continue;
    }
    if (theme === 'coast' && side > 0) {
      if (!gap && key % 3 === 2) lighthouse(b, -22);
      if (!gap) shoreline(b, key, rng);
      continue;
    }
    if (theme === 'alpine') {
      // 史诗级主峰 + 卫峰：严格避开右侧匝道净空（x > 58），右侧略退让以露出更多日照金山与冰川河谷
      snowPeak(b, rng, side * (gap ? 168 : side > 0 ? 132 : 114), rng.range(-56, 56), 70, rng.range(68, 120));
      if (!gap) {
        snowPeak(b, rng, side * (side < 0 ? 74 : 158), rng.range(-82, 82), 42, rng.range(36, 66));
      }
    }
    if (theme === 'desert') {
      // 左侧宽厚阶梯台地（Mesa），右侧拔地而起的纪念碑三联石塔（Butte Spires）
      if (side < 0) {
        desertButte(b, rng, -rng.range(88, 126), rng.range(-72, 72), rng.range(42, 62), rng.range(38, 66), false);
        desertButte(b, rng, -rng.range(72, 102), rng.range(-85, 85), rng.range(18, 28), rng.range(24, 42), true);
      } else {
        const shift = gap ? 46 : 0;
        const gx = rng.range(82, 112) + shift, gz = rng.range(-55, 55);
        desertButte(b, rng, gx, gz, rng.range(22, 32), rng.range(54, 88), true);
        desertButte(b, rng, gx + rng.range(14, 24), gz + rng.range(-26, 26), rng.range(15, 22), rng.range(36, 62), true);
        desertButte(b, rng, gx - rng.range(8, 16), gz + rng.range(-30, 30), rng.range(12, 18), rng.range(24, 42), true);
      }
    }
    if (gap) continue;
    if (theme === 'terraces') terraces(b, key, side);
    if (theme === 'foothills') {
      // 首页与山麓：混交饱满阔叶大树 + 圆润蓝灰多面体巨石（复刻 overview.webp）
      const treeCount = side < 0 ? 4 : 2;
      for (let i = 0; i < treeCount; i++) {
        const tx = side * rng.range(20, 35);
        const tz = -82 + i * (164 / treeCount) + rng.range(-12, 12);
        broadleafTree(b, tx, 0.2, tz, rng.range(7.2, 11.8));
      }
      for (let i = 0; i < 6; i++) {
        const rx = side * rng.range(19.5, 34), rz = rng.range(-92, 92), rr = rng.range(1.4, 3.2);
        b.add(stone, i % 2 ? 0x6b7485 : 0x576175, rx, 0.3, rz, rr * 1.2, rr * 0.82, rr * 1.15);
      }
      continue;
    }
    if (theme === 'forest') {
      // 茂密轻盈参天林荫长廊：稳重树干基座 + 优雅分叉 + 精选 4 团明暗交错林冠（降面提帧不减氛围！）
      for (let i = 0; i < 8; i++) {
        const z = i * 24 - 84 + rng.range(-3.5, 3.5);
        const h = rng.range(16.5, 22.0);
        const foot = side * rng.range(20.5, 24.5);
        const midX = side * rng.range(17.5, 20.0);
        const topX = side * rng.range(11.5, 14.5);
        b.add(trunk, 0x4b352c, foot, 2.2, z, 1.5, 5.2, 1.5);
        b.beam(0x523b32, [foot, 3.8, z], [midX, h * 0.62, z + 1.0], 0.78, 0.78);
        b.beam(0x5e4539, [midX, h * 0.62, z + 1.0], [topX, h * 0.96, z + 2.0], 0.44, 0.44);
        b.beam(0x543c32, [midX, h * 0.66, z + 0.8], [side * 6.4, h * 0.94, z - 2.4], 0.30, 0.30);
        b.add(stone, 0x1d5438, foot - side * 2.5, h * 0.78, z - 1.5, rng.range(5.4, 7.6), 3.6, rng.range(5.6, 7.8));
        b.add(stone, 0x296c40, topX + side * 1.5, h + 0.4, z + 2.0, rng.range(6.4, 8.8), 3.8, rng.range(6.6, 9.0));
        b.add(oct, 0x4a913e, side * 7.8, h + 1.3, z - 2.2, rng.range(5.8, 7.8), 3.3, rng.range(6.0, 8.0));
        b.add(oct, 0x8cc248, side * 7.6, h + 2.4, z + 1.4, rng.range(4.6, 6.2), 2.5, rng.range(4.8, 6.4));
      }
      // 低面八面体林下灌木丛与苔藓石块
      for (let i = 0; i < 14; i++) {
        const bx = side * rng.range(18.2, 30), bz = rng.range(-95, 95), br = rng.range(1.6, 3.6);
        const col = i % 3 === 0 ? 0x2a663d : i % 3 === 1 ? 0x48853e : 0x566c55;
        b.add(oct, col, bx, 0.25, bz, br * 1.35, br * 0.78, br * 1.25);
      }
      continue;
    }
    if (theme === 'desert') {
      // 自然扁平风化红砂岩 + 辐射状龙舌兰叶丛（彻底替换难看红方糖！）
      for (let i = 0; i < 8; i++) {
        const rx = side * rng.range(20, 44), rz = rng.range(-94, 94), rr = rng.range(1.8, 4.4);
        b.add(stone, i % 2 ? 0xc26338 : 0x9c452d, rx, 0.2, rz, rr * 1.45, rr * 0.62, rr * 1.25);
      }
      for (let i = 0; i < 9; i++) {
        const ax = side * rng.range(19.2, 30), az = rng.range(-94, 94);
        agave(b, ax, 0.05, az, rng.range(0.85, 1.5));
      }
      continue;
    }
    // alpine / coast(左) / terraces：点缀自然比例的多面体岩块与小灌木
    const rockCount = theme === 'coast' ? 8 : 10;
    for (let i = 0; i < rockCount; i++) {
      const x = side * rng.range(19.5, 36), z = rng.range(-95, 95);
      const r = theme === 'coast' ? rng.range(1.4, 3.2) : rng.range(1.1, 2.8);
      const color = theme === 'coast'
        ? (i % 3 === 0 ? 0x4e7c3d : 0xb5663d)
        : theme === 'alpine'
        ? (i % 3 === 0 ? 0xd9ecfa : 0x3b547c)
        : 0x6f7b5c;
      b.add(stone, color, x + side * r * 0.5, 0.15, z, r * 1.25, r * 0.72, r * 1.15);
    }
  }
}

