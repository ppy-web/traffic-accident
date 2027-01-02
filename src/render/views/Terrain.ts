import * as THREE from 'three';
import { SeededRandom } from '../../core/rng/SeededRandom';
import { nextTunnelBounds, TUNNEL_HALF_LENGTH } from '../../core/world/BiomeTimeline';
import { palettes, sceneryBlend, themeAt, type Theme } from './ScenicRoute';
import { HIGHWAY_SPEC, TOTAL_ROAD_WIDTH } from '../../core/world/HighwayConfig';
import { applyRoadCurveToMaterial } from '../effects/RoadCurveShader';
import { billboardOffset, bridgeAt, tunnelAt } from './Scenery';
import { StaticBatch } from './StaticBatch';
import { landmarks } from './Landmarks';

const {chunkLength} = HIGHWAY_SPEC;
const {sin,cos,abs,PI,max,min} = Math;
const {smoothstep,lerp} = THREE.MathUtils;
const edge = TOTAL_ROAD_WIDTH/2;
const distances = [edge,18.2,22,27,34,44,58,76,98,128,166,226,300];
type Point = [number,number,number];

function elevation(theme: Theme, x: number, s: number): number {
  const d = abs(x);
  const bank = smoothstep(d, 17, 23) * (0.72 + 0.42 * sin(x * 0.16 + s * 0.058)) - 0.22;
  if (theme === 'city') {
    const wave = 0.42 * sin(s * 0.16 + d * 0.25) * cos(d * 0.21 - s * 0.09) + 0.22 * sin(s * 0.31 - d * 0.37);
    return lerp(-0.22, -3.15 + wave, smoothstep(d, 16.2, 22.5));
  }
  if (theme === 'coast' && x > 0) {
    // 右侧紧贴护栏急坠为嶙峋锯齿暖橙海崖，26m 外汇入剧烈起伏的低多边形宝石蓝大海（保持 terrainHeight(60,15900) < -2）。
    const cliffLip = smoothstep(d, 16.2, 19.5) * (1 - smoothstep(d, 20.5, 27.5)) * (1.55 + 1.15 * sin(s * 0.13 + d * 0.42));
    const sea = -3.15 + 0.65 * sin(s * 0.14 + d * 0.28) * cos(d * 0.19 - s * 0.09) + 0.28 * sin(s * 0.31 - d * 0.44);
    return lerp(-0.18, sea, smoothstep(d, 18.2, 26.5)) + cliffLip;
  }
  if (theme === 'coast' && x < 0) {
    // 左侧沿海悬崖：起伏棱角分明的锯齿暖橙海崖山坡。
    const a = smoothstep(d, 17.2, 82);
    const crag = 0.64 + 0.28 * sin(s * 0.039 + d * 0.072) + 0.20 * cos(s * 0.092 - d * 0.062)
      + 0.18 * sin(s * 0.16 + d * 0.22);
    return bank + a * crag * 48;
  }
  if (theme === 'alpine') {
    const ridgeNoise = 0.68 + 0.26 * sin(s * 0.032 + x * 0.056) + 0.18 * cos(s * 0.068 - x * 0.066)
      + 0.15 * sin(s * 0.088 + d * 0.21);
    if (x < 0) {
      // 左侧紧贴公路拔地而起的崎岖刀削冰川峭壁（复刻 snow-canyon.webp 左侧强压迫感深蓝白雪岩崖）。
      const cliff = smoothstep(d, 17.6, 46) * 32 + smoothstep(d, 46, 138) * 34;
      const stepCrag = smoothstep(d, 18, 34) * 3.0 * sin(s * 0.11 + d * 0.35);
      return bank + cliff * ridgeNoise + stepCrag;
    }
    // 右侧急坠为清晰可见的翡翠蓝冰川河谷（d=26..78），对岸迅速拔起高耸雪山。
    const riverValley = smoothstep(d, 20, 34) * (1 - smoothstep(d, 68, 98));
    const farPeak = smoothstep(d, 78, 168) * 52 * ridgeNoise;
    const nearBank = smoothstep(d, 18, 23) * (1 - smoothstep(d, 23, 33)) * 1.4;
    return lerp(bank + nearBank + farPeak, -5.6 + 0.24 * sin(s * 0.16 + d * 0.31), riverValley);
  }
  if (theme === 'desert') {
    // 流畅斜向风蚀沙丘波浪。
    const a = smoothstep(d, 18, 96);
    const dune = 0.52 + 0.38 * sin(s * 0.024 + d * 0.048 * Math.sign(x)) + 0.22 * cos(s * 0.056 - d * 0.036);
    const ripple = 0.8 * sin(s * 0.12 + d * 0.21);
    return bank + a * dune * 16.5 + smoothstep(d, 20, 48) * ripple;
  }
  if (theme === 'foothills') {
    // 对标 overview.webp：左侧连绵起伏青翠丘陵，右侧 44~145m 点缀静谧夕阳湖湾。
    if (x > 0) {
      const lake = smoothstep(d, 38, 56) * (1 - smoothstep(d, 128, 176));
      const farHill = smoothstep(d, 140, 260) * 18 * (0.65 + 0.35 * sin(s * 0.028 + d * 0.04));
      const nearSlope = smoothstep(d, 18, 36) * (1 - lake) * (2.6 + 1.4 * sin(s * 0.045 + d * 0.09));
      return lerp(bank + nearSlope + farHill, -1.9 + 0.12 * sin(s * 0.21 + d * 0.31), lake);
    }
    const a = smoothstep(d, 18, 92);
    const hill = 0.65 + 0.26 * sin(s * 0.032 + d * 0.055) + 0.16 * cos(s * 0.072 - d * 0.042);
    return bank + a * hill * 14.5;
  }
  if (theme === 'terraces') {
    const a = smoothstep(d, 18, 86);
    const swell = 0.66 + 0.24 * sin(s * 0.03 + x * 0.045) + 0.12 * cos(s * 0.074);
    return bank + a * swell * 5.2;
  }
  // forest：柔和起伏的苍翠森林坡地
  const a = smoothstep(d, 18, 90);
  const swell = 0.68 + 0.25 * sin(s * 0.036 + x * 0.058) + 0.15 * cos(s * 0.082 - x * 0.042);
  return bank + a * swell * 11.5;
}

