import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { VehicleKind } from '../../core/traffic/VehicleKinds';

function coloredBox(w: number, h: number, d: number, hex: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(w, h, d);
  if (rx) geo.rotateX(rx);
  if (ry) geo.rotateY(ry);
  if (rz) geo.rotateZ(rz);
  geo.translate(x, y, z);
  return paintGeo(geo, hex);
}

function coloredCyl(rt: number, rb: number, h: number, segs: number, hex: number, x: number, y: number, z: number, rx = 0, rz = Math.PI / 2): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(rt, rb, h, segs);
  if (rx) geo.rotateX(rx);
  if (rz) geo.rotateZ(rz);
  geo.translate(x, y, z);
  return paintGeo(geo, hex);
}

function paintGeo(geo: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const nonIndexed = geo.index ? geo.toNonIndexed() : geo;
  nonIndexed.deleteAttribute('uv');
  const count = nonIndexed.getAttribute('position').count;
  const col = new THREE.Color(hex);
  const arr = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) col.toArray(arr, i * 3);
  nonIndexed.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return nonIndexed;
}

/** 电动三轮车：蓝/红棚顶风挡 + 单前轮车把 + 满载纸箱/菜筐的货斗 */
function buildEtrikeGeometry(): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  // 车架与前叉
  p.push(coloredBox(0.95, 0.14, 2.2, 0x263238, 0, 0.36, 0.05));
  // 车头护板与蓝色半棚（经典“老头乐/拉货三轮”造型）
  p.push(coloredBox(0.92, 0.78, 0.56, 0x1565c0, 0, 0.78, -0.82));
  p.push(coloredBox(0.86, 0.52, 0.08, 0x90caf9, 0, 1.32, -0.98, 0.14)); // 前风挡
  p.push(coloredBox(0.96, 0.08, 0.92, 0x1e88e5, 0, 1.56, -0.62)); // 遮雨棚顶
  for (const s of [-0.42, 0.42]) {
    p.push(coloredBox(0.05, 0.54, 0.05, 0x37474f, s, 1.3, -0.96));
    p.push(coloredBox(0.05, 0.54, 0.05, 0x37474f, s, 1.3, -0.22));
  }
  // 骑手剪影（草帽/头盔 + 夹克）
  p.push(coloredBox(0.46, 0.48, 0.32, 0x3949ab, 0, 1.02, -0.52));
  p.push(coloredCyl(0.14, 0.14, 0.22, 10, 0xfdd835, 0, 1.36, -0.52, 0, 0));
  // 前大灯
  p.push(coloredBox(0.24, 0.14, 0.08, 0xfff9c4, 0, 0.84, -1.12));
  // 货斗（红/蓝色铁皮栏板）
  p.push(coloredBox(1.18, 0.44, 1.36, 0x1976d2, 0, 0.66, 0.54));
  p.push(coloredBox(1.22, 0.06, 1.40, 0x0d47a1, 0, 0.90, 0.54));
  // 货斗里的纸箱与绿菜筐
  p.push(coloredBox(0.52, 0.48, 0.58, 0xc89352, -0.24, 1.12, 0.34));
  p.push(coloredBox(0.46, 0.36, 0.54, 0x43a047, 0.26, 1.04, 0.56));
  p.push(coloredBox(0.42, 0.32, 0.42, 0xd8a866, 0.18, 1.34, 0.48));
  // 三只车轮（前1后2）
  p.push(coloredCyl(0.24, 0.24, 0.14, 12, 0x16181c, 0, 0.24, -1.06));
  p.push(coloredCyl(0.13, 0.13, 0.15, 10, 0x90a4ae, 0, 0.24, -1.06));
  for (const s of [-0.56, 0.56]) {
    p.push(coloredCyl(0.26, 0.26, 0.16, 12, 0x16181c, s, 0.26, 0.72));
    p.push(coloredCyl(0.14, 0.14, 0.17, 10, 0x90a4ae, s, 0.26, 0.72));
  }
  return mergeGeometries(p);
}

