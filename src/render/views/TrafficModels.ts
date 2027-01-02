import * as THREE from 'three';
import { vehicleModelRequest } from '../../platform/assets/AssetPipeline';
import { vehicleGlass } from './vehicleGlass';
import type { RoadLight } from './Landscape';
import { bindPolicePaint } from './PoliceCar';
import { fitSedan, rollWheel, sedanWheels } from './SedanRig';
import { plateTexture } from './SedanDisplays';
import type { Viewer, GLTFAsset } from '@xviewer.js/core';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CARGO_EDGE, type CargoPose } from '../../core/types';
import { TRAFFIC_LENGTH, type TrafficCar } from '../../core/traffic/TrafficSystem';
import { sampleRoadCurveAtWorldZ, type RoadCurveSample } from '../effects/RoadCurveShader';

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

function createCrateMaterial(): THREE.MeshStandardMaterial {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#ad622d';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 6; i++) {
    g.fillStyle = i % 2 ? '#ca8844' : '#d09856';
    g.fillRect(0, i * 43, 256, 40);
    g.fillStyle = '#efb977';
    g.fillRect(0, i * 43, 256, 2);
  }
  for (const x of [20, 215]) {
    g.fillStyle = '#2d3334';
    g.fillRect(x, 0, 21, 256);
    g.fillStyle = '#697171';
    g.fillRect(x + 2, 0, 4, 256);
    g.fillStyle = '#eeae47';
    for (let i = 0; i < 6; i++) g.fillRect(x + 9, 44 * i + 7, 7, 6);
  }
  g.fillStyle = '#f8e9c2';
  g.fillRect(54, 84, 86, 76);
  g.fillStyle = '#282f33';
  g.font = 'bold 52px sans-serif';
  g.fillText('↑↑', 64, 135);
  g.fillRect(65, 141, 60, 4);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map, roughness: 0.9 });
}

/** 远距车与模型加载失败时共用的货车几何。所有固定部件合并为单一实例化网格。 */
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

/** 货车大量螺栓、轮圈和钢梁只有颜色与粗糙度不同，将常量搬入顶点，保留原始法线和几何。 */
function packedFinish(side: THREE.Side): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({side,vertexColors:true});
  mat.customProgramCacheKey = () => 'truck-finish-v1';
  mat.onBeforeCompile = shader => {
    shader.vertexShader = 'attribute vec2 finishRM; varying vec2 truckRM;\n'+
      shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\ntruckRM = finishRM;');
    shader.fragmentShader = 'varying vec2 truckRM;\n'+shader.fragmentShader
      .replace('#include <roughnessmap_fragment>','float roughnessFactor = truckRM.x;')
      .replace('#include <metalnessmap_fragment>','float metalnessFactor = truckRM.y;');
  };
  return mat;
}

function packable(mat: THREE.Material): mat is THREE.MeshStandardMaterial {
  return mat instanceof THREE.MeshStandardMaterial && !(mat instanceof THREE.MeshPhysicalMaterial) &&
    !mat.transparent && !mat.vertexColors && !mat.map && !mat.normalMap && !mat.roughnessMap &&
    !mat.metalnessMap && !mat.emissiveMap && !mat.aoMap && !mat.bumpMap &&
    mat.emissive.getHex()===0 && mat.name!=='Lamp_Red';
}

