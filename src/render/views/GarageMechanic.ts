import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import type { GLTFAsset } from '@xviewer.js/core';
import { finishes, vehicleAssets, type GaragePreview } from '../../app/Garage';
import { jobProgress } from '../../app/VehicleCare';
import { laughPose, pokeFrog, pokeInterval, type FrogPoke } from '../../app/FrogPoke';
import type { VehicleSpec } from '../../core/types';
import { doorDuration } from './GarageDoor';
import { GarageTools } from './GarageTools';
import { MilkFrogMesh } from './MilkFrogMesh';

const clipNames = { paint:'Spray', wash:'Wash', repair:'Wrench' };
const smooth = THREE.MathUtils.smoothstep;

function shadow() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  const gradient = ctx.createRadialGradient(64,64,4,64,64,64);
  gradient.addColorStop(0,'#070c14da');
  gradient.addColorStop(.44,'#070c1480');
  gradient.addColorStop(1,'#070c1400');
  ctx.fillStyle = gradient;
  ctx.fillRect(0,0,128,128);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.38,1.04),
    new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(c),transparent:true,depthWrite:false}));
  mesh.rotation.x = -Math.PI/2;
  return mesh;
}

/** 展台单独挂载蒙皮角色，不克隆到驾驶车辆、结算图或战绩海报。 */
export class GarageMechanic extends THREE.Group {
  private readonly actor: THREE.Group;
  private readonly mixer: THREE.AnimationMixer;
  private readonly clips = new Map<string, THREE.AnimationAction>();
  private action?: THREE.AnimationAction;
  private readonly hand?: THREE.Object3D;
  private readonly chest?: THREE.Object3D;
  private readonly head?: THREE.Object3D;
  private readonly jaw?: THREE.Object3D;
  private poke?: FrogPoke;
  private readonly sphere = new THREE.Sphere();
  private readonly palm = new THREE.Vector3();
  private readonly tools = new GarageTools();
  private readonly shade = shadow();
  private readonly seat = new THREE.Vector3(-.4,.37,-.22);
  private seatedScale = .37;

  constructor(asset?: GLTFAsset) {
    super();
    this.name = 'GarageMechanic';
    this.actor = asset ? clone(asset.scene) as THREE.Group : new MilkFrogMesh();
    this.hand = this.actor.getObjectByName('Palm_L');
    this.chest = this.actor.getObjectByName('Chest');
    this.head = this.actor.getObjectByName('Head');
    this.jaw = this.actor.getObjectByName('Jaw');
    this.mixer = new THREE.AnimationMixer(this.actor);
    for (const clip of asset?.animations ?? []) {
      const action = this.mixer.clipAction(clip);
      action.paused = true;
      this.clips.set(clip.name,action);
    }
    this.add(this.actor,this.shade,this.tools);
  }

  leaveSeat(driver: THREE.Object3D): void {
    driver.visible = false;
    driver.getWorldPosition(this.seat);
    this.seatedScale = driver.scale.x;
  }

  tickle(side: number): FrogPoke {
    this.poke = pokeFrog(this.poke,performance.now(),side);
    return this.poke;
  }

  reset(): void {
    this.poke = undefined;
    this.visible = false;
  }

  /** 头部跟随骨骼，腹部、手和脚用局部球体拾取，避开阴影、道具和整车网格。 */
  hit(ray: THREE.Ray, padding: number): boolean {
    const sphere = this.sphere;
    const test = (node: THREE.Object3D, x: number, y: number, z: number, radius: number) => {
      sphere.center.set(x,y,z).applyMatrix4(node.matrixWorld);
      sphere.radius = radius*this.actor.scale.x + padding;
      return ray.intersectsSphere(sphere);
    };
    return test(this.actor,0,1.11,0,.64)
      || test(this.actor,0,1.65,0,.46)
      || (this.head ? test(this.head,0,-.07,.26,.32) : test(this.actor,0,2.12,0,.32))
      || test(this.actor,-.26,.31,.06,.26) || test(this.actor,.26,.31,.06,.26);
  }

  get center(): THREE.Vector3 {
    return this.actor.position;
  }

