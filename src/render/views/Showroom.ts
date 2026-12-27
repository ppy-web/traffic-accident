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
  private readonly camera = new THREE.PerspectiveCamera(30,1,0.1,32);
  private readonly slot = document.getElementById('showroom')!;
  private last?: Result;
  private model?: THREE.Group;
  private angle = 0;
  private readonly point = new THREE.Vector3();
  private readonly normal = new THREE.Vector3();

  constructor() {
    const key = new THREE.DirectionalLight(0xfff4e2,3.2);
    key.position.set(-2,6,4);
    const rim = new THREE.DirectionalLight(0xb8dfff,4.1);
    rim.position.set(3,3,-5);
    const floorMap = document.createElement('canvas');
    floorMap.width = floorMap.height = 256;
    const ctx = floorMap.getContext('2d')!;
    const glow = ctx.createRadialGradient(128,128,0,128,128,127);
    glow.addColorStop(0,'#677d8a');
    glow.addColorStop(0.48,'#344858');
    glow.addColorStop(0.78,'#1a2b3733');
    glow.addColorStop(1,'#10191f00');
    ctx.fillStyle = glow;
    ctx.fillRect(0,0,256,256);
    const map = new THREE.CanvasTexture(floorMap);
    map.colorSpace = THREE.SRGBColorSpace;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(7.1,5.0),
      new THREE.MeshBasicMaterial({map,transparent:true,toneMapped:false,depthWrite:false}));
    floor.rotation.x = -Math.PI / 2;
    floor.renderOrder = -1;
    this.scene.add(key,rim,new THREE.HemisphereLight(0xe6f2ff,0x9baeb9,1.4),floor);
    let dragX = 0;
    this.slot.addEventListener('pointerdown', e => {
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
      this.camera.aspect = rect.width / rect.height;
      const size = car.spec.chassisSize;
      const dist = Math.max(6.1,10.8 / this.camera.aspect) * (size.length / 4.4);
      this.camera.position.set(0,0.67 + dist * 0.295,dist);
      this.camera.lookAt(0,car.spec.id === 'heavy-truck' ? 1.38 : car.spec.id === 'v800' || car.spec.id === 'minivan' ? .86 : .59,0);
      this.camera.updateProjectionMatrix();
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
