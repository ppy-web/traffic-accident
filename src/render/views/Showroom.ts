import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import type { Result } from '../../core/model';
import type { GaragePreview } from '../../app/Garage';
import { garageBay } from './GarageBay';
import { GarageMechanic } from './GarageMechanic';
import { doorDuration, openDriverDoor } from './GarageDoor';
import type { CarView } from './CarView';
import { rideHeight } from './vehicles/PlayerBody';

const defaultElevation = THREE.MathUtils.degToRad(23);
const defaultAngle = Math.PI - .91;

const anchors = {
  front: [0,0.05,-2.04], left: [-0.89,0.02,0], right: [0.89,0.02,0], rear: [0,0.08,2.01],
} as const;

/** 与驾驶场景共享 WebGL 上下文、几何和损伤材质，相机绕固定车辆运行。 */
export class Showroom {
  private readonly scene = new THREE.Scene();
  private bay?: THREE.Group;
  private mechanic?: GarageMechanic;
  private door?: ReturnType<typeof openDriverDoor>;
  private readonly camera = new THREE.PerspectiveCamera(30,1,0.1,32);
  private readonly slot = document.getElementById('showroom')!;
  private readonly stage = document.getElementById('garage-stage')!;
  private preview?: GaragePreview;
  private last?: Result;
  private zoom = 1;
  private elevation = defaultElevation;
  private entrance = 0;
  private readonly reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private readonly lamps: {material: THREE.MeshStandardMaterial; kind: 'front' | 'tail' | 'koi'; intensity: number}[] = [];
  private model?: THREE.Group;
  private angle = 0;
  private readonly point = new THREE.Vector3();
  private readonly normal = new THREE.Vector3();

  constructor() {
    const key = new THREE.DirectionalLight(0xffefd9,3.35);
    key.position.set(-3.4,5.2,4);
    const rim = new THREE.DirectionalLight(0xb9deff,3.7);
    rim.position.set(3,2.1,-5);
    this.scene.environmentIntensity = .94;
    this.scene.add(key,rim,new THREE.HemisphereLight(0xd8eaff,0xab9885,1.14));
    this.controls(this.stage);
    this.controls(this.slot);
    this.slot.addEventListener('showroom-rotate', e => {
      const delta = (e as CustomEvent<number>).detail;
      if (Number.isFinite(delta)) this.angle += delta;
    });
    document.getElementById('garage-reset')!.onclick = () => this.resetCamera();
    document.getElementById('garage-plus')!.onclick = () => this.zoomBy(.2);
    document.getElementById('garage-minus')!.onclick = () => this.zoomBy(-.2);
  }

  private resetCamera(): void {
    const d = this.last?.damage;
    this.angle = d ? (d.left >= d.right ? 1 : -1) * (d.rear > d.front ? .89 : Math.PI - .89) : defaultAngle;
    this.zoom = 1;
    this.elevation = defaultElevation;
  }

  private zoomBy(delta: number): void {
    this.zoom = THREE.MathUtils.clamp(this.zoom + delta,.75,2.35);
  }

