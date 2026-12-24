import * as THREE from 'three';
import { SeededRandom } from '../../core/rng/SeededRandom';
import { biomeAt, TUNNEL_CHUNK_COUNT, TUNNEL_CHUNK_KEY, tunnelCoverAt } from '../../core/world/BiomeTimeline';
import { HIGHWAY_SPEC } from '../../core/world/HighwayConfig';
import { skyHaze } from './Landscape';
import { StaticBatch } from './StaticBatch';
import { overpass, tunnel } from './Crossings';

const length = HIGHWAY_SPEC.chunkLength;
const tunnelKey = TUNNEL_CHUNK_KEY;
export const tunnelAt = (key: number) => key >= tunnelKey && key < tunnelKey + TUNNEL_CHUNK_COUNT;
export const bridgeAt = (key: number) => key === 4 || key === 10;
export const farmlandAt = (key: number) => key === 1 || key === 2;
/** 广告门架避开跨线桥，同时供道路两侧的树木预留净空。 */
export const billboardOffset = (key: number) => key === 1 ? 0 : key === 4 ? 65 : key === 10 ? -65 : null;

/** 隧道口按绝对坐标过渡，回放和重试不依赖上一帧光照。 */
export function tunnelCover(s: number): number {
  return tunnelCoverAt(s);
}

export class Scenery {
  private readonly surface: THREE.MeshLambertMaterial;
  private readonly lining: THREE.MeshBasicMaterial;
  private readonly windows = new THREE.MeshLambertMaterial({map:facade(),vertexColors:true});
  private readonly water = new THREE.MeshStandardMaterial({color:0x547877,roughness:0.18,metalness:0.34});
  private readonly marker = new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide,toneMapped:false});

  constructor(concrete?: THREE.Texture, sky?: THREE.Texture) {
    skyHaze(this.windows,sky);
    this.surface = new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.DoubleSide});
    this.lining = new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide,toneMapped:false});
    detailSurface(this.surface,concrete,false);
    skyHaze(this.surface,sky);
    detailSurface(this.lining,concrete,true);
  }

  build(key: number): THREE.Group {
    const group = new THREE.Group();
    const biome = biomeAt((key+0.5)*length);
    const rng = new SeededRandom(719+key*97);
    const near = new StaticBatch(), detail = new StaticBatch();
    const glass = new StaticBatch(), lights = new StaticBatch(), lining = new StaticBatch();
    if (biome === 'plain') fields(near,detail,glass,rng,key);
    if (farmlandAt(key)) {
      const channel = new StaticBatch();
      paddyFields(near,detail,channel,key);
      group.add(channel.mesh(this.water));
    }
    if (biome === 'suburb') city(near,detail,glass,rng);
    if (tunnelAt(key)) tunnel(near,lining,lights,key === tunnelKey,key === tunnelKey + TUNNEL_CHUNK_COUNT - 1);
    if (bridgeAt(key)) overpass(near,detail);
    for (const [pieces,material,layer] of [
      [near,this.surface,0],[detail,this.surface,3],[glass,this.windows,0],
      [lights,this.marker,0],[lining,this.lining,0],
    ] as const) {
      if (pieces.empty) continue;
      const mesh = pieces.mesh(material,layer);
      mesh.receiveShadow = material === this.surface;
      mesh.castShadow = pieces === near && (bridgeAt(key) || tunnelAt(key));
      group.add(mesh);
    }
    return group;
  }
}

function fields(near: StaticBatch,detail: StaticBatch,glass: StaticBatch,rng: SeededRandom,key: number): void {
  // 村落位于防护林后，屋脊和墙体共用材质。
  for (const side of [-1,1]) {
    for (let i=0;i<5;i++) {
      const x = side*(farmlandAt(key) ? rng.range(68,87) : rng.range(53,77)), z = i*38-76;
      const h = rng.pick([4.1,7.3,10.5])!;
      glass.box(0xc4bfb2,x,h/2-0.3,z,14,h+1,17,0,1,h/24);
      for (const dir of [-1,1]) {
        detail.beam(0x794c3f,[x+dir*7.6,h,z],[x,h+2.7,z],0.31,18);
      }
    }
  }
  // 每个跨距的两端都落在绝缘子上，原点移动只改变整个分段的位置。
  const tower = new THREE.CylinderGeometry(0.13,0.24,14.6,8);
  const poleX = 33;
  for (let j=0;j<4;j++) {
    const z = 100-50*j;
    near.add(tower,0x8e8d82,poleX,6.6,z);
    detail.box(0x606563,poleX,13.3,z,3.7,0.16,0.18);
    for (const dx of [-1.5,0,1.5]) {
      const x = poleX+dx;
      detail.box(0x433c37,x,13.67,z,0.17,0.64,0.17);
      if (key===3 && j===3) continue;
      const y = (i: number) => 13.95-1.63*Math.sin(i*Math.PI/8);
      for (let n=0;n<8;n++) {
        detail.beam(0x383c39,[x,y(n),z-n*6.25],[x,y(n+1),z-(n+1)*6.25],0.039);
      }
    }
  }
}

