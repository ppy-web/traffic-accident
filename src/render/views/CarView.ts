import * as THREE from 'three';
import { vehicleModelRequest } from '../../platform/assets/AssetPipeline';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { GLTFAsset, Viewer } from '@xviewer.js/core';
import { DashboardBobblehead } from './DashboardBobblehead';
import { cabinFinish, SedanRig } from './SedanRig';
import { RoadLight } from './Landscape';
import { bindPolicePaint, PoliceLights } from './PoliceCar';
import { CockpitDriverHands } from './CockpitDriverHands';
import { installFrog, MilkFrogMesh } from './MilkFrogMesh';
import { MilkFrogDriver } from './MilkFrogDriver';
import { wheelAngle } from '../../app/DriverControls';
import { BlenderBody, type BlenderVehicle } from './vehicles/BlenderBody';
import { PlayerBody, rideHeight } from './vehicles/PlayerBody';
import { BlenderCockpit } from './vehicles/BlenderCockpit';
import { plateTexture, SedanDisplays } from './SedanDisplays';
import type { ModelMode } from '../../app/UIStore';
import { finishColors, type Finish } from '../../app/Garage';
import { BodyDamage } from '../effects/BodyDamage';
import type { Damage, SimReadonlyState } from '../../core/Simulation';
import type { PlayerVehicle, VehiclePose, VehicleSpec } from '../../core/types';
import { PLAYER_VEHICLES } from '../../core/PlayerVehicles';

export const MILK_FROG_HEIGHT = 2.408;

/** 骨架文件不可用时合批备用模型。 */
function seatedDriver(): THREE.Group {
  const source = new MilkFrogMesh();
  source.updateMatrixWorld();
  const groups = new Map<THREE.Material,THREE.BufferGeometry[]>();
  source.traverse(node => {
    if (!(node instanceof THREE.Mesh)) return;
    const parts = groups.get(node.material) ?? [];
    const geo = node.geometry.clone().applyMatrix4(node.matrixWorld);
    if (!node.material.map) geo.deleteAttribute('uv');
    parts.push(geo);
    groups.set(node.material,parts);
  });
  const driver = new THREE.Group();
  for (const [material,parts] of groups) {
    driver.add(new THREE.Mesh(parts.length>1 ? mergeGeometries(parts) : parts[0],material));
  }
  return driver;
}

/** 在真实轮距和轴距处压出接地暗核。画布沿 Z 轴由车头到车尾。 */
function contactMap(spec: VehicleSpec): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 192;
  canvas.height = 384;
  const g = canvas.getContext('2d')!;
  const {width,length} = spec.chassisSize;
  const w = width+.88,l = length+.98;
  g.setTransform(canvas.width/w,0,0,canvas.height/l,canvas.width/2,canvas.height/2);
  for (const [blur,inset,strength] of [[11,.06,.46],[5,.18,.82]] as const) {
    g.filter = 'blur('+blur+'px)';
    g.fillStyle = 'rgba(0,0,0,'+strength+')';
    g.beginPath();
    g.roundRect(-width/2+inset,-length/2+inset,width-2*inset,length-2*inset,.34);
    g.fill();
  }
  g.filter = 'none';
  const rear = (spec.axleCenterZ ?? 0)+spec.wheelBaseHalf;
  const axles = [rear-2*spec.wheelBaseHalf,rear];
  if (spec.id==='heavy-truck') axles.push(rear+1.08);
  for (const axle of axles) for (const side of [-1,1]) {
    g.save();
    const halfTrack = axle < rear ? spec.wheelTrackHalf : spec.rearWheelTrackHalf ?? spec.wheelTrackHalf;
    g.translate(side*halfTrack,axle);
    g.scale(1,1.35);
    const core = g.createRadialGradient(0,0,.07,0,0,.31);
    core.addColorStop(0,'#000');
    core.addColorStop(.42,'#000b');
    core.addColorStop(1,'#0000');
    g.fillStyle = core;
    g.fillRect(-.32,-.32,.64,.64);
    g.restore();
  }
  return new THREE.CanvasTexture(canvas);
}

/** 用四条边围出风挡，中央完全不绘制。边缘反射强度随观察角变化。 */
function windshieldEdge(light: RoadLight) {
  const geo = new THREE.PlaneGeometry(1.62,.76,12,8).translate(0,.38,0);
  const index: number[] = [];
  for (let y=0;y<8;y++) for (let x=0;x<12;x++) {
    if (x>0 && x<11 && y>0 && y<7) continue;
    const i = y*13+x;
    index.push(i,i+13,i+1,i+13,i+14,i+1);
  }
  geo.setIndex(index);
  const edge = new THREE.Mesh(geo,new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,
    uniforms:{night:light.night},
    vertexShader:`
      varying float edge;
      void main(){
        vec4 eye = modelViewMatrix*vec4(position,1.);
        float grazing = 1.-abs(dot(normalize(eye.xyz),normalize(normalMatrix*normal)));
        vec2 border = abs(uv-.5);
        edge = step(.499,max(border.x,border.y))*(.04+.21*grazing*grazing);
        gl_Position = projectionMatrix*eye;
      }`,
    fragmentShader:`
      varying float edge;
      uniform float night;
      void main(){
        gl_FragColor = vec4(mix(vec3(.52,.71,.79),vec3(.22,.46,.61),night),edge*edge*8.);
      }`,
  }));
  edge.name = 'WindshieldEdge';
  edge.rotation.x = .49;
  edge.renderOrder = 2;
  edge.visible = false;
  return edge;
}

