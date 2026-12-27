import * as THREE from 'three';
import { SeededRandom } from '../../core/rng/SeededRandom';
import { BIOME_LENGTH, BIOMES, TUNNEL_CENTER_PHASE, TUNNEL_HALF_LENGTH, biomeAt, biomeWeight } from '../../core/world/BiomeTimeline';
import { HIGHWAY_SPEC, TOTAL_ROAD_WIDTH } from '../../core/world/HighwayConfig';
import { billboardOffset, bridgeAt, farmlandAt, tunnelAt } from './Scenery';
import { StaticBatch } from './StaticBatch';
import { skyHaze, type Landscape } from './Landscape';

const {chunkLength} = HIGHWAY_SPEC;
const cycle = BIOME_LENGTH*BIOMES.length;
const {sin,cos,abs,PI} = Math;
const {smoothstep} = THREE.MathUtils;
// 近路缘横向加密，两侧土坡使用同一高度函数种植乔灌木。相位为周期的整数倍，接缝高度相等。
const distances = [TOTAL_ROAD_WIDTH/2,15.93,16.43,17.9,20,22,25,29,34,39,45,51,58,66,75,85,97,110,125,142,160,181,203,229,261,300,350];

export function terrainHeight(x: number,s: number): number {
  const u = s*2*PI/cycle;
  const d = abs(x);
  const bank = smoothstep(d,16,24);
  const valley = smoothstep(d,22,76);
  const peaks = 0.69+0.16*sin(8*u-x*0.031)+0.09*cos(14*u+x*0.037)+0.035*sin(36*u+0.08*x)
    +0.015*sin(82*u-x*0.21);
  const hills = biomeWeight(s,'mountain') * (valley*29+smoothstep(d,80,165)*27);
  const ridge = smoothstep(d,60,186)*28;
  const verge = -0.17+bank*(0.74+0.62*sin(x*0.17+27*u)+0.31*sin(69*u+x*0.61));
  const phase = ((s%cycle)+cycle)%cycle;
  const level = smoothstep(phase,188,220)*(1-smoothstep(phase,580,612))*
    smoothstep(d,17.9,22)*(1-smoothstep(d,58,75));
  return THREE.MathUtils.lerp(verge+(ridge+hills)*peaks,-0.45,level);
}

/** 洞口以上的山体衔接侧坡，顶点落在拱顶之外，避免穿进隧道内壁。 */
function rockHeight(x: number,s: number): number {
  const inside = TUNNEL_HALF_LENGTH - abs(s - TUNNEL_CENTER_PHASE);
  const crest = 10.52+smoothstep(inside,0,47)*
    (16+4*sin(0.09*x+0.07*s)+1.45*cos(x*0.35+s*0.17));
  const outer = 18+28*smoothstep(inside,0,23);
  return crest*(1-smoothstep(abs(x),16,outer))-smoothstep(abs(x),16,outer);
}

function tunnelHill(key: number): THREE.BufferGeometry {
  const hill = new THREE.PlaneGeometry(92,chunkLength,46,50).rotateX(-PI/2);
  const pos = hill.getAttribute('position');
  const colors = new THREE.BufferAttribute(new Float32Array(3*pos.count),3);
  const uv = hill.getAttribute('uv');
  for (let i=0;i<pos.count;i++) {
    const x = pos.getX(i), z = pos.getZ(i), s = (key+0.5)*chunkLength-z;
    pos.setY(i,rockHeight(x,s));
    colors.setXYZ(i,0.63,0.91,1.1);
    uv.setXY(i,x/15,s/15);
  }
  hill.setAttribute('color',colors);
  hill.computeVertexNormals();
  return hill;
}

