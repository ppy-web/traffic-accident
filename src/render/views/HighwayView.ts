import * as THREE from 'three';
import { SeededRandom } from '../../core/rng/SeededRandom';
import { nextTunnelBounds } from '../../core/world/BiomeTimeline';
import { HIGHWAY_SPEC } from '../../core/world/HighwayConfig';
import { segmentAt, type RouteSegment, type SignLegend } from '../../core/world/RouteScript';
import { EXIT_METERS, RAMP_APPROACH, exitSection, tunnelBlockedByInterchange } from '../../core/world/StageTimeline';
import { PitStopBay } from './PitStopBay';
import { nearestPit, PIT_HALF } from '../../core/world/PitStopTimeline';
import { applyRoadCurveToMaterial } from '../effects/RoadCurveShader';
import { ExitRamp } from './ExitRamp';
import { HIGHWAY_FOG_END, HIGHWAY_FOG_MAX, RoadLight, type Landscape } from './Landscape';
import { distanceConfirmationBars, pavement, RoadProjection, roadSurface } from './Pavement';
import { barriers, etcGantry, overheadBillboards, overheadSigns, speedPole, VmsController, vmsGantry } from './RoadFurniture';
import { Scenery, billboardOffset, tunnelCover } from './Scenery';
import { themeAt } from './ScenicRoute';
import { Terrain } from './Terrain';
import { DynamicLife } from './DynamicLife';

const {chunkLength,chunksAhead,chunksBehind} = HIGHWAY_SPEC;
const visibilityBase = HIGHWAY_FOG_END + chunkLength/2 + 15;
const visibilityMax = HIGHWAY_FOG_MAX + chunkLength/2 + 15;
const MAX_CACHED_SECTIONS = 12;

/** 根据绝对路段选择画面，回放、倒车和浮动原点切换时不闪变。 */
export function billboardVariant(index: number, count: number): number {
  if (count <= 0) return -1;
  const rng = new SeededRandom(Math.imul(index, 0x45d9f3b) + 168);
  return Math.floor(rng.next() * count);
}

interface SectionEntry {
  group: THREE.Group;
  forest: THREE.InstancedMesh;
  solar?: THREE.Object3D;
  sign?: THREE.Group;
  billboard?: THREE.Group;
  posterIndex: number;
  key: number;
  interchange: boolean;
  disposableGeos: THREE.BufferGeometry[];
}

/** 使用绝对里程索引分段。S3 引入 12 段 LRU 缓存与空闲帧预建，支撑 0–30 km+ 多地貌路线剧本。 */
const GANTRY_Z = -38;

export class HighwayView {
  readonly root = new THREE.Group();
  readonly light = new RoadLight();
  readonly projection = new RoadProjection();
  readonly vms = new VmsController();
  readonly dynamicLife = new DynamicLife();
  private readonly sections = new Map<string, SectionEntry>();
  private readonly rails = barriers('all',true,this.light);
  private openRails?: THREE.Group;
  private hedges?: THREE.Group;
  private readonly pit = new PitStopBay();
  private readonly exit: ExitRamp;
  inInterchange = false;
  passingEtc = false;
  private hasTunnel = false;
  private readonly signs = overheadSigns(this.light,this.projection);
  private readonly legendSigns = new Map<string, THREE.Group>();
  private readonly etcProto: THREE.Group;
  private readonly vmsProto: THREE.Group;
  private readonly speedPoleProto: THREE.Group;
  private readonly distBarsProto: THREE.Group;
  private billboards: THREE.Group[];
  private readonly surfaces = {
    open: roadSurface('open'), bridge: roadSurface('bridge'), tunnel: roadSurface('tunnel'),
    tunnelEntrance: roadSurface('tunnel','entrance'), tunnelExit: roadSurface('tunnel','exit'),
  };
  private readonly asphalt: THREE.MeshStandardMaterial;
  private readonly mirrorRoad: THREE.Mesh;
  private readonly terrain: Terrain;
  private readonly scenery: Scenery;
  private prebuildQueue: { seg: RouteSegment; interchange: boolean; gap: boolean; cacheKey: string }[] = [];
  private prebuildScheduled = false;
  private prebuiltFrom = NaN;
  detail = 1;

