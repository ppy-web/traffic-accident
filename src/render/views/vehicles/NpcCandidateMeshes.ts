import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { PlayerVehicle } from '../../../core/types';
import type { TrafficCar } from '../../../core/traffic/TrafficSystem';
import { buildNpcCandidateCoachwork } from './PlayerBody';

export type NpcCandidateModel = 'su7' | 'v800' | 'minivan' | 'heavy-truck';

export const NPC_CANDIDATE_MODELS: readonly NpcCandidateModel[] = [
  'su7',
  'v800',
  'minivan',
  'heavy-truck',
] as const;

export interface NpcCandidateAssignment {
  readonly model: NpcCandidateModel;
  readonly scale: number;
}

export interface NpcCandidateMetrics {
  readonly width: number;
  readonly length: number;
  readonly height: number;
  readonly tailY: number;
  readonly tailXRatio: number;
}

const MODEL_METRICS: Record<NpcCandidateModel, NpcCandidateMetrics> = {
  su7: { width: 1.96, length: 5.42, height: 1.47, tailY: 0.87, tailXRatio: 0.34 },
  v800: { width: 2.0, length: 5.5, height: 1.95, tailY: 1.02, tailXRatio: 0.4 },
  minivan: { width: 1.76, length: 4.42, height: 2.13, tailY: 0.8, tailXRatio: 0.42 },
  'heavy-truck': { width: 2.4, length: 7.74, height: 3.29, tailY: 0.93, tailXRatio: 0.36 },
};

const SEDAN_POOL: readonly NpcCandidateModel[] = ['su7', 'v800', 'minivan'] as const;
const MAX_PER_MODEL = 24;

export function candidateMetrics(model: NpcCandidateModel, scale: number): NpcCandidateMetrics {
  const base = MODEL_METRICS[model];
  return {
    width: base.width * scale,
    length: base.length * scale,
    height: base.height * scale,
    tailY: base.tailY * scale,
    tailXRatio: base.tailXRatio,
  };
}

/**
 * 纯函数：按车流 ID、车种与当前玩家所选车型，确定性地将部分兼容 NPC 车映射为“玩家未选中的候选车型”。
 * - 绝不替换 Boss、巡逻警车、公交大巴及乱入非机动车/拖拉机
 * - 绝不把玩家当前已选中的候选车型刷进车流
 * - 同一辆车在整个对局与回放中保持稳定车型，不会中途跳变
 */
export function resolveNpcCandidate(
  car: Pick<TrafficCar, 'id' | 'kind' | 'truck' | 'boss'>,
  playerVehicle: PlayerVehicle,
): NpcCandidateAssignment | null {
  if (car.boss) return null;
  const kind = car.kind ?? (car.truck ? 'truck' : 'sedan');
  if (kind !== 'sedan' && kind !== 'suv' && kind !== 'van' && kind !== 'truck') return null;

  const h = (Math.imul(car.id, 2654435761) >>> 0) % 100;

  if (kind === 'truck') {
    // 保留 50% 货车为经典载货平板车（且 h < 35 自然保留初始中道载货车 id=13），其余替换为工程渣土重卡
    if (playerVehicle !== 'heavy-truck' && h >= 35 && h < 85) {
      return { model: 'heavy-truck', scale: 1.0 };
    }
    return null;
  }

  if (kind === 'van') {
    if (playerVehicle !== 'minivan' && h < 62) {
      return { model: 'minivan', scale: 0.98 };
    }
    if (playerVehicle !== 'v800' && h >= 62 && h < 82) {
      return { model: 'v800', scale: 0.84 };
    }
    return null;
  }

  if (kind === 'suv') {
    if (playerVehicle !== 'su7' && h < 38) {
      return { model: 'su7', scale: 0.9 };
    }
    if (playerVehicle !== 'v800' && h >= 62) {
      return { model: 'v800', scale: 0.9 };
    }
    return null;
  }

  // kind === 'sedan'：主体保持普通轿车，约 36% 槽位按独立哈希均匀分配给未选中的乘用候选车
  if (h >= 36) return null;
  const pool = SEDAN_POOL.filter(m => m !== playerVehicle);
  if (!pool.length) return null;
  const pickIdx = (Math.imul(car.id, 2246822519) >>> 16) % pool.length;
  const model = pool[pickIdx]!;
  const scale = model === 'minivan' ? 0.98 : model === 'su7' ? 0.86 : 0.85;
  return { model, scale };
}

