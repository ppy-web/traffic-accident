import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TRAFFIC_LENGTH, TRAFFIC_WIDTH, type TrafficCar } from '../../core/traffic/TrafficSystem';

const PAINT = [0x9caeba, 0x2e4758, 0xb64132, 0xe2e5e4, 0x264663, 0x404649, 0xb3a390];
const capacity = 39;

// 沿车长方向的截面 [z, 半宽, 底高, 顶高]。
function shell(sections: number[][]): THREE.BufferGeometry {
  const vertices: number[] = [];
  for (const section of sections) {
    const [z, w, low, high] = section as [number, number, number, number];
    vertices.push(-w, low, z, w, low, z, w * 0.94, high, z, -w * 0.94, high, z);
  }
  const indices = [0, 2, 1, 0, 3, 2];
  const last = vertices.length / 3 - 4;
  for (let i = 0; i < last; i++) {
    const j = i % 4 === 3 ? i - 3 : i + 1;
    indices.push(i, j, j + 4, i, j + 4, i + 4);
  }
  indices.push(last, last + 1, last + 2, last, last + 2, last + 3);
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

/** 车漆、固定细节与刹车灯各用一个实例批次，主镜头和后视镜共享。 */
export class TrafficView {
  readonly root = new THREE.Group();
  private readonly batches: THREE.InstancedMesh[];
  private readonly dummy = new THREE.Object3D();
  private readonly color = new THREE.Color();

  constructor() {
    const w = TRAFFIC_WIDTH / 2;
    const z = TRAFFIC_LENGTH / 2;
    const paint = mergeGeometries([
      shell([[-z, 0.79, 0.26, 0.69], [-1.8, w, 0.21, 0.81], [-1, w, 0.21, 0.9],
        [1.63, w, 0.21, 0.96], [z, 0.83, 0.27, 0.88]]),
      shell([[-0.44, 0.68, 1.34, 1.39], [0.2, 0.72, 1.36, 1.45], [0.94, 0.68, 1.32, 1.39]]),
    ]);
    const parts = [
      detail(shell([[-1.31, 0.79, 0.81, 0.86], [-0.4, 0.71, 0.85, 1.39],
        [0.9, 0.72, 0.86, 1.38], [1.7, 0.8, 0.88, 0.96]]), 0x1a2936),
      detail(new THREE.BoxGeometry(0.46, 0.13, 0.04).translate(0, 0.52, z), 0x235298),
      detail(new THREE.BoxGeometry(1.1, 0.18, 0.05).translate(0, 0.45, -z), 0x10161b),
      detail(new THREE.BoxGeometry(1.7, 0.03, 4).translate(0, 0.034, 0), 0x171a20),
    ];
    const lamps: THREE.BufferGeometry[] = [];
    for (const side of [-1, 1]) {
      for (const axle of [-1, 1]) {
        const tire = new THREE.CylinderGeometry(0.33, 0.33, 0.23, 12).rotateZ(Math.PI / 2);
        const rim = new THREE.CylinderGeometry(0.21, 0.21, 0.24, 10).rotateZ(Math.PI / 2);
        parts.push(detail(tire.translate(side * 0.81, 0.34, axle * 1.41), 0x15181c),
          detail(rim.translate(side * 0.81, 0.34, axle * 1.41), 0x869098));
      }
      parts.push(detail(new THREE.BoxGeometry(0.4, 0.095, 0.08).translate(side * 0.59, 0.62, -z), 0xe6f7ff),
        detail(new THREE.BoxGeometry(0.21, 0.1, 0.14).translate(side * 0.93, 1, -0.65), 0x20262c));
      lamps.push(new THREE.BoxGeometry(0.5, 0.1, 0.09).translate(side * 0.56, 0.77, z));
    }
    this.batches = [
      new THREE.InstancedMesh(paint, new THREE.MeshStandardMaterial({ metalness: 0.38, roughness: 0.33 }), capacity),
      new THREE.InstancedMesh(mergeGeometries(parts), new THREE.MeshStandardMaterial({ vertexColors: true }), capacity),
      new THREE.InstancedMesh(mergeGeometries(lamps), new THREE.MeshBasicMaterial(), capacity),
    ];
    for (const batch of this.batches) {
      batch.frustumCulled = false;
      batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      batch.count = 0;
      this.root.add(batch);
    }
  }

  update(cars: readonly TrafficCar[], origin: number, alpha: number): void {
    cars.forEach((car, i) => {
      this.dummy.position.set(THREE.MathUtils.lerp(car.prevX, car.x, alpha), 0,
        origin - THREE.MathUtils.lerp(car.prevS, car.s, alpha));
      this.dummy.rotation.y = car.yaw;
      this.dummy.updateMatrix();
      for (const batch of this.batches) batch.setMatrixAt(i, this.dummy.matrix);
      this.batches[0]!.setColorAt(i, this.color.setHex(PAINT[car.id % PAINT.length]!));
      this.batches[2]!.setColorAt(i, this.color.setHex(car.braking ? 0xff3030 : 0x97171c));
    });
    for (const batch of this.batches) {
      batch.count = cars.length;
      batch.instanceMatrix.needsUpdate = true;
      if (batch.instanceColor) batch.instanceColor.needsUpdate = true;
    }
  }
}