  constructor(maps: Landscape = {}) {
    this.root.name = 'HighwayRoot';
    this.exit = new ExitRamp(maps.asphalt);
    this.billboards = overheadBillboards([maps['billboard-gx-blue'],maps['billboard-gx-red'],maps['billboard-tts'],maps['billboard-frog-group']]
      .filter((map): map is THREE.Texture => !!map),this.light);
    this.root.add(this.exit.root, this.pit.root, this.dynamicLife.root);
    this.asphalt = pavement(maps,this.light,this.projection);
    this.terrain = new Terrain();
    this.scenery = new Scenery(this.light);
    this.etcProto = etcGantry(this.light);
    this.vmsProto = vmsGantry(this.vms, this.light);
    this.speedPoleProto = speedPole(this.light);
    this.distBarsProto = distanceConfirmationBars();
    // 后视镜分辨率较小，同步显示同一套标线，省略微表面法线和多层沥青采样，但共享弯道弯曲。
    this.mirrorRoad = new THREE.Mesh(this.surfaces.open,applyRoadCurveToMaterial(new THREE.MeshLambertMaterial({
      map:this.asphalt.map,color:0xededed,
    })));
    this.mirrorRoad.position.y = 0.01;
    this.mirrorRoad.layers.set(4);
    this.mirrorRoad.frustumCulled = false;
  }

  setWeather(_weather: import('../../core/world/WeatherTimeline').Weather,
    car: THREE.Object3D, origin: number, lamps: boolean): void {
    this.projection.update(car,origin,lamps);
  }

  setVmsMessage(text: string, color = '#ffb020'): void {
    this.vms.setMessage(text, color);
  }

  /** 预建代表性的洞口与起始段，随首屏道路一起预热。保留网格供后续流式复用。 */
  prepare(playerZ: number): void {
    this.exit.update(EXIT_METERS[0],playerZ,visibilityBase);
    this.pit.update(nearestPit(0),playerZ,visibilityBase);
    this.light.reflect(this.exit.root);
    this.light.reflect(this.pit.root);
    this.update(-nextTunnelBounds(0).enterS - chunkLength/2,0);
    this.update(playerZ,0);
  }

  // 可视距离内至多有一条隧道。出入口外的车辆也要按各自里程判断遮雨。
  readonly shelterAt = (s: number): number => this.hasTunnel ? tunnelCover(s) : 0;

  private makeCacheKey(seg: RouteSegment, interchange: boolean, gap: boolean): string {
    return String(4 * seg.chunkIndex + (interchange ? 2 : 0) + (gap ? 1 : 0));
  }

  private touchSection(cacheKey: string, entry: SectionEntry): void {
    this.sections.delete(cacheKey);
    this.sections.set(cacheKey, entry);
  }

  private evictIfNeeded(): void {
    while (this.sections.size > MAX_CACHED_SECTIONS) {
      let evictedKey: string | null = null;
      for (const [k, entry] of this.sections) {
        if (!entry.group.visible) {
          evictedKey = k;
          break;
        }
      }
      if (!evictedKey) break;
      const entry = this.sections.get(evictedKey)!;
      this.sections.delete(evictedKey);
      this.root.remove(entry.group);
      entry.forest.dispose();
      for (const geo of entry.disposableGeos) geo.dispose();
    }
  }