export function terrainHeight(x:number,s:number): number {
  const {from,to,t} = sceneryBlend(s);
  const y = elevation(from,x,s);
  return from===to ? y : lerp(y,elevation(to,x,s),t);
}

/** 洞口以上的山体衔接侧坡，顶点落在拱顶之外，避免穿进隧道内壁。 */
function rockHeight(x: number,s: number): number {
  const inside = TUNNEL_HALF_LENGTH - abs(s - nextTunnelBounds(s).centerS);
  const crest = 10.52+smoothstep(inside,0,47)*
    (16+4*sin(0.09*x+0.07*s)+1.45*cos(x*0.35+s*0.17));
  const outer = 18+28*smoothstep(inside,0,23);
  return crest*(1-smoothstep(abs(x),16,outer))-smoothstep(abs(x),16,outer);
}

function tunnelHill(key: number): THREE.BufferGeometry {
  const hill = new THREE.PlaneGeometry(92,chunkLength,24,20).rotateX(-PI/2);
  const pos = hill.getAttribute('position');
  const colors = new THREE.BufferAttribute(new Float32Array(3*pos.count),3);
  for (let i=0;i<pos.count;i++) {
    const x = pos.getX(i), z = pos.getZ(i), s = (key+0.5)*chunkLength-z;
    const y = rockHeight(x,s);
    pos.setY(i,y);
    const green = smoothstep(y, 12, 22);
    colors.setXYZ(i, lerp(0.28, 0.24, green), lerp(0.32, 0.42, green), lerp(0.36, 0.27, green));
  }
  hill.setAttribute('color',colors);
  hill.computeVertexNormals();
  return hill;
}

const _cA = new THREE.Color();
const _cB = new THREE.Color();
const _cC = new THREE.Color();
const _e1 = new THREE.Vector3();
const _e2 = new THREE.Vector3();
const _fn = new THREE.Vector3();

function faceNormal(a: Point, b: Point, c: Point): THREE.Vector3 {
  _e1.set(b[0]-a[0], b[1]-a[1], b[2]-a[2]);
  _e2.set(c[0]-a[0], c[1]-a[1], c[2]-a[2]);
  return _fn.crossVectors(_e1, _e2).normalize();
}