export interface DriverSeatTransform {
  position: [number, number, number];
  scale: number;
}

/** 计算奶蛙司机在车辆局部坐标系（CarView.root）下的端坐位置与缩放。 */
export function driverSeatTransform(
  vehicle: PlayerVehicle,
  mode: ModelMode,
  eye?: THREE.Vector3,
): DriverSeatTransform {
  const spec = PLAYER_VEHICLES[vehicle];
  if (vehicle === 'su7') {
    const scale = 0.37;
    const yGround = 1.33 - MILK_FROG_HEIGHT * scale;
    return { position: [-.406, yGround + .006 - rideHeight(spec), -.14], scale };
  }
  if (vehicle === 'heavy-truck') {
    const scale = .58;
    return { position: [-.53, 2.86 - MILK_FROG_HEIGHT * scale - rideHeight(spec), -2.49], scale };
  }
  if (vehicle === 'v800') {
    const scale = 0.46;
    const yGround = 1.78 - MILK_FROG_HEIGHT * scale;
    return { position: [-.4, yGround + .006 - rideHeight(spec), -.78], scale };
  }
  if (mode === 'glb' && eye) {
    const scale = 0.38;
    return { position: [eye.x, eye.y - 2.18 * scale, eye.z - .375], scale };
  }
  return { position: [-0.36, -0.34, 0.08], scale: 0.36 };
}

/**
 * 玩家车辆视图（对应 doc/architecture.md §5.1 & §5.12）
 * - 支持通过 xviewer ResourceManager + 站内 Draco 解码器加载写实 GLB 车模
 * - 内置本地程序化简化蓝灰轿车，作为加载失败降级或一键切换对照（plan.md §8.2）
 * - 座舱数字仪表读取与 HUD 完全同一份 speedKmh（plan.md T05）
 */
export class CarView {
  readonly root = new THREE.Group();
  private readonly contact = new THREE.Group();
  private readonly contactMaps = new Map<PlayerVehicle,THREE.CanvasTexture>();
  private readonly shade = new THREE.MeshBasicMaterial({transparent:true,depthWrite:false});
  private readonly edge: THREE.Mesh;
  private showEdge = true;
  private readonly glbWrapper = new THREE.Group();
  private readonly fallbackGroup = new THREE.Group();
  private readonly bobble = new DashboardBobblehead();
  private readonly dashboardMount = new THREE.Vector3();
  private readonly cockpitRig = new THREE.Group();
  private readonly driverRig = new THREE.Group();
  private readonly driverFrog = new THREE.Group();
  private driver?: MilkFrogDriver;
  private steer = 0;
  private driverTime = 0;
  frog?: GLTFAsset;
  private readonly fallbackWheels: THREE.Group[] = [];
  private readonly bodyDamage: BodyDamage;
  private readonly displays = new SedanDisplays();
  private readonly plate = plateTexture('沪A·CD080');
  private readonly policePlate = plateTexture('沪A·0118警');
  private readonly patrolLights = new PoliceLights();
  private readonly reverseLamps = new THREE.Group();
  private readonly policePaint: ((active: boolean) => void)[] = [];
  private vehicle: PlayerVehicle = 'sedan-v1';
  private readonly bodies = new Map<string, PlayerBody>();
  private body?: PlayerBody | BlenderBody;
  private readonly cockpits = new Map<PlayerVehicle, BlenderCockpit>();
  private readonly importedBodies = new Map<BlenderVehicle, BlenderBody>();
  private reduced = false;
  private readonly rigs: SedanRig[] = [];
  private inside = false;
  mirrorFeed?: THREE.Material;
  private readonly brakeMaterials: THREE.MeshStandardMaterial[] = [];

  private steeringWheelMesh: THREE.Object3D | null = null;
  private readonly fallbackWheelRestPos = new THREE.Vector3(-0.38, 0.278, -0.49);
  private cockpitHands: CockpitDriverHands | null = null;
  private gaugeCanvas: HTMLCanvasElement;
  private gaugeCtx: CanvasRenderingContext2D;
  private gaugeTexture: THREE.CanvasTexture;
  private lastGauge = '';

  private glbReady = false;
  private mode: ModelMode = 'fallback';

  private readonly tmpPrevPos = new THREE.Vector3();
  private readonly tmpNextPos = new THREE.Vector3();
  private readonly tmpPrevQuat = new THREE.Quaternion();
  private readonly tmpNextQuat = new THREE.Quaternion();

