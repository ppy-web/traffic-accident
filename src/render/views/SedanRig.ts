import * as THREE from 'three';
import type { VehicleDetail } from '../../app/Garage';
import { DEFAULT_SEDAN_SPEC, type VehiclePose } from '../../core/types';
import { surfaceGrain, type BodyDamage } from '../effects/BodyDamage';
import { releaseDoorGeometry } from './GarageDoor';
import type { RoadLight } from './Landscape';
import { CockpitDriverHands } from './CockpitDriverHands';
import { wheelAngle } from '../../app/DriverControls';
import type { SedanDisplays } from './SedanDisplays';
import { rideHeight } from './vehicles/PlayerBody';

// 对应 Rapier 前左、前右、后左、后右。GLB 车头朝 +Z，右轮绕 Y 转过半圈。
const wheelNames = ['Wheel_FL','Wheel_FR','Wheel_RL','Wheel_RR'];
const groundOffset = rideHeight(DEFAULT_SEDAN_SPEC);
const {wheelRadius} = DEFAULT_SEDAN_SPEC;

/** 保留原车表皮颜色。仪表台、门板和方向盘用同一套局部皮纹，不依赖模型是否有 UV。 */
export function cabinFinish(light: RoadLight,color: THREE.ColorRepresentation,map?: THREE.Texture | null) {
  const mat = new THREE.MeshBasicMaterial({color,map:map ?? null});
  mat.customProgramCacheKey = () => 'cabin-leather-v1';
  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms,{
      leather:{value:surfaceGrain()},cabinNight:light.night,cabinDusk:light.dusk,
      cabinSun:light.sunDir,cabinCover:light.cover,
    });
    const varyings = 'varying vec2 leatherUv; varying vec3 cabinNormal,cabinPoint;\n';
    shader.vertexShader = varyings+shader.vertexShader.replace('#include <project_vertex>',`
      #include <project_vertex>
      leatherUv = (position.xy+position.z*vec2(.59,-.77))*7.;
      cabinPoint = mvPosition.xyz;
      cabinNormal = normalMatrix*normal;
    `);
    shader.fragmentShader = varyings+`
      uniform sampler2D leather;
      uniform float cabinNight, cabinDusk, cabinCover;
      uniform vec3 cabinSun;
    `+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      vec3 finish = texture2D(leather,leatherUv).rgb;
      vec3 n = normalize(cabinNormal+vec3((finish.rg-.5)*.40,0.));
      vec3 v = -normalize(cabinPoint);
      vec3 l = mat3(viewMatrix)*cabinSun;
      float soft = .5+.5*dot(n,l);
      float sheen = max(0.,dot(n,normalize(v+l)));
      float rough = finish.b;
      float rim = 1.-abs(dot(n,v));
      float daylight = (1.-.81*cabinNight)*(1.-.72*cabinCover);
      vec3 tint = mix(vec3(.79,.88,1.),vec3(1.,.62,.40),cabinDusk);
      vec3 base = diffuseColor.rgb*(.85+.25*rough)+vec3(.009,.012,.016);
      // 屏幕在驾驶位视线下方。距离衰减使外视角不受近距离反照影响。
      vec3 lcd = (cabinPoint-vec3(.02,-.22,-.58))*vec3(2.5,3.6,3.1);
      float bounce = 1.-smoothstep(.15,1.20,length(lcd));
      vec3 reflected = tint*daylight*(.20+.45*soft);
      reflected += vec3(.13,.17,.24)+vec3(.25,.31,.41)*rim*rim;
      diffuseColor.rgb = base*reflected+tint*(.016+.047*daylight)*pow(sheen,10.)*(1.-rough);
      diffuseColor.rgb += vec3(.013,.029,.042)*bounce*(1.30-.55*rough);
    `);
  };
  return mat;
}

export function sedanWheels(model: THREE.Object3D): THREE.Object3D[] {
  return wheelNames.map(name => {
    const wheel = model.getObjectByName(name);
    if (!wheel) throw new Error('Missing sedan hub ' + name);
    return wheel;
  });
}

export function rollWheel(wheel: THREE.Object3D, index: number, roll: number, steer: number,
  caliper?: THREE.Object3D): void {
  // 先绕立轴转向，再绕车轮自身的横轴滚动。左右轴方向相反。
  const right = index % 2 === 1;
  wheel.rotation.set(right ? roll : -roll,(right ? Math.PI : 0) + steer,0,'YXZ');
  // 制动钳随轮心压缩和转向，始终夹在制动盘的同一侧。
  if (caliper) {
    caliper.position.y = wheel.position.y;
    caliper.rotation.y = steer;
  }
}

/** 使用模型包围盒校准轴距中心和地面，保留车内零件及每个轮毂的真实挂点。 */
export function fitSedan(model: THREE.Object3D, length: number): number {
  const box = new THREE.Box3().setFromObject(model,true);
  const scale = length / (box.max.z - box.min.z);
  model.rotation.y = Math.PI;
  model.scale.setScalar(scale);
  model.position.set((box.min.x + box.max.x) * scale / 2,-box.min.y * scale,
    (box.min.z + box.max.z) * scale / 2);
  return scale;
}

export class SedanRig {
  readonly root = new THREE.Group();
  readonly eye = new THREE.Vector3();
  readonly detail: VehicleDetail;
  private readonly wheels: THREE.Object3D[];
  private readonly calipers: (THREE.Object3D | undefined)[];
  private readonly steeringWheel: THREE.Object3D;
  private readonly steeringWheelRestPos = new THREE.Vector3();
  readonly driverHands: CockpitDriverHands;
  private lastWheelAngle = 0;
  private braking = false;
  private readonly lamps: THREE.MeshStandardMaterial[] = [];
  private readonly windows: THREE.Mesh[] = [];
  private readonly mirror: THREE.Mesh | undefined;
  private readonly exteriorMirror?: THREE.Material;
  private readonly illuminated: THREE.Material;
  private readonly screens: THREE.Mesh;
  private readonly dimmed: THREE.Material;
  private readonly restingHub: number;

  constructor(template: THREE.Object3D, car: THREE.Group, damage: BodyDamage,
    displays: SedanDisplays, plate: THREE.Texture, private readonly light: RoadLight,
    detail: VehicleDetail = 'standard') {
    this.detail = detail;
    const model = template.clone();
    this.wheels = sedanWheels(model);
    this.calipers = wheelNames.map(id=>model.getObjectByName(id.replace('Wheel_','BrakePad_')));
    this.steeringWheel = model.getObjectByName('Steering_Wheel')!;
    if (!this.steeringWheel) throw new Error('Missing steering wheel');
    this.steeringWheelRestPos.copy(this.steeringWheel.position);
    // 新主车以米为单位、原点在车身中央。不要把突出保险杠的牌照和车标计入轴距。
    model.rotation.y = Math.PI;
    this.restingHub = this.wheels[0]!.position.y;
    this.root.add(model);
    this.root.position.y = -groundOffset;
    this.eye.set(0.365,1.21,-0.155).applyQuaternion(model.quaternion)
      .add(model.position).add(this.root.position);

    let mirror: THREE.Mesh | undefined;
    let screens: THREE.Mesh | undefined;
    model.traverse(node => {
      if (!(node instanceof THREE.Mesh) || !(node.material instanceof THREE.MeshStandardMaterial)) return;
      const name = node.material.name;
      const mat = node.material.clone();
      node.material = mat;
      node.receiveShadow = true;
      // 胎面和胎壁决定投影轮廓。内部辐条与刹车盘仅保留主视图的全精度几何。
      node.castShadow = ['Coachwork','Moulding','Rim'].includes(name);
      switch (name) {
        case 'Trim':
        case 'Skin':
        case 'Upholstery':
          node.material = cabinFinish(light,mat.color,mat.map);
          node.material.name = name;
          node.material.side = mat.side;
          node.material.vertexColors = mat.vertexColors;
          break;
        case 'Coachwork':
          // 保留 GLB 的原厂白漆，改色和警用贴花由车损材质统一叠加。
          mat.roughness = .215;
          mat.metalness = .34;
          mat.envMapIntensity = 1.05;
          if (mat instanceof THREE.MeshPhysicalMaterial) {
            mat.clearcoat = 0.96;
            mat.clearcoatRoughness = 0.075;
          }
          break;
        case 'Glass':
          mat.opacity = 0.43;
          mat.depthWrite = false;
          mat.roughness = 0.105;
          mat.metalness = 0.18;
          mat.color.setHex(0x182e38);
          mat.envMapIntensity = 1.35;
          if (mat instanceof THREE.MeshPhysicalMaterial) mat.transmission = 0;
          mat.side = THREE.FrontSide;
          this.windows.push(node);
          break;
        case 'Projector':
        case 'Reverse':
          mat.emissive.setHex(name === 'Projector' ? 0xffe4b5 : 0xe1f6ff);
          mat.emissiveIntensity = 0;
          mat.toneMapped = false;
          break;
        case 'Lens':
          mat.opacity = 0.075;
          mat.depthWrite = false;
          break;
        case 'LED_Red':
        case 'Stop_lamp':
          // 灯壳关闭时也应保留 GLB 烘焙的红色反光面。
          mat.emissive.setHex(0xff0905);
          mat.toneMapped = false;
          break;
        case 'Plate':
          mat.map = plate;
          mat.color.setHex(0xffffff);
          mat.roughness = 0.34;
          break;
        case 'Screens':
          screens = node;
          break;
        case 'Mirror':
          mirror = node;
          break;
      }
    });
    if (!screens) throw new Error('Missing sedan instruments');
    this.screens = screens;
    this.illuminated = displays.material;
    this.dimmed = new THREE.MeshBasicMaterial({map:displays.material.map,color:0x434d50,toneMapped:false});
    this.screens.material = this.dimmed;
    this.mirror = mirror;
    car.add(this.root);
    damage.bind(this.root,car);
    // 挂在车损绑定之后，避免车身凹陷着色器作用到驾驶舱奶蛙双手上。
    this.driverHands = new CockpitDriverHands({
      rimRadius: 0.178,
      tubeRadius: 0.019,
      rimOffsetZ: -0.01,
    });
    const wheelPitch = new THREE.Euler().setFromQuaternion(this.steeringWheel.quaternion, 'XYZ').x;
    this.driverHands.root.position.copy(this.steeringWheel.position);
    this.driverHands.root.rotation.set(-wheelPitch, Math.PI, 0, 'YXZ');
    this.driverHands.root.visible = false;
    (this.steeringWheel.parent ?? model).add(this.driverHands.root);
    this.exteriorMirror = mirror?.material as THREE.Material | undefined;
    // 车损绑定会隔离各零件的材质。之后再取引用，确保回放、降档和展台仍控制同一组灯。
    this.root.traverse(node => {
      if (node instanceof THREE.Mesh && node.material instanceof THREE.MeshStandardMaterial &&
        ['LED_Red','Stop_lamp','Projector','Reverse'].includes(node.material.name)) this.lamps.push(node.material);
    });
  }

  setInside(inside: boolean, mirrorFeed?: THREE.Material): void {
    for (const mesh of this.windows) mesh.visible = !inside;
    this.driverHands.root.visible = inside;
    if (inside) this.driverHands.setWheelAngle(this.lastWheelAngle);
    this.screens.material = inside ? this.illuminated : this.dimmed;
    if (this.mirror && this.exteriorMirror) {
      this.mirror.material = inside && mirrorFeed ? mirrorFeed : this.exteriorMirror;
    }
  }

  updateHorn(pressed: boolean, dt: number, reducedMotion = false): void {
    this.driverHands.updateHorn(pressed, dt, reducedMotion);
    const recoil = this.driverHands.wheelRecoil;
    // 手掌砸中中央喇叭时，方向盘沿转向柱微幅下沉震动一下
    this.steeringWheel.position.set(
      this.steeringWheelRestPos.x,
      this.steeringWheelRestPos.y - recoil * 0.004,
      this.steeringWheelRestPos.z + recoil * 0.008,
    );
  }

  update(prev: VehiclePose, curr: VehiclePose, alpha: number): void {
    const lerp = THREE.MathUtils.lerp;
    for (let i = 0; i < this.wheels.length; i++) {
      const to = curr.wheels[i];
      if (!to) continue;
      const from = prev.wheels[i] ?? to;
      const wheel = this.wheels[i]!;
      const height = lerp(from.localPosition.y,to.localPosition.y,alpha);
      // 将物理轮胎下沿投影到 1 cm 高的渲染路面，保留 GLB 自身轮径、轮距。
      wheel.position.y = this.restingHub + height + groundOffset + 0.01 - wheelRadius;
      rollWheel(wheel,i,lerp(from.rotation,to.rotation,alpha),lerp(from.steering,to.steering,alpha),this.calipers[i]);
    }
    this.lastWheelAngle = wheelAngle(lerp(prev.steerAngle,curr.steerAngle,alpha));
    this.steeringWheel.rotation.z = -this.lastWheelAngle;
    if (this.driverHands.root.visible) this.driverHands.setWheelAngle(this.lastWheelAngle);
    this.braking = curr.braking;
    for (const mat of this.lamps) {
      if (mat.name === 'Reverse') mat.emissiveIntensity = curr.reversing ? 3 : 0;
    }
  }

  setLights(): void {
    const running = Math.max(this.light.night.value,this.light.cover.value,.47*this.light.dusk.value);
    for (const mat of this.lamps) {
      switch (mat.name) {
        case 'Stop_lamp': mat.emissiveIntensity = this.braking ? 8 : 0; break;
        case 'Projector': mat.emissiveIntensity = 3.8*running; break;
        case 'Reverse': break;
        default: mat.emissiveIntensity = this.braking ? 5.2 : .41+1.1*running;
      }
    }
  }

  /** 释放轿车克隆材质与可选几何体，保留共享仪表、车牌和后视镜材质。 */
  dispose(disposeGeometries = false, sharedMirrorFeed?: THREE.Material): void {
    this.root.removeFromParent();
    this.driverHands.dispose();
    this.setInside(false);
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>([this.dimmed]);
    this.root.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return;
      if (disposeGeometries && o.geometry) geometries.add(o.geometry);
      const list = Array.isArray(o.material) ? o.material : [o.material];
      for (const mat of list) {
        if (mat && mat !== this.illuminated && mat !== sharedMirrorFeed) materials.add(mat);
      }
    });
    for (const mat of materials) mat.dispose();
    for (const geo of geometries) {
      releaseDoorGeometry(geo);
      geo.dispose();
    }
  }
}
