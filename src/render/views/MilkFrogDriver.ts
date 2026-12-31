import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import type { PlayerVehicle } from '../../core/types';
import type { CockpitDriverHands } from './CockpitDriverHands';
import { driverRims, wheelAngle } from '../../app/DriverControls';

/** 双节 IK。弯肘朝下向外，手腕有自己的旋转，所以拍喇叭时不会把整条手臂拧翻。 */
class Arm {
  private readonly upper: THREE.Object3D;
  private readonly forearm: THREE.Object3D;
  private readonly palm: THREE.Object3D;
  private readonly fingers: THREE.Object3D;
  private readonly thumb: THREE.Object3D;
  private readonly upperRest: THREE.Vector3;
  private readonly lowerRest: THREE.Vector3;
  private readonly delta = new THREE.Vector3();
  private readonly elbow = new THREE.Vector3();
  private readonly wrist = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();
  private readonly rotation = new THREE.Quaternion();
  private readonly euler = new THREE.Euler();

  constructor(root: THREE.Object3D, private readonly side: -1 | 1) {
    const part = (name: string) => root.getObjectByName(name + (side === 1 ? '_L' : '_R'))!;
    this.upper = part('Arm');
    this.forearm = part('Forearm');
    this.palm = part('Palm');
    this.fingers = part('Fingers');
    this.thumb = part('Thumb');
    this.upperRest = this.forearm.position.clone();
    this.lowerRest = this.palm.position.clone();
  }

  pose(rim: typeof driverRims[PlayerVehicle], angle: number, press: number, lift: number, chest: THREE.Vector3): void {
    const s = this.side;
    const phi = Math.PI / 2 + s * rim.spread + angle;
    const radius = rim.radius * (1 - press);
    const rise = Math.sin(phi) * radius + .06 * press;
    // 拇指留在驾驶员一侧，掌根离开轮圈的同时，三指逐渐放平。
    this.wrist.set(-Math.cos(phi)*radius + s*.087,
      -rim.depth - Math.sin(rim.tilt)*rise + .08 + lift*.19,
      rim.height + Math.cos(rim.tilt)*rise + lift*.24);
    this.delta.copy(this.wrist).sub(chest).sub(this.upper.position);
    const distance = this.delta.length();
    this.delta.normalize();
    // 低速大转角时允许柔软的手臂略伸长，避免在可达范围边缘跳变。
    const a = this.upperRest.length(), b = this.lowerRest.length();
    const stretch = Math.max(1, distance / (a + b) + .012);
    this.forearm.position.copy(this.upperRest).multiplyScalar(stretch);
    this.palm.position.copy(this.lowerRest).multiplyScalar(stretch);
    const along = (distance*distance + (a*a-b*b)*stretch*stretch) / (2*distance);
    const bend = Math.sqrt(Math.max(0, a*a*stretch*stretch - along*along));
    this.elbow.set(s*.75, .15, -1);
    this.elbow.addScaledVector(this.delta,-this.delta.dot(this.elbow)).normalize()
      .multiplyScalar(bend).addScaledVector(this.delta,along);
    this.delta.multiplyScalar(distance).sub(this.elbow).normalize();
    this.upper.quaternion.setFromUnitVectors(this.tmp.copy(this.upperRest).normalize(),this.elbow.normalize());
    this.rotation.setFromUnitVectors(this.tmp.copy(this.lowerRest).normalize(),this.delta);
    this.forearm.quaternion.copy(this.upper.quaternion).invert().multiply(this.rotation);
    this.palm.quaternion.copy(this.rotation).invert().multiply(this.rotation.setFromEuler(
      this.euler.set(-rim.tilt*.55 - lift*.45, angle*(1-press), s*.23*(1-press))));
    this.fingers.rotation.z = s*.92*(1-press);
    this.thumb.rotation.z = -s*.53*(1-press);
  }
}

export class MilkFrogDriver {
  readonly root: THREE.Object3D;
  private readonly left: Arm;
  private readonly right: Arm;
  private readonly head: THREE.Object3D;
  private readonly chest: THREE.Object3D;
  private readonly rest: THREE.Vector3;
  private readonly origin = new THREE.Vector3();

  constructor(template: THREE.Group) {
    this.root = clone(template);
    this.left = new Arm(this.root,1);
    this.right = new Arm(this.root,-1);
    this.head = this.root.getObjectByName('Head')!;
    this.chest = this.root.getObjectByName('Chest')!;
    this.rest = this.chest.position.clone();
    for (const side of ['_L','_R']) {
      this.root.getObjectByName('Leg'+side)!.rotation.x = -.85;
      this.root.getObjectByName('Foot'+side)!.rotation.x = .62;
    }
    this.pose('sedan-v1',0,0,true);
  }

  pose(id: PlayerVehicle, steer: number, time: number, reduced: boolean,
    hands?: Pick<CockpitDriverHands, 'hornSlamBlend' | 'hornWindup'>): void {
    const press = hands?.hornSlamBlend ?? 0;
    const lift = reduced ? 0 : hands?.hornWindup ?? 0;
    const rim = driverRims[id];
    // 低速满舵采用滑握，手臂不交叉。轮圈仍按实际转角转动。
    const angle = THREE.MathUtils.clamp(wheelAngle(steer), -rim.spread, rim.spread);
    this.chest.position.copy(this.rest);
    if (!reduced) {
      this.chest.position.y -= press*.064;
      this.chest.position.z += Math.sin(time*5)*.012;
    }
    this.head.rotation.set(reduced ? 0 : press*.145, reduced ? 0 : steer*.25, steer*.58);
    this.origin.copy(this.chest.position);
    this.origin.z += this.chest.parent!.position.y;
    this.left.pose(rim,angle,0,0,this.origin);
    this.right.pose(rim,angle,press,lift,this.origin);
  }
}