// 按三角面的真实法线斜率、海拔与地貌特征分配手绘感 Low Poly 色块。
function facetColor(theme: Theme, x: number, y: number, ny: number, nx: number, noise: number, out: THREE.Color): THREE.Color {
  const d = abs(x);
  if (theme === 'city') {
    if (d < 19.5) return out.setHex(0x4b5c72);
    // 暮色大江：深普鲁士蓝与暮海蓝交错折面 + 夕阳波峰灿烂金橘碎波（复刻 city-bridge.webp 江面）
    const deep = out.setHex(0x13355c).lerp(_cB.setHex(0x225d91), smoothstep(0.18, 0.82, noise));
    const sunWave = smoothstep(0.56, 0.88, noise * 0.65 + (1 - ny) * 2.2 + abs(nx) * 0.6);
    return deep.lerp(_cB.setHex(noise > 0.72 ? 0xffbe73 : 0xe88b61), sunWave * 0.78);
  }
  if (theme === 'coast' && x > 0) {
    if (d < 26.2 && y > -2.35) {
      // 右侧护栏外急坠暖橙/赤陶/深赭锯齿海崖（彻底移除绿色草条，直插海浪！）
      const steep = 1 - smoothstep(ny, 0.38, 0.86);
      out.setHex(noise > 0.58 ? 0xe69558 : noise > 0.26 ? 0xc4673c : 0x994a33);
      out.lerp(_cB.setHex(0x6e392d), steep * 0.48);
      return out.multiplyScalar(0.86 + noise * 0.26);
    }
    // 宝石蓝低多边形大海：近岸孔雀青 → 深邃宝石蓝 → 丰富洁白碎浪泡沫 + 落日金波
    const depth = smoothstep(d, 26, 175);
    out.setHex(0x26a6bd).lerp(_cB.setHex(0x144f88), depth);
    out.lerp(_cB.setHex(0x1d7cab), smoothstep(0.25, 0.78, noise) * 0.55);
    const waveCrest = smoothstep(0.56, 0.88, noise + (1 - ny) * 1.8 + (1 - depth) * 0.22);
    out.lerp(_cB.setHex(0xe4faff), waveCrest * 0.72);
    const sunWave = smoothstep(0.58, 0.90, (1 - noise) * 0.45 + abs(nx) * 0.75 + depth * 0.25);
    return out.lerp(_cB.setHex(0xffcb82), sunWave * 0.52);
  }
  if (theme === 'coast' && x < 0) {
    // 左侧海岸峭壁：高占比温暖赭橙/赤陶/金褐多面体悬崖 + 缓坡翠绿松林草地
    const rock = 1 - smoothstep(ny, 0.42, 0.90);
    const warmCliff = _cB.setHex(noise > 0.64 ? 0xe89b5c : noise > 0.32 ? 0xc76c3e : 0x924934);
    out.setHex(noise > 0.5 ? 0x6f9440 : 0x4f783a).lerp(warmCliff, max(rock * 1.15, smoothstep(d, 17, 46) * 0.62));
    return out.multiplyScalar(0.86 + noise * 0.26);
  }
  if (theme === 'alpine') {
    if (x > 0 && d > 25 && d < 84 && y < -2.4) {
      // 右侧峡谷底亮丽翡翠冰川河（复刻 snow-canyon.webp 右下角碧蓝冰河）
      return out.setHex(0x1e88ab).lerp(_cB.setHex(0x52d4e3), smoothstep(0.25, 0.86, noise)).multiplyScalar(0.92 + noise * 0.20);
    }
    // 陡峭岩壁呈深普鲁士蓝 → 中层冰灰蓝 → 缓坡纯白积雪，宝石般三阶多面体层次！
    const snowCover = smoothstep(ny, 0.62, 0.90);
    const midRock = smoothstep(ny, 0.35, 0.66);
    const cliffColor = _cB.setHex(noise > 0.52 ? 0x2c4a78 : 0x1e355e)
      .lerp(_cC.setHex(0x5d82b0), midRock * 0.68);
    out.copy(cliffColor).lerp(_cB.setHex(noise > 0.42 ? 0xf2f8ff : 0xc6def7), snowCover);
    return out.multiplyScalar(0.88 + noise * 0.22);
  }
  if (theme === 'desert') {
    // 璀璨金黄风蚀沙丘（严格对标 desert.webp：亮金黄沙丘 × 深红巨岩高反差！）
    const sunlit = smoothstep(-0.32, 0.48, nx * 0.72 + ny * 0.52);
    out.setHex(0xdd8d3e).lerp(_cB.setHex(0xf9cb62), sunlit);
    if (noise > 0.45 && sunlit > 0.42) out.lerp(_cB.setHex(0xfee48e), 0.52);
    return out.multiplyScalar(0.92 + noise * 0.16);
  }
  if (theme === 'foothills') {
    if (x > 0 && d > 42 && d < 162 && y < -0.95) {
      // 首页与山麓右侧静谧夕阳湖泊（复刻 overview.webp）
      return out.setHex(0x255b94).lerp(_cB.setHex(0xf5b16d), smoothstep(0.66, 0.94, noise) * 0.55);
    }
    out.setHex(noise > 0.58 ? 0x8bb04f : noise > 0.25 ? 0x6c9442 : 0x567f3d);
    if (ny < 0.78) out.lerp(_cB.setHex(0x7c8669), (0.78 - ny) * 1.4);
    return out.multiplyScalar(0.86 + noise * 0.26);
  }
  if (theme === 'terraces') {
    return out.setHex(noise > 0.55 ? 0x97b848 : 0x739c3e).multiplyScalar(0.88 + noise * 0.24);
  }
  // forest：层次丰富的苍翠林地苔藓色
  return out.setHex(noise > 0.55 ? 0x568246 : noise > 0.25 ? 0x3f6b3e : 0x2f5437).multiplyScalar(0.84 + noise * 0.28);
}