  update(preview: GaragePreview, spec: VehicleSpec, now: number, age: number, reduced: boolean,
    movement?: 'Board' | 'Exit', mood: 'neutral' | 'dirty' | 'damaged' | 'pristine' = 'neutral'): void {
    const { job, vehicle, finish, frogPose } = preview;
    const { width } = spec.chassisSize;
    const scale = vehicle === 'heavy-truck' ? 1.35 : vehicle === 'v800' ? 1.12 : vehicle === 'macaron' ? .83 : 1;
    const poseActive = typeof frogPose === 'number' && !job && !movement;
    if (poseActive && frogPose === 5) {
      this.visible = false;
      return;
    }
    const step = reduced || job || movement || poseActive ? 1 : THREE.MathUtils.clamp(age/.875,0,1);
    const progress = job ? reduced ? .43 : jobProgress(job,now) : 0;
    const work = job ? smooth(progress,0,.17)*(1-smooth(progress,.84,1)) : 0;
    if (job || movement) this.poke = undefined;
    const laugh = laughPose(this.poke,now,reduced);
    if (this.poke && !laugh && now-this.poke.hit > pokeInterval) this.poke = undefined;
    const poseClip = poseActive
      ? (frogPose === 1 ? 'Laugh' : frogPose === 3 ? 'Wrench' : frogPose === 4 ? 'Wash' : 'Idle')
      : undefined;
    const action = this.clips.get(job ? clipNames[job.kind] :
      movement ?? poseClip ?? (laugh ? 'Laugh' : step < 1 ? 'Step' : 'Idle'));
    const landingTime = vehicle === 'heavy-truck' ? 1.08 : .93;
    if (action !== this.action) {
      this.action?.stop();
      this.action = action;
      if (action) {
        action.play();
        action.paused = true;
      }
    }
    if (action) {
      const duration = action.getClip().duration;
      // Exit 的第 22 帧双脚触地。高踏板车型延长腾空段，保留落地的屈身缓冲。
      const exitFrame = age < .5 ? age*24 : age < landingTime ? 12+10*(age-.5)/(landingTime-.5) :
        22+14*(age-landingTime)/(1.5-landingTime);
      action.time = job ? progress*duration : movement === 'Exit' ? exitFrame/24 :
        movement === 'Board' ? age : poseActive ? (frogPose === 1 ? duration * .52 : frogPose === 3 || frogPose === 4 ? duration * .45 : 0) :
        laugh ? laugh.frame/24 :
        step < 1 ? step*duration : reduced ? 0 : Math.max(0,age-1.5)%duration;
      this.mixer.update(0);
    }
    const repair = job?.kind === 'repair';
    const x = -width/2 - scale*(.51 + .62*smooth(step,0,1) - work*(repair ? .5 : -.08));
    const z = vehicle === 'heavy-truck' ? -1.3 : vehicle === 'v800' ? .14 : .46;
    // 转身迈近或退回时提脚，脚底落稳后再开工。
    const pivot = Math.sin(Math.PI*work);
    const t = now * 0.0024;
    let reactY = 0, reactYaw = 0, reactPitch = 0, reactRoll = 0;
    if (!job && !movement && !laugh && step >= 1) {
      if (poseActive && frogPose === 2) {
        // 臭美叉腰转向车身照镜子
        reactYaw = -0.62;
        reactPitch = -0.06;
      } else if (!poseActive && !reduced) {
        if (mood === 'dirty') {
          // 车身较脏时后仰轻轻摇头
          reactPitch = -0.14;
          reactRoll = Math.sin(t * 2.2) * 0.08;
        } else if (mood === 'damaged') {
          // 重损时低头心疼微微晃肩
          reactPitch = 0.16;
          reactRoll = Math.sin(t * 1.4) * 0.05;
        } else if (mood === 'pristine') {
          // 刚洗净无损时愉快轻弹并侧目欣赏车身
          reactY = Math.abs(Math.sin(t * 1.6)) * 0.025 * scale;
          reactYaw = -0.28 + Math.sin(t * 0.9) * 0.12;
        }
      }
    }
    this.actor.position.set(x, .058*scale*pivot + reactY, z - .57*(1-step));
    this.actor.scale.setScalar(.605*scale);
    this.actor.rotation.set(reactPitch, 3.60 + .35*(1-step) - work*(repair ? 1.48 : 1.36) + reactYaw, reactRoll, 'YXZ');
    if (movement === 'Board') {
      const truck = vehicle === 'heavy-truck';
      const approach = smooth(age,.21,1.14);
      const turn = smooth(age,.02,.38)*(1-smooth(age,.77,1.23));
      const leap = smooth(age,.36,truck ? .93 : .8);
      const sill = truck ? 1.69 : vehicle === 'v800' ? .64 : .46;
      const height = leap*THREE.MathUtils.lerp(sill,this.seat.y,smooth(age,.85,1.29));
      this.actor.position.set(THREE.MathUtils.lerp(x,this.seat.x,approach),height,
        THREE.MathUtils.lerp(z,this.seat.z,smooth(age,.14,.97)));
      this.actor.rotation.y = THREE.MathUtils.lerp(3.6,Math.PI,approach)-1.42*turn;
      this.actor.scale.setScalar(THREE.MathUtils.lerp(.605*scale,this.seatedScale,smooth(age,.4,.99)));
    } else if (movement === 'Exit') {
      const truck = vehicle === 'heavy-truck';
      const travel = smooth(age,.15,landingTime+.09);
      const landing = THREE.MathUtils.clamp((age-.56)/(landingTime-.56),0,1);
      const sill = truck ? 1.61 : vehicle === 'v800' ? .55 : .37;
      const lift = THREE.MathUtils.lerp(this.seat.y,sill,smooth(age,0,.42))*(1-landing*landing);
      const turn = smooth(age,.04,.41)*(1-smooth(age,.69,1.22));
      const edge = this.seat.z - (truck ? .27 : vehicle === 'sedan-v1' ? .12 : .03)*smooth(age,.1,.42);
      this.actor.position.set(THREE.MathUtils.lerp(this.seat.x,-width/2-1.13*scale,travel),lift,
        THREE.MathUtils.lerp(edge,z,smooth(age,.56,landingTime+.09)));
      this.actor.rotation.y = THREE.MathUtils.lerp(Math.PI,3.6,travel)+1.32*turn;
      this.actor.rotation.x = -.085*turn;
      this.actor.scale.setScalar(THREE.MathUtils.lerp(this.seatedScale,.605*scale,smooth(age,.62,landingTime+.12)));
    } else if (laugh) {
      // 收腹时横向撑开，脚不离地。侧摆在胸骨发力，弯腰和捧腹由 Blender 驱动。
      const widen = 1/Math.sqrt(laugh.squash);
      this.actor.scale.multiplyScalar(widen);
      this.actor.scale.y *= laugh.squash/widen;
      if (this.chest && this.jaw) {
        this.chest.rotation.y = laugh.sway;
        this.jaw.scale.z = laugh.jaw;
      } else {
        this.actor.rotation.z = laugh.sway;
        this.actor.rotation.x = .025* Math.max(0,laugh.frame-12);
      }
      this.actor.rotation.x += laugh.lean;
    }
    this.shade.position.set(this.actor.position.x,.009,this.actor.position.z-.06);
    const shadowAge = movement === 'Board' ? doorDuration-age : age;
    this.shade.scale.setScalar(scale*(movement ? smooth(shadowAge,.36,1.1) : 1));
    const poseTool = poseActive && (frogPose === 3 || frogPose === 4) ? (frogPose === 3 ? 'repair' : 'wash') : undefined;
    this.tools.visible = !!job || !!poseTool;
    if (!job && !poseTool) return;
    // 夹持点在掌心偏指根，不能用屏幕坐标，否则转动镜头时喷嘴会脱手。
    if (this.hand) {
      this.palm.set(-.057,-.012,.018);
      this.hand.localToWorld(this.palm);
    } else {
      this.palm.set(.29,1.22+.31*work,.76);
      this.actor.localToWorld(this.palm);
    }
    const color = finishes[finish] || (finish === 'police' ? '#2869d5' : vehicleAssets[vehicle].original.body);
    this.tools.update(job?.kind ?? poseTool!, job ? progress : 0.45, this.palm, width, z, color, scale, reduced || !job);
  }
}
