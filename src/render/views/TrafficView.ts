import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TRAFFIC_LENGTH, TRAFFIC_WIDTH, vehicleHeight, vehicleKind, vehicleLength, vehicleWidth, type TrafficCar } from '../../core/traffic/TrafficSystem';
import type { VehicleKind } from '../../core/traffic/VehicleKinds';
import type { CargoPose, PlayerVehicle, RoadHazard } from '../../core/types';
import { ExtraTrafficMeshes } from './ExtraTrafficMeshes';
import { sampleRoadCurveAtWorldZ, type RoadCurveSample } from '../effects/RoadCurveShader';
import { RoadHazardView } from './RoadHazardView';
import { greenPlate, TrafficModels, type DetailCandidate } from './TrafficModels';
import { driftBoss, freightBoss } from './BossVehicles';
import { PoliceLights } from './PoliceCar';
import {
  candidateMetrics,
  NpcCandidateMeshes,
  trafficAppearance,
  type NpcCandidateAssignment,
} from './vehicles/NpcCandidateMeshes';

// S8 中国高速主流色系分布：白 35% (7/20)、黑 20% (4/20)、银/钛灰 25% (5/20)、彩色 20% (4/20)
const PAINT = [
  0xedeff0, 0xe6e8ea, 0xf2f3f2, 0xe1e4e6, 0xeaecee, 0xe4e6e5, 0xedf0f2, // 白 35%
  0x1e2226, 0x262a2f, 0x1a1e22, 0x2d3238,                               // 黑 20%
  0xa4aeb4, 0x8a949c, 0x677078, 0xb6bec4, 0x565e66,                     // 银/钛灰 25%
  0x23405c, 0x8f2e2b, 0x5a7366, 0xb3a188,                               // 彩色 20% (深蓝/酒红/鼠尾草绿/香槟金)
];
const PAINT_NO_DEFAULT = [
  0xedeff0, 0xe6e8ea, 0xf2f3f2, 0xe1e4e6, 0xeaecee, 0xe4e6e5, 0xedf0f2,
  0x1e2226, 0x262a2f, 0x1a1e22, 0x2d3238,
  0xa4aeb4, 0x8a949c, 0x677078, 0xb6bec4, 0x565e66,
  0x8f2e2b, 0x5a7366, 0xb3a188, 0x4b5d6c,
];
const capacity = 56;

/** 同一帧的尾灯和后轮都从插值后的车身取样，不再单独插值或用上一帧推算。 */
interface RoadContact {
  id: number; x: number; z: number; sin: number; cos: number;
  wheelX: number; wheelZ: number; lampX: number; rear: number;
  speed: number; braking: boolean; shelter: number; fade: number;
}

export class RoadContacts {
  readonly items: RoadContact[] = [];
  count = 0;
  private readonly back = new THREE.Vector3();

  add(id: number,root: THREE.Object3D,speed: number,braking: boolean,shelter: number,
    wheelX: number,wheelZ: number,lampX: number,rear: number,fade = 1): void {
    const axis = this.back.set(0,0,1).applyQuaternion(root.quaternion);
    axis.y = 0;
    if (axis.lengthSq()<.5) return;
    axis.normalize();
    let contact = this.items[this.count];
    if (!contact) {
      contact = { id,x:0,z:0,sin:0,cos:1,speed,braking,shelter,wheelX,wheelZ,lampX,rear,fade };
      this.items.push(contact);
    }
    this.count++;
    contact.id = id;
    contact.x = root.position.x;
    contact.z = root.position.z;
    contact.sin = axis.x;
    contact.cos = axis.z;
    contact.speed = speed;
    contact.braking = braking;
    contact.shelter = shelter;
    contact.wheelX = wheelX;
    contact.wheelZ = wheelZ;
    contact.lampX = lampX;
    contact.rear = rear;
    contact.fade = fade;
  }
}

interface VisibleCarEntry {
  car: TrafficCar;
  ds: number;
  kind: VehicleKind;
  candidate: NpcCandidateAssignment | null;
}