function tintGeo(geo: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('uv');
  const count = g.getAttribute('position').count;
  const col = new THREE.Color(hex);
  const arr = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) col.toArray(arr, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

function lowBox(w: number, h: number, d: number, hex: number, x: number, y: number, z: number): THREE.BufferGeometry {
  return tintGeo(new THREE.BoxGeometry(w, h, d).translate(x, y, z), hex);
}

function lowWheel(r: number, w: number, x: number, z: number, rimHex: number): THREE.BufferGeometry[] {
  return [
    tintGeo(new THREE.CylinderGeometry(r, r, w, 8).rotateZ(Math.PI / 2).translate(x, r, z), 0x171a1f),
    tintGeo(new THREE.CylinderGeometry(r * 0.62, r * 0.62, w + 0.015, 8).rotateZ(Math.PI / 2).translate(x, r, z), rimHex),
  ];
}

/** 远景与三面后视镜专用的极简高辨识剪影（约 180~260 三角形），保留四款候选车的标志配色与比例。 */
export function buildLowCandidateGeometry(model: NpcCandidateModel): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  if (model === 'su7') {
    parts.push(
      lowBox(1.94, 0.7, 5.26, 0x4ac8c6, 0, 0.62, 0),
      lowBox(1.56, 0.48, 2.75, 0x162430, 0, 1.18, 0.34),
      lowBox(1.76, 0.14, 0.08, 0xd81822, 0, 0.86, 2.64),
      lowBox(1.66, 0.24, 0.1, 0x10151c, 0, 0.32, 2.63),
      lowBox(1.4, 0.12, 0.08, 0xf2fbff, 0, 0.68, -2.63),
    );
    for (const s of [-1, 1]) {
      for (const z of [-1.375, 1.695]) parts.push(...lowWheel(0.382, 0.24, s * 0.827, z, 0xd2dbe3));
    }
  } else if (model === 'v800') {
    parts.push(
      lowBox(1.98, 0.9, 5.42, 0x3d424a, 0, 0.72, 0),
      lowBox(1.88, 0.74, 4.18, 0xc8baa2, 0, 1.54, 0.42),
      lowBox(1.9, 0.56, 3.85, 0x162430, 0, 1.52, 0.44),
      lowBox(1.52, 0.14, 0.08, 0xd4d9df, 0, 1.13, 2.72),
      lowBox(0.24, 0.07, 0.28, 0x10151c, 0, 1.94, -0.95),
    );
    for (const s of [-1, 1]) {
      parts.push(
        lowBox(0.2, 0.48, 0.08, 0xc81620, s * 0.84, 1.02, 2.72),
        lowBox(0.26, 0.16, 0.08, 0xf2fbff, s * 0.78, 0.98, -2.72),
      );
      for (const z of [-1.86, 1.7]) parts.push(...lowWheel(0.409, 0.25, s * 0.84, z, 0xe4e2dc));
    }
  } else if (model === 'minivan') {
    parts.push(
      lowBox(1.74, 0.78, 4.36, 0x138c88, 0, 0.72, 0),
      lowBox(1.68, 0.84, 3.84, 0xffedc2, 0, 1.54, 0.18),
      lowBox(1.7, 0.56, 3.55, 0x182b39, 0, 1.52, 0.18),
      lowBox(1.48, 0.07, 2.2, 0xacb6ba, 0, 2.04, 0.24),
    );
    for (const s of [-1, 1]) {
      parts.push(
        lowBox(0.2, 0.46, 0.08, 0xc51824, s * 0.73, 0.82, 2.19),
        lowBox(0.28, 0.2, 0.08, 0xeef9ff, s * 0.67, 0.79, -2.19),
      );
      for (const z of [-1.36, 1.36]) parts.push(...lowWheel(0.328, 0.22, s * 0.738, z, 0xbfc4c1));
    }
  } else {
    // heavy-truck（橙黄工程渣土自卸重卡）
    parts.push(
      lowBox(2.34, 2.1, 2.38, 0xe85f18, 0, 2.02, -2.56),
      lowBox(2.36, 0.92, 1.9, 0x182b39, 0, 2.38, -2.86),
      lowBox(2.26, 1.52, 5.05, 0xffb11c, 0, 2.04, 1.24),
      lowBox(2.3, 0.36, 5.1, 0x185952, 0, 2.86, 1.24),
      lowBox(2.32, 0.2, 0.12, 0xc52d26, 0, 0.52, 3.84),
    );
    for (const s of [-1, 1]) {
      parts.push(
        lowBox(0.32, 0.18, 0.08, 0xd81822, s * 0.8, 0.93, 3.84),
        lowBox(0.36, 0.24, 0.08, 0xeef9ff, s * 0.9, 0.86, -3.82),
      );
      for (const z of [-2.47, 2.17, 3.25]) parts.push(...lowWheel(0.51, 0.32, s * 1.0, z, 0xbfc4c1));
    }
  }
  return mergeGeometries(parts);
}

interface CandidateBatch {
  body: THREE.InstancedMesh;
  tail: THREE.InstancedMesh;
  farLow: THREE.InstancedMesh;
  mirrorLow: THREE.InstancedMesh;
  highCount: number;
  farCount: number;
  mirrorCount: number;
}

