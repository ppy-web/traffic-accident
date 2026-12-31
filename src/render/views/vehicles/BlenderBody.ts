import * as THREE from 'three';
import { PLAYER_VEHICLES } from '../../../core/PlayerVehicles';
import type { VehiclePose } from '../../../core/types';
import type { BodyDamage } from '../../effects/BodyDamage';
import type { RoadLight } from '../Landscape';
import { sedanWheels } from '../SedanRig';
import { driverRims, wheelAngle } from '../../../app/DriverControls';
import { rideHeight } from './PlayerBody';
import { truckTwill } from './UtilityBodies';

export type BlenderVehicle = 'su7' | 'v800' | 'heavy-truck';

/** 车模以地面为原点，车轮挂到物理底盘，灯组、车损、玻璃和可动尾翼分别驱动。 */
export class BlenderBody {
  readonly root = new THREE.Group();
  private readonly wheels: THREE.Object3D[];
  private readonly steering?: THREE.Object3D;
  private readonly steeringCenter = new THREE.Vector3();
  private readonly steeringAxis = new THREE.Vector3();
  private readonly tail: THREE.MeshStandardMaterial;
  private readonly tailKoi?: THREE.MeshStandardMaterial;
  private readonly backup: THREE.MeshStandardMaterial;
  private readonly headlights: THREE.MeshStandardMaterial;
  private readonly id: BlenderVehicle;

  private readonly calipers: THREE.Object3D[] = [];
  private readonly wing?: THREE.Object3D;
  private readonly stowedY: number = 0;