/** 与车辆运动共用插值位置。阴影合成一次绘制，镜中和关闭阴影贴图时都能判断车距。 */
function contactShadows() {
  const mask = document.createElement('canvas');
  mask.width = mask.height = 64;
  const pen = mask.getContext('2d')!;
  pen.filter = 'blur(3px)';
  pen.beginPath();
  pen.roundRect(10, 8, 44, 48, 7);
  pen.fill();
  const shadows = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(mask), transparent: true,
      depthWrite: false, opacity: 0.68, polygonOffset: true, polygonOffsetFactor: -1,
    }), capacity);
  shadows.frustumCulled = false;
  shadows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  shadows.visible = false;
  shadows.count = 0;
  return shadows;
}

/** 透明灯晕单独批绘，在小屏和雾里也可看清前车开始制动。 */
function lampGlow(front = false) {
  const image = document.createElement('canvas');
  image.width = image.height = 64;
  const ctx = image.getContext('2d')!;
  const glow = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  glow.addColorStop(0, front ? '#ffffff' : '#ffbb88');
  glow.addColorStop(0.27, front ? '#b8eeffee' : '#ff2811ee');
  glow.addColorStop(0.49, front ? '#61bcff55' : '#ff140066');
  glow.addColorStop(1, front ? '#3b8cff00' : '#ff130000');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 64, 64);
  const lights = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 0.55),
    new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(image), blending: THREE.AdditiveBlending,
      transparent: true, depthWrite: false, toneMapped: false,
    }), capacity * 2);
  lights.frustumCulled = false;
  lights.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  lights.visible = false;
  lights.count = 0;
  return lights;
}