/**
 * 玩家未选中候选车辆的 NPC 实例化分层渲染器：
 * - 近中距主镜头（Layer 3）：烘焙的高辨识顶点色车身 + 独立刹车尾灯（关闭动态阴影投影，复用接触阴影，零额外阴影通道开销）
 * - 远景（Layer 0）与三面后视镜（Layer 4）：约 200 三角形的标志配色剪影，大幅削减 3 个镜面通道的顶点数
 * - 同款数量为 0 时直接隐藏且不上传缓冲，零空批次开销
 */
export class NpcCandidateMeshes {
  readonly root = new THREE.Group();
  private readonly bodyMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.34,
    metalness: 0.28,
    side: THREE.DoubleSide,
  });
  private readonly lowMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.46,
    metalness: 0.2,
  });
  private readonly tailMat = new THREE.MeshBasicMaterial({
    toneMapped: false,
    side: THREE.DoubleSide,
  });
  private readonly batches = new Map<NpcCandidateModel, CandidateBatch>();
  private readonly color = new THREE.Color();

  /** 在启动加载阶段一次性预烘焙全部 4 款候选车轻量几何，避免行驶中首次出现卡顿。 */
  warm(): void {
    for (const model of NPC_CANDIDATE_MODELS) {
      this.ensureBatch(model);
    }
  }

  private makeInstanced(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    name: string,
    layer: number,
  ): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geo, mat, MAX_PER_MODEL);
    mesh.name = name;
    mesh.layers.set(layer);
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.castShadow = false;
    mesh.receiveShadow = mat !== this.tailMat;
    mesh.visible = false;
    mesh.count = 0;
    this.root.add(mesh);
    return mesh;
  }

  private ensureBatch(model: NpcCandidateModel): CandidateBatch {
    let batch = this.batches.get(model);
    if (batch) return batch;
    const { body: bodyGeo, tail: tailGeo } = buildNpcCandidateCoachwork(model).buildBaked();
    const lowGeo = buildLowCandidateGeometry(model);

    const body = this.makeInstanced(bodyGeo, this.bodyMat, `NpcCandidateBody_${model}`, 3);
    const tail = this.makeInstanced(tailGeo, this.tailMat, `NpcCandidateTail_${model}`, 3);
    const farLow = this.makeInstanced(lowGeo, this.lowMat, `NpcCandidateFar_${model}`, 0);
    const mirrorLow = this.makeInstanced(lowGeo, this.lowMat, `NpcCandidateMirror_${model}`, 4);

    batch = { body, tail, farLow, mirrorLow, highCount: 0, farCount: 0, mirrorCount: 0 };
    this.batches.set(model, batch);
    return batch;
  }

  begin(): void {
    for (const batch of this.batches.values()) {
      batch.highCount = 0;
      batch.farCount = 0;
      batch.mirrorCount = 0;
    }
  }

  /**
   * 按与玩家的相对距离分流到主镜头近中景高模（Layer 3）或远景/后视镜极简剪影（Layer 0 / Layer 4）。
   */
  add(model: NpcCandidateModel, matrix: THREE.Matrix4, braking: boolean, ds = 20, highRange = 125): void {
    const batch = this.ensureBatch(model);
    const useHigh = ds >= -18 && ds <= highRange;
    if (useHigh) {
      if (batch.highCount < MAX_PER_MODEL) {
        const idx = batch.highCount++;
        batch.body.setMatrixAt(idx, matrix);
        batch.tail.setMatrixAt(idx, matrix);
        batch.tail.setColorAt(idx, this.color.setHex(braking ? 0xff2820 : 0x9e1216));
      }
      // 位于车身旁侧或刚超车后方时，在后视镜专用层补充轻量剪影，避免镜中消失或重绘高模
      if (ds < 10 && batch.mirrorCount < MAX_PER_MODEL) {
        batch.mirrorLow.setMatrixAt(batch.mirrorCount++, matrix);
      }
    } else if (batch.farCount < MAX_PER_MODEL) {
      batch.farLow.setMatrixAt(batch.farCount++, matrix);
    }
  }

  commit(): void {
    for (const batch of this.batches.values()) {
      const hc = batch.highCount;
      batch.body.count = hc;
      batch.tail.count = hc;
      batch.body.visible = hc > 0;
      batch.tail.visible = hc > 0;
      if (hc > 0) {
        batch.body.instanceMatrix.needsUpdate = true;
        batch.tail.instanceMatrix.needsUpdate = true;
        if (batch.tail.instanceColor) batch.tail.instanceColor.needsUpdate = true;
      }

      const fc = batch.farCount;
      batch.farLow.count = fc;
      batch.farLow.visible = fc > 0;
      if (fc > 0) batch.farLow.instanceMatrix.needsUpdate = true;

      const mc = batch.mirrorCount;
      batch.mirrorLow.count = mc;
      batch.mirrorLow.visible = mc > 0;
      if (mc > 0) batch.mirrorLow.instanceMatrix.needsUpdate = true;
    }
  }
}
