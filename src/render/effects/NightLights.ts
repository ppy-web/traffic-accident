import * as THREE from 'three';
import { tunnelCoverAt } from '../../core/world/BiomeTimeline';
import { StaticBatch } from '../views/StaticBatch';

/** 用地面光斑代替多盏实时点光源，开关夜景无需重编整场景的材质。 */
export class NightLights {
  readonly root = new THREE.Group();
  private readonly direction = new THREE.Vector3();
  private readonly matrix = new THREE.Matrix4();
  private readonly lamps: THREE.InstancedMesh;
  private readonly pools: THREE.InstancedMesh;
  private readonly beam = new THREE.Mesh(new THREE.PlaneGeometry(20, 56).rotateX(-Math.PI / 2),
    new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { amount: { value: 0 } },
      vertexShader: `
        varying vec2 v;
        void main(){ v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
      fragmentShader: `
        varying vec2 v;
        uniform float amount;
        void main(){
          float d = v.y;
          float x = (abs(v.x-.5)*20. - .72 - 1.65*d) / (1.15 + 6.*d);
          float energy = exp(-1.75*x*x) * smoothstep(.0,.056,d) * (1.-smoothstep(.12,.97,d));
          gl_FragColor = vec4(.62,.82,1.,.31*energy*amount);
        }`,
    }));

  constructor() {
    const batch = new StaticBatch();
    batch.box(0x465575, 0, 3.83, 0, .12, 7.66, .12);
    for (const side of [-1, 1]) {
      batch.beam(0x65718c, [0,7.6,0], [side*2.5,8.3,0], .15);
      batch.box(0xd4f8ff, side*2.85, 8.3, 0, 1, .15, .36);
    }
    this.lamps = new THREE.InstancedMesh(batch.geometry(),
      new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }), 12);
    const pool = new THREE.ShaderMaterial({
      depthWrite: false, transparent: true, blending: THREE.AdditiveBlending,
      uniforms: { amount: { value: 0 } },
      vertexShader: `
        varying vec2 v;
        void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);}`,
      fragmentShader: `
        varying vec2 v; uniform float amount;
        void main(){
          vec2 p=(v-.5)*2.;
          gl_FragColor=vec4(.28,.65,1.,amount*pow(max(0.,1.-dot(p,p)),2.));
        }`,
    });
    this.pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(20, 32).rotateX(-Math.PI / 2), pool, 24);
    this.lamps.frustumCulled = this.pools.frustumCulled = false;
    this.root.add(this.beam, this.lamps, this.pools);
  }

  update(car: THREE.Object3D, origin: number, night: number, rain: number, detail: boolean): void {
    this.root.visible = night > .01;
    if (!this.root.visible) return;
    const dir = this.direction.set(0, 0, -1).applyQuaternion(car.quaternion);
    dir.y = 0;
    dir.normalize();
    this.beam.position.copy(car.position).addScaledVector(dir, 30).y = .031;
    this.beam.rotation.y = Math.atan2(-dir.x, -dir.z);
    this.beam.material.uniforms.amount!.value = night;
    this.lamps.visible = detail && night > .35;
    this.pools.visible = this.lamps.visible;
    if (!this.lamps.visible) return;
    (this.pools.material as THREE.ShaderMaterial).uniforms.amount!.value = night * .06 + rain * .1;
    this.lamps.count = this.pools.count = 0;
    const start = Math.floor((origin - car.position.z) / 40) * 40;
    for (let i = -3; i < 9; i++) {
      const s = start + 40 * i + 15;
      if (tunnelCoverAt(s) > .01) continue;
      const z = origin - s;
      this.lamps.setMatrixAt(this.lamps.count++, this.matrix.makeTranslation(0, 0, z));
      if (i > 4) continue;
      for (const x of [-4.5, 4.5]) {
        this.pools.setMatrixAt(this.pools.count++, this.matrix.makeTranslation(x, .028, z));
      }
    }
    this.lamps.instanceMatrix.needsUpdate = this.pools.instanceMatrix.needsUpdate = true;
  }
}
