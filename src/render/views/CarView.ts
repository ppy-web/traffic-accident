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
import { VehicleRims } from './VehicleRims';
import { paintLayers } from './vehicles/VehicleMaterials';
import { drawPlateCanvas, plateTexture, SedanDisplays } from './SedanDisplays';
import { defaultPlate, formatPlate, type PlateConfig } from '../../core/PlateFilter';
import type { ModelMode } from '../../app/UIStore';
import { finishColors, garageModel, type Finish, type GarageModel, type RimStyle, type VehicleDetail } from '../../app/Garage';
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
  if (vehicle === 'macaron') {
    return { position: [-.32, .54 + .006 - rideHeight(spec), .01], scale: .4 };
  }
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
  private lastPlateKey = '沪A·CD080|blue';
  private readonly patrolLights = new PoliceLights();
  private readonly reverseLamps = new THREE.Group();
  private readonly policePaint: ((active: boolean) => void)[] = [];
  private readonly sedanPolicePaint: Partial<Record<VehicleDetail, ReturnType<typeof bindPolicePaint>>> = {};
  private vehicle: PlayerVehicle = 'sedan-v1';
  private readonly bodies = new Map<BlenderVehicle, PlayerBody>();
  private body?: PlayerBody | BlenderBody;
  private readonly cockpits = new Map<PlayerVehicle, BlenderCockpit>();
  private readonly importedBodies = new Map<BlenderVehicle, Partial<Record<VehicleDetail, BlenderBody>>>();
  private v800KoiMap?: THREE.Texture;
  private detail: VehicleDetail = 'standard';
  private readonly sedanRigs: Partial<Record<VehicleDetail, SedanRig>> = {};
  private _modelRevision = 0;
  private readonly rims = new VehicleRims();
  private manualFallback = false;
  private lastPose?: { prev: VehiclePose; curr: VehiclePose; alpha: number; preview: boolean; time?: number };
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

  private get mode(): ModelMode {
    return !this.manualFallback && this.isGlbLoaded ? 'glb' : 'fallback';
  }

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

  private get activeSedanRig(): SedanRig | undefined {
    return this.sedanRigs[this.detail] ?? this.sedanRigs.standard ?? this.sedanRigs.light;
  }

  private get visibleSedan(): SedanRig | undefined {
    return !this.manualFallback && garageModel(this.vehicle) === 'sedan-v1' ? this.activeSedanRig : undefined;
  }

  private getBlenderBody(id: BlenderVehicle): BlenderBody | undefined {
    const variants = this.importedBodies.get(id);
    return variants?.[this.detail] ?? variants?.standard ?? variants?.light;
  }

  private syncSedanVisibility(): void {
    const active = this.activeSedanRig;
    for (const rig of Object.values(this.sedanRigs)) rig.root.visible = rig === active;
  }

  private applyPolicePaint(active: boolean): void {
    for (const apply of this.policePaint) apply(active);
    for (const apply of Object.values(this.sedanPolicePaint)) apply?.(active);
  }

  private positionDriver(): void {
    const rigEye = this.activeSedanRig?.eye;
    const { position, scale } = driverSeatTransform(this.vehicle, this.mode === 'glb' && !!rigEye ? 'glb' : 'fallback', rigEye);
    this.driverRig.position.set(position[0], position[1], position[2]);
    this.driverRig.scale.setScalar(scale);
  }

  get isGlbLoaded(): boolean {
    return this.hasVehicleBody(garageModel(this.vehicle));
  }

  get currentMode(): ModelMode {
    return this.mode;
  }

  get modelRevision(): number {
    return this._modelRevision;
  }

  setRimStyle(style: RimStyle): void {
    const owner = this.visibleSedan?.root ?? (this.body instanceof BlenderBody ? this.body.root : undefined);
    if (this.rims.apply(owner,garageModel(this.vehicle),style)) this._modelRevision++;
  }

  get activeDetail(): VehicleDetail | 'fallback' {
    if (this.vehicle === 'sedan-v1' || this.vehicle === 'police') {
      return this.mode === 'glb' && this.activeSedanRig ? this.activeSedanRig.detail : 'fallback';
    }
    return this.body instanceof BlenderBody ? this.body.detail : 'fallback';
  }

  hasVehicleBody(id: GarageModel, detail?: VehicleDetail): boolean {
    if (id === 'sedan-v1') {
      return detail ? !!this.sedanRigs[detail] : !!(this.sedanRigs.standard || this.sedanRigs.light);
    }
    const variants = this.importedBodies.get(id);
    return detail ? !!variants?.[detail] : !!(variants?.standard || variants?.light);
  }

  hasCockpit(id: GarageModel): boolean {
    return id === 'sedan-v1' || this.cockpits.has(id);
  }

  installSedanModel(template: THREE.Object3D, detail: VehicleDetail = 'standard'): THREE.Group {
    const existing = this.sedanRigs[detail];
    if (existing) return existing.root;
    const rig = new SedanRig(template, this.glbWrapper, this.bodyDamage, this.displays, this.plate, this.light, detail);
    const paint = bindPolicePaint(rig.root, 0);
    this.light.reflect(rig.root);
    const plates: THREE.MeshStandardMaterial[] = [];
    rig.root.traverse(mesh => {
      if (mesh instanceof THREE.Mesh && mesh.material.name === 'Plate') plates.push(mesh.material);
    });
    const apply = (active: boolean) => {
      paint(active);
      for (const mat of plates) mat.map = active ? this.policePlate : this.plate;
    };
    this.sedanPolicePaint[detail] = Object.assign(apply, { dispose:paint.dispose });
    apply(this.vehicle === 'police');
    // 共享的驾驶舱坐标，公仔底座贴近中控屏正上方，避开屏幕遮挡。
    if (!this.dashboardMount.lengthSq()) this.dashboardMount.set(0.035, rig.eye.y - 0.155, rig.eye.z - 0.77);
    const before = this.visibleSedan;
    this.sedanRigs[detail] = rig;
    this.syncSedanVisibility();
    if (before !== this.visibleSedan) this.refreshSedan();
    return rig.root;
  }

  private refreshSedan(): void {
    const rig = this.visibleSedan;
    if (rig && this.lastPose) {
      rig.update(this.lastPose.prev, this.lastPose.curr, this.lastPose.alpha);
      rig.setLights();
    }
    this.positionDriver();
    this.setCameraPerspective(this.inside);
    this._modelRevision++;
  }

  installBlenderBody(
    id: BlenderVehicle,
    template: THREE.Group,
    detail: VehicleDetail = 'standard',
    extraMap?: THREE.Texture,
  ): BlenderBody {
    let variants = this.importedBodies.get(id);
    if (!variants) this.importedBodies.set(id, variants = {});
    const existing = variants[detail];
    if (existing) return existing;
    if (id === 'v800' && extraMap) this.v800KoiMap = extraMap;
    const koiMap = extraMap ?? (id === 'v800' ? this.v800KoiMap : undefined);
    const next = new BlenderBody(id, template, this.bodyDamage, this.light, koiMap, detail);
    next.setPlateTexture(this.plate);
    variants[detail] = next;
    if (this.vehicle === id && !this.manualFallback && this.getBlenderBody(id) === next) this.swapBody(next);
    return next;
  }

  private swapBody(next: BlenderBody): void {
    if (this.body === next) return;
    if (this.body instanceof BlenderBody) next.copyStateFrom(this.body);
    this.body?.root.removeFromParent();
    this.body = next;
    this.root.add(next.root);
    if (this.lastPose) {
      const {prev,curr,alpha,preview,time} = this.lastPose;
      next.update(prev,curr,alpha,preview,time);
    }
    this.setCameraPerspective(this.inside);
    this._modelRevision++;
  }

  installBlenderCockpit(id: BlenderVehicle, template: THREE.Object3D, thumbnail?: string): BlenderCockpit {
    const existing = this.cockpits.get(id);
    if (existing) return existing;
    const cockpit = new BlenderCockpit(id, template, this.light, thumbnail);
    cockpit.setPaint(this.paint, this.accentPaint);
    this.cockpits.set(id, cockpit);
    this.root.add(cockpit.root);
    if (this.vehicle === id) {
      this.setCameraPerspective(this.inside);
      this._modelRevision++;
    }
    return cockpit;
  }

  private get activeCockpit() {
    return !this.manualFallback ? this.cockpits.get(this.vehicle) : undefined;
  }

  setDetail(reduced: boolean): void {
    const requested = reduced ? 'light' : 'standard';
    if (this.detail === requested) return;
    const prev = this.visibleSedan;
    this.detail = requested;
    this.syncSedanVisibility();
    if (prev !== this.visibleSedan) this.refreshSedan();
    if (!this.manualFallback && this.vehicle !== 'sedan-v1' && this.vehicle !== 'police') {
      const target = this.getBlenderBody(this.vehicle);
      if (target) this.swapBody(target);
    }
  }

  /** 按 LRU 淘汰未使用的非当前车型，释放 GPU 几何、材质和专属贴图。 */
  evictVehicle(id: GarageModel, disposeGeometries = true): void {
    if (garageModel(this.vehicle) === id) return;
    if (id === 'sedan-v1') {
      for (const detail of ['standard', 'light'] as const) {
        const rig = this.sedanRigs[detail];
        if (rig) this.rims.detach(rig.root);
        this.sedanPolicePaint[detail]?.dispose();
        this.sedanRigs[detail]?.dispose(disposeGeometries, this.mirrorFeed);
        delete this.sedanRigs[detail];
        delete this.sedanPolicePaint[detail];
      }
      return;
    }
    this.bodies.get(id)?.dispose();
    this.bodies.delete(id);
    const variants = this.importedBodies.get(id);
    if (variants) {
      for (const body of Object.values(variants)) {
        if (body) this.rims.detach(body.root);
        body?.dispose(disposeGeometries);
      }
      this.importedBodies.delete(id);
    }
    const cockpit = this.cockpits.get(id);
    if (cockpit) {
      cockpit.dispose(disposeGeometries, this.mirrorFeed);
      this.cockpits.delete(id);
    }
    if (id === 'v800' && this.v800KoiMap) {
      this.v800KoiMap.dispose();
      this.v800KoiMap = undefined;
    }
  }

  /** 释放指定车型的非当前精度版本（至少保留一份可用精度，绝不释放正在渲染的模型）。 */
  evictDetail(id: GarageModel, detail: VehicleDetail, disposeGeometries = true): void {
    const other: VehicleDetail = detail === 'standard' ? 'light' : 'standard';
    if (id === 'sedan-v1') {
      if (!this.sedanRigs[detail] || !this.sedanRigs[other]) return;
      if (garageModel(this.vehicle) === 'sedan-v1' && this.activeSedanRig === this.sedanRigs[detail]) return;
      this.rims.detach(this.sedanRigs[detail]!.root);
      this.sedanPolicePaint[detail]?.dispose();
      this.sedanRigs[detail]!.dispose(disposeGeometries, this.mirrorFeed);
      delete this.sedanRigs[detail];
      delete this.sedanPolicePaint[detail];
      return;
    }
    const variants = this.importedBodies.get(id);
    if (!variants?.[detail] || !variants[other]) return;
    if (this.body === variants[detail]) return;
    this.rims.detach(variants[detail]!.root);
    variants[detail]!.dispose(disposeGeometries);
    delete variants[detail];
  }

  private readonly shiftedEye = new THREE.Vector3();
  get cockpitEye(): THREE.Vector3 | undefined {
    if (this.activeCockpit) return this.activeCockpit.eye;
    const eye = this.visibleSedan?.eye;
    return eye && this.shiftedEye.copy(eye).add(this.glbWrapper.position);
  }

  private getBody(id: BlenderVehicle): PlayerBody {
    // 等待下载和加载失败时都用轻量几何，避免先构造一次高精度程序化车身。
    let body = this.bodies.get(id);
    if (!body) {
      body = new PlayerBody(PLAYER_VEHICLES[id],this.bodyDamage,true);
      this.light.reflect(body.root);
      this.bodies.set(id,body);
    }
    return body;
  }

  setVehicle(id: PlayerVehicle): void {
    if (this.vehicle === id) return;
    this.mountVehicle(id);
  }

  private mountVehicle(id: PlayerVehicle): void {
    this.cockpits.get(this.vehicle)?.setVisible(false);
    this.vehicle = id;
    this.cockpits.get(id)?.setPaint(this.paint, this.accentPaint);
    this.applyPolicePaint(id === 'police');
    if (this.body) this.root.remove(this.body.root);
    this.body = undefined;
    const offset = this.spec.cabOffset;
    this.glbWrapper.position.set(offset?.x ?? 0, offset?.y ?? 0, offset?.z ?? 0);
    this.cockpitRig.position.copy(this.glbWrapper.position);
    if (id !== 'sedan-v1' && id !== 'police') {
      this.body = (!this.manualFallback && this.getBlenderBody(id)) || this.getBody(id);
      this.root.add(this.body.root);
    }
    this.syncSedanVisibility();
    this.alignContact();
    this.positionDriver();
    this.setCameraPerspective(this.inside);
  }

  get spec() { return PLAYER_VEHICLES[this.vehicle]; }

  setMode(mode: ModelMode): void {
    this.manualFallback = mode === 'fallback' && this.isGlbLoaded;
    this.mountVehicle(this.vehicle);
    this._modelRevision++;
  }

  setCameraPerspective(isCockpit: boolean, inTransit = false, studio = false): void {
    this.inside = isCockpit;
    const cockpit = this.activeCockpit;
    const useSedanGlb = !!this.visibleSedan;
    const feed = studio ? undefined : this.mirrorFeed;
    this.cockpits.get(this.vehicle)?.setVisible(!!cockpit && isCockpit && !inTransit, feed);
    this.bobble.root.visible = isCockpit && !inTransit;
    if (cockpit) this.bobble.root.position.copy(cockpit.dashboardMount);
    else {
      if (useSedanGlb) this.bobble.root.position.copy(this.dashboardMount);
      else this.bobble.root.position.set(0.11, 0.386, -0.94);
      this.bobble.root.position.add(this.glbWrapper.position);
    }
    this.edge.visible = !studio && this.showEdge && isCockpit && !inTransit;
    if (this.edge.visible) {
      const eye = this.cockpitEye ?? this.spec.cockpitCameraOffset;
      this.edge.position.set(0,eye.y-(useSedanGlb || cockpit ? .24 : .32),eye.z-1.16);
    }
    this.driverRig.visible = !inTransit && !isCockpit;
    this.patrolLights.root.visible = this.vehicle === 'police' && !isCockpit && !inTransit;
    this.patrolLights.root.position.y = useSedanGlb ? 1.565-rideHeight(this.spec) : .755;
    this.cockpitRig.visible = !inTransit && isCockpit && !cockpit && !useSedanGlb;
    this.contact.visible = !isCockpit;
    if (this.body) this.body.root.visible = !inTransit && !isCockpit;
    this.glbWrapper.visible = !inTransit && useSedanGlb && !cockpit && (!this.body || isCockpit);
    this.fallbackGroup.visible = !this.body && !inTransit && !isCockpit && !useSedanGlb;
    this.activeSedanRig?.setInside(useSedanGlb && isCockpit && !inTransit,feed);
    if (isCockpit && !inTransit && this.hands) this.hands.root.visible = !studio;
    this.bodyDamage.setView(!studio && isCockpit && !inTransit, useSedanGlb || !!cockpit, cockpit?.eye);
  }

  /** 仅预编译已载入的车型，不再在启动时提前实例化未选中的备用车身。 */
  prepareBodies(renderer: THREE.WebGLRenderer,camera: THREE.Camera,scene: THREE.Scene): void {
    try {
      this.applyPolicePaint(true);
      renderer.compile(this.root,camera,scene);
      this.applyPolicePaint(false);
      renderer.compile(this.root,camera,scene);
    } finally {
      this.applyPolicePaint(this.vehicle==='police');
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
    if (studio) {
      this.bodyDamage.weather.value.set(
        this.studioPreset === 'dusk' ? 1 : 0,
        this.studioPreset === 'neon' ? 1 : 0,
        0,
        0,
      );
    } else {
      this.bodyDamage.weather.value.set(light.dusk.value,light.night.value,light.aurora.value,
        reducedMotion || !glass ? 0 : light.rain.value);
    }
    this.bodyDamage.cover.value = cover;
    // 把浮动坐标还原到树带和灯具的公共周期，避免移动物理原点时高光跳动。
    this.bodyDamage.origin.value = (s+this.root.position.z)%200;
    const rise = this.root.position.y-rideHeight(this.spec);
    this.shade.opacity = studio ? .91 : (.94-.31*cover)*(1-THREE.MathUtils.smoothstep(rise,.05,1.75));
    if (this.glbWrapper.visible) this.visibleSedan?.setLights();
  }

  private studioPreset: import('../../app/Garage').GarageLightPreset = 'studio';
  setStudioLighting(preset: import('../../app/Garage').GarageLightPreset): void {
    this.studioPreset = preset;
    if (this.bodyDamage.studio.value) {
      this.bodyDamage.weather.value.set(preset === 'dusk' ? 1 : 0, preset === 'neon' ? 1 : 0, 0, 0);
    }
  }

  /** 四车共用一张动态重绘的车牌画布，警用涂装强制锁定警牌，零额外纹理分配。 */
  setPlate(plate?: PlateConfig): void {
    if (this.vehicle === 'police') return;
    const resolved = plate ?? defaultPlate(garageModel(this.vehicle));
    const text = formatPlate(resolved);
    const key = `${text}|${resolved.style}`;
    if (key !== this.lastPlateKey) {
      this.lastPlateKey = key;
      drawPlateCanvas(this.plate.image as HTMLCanvasElement, text, resolved.style === 'green');
      this.plate.needsUpdate = true;
    }
    if (this.body instanceof BlenderBody) {
      this.body.setPlateTexture(this.plate);
    }
  }

  /** 设置车漆质感（亮面/金属/珠光/哑光）与车身贴纸，零额外网格或着色器重编译。 */
  setPaintStyle(
    material: import('../../app/Garage').PaintMaterial = 'gloss',
    sticker: import('../../app/Garage').StickerStyle = 'none',
  ): void {
    const surface = this.bodyDamage.paintSurface.value;
    if (material === 'metallic') surface.set(0.36, -0.05, 1.0, 0);
    else if (material === 'pearl') surface.set(0.18, -0.04, 1.0, 1);
    else if (material === 'matte') surface.set(-0.22, 0.42, 0.08, 0);
    else surface.set(0, 0, 1.0, 0);
    const map: Record<import('../../app/Garage').StickerStyle, number> = {
      none: 0, stripe: 1, frog: 2, judge: 3, num: 4,
    };
    this.bodyDamage.stickerKind.value = this.vehicle === 'police' ? 0 : map[sticker];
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

  syncDamage(damage: Damage, dirt = 0, trip = damage, flutter = 0): void {
    this.bodyDamage.sync(damage, dirt, trip, this.spec.chassisSize, flutter);
  }

  private get hands() {
    return this.activeCockpit?.hands ??
      this.visibleSedan?.driverHands ?? this.cockpitHands;
  }

  updateHorn(pressed: boolean, dt: number, reducedMotion = false): void {
    this.activeCockpit?.updateHorn(pressed, dt, reducedMotion);
    this.visibleSedan?.updateHorn(pressed, dt, reducedMotion);
    if (!this.cockpitHands) return;
    const fallbackActive = !this.activeCockpit && !this.visibleSedan && pressed;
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
    const time = reducedMotion ? undefined : simTime;
    this.lastPose = { prev, curr, alpha, preview, time };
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
    this.reverseLamps.visible = (this.mode === 'fallback' || !this.activeSedanRig) && !!curr.reversing &&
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
    this.body?.update(prev, curr, alpha, preview, time);
    if (this.activeCockpit) {
      this.activeCockpit.update(prev, curr, alpha, meters);
      return;
    }
    if (this.visibleSedan) {
      this.visibleSedan.update(prev,curr,alpha);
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
    const paintMat = new THREE.MeshPhysicalMaterial({
      name: 'Coachwork',
      color: 0x3b5163,
      ...paintLayers['sedan-v1'],
    });
    const glassMat = new THREE.MeshStandardMaterial({
      name: 'Glass',
      color: 0x16222c,
      depthWrite: false,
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