  constructor(
    id: BlenderVehicle,
    template: THREE.Group,
    damage: Pick<BodyDamage, 'bind'>,
    private readonly light: RoadLight,
    koiMap?: THREE.Texture,
  ) {
    this.id = id;
    const shell = template.clone();
    shell.position.y = .006 - rideHeight(PLAYER_VEHICLES[id]);
    this.root.name = id.toUpperCase();
    this.root.add(shell);
    this.steering = shell.getObjectByName('SteeringWheel');
    const { tilt } = driverRims[id];
    this.steeringAxis.set(0,Math.sin(tilt),Math.cos(tilt));
    if (this.steering) this.steeringCenter.copy(this.steering.position);
    this.wheels = sedanWheels(shell);
    if (id === 'heavy-truck') {
      for (const name of ['Wheel_TL', 'Wheel_TR']) {
        const hub = shell.getObjectByName(name);
        if (!hub) throw new Error('Missing heavy-truck hub ' + name);
        this.wheels.push(hub);
      }
    }
    this.wheels.forEach((wheel, i) => {
      // Blender 导出的镜像可能包含额外的 180° 旋转，统一为局部 X 轴镜像。
      wheel.quaternion.identity();
      wheel.scale.set(i % 2 ? 1 : -1, 1, 1);
      wheel.position.y += shell.position.y;
      this.root.add(wheel);
      if (id === 'heavy-truck') return; // 鼓刹和双胎随各自轮心转动。
      const caliper = shell.getObjectByName(wheel.name.replace('Wheel_', 'Caliper_'));
      if (!caliper) throw new Error('Missing ' + id + ' caliper for ' + wheel.name);
      caliper.quaternion.identity();
      caliper.scale.copy(wheel.scale);
      caliper.position.copy(wheel.position);
      this.root.add(caliper);
      this.calipers.push(caliper);
    });
    this.root.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return;
      o.castShadow = o.receiveShadow = true;
    });
    const glass = shell.getObjectByName('Glass');
    if (!(glass instanceof THREE.Mesh)) {
      throw new Error('Missing ' + id + ' glass');
    }
    glass.material = glass.material.clone();
    glass.material.transparent = true;
    glass.material.opacity = id === 'heavy-truck' ? .41 : id === 'v800' ? .64 : .68;
    glass.material.depthWrite = false;
    glass.material.forceSinglePass = true;
    glass.castShadow = false;
    if (id === 'heavy-truck') {
      const cover = shell.getObjectByName('Canvas');
      if (cover instanceof THREE.Mesh && cover.material instanceof THREE.MeshStandardMaterial) {
        cover.material = cover.material.clone();
        cover.material.map = cover.material.bumpMap = truckTwill();
        cover.material.bumpScale = .0016;
      }
    }
    if (id === 'su7') {
      const wing = shell.getObjectByName('Spoiler');
      if (!(wing instanceof THREE.Mesh)) {
        throw new Error('Missing SU7 active spoiler');
      }
      // GLB 自带支点。收回时翼面正好封住尾箱内的凹槽。
      this.wing = wing;
      this.stowedY = wing.position.y;
    }
    damage.bind(shell, this.root);
    const lamp = (name: string, color: number) => {
      const mesh = shell.getObjectByName(name);
      if (!(mesh instanceof THREE.Mesh) || !(mesh.material instanceof THREE.MeshStandardMaterial)) {
        throw new Error('Missing ' + id + ' lamp ' + name);
      }
      mesh.material.emissive.setHex(color);
      mesh.material.toneMapped = false;
      return mesh.material;
    };
    this.tail = lamp('Tail', id === 'v800' ? 0xff3b22 : 0xff1020);
    if (id === 'v800') {
      const koiMesh = shell.getObjectByName('TailKoi');
      if (koiMesh instanceof THREE.Mesh && koiMesh.material instanceof THREE.MeshStandardMaterial) {
        koiMesh.material.color.setHex(0x09080c);
        koiMesh.material.emissive.setHex(0xffffff);
        koiMesh.material.roughness = 0.14;
        koiMesh.material.metalness = 0.12;
        koiMesh.material.toneMapped = false;
        if (koiMap) {
          koiMap.flipY = false;
          koiMap.colorSpace = THREE.SRGBColorSpace;
          koiMap.anisotropy = 4;
          koiMap.needsUpdate = true;
          koiMesh.material.emissiveMap = koiMap;
        }
        koiMesh.material.needsUpdate = true;
        this.tailKoi = koiMesh.material;
      }
    }
    this.backup = lamp('Backup', 0xe1f6ff);
    this.headlights = lamp('Led', 0xd8eeff);
    this.backup.emissiveIntensity = 0;
    light.reflect(this.root);
  }

  updateHorn(recoil: number): void {
    this.steering?.position.copy(this.steeringCenter).addScaledVector(this.steeringAxis,-.008*recoil);
  }

  update(prev: VehiclePose, curr: VehiclePose, alpha: number, preview = false): void {
    const lerp = THREE.MathUtils.lerp;
    const angle = wheelAngle(lerp(prev.steerAngle,curr.steerAngle,alpha));
    this.steering?.quaternion.setFromAxisAngle(this.steeringAxis,angle);
    for (let i = 0; i < this.wheels.length; i++) {
      // 第三轴与同侧后轮共用悬挂采样，保留 GLB 中各自的转轴和前后间距。
      const sample = i < 4 ? i : i - 2;
      const b = curr.wheels[sample];
      if (!b) continue;
      const a = prev.wheels[sample] ?? b, hub = this.wheels[i]!;
      hub.position.y = lerp(a.localPosition.y, b.localPosition.y, alpha);
      const steer = lerp(a.steering, b.steering, alpha);
      hub.rotation.set(lerp(a.rotation, b.rotation, alpha), steer, 0, 'YXZ');
      const caliper = this.calipers[i];
      if (caliper) {
        caliper.position.y = hub.position.y;
        caliper.rotation.y = steer;
      }
    }
    if (this.wing) {
      const lift = preview ? 1 : THREE.MathUtils.smoothstep(lerp(prev.speedKmh, curr.speedKmh, alpha), 85, 125);
      this.wing.position.y = this.stowedY + lift * .145;
      this.wing.rotation.x = -lift * (curr.braking && !preview ? .51 : .345);
    }
    const running = Math.max(this.light.night.value, this.light.cover.value, .47 * this.light.dusk.value);
    const tailBase = this.id === 'v800' ? .22 + .58 * running : .08 + .48 * running;
    this.tail.emissiveIntensity = curr.braking ? 3.4 : tailBase;
    if (this.tailKoi) this.tailKoi.emissiveIntensity = curr.braking ? 2.6 : 1.05 + .95 * running;
    this.backup.emissiveIntensity = curr.reversing ? 2.6 : 0;
    this.headlights.emissiveIntensity = .12 + 1.4 * running;
  }
}