  constructor(trees?: THREE.Texture,private readonly light = new RoadLight()) {
    // 两块近距仪表共用一张频繁变化的 Canvas，避免每次数字更新都重建完整 mip 链。
    const screen = this.displays.material.map!;
    screen.generateMipmaps = false;
    screen.minFilter = THREE.LinearFilter;
    screen.anisotropy = 1;
    this.bodyDamage = new BodyDamage(this.root,trees);
    this.edge = windshieldEdge(light);
    this.root.add(this.edge);
    this.root.name = 'PlayerCarRoot';
    this.root.add(this.glbWrapper);
    this.root.add(this.fallbackGroup);
    this.root.add(this.cockpitRig, this.bobble.root);
    this.driverRig.name = 'MilkFrogDriverRig';
    this.driverRig.rotation.y = Math.PI;
    this.driverFrog.name = 'MilkFrogDriver';
    this.driverRig.add(this.driverFrog);
    this.root.add(this.driverRig);
    this.root.add(this.patrolLights.root, this.reverseLamps);
    this.reverseLamps.visible = false;
    const reverse = new THREE.MeshBasicMaterial({ color: 0xe1f6ff, toneMapped: false });
    for (const side of [-1, 1]) {
      const light = new THREE.Mesh(new RoundedBoxGeometry(.15, .036, .024, 2, .009), reverse);
      light.position.set(side * .46, -.025, 2.17);
      light.rotation.y = side * .14;
      this.reverseLamps.add(light);
    }

    this.gaugeCanvas = document.createElement('canvas');
    this.gaugeCanvas.width = 256;
    this.gaugeCanvas.height = 128;
    const ctx = this.gaugeCanvas.getContext('2d');
    if (!ctx) throw new Error('无法创建驾驶舱仪表 2D 画布上下文');
    this.gaugeCtx = ctx;
    this.gaugeTexture = new THREE.CanvasTexture(this.gaugeCanvas);
    this.gaugeTexture.colorSpace = THREE.SRGBColorSpace;
    this.redrawGauge(80);

    // 近地接触阴影在关闭动态阴影的移动档仍可见。
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1,1),this.shade);
    shadow.rotation.x = -Math.PI / 2;
    shadow.name = 'ContactShadow';
    this.contact.name = 'PlayerContact';
    this.contact.add(shadow);
    this.root.add(this.contact);
    this.alignContact();

    this.buildFallbackSedan();
    this.bodyDamage.bind(this.fallbackGroup,this.root,rideHeight(this.spec));
    this.policePaint.push(bindPolicePaint(this.fallbackGroup, .731));
    this.buildCockpitInterior();
    this.positionDriver();
    this.setMode('fallback');
  }

  private alignContact(): void {
    const {width,length} = this.spec.chassisSize;
    const texture = this.contactMaps.get(this.vehicle) ?? contactMap(this.spec);
    this.contactMaps.set(this.vehicle,texture);
    this.shade.map = texture;
    this.contact.scale.set(width+.88,1,length+.98);
  }

  async loadFrog(viewer: Viewer, url: string): Promise<void> {
    try {
      const asset = await viewer.resources.load<GLTFAsset>(vehicleModelRequest(url));
      installFrog(asset);
      this.driver = new MilkFrogDriver(asset.scene);
      this.frog = asset;
      this.driverFrog.add(this.driver.root);
    } catch (error) {
      console.warn('[MilkFrog] 使用备用模型', error);
      this.driverFrog.add(seatedDriver());
    }
  }

  private positionDriver(): void {
    const { position, scale } = driverSeatTransform(this.vehicle, this.mode, this.rigs[0]?.eye);
    this.driverRig.position.set(position[0], position[1], position[2]);
    this.driverRig.scale.setScalar(scale);
  }

  get isGlbLoaded(): boolean {
    return this.glbReady;
  }

  get currentMode(): ModelMode {
    return this.mode;
  }

  async loadGlbModel(viewer: Viewer, url: string): Promise<boolean> {
    // 加载外观时准备座舱材质，避免第一次按 C 才编译仪表、玻璃和内饰。
    void viewer.compiler.add(this.cockpitRig).catch(error => console.warn('[Cockpit precompile]', error));
    try {
      const asset = await viewer.resources.load<GLTFAsset>(vehicleModelRequest(url));
      const holder = this.addModel(asset.scene);
      await viewer.compiler.add(holder);

      this.glbReady = true;
      this.positionDriver();
      this.setMode('glb');
      return true;
    } catch (err) {
      console.warn('[CarView] 写实 GLB 车模加载失败，已自动切换为本地简化车辆模型：', err);
      this.glbReady = false;
      this.setMode('fallback');
      return false;
    }
  }

  async loadBlenderModel(viewer: Viewer, id: BlenderVehicle, url: string, extraMap?: THREE.Texture): Promise<boolean> {
    try {
      const asset = await viewer.resources.load<GLTFAsset>(vehicleModelRequest(url));
      this.importedBodies.set(id, new BlenderBody(id, asset.scene, this.bodyDamage, this.light, extraMap));
      return true;
    } catch (error) {
      console.warn('[CarView] 车模加载失败，使用备用外观。', id, error);
      return false;
    }
  }

  async loadBlenderCockpit(viewer: Viewer, id: BlenderVehicle, url: string, thumbnail?: string): Promise<boolean> {
    try {
      const asset = await viewer.resources.load<GLTFAsset>(vehicleModelRequest(url));
      const cockpit = new BlenderCockpit(id, asset.scene, this.light, thumbnail);
      this.cockpits.set(id, cockpit);
      this.root.add(cockpit.root);
      return true;
    } catch (error) {
      console.warn('[CarView] 座舱加载失败，保留通用座舱。', id, error);
      return false;
    }
  }

  private get activeCockpit() {
    return this.mode === 'glb' ? this.cockpits.get(this.vehicle) : undefined;
  }

  private addModel(template: THREE.Object3D): THREE.Group {
    const rig = new SedanRig(template,this.glbWrapper,this.bodyDamage,this.displays,this.plate,this.light);
    const paint = bindPolicePaint(rig.root, 0);
    this.light.reflect(rig.root);
    const plates: THREE.MeshStandardMaterial[] = [];
    rig.root.traverse(mesh => {
      if (mesh instanceof THREE.Mesh && mesh.material.name === 'Plate') plates.push(mesh.material);
    });
    this.policePaint.push(active => {
      paint(active);
      for (const mat of plates) mat.map = active ? this.policePlate : this.plate;
    });
    // 共享的驾驶舱坐标，公仔底座贴近中控屏正上方，避开屏幕遮挡。
    if (!this.rigs.length) this.dashboardMount.set(0.035, rig.eye.y - 0.155, rig.eye.z - 0.77);
    this.rigs.push(rig);
    return rig.root;
  }

  /** 桌面和移动档共用车轮挂点，直接使用同一套物理姿态。 */
  addLightModel(template: THREE.Group): void {
    if (!this.glbReady || this.rigs.length > 1) return;
    try {
      this.addModel(template).visible = false;
    } catch (error) {
      console.warn('[CarView] 轻量车模不可用，保留已载入的主车。',error);
    }
  }

  setDetail(reduced: boolean): void {
    this.reduced = reduced;
    if (this.body instanceof PlayerBody && this.body.reduced !== reduced) this.setVehicle(this.vehicle);
    const [high, low] = this.rigs;
    if (!high || !low) return;
    high.root.visible = !reduced;
    low.root.visible = reduced;
  }

  private readonly shiftedEye = new THREE.Vector3();
  get cockpitEye(): THREE.Vector3 | undefined {
    if (this.activeCockpit) return this.activeCockpit.eye;
    const eye = this.mode === 'glb' ? this.rigs[0]?.eye : undefined;
    return eye && this.shiftedEye.copy(eye).add(this.glbWrapper.position);
  }

  private getBody(id: PlayerVehicle,reduced: boolean): PlayerBody {
    const key = id+(reduced ? '-low' : '-high');
    let body = this.bodies.get(key);
    if (!body) {
      body = new PlayerBody(PLAYER_VEHICLES[id],this.bodyDamage,reduced);
      this.light.reflect(body.root);
      this.bodies.set(key,body);
    }
    return body;
  }

  setVehicle(id: PlayerVehicle): void {
    if (this.vehicle === id && (!(this.body instanceof PlayerBody) || this.body.reduced === this.reduced)) return;
    this.cockpits.get(this.vehicle)?.setVisible(false);
    this.vehicle = id;
    this.cockpits.get(id)?.setPaint(this.paint, this.accentPaint);
    for (const apply of this.policePaint) apply(id === 'police');
    if (this.body) this.root.remove(this.body.root);
    this.body = undefined;
    const offset = this.spec.cabOffset;
    this.glbWrapper.position.set(offset?.x ?? 0, offset?.y ?? 0, offset?.z ?? 0);
    this.cockpitRig.position.copy(this.glbWrapper.position);
    if (id !== 'sedan-v1' && id !== 'police') {
      this.body = this.importedBodies.get(id) ?? this.getBody(id, this.reduced);
      this.root.add(this.body.root);
    }
    this.alignContact();
    this.positionDriver();
    this.setCameraPerspective(this.inside);
  }

  get spec() { return PLAYER_VEHICLES[this.vehicle]; }

  setMode(mode: ModelMode): void {
    this.mode = this.glbReady ? mode : 'fallback';
    this.positionDriver();
    this.setCameraPerspective(this.inside);
  }

  setCameraPerspective(isCockpit: boolean, inTransit = false): void {
    this.inside = isCockpit;
    const cockpit = this.activeCockpit;
    this.cockpits.get(this.vehicle)?.setVisible(!!cockpit && isCockpit && !inTransit, this.mirrorFeed);
    this.bobble.root.visible = isCockpit && !inTransit;
    if (cockpit) this.bobble.root.position.copy(cockpit.dashboardMount);
    else {
      if (this.mode === 'glb') this.bobble.root.position.copy(this.dashboardMount);
      else this.bobble.root.position.set(0.11, 0.386, -0.94);
      this.bobble.root.position.add(this.glbWrapper.position);
    }
    this.edge.visible = this.showEdge && isCockpit && !inTransit;
    if (this.edge.visible) {
      const eye = this.cockpitEye ?? this.spec.cockpitCameraOffset;
      this.edge.position.set(0,eye.y-(this.mode==='glb' ? .24 : .32),eye.z-1.16);
    }
    this.driverRig.visible = !inTransit && !isCockpit;
    this.patrolLights.root.visible = this.vehicle === 'police' && !isCockpit && !inTransit;
    this.patrolLights.root.position.y = this.mode === 'glb' ? 1.565-rideHeight(this.spec) : .755;
    this.cockpitRig.visible = !inTransit && isCockpit && this.mode === 'fallback';
    this.contact.visible = !isCockpit;
    if (this.body) this.body.root.visible = !inTransit && !isCockpit;
    this.glbWrapper.visible = !inTransit && this.mode === 'glb' && !cockpit && (!this.body || isCockpit);
    this.fallbackGroup.visible = !this.body && !inTransit && !isCockpit && this.mode === 'fallback';
    for (const rig of this.rigs) rig.setInside(isCockpit && !cockpit,this.mirrorFeed);
    this.bodyDamage.setView(isCockpit && !inTransit,this.mode === 'glb', cockpit?.eye);
  }

  /** 轻量版与全精度车型使用同一组材质程序；展台双灯和海报也要各自预编译。 */
  prepareBodies(renderer: THREE.WebGLRenderer,camera: THREE.Camera,scene: THREE.Scene): void {
    for (const body of this.importedBodies.values()) renderer.compile(body.root,camera,scene);
    for (const id of ['su7','v800','heavy-truck'] as const) {
      if (this.importedBodies.has(id)) continue;
      renderer.compile(this.getBody(id,true).root,camera,scene);
    }
    try {
      for (const apply of this.policePaint) apply(true);
      renderer.compile(this.root,camera,scene);
      for (const apply of this.policePaint) apply(false);
      renderer.compile(this.root,camera,scene);
    } finally {
      for (const apply of this.policePaint) apply(this.vehicle==='police');
    }
  }

  /** 在加载遮罩下提交一次座舱绘制。部分显卡要到第一次 draw 才完成程序链接。 */
  warmCockpit(viewer: Viewer): void {
    const renderer = viewer.renderer;
    const scissor = renderer.getScissor(new THREE.Vector4());
    const clipped = renderer.getScissorTest();
    const wasCockpit = this.inside;
    try {
      this.prepareBodies(renderer,viewer.camera,viewer.scene);
      this.setCameraPerspective(true);
      renderer.setScissor(0, 0, 2, 2);
      renderer.setScissorTest(true);
      renderer.render(viewer.scene, viewer.camera);
    } finally {
      renderer.setScissor(scissor);
      renderer.setScissorTest(clipped);
      this.setCameraPerspective(wasCockpit);
    }
  }

  setReflections(cover: number,s: number,glass: boolean,reducedMotion: boolean,studio: boolean): void {
    this.showEdge = glass;
    this.bodyDamage.studio.value = studio;
    const light = this.light;
    this.bodyDamage.weather.value.set(light.dusk.value,light.night.value,light.aurora.value,
      reducedMotion || !glass ? 0 : light.rain.value);
    this.bodyDamage.cover.value = cover;
    // 把浮动坐标还原到树带和灯具的公共周期，避免移动物理原点时高光跳动。
    this.bodyDamage.origin.value = (s+this.root.position.z)%200;
    const rise = this.root.position.y-rideHeight(this.spec);
    this.shade.opacity = studio ? .91 : (.94-.31*cover)*(1-THREE.MathUtils.smoothstep(rise,.05,1.75));
    for (const rig of this.rigs) if (rig.root.visible && this.glbWrapper.visible) rig.setLights();
  }

  private paint = '';
  private accentPaint = '';

  setPaint(hex: string, accentHex = '', from?: Finish, progress = 1): void {
    this.bodyDamage.blend.value = from ? progress : 1;
    if (from) {
      const old = finishColors(from);
      const { previous, previousAccent } = this.bodyDamage;
      if (old.body) previous.value.set(old.body);
      else previous.value.setRGB(-1,-1,-1);
      if (old.accent) previousAccent.value.set(old.accent);
      else previousAccent.value.setRGB(-1,-1,-1);
    }
    if (this.paint !== hex || this.accentPaint !== accentHex) this.cockpits.get(this.vehicle)?.setPaint(hex, accentHex);
    if (this.paint !== hex) {
      this.paint = hex;
      if (hex) this.bodyDamage.finish.value.set(hex);
      else this.bodyDamage.finish.value.setRGB(-1, -1, -1);
    }
    if (this.accentPaint !== accentHex) {
      this.accentPaint = accentHex;
      if (accentHex) this.bodyDamage.accentFinish.value.set(accentHex);
      else this.bodyDamage.accentFinish.value.setRGB(-1, -1, -1);
    }
  }

  syncDamage(damage: Damage, dirt = 0, windshieldDamage = damage.front): void {
    this.bodyDamage.sync(damage, dirt, windshieldDamage, this.spec.chassisSize);
  }

  private get hands() {
    return this.activeCockpit?.hands ??
      (this.mode === 'glb' ? this.rigs[this.reduced && this.rigs[1] ? 1 : 0]?.driverHands : this.cockpitHands);
  }

  updateHorn(pressed: boolean, dt: number, reducedMotion = false): void {
    this.activeCockpit?.updateHorn(pressed, dt, reducedMotion);
    for (const rig of this.rigs) {
      const sedan = this.vehicle === 'sedan-v1' || this.vehicle === 'police';
      rig.updateHorn(this.mode === 'glb' && sedan && rig.root.visible && pressed, dt, reducedMotion);
    }
    if (!this.cockpitHands) return;
    const fallbackActive = this.mode === 'fallback' && pressed;
    this.cockpitHands.updateHorn(fallbackActive, dt, reducedMotion);
    if (this.body instanceof BlenderBody) this.body.updateHorn(this.hands?.wheelRecoil ?? 0);
    if (this.driverRig.visible && this.root.visible) {
      this.driver?.pose(this.vehicle,this.steer,this.driverTime,reducedMotion,this.hands ?? undefined);
    }
    if (this.steeringWheelMesh) {
      const recoil = fallbackActive || this.cockpitRig.visible ? this.cockpitHands.wheelRecoil : 0;
      this.steeringWheelMesh.position.set(
        this.fallbackWheelRestPos.x,
        this.fallbackWheelRestPos.y - recoil * 0.004,
        this.fallbackWheelRestPos.z - recoil * 0.008,
      );
    }
  }

  reactToDrive(state: SimReadonlyState, reduced: boolean): void {
    if (!this.inside) return;
    const pose = state.pose;
    this.bobble.update(pose, state.simTime, reduced);
    const danger = !!(pose.braking && pose.speedKmh > 70 || pose.skidding || pose.tireBlowout ||
      !state.replay && state.activeIncidents.length);
    this.hands?.react(state.combat?.lastLaunch, state.simTime, danger, reduced);
  }

  syncPose(
    prev: VehiclePose,
    curr: VehiclePose,
    alpha: number,
    meters = 0,
    simTime = 0,
    reducedMotion = false,
    sirenActive = true,
    preview = false,
  ): void {
    this.tmpPrevPos.set(prev.position.x, prev.position.y, prev.position.z);
    this.tmpNextPos.set(curr.position.x, curr.position.y, curr.position.z);
    this.root.position.lerpVectors(this.tmpPrevPos, this.tmpNextPos, alpha);

    this.tmpPrevQuat.set(prev.rotation.x, prev.rotation.y, prev.rotation.z, prev.rotation.w);
    this.tmpNextQuat.set(curr.rotation.x, curr.rotation.y, curr.rotation.z, curr.rotation.w);
    this.root.quaternion.slerpQuaternions(this.tmpPrevQuat, this.tmpNextQuat, alpha);

    this.contact.position.y = 0.025 - this.root.position.y;
    this.contact.quaternion.copy(this.root.quaternion).invert();
    this.contact.rotateY(this.root.rotation.y);
    if (this.vehicle === 'police') this.patrolLights.update(simTime, reducedMotion, 0, sirenActive, sirenActive);
    // 轩逸 GLB 的倒车灯镶在尾灯内，只有备用模型需要外挂灯片。
    this.reverseLamps.visible = this.mode === 'fallback' && !!curr.reversing &&
      (this.vehicle === 'sedan-v1' || this.vehicle === 'police');
    this.reverseLamps.position.z = .085;
    this.steer = THREE.MathUtils.lerp(prev.steerAngle, curr.steerAngle, alpha);
    this.driverTime = simTime;
    if (!this.driver && this.driverRig.visible) {
      if (reducedMotion) {
        this.driverFrog.position.set(0, 0, 0);
        this.driverFrog.rotation.set(0, 0, 0);
      } else {
        const steer = this.steer;
        this.driverFrog.rotation.z = THREE.MathUtils.clamp(-steer * 0.24, -0.10, 0.10);
        this.driverFrog.rotation.y = THREE.MathUtils.clamp(steer * 0.30, -0.14, 0.14);
        const hornLean = (this.hands?.hornSlamBlend ?? 0) * .14;
        this.driverFrog.rotation.x = hornLean;
        this.driverFrog.position.y = Math.sin(simTime * (4.5 + Math.min(curr.speedKmh, 240) * 0.025)) * 0.015;
      }
    }
    this.body?.update(prev, curr, alpha, preview, reducedMotion ? undefined : simTime);
    if (this.activeCockpit) {
      this.activeCockpit.update(prev, curr, alpha, meters);
      return;
    }
    for (const rig of this.rigs) {
      if (rig.root.visible && this.glbWrapper.visible) rig.update(prev,curr,alpha);
    }
    if (this.mode === 'glb') {
      if (this.inside) {
        this.displays.update(
          curr.speedKmh,
          meters,
          curr.braking,
          this.vehicle,
          curr.reversing,
          curr.brakeFailed,
          simTime,
          curr.tireBlowout,
          curr.skidding,
        );
      }
      return;
    }

    // 同步程序化简化车轮悬挂高度、转向角与滚动角
    for (let i = 0; i < this.fallbackWheels.length && i < curr.wheels.length; i++) {
      const wheelGroup = this.fallbackWheels[i]!;
      const w = curr.wheels[i]!;
      wheelGroup.position.set(w.localPosition.x, w.localPosition.y, w.localPosition.z);
      wheelGroup.rotation.set(0, w.steering, 0);
      const tire = wheelGroup.children[0];
      if (tire) {
        tire.rotation.x = w.rotation;
      }
    }

    // 同步方向盘转角与驾驶舱奶蛙双手
    const angle = wheelAngle(this.steer);
    if (this.steeringWheelMesh) {
      this.steeringWheelMesh.rotation.z = angle;
    }
    this.cockpitHands?.setWheelAngle(angle);

    // 同步刹车尾灯亮度
    const emissiveIntensity = curr.braking ? 3.2 : 0.7;
    for (const mat of this.brakeMaterials) {
      mat.emissiveIntensity = emissiveIntensity;
    }

    // 同步车内仪表数字车速（与 HUD 共享同一 speedKmh）
    const rounded = Math.round(curr.speedKmh);
    const blink = (curr.brakeFailed || curr.tireBlowout || curr.skidding) ? Math.floor(simTime * 5) % 2 : 0;
    const gauge = [this.vehicle, rounded, curr.reversing, curr.brakeFailed, curr.tireBlowout, curr.skidding, blink].join('-');
    if (gauge !== this.lastGauge) {
      this.lastGauge = gauge;
      this.redrawGauge(rounded, curr.reversing, curr.brakeFailed, blink === 1, curr.tireBlowout, curr.skidding);
    }
  }

  private buildFallbackSedan(): void {
    // 贴合 ui/ 蓝灰色无品牌四门轿车的本地简化降级模型
    const paintMat = new THREE.MeshStandardMaterial({
      name: 'Coachwork',
      color: 0x3b5163,
      metalness: 0.62,
      roughness: 0.28,
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x16222c,
      metalness: 0.2,
      roughness: 0.08,
      transparent: true,
      opacity: 0.78,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0x181d22,
      metalness: 0.3,
      roughness: 0.7,
    });
    const headlightMat = new THREE.MeshStandardMaterial({
      name: 'Led',
      color: 0xf6fbff,
      emissive: 0xeef7ff,
      emissiveIntensity: 1.2,
    });
    const taillightMat = new THREE.MeshStandardMaterial({
      name: 'Tail',
      color: 0x991b1b,
      emissive: 0xff2a36,
      emissiveIntensity: 0.7,
    });
    this.brakeMaterials.push(taillightMat);

    // 下车身
    const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.56, 4.46), paintMat);
    lowerBody.position.set(0, -0.02, 0);
    lowerBody.castShadow = true;
    lowerBody.receiveShadow = true;
    this.fallbackGroup.add(lowerBody);

    // 引擎盖与车顶乘员舱
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.48, 2.25), paintMat);
    cabin.position.set(0, 0.46, 0.14);
    cabin.castShadow = true;
    this.fallbackGroup.add(cabin);

    // 前后挡风玻璃
    const frontGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.48, 0.66), glassMat);
    frontGlass.position.set(0, 0.44, -1.0);
    frontGlass.rotation.set(-0.98, 0, 0);
    this.fallbackGroup.add(frontGlass);

    const rearGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.46, 0.64), glassMat);
    rearGlass.position.set(0, 0.44, 1.28);
    rearGlass.rotation.set(0.96, Math.PI, 0);
    this.fallbackGroup.add(rearGlass);

    // 贯穿式红尾灯条（匹配 ui/ 设计稿特征）
    const tailStrip = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.08, 0.06), taillightMat);
    tailStrip.position.set(0, 0.1, 2.23);
    this.fallbackGroup.add(tailStrip);

    // 前大灯
    const leftLamp = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.1, 0.06), headlightMat);
    leftLamp.position.set(-0.64, 0.06, -2.23);
    const rightLamp = leftLamp.clone();
    rightLamp.position.x = 0.64;
    this.fallbackGroup.add(leftLamp, rightLamp);

    // 后保险杠与双边排气饰框
    const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.18, 0.12), trimMat);
    rearBumper.position.set(0, -0.22, 2.21);
    this.fallbackGroup.add(rearBumper);

    // 左右外后视镜壳
    const leftMirror = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.1, 0.12), paintMat);
    leftMirror.position.set(-0.98, 0.34, -0.78);
    const rightMirror = leftMirror.clone();
    rightMirror.position.x = 0.98;
    this.fallbackGroup.add(leftMirror, rightMirror);

    // 4 只独立车轮
    const tireGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 20);
    tireGeo.rotateZ(Math.PI / 2);
    const rimGeo = new THREE.CylinderGeometry(0.21, 0.21, 0.255, 12);
    rimGeo.rotateZ(Math.PI / 2);
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x191c20, roughness: 0.85 });
    const rimMat = new THREE.MeshStandardMaterial({ color: 0xb7c2cc, metalness: 0.8, roughness: 0.25 });

    for (let i = 0; i < 4; i++) {
      const wg = new THREE.Group();
      const spinGroup = new THREE.Group();
      const tire = new THREE.Mesh(tireGeo, tireMat);
      tire.castShadow = true;
      const rim = new THREE.Mesh(rimGeo, rimMat);
      spinGroup.add(tire, rim);
      wg.add(spinGroup);
      this.fallbackGroup.add(wg);
      this.fallbackWheels.push(wg);
    }
  }

  private buildCockpitInterior(): void {
    const dashMat = cabinFinish(this.light,0x252c34);
    const pillarMat = cabinFinish(this.light,0x1e252e);

    // 石墨色仪表台
    const dash = new THREE.Mesh(new RoundedBoxGeometry(1.84, 0.42, 0.71, 3, 0.065), dashMat);
    dash.position.set(0, 0.176, -0.99);
    this.cockpitRig.add(dash);
    const trim = new THREE.MeshStandardMaterial({ color: 0x596570, metalness: 0.7, roughness: 0.32 });
    for (const side of [-1, 1]) {
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.62, 1.3), dashMat);
      door.position.set(side * 0.81, 0.05, -0.24);
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.012, 1.25), trim);
      strip.position.set(side * 0.81, 0.314, -0.24);
      this.cockpitRig.add(door, strip);
    }
    const dashStrip = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.012, 0.024), trim);
    dashStrip.position.set(0, 0.273, -0.636);
    this.cockpitRig.add(dashStrip);
    for (const x of [-0.688, 0.113, 0.69]) {
      const width = x === 0.113 ? 0.304 : 0.14;
      const vent = new THREE.Mesh(new RoundedBoxGeometry(width,0.067,0.024,2,0.01),pillarMat);
      vent.position.set(x,0.319,-0.632);
      this.cockpitRig.add(vent);
      for (let i = -1; i<=1; i++) {
        const slat = new THREE.Mesh(new THREE.BoxGeometry(width-0.016,0.003,0.012),trim);
        slat.position.set(x,0.319+i*0.016,-0.621);
        this.cockpitRig.add(slat);
      }
    }
    const cowl = new THREE.Mesh(new RoundedBoxGeometry(0.423,0.22,0.27,4,0.054), pillarMat);
    cowl.position.set(-0.38,0.45,-0.902);
    cowl.rotation.x = -0.21;
    this.cockpitRig.add(cowl);

    // 左右 A 柱与顶棚横梁，形成完整前风挡框
    const leftPillar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.9, 0.08), pillarMat);
    leftPillar.position.set(-0.78, 0.72, -0.74);
    leftPillar.rotation.set(0.42, 0, -0.14);
    const rightPillar = leftPillar.clone();
    rightPillar.position.x = 0.78;
    rightPillar.rotation.z = 0.14;
    const roofBeam = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.14, 0.65), pillarMat);
    roofBeam.position.set(0, 1.22, -0.32);
    this.cockpitRig.add(leftPillar, rightPillar, roofBeam);

    // 数字仪表盘屏幕（CanvasTexture 与 HUD 共享同一 speedKmh，确保方向盘上沿完全不遮挡读数）
    const gaugeMat = new THREE.MeshBasicMaterial({ map: this.gaugeTexture, toneMapped: false });
    const gaugeMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.16), gaugeMat);
    gaugeMesh.position.set(-0.38, 0.48, -0.739);
    gaugeMesh.rotation.x = -0.24;
    this.cockpitRig.add(gaugeMesh);

    // 方向盘（随转向角实时旋转）
    const wheelGroup = new THREE.Group();
    wheelGroup.position.set(-0.38, 0.278, -0.49);
    wheelGroup.rotation.x = -0.26;

    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.018, 12, 48), dashMat);
    const seam = new THREE.Mesh(new THREE.TorusGeometry(0.151, 0.002, 5, 48),trim);
    seam.position.z = 0.012;
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.03, 16), pillarMat);
    hub.rotation.x = Math.PI / 2;
    const spokeH = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.025, 0.02), pillarMat);
    const spokeV = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.14, 0.02), pillarMat);
    spokeV.position.y = -0.07;

    const accent = new THREE.Mesh(new THREE.TorusGeometry(0.057, 0.003, 6, 32), trim);
    accent.position.z = 0.016;
    const mark = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.035, 0.035),
      new THREE.MeshBasicMaterial({ color: 0xf5d94e }));
    mark.position.y = 0.165;
    wheelGroup.add(rim, seam, hub, spokeH, spokeV, accent, mark);
    for (const side of [-1,1]) {
      const key = new THREE.Mesh(new RoundedBoxGeometry(0.052,0.039,0.018,2,0.005),trim);
      key.position.set(side*0.108,0,0.007);
      const rocker = new THREE.Mesh(new THREE.BoxGeometry(0.035,0.021,0.005),pillarMat);
      rocker.position.set(side*0.108,0,0.018);
      wheelGroup.add(key,rocker);
    }
    this.steeringWheelMesh = wheelGroup;
    this.cockpitRig.add(wheelGroup);

    const cockpitHands = new CockpitDriverHands({
      rimRadius: 0.165,
      tubeRadius: 0.018,
      rimOffsetZ: 0,
      handScale: 0.93,
    });
    cockpitHands.root.position.copy(wheelGroup.position);
    cockpitHands.root.rotation.x = wheelGroup.rotation.x;
    this.cockpitHands = cockpitHands;
    this.cockpitRig.add(cockpitHands.root);

    this.cockpitRig.visible = false;
  }

  private redrawGauge(
    speedKmh: number,
    reversing = false,
    brakeFailed = false,
    blink = false,
    tireBlowout = false,
    skidding = false,
  ): void {
    const ctx = this.gaugeCtx;
    const w = this.gaugeCanvas.width;
    const h = this.gaugeCanvas.height;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = brakeFailed && blink ? '#2f0a0c' : '#0e161d';
    ctx.fillRect(0, 0, w, h);

    // 外缘刻度与顶部速度弧
    ctx.strokeStyle = brakeFailed ? (blink ? '#ff3a30' : '#99221d') : 'rgba(241, 248, 255, 0.35)';
    ctx.lineWidth = brakeFailed ? 4 : 2;
    ctx.strokeRect(4, 4, w - 8, h - 8);
    for (let i=0; i<=32; i++) {
      const a = Math.PI * (1.18 + 0.64 * i / 32);
      ctx.lineWidth = i % 4 ? 1 : 2;
      ctx.strokeStyle = i > 24 ? '#ff8e78' : '#83929c';
      ctx.beginPath();
      const outer = i % 4 ? 137 : 140;
      ctx.moveTo(w/2 + Math.cos(a)*outer,h + 18 + Math.sin(a)*outer);
      ctx.lineTo(w/2 + Math.cos(a)*134,h + 18 + Math.sin(a)*134);
      ctx.stroke();
    }

    const ratio = Math.min(1, speedKmh / PLAYER_VEHICLES[this.vehicle].maxSpeedKmh);
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(w / 2, h + 18, 128, Math.PI * 1.18, Math.PI * 1.82);
    ctx.stroke();

    ctx.strokeStyle = brakeFailed ? '#ff3630' : speedKmh > 120 ? '#FF8E78' : '#F5D94E';
    ctx.beginPath();
    ctx.arc(w / 2, h + 18, 128, Math.PI * 1.18, Math.PI * (1.18 + 0.64 * ratio));
    ctx.stroke();

    ctx.fillStyle = '#FBFDFF';
    ctx.font = 'italic 700 54px "Chakra Petch", "Bahnschrift", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(speedKmh), w / 2, h / 2 + 4);

    ctx.fillStyle = brakeFailed ? '#ff8070' : '#C0CBCF';
    ctx.font = '600 16px "Chakra Petch", sans-serif';
    ctx.fillText(brakeFailed ? 'BRAKE FAIL' : tireBlowout ? 'TIRE FLAT' : skidding ? 'ESP SLIP' : 'km/h', w / 2, h - 18);
    ctx.fillStyle = brakeFailed ? '#ff6045' : '#fbd955';
    ctx.fillText(brakeFailed ? '!' : reversing ? 'R' : 'D', 36, h / 2 + 4);

    this.gaugeTexture.needsUpdate = true;
  }
}