/** 外卖电动二轮车：轻巧踏板 + 鲜黄外卖骑手头盔夹克 + 方形保温外卖箱 */
function buildEbikeGeometry(): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  // 车身踏板与前壳
  p.push(coloredBox(0.42, 0.22, 1.28, 0x263238, 0, 0.38, 0.02));
  p.push(coloredBox(0.44, 0.62, 0.34, 0x1e88e5, 0, 0.68, -0.54, -0.18));
  p.push(coloredBox(0.68, 0.06, 0.07, 0x212121, 0, 0.98, -0.48)); // 车把
  p.push(coloredBox(0.18, 0.12, 0.07, 0xfffde7, 0, 0.84, -0.72)); // 车头灯
  // 骑手（鲜亮黄蓝外卖冲锋衣 + 头盔）
  p.push(coloredBox(0.44, 0.54, 0.28, 0xffca28, 0, 1.02, 0.02, 0.18));
  p.push(coloredBox(0.38, 0.34, 0.30, 0x263238, 0, 0.62, 0.06));
  p.push(coloredCyl(0.14, 0.14, 0.24, 10, 0xffd54f, 0, 1.38, -0.04, 0, 0)); // 头盔
  p.push(coloredBox(0.22, 0.09, 0.08, 0x151c22, 0, 1.38, -0.16)); // 护目镜
  // 后座大号外卖保温箱（极具辨识度！）
  p.push(coloredBox(0.50, 0.46, 0.48, 0xffb300, 0, 0.86, 0.58));
  p.push(coloredBox(0.52, 0.08, 0.50, 0x212121, 0, 1.10, 0.58));
  // 前后双轮
  for (const z of [-0.66, 0.62]) {
    p.push(coloredCyl(0.22, 0.22, 0.12, 12, 0x14171a, 0, 0.22, z));
    p.push(coloredCyl(0.11, 0.11, 0.13, 10, 0x9ea7ad, 0, 0.22, z));
  }
  return mergeGeometries(p);
}

/** 五菱风格面包车：银白高顶方盒子、短车头、行李架 */
function buildVanGeometry(): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  p.push(coloredBox(1.66, 0.82, 4.18, 0xd8dfe3, 0, 0.68, 0));
  p.push(coloredBox(1.56, 0.82, 3.35, 0xe8eef2, 0, 1.48, 0.32));
  p.push(coloredBox(1.58, 0.72, 0.56, 0xd8dfe3, 0, 1.38, -1.62, 0.36)); // 斜风挡底座
  p.push(coloredBox(1.60, 0.52, 3.24, 0x1e2c38, 0, 1.46, 0.34)); // 侧窗与后窗
  p.push(coloredBox(1.48, 0.50, 0.12, 0x1e2c38, 0, 1.42, -1.78, 0.34)); // 前挡风
  // 车顶行李架
  for (const s of [-0.62, 0.62]) p.push(coloredBox(0.05, 0.07, 2.4, 0x37474f, s, 1.94, 0.42));
  // 前后保险杠与格栅
  p.push(coloredBox(1.68, 0.24, 0.14, 0x263238, 0, 0.34, -2.08));
  p.push(coloredBox(1.68, 0.24, 0.14, 0x263238, 0, 0.34, 2.08));
  p.push(coloredBox(0.92, 0.18, 0.06, 0x182026, 0, 0.66, -2.10));
  for (const s of [-0.62, 0.62]) {
    p.push(coloredBox(0.26, 0.16, 0.08, 0xeef9ff, s, 0.70, -2.09));
    p.push(coloredBox(0.20, 0.32, 0.07, 0xb71c1c, s, 0.78, 2.09));
  }
  for (const s of [-0.76, 0.76]) {
    for (const z of [-1.28, 1.24]) {
      p.push(coloredCyl(0.30, 0.30, 0.20, 12, 0x15181c, s, 0.30, z));
      p.push(coloredCyl(0.17, 0.17, 0.21, 10, 0x90a4ae, s, 0.30, z));
    }
  }
  return mergeGeometries(p);
}

/** 高速大客车：修长高大、蓝白涂装、整排暗色客窗、车顶空调机组 */
function buildBusGeometry(): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  p.push(coloredBox(2.46, 2.62, 10.3, 0xf2f5f8, 0, 1.82, 0));
  p.push(coloredBox(2.50, 0.52, 10.34, 0x1565c0, 0, 0.92, 0)); // 蓝色腰带
  p.push(coloredBox(2.50, 0.18, 10.34, 0xef5350, 0, 1.26, 0)); // 红色细条
  p.push(coloredBox(2.50, 1.08, 9.4, 0x16242f, 0, 2.18, 0.1)); // 整排观光车窗
  p.push(coloredBox(2.36, 1.38, 0.14, 0x16242f, 0, 2.12, -5.16)); // 大前风挡
  // 车顶空调鼓包
  p.push(coloredBox(1.56, 0.28, 2.8, 0xdbe3ea, 0, 3.24, -0.4));
  // 前灯与尾灯
  for (const s of [-0.94, 0.94]) {
    p.push(coloredBox(0.36, 0.18, 0.08, 0xeef9ff, s, 0.86, -5.17));
    p.push(coloredBox(0.28, 0.42, 0.08, 0xc62828, s, 1.02, 5.17));
  }
  for (const s of [-1.14, 1.14]) {
    for (const z of [-3.35, 2.85]) {
      p.push(coloredCyl(0.46, 0.46, 0.32, 14, 0x14171a, s, 0.46, z));
      p.push(coloredCyl(0.24, 0.24, 0.33, 12, 0x8d979e, s, 0.46, z));
    }
  }
  return mergeGeometries(p);
}