// 左右两岸使用同一个绝对坐标采样器，水位、颜色与地表跨段连续。
function landscape(batch: StaticBatch, key: number, interchange: boolean) {
  for (const side of [-1, 1]) {
    const grid = Array.from({length: 21}, (_, j) => {
      const s = key * chunkLength + j * 10;
      return distances.map((d, i) => {
        const x = side * d;
        const z = 100 - j * 10 + (j === 0 || j === 20 || i === 0 ? 0 : 2.8 * sin(x * 3.7 + s * 0.91));
        const m = (key + 0.5) * chunkLength - z;
        const y = terrainHeight(x, m);
        const cut = interchange && side > 0 ? (1 - smoothstep(d, 45, 72)) * smoothstep(100 - abs(z), 0, 36) : 0;
        const ground = lerp(y, min(-0.32, y), cut);
        return [x, ground, z] as Point;
      });
    });
    for (let j = 0; j < 20; j++) {
      const {from, to, t} = sceneryBlend(key * chunkLength + j * 10 + 5);
      for (let i = 1; i < distances.length; i++) {
        const l = side > 0 ? i - 1 : i, r = side > 0 ? i : i - 1;
        const a = grid[j]![l]!, b = grid[j]![r]!, c = grid[j + 1]![r]!, dPt = grid[j + 1]![l]!;
        const tris: readonly [Point, Point, Point][] = (i + j) % 2 === 0
          ? [[a, b, c], [a, c, dPt]]
          : [[a, b, dPt], [b, c, dPt]];
        tris.forEach(([p0, p1, p2], k) => {
          const n = faceNormal(p0, p1, p2);
          const cx = (p0[0] + p1[0] + p2[0]) / 3;
          const cy = (p0[1] + p1[1] + p2[1]) / 3;
          const noise = 0.5 + 0.5 * sin(key * 131 + i * 37 + j * 53 + k * 19);
          facetColor(from, cx, cy, n.y, n.x, noise, _cA);
          if (from !== to) {
            const colTo = new THREE.Color();
            facetColor(to, cx, cy, n.y, n.x, noise, colTo);
            _cA.lerp(colTo, t);
          }
          batch.triangle(p0, p1, p2, _cA.getHex());
        });
      }
    }
  }
}

const cone6 = new THREE.ConeGeometry(1, 1, 6, 1, true);
const crownLow = new THREE.IcosahedronGeometry(1, 0);
const crownOct = new THREE.OctahedronGeometry(1, 0);
const trunkGeo = new THREE.CylinderGeometry(0.028, 0.056, 1, 5);
const cactusSeg = new THREE.CylinderGeometry(0.088, 0.098, 1, 6);
const cactusCap = new THREE.SphereGeometry(0.088, 6, 4);

