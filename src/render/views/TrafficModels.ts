import * as THREE from 'three';
import { vehicleGlass } from './vehicleGlass';
import { bindPolicePaint } from './PoliceCar';
import { fitSedan, rollWheel, sedanWheels } from './SedanRig';
import { plateTexture } from './SedanDisplays';
import type { Viewer, GLTFAsset } from '@xviewer.js/core';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CARGO_EDGE, type CargoPose } from '../../core/types';
import { TRAFFIC_LENGTH, type TrafficCar } from '../../core/traffic/TrafficSystem';

function crateMesh() {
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
  return new THREE.Mesh(new THREE.BoxGeometry(CARGO_EDGE, CARGO_EDGE, CARGO_EDGE),
    new THREE.MeshStandardMaterial({ map, roughness: 0.9 }));
}

/** 远距车与模型加载失败时共用的货车。将所有固定部件合成一次绘制。 */
function simplifiedTruck(): THREE.Mesh {
  const parts: THREE.BufferGeometry[] = [];
  function add(geometry: THREE.BufferGeometry, hex: number, x: number, y: number, z: number) {
    const c = new THREE.Color(hex);
    const n = geometry.getAttribute('position').count;
    const attr = new THREE.Float32BufferAttribute(new Float32Array(n * 3), 3);
    for (let i = 0; i < n; i++) attr.setXYZ(i, c.r, c.g, c.b);
    geometry.setAttribute('color', attr);
    parts.push(geometry.translate(x,y,z));
  }
  add(new THREE.BoxGeometry(2.22, 0.5, 8), 0x283132, 0, 0.67, 0);
  add(new THREE.BoxGeometry(2.26, 1.95, 1.97), 0xb43b31, 0, 1.83, -3.06);
  add(new THREE.BoxGeometry(2.28, 0.72, 1.96), 0x23343a, 0, 2.22, -3.1);
  // 镜中及对向来车仍可辨识驾驶室、前灯和进气格栅，所有零件共享一次绘制。
  add(new THREE.BoxGeometry(2.27,0.29,0.14),0x939da0,0,0.8,-4.02);
  add(new THREE.BoxGeometry(1.34,0.48,0.05),0x20282b,0,1.29,-4.06);
  for (const y of [1.15,1.31,1.47]) add(new THREE.BoxGeometry(1.29,0.045,0.045),0x939a9e,0,y,-4.09);
  add(new THREE.BoxGeometry(0.46,0.14,0.04),0xd8a443,0,0.8,-4.11);
  add(new THREE.BoxGeometry(0.46,0.14,0.04),0xd8a443,0,0.74,4.01);
  for (const side of [-1,1]) {
    add(new THREE.BoxGeometry(0.32,0.21,0.1),0xe7f1ed,side * 0.92,1.12,-4.05);
    add(new THREE.BoxGeometry(0.14,0.4,0.19),0x252e36,side * 1.22,2.16,-3.98);
    add(new THREE.BoxGeometry(0.065,0.77,0.08),0xac3d2b,side * 1.11,2.2,-4.05);
    add(new THREE.BoxGeometry(0.045,0.77,0.89),0xac3d2b,side * 1.13,2.2,-2.59);
  }
  add(new THREE.BoxGeometry(2.38, 0.64, 6.02), 0xa8aaa5, 0, 1.28, 1);
  for (let i = 0; i < 3; i++) add(new THREE.BoxGeometry(2.39, 0.04, 6.04), 0x677173, 0, 1.1 + i * 0.21, 1);
  for (const side of [-1,1]) {
    for (const z of [-2.95,1.66,2.96]) {
      add(new THREE.CylinderGeometry(0.48,0.48,0.34,14).rotateZ(Math.PI / 2), 0x171a1d, side,0.48,z);
      add(new THREE.CylinderGeometry(0.26,0.26,0.35,12).rotateZ(Math.PI / 2), 0x797c7a, side,0.48,z);
    }
  }
  return new THREE.Mesh(mergeGeometries(parts), new THREE.MeshStandardMaterial({ vertexColors: true }));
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
    fitSedan(model,TRAFFIC_LENGTH);
  }
  root.add(model);
  const paint: THREE.MeshStandardMaterial[] = [];
  const lamps: THREE.MeshStandardMaterial[] = [];
  root.traverse(node => {
    if (!(node instanceof THREE.Mesh) || !(node.material instanceof THREE.MeshStandardMaterial)) return;
    if (node.material instanceof THREE.MeshPhysicalMaterial && node.material.transmission > 0) node.material = vehicleGlass();
    const name = node.material.name;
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
        paint.push(mat);
      }
      node.material = mat;
    }
    if (!truck && name === 'Plate' && decal) {
      plate = new THREE.MeshStandardMaterial({map:decal});
      node.material = plate;
    }
    if (!truck && name === 'Glass') {
      node.material = vehicleGlass();
      node.material.opacity = 0.94;
    }
    if (!truck && name === 'Lens_Red') {
      node.material = node.material.clone();
      node.material.opacity = 0.42;
      node.material.depthWrite = false;
    }
  });
  return { root, paint, lamps, plate, wheels: truck ? [] : sedanWheels(model) };
}

