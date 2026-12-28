import * as THREE from 'three';
import { SeededRandom } from '../../core/rng/SeededRandom';
import { biomeAt, BIOME_LENGTH, BIOMES, TUNNEL_CENTER_PHASE, TUNNEL_CHUNK_COUNT, TUNNEL_CHUNK_KEY } from '../../core/world/BiomeTimeline';
import { HIGHWAY_SPEC } from '../../core/world/HighwayConfig';
import { EXIT_METERS, RAMP_APPROACH, exitSection, tunnelBlockedByInterchange } from '../../core/world/StageTimeline';
import { PitStopBay } from './PitStopBay';
import { nearestPit, PIT_HALF } from '../../core/world/PitStopTimeline';
import { ExitRamp } from './ExitRamp';
import { HIGHWAY_FOG_END, HIGHWAY_FOG_MAX, RoadLight, type Landscape } from './Landscape';
import { pavement, RoadProjection, roadSurface } from './Pavement';
import { barriers, overheadBillboards, overheadSigns } from './RoadFurniture';
import { Scenery, billboardOffset, bridgeAt, tunnelAt, tunnelCover } from './Scenery';
import { Terrain } from './Terrain';

const {chunkLength,chunksAhead,chunksBehind} = HIGHWAY_SPEC;
const period = BIOMES.length * BIOME_LENGTH / chunkLength;
const visibilityBase = HIGHWAY_FOG_END + chunkLength/2 + 15;
const visibilityMax = HIGHWAY_FOG_MAX + chunkLength/2 + 15;

/** 根据绝对路段选择画面，回放、倒车和浮动原点切换时不闪变。 */
export function billboardVariant(index: number, count: number): number {
  if (count <= 0) return -1;
  const rng = new SeededRandom(Math.imul(index, 0x45d9f3b) + 168);
  return Math.floor(rng.next() * count);
}

/** 使用绝对里程索引分段。景观循环长于前后可见范围，原点平移和回放均可复用同一组静态网格。 */
export class HighwayView {
  readonly root = new THREE.Group();
  readonly light = new RoadLight();
  readonly projection = new RoadProjection();
  private readonly sections = new Map<number,ReturnType<HighwayView['build']>>();
  private readonly rails = barriers('all',true,this.light);
  private openRails?: THREE.Group;
  private readonly pit = new PitStopBay();
  private readonly exit: ExitRamp;
  inInterchange = false;
  private hasTunnel = false;
  private readonly signs = overheadSigns(this.light,this.projection);
  private billboards: THREE.Group[];
  private readonly surfaces = {
    open: roadSurface('open'), bridge: roadSurface('bridge'), tunnel: roadSurface('tunnel'),
    tunnelEntrance: roadSurface('tunnel','entrance'), tunnelExit: roadSurface('tunnel','exit'),
  };
  private readonly asphalt: THREE.MeshStandardMaterial;
  private readonly mirrorRoad: THREE.Mesh;
  private readonly terrain: Terrain;
  private readonly scenery: Scenery;
  detail = 1;

  constructor(maps: Landscape = {}) {
    this.root.name = 'HighwayRoot';
    this.exit = new ExitRamp(maps.asphalt);
    this.billboards = overheadBillboards([maps['billboard-gx-blue'],maps['billboard-gx-red'],maps['billboard-tts'],maps['billboard-frog-group']]
      .filter((map): map is THREE.Texture => !!map),this.light);
    this.root.add(this.exit.root, this.pit.root);
    this.asphalt = pavement(maps,this.light,this.projection);
    this.terrain = new Terrain(maps,this.light);
    this.scenery = new Scenery(maps.asphalt,maps['day-sky'],this.light);
    // 后视镜分辨率较小，同步显示同一套标线，省略微表面法线和多层沥青采样。
    this.mirrorRoad = new THREE.Mesh(this.surfaces.open,new THREE.MeshLambertMaterial({
      map:this.asphalt.map,color:0xededed,
    }));
    this.mirrorRoad.position.y = 0.01;
    this.mirrorRoad.layers.set(4);
  }

  setWeather(weather: import('../../core/world/WeatherTimeline').Weather,
    car: THREE.Object3D, origin: number, lamps: boolean): void {
    this.terrain.setLight(weather.night);
    this.projection.update(car,origin,lamps);
  }