// 沿车长方向的截面 [z, 半宽, 底高, 顶高]。
function shell(sections: number[][]): THREE.BufferGeometry {
  const vertices: number[] = [], indices: number[] = [];
  // 折边让远车的翼子板、腰线和车顶各自受光，兼顾后视镜中的识别度。
  for (const section of sections) {
    const [z, w, low, high] = section as [number, number, number, number];
    const dy = high - low;
    vertices.push(-0.91 * w, low, z, 0.91 * w, low, z,
      w, low + dy * 0.17, z, w, high - dy * 0.24, z, 0.9 * w, high - dy * 0.045, z,
      0.72 * w, high, z, -0.72 * w, high, z, -0.9 * w, high - dy * 0.045, z,
      -w, high - dy * 0.24, z, -w, low + dy * 0.17, z);
  }
  const ring = 10;
  const last = vertices.length / 3 - ring;
  for (let i = 0; i < last; i++) {
    const j = i % ring === ring - 1 ? i - ring + 1 : i + 1;
    indices.push(i, j, j + ring, i, j + ring, i + ring);
  }
  for (let i = 1; i < ring - 1; i++) {
    indices.push(0, i + 1, i, last, last + i, last + i + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function detail(geo: THREE.BufferGeometry, color: number): THREE.BufferGeometry {
  geo.deleteAttribute('uv');
  const colors = new Float32Array(geo.getAttribute('position').count * 3);
  const tone = new THREE.Color(color);
  for (let i = 0; i < colors.length; i += 3) tone.toArray(colors, i);
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

/** 前后牌并入原饰件批次，单个实例只上传一个字节的牌色。 */
function plateTrim(parts: THREE.BufferGeometry[], material: THREE.Material, flags: THREE.InstancedBufferAttribute) {
  const z = TRAFFIC_LENGTH / 2;
  const plates = [
    new THREE.BoxGeometry(.46,.13,.037).translate(0,.55,z),
    new THREE.BoxGeometry(.46,.13,.033).translate(0,.37,-z-.024),
  ];
  const height = plates.flatMap(plate=> {
    const uv = plate.getAttribute('uv');
    return Array.from({length:uv.count},(_,i)=>.1+.9*uv.getY(i));
  });
  const geometry = mergeGeometries([...plates.map(g=>detail(g,0x235298)),...parts]);
  const mask = new Float32Array(geometry.getAttribute('position').count);
  mask.set(height);
  geometry.setAttribute('plateHeight',new THREE.BufferAttribute(mask,1));
  geometry.setAttribute('greenPlate',flags);
  material.customProgramCacheKey = ()=>'sedan-plates-v1';
  material.onBeforeCompile = shader => {
    shader.vertexShader = 'attribute float plateHeight, greenPlate;\n'+shader.vertexShader.replace(
      '#include <color_vertex>',`
      #include <color_vertex>
      if (plateHeight > 0. && greenPlate > .5)
        vColor.rgb = mix(vec3(.04,.62,.16),vec3(.88,1.,.91),plateHeight);
    `);
  };
  return new THREE.InstancedMesh(geometry,material,capacity);
}

/** 主视图四种表面共享一份姿态。镜中把全部轿车（含高模和警车）归成两批。 */
export class TrafficView {
  readonly root = new THREE.Group();
  readonly models = new TrafficModels();
  readonly candidates = new NpcCandidateMeshes();
  private readonly extras = new ExtraTrafficMeshes();
  private readonly hazards = new RoadHazardView();
  private readonly drift = driftBoss();
  private readonly freight = freightBoss();
  private readonly patrolLights = new PoliceLights();
  private readonly batches: THREE.InstancedMesh[];
  private readonly mirrorPaint: THREE.InstancedMesh;
  private readonly mirrorParts: THREE.InstancedMesh;
  private readonly plateFlags = new THREE.InstancedBufferAttribute(new Uint8Array(capacity),1).setUsage(THREE.DynamicDrawUsage);
  private readonly mirrorFlags = new THREE.InstancedBufferAttribute(new Uint8Array(capacity),1).setUsage(THREE.DynamicDrawUsage);
  private readonly dummy = new THREE.Object3D();
  private readonly glow = lampGlow();
  private readonly headlights = lampGlow(true);
  private readonly shadows = contactShadows();
  private readonly shadow = new THREE.Object3D();
  private readonly lamp = new THREE.Object3D();
  private readonly color = new THREE.Color();
  private readonly visibleCars: VisibleCarEntry[] = [];
  private readonly sedanDetailCandidates: DetailCandidate[] = [];
  private readonly truckDetailCandidates: DetailCandidate[] = [];
  private readonly curve: RoadCurveSample = { dx: 0, dy: 0, yaw: 0, pitch: 0, bank: 0 };
  readonly contacts = new RoadContacts();

  constructor() {
    this.candidates.warm();
    this.drift.visible = this.freight.visible = false;
    // 信号灯和候选车尾灯第一次点亮前就带上颜色缓冲，避免切换实例颜色宏。
    for (const root of [this.candidates.root,this.extras.root]) {
      for (const node of root.children) {
        if (node instanceof THREE.InstancedMesh && node.material instanceof THREE.MeshBasicMaterial &&
            !node.material.map && !node.material.vertexColors) {
          node.setColorAt(0,this.color);
          node.instanceColor!.setUsage(THREE.DynamicDrawUsage);
        }
      }
    }
    this.root.add(
      this.models.root,
      this.drift,
      this.freight,
      this.candidates.root,
      this.extras.root,
      this.hazards.root,
      this.glow,
      this.headlights,
      this.shadows,
      this.patrolLights.root,
    );
    const w = TRAFFIC_WIDTH / 2;
    const z = TRAFFIC_LENGTH / 2;
    const paint = mergeGeometries([
      shell([[-z, 0.73, 0.22, 0.65], [-2.07, 0.87, 0.18, 0.75], [-1.57, w, 0.18, 0.83],
        [-0.94, w, 0.18, 0.89], [1.34, w, 0.18, 0.95], [1.94, 0.89, 0.2, 0.94], [z, 0.78, 0.25, 0.86]]),
      shell([[-0.46, 0.66, 1.34, 1.39], [0.2, 0.72, 1.36, 1.43], [0.84, 0.68, 1.31, 1.39]]),
    ]);
    const gloss = [
      detail(shell([[-1.31, 0.79, 0.81, 0.86], [-0.4, 0.71, 0.85, 1.39],
        [0.9, 0.72, 0.86, 1.38], [1.7, 0.8, 0.88, 0.96]]), 0x1a2936),
    ];
    const matte = [
      detail(new THREE.BoxGeometry(1.57, 0.12, 0.054).translate(0, 0.24, z - 0.02), 0x202632),
      detail(new THREE.BoxGeometry(1.1, 0.18, 0.05).translate(0, 0.45, -z), 0x10161b),
      detail(new THREE.BoxGeometry(1.54, 0.09, 3.8).translate(0, 0.16, 0), 0x171a20),
    ];
    const lamps: THREE.BufferGeometry[] = [];
    for (const side of [-1, 1]) {
      for (const axle of [-1, 1]) {
        const tire = new THREE.CylinderGeometry(0.33, 0.33, 0.23, 12).rotateZ(Math.PI / 2);
        const rim = new THREE.CylinderGeometry(0.21, 0.21, 0.24, 10).rotateZ(Math.PI / 2);
        matte.push(detail(tire.translate(side * 0.81, 0.34, axle * 1.41), 0x15181c));
        gloss.push(detail(rim.translate(side * 0.81, 0.34, axle * 1.41), 0x869098));
      }
      gloss.push(detail(new THREE.BoxGeometry(0.39, 0.089, 0.069).rotateY(-side * 0.27)
        .translate(side * 0.56, 0.614, -z + 0.013), 0xe6f7ff),
        detail(new THREE.BoxGeometry(.56,.024,.03).translate(side*.28,.552,-z-.012),0xa4aeb3));
      matte.push(detail(new THREE.BoxGeometry(0.06, 0.5, 0.115).translate(side * 0.721, 1.1, 0.22), 0x22272b),
      detail(new THREE.BoxGeometry(0.09, 0.095, 0.93).rotateX(0.52)
        .translate(side * 0.715, 1.128, 1.248), 0x42474b),
      detail(new THREE.BoxGeometry(0.21, 0.1, 0.14).translate(side * 0.93, 1, -0.65), 0x20262c));
      lamps.push(new THREE.BoxGeometry(0.49, 0.095, 0.08).rotateY(side * 0.22).translate(side * 0.554, 0.738, z - 0.022));
    }
    this.batches = [
      new THREE.InstancedMesh(paint, new THREE.MeshStandardMaterial({
        metalness:.52, roughness:.24, envMapIntensity:1.35,
      }), capacity),
      new THREE.InstancedMesh(mergeGeometries(gloss), new THREE.MeshStandardMaterial({
        vertexColors:true, roughness:.14, metalness:.56, envMapIntensity:1.35,
      }), capacity),
      new THREE.InstancedMesh(mergeGeometries(lamps), new THREE.MeshBasicMaterial(), capacity),
      plateTrim(matte, new THREE.MeshStandardMaterial({
        vertexColors:true, roughness:.84, metalness:.12,
      }), this.plateFlags),
    ];
    for (const batch of this.batches) {
      batch.layers.set(3);
      batch.instanceMatrix = this.batches[0]!.instanceMatrix;
    }
    this.mirrorPaint = new THREE.InstancedMesh(paint,new THREE.MeshLambertMaterial(),capacity);
    this.mirrorParts = plateTrim([...matte,...gloss,...lamps.map(geo => detail(geo,0x981717))],
      new THREE.MeshLambertMaterial({vertexColors:true}),this.mirrorFlags);
    this.mirrorPaint.layers.set(4);
    this.mirrorParts.layers.set(4);
    this.mirrorParts.instanceMatrix = this.mirrorPaint.instanceMatrix;
    // 在预热之前分配实例颜色，避免首次可见时切换 USE_INSTANCING_COLOR。
    this.batches[0]!.setColorAt(0,this.color);
    this.batches[2]!.setColorAt(0,this.color);
    this.mirrorPaint.setColorAt(0,this.color);
    for (const batch of [...this.batches,this.mirrorPaint,this.mirrorParts]) {
      batch.frustumCulled = false;
      batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      batch.instanceColor?.setUsage(THREE.DynamicDrawUsage);
      batch.visible = false;
      batch.count = 0;
      this.root.add(batch);
    }
  }

  setShadowsEnabled(enabled: boolean): void {
    this.extras.setShadowsEnabled(enabled);
  }

  private addSedan(paint: number,braking: boolean,high: boolean,ds: number,green = false): void {
    this.dummy.updateMatrix();
    const mirror = this.mirrorPaint;
    if (ds < 12 && ds > -250 && mirror.count<capacity) {
      mirror.setMatrixAt(mirror.count,this.dummy.matrix);
      this.mirrorFlags.setX(mirror.count,+green);
      mirror.setColorAt(mirror.count++,this.color.setHex(paint));
    }
    const body = this.batches[0]!;
    if (high || ds < -20 || body.count>=capacity) return;
    body.setMatrixAt(body.count,this.dummy.matrix);
    this.plateFlags.setX(body.count,+green);
    body.setColorAt(body.count,this.color.setHex(paint));
    this.batches[2]!.setColorAt(body.count++,this.color.setHex(braking ? 0xff3030 : 0x97171c));
  }

  update(
    cars: readonly TrafficCar[],
    origin: number,
    alpha: number,
    playerS: number,
    cargo: CargoPose | null,
    viewRange = 325,
    simTime = 0,
    reducedMotion = false,
    roadHazards: readonly RoadHazard[] = [],
    night = 0,
    playerVehicle: PlayerVehicle = 'sedan-v1',
    unrestrictedView = false,
    shelterAt?: (s: number) => number,
  ): void {
    this.contacts.count = 0;
    this.models.begin(cargo, origin);
    this.candidates.begin();
    this.hazards.update(roadHazards, origin, playerS, simTime, reducedMotion);
    this.drift.visible = this.freight.visible = false;
    this.patrolLights.root.visible = false;
    this.extras.begin();
    this.glow.count = this.headlights.count = 0;
    this.shadows.count = 0;
    const blinkOn = Math.floor(simTime * 3.2) % 2 === 0;
    if (cargo) {
      const cz = origin - cargo.s;
      sampleRoadCurveAtWorldZ(cz, this.curve);
      const roadX = THREE.MathUtils.clamp(cargo.x, -18, 18);
      this.shadow.position.set(cargo.x + this.curve.dx, 0.019 + this.curve.dy + roadX * this.curve.bank, cz);
      this.shadow.rotation.set(this.curve.pitch, -this.curve.yaw, this.curve.bank, 'YXZ');
      const spread = Math.max(0.6, 2.2 - cargo.y * 0.45);
      this.shadow.scale.set(spread, 1, spread);
      this.shadow.updateMatrix();
      this.shadows.setMatrixAt(this.shadows.count++, this.shadow.matrix);
    }

    // 第一阶段：可见性裁切 + 候选车型映射 + 就近高模槽位收集（复用缓存，零每帧数组分配）
    const backRange = unrestrictedView ? viewRange : Math.min(viewRange, 340);
    let visibleCount = 0;
    let sedanDetailCount = 0;
    let truckDetailCount = 0;
    let patrolAbsDs: number | null = null;

    for (let idx = 0; idx < cars.length; idx++) {
      const car = cars[idx]!;
      const ds = car.s - playerS;
      if (ds > viewRange || ds < -backRange) continue;
      const kind = vehicleKind(car);
      const candidate = trafficAppearance(car, playerVehicle);
      let entry = this.visibleCars[visibleCount];
      if (!entry) {
        entry = { car, ds, kind, candidate };
        this.visibleCars.push(entry);
      } else {
        entry.car = car;
        entry.ds = ds;
        entry.kind = kind;
        entry.candidate = candidate;
      }
      visibleCount++;

      if (!car.boss) {
        if (kind === 'police') {
          patrolAbsDs = Math.abs(ds);
        } else if (!candidate && car.direction === 1 && !car.smashed) {
          if (kind === 'sedan') {
            let slot = this.sedanDetailCandidates[sedanDetailCount];
            if (!slot) this.sedanDetailCandidates.push(slot = { id: car.id, ds });
            else { slot.id = car.id; slot.ds = ds; }
            sedanDetailCount++;
          } else if (kind === 'truck') {
            let slot = this.truckDetailCandidates[truckDetailCount];
            if (!slot) this.truckDetailCandidates.push(slot = { id: car.id, ds });
            else { slot.id = car.id; slot.ds = ds; }
            truckDetailCount++;
          }
        }
      }
    }
    this.sedanDetailCandidates.length = sedanDetailCount;
    this.truckDetailCandidates.length = truckDetailCount;
    this.models.planDetailSlots(this.sedanDetailCandidates, this.truckDetailCandidates, patrolAbsDs);

    // 随画质档位温和收敛接触阴影、灯晕及候选车近景高模半径，兼顾观感与低端核显帧率
    const detailFactor = THREE.MathUtils.clamp((this.models.detailRange - 18) / (62 - 18), 0, 1);
    const shadowRange = 90 + detailFactor * 60;
    const glowRange = 80 + detailFactor * 25;
    const candidateHighRange = 75 + detailFactor * 65;
    const sedanPalette = playerVehicle === 'sedan-v1' ? PAINT_NO_DEFAULT : PAINT;

    // 第二阶段：统一写入各实例化批次与近景高模
    this.mirrorPaint.count = this.batches[0]!.count = 0;
    for (let vIdx = 0; vIdx < visibleCount; vIdx++) {
      const { car, ds, kind, candidate } = this.visibleCars[vIdx]!;
      const absDs = Math.abs(ds);
      const metrics = candidate ? candidateMetrics(candidate.model, candidate.scale) : null;
      const len = metrics ? metrics.length : vehicleLength(car);
      const wid = metrics ? metrics.width : vehicleWidth(car);
      const hei = metrics ? metrics.height : vehicleHeight(car);
      const liftY = car.launchY ?? 0;

      const rawX = THREE.MathUtils.lerp(car.prevX, car.x, alpha);
      const rawZ = origin - THREE.MathUtils.lerp(car.prevS, car.s, alpha);
      sampleRoadCurveAtWorldZ(rawZ, this.curve);
      const roadX = THREE.MathUtils.clamp(rawX, -18, 18);
      const roadY = this.curve.dy + roadX * this.curve.bank;
      const dirSign = car.direction > 0 ? 1 : -1;

      this.dummy.position.set(rawX + this.curve.dx, liftY + roadY, rawZ);
      this.dummy.rotation.set(
        (car.launchPitch ?? 0) + this.curve.pitch * dirSign,
        car.yaw - this.curve.yaw,
        (car.launchRoll ?? 0) + this.curve.bank * dirSign,
        'YXZ',
      );
      this.dummy.scale.setScalar(1);

      if (absDs < shadowRange && liftY < 4 && this.shadows.count < capacity) {
        this.shadow.position.set(this.dummy.position.x, roadY + 0.018, rawZ);
        this.shadow.rotation.set(this.curve.pitch * dirSign, car.yaw - this.curve.yaw, this.curve.bank * dirSign, 'YXZ');
        const spread = Math.max(0.4, 1 - liftY * 0.16);
        this.shadow.scale.set(wid * 1.48 * spread, 1, len * 1.28 * spread);
        this.shadow.updateMatrix();
        this.shadows.setMatrixAt(this.shadows.count++, this.shadow.matrix);
      }

      const oncoming = car.direction < 0 || !!car.wrongWay;
      const shelter = shelterAt && absDs<glowRange ? shelterAt(origin-this.dummy.position.z) : 0;
      if (!oncoming && !car.smashed && !car.reversing && liftY<.12 && ds>0 && ds<65 && shelterAt) {
        if (night>0 || shelter>0) {
          this.contacts.add(car.id,this.dummy,Math.abs(car.speed)*3.6,car.braking,shelter,
            wid*.425,len*.33,wid*(metrics?.tailXRatio ?? .34),len*.5,
            1-THREE.MathUtils.smoothstep(ds,52,65));
        }
      }
      // 同向后车在三面镜里露出的是车头。复用已有两批灯，不额外绘制一组镜面光晕。
      const front = ds>=0 ? oncoming : !oncoming;
      const illumination = Math.max(night,shelter*.68);
      const glow = front ? this.headlights : this.glow;
      const braking = car.braking && !front;
      if ((braking || illumination > 0.01) && !car.smashed && absDs < glowRange && glow.count + 2 <= capacity * 2) {
        this.lamp.rotation.set(
          this.curve.pitch * (front ? -dirSign : dirSign),
          car.yaw - this.curve.yaw + (front ? Math.PI : 0),
          0,
          'YXZ',
        );
        const size = (braking ? 1 + illumination*.45 : illumination*(front ? 1.2 : .78)) *
          (1 + Math.max(0,absDs-12)*.009);
        this.lamp.scale.set(size, size, 1);
        const lampY = metrics ? metrics.tailY : Math.min(1.0, hei * 0.54);
        const lampXRatio = metrics ? metrics.tailXRatio : 0.34;
        for (const side of [-1, 1]) {
          this.lamp.position.set((wid * lampXRatio) * side, lampY,
            (front ? -1 : 1) * (len / 2 + 0.13)).applyQuaternion(this.dummy.quaternion).add(this.dummy.position);
          this.lamp.updateMatrix();
          glow.setMatrixAt(glow.count++, this.lamp.matrix);
        }
      }

      // 渲染双闪、逆行远光、倒车白灯等高辨识信号
      if ((car.indicator || car.hazardLights || car.wrongWay || car.reversing) && !car.smashed && absDs < 260) {
        this.extras.addSignals(this.dummy, wid / 2, len / 2, hei, {
          hazard: car.hazardLights,
          indicator: car.indicator,
          wrongWay: car.wrongWay,
          reversing: car.reversing,
          blinkOn,
        });
      }

      if (car.boss === 'drift') {
        this.drift.visible = true;
        this.drift.position.copy(this.dummy.position);
        this.drift.quaternion.copy(this.dummy.quaternion);
        continue;
      }
      if (car.boss === 'freight') {
        this.freight.visible = true;
        this.freight.position.copy(this.dummy.position);
        this.freight.quaternion.copy(this.dummy.quaternion);
        continue;
      }

      if (candidate) {
        this.dummy.scale.setScalar(candidate.scale);
        this.dummy.updateMatrix();
        this.candidates.add(candidate.model, this.dummy.matrix, car.braking, ds, candidateHighRange);
        continue;
      }

      if (kind === 'police') {
        const usedDetail = this.models.showPatrol(car, this.dummy, origin);
        const bar = this.patrolLights.root;
        bar.visible = true;
        const roofY = usedDetail ? 1.37 : 1.48;
        bar.position.set(0, roofY, 0).applyQuaternion(this.dummy.quaternion).add(this.dummy.position);
        bar.quaternion.copy(this.dummy.quaternion);
        this.patrolLights.update(simTime, reducedMotion, absDs, true, !!car.smashed || (car.knockTimer ?? 0) > 0);
        this.addSedan(0xf3f7ff,car.braking,usedDetail,unrestrictedView ? 0 : ds);
        continue;
      }

      if (kind === 'truck') {
        this.models.showTruck(car, this.dummy, origin);
        continue;
      }

      if (kind !== 'sedan') {
        this.dummy.updateMatrix();
        this.extras.addVehicle(kind, this.dummy.matrix);
        continue;
      }

      const paint = sedanPalette[car.id % sedanPalette.length]!;
      this.addSedan(paint,car.braking,this.models.showSedan(car,this.dummy,paint,origin),unrestrictedView ? 0 : ds,greenPlate(car.id));
    }

    this.models.commit();
    this.candidates.commit();
    this.extras.commit();

    this.glow.visible = this.glow.count > 0;
    if (this.glow.count > 0) this.glow.instanceMatrix.needsUpdate = true;

    this.headlights.visible = this.headlights.count > 0;
    if (this.headlights.count > 0) this.headlights.instanceMatrix.needsUpdate = true;

    this.shadows.visible = this.shadows.count > 0;
    if (this.shadows.count > 0) this.shadows.instanceMatrix.needsUpdate = true;

    const body = this.batches[0]!;
    for (const batch of this.batches) {
      batch.count = body.count;
      batch.visible = body.count>0;
      if (batch.visible && batch.instanceColor) batch.instanceColor.needsUpdate = true;
    }
    if (body.visible) body.instanceMatrix.needsUpdate = this.plateFlags.needsUpdate = true;
    const mirror = this.mirrorPaint;
    this.mirrorParts.count = mirror.count;
    this.mirrorParts.visible = mirror.visible = mirror.count>0;
    if (mirror.visible) mirror.instanceMatrix.needsUpdate = mirror.instanceColor!.needsUpdate = this.mirrorFlags.needsUpdate = true;
  }
}
