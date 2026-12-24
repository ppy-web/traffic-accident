import * as THREE from 'three';
import { StaticBatch } from './StaticBatch';

const yellow = 0xf5c542;
const brown = 0x5c4620;
const rubber = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86 });
const round = new THREE.SphereGeometry(1, 8, 5);
const small = new THREE.SphereGeometry(1, 6, 3);
const digit = new THREE.SphereGeometry(1, 5, 3);
const axis = new THREE.Vector3(0, 0, 1);
const turn = (angle: number) => new THREE.Quaternion().setFromAxisAngle(axis, angle);

function model() {
  // 四视图比例，正面朝 +Z（玩家方向），足底为原点，总高 2.4 m。
  const batch = new StaticBatch();
  const profile = [
    [0, .61], [.22, .64], [.42, .76], [.57, .95], [.595, 1.17], [.54, 1.42],
    [.42, 1.67], [.275, 1.92], [.22, 2.17], [.19, 2.29], [.125, 2.37], [0, 2.4],
  ] as const;
  const torso = new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 14);
  // 头略向前探，下腹最宽。
  const position = torso.getAttribute('position');
  for (let i = 0; i < position.count; i++) {
    position.setZ(i, position.getZ(i) + Math.max(0, position.getY(i) - 1.65) * .22);
  }
  torso.computeVertexNormals();
  batch.add(torso, yellow, 0, 0, 0);
  batch.add(small, yellow, 0, 2.125, .337, .10, .038, .06);
  batch.box(0x402614, 0, 2.122, .397, .15, .008, .008);
  const leg = new THREE.LatheGeometry([
    new THREE.Vector2(.063, .1), new THREE.Vector2(.068, .22), new THREE.Vector2(.15, .48),
    new THREE.Vector2(.21, .85),
  ], 8);
  for (const sign of [-1, 1]) {
    const eye = sign * .13;
    batch.add(round, 0x6ca65b, eye, 2.245, .298, .068, .071, .055);
    batch.add(small, 0x100f0c, eye, 2.242, .342, .038, .044, .026);
    batch.add(digit, 0xffffff, eye - .012, 2.26, .364, .009, .009, .006);
    batch.add(leg, yellow, .246 * sign, 0, -.025);
    batch.add(small, brown, sign * .26, .092, .045, .147, .085, .19);
    for (const toe of [-1, 0, 1]) {
      batch.add(digit, brown, sign * (.286 + toe * .093), .067, .17, .062, .063, .134 - Math.abs(toe) * .025);
    }
    // 一条连续曲面绕过腹部，沿前臂渐变到深色指尖。
    const arm = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
      new THREE.Vector3(.295 * sign, 1.712, 0),
      new THREE.Vector3(.472 * sign, 1.54, .08),
      new THREE.Vector3(.518 * sign, 1.411, .215),
      new THREE.Vector3(.423 * sign, 1.316, .41),
      new THREE.Vector3(.25 * sign, 1.262, .554),
    ]), 6, .117, 6, false);
    batch.add(arm, yellow, 0, 0, 0);
    batch.add(small, brown, sign * .253, 1.258, .556, .115, .104, .072);
    for (let i = 0; i < 4; i++) {
      const thumb = i === 3;
      batch.add(digit, brown, sign * (thumb ? .216 : .176), 1.165 + i * .064, thumb ? .562 : .606,
        thumb ? .072 : .098, .032, .035, turn(sign * (thumb ? -.34 : .27 - i * .07)));
    }
  }
  const geometry = batch.geometry();
  const pos = geometry.getAttribute('position'), color = geometry.getAttribute('color');
  const from = new THREE.Color(yellow), to = new THREE.Color(brown);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i), z = pos.getZ(i), x = Math.abs(pos.getX(i));
    if (color.getX(i) < .85 || y > 1.5) continue;
    const weight = y < .55 ? (.54 - y) / .38 : (x > .27 && y > 1.15 && y < 1.42 ? (z - .395) / .14 : 0);
    if (weight > 0) {
      from.setHex(yellow).lerp(to, Math.min(1, weight));
      color.setXYZ(i, from.r, from.g, from.b);
    }
  }
  return geometry;
}

const shape = model();
const belly = new THREE.SphereGeometry(1, 10, 6);

export class MilkFrogMesh extends THREE.Group {
  private readonly belly = new THREE.Mesh(belly, new THREE.MeshStandardMaterial({ color: 0xefe0b9, roughness: 1 }));
  constructor() {
    super();
    this.add(new THREE.Mesh(shape, rubber), this.belly);
    this.belly.position.set(0, 1.273, .357);
    this.belly.rotation.x = -.24;
  }

  bounce(age: number, reduced: boolean): void {
    const t = (age * 3.15) % 1;
    const lift = 4 * t * (1 - t);
    const stretch = reduced ? 0 : .38 * lift - .26 * Math.pow(1 - lift, 3);
    const base = 1.9;
    this.scale.set(base * (1 - stretch * .46), base * (1 + stretch), base * (1 - stretch * .46));
    this.position.y = .05 + lift * (reduced ? 1.1 : 4.2);
    this.rotation.x = reduced ? 0 : -.24 * Math.sin(t * 2 * Math.PI);
    const jiggle = reduced ? 0 : Math.sin(t * Math.PI * 4) * .065;
    this.belly.scale.set(.493 + jiggle * .5, .404 + jiggle, .274 - jiggle);
  }
}