export class TrafficModels {
  readonly root = new THREE.Group();
  private readonly crate = crateMesh();
  private readonly low = simplifiedTruck();
  private readonly trucks: { root: THREE.Group; body: THREE.Mesh; load: THREE.Mesh; lights: THREE.MeshBasicMaterial }[] = [];
  private readonly sedans: DetailCar[] = [];
  private readonly plates = ['苏E·CD102','沪B·CD326','浙A·CD798','鲁D·CD821','京D·CD316','皖A·CD272']
    .map(text => plateTexture(text));
  private truck?: DetailCar;
  private patrol?: DetailCar;
  private truckCount = 0;
  private carCount = 0;
  private truckUsed = false;
  detailRange = 62;

  constructor() {
    this.root.add(this.crate);
    this.crate.visible = false;
    this.crate.castShadow = true;
  }

  async load(viewer: Viewer, truckUrl: string, carUrl: string): Promise<boolean> {
    const [truck, car] = await Promise.allSettled([truckUrl, carUrl].map(url => viewer.resources.load<GLTFAsset>({ url })));
    if (truck?.status === 'fulfilled') {
      const model = detailCar(truck.value.scene, true);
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
        for (let slot=0;slot<3;slot++) {
          const model = detailCar(car.value.scene,false,this.plates[slot]);
          model.root.visible = false;
          this.root.add(model.root);
          this.sedans.push(model);
        }
      } catch (error) {
        console.warn('[Traffic] 轿车细节不可用，保留远景车型。',error);
      }
    }
    // 近车、尾灯与货箱可能在险情中首次进入主相机。提前上传贴图并提交编译，
    // 不等待可选的着色器预热完成，也不因预热失败丢弃已经加载的模型。
    void viewer.compiler.add(this.root).catch(error => console.warn('[Traffic precompile]', error));
    return !!this.truck && this.sedans.length > 0;
  }

  begin(cargo: CargoPose | null, origin: number): void {
    this.truckCount = this.carCount = 0;
    this.truckUsed = false;
    this.crate.visible = !!cargo;
    if (cargo) {
      this.crate.position.set(cargo.x, cargo.y, origin - cargo.s);
      this.crate.quaternion.copy(cargo.rotation);
    }
    if (this.truck) this.truck.root.visible = false;
    if (this.patrol) this.patrol.root.visible = false;
    for (const s of this.sedans) s.root.visible = false;
    for (const t of this.trucks) t.root.visible = false;
  }

  /** 近车克隆共享几何与贴图。远车只保留轮廓、载货及刹车信号。 */
  show(car: TrafficCar, pose: THREE.Object3D, ds: number, paint: number, origin: number): boolean {
    const near = car.direction === 1 && ds >= -12 && ds < this.detailRange;
    let detail: DetailCar | undefined;
    if (car.truck) {
      if (near && !this.truckUsed && this.truck) {
        this.truckUsed = true;
        detail = this.truck;
      }
      if (!this.trucks[this.truckCount]) {
        const root = new THREE.Group();
        const body = this.low.clone();
        const load = this.crate.clone();
        load.position.set(0, 1.84, 3.22);
        const lights = new THREE.MeshBasicMaterial({ toneMapped: false });
        for (const side of [-1,1]) {
          const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.27,0.12,0.06), lights);
          lamp.position.set(0.76 * side,0.7,4.06);
          root.add(lamp);
        }
        root.add(body, load);
        this.root.add(root);
        this.trucks.push({ root, body, load, lights });
      }
      const t = this.trucks[this.truckCount++]!;
      t.root.visible = true;
      t.root.position.copy(pose.position);
      t.root.rotation.copy(pose.rotation);
      t.body.visible = !detail;
      t.load.visible = !!car.loaded;
      t.lights.color.setHex(car.braking ? 0xff3228 : 0x9d1b13);
    } else if (car.kind === 'police') {
      if (Math.abs(ds) < 105) detail = this.patrol;
    } else if (near) {
      detail = this.sedans[this.carCount++];
    }
    if (detail) {
      detail.root.visible = true;
      detail.root.position.copy(pose.position);
      detail.root.position.y += 0.01;
      detail.root.rotation.copy(pose.rotation);
      if (detail.plate && detail !== this.patrol) detail.plate.map = this.plates[car.id%this.plates.length]!;
      const roll = (pose.position.z - origin) / 0.304;
      for (let i = 0; i < detail.wheels.length; i++) rollWheel(detail.wheels[i]!,i,roll,0);
      for (const mat of detail.paint) mat.color.setHex(paint);
      for (const mat of detail.lamps) mat.emissiveIntensity = car.braking ? 4.5 : 0.18;
    }
    return !!car.truck || !!detail;
  }
}