  private schedulePrebuild(): void {
    if (this.prebuildScheduled || this.prebuildQueue.length === 0) return;
    this.prebuildScheduled = true;
    const run = () => {
      this.prebuildScheduled = false;
      const next = this.prebuildQueue.shift();
      if (!next) return;
      if (!this.sections.has(next.cacheKey)) {
        const built = this.build(next.seg, next.interchange, next.gap);
        built.group.visible = false;
        this.sections.set(next.cacheKey, built);
        this.root.add(built.group);
        this.evictIfNeeded();
      }
      if (this.prebuildQueue.length > 0) this.schedulePrebuild();
    };
    const ric = (globalThis as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => void }).requestIdleCallback;
    requestAnimationFrame(() => {
      if (typeof ric === 'function') ric(run, { timeout: 120 });
      else run();
    });
  }

  update(playerZ: number, origin: number, speedKmh = 80, distance: number | null = null): void {
    const current = Math.floor((origin-playerZ)/chunkLength);
    const speedFactor = THREE.MathUtils.clamp((speedKmh - 120) / 129, 0, 1);
    const visibility = visibilityBase + speedFactor * (visibilityMax - visibilityBase);
    for (const child of this.root.children) {
      if (child !== this.dynamicLife.root) child.visible = false;
    }
    this.inInterchange = false;
    this.passingEtc = false;
    this.hasTunnel = false;
    const pitZ = this.pit.update(distance, playerZ, visibility);
    const splitZ = this.exit.update(distance, playerZ, visibility);

    for (let i=-chunksBehind;i<=chunksAhead;i++) {
      const index = current+i;
      const z = origin-(index+0.5)*chunkLength;
      if (Math.abs(z-playerZ)>=visibility) continue;
      const seg = segmentAt(index);
      const near = z + chunkLength / 2, far = z - chunkLength / 2;
      const stageCenter = distance === null ? null : distance + playerZ - z;
      const interchange = this.atIntersection(seg,stageCenter);
      const pitGap = pitZ !== null && near > pitZ - PIT_HALF && far < pitZ + PIT_HALF;
      const gap = pitGap || splitZ !== null && near > splitZ + .001 && far < splitZ + RAMP_APPROACH - .001;
      if (pitGap) this.pit.bridgeGap(near, far);
      else if (gap) this.exit.bridgeGap(z);
      if (index === current) this.inInterchange = interchange;
      if (!interchange && seg.hasEtcGantry) {
        const passed = z + GANTRY_Z - playerZ;
        if (passed >= 0 && passed < 65) this.passingEtc = true;
      }
      if (seg.hasTunnel && !interchange) this.hasTunnel = true;

      const cacheKey = this.makeCacheKey(seg, interchange, gap);
      let section = this.sections.get(cacheKey);
      if (!section) {
        section = this.build(seg, interchange, gap);
        this.sections.set(cacheKey, section);
        this.root.add(section.group);
      } else {
        this.touchSection(cacheKey, section);
      }
      section.group.position.z = z;
      section.group.visible = true;
      if (section.sign) section.sign.visible = !this.exit.overlapsSign(z + section.sign.position.z);
      if (section.billboard) {
        if (section.posterIndex !== index) {
          const variant = billboardVariant(index, section.billboard.children.length);
          section.billboard.children.forEach((poster, pIdx) => { poster.visible = pIdx === variant; });
          section.posterIndex = index;
        }
        section.billboard.visible = !this.exit.overlapsSign(z + section.billboard.position.z);
      }
      const nearestEdge = Math.max(0, Math.abs(z-playerZ)-chunkLength/2);
      section.forest.visible = nearestEdge < visibility*(this.detail >= .6 ? .86 : .62);
      if (section.solar) section.solar.visible = this.detail > .2;
    }

    this.evictIfNeeded();

    if (this.prebuiltFrom !== current) {
      this.prebuiltFrom = current;
      this.prebuildQueue.length = 0;
      for (const offset of [3, -3, 4, 5]) {
        const seg = segmentAt(current + offset);
        const centerS = (seg.chunkIndex + .5)*chunkLength;
        const stageCenter = distance === null ? null : distance + playerZ + centerS - origin;
        const interchange = this.atIntersection(seg,stageCenter);
        const gap = stageCenter !== null && (Math.abs(nearestPit(stageCenter)-stageCenter) < PIT_HALF+chunkLength/2 ||
          EXIT_METERS.some(exit => stageCenter > exit-RAMP_APPROACH-chunkLength/2 && stageCenter < exit+chunkLength/2));
        const cacheKey = this.makeCacheKey(seg, interchange, gap);
        if (!this.sections.has(cacheKey)) this.prebuildQueue.push({ seg, interchange, gap, cacheKey });
      }
      this.schedulePrebuild();
    }
  }

  private atIntersection(seg: RouteSegment, stageCenter: number | null): boolean {
    if (stageCenter === null) return false;
    const s = (seg.chunkIndex+.5)*chunkLength;
    return seg.hasTunnel ? tunnelBlockedByInterchange(stageCenter + nextTunnelBounds(s).centerS - s)
      : exitSection(stageCenter,seg.hasOverpass);
  }

  setBillboards(textures: readonly THREE.Texture[]): void {
    if (!textures.length) return;
    this.billboards = overheadBillboards(textures,this.light);
    for (const poster of this.billboards) this.light.reflect(poster);
    for (const section of this.sections.values()) {
      if (section.interchange || section.billboard) continue;
      const offset = billboardOffset(section.key);
      if (offset === null) continue;
      const billboard = new THREE.Group();
      billboard.name = 'OverheadBillboard';
      billboard.position.z = offset;
      billboard.add(...this.billboards.map(poster => poster.clone()));
      section.group.add(billboard);
      section.billboard = billboard;
      section.posterIndex = NaN;
    }
  }

  private getSignForLegend(legend: SignLegend): THREE.Group {
    const k = `${legend.code}:${legend.left}:${legend.right}`;
    let sign = this.legendSigns.get(k);
    if (!sign) {
      sign = this.signs.forLegend(legend);
      this.light.reflect(sign);
      this.legendSigns.set(k, sign);
    }
    return sign.clone();
  }

  private build(seg: RouteSegment, interchange: boolean, gap: boolean): SectionEntry {
    const { key, routeBiome } = seg;
    const {group, forest} = this.terrain.build(key, interchange);
    group.name = `Highway-${routeBiome}-${key}`;

    // 仅回收此段新建的地形/景观几何体；跳过共享的植被原型与道路表面
    const disposableGeos: THREE.BufferGeometry[] = [];
    group.traverse(obj => {
      if (obj instanceof THREE.Mesh && obj.geometry instanceof THREE.BufferGeometry && obj !== forest) {
        disposableGeos.push(obj.geometry);
      }
    });

    const kind = interchange ? 'open' : seg.isTunnelEntrance ? 'tunnelEntrance'
      : seg.isTunnelExit ? 'tunnelExit' : seg.hasTunnel ? 'tunnel' : seg.hasOverpass ? 'bridge' : 'open';
    const road = new THREE.Mesh(this.surfaces[kind],this.asphalt);
    road.position.y = 0.01;
    road.renderOrder = 1;
    road.receiveShadow = true;
    road.layers.set(3);
    road.frustumCulled = false;
    const useHedges = seg.hasFarmland && themeAt((key + 0.5) * chunkLength) === 'terraces';
    const rails = gap ? this.openRails ??= barriers('skipRight',true,this.light)
      : useHedges ? this.hedges ??= barriers('all',true,this.light,true) : this.rails;
    group.add(road,this.mirrorRoad.clone(),rails.clone());

    const sceneGroup = this.scenery.build(key, seg.hasSolarBarrier, interchange);
    sceneGroup.traverse(obj => {
      if (obj instanceof THREE.Mesh && obj.geometry instanceof THREE.BufferGeometry) {
        disposableGeos.push(obj.geometry);
      }
    });
    group.add(sceneGroup);

    if (!interchange) {
      // S4: ETC 门架、LED 可变情报板、测速杆、车距确认标线
      if (seg.hasEtcGantry) {
        const etc = this.etcProto.clone();
        etc.position.z = GANTRY_Z;
        group.add(etc);
      }
      if (seg.hasVms) {
        const vms = this.vmsProto.clone();
        vms.position.z = 52;
        group.add(vms);
      }
      if (seg.hasSpeedPole) {
        const pole = this.speedPoleProto.clone();
        pole.position.z = -18;
        group.add(pole);
      }
      if (seg.hasDistanceMarkings) {
        group.add(this.distBarsProto.clone());
      }
    }

    let sign: THREE.Group | undefined;
    if (!interchange && seg.signLegend) {
      const direction = [2,11].includes(key) ? -1 : 1;
      sign = this.getSignForLegend(seg.signLegend);
      if (direction === -1) sign.rotation.y = Math.PI;
      if (key === 0) sign.position.z = 18;
      group.add(sign);
    }

    let billboard: THREE.Group | undefined;
    const offset = billboardOffset(key);
    if (!interchange && offset !== null && this.billboards.length) {
      billboard = new THREE.Group();
      billboard.name = 'OverheadBillboard';
      billboard.position.z = offset;
      billboard.add(...this.billboards.map(poster => poster.clone()));
      group.add(billboard);
    }

    this.light.reflect(group);
    return {group,forest,solar:group.getObjectByName('Solar'),sign,billboard,posterIndex: NaN,key,interchange,disposableGeos};
  }
}
