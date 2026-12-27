import * as THREE from 'three';
import { StaticBatch } from './StaticBatch';
import { DashboardBobblehead } from './DashboardBobblehead';

const paint = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x1c140e });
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