function plant(theme: Theme) {
  const tree = new StaticBatch();
  if (theme === 'desert') {
    // 精致六棱柱萨瓜罗仙人掌：圆润顶帽 + 优雅弧形左右不对称双臂
    tree.add(cactusSeg, 0x4c7e49, 0, 0.48, 0, 1.0, 0.92, 1.0);
    tree.add(cactusCap, 0x5c9152, 0, 0.94, 0, 1.0, 0.9, 1.0);
    for (const side of [-1, 1]) {
      const y = side > 0 ? 0.36 : 0.52;
      const armH = side > 0 ? 0.38 : 0.32;
      const armX = side * 0.24;
      tree.beam(0x3f6e40, [0, y, 0], [armX, y + 0.06, 0], 0.135, 0.135);
      tree.add(cactusSeg, 0x578c4f, armX, y + 0.06 + armH * 0.5, 0, 0.78, armH, 0.78);
      tree.add(cactusCap, 0x6ba059, armX, y + 0.06 + armH, 0, 0.78, 0.72, 0.78);
    }
  } else if (theme === 'forest') {
    // 森林纵深层优雅修长阔叶树：极简低面双团叶冠（大幅减轻密林三角形负担！）
    tree.add(trunkGeo, 0x5a4035, 0, 0.36, 0, 0.9, 0.76, 0.9);
    tree.add(crownLow, 0x266942, 0, 0.74, 0, 0.32, 0.25, 0.31);
    tree.add(crownOct, 0x5c9b40, 0.11, 0.88, 0.05, 0.26, 0.22, 0.26);
  } else if (theme === 'terraces') {
    // 梯田田园阔叶果树：温暖饱满多团块树冠 + 嫩黄绿高光顶层
    tree.add(trunkGeo, 0x6e4d3a, 0, 0.28, 0, 1.05, 0.62, 1.05);
    tree.add(crownLow, 0x2e7041, 0, 0.66, 0, 0.36, 0.27, 0.35);
    tree.add(crownOct, 0x6ca33d, 0.12, 0.82, 0.06, 0.28, 0.24, 0.28);
  } else {
    // 4 层修长紧致冷杉/雪松（开底六棱锥，面数减半同时保留俊朗剪影与沉稳配色）
    tree.add(trunkGeo, 0x52372b, 0, 0.20, 0, 0.76, 0.44, 0.76);
    const layers = theme === 'alpine'
      ? [
        { color: 0x123345, r: 0.23, y: 0.32, h: 0.33, rot: 0.0 },
        { color: 0x1b4b5e, r: 0.185, y: 0.51, h: 0.31, rot: 0.52 },
        { color: 0x2b6675, r: 0.14, y: 0.69, h: 0.29, rot: 1.05 },
        { color: 0x588c99, r: 0.09, y: 0.86, h: 0.24, rot: 1.57 },
      ]
      : theme === 'coast'
      ? [
        { color: 0x164e3e, r: 0.23, y: 0.32, h: 0.34, rot: 0.0 },
        { color: 0x236a48, r: 0.185, y: 0.51, h: 0.31, rot: 0.52 },
        { color: 0x3b8648, r: 0.14, y: 0.70, h: 0.28, rot: 1.05 },
        { color: 0x67a64c, r: 0.09, y: 0.87, h: 0.23, rot: 1.57 },
      ]
      : [
        { color: 0x1d5239, r: 0.24, y: 0.32, h: 0.34, rot: 0.0 },
        { color: 0x32713e, r: 0.19, y: 0.51, h: 0.32, rot: 0.52 },
        { color: 0x4f9144, r: 0.145, y: 0.70, h: 0.29, rot: 1.05 },
        { color: 0x7ab44d, r: 0.095, y: 0.87, h: 0.23, rot: 1.57 },
      ];
    for (const l of layers) {
      tree.add(cone6, l.color, 0, l.y, 0, l.r, l.h, l.r, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), l.rot));
    }
  }
  return tree.geometry();
}

export class Terrain {
  private readonly material = applyRoadCurveToMaterial(new THREE.MeshLambertMaterial({vertexColors:true,flatShading:true}));
  private readonly plants = new Map<Theme,THREE.BufferGeometry>();

