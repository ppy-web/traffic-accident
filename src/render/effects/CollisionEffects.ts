import * as THREE from 'three';
import type { SimReadonlyState, MergedImpact } from '../../core/Simulation';
import { SeededRandom } from '../../core/rng/SeededRandom';
import { sampleRoadCurveAtWorldZ, type RoadCurveSample } from './RoadCurveShader';

const SMOKE_COUNT = 12;

/**
 * 碰撞碎片与街机“正义执行”爆炸特效：
 * - 普通碰撞：金属/玻璃/木箱碎片抛物线
 * - 街机撞飞违规目标：白热闪核 + 膨胀火球 + 地面冲击波环 + 升腾浓烟 + 炽热火花与碎片
 * 所有状态均由 (simTime - 触发时刻) 确定性算出，回放、倒拖、慢动作完全同步。
 */
export class CollisionEffects {
  readonly root = new THREE.Group();
  private readonly shards: THREE.InstancedMesh;
  private readonly flash: THREE.Mesh;
  private readonly fireball: THREE.Mesh;
  private readonly ring: THREE.Mesh;
  private readonly smoke: THREE.InstancedMesh;
  private readonly dummy = new THREE.Object3D();
  private readonly color = new THREE.Color();
  private readonly rng = new SeededRandom();
  private readonly curve: RoadCurveSample = { dx: 0, dy: 0, yaw: 0, pitch: 0, bank: 0 };
  private age = 2;
  private hit?: MergedImpact;
  private smashBurst = false;
  private smashScale = 1;
  count = 54;