  /** 预建代表性的洞口与平原，随首屏道路一起预热。保留网格供后续流式复用。 */
  prepare(playerZ: number): void {
    // 出口与快修站首现时往往恰逢天气过渡，提前创建共用的匝道、补栏与标牌材质。
    this.exit.update(EXIT_METERS[0],playerZ,visibilityBase);
    this.pit.update(nearestPit(0),playerZ,visibilityBase);
    this.light.reflect(this.exit.root);
    this.light.reflect(this.pit.root);
    this.update(-(TUNNEL_CHUNK_KEY+.5)*chunkLength,0);
    this.update(playerZ,0);
  }

  // 可视距离内至多有一条隧道。出入口外的车辆也要按各自里程判断遮雨。
  readonly shelterAt = (s: number): number => this.hasTunnel ? tunnelCover(s) : 0;

  update(playerZ: number, origin: number, speedKmh = 80, distance: number | null = null): void {
    const current = Math.floor((origin-playerZ)/chunkLength);
    const speedFactor = THREE.MathUtils.clamp((speedKmh - 120) / 129, 0, 1);
    const visibility = visibilityBase + speedFactor * (visibilityMax - visibilityBase);
    for (const child of this.root.children) child.visible = false;
    this.inInterchange = false;
    this.hasTunnel = false;
    const pitZ = this.pit.update(distance, playerZ, visibility);
    const splitZ = this.exit.update(distance, playerZ, visibility);
    for (let i=-chunksBehind;i<=chunksAhead;i++) {
      const index = current+i;
      const z = origin-(index+0.5)*chunkLength;
      if (Math.abs(z-playerZ)>=visibility) continue;
      const key = ((index%period)+period)%period;
      const near = z + chunkLength / 2, far = z - chunkLength / 2;
      const stageCenter = distance === null ? null : distance + playerZ - z;
      const interchange = stageCenter !== null && (tunnelAt(key)
        ? tunnelBlockedByInterchange(stageCenter + TUNNEL_CENTER_PHASE - (key + 0.5) * chunkLength)
        : exitSection(stageCenter, bridgeAt(key)));
      const pitGap = pitZ !== null && near > pitZ - PIT_HALF && far < pitZ + PIT_HALF;
      const gap = pitGap || splitZ !== null && near > splitZ + .001 && far < splitZ + RAMP_APPROACH - .001;
      if (pitGap) this.pit.bridgeGap(near, far);
      else if (gap) this.exit.bridgeGap(z);
      if (index === current) this.inInterchange = interchange;
      if (tunnelAt(key) && !interchange) this.hasTunnel = true;
      const sectionId = key + (gap ? 2 : interchange ? 1 : 0) * period;
      let section = this.sections.get(sectionId);
      if (!section) {
        section = this.build(key, interchange, gap);
        this.sections.set(sectionId,section);
        this.root.add(section.group);
      }
      section.group.position.z = z;
      section.group.visible = true;
      if (section.sign) section.sign.visible = !this.exit.overlapsSign(z + section.sign.position.z);
      if (section.billboard) {
        if (section.posterIndex !== index) {
          const variant = billboardVariant(index, section.billboard.children.length);
          section.billboard.children.forEach((poster, i) => { poster.visible = i === variant; });
          section.posterIndex = index;
        }
        section.billboard.visible = !this.exit.overlapsSign(z + section.billboard.position.z);
      }
      section.forest.visible = this.detail>=0.6;
    }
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

  private build(key: number, interchange: boolean, gap: boolean) {
    const {group, forest} = this.terrain.build(key, interchange);
    group.name = 'Highway-'+key;
    const kind = interchange ? 'open' : key === TUNNEL_CHUNK_KEY ? 'tunnelEntrance'
      : key === TUNNEL_CHUNK_KEY + TUNNEL_CHUNK_COUNT - 1 ? 'tunnelExit'
      : tunnelAt(key) ? 'tunnel' : bridgeAt(key) ? 'bridge' : 'open';
    const road = new THREE.Mesh(this.surfaces[kind],this.asphalt);
    road.position.y = 0.01;
    // 先写入车身、仪表台、护栏的深度，跳过被遮挡路面上较昂贵的材质采样。
    road.renderOrder = 1;
    road.receiveShadow = true;
    road.layers.set(3);
    const rails = gap ? this.openRails ??= barriers('skipRight',true,this.light) : this.rails;
    group.add(road,this.mirrorRoad.clone(),rails.clone());
    if (!interchange) {
      group.add(this.scenery.build(key));
    }
    let sign: THREE.Group | undefined;
    if (!interchange && [0,2,3,11].includes(key)) {
      const direction = [2,11].includes(key) ? -1 : 1;
      const biome = key === 3 ? 'mountain' : biomeAt((key+0.5)*chunkLength);
      sign = this.signs[biome].clone();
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
    return {group,forest,sign,billboard,posterIndex: NaN,key,interchange};
  }
}