  build(key:number,interchange=false) {
    const group = new THREE.Group(), ground = new StaticBatch();
    const middle = (key+.5)*chunkLength;
    const theme = themeAt(middle);
    const covered = !interchange && tunnelAt(key);
    const rng = new SeededRandom(2314+key*911);
    const rand = (a:number,b:number)=>rng.range(a,b);
    landscape(ground,key,interchange);
    if (covered) {
      const cap = new THREE.Mesh(tunnelHill(key),this.material);
      cap.receiveShadow = true;
      cap.frustumCulled = false;
      group.add(cap);
    }
    if (!covered) landmarks(ground,key,theme,interchange,rng);
    const earth = ground.mesh(this.material,3);
    // 只让林冠在路面投影。高山和楼群不参与近车的阴影遍历。
    earth.castShadow = theme==='forest' && !covered;
    earth.frustumCulled = false;
    // 三面镜子共用低面数分段轮廓，纵向分 10 节以贴合弯道后视镜视野。
    const mirror = new StaticBatch();
    const mSegs = 10;
    const mStep = chunkLength / mSegs;
    for (const side of [-1,1]) {
      const water = theme==='city' || (theme==='coast' && side>0);
      const color = new THREE.Color(water ? 0x266596 : palettes[theme].ground);
      for (let k = 0; k < mSegs; k++) {
        const z0 = -chunkLength / 2 + k * mStep;
        const z1 = z0 + mStep;
        if (side > 0) {
          mirror.quad([160,-.45,z1],[160,-.45,z0],[edge,-.45,z0],[edge,-.45,z1],color);
        } else {
          mirror.quad([-160,-.45,z0],[-160,-.45,z1],[-edge,-.45,z1],[-edge,-.45,z0],color);
        }
      }
    }
    earth.receiveShadow = true;
    group.add(earth);

    let geometry = this.plants.get(theme);
    if (!geometry) {
      geometry = plant(theme);
      this.plants.set(theme,geometry);
    }
    const dense = theme==='forest';
    const count = dense ? 20 : theme==='city' ? 0 : theme==='desert' ? 11 : theme==='terraces' ? 17 : 24;
    const forest = new THREE.InstancedMesh(geometry,this.material,2*count);
    forest.layers.set(3);
    forest.count = 0;
    forest.name = 'forest';
    forest.castShadow = true;
    forest.frustumCulled = false;
    const transform = new THREE.Object3D();
    const poster = billboardOffset(key);
    for (const side of [-1,1]) {
      if ((interchange || theme==='coast') && side>0 || covered) continue;
      for (let i=0;i<count;i++) {
        const z = 100-(i+rand(.13,.87))*chunkLength/count;
        if (bridgeAt(key) && abs(z)<12 || poster!==null && abs(z-poster)<9) continue;
        // 首页/山麓右侧避开湖面，把松树种在路肩和远岸上。
        const d = dense ? rand(23, 46)
          : theme==='terraces' ? rand(19.5, 29)
          : theme==='desert' ? rand(19.5, 42)
          : theme==='alpine' ? (side > 0 ? (i % 3 === 0 ? rand(19.5, 31) : rand(84, 118)) : rand(19.5, 56))
          : theme==='foothills' && side > 0 ? (i % 2 === 0 ? rand(19.5, 36) : rand(148, 178))
          : rand(19.5, 56);
        const x = side*d;
        const groundY = terrainHeight(x, middle - z);
        if (theme==='alpine' && side > 0 && groundY < -3.8) continue;
        const h = dense ? rand(11, 20)
          : theme==='desert' ? rand(2.2, 5.4)
          : theme==='terraces' ? rand(3.5, 6.8)
          : theme==='alpine' ? rand(7.5, 16.5)
          : rand(6.2, 14.2);
        const widthScale = theme==='desert' ? rand(0.92, 1.12) : rand(0.82, 1.18);
        transform.position.set(x, groundY - 0.55, z);
        transform.rotation.set(0, rand(0, 2 * PI), dense ? side * rand(-0.04, 0.08) : rand(-0.03, 0.03));
        transform.scale.set(h * widthScale, h, h * widthScale);
        if (i%3===0) {
          const w = h*.28;
          mirror.triangle([x+w,0,z],[x-w,0,z],[x,h,z],theme==='desert' ? 0x62824b : 0x2a6648);
        }
        transform.updateMatrix();
        forest.setMatrixAt(forest.count,transform.matrix);
        // 温和自然的色相与明度微扰动，保持整体色彩和谐干净。
        forest.setColorAt(forest.count++, new THREE.Color().setRGB(rand(0.86, 1.16), rand(0.88, 1.12), rand(0.86, 1.14)));
      }
    }
    const mirrorMesh = mirror.mesh(this.material,4);
    mirrorMesh.frustumCulled = false;
    group.add(mirrorMesh);
    if (forest.count) group.add(forest);
    return {group,forest};
  }
}