  constructor() {
    this.shards = new THREE.InstancedMesh(
      new THREE.TetrahedronGeometry(0.08),
      new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.45 }),
      54,
    );
    this.shards.frustumCulled = false;
    this.shards.visible = false;

    // 爆炸白热中心闪光球
    this.flash = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.9, 1),
      new THREE.MeshBasicMaterial({
        color: 0xfff8cc,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    this.flash.visible = false;

    // 橙红主火球
    this.fireball = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1.15, 2),
      new THREE.MeshBasicMaterial({
        color: 0xff6218,
        transparent: true,
        opacity: 0.88,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    this.fireball.visible = false;

    // 扩散冲击波火环
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.65, 1.0, 28),
      new THREE.MeshBasicMaterial({
        color: 0xffc94d,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.visible = false;

    // 升腾黑灰爆炸烟团
    this.smoke = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(0.65, 1),
      new THREE.MeshLambertMaterial({ color: 0x2b2d30, transparent: true, opacity: 0.65, depthWrite: false }),
      SMOKE_COUNT,
    );
    this.smoke.frustumCulled = false;
    this.smoke.visible = false;

    this.root.add(this.shards, this.smoke, this.fireball, this.flash, this.ring);
  }

  update(state: SimReadonlyState, tail: number): void {
    this.shards.visible = false;
    this.flash.visible = false;
    this.fireball.visible = false;
    this.ring.visible = false;
    this.smoke.visible = false;
    this.hit = undefined;
    this.smashBurst = false;

    let originPos: { x: number; y: number; s: number } | undefined;
    let power = 0.7;
    let seedTime = 0;
    let wood = false;
    let explosive = false;

    for (let i = state.impacts.length - 1; i >= 0; i--) {
      const hit = state.impacts[i]!;
      const t = state.simTime - hit.firstAt + tail;
      if (t > 1.35) break;
      if (t < 0 || !hit.position) continue;
      this.age = t;
      this.hit = hit;
      originPos = hit.position;
      power = Math.min(1, 0.24 + hit.peakImpulse / 16500);
      seedTime = hit.firstAt;
      wood = hit.kind === 'debris';
      break;
    }

    // 重卡的单向撞击也会记入碰撞日志，优先使用这次撞飞的强度和材质。
    if (state.lastSmash && (!originPos || (this.hit?.kind === 'traffic' && state.lastSmash.at >= seedTime))) {
      const t = state.simTime - state.lastSmash.at + tail;
      if (t >= 0 && t <= 1.45) {
        this.age = t;
        this.smashBurst = true;
        explosive = state.lastSmash.explosive;
        this.smashScale = state.lastSmash.scale;
        originPos = { x: state.lastSmash.x, y: state.lastSmash.y, s: state.lastSmash.s };
        power = 1.0;
        seedTime = state.lastSmash.at;
      }
    }

    if (!originPos) return;
    const t = this.age;
    const worldZ = state.originOffsetZ - originPos.s;
    sampleRoadCurveAtWorldZ(worldZ, this.curve);
    const ox = originPos.x + this.curve.dx;
    const oy = originPos.y + this.curve.dy + THREE.MathUtils.clamp(originPos.x, -18, 18) * this.curve.bank;

    // 1. 炽热碎片与火花抛射
    const colors = this.smashBurst
      ? [0xfff275, 0xff8c1a, 0xff3b1f, 0xffd040, 0x262628]
      : wood
        ? [0x754523, 0xb57635, 0xf9b660]
        : [0x1e2933, 0xd4edf5, 0x87241e, 0x6c787c, 0x111518];
    this.shards.count = Math.round(this.count * power);
    this.rng.setState(Math.floor(seedTime * 100) + 1);
    const burstMul = this.smashBurst ? 1.45 * this.smashScale : 1;
    for (let i = 0; i < this.shards.count; i++) {
      const vx = this.rng.range(-8.5, 8.5) * power * burstMul;
      const vy = this.rng.range(1.2, this.smashBurst ? 11.5 : 5.5) * power * burstMul;
      const vz = this.rng.range(-8.5, 5.5) * power * burstMul;
      const y = oy + vy * t - 5.4 * t * t;
      this.dummy.position.set(ox + vx * t, Math.max(this.curve.dy + 0.05, y), worldZ + vz * t);
      this.dummy.rotation.set(vx * t * 1.4, vy * t * 4, vz * t * 3);
      this.dummy.scale
        .set(wood ? 2.5 : this.smashBurst ? 2.1 : 1.3, 0.42, this.rng.range(0.5, 2.6))
        .multiplyScalar(Math.min(1, (1.45 - t) * 2.5));
      this.dummy.updateMatrix();
      this.shards.setMatrixAt(i, this.dummy.matrix);
      this.shards.setColorAt(i, this.color.setHex(colors[i % colors.length]!));
    }
    this.shards.visible = true;
    this.shards.instanceMatrix.needsUpdate = true;
    this.shards.instanceColor!.needsUpdate = true;

    // 2. 街机正义执行爆炸：闪光核 + 膨胀火球 + 扩散冲击波 + 升腾烟云
    if (this.smashBurst && explosive) {
      const sc = this.smashScale;
      if (t < 0.28) {
        const p = t / 0.28;
        this.flash.visible = true;
        this.flash.position.set(ox, oy + 0.4 + p * 0.8, worldZ);
        this.flash.scale.setScalar((0.7 + p * 2.8) * sc);
        (this.flash.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.95;
      }
      if (t < 0.78) {
        const p = t / 0.78;
        const ease = 1 - (1 - p) * (1 - p);
        this.fireball.visible = true;
        this.fireball.position.set(ox, oy + 0.6 + ease * 3.4, worldZ);
        this.fireball.rotation.set(t * 2.8, t * 3.5, 0);
        this.fireball.scale.setScalar((1.15 + ease * 4.6) * sc);
        const fMat = this.fireball.material as THREE.MeshBasicMaterial;
        fMat.color.setHex(p < 0.35 ? 0xffae24 : 0xff3b14);
        fMat.opacity = Math.max(0, (1 - p) * 0.92);
      }
      if (t < 0.68) {
        const p = t / 0.68;
        const ease = 1 - (1 - p) * (1 - p);
        this.ring.visible = true;
        this.ring.position.set(ox, Math.max(this.curve.dy + 0.24, oy), worldZ);
        // 空中爆炸时让冲击波微微面向玩家，高空爆破更醒目
        this.ring.rotation.x = originPos.y > 1.8 ? -Math.PI * 0.28 : -Math.PI / 2;
        this.ring.scale.setScalar((1.2 + ease * 10.5) * sc);
        (this.ring.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.92;
      }
      if (t < 1.45) {
        const p = t / 1.45;
        const sMat = this.smoke.material as THREE.MeshLambertMaterial;
        sMat.opacity = Math.max(0, (1 - p) * 0.58);
        this.smoke.count = SMOKE_COUNT;
        for (let i = 0; i < SMOKE_COUNT; i++) {
          const ang = (i / SMOKE_COUNT) * Math.PI * 2 + seedTime;
          const rad = (0.4 + p * 3.2) * sc * (0.65 + (i % 3) * 0.25);
          const rise = (0.8 + p * (4.2 + (i % 4) * 1.1)) * sc;
          this.dummy.position.set(ox + Math.cos(ang) * rad, oy + rise, worldZ + Math.sin(ang) * rad);
          this.dummy.rotation.set(i + t, i * 0.7 - t, 0);
          this.dummy.scale.setScalar((0.6 + p * 2.3) * sc);
          this.dummy.updateMatrix();
          this.smoke.setMatrixAt(i, this.dummy.matrix);
        }
        this.smoke.visible = true;
        this.smoke.instanceMatrix.needsUpdate = true;
      }
    }
  }

  shake(camera: THREE.PerspectiveCamera): void {
    if (this.smashBurst && this.age <= 0.42) {
      const amp = (1 - this.age / 0.42) ** 2 * Math.min(1.65, this.smashScale);
      camera.translateX(Math.cos(this.age * 96) * amp * 0.056);
      camera.translateY(Math.sin(this.age * 78) * amp * 0.072);
      camera.rotateZ(Math.cos(this.age * 88) * amp * 0.022);
      return;
    }
    if (!this.hit || this.age > 0.46) return;
    const amp = Math.min(1, this.hit.peakImpulse / 9800) * (1 - this.age / 0.46) ** 2;
    camera.translateX(Math.cos(this.age * 119) * amp * 0.083);
    camera.translateY(Math.sin(this.age * 93) * amp * 0.09);
    camera.rotateZ(Math.cos(this.age * 107) * amp * 0.026);
  }
}