/** 平原中间两段共用一片平整的田地，水面、田埂和机耕道跨分段衔接。 */
function paddyFields(land: StaticBatch, rows: StaticBatch, water: StaticBatch, key: number): void {
  const span = length-24;
  const z = key === 1 ? -12 : 12;
  const rng = new SeededRandom(721+key);
  for (const side of [-1,1]) {
    water.box(0xffffff,side*25.5,-0.14,z,4.4,0.025,span);
    for (const x of [23.2,27.8]) land.box(0xb2a890,side*x,-0.15,z,0.28,0.65,span);
    land.box(0xc7ba90,side*31.46,-0.24,z,6.99,0.57,span);
    for (const x of [29.7,31.52]) rows.box(0x95876b,side*x,0.049,z,0.31,0.026,span);
    for (let j=0;j<8;j++) {
      const mid = z-span/2+11+j*22;
      const crop = rng.pick([0x91ad50,0xdac16c,0xb7bd59,0x8da257,0xdfbf6a])!;
      const h = rng.range(0.32,0.74);
      land.box(0x867a4c,side*46.5,-0.22,mid,23,0.61,22);
      land.box(crop,side*46.4,h/2,mid,22.3,h,20.6);
      for (let i=0;i<13;i++) rows.box(crop,side*46.4,h,mid+1.54*(i-6),22.41,0.23,0.94);
      if (j===2 || j===6) land.box(0xb3aa8c,side*25.5,0.21,mid,5.85,0.23,2.6);
    }
  }
}

function city(near: StaticBatch, detail: StaticBatch, glass: StaticBatch, rng: SeededRandom): void {
  for (const side of [-1,1]) {
    const x = side*16.45;
    near.box(0x9a9a8c,x,0.6,0,0.27,1.2,length);
    for (let j=0;j<5;j++) {
      near.box(j<3 ? 0x698587 : 0x90a9ad,x,1.47+j*0.49,0,0.1,0.5,length);
      near.box(0xb4b9b1,x,1.71+j*0.49,0,0.14,0.049,length);
    }
    for (let j=0;j<50;j++) {
      const z = j*4-100;
      near.box(0x4c6265,x,2.47,z,0.23,2.74,0.126);
      detail.box(0xb9bcb1,x-side*0.123,2.45,z,0.052,2.69,0.069);
      detail.box(0x616b68,x,0.65,z,0.276,1.03,0.033);
    }
    for (let j=0;j<17;j++) {
      const w = rng.range(15,27);
      const d = rng.range(14,21);
      const h = rng.pick([28,33,45,54,60,73,85])!;
      const towerX = side*(56+(j%3)*36+rng.range(-5,6));
      const z = -88+Math.floor(j/3)*35+rng.range(-5,5);
      const tint = rng.pick([0xd7cebc,0xbdcbd1,0xd3d4d0,0xb6b4ac,0xa4b8be])!;
      glass.box(tint,towerX,h/2-1,z,w,h+2,d,0,Math.round(w/14),Math.round(h/24));
      detail.box(0xa8aca8,towerX,h+1.12,z,w*0.49,2.2,d*0.53);
      detail.box(0x989d99,towerX,h-0.27,z,w+0.62,0.57,d+0.62);
      for (const offset of [-0.45,0.36]) {
        detail.box(tint,towerX+w*offset,h/2,z,w*0.072,h+0.4,d+0.32);
      }
    }
  }
}

function facade(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const rng = new SeededRandom(9032);
  ctx.fillStyle = '#e1e0db';
  ctx.fillRect(0,0,256,512);
  for (let y=0;y<8;y++) {
    ctx.fillStyle = '#b4b4ac';
    ctx.fillRect(0,y*64,256,4);
    for (let x=0;x<5;x++) {
      const u = 4+x*51, v = y*64+9;
      ctx.fillStyle = '#364449';
      ctx.fillRect(u,v,42,40);
      ctx.fillStyle = rng.pick(['#7d9199','#4d5b60','#bbc2c4','#899da8','#55666b'])!;
      ctx.fillRect(u+2,v+4,38,34);
      ctx.fillStyle = '#b6b8b5';
      ctx.fillRect(u+22,v,2,40);
      ctx.fillStyle = '#939897';
      ctx.fillRect(u-1,v+40,45,4);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 路具和隧道共用石料细纹。按几何坐标烘入接地暗部、渗水痕迹与壁面灯光，镜中使用同一光照。 */
function detailSurface(mat: THREE.Material, texture: THREE.Texture | undefined, tunnel: boolean): void {
  mat.customProgramCacheKey = () => 'concrete-'+tunnel+'-'+!!texture;
  mat.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 point;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      point = position;
    `);
    shader.uniforms.concrete = {value:texture};
    const grit = texture ? `
      vec2 coord = vec2(point.z+point.x,point.y+point.x*.45);
      float stone = texture2D(concrete,coord*.22).r;
      float streak = texture2D(concrete,coord*vec2(.045,.006)).r;
      diffuseColor.rgb *= clamp(1.+(stone-.11)*1.1+(streak-.11)*1.32,.66,1.24);
    ` : '';
    const shade = tunnel ? `
      vec2 d = vec2(abs(abs(abs(point.x)-8.4)-4.7),abs(mod(point.z,10.)-5.));
      float strip = max(0.,1.-smoothstep(1.2,5.,d.y));
      float arc = smoothstep(3.4,6.5,point.y);
      float halo = max(0.,1.-smoothstep(.17,2.6,d.x))*arc;
      float warm = strip*(.32+.68*halo);
      float ceiling = 1.-smoothstep(.08,.29,abs(mod(point.z,5.)-2.5));
      float tile = 1.-smoothstep(.007,.021,abs(mod(point.y,.30)-.15));
      diffuseColor.rgb *= mix(.36,.28,arc)+warm*.86;
      diffuseColor.rgb *= 1.-mix(.17*tile,.26*ceiling,arc);
      diffuseColor.rgb += vec3(1.,.85,.63)*(.015*warm+.17*halo*pow(strip,3.));
    ` : `
      diffuseColor.rgb *= mix(.46,1.,smoothstep(.0,1.8,point.y));
    `;
    shader.fragmentShader = 'varying vec3 point; uniform sampler2D concrete;\n'+
      shader.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\n'+grit+shade);
  };
}
