import * as THREE from 'three';
import { biomeAt, BIOME_LENGTH, BIOMES } from '../../core/world/BiomeTimeline';
import { HIGHWAY_SPEC } from '../../core/world/HighwayConfig';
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
  private readonly sections = new Map<number,ReturnType<Terrain['build']>>();
  private readonly rails = barriers();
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

  update(playerZ: number, origin: number, speedKmh = 80): void {
    const current = Math.floor((origin-playerZ)/chunkLength);
    const speedFactor = THREE.MathUtils.clamp((speedKmh - 120) / 129, 0, 1);
    const visibility = visibilityBase + speedFactor * (visibilityMax - visibilityBase);
    for (const child of this.root.children) child.visible = false;
    for (let i=-chunksBehind;i<=chunksAhead;i++) {
      const index = current+i;
      const z = origin-(index+0.5)*chunkLength;
      if (Math.abs(z-playerZ)>=visibility) continue;
      const key = ((index%period)+period)%period;
      let section = this.sections.get(key);
      if (!section) {
        section = this.build(key);
        this.sections.set(key,section);
        this.root.add(section.group);
      }
      section.group.position.z = z;
      section.group.visible = true;
      section.forest.visible = this.detail>=0.6;
    }
  }

  private build(key: number) {
    const {group, forest} = this.terrain.build(key);
    group.name = 'Highway-'+key;
    const kind = tunnelAt(key) ? 'tunnel' : bridgeAt(key) ? 'bridge' : 'open';
    const road = new THREE.Mesh(this.surfaces[kind],this.asphalt);
    road.position.y = 0.01;
    road.receiveShadow = true;
    road.layers.set(3);
    group.add(road,this.mirrorRoad.clone(),this.rails.clone(),this.scenery.build(key));
    if ([0,2,3,6,7,9,11].includes(key)) {
      const direction = [2,7,11].includes(key) ? -1 : 1;
      const biome = key === 3 ? 'mountain' : biomeAt((key+0.5)*chunkLength);
      const sign = this.signs[biome].clone();
      if (direction === -1) sign.rotation.y = Math.PI;
      if (key === 0) sign.position.z = 18;
      group.add(sign);
    }
    return {group,forest};
  }
}