/** 贴图、玻璃、车灯和投影属性不同的部件仍保留各自的材质。 */
function compactStaticMeshes(root: THREE.Group): void {
  root.updateWorldMatrix(true, true);
  const invRoot = root.matrixWorld.clone().invert();
  const buckets = new Map<string, {
    material: THREE.Material;
    castShadow: boolean;
    receiveShadow: boolean;
    packed: boolean;
    meshes: THREE.Mesh[];
  }>();

  const localMat = new THREE.Matrix4();
  root.traverse(node => {
    if (!(node instanceof THREE.Mesh) || Array.isArray(node.material)) return;
    localMat.multiplyMatrices(invRoot, node.matrixWorld);
    if (localMat.determinant() < 0) return;
    const packed = packable(node.material);
    const attrs = Object.keys(node.geometry.attributes).sort().join(',');
    const indexed = node.geometry.index ? 'I' : 'N';
    const id = packed ? 'solid-'+node.material.side : node.material.uuid+'-'+attrs;
    const key = `${id}|${Number(node.castShadow)}${Number(node.receiveShadow)}|${indexed}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        packed,
        material: node.material,
        castShadow: node.castShadow,
        receiveShadow: node.receiveShadow,
        meshes: [],
      };
      buckets.set(key, bucket);
    }
    bucket.meshes.push(node);
  });

  for (const bucket of buckets.values()) {
    if (bucket.meshes.length < 2) continue;
    const clones: THREE.BufferGeometry[] = [];
    for (const mesh of bucket.meshes) {
      const geo = mesh.geometry.clone();
      localMat.multiplyMatrices(invRoot, mesh.matrixWorld);
      geo.applyMatrix4(localMat);
      if (bucket.packed) {
        const mat = mesh.material as THREE.MeshStandardMaterial;
        for (const key of Object.keys(geo.attributes)) {
          if (key!=='position' && key!=='normal') geo.deleteAttribute(key);
        }
        const n = geo.getAttribute('position').count;
        const color = new THREE.BufferAttribute(new Float32Array(n*3),3);
        const rm = new THREE.BufferAttribute(new Float32Array(n*2),2);
        for (let i=0;i<n;i++) {
          color.setXYZ(i,mat.color.r,mat.color.g,mat.color.b);
          rm.setXY(i,mat.roughness,mat.metalness);
        }
        geo.setAttribute('color',color);
        geo.setAttribute('finishRM',rm);
      }
      clones.push(geo);
    }
    const merged = mergeGeometries(clones);
    for (const geo of clones) geo.dispose();
    if (!merged) continue;
    const combined = new THREE.Mesh(merged,bucket.packed ? packedFinish(bucket.material.side) : bucket.material);
    combined.castShadow = bucket.castShadow;
    combined.receiveShadow = bucket.receiveShadow;
    root.add(combined);
    for (const mesh of bucket.meshes) {
      mesh.parent?.remove(mesh);
    }
  }
}

interface DetailCar {
  root: THREE.Object3D;
  paint: THREE.MeshStandardMaterial[];
  lamps: THREE.MeshStandardMaterial[];
  wheels: THREE.Object3D[];
  plate?: THREE.MeshStandardMaterial;
}

function detailCar(template: THREE.Object3D, truck: boolean, decal?: THREE.Texture): DetailCar {
  let plate: THREE.MeshStandardMaterial | undefined;
  const root = new THREE.Group();
  const model = template.clone();
  if (truck) {
    model.rotation.y = Math.PI;
    model.scale.setScalar(0.92);
  } else {
    fitSedan(model, TRAFFIC_LENGTH);
  }
  root.add(model);
  const paint: THREE.MeshStandardMaterial[] = [];
  const lamps: THREE.MeshStandardMaterial[] = [];
  root.traverse(node => {
    if (!(node instanceof THREE.Mesh) || !(node.material instanceof THREE.MeshStandardMaterial)) return;
    const name = node.material.name;
    if (name === 'Glass' || name === 'Glass_Dark' ||
      (node.material instanceof THREE.MeshPhysicalMaterial && node.material.transmission > 0)) {
      const glass = vehicleGlass();
      glass.roughness = .125;
      glass.envMapIntensity = 1.46;
      glass.opacity = name === 'Glass_Dark' ? .89 : truck ? .62 : .76;
      node.material = glass;
    }
    const light = truck ? name === 'Lamp_Red' : name === 'LED_Red';
    const body = !truck && name === 'Coachwork';
    if (body || name === 'Paint_Red' || name === 'Alu') {
      node.castShadow = true;
      node.receiveShadow = true;
    }
    if (light || body) {
      const mat = node.material.clone();
      if (light) {
        mat.emissive.setHex(0xff1b08);
        lamps.push(mat);
      } else {
        mat.map = null;
        mat.roughness = .24;
        mat.metalness = .52;
        mat.envMapIntensity = 1.35;
        paint.push(mat);
      }
      node.material = mat;
    }
    if (!truck && name === 'Plate' && decal) {
      plate = new THREE.MeshStandardMaterial({ map: decal });
      node.material = plate;
    }
    if (!truck && name === 'Lens_Red') {
      node.material = node.material.clone();
      node.material.opacity = 0.42;
      node.material.depthWrite = false;
    }
  });
  if (truck) {
    // 合并静态部件，保留可单独控制的刹车灯。
    compactStaticMeshes(root);
    lamps.length = 0;
    root.traverse(node => {
      if (node instanceof THREE.Mesh && node.material instanceof THREE.MeshStandardMaterial && node.material.name === 'Lamp_Red') {
        lamps.push(node.material);
      }
    });
  }
  // 按材质合并会创建新网格，分层必须在合并之后执行。
  root.traverse(node => { if (node instanceof THREE.Mesh) node.layers.set(3); });
  return { root, paint, lamps, plate, wheels: truck ? [] : sedanWheels(model) };
}

/** 近车纹理、远车色块和镜中剪影按同一车号分配，切换模型精度时车牌不变色。 */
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
  private readonly sedans: DetailCar[] = [];
  private readonly plates = SEDAN_PLATES.map(([text, nev]) => plateTexture(text, nev));
  private truck?: DetailCar;
  private patrol?: DetailCar;
  private truckBodyCount = 0;
  private truckLoadCount = 0;
  private truckLampCount = 0;
  private readonly sedanSlots = new Map<number, number>();
  private readonly activeSedanSet = new Set<number>();
  private readonly activeTruckSet = new Set<number>();
  private activeTruckId: number | null = null;
  private patrolDetailed = false;
  private readonly color = new THREE.Color();
  private readonly curve: RoadCurveSample = { dx: 0, dy: 0, yaw: 0, pitch: 0, bank: 0 };
  detailRange = 62;

  constructor() {
    const crateMat = createCrateMaterial();
    const crateGeo = new THREE.BoxGeometry(CARGO_EDGE, CARGO_EDGE, CARGO_EDGE);
    this.crate = new THREE.Mesh(crateGeo, crateMat);
    this.crate.visible = false;
    this.crate.castShadow = true;

    const loadGeo = crateGeo.clone().translate(0, 1.84, 3.22);
    this.truckBodies = new THREE.InstancedMesh(
      simplifiedTruckGeometry(),
      new THREE.MeshStandardMaterial({ vertexColors:true, roughness:.55, metalness:.22 }),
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

  async load(viewer: Viewer, truckUrl: string, carUrl: string, light?: RoadLight): Promise<boolean> {
    const [truck, car] = await Promise.allSettled([truckUrl, carUrl].map(url => viewer.resources.load<GLTFAsset>(vehicleModelRequest(url))));
    if (truck?.status === 'fulfilled') {
      const model = detailCar(truck.value.scene, true);
      const proxy = new THREE.Mesh(this.truckBodies.geometry,this.truckBodies.material);
      proxy.layers.set(4);
      model.root.add(proxy);
      model.root.visible = false;
      this.root.add(model.root);
      this.truck = model;
    }
    if (car?.status === 'fulfilled') {
      try {
        this.patrol = detailCar(car.value.scene, false, plateTexture('沪A·0110警'));
        bindPolicePaint(this.patrol.root, 0)(true);
        this.patrol.root.visible = false;
        this.root.add(this.patrol.root);
        for (let slot = 0; slot < 3; slot++) {
          const model = detailCar(car.value.scene, false, this.plates[slot]);
          model.root.visible = false;
          this.root.add(model.root);
          this.sedans.push(model);
        }
      } catch (error) {
        console.warn('[Traffic] 轿车细节不可用，保留远景车型。', error);
      }
    }
    // 近车、尾灯与货箱可能在险情中首次进入主相机。提前上传贴图并提交编译，
    // 不等待可选的着色器预热完成，也不因预热失败丢弃已经加载的模型。
    light?.reflect(this.root);
    void viewer.compiler.add(this.root).catch(error => console.warn('[Traffic precompile]', error));
    return !!this.truck && this.sedans.length > 0;
  }

  /** 和座舱共用启动时的小裁剪窗口，在此上传近车几何和所有可替换车牌。 */
  warm(renderer: THREE.WebGLRenderer, draw: () => void): void {
    for (const plate of this.plates) renderer.initTexture(plate);
    const hidden: THREE.Object3D[] = [];
    const culled: THREE.Mesh[] = [];
    try {
      for (const model of [this.truck,this.patrol,this.sedans[0]]) {
        if (!model) continue;
        if (!model.root.visible) hidden.push(model.root);
        model.root.visible = true;
        model.root.traverse(node => {
          if (!(node instanceof THREE.Mesh) || !node.frustumCulled) return;
          culled.push(node);
          node.frustumCulled = false;
        });
      }
      draw();
    } finally {
      for (const mesh of culled) mesh.frustumCulled = true;
      for (const root of hidden) root.visible = false;
    }
  }

  begin(cargo: CargoPose | null, origin: number): void {
    this.truckBodyCount = this.truckLoadCount = this.truckLampCount = 0;
    this.crate.visible = !!cargo;
    if (cargo) {
      const cz = origin - cargo.s;
      sampleRoadCurveAtWorldZ(cz, this.curve);
      const roadX = THREE.MathUtils.clamp(cargo.x, -18, 18);
      this.crate.position.set(cargo.x + this.curve.dx, cargo.y + this.curve.dy + roadX * this.curve.bank, cz);
      this.crate.quaternion.copy(cargo.rotation);
    }
    if (this.truck) this.truck.root.visible = false;
    if (this.patrol) this.patrol.root.visible = false;
    for (const s of this.sedans) s.root.visible = false;
  }

  /**
   * 依据本帧所有可见车距统一分配高模槽位，保留槽位亲和性并避免越界闪烁。
   */
  planDetailSlots(
    sedanCandidates: readonly DetailCandidate[],
    truckCandidates: readonly DetailCandidate[],
    patrolAbsDs: number | null,
  ): void {
    // 1. 轿车高模：距离优先 + 滞回 + 槽位亲和
    const selectedSedans = selectDetailIds(sedanCandidates, this.activeSedanSet, this.sedans.length, this.detailRange);
    this.activeSedanSet.clear();
    const usedSlots = new Set<number>();
    const newlySelected: number[] = [];
    for (const id of selectedSedans) {
      this.activeSedanSet.add(id);
      const prevSlot = this.sedanSlots.get(id);
      if (prevSlot !== undefined && !usedSlots.has(prevSlot)) {
        usedSlots.add(prevSlot);
      } else {
        newlySelected.push(id);
      }
    }
    for (const id of this.sedanSlots.keys()) {
      if (!this.activeSedanSet.has(id)) this.sedanSlots.delete(id);
    }
    let nextSlot = 0;
    for (const id of newlySelected) {
      while (usedSlots.has(nextSlot)) nextSlot++;
      this.sedanSlots.set(id, nextSlot);
      usedSlots.add(nextSlot);
    }

    // 2. 平板货车高模：距离优先 + 滞回；货车超过玩家后方 4m 即退回实例简模，避免 14 万面高模在三面镜重复渲染
    const selectedTrucks = selectDetailIds(
      truckCandidates,
      this.activeTruckSet,
      this.truck ? 1 : 0,
      this.detailRange,
      this.detailRange + HYSTERESIS_AHEAD,
      4,
    );
    this.activeTruckSet.clear();
    this.activeTruckId = selectedTrucks[0] ?? null;
    if (this.activeTruckId !== null) this.activeTruckSet.add(this.activeTruckId);

    // 3. 巡逻警车高模：随画质档位平滑缩放有效距离 + 滞回
    if (!this.patrol || patrolAbsDs === null) {
      this.patrolDetailed = false;
    } else {
      const patrolEnter = Math.max(45, this.detailRange + 43);
      const limit = this.patrolDetailed ? patrolEnter + HYSTERESIS_AHEAD : patrolEnter;
      this.patrolDetailed = patrolAbsDs < limit;
    }
  }

  private applyDetail(detail: DetailCar, car: TrafficCar, pose: THREE.Object3D, paint: number, origin: number): void {
    detail.root.visible = true;
    detail.root.position.copy(pose.position);
    detail.root.position.y += 0.01;
    detail.root.quaternion.copy(pose.quaternion);
    if (detail.plate && detail !== this.patrol) detail.plate.map = this.plates[plateIndex(car.id)]!;
    const travel = car.wrongWay ? -(pose.position.z - origin) : (pose.position.z - origin);
    const roll = travel / 0.304;
    for (let i = 0; i < detail.wheels.length; i++) rollWheel(detail.wheels[i]!, i, roll, 0);
    for (const mat of detail.paint) mat.color.setHex(paint);
    for (const mat of detail.lamps) mat.emissiveIntensity = car.braking ? 4.5 : 0.18;
  }

  /** 渲染常规平板货车（含高模近车或全路实例化简模；撞飞后仍保持货车轮廓不穿帮）。 */
  showTruck(car: TrafficCar, pose: THREE.Object3D, origin: number): void {
    const useDetail = !car.smashed && car.id === this.activeTruckId && !!this.truck;
    if (useDetail) {
      this.applyDetail(this.truck!, car, pose, 0xffffff, origin);
    } else if (this.truckBodyCount < MAX_TRUCKS) {
      pose.updateMatrix();
      this.truckBodies.setMatrixAt(this.truckBodyCount++, pose.matrix);
      this.truckLamps.setMatrixAt(this.truckLampCount, pose.matrix);
      this.truckLamps.setColorAt(this.truckLampCount, this.color.setHex(car.braking ? 0xff3228 : 0x9d1b13));
      this.truckLampCount++;
    }
    if (car.loaded && this.truckLoadCount < MAX_TRUCKS) {
      if (useDetail) pose.updateMatrix();
      this.truckLoads.setMatrixAt(this.truckLoadCount++, pose.matrix);
    }
  }

  /** 渲染巡逻警车高模，返回 true 表示已用 GLB 高模渲染（调用方据此对齐警灯车顶高度）。 */
  showPatrol(car: TrafficCar, pose: THREE.Object3D, origin: number): boolean {
    if (!this.patrolDetailed || !this.patrol) return false;
    this.applyDetail(this.patrol, car, pose, 0xf3f7ff, origin);
    return true;
  }

  /** 渲染近景轿车高模，返回 true 表示已被高模接管。 */
  showSedan(car: TrafficCar, pose: THREE.Object3D, paint: number, origin: number): boolean {
    if (car.smashed) return false;
    const slot = this.sedanSlots.get(car.id);
    if (slot === undefined) return false;
    const detail = this.sedans[slot];
    if (!detail) return false;
    this.applyDetail(detail, car, pose, paint, origin);
    return true;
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
