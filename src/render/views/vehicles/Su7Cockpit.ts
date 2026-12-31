import * as THREE from 'three';
import { PLAYER_VEHICLES } from '../../../core/PlayerVehicles';
import type { VehiclePose } from '../../../core/types';
import { CockpitDriverHands } from '../CockpitDriverHands';
import type { RoadLight } from '../Landscape';
import { cabinFinish } from '../SedanRig';
import { rideHeight } from './PlayerBody';
import { Su7Displays } from './Su7Displays';

/** 独立座舱与车身互斥，两个外观精度共用同一套近景网格。 */
export class Su7Cockpit {
  readonly root: THREE.Object3D;
  readonly hands = new CockpitDriverHands({ rimRadius: .178, tubeRadius: .0195, gripSpread: 1.20, handScale: .88 });
  readonly eye: THREE.Vector3;
  readonly dashboardMount: THREE.Vector3;
  private readonly wheel: THREE.Mesh;
  private readonly mirrors: THREE.Mesh;
  private readonly paint: THREE.MeshStandardMaterial;
  private readonly original: THREE.Color;
  private readonly displays: Su7Displays;

  constructor(template: THREE.Object3D, light: RoadLight, thumbnail: string) {
    this.root = template.clone();
    this.root.name = 'SU7Cockpit';
    this.root.visible = false;
    const y = .006 - rideHeight(PLAYER_VEHICLES.su7);
    this.root.position.y = y;
    this.eye = new THREE.Vector3(-.398, 1.185 + y, .152);
    this.dashboardMount = new THREE.Vector3(0, .998 + y, -.824);

    const part = (name: string) => {
      const node = this.root.getObjectByName(name);
      if (!(node instanceof THREE.Mesh)) throw new Error('Missing SU7 cockpit mesh ' + name);
      return node;
    };
    const leather = cabinFinish(light, 0xffffff);
    leather.vertexColors = true;
    leather.side = THREE.DoubleSide;
    part('Nappa').material = leather;
    part('LightGuide').material = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    this.mirrors = part('CabinMirror');
    const painted = part('Paint');
    this.paint = painted.material = painted.material.clone();
    this.original = this.paint.color.clone();
    this.wheel = part('SU7Wheel');
    this.hands.root.position.copy(this.wheel.position);
    this.hands.root.quaternion.copy(this.wheel.quaternion);
    this.wheel.parent!.add(this.hands.root);
    this.displays = new Su7Displays(part('Cluster'), part('Media'), thumbnail);
    light.reflect(this.root);
  }

  setPaint(hex: string): void {
    this.paint.color.set(hex || this.original);
    this.displays.setPaint(hex);
  }

  setVisible(visible: boolean, feed?: THREE.Material): void {
    this.root.visible = visible;
    if (visible && feed) this.mirrors.material = feed;
  }

  update(prev: VehiclePose, curr: VehiclePose, alpha: number, meters: number): void {
    if (!this.root.visible) return;
    const angle = THREE.MathUtils.lerp(prev.steerAngle, curr.steerAngle, alpha) * 9;
    this.wheel.rotation.z = angle;
    this.hands.setWheelAngle(angle);
    this.displays.update(curr, meters);
  }

  updateHorn(pressed: boolean, dt: number, reduced: boolean): void {
    this.hands.updateHorn(this.root.visible && pressed, dt, reduced);
    const rest = this.hands.root.position;
    const recoil = this.hands.wheelRecoil;
    this.wheel.position.set(rest.x, rest.y - .002 * recoil, rest.z - .008 * recoil);
  }
}
