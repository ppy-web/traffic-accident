import * as THREE from 'three';
import { SeededRandom } from '../../core/rng/SeededRandom';
import { nextTunnelBounds, TUNNEL_HALF_LENGTH, biomeAt, biomeWeight } from '../../core/world/BiomeTimeline';
import type { RouteBiome } from '../../core/world/RouteScript';
import { HIGHWAY_SPEC, TOTAL_ROAD_WIDTH } from '../../core/world/HighwayConfig';
import { billboardOffset, bridgeAt, farmlandAt, tunnelAt } from './Scenery';
import { StaticBatch } from './StaticBatch';
import { RoadLight, skyHaze, type Landscape } from './Landscape';

const {chunkLength} = HIGHWAY_SPEC;
const cycle = 2631;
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
  const edge = Math.round(s/chunkLength)*chunkLength;
  const a = Math.floor((edge-1)/chunkLength);
  const flat = THREE.MathUtils.lerp(+farmlandAt(a), +farmlandAt(a+1), smoothstep(s,edge-18,edge+18));
  const level = flat*smoothstep(d,17.9,22)*(1-smoothstep(d,58,75));
  const ground = THREE.MathUtils.lerp(verge+(ridge+hills)*peaks,-0.45,level);
  // 桥头两侧共用水位，避免牌架和互通段截断江面。
  const river = smoothstep(s,17750,17800)*(1-smoothstep(s,20000,20050));
  return THREE.MathUtils.lerp(ground,-3.55,river*smoothstep(d,16.5,19));
}

