import * as THREE from 'three';
import { SeededRandom } from '../../core/rng/SeededRandom';
import { BIOME_CYCLE_LENGTH, biomeAt, TUNNEL_CHUNK_COUNT, TUNNEL_CHUNK_KEY, tunnelCoverAt } from '../../core/world/BiomeTimeline';
import { HIGHWAY_SPEC } from '../../core/world/HighwayConfig';
import { RoadLight, skyHaze } from './Landscape';
import { StaticBatch } from './StaticBatch';
import { BRIDGE_HALF_DEPTH, cabinetDoor, overpass, tunnel } from './Crossings';

const length = HIGHWAY_SPEC.chunkLength;
const tunnelKey = TUNNEL_CHUNK_KEY;
export const tunnelAt = (key: number) => key >= tunnelKey && key < tunnelKey + TUNNEL_CHUNK_COUNT;
export const bridgeAt = (key: number) => key === 4 || key === 10;

/** 跨线桥预留的净空按绝对里程计算，倒车、换原点或改道时保持同一盏灯的高度。 */
export function bridgeClearanceAt(s: number): boolean {
  const phase = THREE.MathUtils.euclideanModulo(s,BIOME_CYCLE_LENGTH);
  const key = Math.floor(phase/length);
  return bridgeAt(key) && Math.abs(phase-(key+.5)*length) <= BRIDGE_HALF_DEPTH+.18;
}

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
  private readonly windows: THREE.MeshBasicMaterial;
  private readonly water = new THREE.MeshStandardMaterial({color:0x547877,roughness:0.18,metalness:0.34});
  private readonly marker = tunnelMarkers();

  constructor(concrete?: THREE.Texture, sky?: THREE.Texture, light = new RoadLight()) {
    this.windows = skyline(light);
    skyHaze(this.windows,sky,light);
    this.surface = new THREE.MeshLambertMaterial({vertexColors:true});
    this.lining = new THREE.MeshBasicMaterial({vertexColors:true,toneMapped:false});
    detailSurface(this.surface,concrete,false,light);
    skyHaze(this.surface,sky,light);
    detailSurface(this.lining,concrete,true,light);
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
      // 高楼在林带背后，先让树冠写深度，减少整片被遮住的窗格着色。
      mesh.renderOrder = pieces===glass || (pieces===detail && biome==='suburb') ? 6 : 2;
      if (pieces===glass) {
        // 每幢楼按整扇窗平移图集原点，让相邻建筑的亮灯楼层错开。
        const uv = mesh.geometry.getAttribute('uv');
        for (let i=0;i<uv.count;i+=24) {
          const u = Math.floor(rng.next()*5)/5,v = Math.floor(rng.next()*8)/8;
          for (let j=i;j<i+24;j++) uv.setXY(j,uv.getX(j)+u,uv.getY(j)+v);
        }
      }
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

/** 窗框、遮檐、窗帘和室内亮度共用一张 RGBA 图。Alpha 的空余量为亮灯遮罩。 */
function facade(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;
  const rng = new SeededRandom(9032);
  ctx.fillStyle = '#dbdcd8';
  ctx.fillRect(0,0,512,1024);
  for (let row=0;row<8;row++) {
    const top = row*128;
    ctx.fillStyle = '#acb2af';
    ctx.fillRect(0,top,512,6);
    ctx.fillStyle = '#f5f3ec';
    ctx.fillRect(0,top+6,512,3);
    for (let col=0;col<5;col++) {
      const x = 9+Math.floor(col*512/5), y = top+19;
      const cool = rng.next()<.29;
      const glass = ctx.createLinearGradient(0,y,0,y+79);
      glass.addColorStop(0,cool ? '#92b6d2' : '#9caaae');
      glass.addColorStop(.58,cool ? '#68889f' : '#727e84');
      glass.addColorStop(1,cool ? '#3b5366' : '#434d50');
      ctx.fillStyle = '#78838a';
      ctx.fillRect(x-2,y-2,88,84);
      ctx.fillStyle = '#30393d';
      ctx.fillRect(x,y,84,80);
      ctx.fillStyle = glass;
      ctx.fillRect(x+4,y+4,76,72);
      if (rng.next()<.5) {
        const depth = Math.floor(rng.range(10,63));
        ctx.fillStyle = '#c4c7bf73';
        ctx.fillRect(x+4,y+4,76,depth);
        ctx.fillStyle = '#222e333b';
        for (let dy=5;dy<depth;dy+=5) ctx.fillRect(x+4,y+4+dy,76,1.4);
      } else {
        ctx.fillStyle = '#dfdbcf69';
        ctx.fillRect(x+4,y+4,rng.range(6,28),72);
        const right = rng.range(9,35);
        ctx.fillRect(x+80-right,y+4,right,72);
      }
      const shade = ctx.createLinearGradient(0,y-5,0,y+18);
      shade.addColorStop(0,'#1c2634ac');
      shade.addColorStop(1,'#24334600');
      ctx.fillStyle = shade;
      ctx.fillRect(x-2,y-5,88,24);
      const lit = rng.next()<.54 ? rng.range(.38,.83) : 0;
      if (lit) {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.fillStyle = 'rgba(0,0,0,'+lit+')';
        ctx.fillRect(x+4,y+5,76,71);
        ctx.globalCompositeOperation = 'source-over';
      }
      ctx.fillStyle = '#455058';
      ctx.fillRect(x+39,y+1,5,78);
      ctx.fillStyle = '#a1acb1';
      ctx.fillRect(x+40,y,2,79);
      ctx.fillStyle = '#909a9a';
      ctx.fillRect(x-3,y+81,90,6);
      ctx.fillStyle = '#f5f6f0';
      ctx.fillRect(x-3,y+80,90,3);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function skyline(light: RoadLight): THREE.MeshBasicMaterial {
  const mat = new THREE.MeshBasicMaterial({map:facade(),vertexColors:true});
  mat.customProgramCacheKey = () => 'skyline-lit-v2';
  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms,{
      uNight:light.night,uDusk:light.dusk,uAurora:light.aurora,
      uSunDir:light.sunDir,uSun:light.sunlight,uSky:light.skylight,uGround:light.ground,
    });
    shader.vertexShader = 'uniform vec3 uSunDir,uSun,uSky,uGround;\n'+
      shader.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        vec3 hemi = mix(uGround,uSky,normal.y*.5+.5);
        vColor.rgb *= hemi*.45+uSun*max(0.,dot(uSunDir,normal));
      `);
    shader.fragmentShader = 'uniform float uNight,uDusk,uAurora;\n'+
      shader.fragmentShader.replace('#include <opaque_fragment>',`
        float lit = (1.-sampledDiffuseColor.a)*(.29*uDusk+uNight);
        float cool = smoothstep(.055,.15,sampledDiffuseColor.b-sampledDiffuseColor.r);
        vec3 lamps = mix(vec3(1.22,.62,.235),vec3(.67,.88,1.03),cool);
        outgoingLight *= 1.-.44*uNight;
        outgoingLight += lamps*lit*(.52+.9*sampledDiffuseColor.g)*(1.-.15*uAurora);
        #include <opaque_fragment>
      `);
  };
  return mat;
}

function tunnelMarkers(): THREE.MeshBasicMaterial {
  const mat = new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide,toneMapped:false});
  const door = cabinetDoor();
  mat.customProgramCacheKey = () => 'tunnel-marker-v1';
  mat.onBeforeCompile = shader => {
    shader.uniforms.cabinet = {value:door};
    shader.vertexShader = 'varying vec2 doorUv;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      doorUv = uv-vec2(2.,0.);
    `);
    shader.fragmentShader = 'uniform sampler2D cabinet; varying vec2 doorUv;\n'+
      shader.fragmentShader.replace('#include <color_fragment>',`
        #include <color_fragment>
        if (doorUv.x>=0.) diffuseColor.rgb *= texture2D(cabinet,doorUv).rgb;
      `);
  };
  return mat;
}

/** 路具和隧道共用石料细纹。按几何坐标烘入接地暗部、渗水痕迹与壁面灯光，镜中使用同一光照。 */
function detailSurface(mat: THREE.Material, texture: THREE.Texture | undefined, tunnel: boolean, light: RoadLight): void {
  mat.customProgramCacheKey = () => 'concrete-v4-'+tunnel+'-'+!!texture;
  mat.onBeforeCompile = shader => {
    if (!tunnel) light.staticLighting(shader,'stone');
    shader.vertexShader = 'varying vec3 point,wallEye;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      point = position;
      wallEye = cameraPosition-(modelMatrix*vec4(position,1.)).xyz;
    `);
    shader.uniforms.concrete = {value:texture};
    const grit = texture ? `
      vec2 coord = vec2(point.z+point.x,point.y+point.x*.45);
      float stone = texture2D(concrete,coord*.22).r;
      float streak = textureLod(concrete,coord*vec2(.045,.006),3.).g;
      diffuseColor.rgb *= clamp(1.+(stone-.11)*1.1+(streak-.11)*1.32,.66,1.24);
    ` : '';
    const shade = tunnel ? `
      vec2 d = vec2(abs(abs(abs(point.x)-8.4)-4.7),abs(mod(point.z,10.)-5.));
      float strip = 1.-smoothstep(1.2,5.,d.y);
      float arc = smoothstep(3.4,6.5,point.y);
      float halo = (1.-smoothstep(.17,2.6,d.x))*arc;
      float warm = strip*(.32+.68*halo);
      float ceiling = 1.-smoothstep(.08,.29,abs(mod(point.z,5.)-2.5));
      vec2 grout = abs(mod(point.yz,vec2(.30,1.))-vec2(.15,.5));
      vec2 aa = max(fwidth(point.yz),vec2(.002));
      vec2 tile = (1.-smoothstep(vec2(.004),vec2(.011)+aa,grout))*min(vec2(1.),.026/aa);
      float joints = max(tile.x,tile.y);
      float soot = smoothstep(4.1,7.65,point.y);
      diffuseColor.rgb *= (mix(.37,.24,arc)+warm*.84)*(1.-.47*soot);
      diffuseColor.rgb *= 1.-mix(.27*joints,.24*ceiling,arc);
      diffuseColor.rgb += vec3(1.,.85,.63)*(.018*warm+.15*halo*strip*strip*strip);
      // 下半墙的釉面只在斜视和灯座附近产生窄高光，灰缝不反光。
      float glaze = smoothstep(.99,1.38,point.y)*(1.-smoothstep(3.13,3.4,point.y));
      if (glaze>0.) {
        float glance = 1.-abs(normalize(wallEye).x);
        float seam = abs(mod(point.z-wallEye.z*(2.55/max(.4,abs(wallEye.x))),10.)-5.);
        float shine = (.024+.105*(1.-smoothstep(.0,2.75,seam)))*glance*glance;
        diffuseColor.rgb += vec3(1.,.88,.69)*shine*glaze*(1.-joints);
      }
    ` : `
      diffuseColor.rgb *= mix(.46,1.,smoothstep(.0,1.8,point.y));
    `;
    shader.fragmentShader = 'varying vec3 point,wallEye; uniform sampler2D concrete;\n'+
      shader.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\n'+grit+shade);
  };
}
