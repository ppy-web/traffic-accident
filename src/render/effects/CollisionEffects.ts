import * as THREE from 'three';
import type { SimReadonlyState, MergedImpact } from '../../core/Simulation';
import { SeededRandom } from '../../core/rng/SeededRandom';

/** 以记录时间求碎片的抛物线位置。快进、回拖、暂停都不累计额外状态。 */
export class CollisionEffects {
  readonly root = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(0.075),
    new THREE.MeshStandardMaterial({ roughness: 0.33, metalness: 0.52 }), 54);
  private readonly dummy = new THREE.Object3D();
  private readonly color = new THREE.Color();
  private readonly rng = new SeededRandom();
  private age = 2;
  private hit?: MergedImpact;
  count = 54;

  constructor() {
    this.root.frustumCulled = false;
    this.root.visible = false;
  }

  update(state: SimReadonlyState, tail: number): void {
    this.root.visible = false;
    this.hit = undefined;
    for (let i = state.impacts.length - 1; i >= 0; i--) {
      const hit = state.impacts[i]!;
      const t = state.simTime - hit.firstAt + tail;
      if (t > 1.35) break;
      if (t < 0 || !hit.position) continue;
      this.age = t;
      this.hit = hit;
      break;
    }
    const hit = this.hit;
    if (!hit?.position) return;
    const t = this.age;
    const power = Math.min(1,0.24 + hit.peakImpulse / 16500);
    const wood = hit.kind === 'debris';
    const colors = wood ? [0x754523,0xb57635,0xf9b660] : [0x1e2933,0xd4edf5,0x87241e,0x6c787c,0x111518];
    this.root.count = Math.round(this.count * power);
    this.rng.setState(Math.floor(hit.firstAt * 100) + 1);
    for (let i = 0; i < this.root.count; i++) {
      const vx = this.rng.range(-7.3,7.3) * power;
      const vy = this.rng.range(0.4,5.5) * power;
      const vz = this.rng.range(-7,4) * power;
      const y = hit.position.y + vy * t - 4.905 * t * t;
      this.dummy.position.set(hit.position.x + vx * t,Math.max(0.04,y),
        state.originOffsetZ - hit.position.s + vz * t);
      this.dummy.rotation.set(vx * t,vy * t * 4,vz * t * 3);
      this.dummy.scale.set(wood ? 2.5 : 1.3,0.35,this.rng.range(0.4,2.3))
        .multiplyScalar(Math.min(1, (1.35 - t) * 3));
      this.dummy.updateMatrix();
      this.root.setMatrixAt(i,this.dummy.matrix);
      this.root.setColorAt(i,this.color.setHex(colors[i % colors.length]!));
    }
    this.root.visible = true;
    this.root.instanceMatrix.needsUpdate = true;
    this.root.instanceColor!.needsUpdate = true;
  }

  shake(camera: THREE.PerspectiveCamera): void {
    if (!this.hit || this.age > 0.46) return;
    const amp = Math.min(1,this.hit.peakImpulse / 9800) * (1 - this.age / 0.46) ** 2;
    camera.translateX(Math.cos(this.age * 119) * amp * 0.083);
    camera.translateY(Math.sin(this.age * 93) * amp * 0.09);
    camera.rotateZ(Math.cos(this.age * 107) * amp * 0.026);
  }
}