/** 洞口以上的山体衔接侧坡，顶点落在拱顶之外，避免穿进隧道内壁。 */
function rockHeight(x: number,s: number): number {
  const inside = TUNNEL_HALF_LENGTH - abs(s - nextTunnelBounds(s).centerS);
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
function slope(key: number,textured: boolean, trees: Canopy[], interchange: boolean, routeBiome?: RouteBiome): THREE.BufferGeometry {
  const positions: number[] = [], colors: number[] = [], uvs: number[] = [], indices: number[] = [];
  const tint = new THREE.Color();
  const ribs: number[] = [];
  const rows = 50, width = distances.length;
  const useSlopeGrid = routeBiome === 'mountain' || routeBiome === 'windhills' || routeBiome === 'suburb' || routeBiome === 'plateau';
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
        // S5: 地貌差异化地表调色
        if (!verge) {
          if (routeBiome === 'watertown') tint.setRGB(tint.r * 0.82, tint.g * 1.06, tint.b * 0.9);
          else if (routeBiome === 'windhills') tint.setRGB(tint.r * 0.92, tint.g * 1.12, tint.b * 0.86);
          else if (routeBiome === 'logistics') tint.setRGB(tint.r * 0.96, tint.g * 0.9, tint.b * 0.95);
          else if (routeBiome === 'plateau') tint.setRGB(tint.r * 1.18, tint.g * 0.98, tint.b * 0.72);
        }
        ribs.push(useSlopeGrid && d >= 17.2 && d <= 34 && h > .35 ? 1 : 0);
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
  geo.setAttribute('revetment',new THREE.Float32BufferAttribute(ribs,1));
  geo.computeVertexNormals();
  return geo;
}

// 图集中的独立边界和树干位置，以源图左上角为原点。边缘留出透明采样区。
const species = [
  [78,4,801,510,426],[1032,3,1247,513,1140],
  [161,518,687,1019,432],[818,516,1495,1020,1150],
  [182,2,586,508,384],[991,2,1313,508,1152],
  [8,514,760,1022,384],[850,514,1454,1022,1152],
  [8,390,170,500,90],
] as const;

/** 局部横坐标、高度和树干相位与图集 UV 分离，风相位不受换原点和镜头影响。 */
class FoliageBatch extends StaticBatch {
  private readonly crowns: number[] = [];
  constructor(private readonly width: number) { super(); }

  strip(x: number,y: number,z: number,dx: number,dz: number,h: number,id: number,
    low: number,high: number,inset: number,base: THREE.Color,crown: THREE.Color): void {
    const [left,top,right,bottom,stem] = species[id]!;
    const atlas = id < 4 ? 0 : 1536;
    const l = left+(right-left)*inset, r = right-(right-left)*inset;
    const x0 = x+dx*(l-stem), x1 = x+dx*(r-stem);
    const z0 = z+dz*(l-stem), z1 = z+dz*(r-stem);
    const y0 = y+h*low, y1 = y+h*high;
    this.quad([x0,y0,z0],[x1,y0,z1],[x1,y1,z1],[x0,y1,z0],
      base.clone().lerp(crown,low),base.clone().lerp(crown,high),
      (l+atlas)/this.width,1-(bottom-low*(bottom-top))/1024,(r+atlas)/this.width,1-(bottom-high*(bottom-top))/1024);
    const phase = x*1.28+z*.73, edge = 1-2*inset;
    this.crowns.push(-edge,low,phase,edge,low,phase,edge,high,phase,-edge,high,phase);
  }

  override geometry(): THREE.BufferGeometry {
    const geometry = super.geometry();
    geometry.setAttribute('canopy',new THREE.Float32BufferAttribute(this.crowns,3));
    return geometry;
  }
}

/** 交叉片不能直接用平面法线。用冠层坐标估计圆冠方向，半球光和包裹漫反射都在顶点算。 */
function shadeLeaves(mat: THREE.Material, light: RoadLight, depth = false): void {
  mat.customProgramCacheKey = () => depth ? 'canopy-wind-depth-v2' : 'canopy-wrap-v2';
  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms,{
      uTime:light.time, uWind:light.wind, uSunDir:light.sunDir, uSun:light.sunlight,
      uSky:light.skylight, uEarth:light.ground, uDusk:light.dusk, uNight:light.night, uAurora:light.aurora,
    });
    shader.vertexShader = `
      attribute vec3 canopy;
      uniform float uTime, uWind, uDusk, uNight, uAurora;
      uniform vec3 uSunDir, uSun, uSky, uEarth;
    `+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      float tip = canopy.y*canopy.y;
      transformed.x += tip*uWind*sin(uTime*1.37+canopy.z);
      ${depth ? '' : `
        vec3 eye = normalize(cameraPosition - (modelMatrix*vec4(position,1.)).xyz);
        vec3 softN = normalize(vec3(normal.z,0.,-normal.x)*canopy.x
                              +vec3(0.,canopy.y*1.32-.38,0.)+eye*.68);
        float wrap = clamp((dot(softN,uSunDir)+.56)/1.56,0.,1.);
        float back = max(0.,dot(-eye,uSunDir));
        vec3 hemi = mix(uEarth,uSky,.38+.62*canopy.y);
        vec3 rim = vec3(1.,.76,.39)*back*back*tip*(.6+uDusk);
        // S7: 黄昏约 30% 树冠偏秋色橙黄，极光夜自动压暗并偏青冷
        float autumn = step(.70, fract(sin(canopy.z*12.9898)*43758.5453)) * uDusk;
        vec3 seasonal = mix(vec3(1.), vec3(1.24, .82, .42), autumn * .78);
        seasonal = mix(seasonal, vec3(.68, .97, 1.04) * .7, uAurora);
        vColor.rgb *= seasonal * (hemi*.96 + uSun*(.23+wrap*.84+rim)) * (1.-uNight*.46);
      `}
    `);
  };
}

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
  private readonly treeDepth: THREE.MeshDepthMaterial;
  private readonly atlasWidth: number;

  constructor(maps: Landscape, light = new RoadLight()) {
    this.mirrorFields.layers.set(4);
    this.mirrorFields.position.y = -0.25;
    this.grass = new THREE.MeshLambertMaterial({map:maps.embankment ?? null,vertexColors:true});
    let map = maps['roadside-trees'] ?? fallbackTrees();
    const extra = maps['roadside-trees-2'];
    this.atlasWidth = 1536;
    if (maps['roadside-trees'] && extra?.image && map.image) {
      const atlas = document.createElement('canvas');
      atlas.width = this.atlasWidth = 3072;
      atlas.height = 1024;
      const ctx = atlas.getContext('2d')!;
      ctx.drawImage(map.image as CanvasImageSource,0,0);
      ctx.drawImage(extra.image as CanvasImageSource,1536,0);
      map = new THREE.CanvasTexture(atlas);
      map.colorSpace = THREE.SRGBColorSpace;
    }
    this.leaves = new THREE.MeshBasicMaterial({
      map,vertexColors:true,side:THREE.DoubleSide,
      alphaTest:0.32,toneMapped:true,
    });
    this.treeDepth = new THREE.MeshDepthMaterial({
      map:this.leaves.map,alphaTest:this.leaves.alphaTest,side:THREE.DoubleSide,depthPacking:THREE.RGBADepthPacking,
    });
    shadeLeaves(this.leaves,light);
    shadeLeaves(this.treeDepth,light,true);
    this.grass.customProgramCacheKey = () => 'arched-revetment-v1';
    this.grass.onBeforeCompile = shader => {
      shader.vertexShader = 'attribute float revetment; varying vec3 vBank;\n' +
        shader.vertexShader.replace('#include <begin_vertex>',`
          #include <begin_vertex>
          vBank = vec3(uv.y*15.,abs(position.x)-17.2,revetment);`);
      shader.fragmentShader = 'varying vec3 vBank;\n' +
        shader.fragmentShader.replace('#include <color_fragment>',`
          #include <color_fragment>
          if(vBank.z > .01){
            vec2 cell = mod(vBank.xy,vec2(5.,4.));
            float arch = abs(length(vec2(cell.x-2.5,max(0.,cell.y-1.5)))-2.36);
            float rib = 1.-smoothstep(.045,.13,min(arch,cell.y));
            diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.42,.43,.41),rib*vBank.z*.82);
          }`);
    };
    skyHaze(this.grass,maps['day-sky'],light);
    skyHaze(this.leaves,maps['day-sky'],light);
  }

  setLight(night: number): void {
    this.mirrorFields.material.color.setRGB(.13 - .11 * night, .17 - .136 * night, .06 + .02 * night);
  }

  build(key: number, interchange = false, routeBiome?: RouteBiome): {group: THREE.Group; forest: THREE.Mesh} {
    const result = new THREE.Group();
    const canopies: Canopy[] = [];

    const covered = !interchange && tunnelAt(key), fields = farmlandAt(key);
    if (covered) {
      const rock = tunnelHill(key);
      rock.setAttribute('revetment',new THREE.BufferAttribute(new Float32Array(rock.attributes.position!.count),1));
      const cover = new THREE.Mesh(rock,this.grass);
      cover.receiveShadow = true;
      cover.renderOrder = 3;
      result.add(cover);
    }
    const near = new FoliageBatch(this.atlasWidth), shrubs = new FoliageBatch(this.atlasWidth), far = new FoliageBatch(this.atlasWidth);
    const rng = new SeededRandom(2314+key*911);
    const rand = (a: number,b: number) => rng.range(a,b);
    const midpoint = (key+0.5)*chunkLength;
    const region = biomeAt(midpoint);
    const isBridge = routeBiome === 'bridge';
    const isPlateau = routeBiome === 'plateau';
    const posterZ = interchange ? null : billboardOffset(key);
    const tree = (x: number,z: number,h: number,id: number,close: boolean,bush = false) => {
      if (interchange && x > 0 && x < 58) return;
      if (posterZ !== null && x > 0 && abs(z-posterZ) < 12) x = Math.max(x,26);
      const grass = bush && abs(x) < 19;
      if (this.atlasWidth > 1536) {
        if (grass) id = 8;
        else if (!bush) {
          if (routeBiome === 'watertown') id = 5;
          else if (region === 'mountain') id = id === 3 ? 7 : 4;
          else if (region === 'suburb') id = id === 1 ? 7 : 6;
        }
      }
      const [,top,,bottom] = species[id]!;
      const ground = terrainHeight(x,midpoint-z);
      const baseY = covered ? Math.max(rockHeight(x,midpoint-z),ground) : ground;
      if (close && !bush && baseY===ground) canopies.push({x,z,radius:2.8+0.29*h});
      const y = baseY - (bush ? 0.45*h : close ? 0.25 : 1.55);
      const scale = h/(bottom-top)*rand(0.81,1.12)*(bush ? 1.45 : 1);
      const base = new THREE.Color(0x858d87).multiplyScalar(rand(0.55,1.16));
      const crown = new THREE.Color(rng.pick([0xdeeced,0xe6fdfa,0xe1edff,0xf9f6ed])!)
        .multiplyScalar(rand(0.66,1.05));
      const batch = grass ? far : bush ? shrubs : close ? near : far;
      // 两片冠层绕同一根枝干交叉。第二片从冠下缘开始，避免出现并排树干。
      const leaf = (a: number, cut: number) => {
        const dx = cos(a)*scale, dz = sin(a)*scale;
        // 图集下方 10% 只剩树干，顶部 20% 两侧透明。矮灌木埋入土坡的下沿不送入光栅化。
        const strip = (low: number,high: number,inset: number) =>
          batch.strip(x,y,z,dx,dz,h,id,low,high,inset,base,crown);
        if (cut===0 && !bush) strip(0,.1,.35);
        strip(Math.max(bush ? .26 : .1,cut),.8,0);
        strip(.8,1,id === 1 ? .1 : .15);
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
      if (!isBridge) {
        const poplars = (routeBiome === 'plain' || routeBiome === 'watertown' || (!routeBiome && region === 'plain')) && (key+side+1)%3 !== 0;
        const industrial = routeBiome === 'logistics';
        const treeCount = industrial ? 5 : isPlateau ? 10 : 24;
        for (let i=0;i<treeCount;i++) {
          const z = (i+rand(0.11,0.89))*chunkLength/treeCount-chunkLength/2;
          if ((covered && abs(z)<69) || (bridgeAt(key) && abs(z)<10)) continue;
          if (fields && (i+key)%7>1) continue;
          const id = poplars && i%5!==3 ? 1 : rng.pick([0,1,2,2,3])!;
          tree(side*(fields ? rand(18.9,21.2) : region === 'suburb' ? rand(23,27) : rand(19.6,25)),z,id === 1 ? rand(9.3,15) : rand(6,11.2),id,true);
        }
        // 路缘草丛（S7: 16.8–19 m 贴近路侧，增强近景刷过节奏）与中景灌木
        for (let i=0;i<56;i++) {
          const z = rand(-99,99);
          if ((industrial && i%3 !== 0) || (covered && abs(z)<70) || (fields && i%4!==0)) continue;
          const isVergeGrass = i < 20;
          const gx = isVergeGrass ? rand(16.8, 18.8) : rand(19.3, 22);
          const gh = isVergeGrass ? rand(0.65, 1.35) : rand(1.3, 3.8);
          tree(side*gx,z,gh,rng.pick([0,2,3])!,true,true);
        }
        // 厂区沿线留出吊机、集装箱和发光的厂房立面，水乡只在河岸种落羽杉。
        const farCount = industrial ? 8 : routeBiome === 'watertown' ? 25 : isPlateau ? 32 : 72;
        for (let i=0;i<farCount;i++) {
          const x = side*(industrial ? rand(108,136) : fields ? rand(59,130) : i<34 ? rand(28,38) : rand(42,115));
          tree(x,rand(-100,100),rand(7.8,17),rng.pick([0,1,2,3])!,false);
        }
      }
    }
    const earth = new THREE.Mesh(slope(key,!!this.grass.map,canopies,interchange,routeBiome),this.grass);
    earth.receiveShadow = true;
    earth.renderOrder = 3;
    earth.layers.set(3);
    result.add(earth,this.mirrorFields.clone());
    const trees = near.mesh(this.leaves);
    trees.renderOrder = 4;
    trees.castShadow = true;
    trees.customDepthMaterial = this.treeDepth;
    const bushes = shrubs.mesh(this.leaves,3);
    bushes.name = 'shrubs';
    bushes.renderOrder = 4;
    bushes.castShadow = false;
    const forest = far.mesh(this.leaves,3);
    forest.name = 'forest';
    forest.renderOrder = 5;
    result.add(trees,bushes,forest);
    return {group:result,forest};
  }
}
