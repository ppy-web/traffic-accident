import * as THREE from 'three';
import { StaticBatch } from './StaticBatch';

const paint = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: .22, roughness: .32 });
let model: THREE.BufferGeometry | undefined;
let proxy: THREE.BufferGeometry | undefined;

// GLB 在后台加载。若首发时还没到，已入池的冲击弹也会在下一帧换上新网格。
export function installMissile(scene: THREE.Object3D): void {
  const body = scene.getObjectByName('Impact');
  if (!(body instanceof THREE.Mesh) || !body.geometry.hasAttribute('color')) throw Error('Missing Impact mesh');
  model = body.geometry;
  proxy?.dispose();
  proxy = undefined;
}

function fallback(): THREE.BufferGeometry {
  const batch = new StaticBatch();
  const tube = new THREE.CylinderGeometry(1, 1, 1, 16).rotateX(Math.PI / 2);
  batch.add(tube, 0xf5f6f3, 0, 0, -.21, .416, .416, 1.61);
  batch.add(tube, 0xffbd16, 0, 0, -.92, .424, .424, .15);
  batch.add(new THREE.ConeGeometry(.416, 1.04, 16).rotateX(-Math.PI / 2), 0xff3523, 0, 0, -1.53);
  batch.add(tube, 0xff3523, 0, 0, .91, .44, .44, .76);
  batch.add(tube, 0x37445a, 0, 0, 1.42, .39, .39, .36);
  const outline = [[.3,.37],[1.15,1.1],[1.76,1.1],[1.35,.37]];
  const fin = new THREE.ExtrudeGeometry(new THREE.Shape(outline.map(([x,y]) => new THREE.Vector2(x,y))),
    { depth: .15, bevelEnabled: false }).translate(0,0,-.075).rotateY(-Math.PI / 2).rotateZ(Math.PI / 4);
  for (let i = 0; i < 4; i++) {
    batch.add(fin, 0xff3523, 0, 0, 0);
    fin.rotateZ(Math.PI / 2);
  }
  return batch.geometry();
}

// 将局部 +Z 尾迹投影到相机平面。正后方只见喷口，侧面逐渐展开，后视镜独立投影。
const jet = new THREE.PlaneGeometry(1, 1);
jet.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 1.7), 2.6);
const glow = new THREE.ShaderMaterial({
  transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
  vertexShader: `
    varying vec3 trail;
    void main() {
      vec4 eye = modelViewMatrix[3];
      vec3 axis = modelViewMatrix[2].xyz * 3.4;
      float scale = length(modelViewMatrix[0].xyz);
      vec2 line = (axis.xy + axis.z * eye.xy / max(.1, -eye.z)) / scale;
      float len = length(line);
      vec2 dir = len > .0001 ? line / len : vec2(1., 0.);
      vec2 p = vec2(mix(-.8, len + .8, uv.x), (uv.y - .5) * 1.6);
      eye.xy += scale * (dir * p.x + vec2(-dir.y, dir.x) * p.y);
      trail = vec3(p, len);
      gl_Position = projectionMatrix * eye;
    }`,
  fragmentShader: `
    varying vec3 trail;
    void main() {
      float d = length(trail.xy);
      float halo = max(0., 1. - d / .8);
      vec3 light = vec3(1., .32, .06) * halo * halo;
      light += vec3(1., .9, .66) * (1. - smoothstep(.13, .29, d));
      float t = clamp(trail.x / max(.001, trail.z), 0., 1.);
      float width = .28 * (1. - .88 * t) * (1. + .1 * cos(21. * t));
      float r = length(vec2(trail.x - trail.z * t, trail.y)) / width;
      float energy = (1. - smoothstep(.08, 1., t)) * smoothstep(.02, .45, trail.z);
      light += energy * (vec3(1., .29, .03) * exp(-r*r) +
        vec3(1., .87, .52) * exp(-4. * r*r) * (1. - t));
      gl_FragColor = vec4(light, 1.);
    }`,
});

export class MissileMesh extends THREE.Group {
  private readonly body = new THREE.Mesh(model ?? (proxy ??= fallback()), paint);
  private readonly plume = new THREE.Mesh(jet, glow);

  constructor() {
    super();
    this.name = 'Missile';
    this.body.name = 'Impact';
    this.plume.name = 'Exhaust';
    this.plume.position.z = 1.61;
    this.add(this.body, this.plume);
  }

  fly(age: number, reduced: boolean, eyeDistance: number): void {
    // 高度属于世界坐标。绕弹身局部轴滚转，弹心始终位于判定线。
    this.position.y = 1.48;
    this.rotation.z = reduced ? 0 : age * 2.8;
    // 在近处限制视角大小，尤其是驾驶室靠前的重卡。
    this.scale.setScalar(THREE.MathUtils.clamp(eyeDistance / 11, .05, 1));
    if (model) this.body.geometry = model;
    // 尾焰离开车头后才完全展开，避免刚发射就在座舱中穿过相机。
    const ignition = THREE.MathUtils.smoothstep(age, .012, .076);
    const pulse = reduced ? .56 : .91 + .09 * Math.sin(age * 52);
    this.plume.scale.z = .04 + ignition * pulse;
  }
}
