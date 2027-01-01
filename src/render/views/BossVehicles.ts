import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { StaticBatch } from './StaticBatch';
import { DashboardBobblehead } from './DashboardBobblehead';

const paint = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading:true, emissive: 0x1c140e });
const lights = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
const wheel = new THREE.CylinderGeometry(1, 1, 1, 16).rotateZ(Math.PI / 2);

function crate(b: StaticBatch, x: number, y: number, z: number, w: number, h: number, d: number) {
  b.box(0xa75823, x, y, z, w, h, d);
  for (const sign of [-1, 1]) {
    b.box(0xe8aa52, x+sign*(w/2-.09), y, z, .12, h+.03, d+.04);
    b.box(0xe8aa52, x, y+sign*(h/2-.05), z, w+.07, .11, d+.07);
    b.beam(0xf5bf63, [x-sign*w*.42,y-h*.43,z+d/2+.02], [x+sign*w*.42,y+h*.43,z+d/2+.02], .09);
  }
}

export function obstacle(kind: 'frog' | 'crate') {
  if (kind === 'frog') {
    const frog = new DashboardBobblehead();
    frog.root.scale.setScalar(.016);
    frog.root.position.y = -.52;
    const group = new THREE.Group();
    group.add(frog.root);
    return group;
  }
  const b = new StaticBatch();
  crate(b, 0, 0, 0, 1.15, 1, 1.12);
  return b.mesh(paint);
}

/** 超长平板车，重复的货物使用实例化，整车四个绘制批次。 */
export function freightBoss() {
  const g = new THREE.Group();
  const b = new StaticBatch(), trim = new StaticBatch();
  b.box(0x1a2735, 0, .82, 0, 1.72, .49, 13);
  b.box(0x058e85, 0, 1.98, -5.23, 2.29, 2.76, 2.64);
  b.box(0xc4f4dc, 0, 3.41, -5.23, 2.24, .2, 2.61);
  b.box(0x112c3b, 0, 2.53, -5.72, 2.31, .91, 1.76);
  b.box(0x1c5357, 0, 1.16, 1.36, 2.33, .31, 10.41);
  b.box(0x193036, 0, .51, 6.46, 2.23, .33, .27);
  trim.box(0xedffea, 0, 1.13, 6.58, 2.3, .22, .05);
  for (let n = -4; n <= 4; n++) trim.box(0xff3120, n * .26, 1.13, 6.61, .15, .22, .02);
  for (const side of [-1, 1]) {
    for (const z of [-5.44,-3.13,-1.98,3.26,4.48,5.7]) {
      b.add(wheel, 0x15161b, side*.93, .53, z, .41, .53, .53);
      b.add(wheel, 0x99a5aa, side*1.14, .53, z, .055, .3, .3);
    }
    trim.box(0xff4238, side*.83, .58, 6.61, .43, .15, .04);
    trim.box(0xfffcbb, side*.87, .94, -6.58, .4, .24, .04);
    trim.box(0x7cfcd6, side*1.178, 1.19, 1.38, .03, .078, 10.31);
  }

  const frog = new DashboardBobblehead();
  const shell = new THREE.InstancedMesh(frog.root.geometry, paint, 5);
  const heads = new THREE.InstancedMesh(frog.head.geometry, paint, 5);
  const m = new THREE.Matrix4();
  for (let i = 0; i < 5; i++) {
    const z = 5.45 - 2.02 * i;
    crate(b, 0, 1.73, z, 2.21, .82, 1.93);
    m.makeRotationY(.32 * Math.sin(i * 4)).scale(new THREE.Vector3(.031,.024,.036));
    shell.setMatrixAt(i, m.setPosition(0, 2.16, z));
    heads.setMatrixAt(i, m.setPosition(0, 3.024, z));
  }
  g.add(b.mesh(paint), trim.mesh(lights), shell, heads);
  return g;
}

/** 低底盘、宽体轮眉与高位固定尾翼。 */
export function driftBoss() {
  const g = new THREE.Group(), b = new StaticBatch(), trim = new StaticBatch();
  const cyan = 0x1de5e5, ink = 0x141627, gold = 0xf69a1a;
  const panel = new RoundedBoxGeometry(1, 1, 1, 2, .15);
  b.add(panel, cyan, 0, .54, 0, 1.8, .64, 4.38);
  b.add(panel, ink, 0, .99, .24, 1.62, .67, 2.67);
  b.add(panel, cyan, 0, 1.325, .26, 1.42, .127, 1.55);
  b.box(ink, 0, .86, -1.59, .94, .027, 1.03);
  b.box(ink, 0, .2, 0, 1.84, .1, 4.42);
  b.box(ink, 0, .66, 2.165, 1.66, .24, .095);
  b.box(ink, 0, 1.32, 2, 1.96, .082, .34);
  trim.box(0xeafffc, 0, .625, 2.22, .48, .14, .02);
  trim.box(0xf05cff, 0, .183, 2.23, 1.76, .046, .026);
  for (const side of [-1, 1]) {
    b.box(ink, side*.6, 1.06, 1.98, .056, .51, .127);
    b.box(cyan, side*.968, 1.33, 2, .042, .17, .4);
    b.box(ink, side*.91, .84, -.77, .24, .092, .15);
    b.box(gold, side*.908, .54, 0, .026, .17, 1.95);
    trim.box(0xff354e, side*.56, .695, 2.223, .48, .091, .027);
    trim.box(0xacfaff, side*.55, .693, -2.15, .52, .11, .1);
    trim.box(0xfe70da, side*.928, .185, 0, .035, .046, 2.7);
    for (const z of [-1.4, 1.4]) {
      b.add(panel, cyan, side*.798, .59, z, .34, .42, 1.01);
      b.add(wheel, 0x10111c, side*.86, .346, z, .33, .346, .346);
      b.add(wheel, gold, side*1.027, .346, z, .032, .233, .233);
      b.add(wheel, ink, side*1.043, .346, z, .033, .13, .13);
    }
  }
  g.add(b.mesh(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading:true,
    emissive: 0x031415 })), trim.mesh(lights));
  return g;
}

/** 烟团沿来路散开，边缘用着色器淡出，不遮挡通缉标记。 */
export class DriftSmoke {
  readonly mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { alpha: { value: 0 } },
    vertexShader: `
      varying vec2 st;
      void main(){
        st=uv;
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec2 st;
      uniform float alpha;
      void main(){
        float r = length(st-.5)*2.;
        gl_FragColor=vec4(.7,.86,.98, alpha*(1.-smoothstep(.08,1.,r)));
      }`,
  }), 16);
  private readonly matrix = new THREE.Matrix4();

  constructor() { this.mesh.frustumCulled = false; }

  update(x: number, z: number, time: number, left: number, reduced: boolean) {
    this.mesh.visible = left > 0;
    if (!this.mesh.visible) return;
    this.mesh.position.set(x, 0, z);
    this.mesh.material.uniforms.alpha!.value = Math.min(.26, left) * (reduced ? .33 : 1);
    for (let i = 0; i < 16; i++) {
      const side = i % 2 ? 1 : -1;
      const u = (Math.floor(i / 2) / 8 + (reduced ? 0 : time * 1.58)) % 1;
      const size = (.95 + u * 5) * Math.sin(Math.PI * u);
      this.matrix.makeScale(size, size * .65, 1).setPosition(side * (.65 + 1.05*u),
        .27 + u * .95, 1.8 + u * 10);
      this.mesh.setMatrixAt(i, this.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
