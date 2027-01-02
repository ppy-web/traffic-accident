import * as THREE from 'three';
import { PLAYER_VEHICLES } from '../../../core/PlayerVehicles';
import type { VehiclePose } from '../../../core/types';
import { CockpitDriverHands } from '../CockpitDriverHands';
import { wheelAngle } from '../../../app/DriverControls';
import type { RoadLight } from '../Landscape';
import { cabinFinish } from '../SedanRig';
import { rideHeight } from './PlayerBody';
import { Su7Displays } from './Su7Displays';
import type { BlenderVehicle } from './BlenderBody';
import { V800Displays } from './V800Displays';
import { MacaronDisplays } from './MacaronDisplays';
import { HowoDisplays } from './HowoDisplays';
import { vehiclePaint } from './VehicleMaterials';

// 挂点以地面为原点，和 scripts/art/cockpits 的 Blender 局部坐标对应。
const configs = {
  macaron: {
    wheel: 'MiniWheel', eye: [-.32, 1.306, .247], mount: [.078, .965, -.746],
    hands: { rimRadius: .17, tubeRadius: .018, gripSpread: 1.19, handScale: .84 },
  },
  su7: {
    wheel: 'SU7Wheel', eye: [-.398, 1.185, .152], mount: [0, .998, -.824],
    hands: { rimRadius: .178, tubeRadius: .0195, gripSpread: 1.20, handScale: .88 },
  },
  v800: {
    wheel: 'V800Wheel', eye: [-.411, 1.513, -.658], mount: [.185, 1.331, -1.636],
    hands: { rimRadius: .188, tubeRadius: .02, gripSpread: 1.34, handScale: .91 },
  },
  'heavy-truck': {
    wheel: 'HOWOWheel', eye: [-.53, 2.682, -2.45], mount: [.053, 2.313, -3.553],
    hands: { rimRadius: .229, tubeRadius: .023, gripSpread: 1.07, handScale: 1.04 },
  },
};

/** 独立座舱与车身互斥，两个外观精度共用同一套近景网格。 */
export class BlenderCockpit {
  readonly root: THREE.Object3D;
  readonly hands: CockpitDriverHands;
  readonly eye: THREE.Vector3;
  readonly dashboardMount: THREE.Vector3;
  private readonly wheel: THREE.Mesh;
  private readonly mirrors: THREE.Mesh;
  private readonly originalMirror: THREE.Material;
  private readonly paint: THREE.MeshStandardMaterial;
  private readonly original: THREE.Color;
  private readonly displays: Su7Displays | V800Displays | HowoDisplays | MacaronDisplays;

  constructor(readonly id: BlenderVehicle, template: THREE.Object3D, light: RoadLight, thumbnail = '') {
    const config = configs[id];
    this.hands = new CockpitDriverHands(config.hands);
    this.root = template.clone();
    this.root.name = id + '-cockpit';
    this.root.visible = false;
    const y = .006 - rideHeight(PLAYER_VEHICLES[id]);
    this.root.position.y = y;
    this.eye = new THREE.Vector3().fromArray(config.eye).add(this.root.position);
    this.dashboardMount = new THREE.Vector3().fromArray(config.mount).add(this.root.position);

    const part = (name: string) => {
      const node = this.root.getObjectByName(name);
      if (!(node instanceof THREE.Mesh)) throw new Error('Missing ' + id + ' cockpit mesh ' + name);
      return node;
    };
    const leather = cabinFinish(light, 0xffffff);
    leather.vertexColors = true;
    leather.side = THREE.DoubleSide;
    part('Nappa').material = leather;
    part('LightGuide').material = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    this.mirrors = part('CabinMirror');
    this.originalMirror = this.mirrors.material as THREE.Material;
    const painted = part('Paint');
    this.paint = painted.material = vehiclePaint(painted.material, id, id === 'v800');
    this.original = this.paint.color.clone();
    this.wheel = part(config.wheel);
    this.hands.root.position.copy(this.wheel.position);
    this.hands.root.quaternion.copy(this.wheel.quaternion);
    this.wheel.parent!.add(this.hands.root);
    const cluster = part('Cluster'), media = part('Media');
    this.displays = id === 'macaron' ? new MacaronDisplays(cluster, media) :
      id === 'v800' ? new V800Displays(cluster, media) :
      id === 'heavy-truck' ? new HowoDisplays(cluster, media) : new Su7Displays(cluster, media, thumbnail);
    light.reflect(this.root);
  }

  setPaint(hex: string, accent: string): void {
    const color = this.id === 'v800' ? accent : hex;
    this.paint.color.set(color || this.original);
    if (this.displays instanceof Su7Displays) this.displays.setPaint(hex);
  }

  setVisible(visible: boolean, feed?: THREE.Material): void {
    this.root.visible = visible;
    this.mirrors.material = visible && feed ? feed : this.originalMirror;
  }

  update(prev: VehiclePose, curr: VehiclePose, alpha: number, meters: number): void {
    if (!this.root.visible) return;
    const angle = wheelAngle(THREE.MathUtils.lerp(prev.steerAngle, curr.steerAngle, alpha));
    this.wheel.rotation.z = angle;
    this.hands.setWheelAngle(angle);
    this.displays.update(curr, meters);
  }

  updateHorn(pressed: boolean, dt: number, reduced: boolean): void {
    this.hands.updateHorn(pressed, dt, reduced);
    const rest = this.hands.root.position;
    const recoil = this.hands.wheelRecoil;
    this.wheel.position.set(rest.x, rest.y - .002 * recoil, rest.z - .008 * recoil);
  }

  /** 释放座舱独占的材质与可选几何体，保留共享后视镜实时贴图。 */
  dispose(disposeGeometries = false, sharedMirrorFeed?: THREE.Material): void {
    this.root.removeFromParent();
    this.hands.dispose();
    this.mirrors.material = this.originalMirror;
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    this.root.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return;
      if (disposeGeometries && o.geometry) geometries.add(o.geometry);
      const list = Array.isArray(o.material) ? o.material : [o.material];
      for (const mat of list) {
        if (mat && mat !== sharedMirrorFeed) materials.add(mat);
      }
    });
    for (const mat of materials) {
      if (mat instanceof THREE.MeshBasicMaterial && mat.map instanceof THREE.CanvasTexture) mat.map.dispose();
      mat.dispose();
    }
    for (const geo of geometries) geo.dispose();
  }
}