/** 城市 SUV / 越野车：比轿车高宽、深灰/珠光涂装、车顶行李条 */
function buildSuvGeometry(): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  p.push(coloredBox(1.92, 0.72, 4.62, 0x37474f, 0, 0.74, 0));
  p.push(coloredBox(1.74, 0.66, 2.66, 0x455a64, 0, 1.38, 0.42));
  p.push(coloredBox(1.78, 0.50, 2.52, 0x16222c, 0, 1.38, 0.42));
  p.push(coloredBox(1.96, 0.24, 4.66, 0x1d2328, 0, 0.34, 0)); // 黑色包围
  for (const s of [-0.72, 0.72]) {
    p.push(coloredBox(0.06, 0.06, 2.1, 0xb0bec5, s, 1.74, 0.42)); // 行李条
    p.push(coloredBox(0.36, 0.12, 0.08, 0xe8f8ff, s * 0.95, 0.84, -2.32));
    p.push(coloredBox(0.42, 0.14, 0.08, 0xb71c1c, s * 0.92, 0.92, 2.32));
  }
  for (const s of [-0.88, 0.88]) {
    for (const z of [-1.42, 1.42]) {
      p.push(coloredCyl(0.37, 0.37, 0.26, 12, 0x14171a, s, 0.37, z));
      p.push(coloredCyl(0.22, 0.22, 0.27, 10, 0x90a4ae, s, 0.37, z));
    }
  }
  return mergeGeometries(p);
}

/** 农用拖拉机（平原高速误入彩蛋）：红绿车头 + 大后轮 + 烟囱 + 小拖斗 */
function buildTractorGeometry(): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  // 发动机罩 + 排气管
  p.push(coloredBox(0.92, 0.68, 1.36, 0x2e7d32, 0, 0.92, -1.24));
  p.push(coloredCyl(0.05, 0.05, 0.88, 8, 0x263238, -0.34, 1.54, -1.42, 0, 0));
  // 驾驶座棚架
  p.push(coloredBox(1.12, 0.08, 0.92, 0xc62828, 0, 1.88, -0.28));
  for (const s of [-0.48, 0.48]) {
    p.push(coloredBox(0.06, 0.88, 0.06, 0x263238, s, 1.44, -0.68));
    p.push(coloredBox(0.06, 0.88, 0.06, 0x263238, s, 1.44, 0.12));
  }
  // 拖斗
  p.push(coloredBox(1.64, 0.56, 1.82, 0x1b5e20, 0, 0.84, 1.18));
  p.push(coloredBox(1.48, 0.28, 1.58, 0xc8a45c, 0, 1.18, 1.18)); // 稻草/农货
  // 前小轮 + 中大轮 + 拖斗轮
  for (const s of [-0.62, 0.62]) p.push(coloredCyl(0.30, 0.30, 0.20, 12, 0x15181c, s, 0.30, -1.55));
  for (const s of [-0.76, 0.76]) {
    p.push(coloredCyl(0.56, 0.56, 0.30, 14, 0x15181c, s, 0.56, -0.32));
    p.push(coloredCyl(0.28, 0.28, 0.31, 10, 0xfbc02d, s, 0.56, -0.32));
  }
  for (const s of [-0.74, 0.74]) p.push(coloredCyl(0.34, 0.34, 0.22, 12, 0x15181c, s, 0.34, 1.32));
  return mergeGeometries(p);
}

export type ExtraKind = Exclude<VehicleKind, 'sedan' | 'truck' | 'police'>;
const EXTRA_KINDS: readonly ExtraKind[] = ['etrike', 'ebike', 'van', 'bus', 'suv', 'tractor'] as const;
const MAX_PER_KIND = 24;

/**
 * 新增中国路况车种的实例化渲染批（零外部 GLB 依赖，单次合并几何，画质与帧率兼顾）
 * 同时管理双闪（危险报警灯）、逆行远光灯、倒车白灯等高辨识度信号灯。
 */
export class ExtraTrafficMeshes {
  readonly root = new THREE.Group();
  private readonly batches: Record<ExtraKind, THREE.InstancedMesh>;
  private readonly counts: Record<ExtraKind, number> = {
    etrike: 0, ebike: 0, van: 0, bus: 0, suv: 0, tractor: 0,
  };
  private readonly signalLights: THREE.InstancedMesh;
  private signalCount = 0;
  private readonly lampDummy = new THREE.Object3D();
  private readonly lampColor = new THREE.Color();

