import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import type { Result } from '../../core/model';
import {
  garageModel, vehicleAssets,
  type GarageInspection, type GarageLightPreset, type GarageModel, type GaragePanel, type GaragePreview, type RimStyle,
} from '../../app/Garage';
import type { QualityTier } from '../../app/UIStore';
import type { GarageCue } from '../../app/VehicleCare';
import { GarageBlend, arrivalTime, garageMotion } from './GarageMotion';
import { garageBay, type MemoryWallInfo } from './GarageBay';
import { GARAGE_LIGHT_PALETTES, studioLights } from './GarageLights';
import { GarageEnv } from './GarageEnv';
import { GaragePost } from './GaragePost';
import { GarageMechanic } from './GarageMechanic';
import { doorDuration, GaragePanelRig, openDriverDoor } from './GarageDoor';
import { bonnets, jambs, panelHotspots, passengerDoor, rearJambs, trunks } from './GaragePanelDetails';
import type { CarView } from './CarView';
import { rideHeight } from './vehicles/PlayerBody';
import { SU7_AERO_NODES } from './vehicles/Su7Spoiler';

const defaultElevation = THREE.MathUtils.degToRad(23);
const garageElevation = THREE.MathUtils.degToRad(3.2);
const defaultAngle = Math.PI - .91;
const up = new THREE.Vector3(0,1,0);
const { lerp, smoothstep } = THREE.MathUtils;
const turn = (from: number, to: number, t: number) =>
  from + Math.atan2(Math.sin(to-from), Math.cos(to-from))*t;

const anchors = {
  front: [0,0.05,-2.04], left: [-0.89,0.02,0], right: [0.89,0.02,0], rear: [0,0.08,2.01],
} as const;

function createWheelShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 6, 64, 64, 62);
  grad.addColorStop(0, 'rgba(2, 6, 11, 0.86)');
  grad.addColorStop(0.42, 'rgba(4, 10, 16, 0.52)');
  grad.addColorStop(0.76, 'rgba(4, 10, 16, 0.14)');
  grad.addColorStop(1, 'rgba(4, 10, 16, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 与驾驶场景共享 WebGL 上下文、几何和损伤材质，相机绕固定车辆运行。 */
export class Showroom {
  private readonly scene = new THREE.Scene();
  private readonly lights = studioLights(this.scene);
  private readonly env = new GarageEnv();
  private readonly post = new GaragePost();
  private readonly wheelShadowGeo = new THREE.PlaneGeometry(1, 1);
  private readonly wheelShadowMat = new THREE.MeshBasicMaterial({
    map: createWheelShadowTexture(),
    transparent: true,
    depthWrite: false,
    opacity: 0.92,
  });
  private lighting: GarageLightPreset = 'studio';
  private qualityTier: QualityTier = 'Q2';
  private lastRim?: RimStyle;
  private rimSwapStart = -1000;
  private bay?: ReturnType<typeof garageBay>;
  private mechanic?: GarageMechanic;
  private driver?: THREE.Object3D;
  private readonly wheels: {hub:THREE.Object3D; radius:number; pitch:number; sign:number}[] = [];
  private readonly aero: {source:THREE.Object3D; copy:THREE.Object3D}[] = [];
  private readonly blend = new GarageBlend();
  private readonly raycaster = new THREE.Raycaster();
  private readonly bounds = new THREE.Box3();
  private readonly cursor = new THREE.Vector2();
  private readonly poke = document.getElementById('garage-poke') as HTMLButtonElement;
  private readonly dialog = document.getElementById('garage')!;
  private readonly homePicker = document.getElementById('vehicle-picker')!;
  private readonly homeActions = document.querySelector<HTMLElement>('#home .drive-actions')!;
  private readonly homeNav = document.querySelector<HTMLElement>('#home .home-nav')!;
  private lobbyVehicle?:CarView['spec']['id'];
  private orbitStart = 0;
  private readonly review = document.getElementById('result-overlay')!;
  private motion?: { leaving:boolean; start:number };
  private stepPending = false;
  private covering = false;
  private idle?: GaragePreview;
  private ready = false;
  private readonly inverse = new THREE.Quaternion();
  private readonly view = new THREE.Quaternion();
  private door?: ReturnType<typeof openDriverDoor>;
  private panelRig?: GaragePanelRig;
  private cabinBlend = 0;
  private cabinTarget: 'none' | 'cabin' | 'cabin_rear' = 'none';
  private lastCabinMode: 'cabin' | 'cabin_rear' = 'cabin';
  private cabinMounted = false;
  private cabinFrame = 0;
  private readonly hotspotLayer = document.getElementById('garage-hotspots');
  private readonly hotspotEls = new Map<string, HTMLButtonElement>();
  private hotspotVehicle?: GarageModel;
  private readonly camera = new THREE.PerspectiveCamera(30,1,0.1,32);
  private readonly slot = document.getElementById('showroom')!;
  private readonly subject = document.getElementById('result-frame')!;
  private readonly stage = document.getElementById('garage-stage')!;
  private preview?: GaragePreview;
  private last?: Result;
  private zoom = 1;
  private elevation = defaultElevation;
  private entrance = 0;
  private readonly reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private readonly lamps: {material: THREE.MeshStandardMaterial; kind: 'front' | 'tail' | 'koi'; intensity: number}[] = [];
  private model?: THREE.Group;
  private mountedRevision = -1;
  private angle = 0;
  private readonly point = new THREE.Vector3();
  private readonly normal = new THREE.Vector3();

  constructor(private readonly cue: (kind?: GarageCue) => void) {
    this.controls(this.stage);
    this.controls(this.slot);
    this.slot.addEventListener('showroom-rotate', e => {
      const delta = (e as CustomEvent<number>).detail;
      if (Number.isFinite(delta)) this.angle += delta;
    });
    document.getElementById('garage-reset')!.onclick = () => this.resetCamera();
    document.getElementById('garage-plus')!.onclick = () => this.zoomBy(.2);
    document.getElementById('garage-minus')!.onclick = () => this.zoomBy(-.2);
    this.poke.onclick = () => this.tickle(0);
  }

  private tickle(side: number): void {
    if (this.ready && this.mechanic) this.cue(this.mechanic.tickle(side));
  }

  private hit(slot: HTMLElement, e: PointerEvent): number | undefined {
    if (!this.ready || !this.mechanic || slot !== (this.preview ? this.stage : this.slot)) return;
    const rect = slot.getBoundingClientRect();
    this.cursor.set((e.clientX-rect.left)*2/rect.width-1, 1-(e.clientY-rect.top)*2/rect.height);
    this.raycaster.setFromCamera(this.cursor,this.camera);
    const { ray } = this.raycaster;
    const center = this.mechanic.center;
    const distance = ray.origin.distanceTo(center);
    const pixel = 2*distance/(rect.height*this.camera.projectionMatrix.elements[5]);
    if (!this.mechanic.hit(ray,Math.min(.15,pixel*(e.pointerType === 'touch' ? 10 : 3)))) return;
    // 从副驾一侧看过去时不穿透车身。
    if (ray.intersectBox(this.bounds,this.point) && this.point.distanceTo(ray.origin) < distance-.5) return;
    this.point.copy(center).project(this.camera);
    return this.cursor.x - this.point.x;
  }

  private resetCamera(): void {
    const d = this.last?.damage;
    this.angle = d ? (d.left >= d.right ? 1 : -1) * (d.rear > d.front ? .89 : Math.PI - .89) : defaultAngle;
    this.zoom = 1;
    this.elevation = this.last ? defaultElevation : garageElevation;
    switch (this.preview?.inspect) {
      case 'cabin': this.angle = -.16; this.elevation = -.25; break;
      case 'cabin_rear': this.angle = -.45; this.elevation = -.14; break;
      case 'wheels': this.angle = 1.88; this.elevation = .18; break;
      case 'door': this.angle = 1.06; this.elevation = .26; break;
      case 'door_r': this.angle = -1.06; this.elevation = .26; break;
      case 'door_rl': this.angle = 1.18; this.elevation = .24; break;
      case 'door_rr': this.angle = -1.18; this.elevation = .24; break;
      case 'slider': this.angle = -1.89; this.elevation = .23; break;
      case 'slider_l': this.angle = 1.89; this.elevation = .23; break;
      case 'hood': this.angle = 2.78; this.elevation = .58; break;
      case 'trunk': this.angle = .32; this.elevation = .34; break;
      case 'bed': this.angle = 1.86; this.elevation = .24; break;
      case 'plate_front': this.angle = Math.PI - .18; this.elevation = .08; break;
      case 'plate_rear': this.angle = .18; this.elevation = .12; break;
    }
  }

  private isCabinView(view?: GarageInspection): boolean {
    return view === 'cabin' || view === 'cabin_rear';
  }

  private rotate(yaw:number, pitch=0): void {
    const clamp = THREE.MathUtils.clamp;
    if (this.isCabinView(this.preview?.inspect)) {
      this.angle = clamp(this.angle+yaw,-2.28,2.28);
      this.elevation = clamp(this.elevation+pitch,-.84,.54);
    } else {
      this.angle += yaw;
      this.elevation = clamp(this.elevation+pitch,.012,1.14);
    }
  }

  private zoomBy(delta: number): void {
    this.zoom = THREE.MathUtils.clamp(this.zoom + delta,.75,this.isCabinView(this.preview?.inspect) ? 1.95 : 2.35);
  }

  private hitWall(slot: HTMLElement, e: PointerEvent): boolean {
    if (!this.bay || slot !== this.stage || !this.preview || this.isCabinView(this.preview.inspect)) return false;
    const rect = slot.getBoundingClientRect();
    this.cursor.set((e.clientX - rect.left) * 2 / rect.width - 1, 1 - (e.clientY - rect.top) * 2 / rect.height);
    this.raycaster.setFromCamera(this.cursor, this.camera);
    return this.raycaster.intersectObject(this.bay.memoryWallMesh, false).length > 0;
  }

  private controls(slot: HTMLElement): void {
    slot.addEventListener('garage-poke',() => this.tickle(0));
    const pointers = new Map<number, THREE.Vector2>();
    let tap: {id:number; time:number; side?:number; wall?:boolean} | undefined;
    const distance = () => {
      const [a,b] = pointers.values();
      return a && b ? a.distanceTo(b) : 0;
    };
    slot.addEventListener('pointerdown', e => {
      if ((e.target as Element).closest('button')) return;
      slot.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId,new THREE.Vector2(e.clientX,e.clientY));
      const side = e.button === 0 && pointers.size === 1 ? this.hit(slot,e) : undefined;
      const wall = side === undefined && e.button === 0 && pointers.size === 1 && this.hitWall(slot, e);
      tap = side !== undefined ? {id:e.pointerId,time:e.timeStamp,side} : wall ? {id:e.pointerId,time:e.timeStamp,wall:true} : undefined;
    });
    slot.addEventListener('pointermove', e => {
      const p = pointers.get(e.pointerId);
      if (!p) {
        if (e.pointerType === 'mouse') {
          slot.style.cursor = (this.hit(slot,e) !== undefined || this.hitWall(slot,e)) ? 'pointer' : '';
        }
        return;
      }
      if (tap && Math.hypot(e.clientX-p.x,e.clientY-p.y) < 7) return;
      tap = undefined;
      slot.style.cursor = '';
      const before = distance();
      if (pointers.size === 1) {
        const cabin = this.isCabinView(this.preview?.inspect);
        this.rotate((e.clientX-p.x)*(cabin ? .005 : .011),(e.clientY-p.y)*.004);
      }
      p.set(e.clientX,e.clientY);
      if (before > 0 && slot === this.stage) this.zoomBy((distance()-before)*.006);
    });
    const release = (e: PointerEvent) => {
      if (tap?.id === e.pointerId) tap = undefined;
      pointers.delete(e.pointerId);
    };
    slot.addEventListener('pointerup',e => {
      const p = pointers.get(e.pointerId);
      if (tap?.id === e.pointerId && e.timeStamp-tap.time < 600 && p &&
        Math.hypot(e.clientX-p.x,e.clientY-p.y)<7) {
        if (tap.wall) this.dialog.dispatchEvent(new Event('garage-memory-wall'));
        else if (tap.side !== undefined) this.tickle(tap.side);
      }
      release(e);
    });
    slot.addEventListener('pointercancel',release);
    slot.addEventListener('lostpointercapture',release);
    slot.addEventListener('pointerleave',() => { slot.style.cursor = ''; });
    // 车库整备支持细看漆面。结算时只旋转展车，滚动留给成绩详情。
    if (slot === this.stage) slot.addEventListener('wheel', e => {
      e.preventDefault();
      this.zoomBy(-e.deltaY*.001);
    },{passive:false});
    slot.addEventListener('keydown', e => {
      if (e.target !== slot) return;
      if (e.key === 'Enter' || e.key === ' ') {
        if (!e.repeat) this.tickle(0);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        const yaw = e.key === 'ArrowLeft' ? -.16 : .16;
        this.rotate(this.isCabinView(this.preview?.inspect) ? -yaw : yaw);
      }
      else if (slot === this.stage && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        const delta = e.key === 'ArrowUp' ? .12 : -.12;
        if (this.isCabinView(this.preview?.inspect)) this.rotate(0,delta);
        else this.zoomBy(delta);
      }
      else if (slot === this.stage && (e.key === '+' || e.key === '=' || e.key === '-')) this.zoomBy(e.key === '-' ? -.12 : .12);
      else if (e.key === 'Home') this.resetCamera();
      else return;
      e.preventDefault();
    });
    slot.addEventListener('garage-camera',e => {
      const [x,y] = (e as CustomEvent<[number,number]>).detail;
      if (this.isCabinView(this.preview?.inspect)) this.rotate(-x,y);
      else {
        this.rotate(x);
        this.zoomBy(y);
      }
    });
  }

  /** 展台光源数量与行驶场景不同。预编译时不绘制，导出的多重采样缓冲仍只在保存时分配。 */
  prepare(renderer: THREE.WebGLRenderer, car: CarView, environment: THREE.Texture | null): void {
    this.scene.environment = environment;
    renderer.compile(this.scene,this.camera);
    car.prepareBodies(renderer,this.camera,this.scene);
    const target = new THREE.WebGLRenderTarget(1,1,{colorSpace:THREE.SRGBColorSpace,depthBuffer:false});
    const previous = renderer.getRenderTarget();
    try {
      renderer.setRenderTarget(target);
      car.prepareBodies(renderer,this.camera,this.scene);
    } finally {
      renderer.setRenderTarget(previous);
      target.dispose();
    }
  }

  /** 仅在保存时离屏重绘。独立的高清缓冲避免默认画布被浏览器清空或受手机分辨率限制。 */
  capture(renderer: THREE.WebGLRenderer, car: CarView, result?: Result | 'thumbnail'): HTMLCanvasElement {
    const photo = !result;
    if (!this.model || this.lobbyVehicle || this.mountedRevision!==car.modelRevision ||
        (photo || result === 'thumbnail' ? !this.preview || this.motion : this.last !== result) ||
        renderer.getContext().isContextLost()) {
      throw Error('Showroom is not ready');
    }
    const aspect = this.camera.aspect;
    const width = photo ? Math.round(1920 * Math.min(aspect,1)) : 1080;
    const height = photo ? Math.round(1920 / Math.max(aspect,1)) : 720;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw Error('Canvas unavailable');
    const target = new THREE.WebGLRenderTarget(width, height, {
      colorSpace: THREE.SRGBColorSpace, samples: Math.min(4, renderer.capabilities.maxSamples),
    });
    const previous = renderer.getRenderTarget();
    const clear = renderer.getClearColor(new THREE.Color());
    const alpha = renderer.getClearAlpha();
    const camera = this.camera.clone();
    if (!photo) this.frame(camera, car, width / height);
    const bytes = new Uint8Array(width * height * 4);
    const z = this.model.position.z;
    const mechanicVisible = this.mechanic?.visible;
    const seated = this.driver?.visible;
    const wheelShadow = this.model.getObjectByName('GarageWheelShadow');
    const wheelShadowVis = wheelShadow?.visible;
    const preset = this.lighting;
    const clearHex = GARAGE_LIGHT_PALETTES[preset].clearColor;
    try {
      if (!photo) {
        this.model.position.z = 0;
        this.door?.update(0);
        if (this.driver) this.driver.visible = true;
        if (this.mechanic) this.mechanic.visible = false;
        if (this.bay) this.bay.visible = false;
        if (wheelShadow) wheelShadow.visible = false;
      }
      renderer.setRenderTarget(target);
      renderer.setClearColor(photo ? clearHex : 0, photo ? 1 : 0);
      renderer.clear();
      if (photo) this.draw(renderer, car, null, false, width, height, false);
      else renderer.render(this.scene, camera);
      renderer.readRenderTargetPixels(target, 0, 0, width, height, bytes);
    } finally {
      this.model.position.z = z;
      if (this.driver) this.driver.visible = !!seated;
      if (this.mechanic) this.mechanic.visible = !!mechanicVisible;
      if (this.bay && !photo) this.bay.visible = true;
      if (wheelShadow && !photo) wheelShadow.visible = !!wheelShadowVis;
      renderer.setRenderTarget(previous);
      renderer.setClearColor(clear, alpha);
      target.dispose();
    }
    // WebGL 的首行为底边。按行翻转，留出透明背景供海报合成。
    const pixels = ctx.createImageData(width, height);
    const stride = width * 4;
    for (let row = 0; row < height; row++) {
      const at = row * stride;
      pixels.data.set(bytes.subarray(at, at + stride), (height - 1 - row) * stride);
    }
    if (!bytes.some((v, i) => i % 4 === 3 && v > 0)) throw Error('Empty showroom');
    ctx.putImageData(pixels, 0, 0);
    return canvas;
  }

  private frame(camera: THREE.PerspectiveCamera, car: CarView, aspect: number, zoom = 1,
    angle = this.angle, pitch = this.elevation): void {
    const {id,chassisSize} = car.spec;
    const scale = chassisSize.length / 4.4;
    // 整车位从略低于车窗的高度看向展车，保留顶棚与轮胎下方的空间。
    // 抬高镜头时平滑回到原俯视取景。结算和透明战绩卡保持原构图。
    const low = this.last || camera!==this.camera ? 0 : 1-smoothstep(pitch,garageElevation,defaultElevation);
    const focus = (id === 'heavy-truck' ? 1.52 : id === 'v800' ? .96 : .74)+scale*low*.25;
    // 高俯角时给车头车尾留出空间，竖屏通过放宽视野取景，镜头始终位于墙内。
    const extra = Math.max(0,Math.sin(pitch)-Math.sin(defaultElevation));
    const fit = Math.max((id === 'heavy-truck' ? 8.1 : 7.35) + extra*5 + low*.88, 11.65/aspect);
    const ceiling = (4.87-focus/scale)/Math.max(.01,Math.sin(pitch));
    const distance = THREE.MathUtils.clamp(fit*(1-low*.35)/zoom,3.3,Math.min(7.85,ceiling));
    const radius = scale * distance * Math.cos(pitch);
    // 战绩卡用独立的居中机位，不能继承结算页给成绩留出的偏移。
    if (camera.view?.enabled) camera.clearViewOffset();
    camera.aspect = aspect;
    camera.near = .1;
    camera.fov = THREE.MathUtils.radToDeg(2*Math.atan(Math.tan(Math.PI/12)*fit/(distance*zoom)));
    camera.far = 32*scale;
    camera.position.set(-Math.sin(angle)*radius,focus+scale*distance*Math.sin(pitch),Math.cos(angle)*radius);
    camera.lookAt(0, focus, 0);
    camera.updateProjectionMatrix();
  }

  private frameCabin(car: CarView, aspect: number, mode: 'cabin' | 'cabin_rear', blend: number): void {
    const camera = this.camera;
    if (camera.view?.enabled) camera.clearViewOffset();
    camera.aspect = aspect;
    camera.near = .028;
    camera.far = 40;
    const id = garageModel(car.spec.id);
    const seat = mode === 'cabin_rear'
      ? new THREE.Vector3(-.38, 1.38, .44)
      : (() => {
        const eye = car.cockpitEye ?? car.spec.cockpitCameraOffset;
        return new THREE.Vector3(eye.x, eye.y, eye.z).add(this.model!.position);
      })();
    const t = smoothstep(blend, 0, 1);
    if (t >= .999) {
      camera.position.copy(seat);
      camera.rotation.set(this.elevation, this.angle, 0, 'YXZ');
      const fov = 68 + Math.max(0, 1.54 - aspect) * 14;
      camera.fov = Math.min(97, THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(fov * Math.PI / 360) / this.zoom)));
      camera.updateProjectionMatrix();
      return;
    }
    // 丝滑开门进舱/退舱轨迹：从车门外侧平滑穿过门框落座到驾驶位或二排座。
    const j = jambs[id];
    const outside = mode === 'cabin_rear'
      ? new THREE.Vector3(passengerDoor.x + 1.45, 1.32, .38)
      : new THREE.Vector3(j.x - 1.35, (j.sill + j.roof) * .56, (j.front + j.rear) * .56);
    const mid = mode === 'cabin_rear'
      ? new THREE.Vector3(passengerDoor.x + .25, 1.34, .42)
      : new THREE.Vector3(j.x - .18, seat.y + .06, seat.z + .16);
    const p1 = outside.clone().lerp(mid, t);
    const p2 = mid.clone().lerp(seat, t);
    camera.position.copy(p1).lerp(p2, t);
    const lookTarget = mode === 'cabin_rear'
      ? new THREE.Vector3(0, 1.15, -.75)
      : new THREE.Vector3(seat.x + .35 * (1 - t), seat.y - .18, seat.z - 1.6);
    const endQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(this.elevation, this.angle, 0, 'YXZ'));
    camera.lookAt(lookTarget);
    camera.quaternion.slerp(endQuat, smoothstep(t, .45, 1));
    camera.fov = lerp(42, 68 + Math.max(0, 1.54 - aspect) * 14, t);
    camera.updateProjectionMatrix();
  }

  private frameDetail(car:CarView, aspect:number, view:GarageInspection): void {
    const camera = this.camera;
    if (camera.view?.enabled) camera.clearViewOffset();
    camera.aspect = aspect;
    camera.near = .028;
    camera.far = 40;
    if (view === 'cabin' || view === 'cabin_rear') {
      this.frameCabin(car, aspect, view, this.cabinBlend);
      return;
    }
    const id = garageModel(car.spec.id);
    const focus = this.point;
    let span: number;
    if (view === 'wheels') {
      const hub = this.wheels.find(w=>w.hub.name === 'Wheel_FL')?.hub;
      if (hub) hub.getWorldPosition(focus);
      else focus.set(-car.spec.wheelTrackHalf,car.spec.wheelRadius,(car.spec.axleCenterZ ?? 0)-car.spec.wheelBaseHalf);
      span = car.spec.wheelRadius*3.45;
    } else if (view === 'hood' && id !== 'heavy-truck') {
      const {nose,pivot,height} = bonnets[id];
      focus.set(0,height+.233,(nose+pivot)/2);
      span = 2.37;
    } else if (view === 'trunk' && id !== 'heavy-truck') {
      const t = trunks[id];
      focus.set(0, t.tailgate ? 1.24 : t.pivotY + .12, (t.pivotZ + t.tailZ) * .5);
      span = t.tailgate ? 3.25 : 2.55;
    } else if (view === 'slider' || view === 'slider_l') {
      const sign = view === 'slider' ? 1 : -1;
      focus.set(sign * .86, 1.015, .75);
      span = 3.23;
    } else if (view === 'door' || view === 'door_r' || view === 'door_rl' || view === 'door_rr') {
      const isRear = view === 'door_rl' || view === 'door_rr';
      const isRight = view === 'door_r' || view === 'door_rr';
      const base = isRear ? (rearJambs[id] ?? jambs[id]) : jambs[id];
      const sign = isRight ? 1 : -1;
      focus.set(sign * (Math.abs(base.x) + .15), (base.sill + base.roof) / 2, (base.front + base.rear) / 2);
      span = id === 'heavy-truck' ? 3.3 : 2.75;
    } else if (view === 'bed') {
      focus.set(0,2.81,.12);
      span = 10.5;
    } else if (view === 'plate_front' || view === 'plate_rear') {
      const halfLen = car.spec.chassisSize.length * .5;
      const front = view === 'plate_front';
      const y = id === 'heavy-truck' ? (front ? .58 : .93) : id === 'v800' ? (front ? .50 : .90) : (front ? .44 : .64);
      focus.set(0, y, front ? -halfLen : halfLen);
      span = 1.45;
    } else {
      this.frame(camera,car,aspect,this.zoom);
      return;
    }
    // 重点部件在窄屏也保留左右余量。限制轨道半径，避免相机穿出车库外墙。
    const fit = span*Math.max(.71,1/aspect);
    const scale = car.spec.chassisSize.length/4.4;
    const ceiling = (4.87*scale-focus.y)/Math.max(.01,Math.sin(this.elevation));
    const distance = Math.min(ceiling,scale*5.8,fit/(.79*this.zoom));
    camera.fov = THREE.MathUtils.radToDeg(2*Math.atan(fit/(2*distance*this.zoom)));
    const orbit = distance*Math.cos(this.elevation);
    camera.position.set(-Math.sin(this.angle)*orbit,distance*Math.sin(this.elevation),
      Math.cos(this.angle)*orbit).add(focus);
    camera.lookAt(focus);
    camera.updateProjectionMatrix();
  }

  /** 先绕至驾驶侧，再沿车身旋转到真实高速镜头。在车体局部坐标中匹配构图。 */
  private trackCar(car: CarView, aspect: number, road: THREE.Camera, chase: number, settle: number): void {
    const cam = this.camera;
    const scale = car.spec.chassisSize.length / 4.4;
    const z = this.model!.position.z;
    this.inverse.copy(car.root.quaternion).invert();
    this.point.copy(road.position).sub(car.root.position).applyQuaternion(this.inverse);
    this.view.copy(this.inverse).multiply(road.quaternion);
    const exterior = road instanceof THREE.PerspectiveCamera && this.point.z > 3 && this.point.y > .6;
    if (!exterior) this.point.set(0,car.spec.chaseCameraOffset.y,car.spec.chaseCameraOffset.z);
    const bearing = Math.atan2(-this.point.x,this.point.z);
    const angle = turn(turn(this.angle,defaultAngle,settle),bearing,chase);
    const zoom = lerp(this.zoom,1,settle);
    this.frame(cam,car,aspect,zoom,angle,lerp(this.elevation,defaultElevation,settle));
    // 极端俯角、驾驶舱和翻车画面不直接套用在车库内。
    const radius = lerp(Math.hypot(cam.position.x,cam.position.z),
      Math.min(11*scale,Math.hypot(this.point.x,this.point.z)),chase);
    cam.position.set(-Math.sin(angle)*radius,
      lerp(cam.position.y,this.point.y+rideHeight(car.spec),chase),Math.cos(angle)*radius+z);
    cam.lookAt(0,car.spec.id === 'heavy-truck' ? 1.52 : car.spec.id === 'v800' ? .96 : .74,z);
    if (exterior) {
      // 保持镜头与车尾的相对角度。直接混合世界旋转会把车推到竖屏边缘。
      this.view.premultiply(this.inverse.setFromAxisAngle(up,bearing-angle));
      cam.quaternion.slerp(this.view,smoothstep(chase,.42,1));
    }
    // 竖屏绕过后轮时为长货厢留出余量，两端的构图保持不变。
    const margin = Math.max(0,1-aspect/.9)*Math.sin(chase*Math.PI);
    cam.fov = lerp(cam.fov,exterior ? road.fov : 55,chase)+12*margin;
    cam.updateProjectionMatrix();
  }

  private closePanel(): void {
    this.panelRig?.dispose();
    this.panelRig = undefined;
  }

  private desiredPanels(preview: GaragePreview): GaragePanel[] {
    const out = new Set<GaragePanel>(preview.openPanels ?? []);
    const part = preview.inspect;
    if (part && part !== 'exterior' && part !== 'cabin' && part !== 'cabin_rear' &&
        part !== 'wheels' && part !== 'plate_front' && part !== 'plate_rear') {
      out.add(part);
    }
    // 开门进舱或退舱过渡时，自动打开对应的车门（主驾门或 V800 侧滑门）。
    if (this.cabinTarget === 'cabin' && (this.cabinBlend < .98 || preview.vehicle === 'sedan-v1')) {
      out.add('door');
    } else if (this.cabinTarget === 'cabin_rear') {
      out.add('slider');
    } else if (this.cabinBlend > .02) {
      out.add(this.lastCabinMode === 'cabin_rear' ? 'slider' : 'door');
    }
    return [...out];
  }

  private syncPanels(preview: GaragePreview, now: number, still: boolean): void {
    const desired = this.desiredPanels(preview);
    if (!desired.length && !this.panelRig?.hasActive) return;
    this.panelRig ??= new GaragePanelRig(this.model!, preview.vehicle);
    this.panelRig.sync(desired, now, still);
    if (!this.panelRig.hasActive) {
      this.panelRig.dispose();
      this.panelRig = undefined;
    }
  }

  private syncHotspots(preview: GaragePreview | undefined, visible: boolean): void {
    const layer = this.hotspotLayer;
    if (!layer) return;
    const hideAll = !visible || !preview || !this.model || this.isCabinView(preview.inspect) ||
      this.dialog.classList.contains('photo-mode') || this.dialog.classList.contains('journal-mode');
    layer.hidden = hideAll;
    if (hideAll) return;

    if (this.hotspotVehicle !== preview.vehicle) {
      this.hotspotVehicle = preview.vehicle;
      this.hotspotEls.clear();
      layer.replaceChildren();
      for (const anchor of panelHotspots(preview.vehicle)) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'bay-hotspot';
        btn.dataset.hotspot = anchor.id;
        btn.innerHTML = '<span class="bay-hotspot-dot"></span><span class="bay-hotspot-label"></span>';
        btn.onclick = e => {
          e.stopPropagation();
          this.dialog.dispatchEvent(new CustomEvent('garage-hotspot', { detail: anchor.id }));
        };
        layer.append(btn);
        this.hotspotEls.set(anchor.id, btn);
      }
      this.dialog.dispatchEvent(new Event('garage-hotspots-ready'));
    }

    const openSet = new Set<GaragePanel>(preview.openPanels ?? []);
    const eye = this.camera.position;
    for (const anchor of panelHotspots(preview.vehicle)) {
      const btn = this.hotspotEls.get(anchor.id);
      if (!btn) continue;
      this.point.set(anchor.pos[0], anchor.pos[1], anchor.pos[2]);
      const dx = eye.x - this.point.x;
      const dy = eye.y - this.point.y;
      const dz = eye.z - this.point.z;
      const len = Math.hypot(dx, dy, dz) || 1;
      const facing = (anchor.normal[0] * dx + anchor.normal[1] * dy + anchor.normal[2] * dz) / len;
      this.point.project(this.camera);
      const inView = facing > -.16 && this.point.z < 1 && Math.abs(this.point.x) < .94 && Math.abs(this.point.y) < .92;
      btn.hidden = !inView;
      if (!inView) continue;
      const active = anchor.id !== 'cabin' && openSet.has(anchor.id);
      btn.setAttribute('aria-pressed', String(active));
      btn.style.left = ((1 + this.point.x) * 50).toFixed(2) + '%';
      btn.style.top = ((1 - this.point.y) * 50).toFixed(2) + '%';
      const label = btn.querySelector('.bay-hotspot-label');
      if (label && btn.dataset.label) label.textContent = btn.dataset.label;
    }
  }

  private removeModel(): void {
    this.closePanel();
    this.door?.close();
    this.door = undefined;
    if (this.model) {
      this.scene.remove(this.model);
      this.model.traverse(o => { if (o instanceof THREE.SkinnedMesh) o.skeleton.dispose(); });
    }
    this.driver = undefined;
    this.model = this.last = this.preview = undefined;
    this.mountedRevision = -1;
    this.wheels.length = this.lamps.length = this.aero.length = 0;
  }

  reset(): void {
    if (!this.model && !this.covering) return;
    this.lobbyVehicle = undefined;
    this.covering = false;
    this.review.style.removeProperty('--bay-opacity');
    this.removeModel();
    this.mechanic?.reset();
    this.cue();
    this.motion = undefined;
    this.blend.release();
    this.bay?.floor.release();
    this.env.release();
    this.post.release();
    this.lighting = 'studio';
    this.lastRim = undefined;
    this.rimSwapStart = -1000;
    this.cabinBlend = 0;
    this.cabinTarget = 'none';
    this.cabinMounted = false;
    if (this.hotspotLayer) this.hotspotLayer.hidden = true;
    this.ready = false;
    this.poke.disabled = true;
    this.dialog.style.removeProperty('--bay-opacity');
  }

  private mount(car: CarView, environment: THREE.Texture | null, result: Result | null, cabin:boolean): void {
    this.removeModel();
    this.last = result ?? undefined;
    this.mountedRevision = car.modelRevision;
    if (!this.bay) {
      this.bay = garageBay(this.blend.opening);
      this.scene.add(this.bay);
    }
    car.setCameraPerspective(cabin,false,cabin);
    // 两个场景溶接时都有驾驶员，骨骼矩阵不能互相覆盖。
    this.model = clone(car.root) as THREE.Group;
    this.model.visible = true;
    this.model.position.set(0,rideHeight(car.spec),0);
    this.model.quaternion.identity();
    if (!this.mechanic) {
      this.mechanic = new GarageMechanic(car.frog);
      this.scene.add(this.mechanic);
    }
    this.driver = this.model.getObjectByName('MilkFrogDriverRig');
    if (this.driver) this.mechanic.leaveSeat(this.driver);
    const {id,chassisSize:size,wheelRadius,rearWheelRadius} = car.spec;
    if (id === 'su7' && !result) {
      for (const name of SU7_AERO_NODES) {
        const source = car.root.getObjectByName(name), copy = this.model.getObjectByName(name);
        if (source && copy) this.aero.push({source,copy});
      }
    }
    this.idle = { vehicle:garageModel(id), finish:'original', special:false, lamps:'running' };
    const roof = id === 'heavy-truck' ? 3.1 : id === 'v800' ? 1.86 : 1.43;
    this.bounds.min.set(-size.width/2,0,-size.length/2);
    this.bounds.max.set(size.width/2,roof,size.length/2);
    this.bay.scale.setScalar(car.spec.chassisSize.length/4.4);
    this.lights.scale(this.bay.scale.x);
    this.applyLighting(this.lighting, car);
    // 撞击可能留下侧倾和腾空的姿态。展台另设水平地面，保留与海报共用的轮下阴影。
    const contact = this.model.getObjectByName('PlayerContact');
    if (contact) {
      contact.quaternion.identity();
      contact.position.y = .012-this.model.position.y;
    }
    this.scene.add(this.model);
    this.scene.environment = environment;
    const lampMap = vehicleAssets[garageModel(id)].lamps;
    this.model.traverseVisible(o => {
      if (/^Wheel_[FRT][LR]$/.test(o.name)) {
        const sign = (id === 'sedan-v1' || id === 'police') && o.name.endsWith('L') ? -1 : 1;
        this.wheels.push({hub:o,sign,pitch:o.rotation.x,
          radius:o.name.startsWith('Wheel_F') ? wheelRadius : rearWheelRadius ?? wheelRadius});
      }
      if (!(o instanceof THREE.Mesh) || !(o.material instanceof THREE.MeshStandardMaterial)) return;
      if (this.lamps.some(lamp => lamp.material === o.material)) return;
      const kind = lampMap[o.material.name];
      if (kind) this.lamps.push({material:o.material,kind,intensity:0});
    });
    // 车库专属轮胎接地阴影：在每只轮心下方贴合柔和暗斑，消除展台飘浮感。
    if (!cabin) {
      const wheelShadow = new THREE.Group();
      wheelShadow.name = 'GarageWheelShadow';
      const groundY = 0.008 - this.model.position.y;
      const chassisPatch = new THREE.Mesh(this.wheelShadowGeo, this.wheelShadowMat);
      chassisPatch.rotation.x = -Math.PI / 2;
      chassisPatch.position.set(0, groundY - 0.002, 0);
      chassisPatch.scale.set(size.width * 1.12, size.length * 0.96, 1);
      wheelShadow.add(chassisPatch);
      const wp = new THREE.Vector3();
      this.model.updateMatrixWorld(true);
      for (const { hub, radius } of this.wheels) {
        hub.getWorldPosition(wp);
        const patch = new THREE.Mesh(this.wheelShadowGeo, this.wheelShadowMat);
        patch.rotation.x = -Math.PI / 2;
        patch.position.set(wp.x, groundY, wp.z - this.model.position.z);
        patch.scale.set(radius * 1.38, radius * 2.15, 1);
        wheelShadow.add(patch);
      }
      this.model.add(wheelShadow);
    }
    this.post.invalidate();
  }

  private applyLighting(preset: GarageLightPreset, car: CarView): void {
    this.lighting = preset;
    this.lights.apply(preset);
    this.bay?.setLighting(preset);
    car.setStudioLighting(preset);
  }

  private draw(
    renderer: THREE.WebGLRenderer,
    car: CarView,
    canvas: DOMRect | null,
    braking: boolean,
    pixelW: number,
    pixelH: number,
    allowCache = true,
  ): void {
    const preset = this.preview?.lighting ?? 'studio';
    if (preset !== this.lighting) {
      this.applyLighting(preset, car);
      this.post.invalidate();
    }
    const studioEnv = this.bay
      ? this.env.update(renderer, this.scene, preset, this.bay.scale.x, [this.model, this.mechanic])
      : null;
    if (studioEnv) this.scene.environment = studioEnv;

    const now = performance.now();
    const rimAnimating = now - this.rimSwapStart < 440;
    const panelAnimating = !!this.panelRig?.isAnimating;
    const cabinAnimating = this.cabinBlend > 0 && this.cabinBlend < 1;
    const mechanicAlive = !!this.mechanic?.visible && !(this.reduceMotion.matches || this.dialog.classList.contains('still'));
    const animate = !!(this.motion || this.door || this.preview?.job || rimAnimating || panelAnimating ||
      cabinAnimating || mechanicAlive || (this.preview?.special && this.preview.finish === 'police'));

    const highQuality = this.qualityTier === 'Q2' || this.qualityTier === 'Q3';
    const usePost = highQuality && !this.motion && pixelW > 16 && pixelH > 16;

    const renderScene = () => {
      for (const lamp of this.lamps) {
        lamp.intensity = lamp.material.emissiveIntensity;
        if (braking && lamp.kind === 'tail') {
          lamp.material.emissiveIntensity = 3.25;
        } else if (!this.preview) continue;
        else if (this.preview.lamps === 'full') {
          lamp.material.emissiveIntensity = lamp.kind === 'front' ? 4 : lamp.kind === 'koi' ? 2.2 : 2.4;
        } else if (this.preview.lamps === 'running') {
          lamp.material.emissiveIntensity = lamp.kind === 'front' ? .8 : lamp.kind === 'koi' ? 1.35 : 0;
        } else {
          lamp.material.emissiveIntensity = 0;
        }
      }
      try {
        this.bay!.floor.update(renderer, this.scene, this.camera, this.bay!, this.model!, this.mechanic!, this.preview, animate);
        renderer.render(this.scene, this.camera);
      } finally {
        for (const lamp of this.lamps) lamp.material.emissiveIntensity = lamp.intensity;
      }
    };

    try {
      if (usePost) {
        const panelsSig = this.preview?.openPanels?.join(',') ?? '';
        const plateSig = this.preview?.plate ? `${this.preview.plate.province}${this.preview.plate.city}${this.preview.plate.code}${this.preview.plate.style}` : '';
        const filterNum = this.preview?.photoFilter === 'cool' ? 1 : this.preview?.photoFilter === 'film' ? 2 : 0;
        const cacheKey = allowCache && !animate
          ? `${Math.round(pixelW)}x${Math.round(pixelH)}|${preset}|${this.mountedRevision}|${this.preview?.finish ?? ''}|${this.preview?.paintMaterial ?? ''}|${this.preview?.sticker ?? ''}|${this.preview?.lamps ?? ''}|${this.preview?.special ?? ''}|${this.preview?.inspect ?? ''}|${panelsSig}|${plateSig}|${this.preview?.rims ?? ''}|${this.preview?.dof ? 1 : 0}|${filterNum}|${this.preview?.frogPose ?? ''}|${this.angle.toFixed(4)}|${this.elevation.toFixed(4)}|${this.zoom.toFixed(4)}|${this.camera.fov.toFixed(2)}`
          : null;
        this.post.render(renderer, pixelW, pixelH, cacheKey, {
          bloom: true,
          bloomStrength: preset === 'neon' ? 0.52 : preset === 'dusk' ? 0.34 : 0.22,
          bloomThreshold: preset === 'neon' ? 0.7 : 0.96,
          vignette: preset === 'neon' ? 0.54 : preset === 'dusk' ? 0.42 : 0.28,
          dof: this.preview?.dof ? 1.0 : 0,
          filter: filterNum,
        }, renderScene);
      } else {
        renderScene();
      }
    } finally {
      if (canvas) renderer.setViewport(0, 0, canvas.width, canvas.height);
    }
  }

  private pins(result: Result, car: CarView, moving: boolean): void {
    const size = car.spec.chassisSize;
    for (const region of Object.keys(anchors) as (keyof typeof anchors)[]) {
      const element = document.getElementById('pin-' + region)!;
      this.normal.fromArray(anchors[region]);
      this.normal.z *= size.length / 4.4;
      this.normal.x *= size.width / 1.8;
      // 车损点在车身坐标中固定，按相机所在侧判断可见性。
      const eye = this.camera.position;
      const facing = this.normal.x*eye.x + this.normal.z*eye.z;
      element.hidden = moving || result.damage[region] <= 0 || facing <= 0;
      if (element.hidden) continue;
      this.point.copy(this.normal).add(this.model!.position).project(this.camera);
      element.style.left = (1 + this.point.x) * 50 + '%';
      element.style.top = (1 - this.point.y) * 50 + '%';
    }
  }

  /** 相机尚未对齐时只透过门洞看公路，避免门外出现另一辆玩家车。 */
  get windowOnly(): boolean {
    if (!this.motion) return false;
    const {shutter,road} = garageMotion((performance.now()-this.motion.start)/1000,this.motion.leaving);
    return shutter > 0 && road === 0;
  }

  /** 首页只借展台和静态车位。按选车栏右方或下方的可见空间取景。 */
  renderLobby(renderer:THREE.WebGLRenderer,car:CarView,environment:THREE.Texture|null,reduced:boolean,tier:QualityTier='Q2'):void {
    this.qualityTier = tier;
    const now = performance.now();
    if (!this.lobbyVehicle) {
      this.reset();
      this.orbitStart = now;
    }
    if (this.lobbyVehicle !== car.spec.id || this.mountedRevision !== car.modelRevision) {
      this.mount(car,environment,null,false);
      this.lobbyVehicle = car.spec.id;
      this.preview = this.idle;
      this.bay!.open(0);
      this.mechanic!.visible = false;
      if (this.driver) this.driver.visible = false;
    }
    const {width,height,left,top} = renderer.domElement.getBoundingClientRect();
    if (!width || !height) return;
    const picker = this.homePicker.getBoundingClientRect();
    const side = (picker.right-left)/width;
    const horizontal = side < .71;
    const upper = (this.homeActions.getBoundingClientRect().bottom-top)/height;
    const lower = (this.homeNav.getBoundingClientRect().top-top)/height;
    const cx = horizontal ? .49+side*.5 : .5;
    const cy = horizontal ? .54 : THREE.MathUtils.clamp((upper+lower)/2,.54,.83);
    const aspect = width/height;
    const fit = Math.max(car.spec.id==='heavy-truck' ? 8.1 : 7.35,11.65/aspect);
    const zoom = horizontal ? Math.min(1.12,fit*aspect*(1-side)*.103)
      : Math.min(1.12,fit*Math.max(.14,lower-upper)*.18);
    const still = reduced || this.reduceMotion.matches;
    const t = still ? 0 : (now-this.orbitStart)*Math.PI/10000;
    this.frame(this.camera,car,aspect,zoom,2.34+.35*Math.sin(t),garageElevation+.027*Math.cos(t));
    this.camera.setViewOffset(width,height,width*(.5-cx),height*(.5-cy),width,height);
    const dpr = renderer.getPixelRatio();
    const color = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha();
    renderer.setClearColor(GARAGE_LIGHT_PALETTES.studio.clearColor,1);
    renderer.clear();
    this.draw(renderer,car,null,false,width*dpr,height*dpr,still);
    renderer.setClearColor(color,alpha);
  }

  /** 首帧绘制完才开始下车计时并通知音效，避免首次着色器编译耗掉半段动作。 */
  render(renderer: THREE.WebGLRenderer, car: CarView, roadCamera: THREE.Camera, environment: THREE.Texture | null,
    result: Result | null, preview?: GaragePreview, reduced = false, cover?: number, tier: QualityTier = 'Q2',
    care?: { wear: number; dirt: number }, wall?: MemoryWallInfo): boolean {
    this.qualityTier = tier;
    const still = reduced || this.reduceMotion.matches;
    const fromRoad = !this.model;
    const fromLobby = !!this.lobbyVehicle;
    this.lobbyVehicle = undefined;
    if (result && fromRoad && !still && cover !== undefined) {
      this.covering = true;
      this.review.style.setProperty('--bay-opacity','0');
      if (cover === 1) this.blend.saveRoad(renderer,1);
      else if (cover > 0) this.blend.mix(renderer,cover);
      return false;
    }
    const now = performance.now();
    const requested = !!preview?.departing;
    const inspect = preview?.inspect;
    const wantCabin: 'none' | 'cabin' | 'cabin_rear' =
      inspect === 'cabin' ? 'cabin' : inspect === 'cabin_rear' ? 'cabin_rear' : 'none';
    const viewChanged = this.preview?.inspect !== inspect;
    const changed = fromLobby || this.preview?.vehicle !== preview?.vehicle || this.last !== (result ?? undefined);
    if (changed) {
      this.cabinTarget = wantCabin;
      if (wantCabin !== 'none') this.lastCabinMode = wantCabin;
      this.cabinBlend = wantCabin !== 'none' ? 1 : 0;
      this.cabinMounted = wantCabin === 'cabin';
    } else if (wantCabin !== this.cabinTarget) {
      this.cabinTarget = wantCabin;
      if (wantCabin !== 'none') this.lastCabinMode = wantCabin;
      this.cabinFrame = now;
      if (still) this.cabinBlend = wantCabin !== 'none' ? 1 : 0;
    } else if (!still && ((wantCabin !== 'none' && this.cabinBlend < 1) || (wantCabin === 'none' && this.cabinBlend > 0))) {
      const dtCabin = Math.max(0, (now - this.cabinFrame) / (wantCabin !== 'none' ? 780 : 540));
      this.cabinFrame = now;
      this.cabinBlend = THREE.MathUtils.clamp(this.cabinBlend + (wantCabin !== 'none' ? dtCabin : -dtCabin), 0, 1);
    }
    const wantCabinMount = wantCabin === 'cabin' && (still || this.cabinBlend >= .72);
    const remountCabin = this.cabinMounted !== wantCabinMount;
    const sameCar = !fromRoad && !fromLobby && this.idle?.vehicle === garageModel(car.spec.id);
    // 车漆、车灯和保养进度仅改材质，不必克隆整车和重新定位相机；按需加载或画质替换完成后原地重挂。
    const modelSwapped = this.mountedRevision !== car.modelRevision;
    if (!this.model || changed || modelSwapped || remountCabin || (!this.aero.length && this.preview?.special !== preview?.special) ||
        (this.preview?.finish === 'police') !== (preview?.finish === 'police')) {
      this.cabinMounted = wantCabinMount;
      this.mount(car,environment,result,wantCabinMount);
      if (changed) {
        this.motion = fromRoad && !still ? {leaving:false,start:performance.now()} : undefined;
        this.stepPending = !sameCar && !preview?.job && !still;
        this.entrance = sameCar ? -3000 : performance.now() + (this.motion ? arrivalTime*1000 : 0);
        this.mechanic!.reset();
        this.dialog.style.removeProperty('--bay-opacity');
        this.review.style.removeProperty('--bay-opacity');
      }
    }
    this.preview = preview;
    if (changed || viewChanged) this.resetCamera();
    if (preview?.rims !== this.lastRim) {
      if (this.lastRim && preview?.rims && !changed && !still) this.rimSwapStart = now;
      this.lastRim = preview?.rims;
    }
    const person = preview ?? this.idle!;
    const overlay = preview ? this.dialog : this.review;
    const hasOpenPanels = !!(preview?.openPanels?.length || this.panelRig?.hasActive);
    // 下车中途点出发时先让脚落稳。操作已锁定，仍可按跳过直接接管。
    const leaving = requested && (fromRoad || still || this.motion?.leaving ||
      now >= this.entrance + doorDuration*1000);
    if (leaving && !this.motion?.leaving) {
      this.motion = {leaving:true,start:now};
      this.stepPending = false;
      this.cue('depart');
    } else if (person.job || still || inspect || hasOpenPanels) {
      if (!leaving) this.motion = undefined;
      this.entrance = -3000;
      this.stepPending = false;
    }
    const time = this.motion ? (now-this.motion.start)/1000 : 0;
    const motion = this.motion ? garageMotion(still ? 4 : time,leaving) : undefined;
    const age = leaving ? time : (now-this.entrance)/1000;
    const distance = (motion?.z ?? 0)*car.spec.chassisSize.length/4.4;
    const rimT = THREE.MathUtils.clamp((now - this.rimSwapStart) / 420, 0, 1);
    const rimLift = !still && rimT > 0 && rimT < 1 ? Math.sin(rimT * Math.PI) * 0.048 : 0;
    const rimSpin = !still && rimT > 0 && rimT < 1 ? smoothstep(rimT, 0, 1) * Math.PI * 1.4 : 0;
    this.model!.position.set(0, rideHeight(car.spec) + rimLift, distance);
    // 展台克隆只同步尾翼和铰链，不为每次开合重新创建整辆车。
    if (this.panelRig) this.panelRig.syncAero(this.aero);
    else {
      for (const {source,copy} of this.aero) {
        copy.visible = source.visible;
        copy.position.copy(source.position);
        copy.quaternion.copy(source.quaternion);
      }
    }
    for (const {hub,radius,sign,pitch} of this.wheels) hub.rotation.x = pitch + sign * (distance / radius + rimSpin);
    this.bay!.open(motion?.shutter ?? 0);
    const seated = !!motion?.seated;
    const hideMechanic = seated || !!inspect || this.cabinBlend > .02 || hasOpenPanels;
    if (this.driver) this.driver.visible = seated;
    this.mechanic!.visible = !hideMechanic;
    this.ready = !person.job && !requested && !inspect && !hasOpenPanels && (still || age >= doorDuration);
    const disabled = !this.ready || !preview;
    if (this.poke.disabled !== disabled) this.poke.disabled = disabled;
    if ((requested || person.job) && this.panelRig) this.closePanel();
    if (inspect || hasOpenPanels || seated || person.job || still || age >= doorDuration || this.cabinBlend > .02) {
      this.door?.close();
      this.door = undefined;
    } else if (car.currentMode === 'glb') {
      this.door ??= openDriverDoor(this.model!,person.vehicle);
      this.door?.update(age);
    }
    if (!requested && !person.job && car.currentMode === 'glb') this.syncPanels(person,now,still);
    if (wall) this.bay?.updateMemoryWall(wall);
    const frogMood = !care ? 'neutral' : care.wear >= 60 ? 'damaged' : care.dirt >= 45 ? 'dirty' : care.wear === 0 && care.dirt === 0 ? 'pristine' : 'neutral';
    if (!hideMechanic) this.mechanic!.update(person,car.spec,now,age,still,
      leaving ? 'Board' : this.door ? 'Exit' : undefined, frogMood);
    const expand = motion?.expand ?? 0;
    if (motion) overlay.style.setProperty('--bay-opacity', String(1-smoothstep(expand,0,.76)));
    else if (overlay.style.getPropertyValue('--bay-opacity')) overlay.style.removeProperty('--bay-opacity');
    const rect = (preview ? this.stage : this.slot).getBoundingClientRect();
    const canvas = renderer.domElement.getBoundingClientRect();
    const prev = renderer.getClearColor(new THREE.Color());
    const alpha = renderer.getClearAlpha();
    if (motion?.shutter) this.blend.saveRoad(renderer,motion.chase);
    else this.blend.release();
    const clearHex = GARAGE_LIGHT_PALETTES[preview?.lighting ?? 'studio'].clearColor;
    renderer.setClearColor(clearHex,1);
    renderer.clear();
    if (rect.width && rect.height) {
      const width = lerp(rect.width,canvas.width,expand);
      const height = lerp(rect.height,canvas.height,expand);
      // 结算保留完整车库视口。按成绩旁的空位取景，再向四边扩展视锥。
      // 高速镜头交接时回到屏幕中心，车损标记和戳戳均使用同一投影。
      const target = result ? this.subject.getBoundingClientRect() : null;
      const framing = target?.width && target.height ? 1-(motion?.chase ?? 0) : 0;
      const w = lerp(width,target?.width ?? width,framing);
      const h = lerp(height,target?.height ?? height,framing);
      if (motion) this.trackCar(car,w/h,roadCamera,motion.chase,leaving ? smoothstep(time,0,.57) : 0);
      else if (this.cabinBlend > .02 && !this.isCabinView(inspect)) this.frameCabin(car, w/h, this.lastCabinMode, this.cabinBlend);
      else if (inspect) this.frameDetail(car,w/h,inspect);
      else this.frame(this.camera,car,w/h,this.zoom);
      if (target && framing) {
        this.camera.setViewOffset(w,h,(rect.left-target.left)*framing,(rect.top-target.top)*framing,width,height);
      }
      renderer.setViewport((rect.left-canvas.left)*(1-expand),(canvas.bottom-rect.bottom)*(1-expand),width,height);
      const dpr = renderer.getPixelRatio();
      this.draw(renderer,car,canvas,!!motion && !leaving,width*dpr,height*dpr,true);
      if (motion?.road) this.blend.mix(renderer,motion.road);
      if (result) this.pins(result,car,!!motion);
      this.syncHotspots(preview, !motion && !result && !person.job && !requested && car.currentMode === 'glb');
    }
    renderer.setClearColor(prev,alpha);
    if (changed && !sameCar && !still && !person.job && !leaving && !inspect) {
      this.entrance = performance.now();
      if (this.motion) {
        this.motion.start = this.entrance;
        this.entrance += arrivalTime*1000;
        this.cue('arrive');
      }
    }
    if (this.stepPending && !seated) {
      this.stepPending = false;
      this.cue('step');
    }
    if (motion?.finished) {
      this.motion = undefined;
      if (leaving) this.dialog.dispatchEvent(new Event('garage-departed'));
    }
    return !motion?.shutter;
  }
}
