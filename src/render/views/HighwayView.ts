import * as THREE from 'three';
import { biomeAt, BIOME_LENGTH, BIOMES } from '../../core/world/BiomeTimeline';
import { HIGHWAY_SPEC } from '../../core/world/HighwayConfig';
import { RAMP_APPROACH, exitSection } from '../../core/world/StageTimeline';
import { ExitRamp } from './ExitRamp';
import { HIGHWAY_FOG_END, HIGHWAY_FOG_MAX, type Landscape } from './Landscape';
import { pavement, roadSurface } from './Pavement';
import { barriers, overheadSigns } from './RoadFurniture';
import { Scenery, bridgeAt, tunnelAt } from './Scenery';
import { Terrain } from './Terrain';

const {chunkLength,chunksAhead,chunksBehind} = HIGHWAY_SPEC;
const period = BIOMES.length * BIOME_LENGTH / chunkLength;
const visibilityBase = HIGHWAY_FOG_END + chunkLength/2 + 15;
const visibilityMax = HIGHWAY_FOG_MAX + chunkLength/2 + 15;

/** 使用绝对里程索引分段。景观循环长于前后可见范围，原点平移和回放均可复用同一组静态网格。 */
export class HighwayView {
  readonly root = new THREE.Group();
  private readonly sections = new Map<number,ReturnType<HighwayView['build']>>();
  private readonly rails = barriers();
  private openRails?: THREE.Group;
  private readonly exit: ExitRamp;
  inInterchange = false;
  private readonly signs = overheadSigns();
  private readonly surfaces = {
    open: roadSurface('open'), bridge: roadSurface('bridge'), tunnel: roadSurface('tunnel'),
  };
  private readonly asphalt: THREE.MeshStandardMaterial;
  private readonly mirrorRoad: THREE.Mesh;
  private readonly terrain: Terrain;
  private readonly scenery: Scenery;
  detail = 1;

  constructor(maps: Landscape = {}) {
    this.root.name = 'HighwayRoot';
    this.exit = new ExitRamp(maps.asphalt);
    this.root.add(this.exit.root);
    this.asphalt = pavement(maps);
    this.terrain = new Terrain(maps);
    this.scenery = new Scenery(maps.asphalt,maps['day-sky']);
    // 后视镜分辨率较小，同步显示同一套标线，省略微表面法线和多层沥青采样。
    this.mirrorRoad = new THREE.Mesh(this.surfaces.open,new THREE.MeshLambertMaterial({
      map:this.asphalt.map,color:0xededed,
    }));
    this.mirrorRoad.position.y = 0.01;
    this.mirrorRoad.layers.set(4);
  }

  update(playerZ: number, origin: number, speedKmh = 80, distance: number | null = null): void {
    const current = Math.floor((origin-playerZ)/chunkLength);
    const speedFactor = THREE.MathUtils.clamp((speedKmh - 120) / 129, 0, 1);
    const visibility = visibilityBase + speedFactor * (visibilityMax - visibilityBase);
    for (const child of this.root.children) child.visible = false;
    this.inInterchange = false;
    const splitZ = this.exit.update(distance, playerZ, visibility);
    for (let i=-chunksBehind;i<=chunksAhead;i++) {
      const index = current+i;
      const z = origin-(index+0.5)*chunkLength;
      if (Math.abs(z-playerZ)>=visibility) continue;
      const key = ((index%period)+period)%period;
      const near = z + chunkLength / 2, far = z - chunkLength / 2;
      const interchange = distance !== null && exitSection(distance + playerZ - z, tunnelAt(key) || bridgeAt(key));
      const gap = splitZ !== null && near > splitZ + .001 && far < splitZ + RAMP_APPROACH - .001;
      if (gap) this.exit.bridgeGap(z);
      if (index === current) this.inInterchange = interchange;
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
      section.forest.visible = this.detail>=0.6;
    }
  }

  private build(key: number, interchange: boolean, gap: boolean) {
    const {group, forest} = this.terrain.build(key, interchange);
    group.name = 'Highway-'+key;
    const kind = interchange ? 'open' : tunnelAt(key) ? 'tunnel' : bridgeAt(key) ? 'bridge' : 'open';
    const road = new THREE.Mesh(this.surfaces[kind],this.asphalt);
    road.position.y = 0.01;
    road.receiveShadow = true;
    road.layers.set(3);
    const rails = gap ? this.openRails ??= barriers('skipRight') : this.rails;
    group.add(road,this.mirrorRoad.clone(),rails.clone());
    if (!interchange) group.add(this.scenery.build(key));
    let sign: THREE.Group | undefined;
    if (!interchange && [0,2,3,6,7,9,11].includes(key)) {
      const direction = [2,7,11].includes(key) ? -1 : 1;
      const biome = key === 3 ? 'mountain' : biomeAt((key+0.5)*chunkLength);
      sign = this.signs[biome].clone();
      if (direction === -1) sign.rotation.y = Math.PI;
      if (key === 0) sign.position.z = 18;
      group.add(sign);
    }
    return {group,forest,sign};
  }
}