  constructor() {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.52, metalness: 0.18 });
    this.batches = {
      etrike: this.makeBatch(buildEtrikeGeometry(), mat),
      ebike: this.makeBatch(buildEbikeGeometry(), mat),
      van: this.makeBatch(buildVanGeometry(), mat),
      bus: this.makeBatch(buildBusGeometry(), mat),
      suv: this.makeBatch(buildSuvGeometry(), mat),
      tractor: this.makeBatch(buildTractorGeometry(), mat),
    };

    // 双闪黄灯、逆行远光白灯、倒车白灯统一一个实例批次绘制
    const lampGeo = new THREE.BoxGeometry(0.22, 0.14, 0.08);
    const lampMat = new THREE.MeshBasicMaterial({ toneMapped: false });
    this.signalLights = new THREE.InstancedMesh(lampGeo, lampMat, 96);
    this.signalLights.frustumCulled = false;
    this.signalLights.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.signalLights.visible = false;
    this.signalLights.count = 0;
    this.root.add(this.signalLights);
  }

  setShadowsEnabled(enabled: boolean): void {
    for (const k of EXTRA_KINDS) {
      this.batches[k].castShadow = enabled;
    }
  }

  private makeBatch(geo: THREE.BufferGeometry, mat: THREE.Material): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geo, mat, MAX_PER_KIND);
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.visible = false;
    mesh.count = 0;
    this.root.add(mesh);
    return mesh;
  }

  begin(): void {
    for (const k of EXTRA_KINDS) this.counts[k] = 0;
    this.signalCount = 0;
  }

  addVehicle(kind: ExtraKind, matrix: THREE.Matrix4): void {
    const idx = this.counts[kind];
    if (idx >= MAX_PER_KIND) return;
    this.batches[kind].setMatrixAt(idx, matrix);
    this.counts[kind] = idx + 1;
  }

  /** 添加车辆信号灯（双闪琥珀灯 / 逆行远光 / 倒车白灯） */
  addSignals(
    pose: THREE.Object3D,
    halfW: number,
    halfL: number,
    height: number,
    opts: { indicator?: -1 | 1; hazard?: boolean; wrongWay?: boolean; reversing?: boolean; blinkOn: boolean },
  ): void {
    const pushLamp = (lx: number, ly: number, lz: number, sx: number, sy: number, hex: number) => {
      if (this.signalCount >= 96) return;
      this.lampDummy.position.set(lx, ly, lz).applyQuaternion(pose.quaternion).add(pose.position);
      this.lampDummy.quaternion.copy(pose.quaternion);
      this.lampDummy.scale.set(sx, sy, 1);
      this.lampDummy.updateMatrix();
      this.signalLights.setMatrixAt(this.signalCount, this.lampDummy.matrix);
      this.signalLights.setColorAt(this.signalCount, this.lampColor.setHex(hex));
      this.signalCount++;
    };

    const y = Math.min(1.05, height * 0.56);
    if (opts.wrongWay) {
      // 逆行车辆：超亮冷白远光灯指向玩家（本地 −Z 端，因为 yaw = PI 时 −Z 朝向玩家）
      for (const s of [-1, 1]) {
        pushLamp(s * (halfW * 0.68), y, -halfL - 0.08, 1.9, 1.6, 0xfffef0);
      }
    }
    if (opts.reversing) {
      // 倒车车辆：尾部亮起醒目白光倒车灯
      for (const s of [-1, 1]) {
        pushLamp(s * (halfW * 0.62), y, halfL + 0.08, 1.5, 1.3, 0xffffff);
      }
    }
    if ((opts.hazard || opts.indicator) && opts.blinkOn) {
      // 危险双闪琥珀灯（前后两侧同步闪烁）
      const zEnd = opts.wrongWay ? -halfL - 0.1 : halfL + 0.1;
      for (const s of [-1, 1]) {
        if (!opts.hazard && opts.indicator !== s) continue;
        pushLamp(s * (halfW * 0.78), y + 0.06, zEnd, 1.45, 1.35, 0xffaa00);
      }
    }
  }

  commit(): void {
    for (const k of EXTRA_KINDS) {
      const count = this.counts[k];
      const mesh = this.batches[k];
      mesh.count = count;
      mesh.visible = count > 0;
      if (count > 0) mesh.instanceMatrix.needsUpdate = true;
    }
    this.signalLights.count = this.signalCount;
    this.signalLights.visible = this.signalCount > 0;
    if (this.signalCount > 0) {
      this.signalLights.instanceMatrix.needsUpdate = true;
      if (this.signalLights.instanceColor) this.signalLights.instanceColor.needsUpdate = true;
    }
  }
}
