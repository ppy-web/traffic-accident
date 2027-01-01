import * as THREE from 'three';
import { themeAt } from './ScenicRoute';
import { tunnelCoverAt } from '../../core/world/BiomeTimeline';
import { segmentAt } from '../../core/world/RouteScript';
import { HIGHWAY_SPEC } from '../../core/world/HighwayConfig';
import { StaticBatch } from './StaticBatch';
import { BRIDGE_HALF_DEPTH, cabinetDoor, overpass, tunnel } from './Crossings';

const length = HIGHWAY_SPEC.chunkLength;
export const tunnelAt = (key: number) => segmentAt(key).hasTunnel;
export const bridgeAt = (key: number) => segmentAt(key).hasOverpass;

/** 跨线桥预留的净空按绝对里程计算，倒车、换原点或改道时保持同一盏灯的高度。 */
export function bridgeClearanceAt(s: number): boolean {
  const phase = s;
  const key = Math.floor(phase/length);
  return bridgeAt(key) && Math.abs(phase-(key+.5)*length) <= BRIDGE_HALF_DEPTH+.18;
}

export const farmlandAt = (key: number) => segmentAt(key).hasFarmland;
/** 广告门架避开跨线桥，同时供道路两侧的树木预留净空。 */
export function billboardOffset(key: number): number | null {
  if (key === 1 || key === 13) return 0;
  if (key === 4) return 65;
  if (key === 10) return -65;
  const seg = segmentAt(key);
  if (key < 14 || seg.hasTunnel || seg.signLegend || seg.hasVms || seg.hasEtcGantry || seg.variant > 2) return null;
  return seg.hasOverpass ? 65 : (seg.variant - 1)*45;
}

/** 隧道口按绝对坐标过渡，回放和重试不依赖上一帧光照。 */
export function tunnelCover(s: number): number {
  return tunnelCoverAt(s);
}

export class Scenery {
  private readonly surface = new THREE.MeshLambertMaterial({vertexColors:true,flatShading:true});
  private readonly lining = new THREE.MeshBasicMaterial({vertexColors:true,toneMapped:false});
  private readonly marker = tunnelMarkers();

  constructor() { tunnelLighting(this.lining); }

  build(key: number, hasSolarBarrier = false, interchange = false): THREE.Group {
    const group = new THREE.Group();
    const near = new StaticBatch(), lights = new StaticBatch(), lining = new StaticBatch();
    const inTunnel = tunnelAt(key) && !interchange;
    const city = themeAt((key+.5)*length)==='city';
    if (key >= -4 && key < 87) {
      near.box(0xa5a6a1,-70,11.1,0,5.3,1.7,length);
      for (let i=0;i<5;i++) near.box(0x9d9b92,-70,4.3,i*40-80,2.7,13,2.9);
      for (const x of [-71,-69]) near.box(0x53575b,x,12,0,.18,.14,length);
    }

    if (inTunnel) {
      tunnel(near,lining,lights,segmentAt(key).isTunnelEntrance,segmentAt(key).isTunnelExit);
    } else if (!interchange) {
      if (bridgeAt(key)) overpass(near,near);
      if (city) cableStayedBridge(near,near,key);
      if (hasSolarBarrier && !city && key%3===0) {
        const panels = new StaticBatch();
        solarBarrier(panels,panels);
        const mesh = panels.mesh(this.surface,3);
        mesh.name = 'Solar';
        group.add(mesh);
      }
    }
    if (city) {
      near.box(0x777f98,110,14.5,0,10,1.4,length);
      for (const z of [-80,-40,0,40,80]) near.box(0x65708a,110,5,z,2.6,18,3.5);
    }
    if (!near.empty) {
      const mesh = near.mesh(this.surface);
      mesh.receiveShadow = true;
      mesh.castShadow = bridgeAt(key) || inTunnel;
      group.add(mesh);
    }
    if (!lights.empty) group.add(lights.mesh(this.marker));
    if (!lining.empty) group.add(lining.mesh(this.lining));
    return group;
  }
}

function solarBarrier(near: StaticBatch, detail: StaticBatch): void {
  for (const side of [-1, 1]) {
    const x = side * 16.55;
    near.box(0x1b3a66,x,3.32,0,.14,1.14,length);
    for (let j = 0; j < 25; j++) {
      const z = j * 8 - 96;
      detail.box(0x9fb3c8,x,1.96,z,.19,3.92,.1);
    }
  }
}

/** 双塔斜拉桥，每隔两个分段布置一座主塔。 */
function cableStayedBridge(near: StaticBatch, detail: StaticBatch, key: number): void {
  for (const side of [-1, 1]) {
    near.box(0xc7ccd0, side * 16.2, 0.85, 0, 0.42, 1.35, length);
  }
  if (key % 2 === 0) {
    const towerH = 48;
    for (const side of [-1, 1]) {
      near.beam(0xcad6e5,[side*18,-4,0],[side*15.6,towerH,0],2.2,3.2);
      near.beam(0xffb55c,[side*18,1,1.61],[side*15.6,towerH,1.61],.23);
    }
    near.box(0xc8cdd2, 0, 14.5, 0, 35.4, 2.2, 2.6);
    near.box(0xc8cdd2, 0, 38.5, 0, 35.4, 2.6, 2.6);
    for (const side of [-1, 1]) {
      for (let i = 1; i <= 7; i++) {
        const anchorY = 21 + i * 3.4;
        const deckZ = i * 12.5;
        detail.beam(0xe2e6ea, [side * (18-2.4*(anchorY+4)/52), anchorY, 0], [side * 16.1, 1.2, deckZ], 0.16);
        detail.beam(0xe2e6ea, [side * (18-2.4*(anchorY+4)/52), anchorY, 0], [side * 16.1, 1.2, -deckZ], 0.16);
      }
    }
  }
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

function tunnelLighting(mat: THREE.Material): void {
  mat.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 point,wallEye;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      point = position;
      wallEye = cameraPosition-(modelMatrix*vec4(position,1.)).xyz;
    `);
    const shade = `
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
    `;
    shader.fragmentShader = 'varying vec3 point,wallEye;\n'+
      shader.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\n'+shade);
  };
}