  private controls(slot: HTMLElement): void {
    const pointers = new Map<number, THREE.Vector2>();
    const distance = () => {
      const [a,b] = pointers.values();
      return a && b ? a.distanceTo(b) : 0;
    };
    slot.addEventListener('pointerdown', e => {
      if ((e.target as Element).closest('button')) return;
      slot.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId,new THREE.Vector2(e.clientX,e.clientY));
    });
    slot.addEventListener('pointermove', e => {
      const p = pointers.get(e.pointerId);
      if (!p) return;
      const before = distance();
      if (pointers.size === 1) {
        this.angle += (e.clientX - p.x) * .011;
        this.elevation = THREE.MathUtils.clamp(this.elevation + (e.clientY - p.y)*.004,.09,1.14);
      }
      p.set(e.clientX,e.clientY);
      if (before > 0 && slot === this.stage) this.zoomBy((distance()-before)*.006);
    });
    slot.addEventListener('lostpointercapture',e => pointers.delete(e.pointerId));
    // 结算页保留滚轮翻阅成绩。
    if (slot === this.stage) slot.addEventListener('wheel', e => {
      e.preventDefault();
      this.zoomBy(-e.deltaY*.001);
    },{passive:false});
    slot.addEventListener('keydown', e => {
      if (e.target !== slot) return;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') this.angle += e.key === 'ArrowLeft' ? -.16 : .16;
      else if (slot === this.stage && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        this.zoomBy(e.key === 'ArrowUp' ? .12 : -.12);
      }
      else if (e.key === 'Home') this.resetCamera();
      else return;
      e.preventDefault();
    });
    slot.addEventListener('garage-camera',e => {
      const [x,y] = (e as CustomEvent<[number,number]>).detail;
      this.angle += x;
      this.zoomBy(y);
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
  capture(renderer: THREE.WebGLRenderer, car: CarView, result: Result): HTMLCanvasElement {
    if (!this.model || this.last !== result || renderer.getContext().isContextLost()) {
      throw Error('Showroom is not ready');
    }
    const width = 1080, height = 720;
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
    this.frame(camera, car, width / height);
    const bytes = new Uint8Array(width * height * 4);
    try {
      if (this.bay) this.bay.visible = false;
      renderer.setRenderTarget(target);
      renderer.setClearColor(0, 0);
      renderer.clear();
      renderer.render(this.scene, camera);
      renderer.readRenderTargetPixels(target, 0, 0, width, height, bytes);
    } finally {
      if (this.bay) this.bay.visible = true;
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

  private frame(camera: THREE.PerspectiveCamera, car: CarView, aspect: number, zoom = 1, angle = this.angle): void {
    const {id,chassisSize} = car.spec;
    const scale = chassisSize.length / 4.4;
    const focus = id === 'heavy-truck' ? 1.52 : id === 'v800' ? .96 : .74;
    // 高俯角时给车头车尾留出空间，竖屏通过放宽视野取景，镜头始终位于墙内。
    const pitch = this.elevation;
    const extra = Math.max(0,Math.sin(pitch)-Math.sin(defaultElevation));
    const fit = Math.max((id === 'heavy-truck' ? 8.1 : 7.35) + extra*5, 11.65/aspect);
    const distance = THREE.MathUtils.clamp(fit/zoom,3.3,7.85);
    const radius = scale * distance * Math.cos(pitch);
    camera.aspect = aspect;
    camera.fov = THREE.MathUtils.radToDeg(2*Math.atan(Math.tan(Math.PI/12)*fit/(distance*zoom)));
    camera.far = 32*scale;
    camera.position.set(-Math.sin(angle)*radius,focus+scale*distance*Math.sin(pitch),Math.cos(angle)*radius);
    camera.lookAt(0, focus, 0);
    camera.updateProjectionMatrix();
  }

  reset(): void {
    this.door?.close();
    this.door = undefined;
    if (this.mechanic) this.mechanic.visible = false;
    if (this.model) this.scene.remove(this.model);
    this.model = this.last = this.preview = undefined;
    this.lamps.length = 0;
  }

  /** 首帧绘制完才开始下车计时并通知音效，避免首次着色器编译耗掉半段动作。 */
  render(renderer: THREE.WebGLRenderer, car: CarView, environment: THREE.Texture | null,
    result: Result | null, preview?: GaragePreview, reduced = false): boolean {
    const changed = this.preview?.vehicle !== preview?.vehicle || this.last !== (result ?? undefined);
    // 车漆、车灯和保养进度仅改材质，不必克隆整车和重新定位相机。
    if (!this.model || changed || this.preview?.special !== preview?.special ||
        (this.preview?.finish === 'police') !== (preview?.finish === 'police')) {
      this.reset();
      this.last = result ?? undefined;
      if (!this.bay) {
        this.bay = garageBay();
        this.scene.add(this.bay);
      }
      car.setCameraPerspective(false);
      // 车库隐藏座椅角色。结算展车要独立骨架，不能引用道路上另一位置的骨骼矩阵。
      this.model = preview ? car.root.clone() : clone(car.root) as THREE.Group;
      this.model.visible = true;
      this.model.position.set(0,rideHeight(car.spec),0);
      this.model.quaternion.identity();
      if (preview) {
        if (!this.mechanic) {
          this.mechanic = new GarageMechanic(car.frog);
          this.scene.add(this.mechanic);
        }
        const seated = this.model.getObjectByName('MilkFrogDriverRig');
        if (seated) this.mechanic.leaveSeat(seated);
        this.mechanic.visible = true;
      }
      this.bay.scale.setScalar(car.spec.chassisSize.length/4.4);
      // 撞击可能留下侧倾和腾空的姿态。展台另设水平地面，保留与海报共用的轮下阴影。
      const contact = this.model.getObjectByName('PlayerContact');
      if (contact) {
        contact.quaternion.identity();
        contact.position.y = .012-this.model.position.y;
      }
      this.scene.add(this.model);
      this.scene.environment = environment;
      if (preview) this.model.traverseVisible(o => {
        if (!(o instanceof THREE.Mesh) || !(o.material instanceof THREE.MeshStandardMaterial)) return;
        const name = o.material.name;
        if (name === 'Led' || name === 'LED' || name === 'Projector') {
          this.lamps.push({material:o.material,kind:'front',intensity:0});
        } else if (name === 'TailKoi') {
          this.lamps.push({material:o.material,kind:'koi',intensity:0});
        } else if (['Tail','LED_Red','Stop_lamp','Lens_Smoke'].includes(name)) {
          this.lamps.push({material:o.material,kind:'tail',intensity:0});
        }
      });
      if (changed) {
        this.resetCamera();
        this.entrance = performance.now();
      }
    }
    this.preview = preview;
    const now = performance.now();
    const still = reduced || this.reduceMotion.matches;
    if (preview && this.mechanic) {
      const age = (now-this.entrance)/1000;
      if (preview.job || still || age >= doorDuration) {
        this.door?.close();
        this.door = undefined;
      } else if (car.currentMode === 'glb') {
        this.door ??= openDriverDoor(this.model,preview.vehicle);
        this.door?.update(age);
      }
      this.mechanic.update(preview,car.spec,now,this.entrance,still,!!this.door);
    }
    const progress = still ? 1 : THREE.MathUtils.smoothstep(now-this.entrance,0,600);
    const angle = this.angle + .25*(1-progress);
    const rect = (preview ? this.stage : this.slot).getBoundingClientRect();
    const canvas = renderer.domElement.getBoundingClientRect();
    const prev = renderer.getClearColor(new THREE.Color());
    const alpha = renderer.getClearAlpha();
    renderer.setClearColor(0x10191f,1);
    renderer.clear();
    if (rect.width && rect.height) {
      const size = car.spec.chassisSize;
      this.frame(this.camera, car, rect.width / rect.height, this.zoom*(.9+.1*progress),angle);
      renderer.setViewport(rect.left - canvas.left,canvas.bottom - rect.bottom,rect.width,rect.height);
      for (const lamp of this.lamps) {
        lamp.intensity = lamp.material.emissiveIntensity;
        if (preview?.lamps === 'full') {
          lamp.material.emissiveIntensity = lamp.kind === 'front' ? 4 : lamp.kind === 'koi' ? 2.2 : 2.4;
        } else if (preview?.lamps === 'running') {
          lamp.material.emissiveIntensity = lamp.kind === 'front' ? .8 : lamp.kind === 'koi' ? 1.35 : 0;
        } else {
          lamp.material.emissiveIntensity = 0;
        }
      }
      try {
        renderer.render(this.scene,this.camera);
      } finally {
        for (const lamp of this.lamps) lamp.material.emissiveIntensity = lamp.intensity;
        renderer.setViewport(0,0,canvas.width,canvas.height);
      }
      if (result) for (const region of Object.keys(anchors) as (keyof typeof anchors)[]) {
        const element = document.getElementById('pin-' + region)!;
        this.normal.fromArray(anchors[region]);
        this.normal.z *= size.length / 4.4;
        this.normal.x *= size.width / 1.8;
        // 车损点在车身坐标中固定，按相机所在侧判断可见性。
        const eye = this.camera.position;
        const facing = this.normal.x*eye.x + this.normal.z*eye.z;
        element.hidden = result.damage[region] <= 0 || facing <= 0;
        if (element.hidden) continue;
        this.point.copy(this.normal).add(this.model.position).project(this.camera);
        element.style.left = (1 + this.point.x) * 50 + '%';
        element.style.top = (1 - this.point.y) * 50 + '%';
      }
    }
    renderer.setClearColor(prev,alpha);
    if (changed) this.entrance = performance.now();
    return changed && !!preview && !preview.job && !still;
  }
}
