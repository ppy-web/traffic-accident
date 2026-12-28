import * as THREE from 'three';
import type { Result } from '../../core/model';
import type { CarView } from './CarView';
import { rideHeight } from './vehicles/PlayerBody';

const anchors = {
  front: [0,0.05,-2.04], left: [-0.89,0.02,0], right: [0.89,0.02,0], rear: [0,0.08,2.01],
} as const;

/** 与驾驶场景共享 WebGL 上下文、几何和损伤材质，只改变展台副本的朝向。 */
export class Showroom {
  private readonly scene = new THREE.Scene();
  private readonly floor: THREE.Mesh;
  private readonly camera = new THREE.PerspectiveCamera(30,1,0.1,32);
  private readonly slot = document.getElementById('showroom')!;
  private last?: Result;
  private model?: THREE.Group;
  private angle = 0;
  private readonly point = new THREE.Vector3();
  private readonly normal = new THREE.Vector3();

  constructor() {
    const key = new THREE.DirectionalLight(0xffefd9,3.35);
    key.position.set(-3.4,5.2,4);
    const rim = new THREE.DirectionalLight(0xb9deff,3.7);
    rim.position.set(3,2.1,-5);
    const floorMap = document.createElement('canvas');
    floorMap.width = floorMap.height = 256;
    const ctx = floorMap.getContext('2d')!;
    const glow = ctx.createRadialGradient(128,128,0,128,128,127);
    glow.addColorStop(0,'#536471');
    glow.addColorStop(.38,'#485d6b');
    glow.addColorStop(.6,'#293b4bc9');
    glow.addColorStop(.85,'#19283626');
    glow.addColorStop(1,'#10191f00');
    ctx.fillStyle = glow;
    ctx.fillRect(0,0,256,256);
    const map = new THREE.CanvasTexture(floorMap);
    map.colorSpace = THREE.SRGBColorSpace;
    const floor = this.floor = new THREE.Mesh(new THREE.PlaneGeometry(8.6,7.1),
      new THREE.MeshBasicMaterial({map,transparent:true,toneMapped:false,depthWrite:false}));
    floor.rotation.x = -Math.PI / 2;
    floor.renderOrder = -1;
    this.scene.environmentIntensity = .94;
    this.scene.add(key,rim,new THREE.HemisphereLight(0xd8eaff,0xab9885,1.14),floor);
    let dragX = 0;
    this.slot.addEventListener('pointerdown', e => {
      if (e.target instanceof Element && e.target.closest('button')) return;
      this.slot.setPointerCapture(e.pointerId);
      dragX = e.clientX;
    });
    this.slot.addEventListener('pointermove', e => {
      if (!this.slot.hasPointerCapture(e.pointerId)) return;
      this.angle += (e.clientX - dragX) * 0.012;
      dragX = e.clientX;
    });
    this.slot.addEventListener('keydown', e => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        this.angle += e.key === 'ArrowLeft' ? -0.2 : 0.2;
      }
    });
    this.slot.addEventListener('showroom-rotate', e => {
      const delta = (e as CustomEvent<number>).detail;
      if (Number.isFinite(delta)) this.angle += delta;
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
    this.model.rotation.set(0, this.angle, 0);
    const bytes = new Uint8Array(width * height * 4);
    try {
      this.floor.visible = false;
      renderer.setRenderTarget(target);
      renderer.setClearColor(0, 0);
      renderer.clear();
      renderer.render(this.scene, camera);
      renderer.readRenderTargetPixels(target, 0, 0, width, height, bytes);
    } finally {
      this.floor.visible = true;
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

  private frame(camera: THREE.PerspectiveCamera, car: CarView, aspect: number): void {
    camera.aspect = aspect;
    const dist = Math.max(6.1, 10.8 / aspect) * (car.spec.chassisSize.length / 4.4);
    camera.position.set(0, .67 + dist * .295, dist);
    camera.lookAt(0, car.spec.id === 'heavy-truck' ? 1.38 : car.spec.id === 'v800' || car.spec.id === 'minivan' ? .86 : .59, 0);
    camera.updateProjectionMatrix();
  }

  reset(): void {
    if (this.model) this.scene.remove(this.model);
    this.model = this.last = undefined;
  }

  render(renderer: THREE.WebGLRenderer, car: CarView, environment: THREE.Texture | null, result: Result): void {
    if (!this.model || result !== this.last) {
      this.reset();
      this.last = result;
      car.setCameraPerspective(false);
      this.model = car.root.clone();
      this.model.visible = true;
      this.model.position.set(0,rideHeight(car.spec),0);
      this.floor.scale.setScalar(car.spec.chassisSize.length/4.4);
      // 撞击可能留下侧倾和腾空的姿态。展台另设水平地面，保留与海报共用的轮下阴影。
      const contact = this.model.getObjectByName('PlayerContact');
      if (contact) {
        contact.quaternion.identity();
        contact.position.y = .012-this.model.position.y;
      }
      this.scene.add(this.model);
      this.scene.environment = environment;
      const d = result.damage;
      this.angle = (d.left >= d.right ? 1 : -1) * (d.rear > d.front ? 0.89 : Math.PI - 0.89);
    }
    this.model.rotation.set(0,this.angle,0);
    const rect = this.slot.getBoundingClientRect();
    const canvas = renderer.domElement.getBoundingClientRect();
    const prev = renderer.getClearColor(new THREE.Color());
    const alpha = renderer.getClearAlpha();
    renderer.setClearColor(0x10191f,1);
    renderer.clear();
    if (rect.width && rect.height) {
      const size = car.spec.chassisSize;
      this.frame(this.camera, car, rect.width / rect.height);
      renderer.setViewport(rect.left - canvas.left,canvas.bottom - rect.bottom,rect.width,rect.height);
      renderer.render(this.scene,this.camera);
      renderer.setViewport(0,0,canvas.width,canvas.height);
      for (const region of Object.keys(anchors) as (keyof typeof anchors)[]) {
        const element = document.getElementById('pin-' + region)!;
        this.normal.fromArray(anchors[region]);
        this.normal.z *= size.length / 4.4;
        this.normal.x *= size.width / 1.8;
        this.normal.applyQuaternion(this.model.quaternion);
        element.hidden = result.damage[region] <= 0 || this.normal.z < 0.035;
        if (element.hidden) continue;
        this.point.copy(this.normal).add(this.model.position).project(this.camera);
        element.style.left = (1 + this.point.x) * 50 + '%';
        element.style.top = (1 - this.point.y) * 50 + '%';
      }
    }
    renderer.setClearColor(prev,alpha);
  }
}
