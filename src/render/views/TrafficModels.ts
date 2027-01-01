import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CARGO_EDGE, type CargoPose } from '../../core/types';
import type { TrafficCar } from '../../core/traffic/TrafficSystem';

const MAX_TRUCKS = 24;
const HYSTERESIS_AHEAD = 6;
const HYSTERESIS_BEHIND = 4;
const STICKY_BONUS = 3;

export interface DetailCandidate {
  id: number;
  ds: number;
}

/**
 * 按视觉距离优先分配有限的近景高精度槽位，并引入滞回与粘性奖励，
 * 避免数组靠前的远车抢占近车高模，也避免车距在阈值附近来回闪烁切换。
 */
export function selectDetailIds(
  candidates: readonly DetailCandidate[],
  activeIds: ReadonlySet<number>,
  maxSlots: number,
  enterRange: number,
  exitRange = enterRange + HYSTERESIS_AHEAD,
  behindRange = 10,
): number[] {
  if (maxSlots <= 0 || !candidates.length) return [];
  const scored: { id: number; score: number }[] = [];
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i]!;
    const active = activeIds.has(c.id);
    const minDs = active ? -behindRange - HYSTERESIS_BEHIND : -behindRange;
    const maxDs = active ? exitRange : enterRange;
    if (c.ds < minDs || c.ds >= maxDs) continue;
    const score = Math.abs(c.ds) - (active ? STICKY_BONUS : 0);
    scored.push({ id: c.id, score });
  }
  if (scored.length <= maxSlots) return scored.map(s => s.id);
  scored.sort((a, b) => a.score - b.score || a.id - b.id);
  const out: number[] = [];
  for (let i = 0; i < maxSlots; i++) out.push(scored[i]!.id);
  return out;
}

function simplifiedTruckGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  function add(geometry: THREE.BufferGeometry, hex: number, x: number, y: number, z: number) {
    const c = new THREE.Color(hex);
    const n = geometry.getAttribute('position').count;
    const attr = new THREE.Float32BufferAttribute(new Float32Array(n * 3), 3);
    for (let i = 0; i < n; i++) attr.setXYZ(i, c.r, c.g, c.b);
    geometry.setAttribute('color', attr);
    parts.push(geometry.translate(x, y, z));
  }
  add(new THREE.BoxGeometry(2.22, 0.5, 8), 0x283132, 0, 0.67, 0);
  add(new THREE.BoxGeometry(2.26, 1.95, 1.97), 0xb43b31, 0, 1.83, -3.06);
  add(new THREE.BoxGeometry(2.28, 0.72, 1.96), 0x23343a, 0, 2.22, -3.1);
  // 镜中及对向来车仍可辨识驾驶室、前灯和进气格栅，所有零件共享一次绘制。
  add(new THREE.BoxGeometry(2.27, 0.29, 0.14), 0x939da0, 0, 0.8, -4.02);
  add(new THREE.BoxGeometry(1.34, 0.48, 0.05), 0x20282b, 0, 1.29, -4.06);
  for (const y of [1.15, 1.31, 1.47]) add(new THREE.BoxGeometry(1.29, 0.045, 0.045), 0x939a9e, 0, y, -4.09);
  add(new THREE.BoxGeometry(0.46, 0.14, 0.04), 0xd8a443, 0, 0.8, -4.11);
  add(new THREE.BoxGeometry(0.46, 0.14, 0.04), 0xd8a443, 0, 0.74, 4.01);
  for (const side of [-1, 1]) {
    add(new THREE.BoxGeometry(0.32, 0.21, 0.1), 0xe7f1ed, side * 0.92, 1.12, -4.05);
    add(new THREE.BoxGeometry(0.14, 0.4, 0.19), 0x252e36, side * 1.22, 2.16, -3.98);
    add(new THREE.BoxGeometry(0.065, 0.77, 0.08), 0xac3d2b, side * 1.11, 2.2, -4.05);
    add(new THREE.BoxGeometry(0.045, 0.77, 0.89), 0xac3d2b, side * 1.13, 2.2, -2.59);
  }
  add(new THREE.BoxGeometry(2.38, 0.64, 6.02), 0xa8aaa5, 0, 1.28, 1);
  for (let i = 0; i < 3; i++) add(new THREE.BoxGeometry(2.39, 0.04, 6.04), 0x677173, 0, 1.1 + i * 0.21, 1);
  for (const side of [-1, 1]) {
    for (const z of [-2.95, 1.66, 2.96]) {
      add(new THREE.CylinderGeometry(0.48, 0.48, 0.34, 14).rotateZ(Math.PI / 2), 0x171a1d, side, 0.48, z);
      add(new THREE.CylinderGeometry(0.26, 0.26, 0.35, 12).rotateZ(Math.PI / 2), 0x797c7a, side, 0.48, z);
    }
  }
  return mergeGeometries(parts);
}

function truckLampGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    new THREE.BoxGeometry(0.27, 0.12, 0.06).translate(-0.76, 0.7, 4.06),
    new THREE.BoxGeometry(0.27, 0.12, 0.06).translate(0.76, 0.7, 4.06),
  ]);
}

const SEDAN_PLATES = [
  ['苏E·CD102', false], ['苏E·D88216', true],
  ['沪B·CD326', false], ['沪A·D63905', true],
  ['浙A·CD798', false], ['浙A·F51280', true],
  ['鲁D·CD821', false], ['京D·CD316', false],
  ['京A·D90412', true], ['皖A·CD272', false],
] as const;

const plateIndex = (id: number) => Math.abs(id) % SEDAN_PLATES.length;
export const greenPlate = (id: number) => SEDAN_PLATES[plateIndex(id)]![1];

export class TrafficModels {
  readonly root = new THREE.Group();
  private readonly crate: THREE.Mesh;
  private readonly truckBodies: THREE.InstancedMesh;
  private readonly truckLoads: THREE.InstancedMesh;
  private readonly truckLamps: THREE.InstancedMesh;
  private truckBodyCount = 0;
  private truckLoadCount = 0;
  private truckLampCount = 0;
  private readonly color = new THREE.Color();
  detailRange = 62;

  constructor() {
    const crateMat = new THREE.MeshLambertMaterial({color:0xcf8746,flatShading:true});
    const crateGeo = new THREE.BoxGeometry(CARGO_EDGE, CARGO_EDGE, CARGO_EDGE);
    this.crate = new THREE.Mesh(crateGeo, crateMat);
    this.crate.visible = false;
    this.crate.castShadow = true;

    const loadGeo = crateGeo.clone().translate(0, 1.84, 3.22);
    this.truckBodies = new THREE.InstancedMesh(
      simplifiedTruckGeometry(),
      new THREE.MeshLambertMaterial({vertexColors:true,flatShading:true}),
      MAX_TRUCKS,
    );
    this.truckLoads = new THREE.InstancedMesh(loadGeo, crateMat, MAX_TRUCKS);
    this.truckLamps = new THREE.InstancedMesh(
      truckLampGeometry(),
      new THREE.MeshBasicMaterial({ toneMapped: false }),
      MAX_TRUCKS,
    );
    this.truckLamps.setColorAt(0,this.color);
    this.truckLamps.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    for (const batch of [this.truckBodies, this.truckLoads, this.truckLamps]) {
      batch.frustumCulled = false;
      batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      batch.visible = false;
      batch.count = 0;
    }
    this.root.add(this.crate, this.truckBodies, this.truckLoads, this.truckLamps);
  }

  begin(cargo: CargoPose | null, origin: number): void {
    this.truckBodyCount = this.truckLoadCount = this.truckLampCount = 0;
    this.crate.visible = !!cargo;
    if (cargo) {
      this.crate.position.set(cargo.x, cargo.y, origin - cargo.s);
      this.crate.quaternion.copy(cargo.rotation);
    }
  }

  showTruck(car: TrafficCar, pose: THREE.Object3D): void {
    pose.updateMatrix();
    if (this.truckBodyCount < MAX_TRUCKS) {
      this.truckBodies.setMatrixAt(this.truckBodyCount++, pose.matrix);
      this.truckLamps.setMatrixAt(this.truckLampCount, pose.matrix);
      this.truckLamps.setColorAt(this.truckLampCount, this.color.setHex(car.braking ? 0xff3228 : 0x9d1b13));
      this.truckLampCount++;
    }
    if (car.loaded && this.truckLoadCount < MAX_TRUCKS) {
      this.truckLoads.setMatrixAt(this.truckLoadCount++, pose.matrix);
    }
  }

  commit(): void {
    this.truckBodies.count = this.truckBodyCount;
    this.truckBodies.visible = this.truckBodyCount > 0;
    if (this.truckBodyCount > 0) this.truckBodies.instanceMatrix.needsUpdate = true;

    this.truckLoads.count = this.truckLoadCount;
    this.truckLoads.visible = this.truckLoadCount > 0;
    if (this.truckLoadCount > 0) this.truckLoads.instanceMatrix.needsUpdate = true;

    this.truckLamps.count = this.truckLampCount;
    this.truckLamps.visible = this.truckLampCount > 0;
    if (this.truckLampCount > 0) {
      this.truckLamps.instanceMatrix.needsUpdate = true;
      if (this.truckLamps.instanceColor) this.truckLamps.instanceColor.needsUpdate = true;
    }
  }
}