interface Canopy { x: number; z: number; radius: number }
function slope(key: number,textured: boolean, trees: Canopy[], interchange: boolean): THREE.BufferGeometry {
  const positions: number[] = [], colors: number[] = [], uvs: number[] = [], indices: number[] = [];
  const tint = new THREE.Color();
  const rows = 50, width = distances.length;
  for (const side of [-1,1]) {
    for (let row=0;row<=rows;row++) {
      const s = (key+row/rows)*chunkLength;
      const z = chunkLength*(0.5-row/rows);
      for (let col=0;col<width;col++) {
        const i = positions.length/3, d = distances[col]!, x = side*d;
        const hill = terrainHeight(x,s);
        const h = interchange && x > 0
          ? THREE.MathUtils.lerp(Math.min(hill,-.2),hill,smoothstep(x,41,58))
          : hill;
        const colorshift = 0.84+0.16*cos(2*PI*s/48+x*0.32)+0.1*sin(2*PI*s/120-x*0.81);
        const verge = d<16.5;
        const mountain = h>4;
        if (textured) {
          if (verge) tint.setRGB(1.1,1.06,1.65);
          else if (mountain) tint.setRGB(0.51,0.84,1.01);
          else tint.setRGB(1.04,1.49,1.15);
        } else {
          tint.setHex(verge ? 0x847e6c : mountain ? 0x485d48 : 0x78834d);
        }
        // 靠近树干的坡面烘焙柔和的环境遮蔽。分段首尾保持公共颜色，低档位也有接地感。
        let shade = 0;
        if (row>0 && row<rows && d<36) {
          for (const tree of trees) {
            const dx = tree.x-x, dz = tree.z-z;
            const f = 1-(dx*dx+dz*dz)/(tree.radius*tree.radius);
            if (f>shade) shade = f;
          }
        }
        tint.multiplyScalar(colorshift*(1-0.48*shade*shade));
        positions.push(x,h,z);
        colors.push(tint.r,tint.g,tint.b);
        uvs.push(x/15,s/15);
        if (!row || !col) continue;
        if (side>0) indices.push(i-width-1,i-width,i,i-width-1,i,i-1);
        else indices.push(i-width-1,i,i-width,i-width-1,i-1,i);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geo.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// 图集中的独立边界和树干位置，以源图左上角为原点。边缘留出透明采样区。
const species = [
  [78,4,801,510,426],[1030,3,1249,513,1140],
  [161,518,687,1019,432],[818,516,1495,1020,1150],
] as const;

function fallbackTrees(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1536;
  canvas.height = 1024;
  const g = canvas.getContext('2d')!;
  const rng = new SeededRandom(34);
  for (const [x,y,right,bottom,stem] of species) {
    const w = right-x,h = bottom-y;
    g.fillStyle = '#665749';
    g.fillRect(stem-10,bottom-h*0.59,20,h*0.59);
    for (let i=0;i<270;i++) {
      const a = i*2.4, r = Math.sqrt(rng.next());
      g.fillStyle = rng.pick(['#64773d','#899b59','#455a31','#526638'])!;
      g.beginPath();
      g.ellipse(x+w*(0.5+0.39*r*sin(a)),y+h*(0.4+0.3*r*cos(a)),0.074*w,0.067*h,0,0,2*PI);
      g.fill();
    }
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

export class Terrain {
  private readonly mirrorFields = new THREE.Mesh(
    new THREE.PlaneGeometry(290,chunkLength).rotateX(-PI/2),
    new THREE.MeshBasicMaterial({color:0x647146}),
  );
  private readonly grass: THREE.MeshLambertMaterial;
  private readonly leaves: THREE.MeshBasicMaterial;

  constructor(maps: Landscape) {
    this.mirrorFields.layers.set(4);
    this.mirrorFields.position.y = -0.25;
    this.grass = new THREE.MeshLambertMaterial({map:maps.embankment ?? null,vertexColors:true});
    this.leaves = new THREE.MeshBasicMaterial({
      map:maps['roadside-trees'] ?? fallbackTrees(),vertexColors:true,side:THREE.DoubleSide,
      alphaTest:0.32,toneMapped:false,
    });
    skyHaze(this.grass,maps['day-sky']);
    skyHaze(this.leaves,maps['day-sky']);
  }

  setLight(dusk: number, night: number): void {
    this.leaves.color.setRGB(1 - .89 * night, 1 - .31 * dusk - .83 * night, 1 - .5 * dusk - .45 * night);
    this.mirrorFields.material.color.setRGB(.13 - .11 * night, .17 - .136 * night, .06 + .02 * night);
  }

  build(key: number, interchange = false): {group: THREE.Group; forest: THREE.Mesh} {
    const result = new THREE.Group();
    const canopies: Canopy[] = [];

    const covered = !interchange && tunnelAt(key), fields = farmlandAt(key);
    if (covered) {
      const cover = new THREE.Mesh(tunnelHill(key),this.grass);
      cover.receiveShadow = true;
      result.add(cover);
    }
    const near = new StaticBatch(), far = new StaticBatch();
    const rng = new SeededRandom(2314+key*911);
    const rand = (a: number,b: number) => rng.range(a,b);
    const midpoint = (key+0.5)*chunkLength;
    const region = biomeAt(midpoint);
    const posterZ = interchange ? null : billboardOffset(key);
    const tree = (x: number,z: number,h: number,id: number,close: boolean,bush = false) => {
      if (interchange && x > 0 && x < 58) return;
      if (posterZ !== null && x > 0 && abs(z-posterZ) < 12) x = Math.max(x,26);
      const [left,top,right,bottom,stem] = species[id]!;
      const ground = terrainHeight(x,midpoint-z);
      const baseY = covered ? Math.max(rockHeight(x,midpoint-z),ground) : ground;
      if (close && !bush && baseY===ground) canopies.push({x,z,radius:2.8+0.29*h});
      const y = baseY - (bush ? 0.45*h : close ? 0.25 : 1.55);
      const scale = h/(bottom-top)*rand(0.81,1.12)*(bush ? 1.45 : 1);
      const base = new THREE.Color(0x858d87).multiplyScalar(rand(0.55,1.16));
      const crown = new THREE.Color(rng.pick([0xdeeced,0xe6fdfa,0xe1edff,0xf9f6ed])!)
        .multiplyScalar(rand(0.66,1.05));
      const batch = close ? near : far;
      // 两片冠层绕同一根枝干交叉。第二片从冠下缘开始，避免出现并排树干。
      const leaf = (a: number, cut: number) => {
        const dx = cos(a)*scale, dz = sin(a)*scale;
        const l = left-stem,r = right-stem;
        const low = y+h*cut,high = y+h;
        batch.quad([x+dx*l,low,z+dz*l],[x+dx*r,low,z+dz*r],
          [x+dx*r,high,z+dz*r],[x+dx*l,high,z+dz*l],base,crown,
          left/1536,1-(bottom-cut*(bottom-top))/1024,right/1536,1-top/1024);
      };
      const angle = Math.sign(x)*rand(0.42,0.89);
      leaf(angle,0);
      if (close) leaf(angle-PI/2,bush ? 0.31 : 0.22);
    };
    for (const side of [-1,1]) {
      if (covered) {
        for (let i=0;i<64;i++) {
          tree(rand(-32,32),side*rand(12,63),rand(5,11),rng.pick([0,1,2,3])!,true);
        }
      }
      const poplars = region === 'plain' && (key+side+1)%3 !== 0;
      for (let i=0;i<24;i++) {
        const z = (i+rand(0.11,0.89))*chunkLength/24-chunkLength/2;
        if ((covered && abs(z)<69) || (bridgeAt(key) && abs(z)<10)) continue;
        if (fields && (i+key)%7>1) continue;
        const id = poplars && i%5!==3 ? 1 : rng.pick([0,1,2,2,3])!;
        tree(side*(fields ? rand(18.9,21.2) : region === 'suburb' ? rand(23,27) : rand(19.6,25)),z,id === 1 ? rand(9.3,15) : rand(6,11.2),id,true);
      }
      for (let i=0;i<60;i++) {
        const z = rand(-99,99);
        if ((covered && abs(z)<70) || (fields && i%4!==0)) continue;
        tree(side*rand(19.3,22),z,rand(1.3,3.8),rng.pick([0,2,3])!,true,true);
      }
      for (let i=0;i<95;i++) {
        const x = side*(fields ? rand(59,130) : i<34 ? rand(28,38) : rand(42,115));
        tree(x,rand(-100,100),rand(7.8,17),rng.pick([0,1,2,3])!,false);
      }
    }
    const earth = new THREE.Mesh(slope(key,!!this.grass.map,canopies,interchange),this.grass);
    earth.receiveShadow = true;
    earth.layers.set(3);
    result.add(earth,this.mirrorFields.clone());
    const trees = near.mesh(this.leaves);
    trees.castShadow = true;
    const forest = far.mesh(this.leaves,3);
    forest.name = 'forest';
    result.add(trees,forest);
    return {group:result,forest};
  }
}
