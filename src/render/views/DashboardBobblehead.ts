import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { VehiclePose } from '../../core/types';

// 把公仔压成底座和头部两个绘制批次，所有车型共用同一组几何。
function part(color: number, x: number, y: number, z: number, w: number, h: number, d: number) {
  const g = new THREE.SphereGeometry(1, 12, 8).scale(w, h, d).translate(x, y, z);
  const c = new THREE.Color(color);
  const colors = new Float32Array(g.attributes.position!.count * 3);
  for (let i = 0; i < colors.length; i += 3) c.toArray(colors, i);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

const base = mergeGeometries([
  part(0x262634, 0, 3, 0, 31, 5, 24), part(0xf6c43e, 0, 21, 0, 20, 18, 16),
  part(0xffffd0, 0, 20, 9, 14, 13, 9), part(0x5b3e1d, -13, 9, 10, 9, 5, 11),
  part(0x5b3e1d, 13, 9, 10, 9, 5, 11), part(0xb8bfca, 0, 37, 0, 5, 9, 5),
]);
const head = mergeGeometries([
  part(0xf6c43e, 0, 21, 0, 31, 20, 22), part(0x47220e, 0, 16, 21, 7, 1.3, 1),
  ...[-1, 1].flatMap(sign => [
    part(0x6da859, 15 * sign, 34, 9, 11, 12, 10),
    part(0x151215, 15 * sign, 34, 15, 9, 10, 7),
    part(0xffffff, 15 * sign - 3, 38, 21, 2.7, 2.7, 2.7),
    part(0xf58161, 18 * sign, 16, 17, 4.5, 2.5, 2),
  ]),
]);
const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.56 });

export class DashboardBobblehead {
  readonly root = new THREE.Mesh(base, paint);
  readonly head = new THREE.Mesh(head, paint);
  private vx = 0;
  private vz = 0;
  private lastTime = -Infinity;
  private lastSpeed = 0;

  constructor() {
    this.root.name = 'DashboardMilkFrog';
    this.root.scale.setScalar(0.001);
    this.root.rotation.y = -0.32;
    this.head.position.y = 36;
    this.root.add(this.head);
  }

  update(pose: VehiclePose, time: number, reduced: boolean): void {
    const dt = time - this.lastTime;
    const speed = pose.forwardSpeedMs;
    const accel = (speed - this.lastSpeed) / dt;
    this.lastSpeed = speed;
    this.lastTime = time;
    if (reduced || dt < 0 || dt > 0.15) {
      this.head.rotation.set(0, 0, 0);
      this.vx = this.vz = 0;
      return;
    }
    if (!dt) return;
    const pitch = THREE.MathUtils.clamp(accel * 0.033, -0.35, 0.35);
    const roll = THREE.MathUtils.clamp(-pose.angularVelocity.y * speed * 0.044, -0.45, 0.45);
    const steps = Math.ceil(dt * 90);
    const h = dt / steps;
    const r = this.head.rotation;
    for (let i = 0; i < steps; i++) {
      this.vx += ((pitch - r.x) * 205 - 10 * this.vx) * h;
      this.vz += ((roll - r.z) * 205 - 10 * this.vz) * h;
      r.x += this.vx * h;
      r.z += this.vz * h;
    }
  }
}
