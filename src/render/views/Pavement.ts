import * as THREE from 'three';
import { StaticBatch } from './StaticBatch';
import { HIGHWAY_SPEC, TOTAL_ROAD_WIDTH } from '../../core/world/HighwayConfig';
import { RoadLight } from './Landscape';

const periods = 13;
const {laneWidth,medianWidth,lanesPerDirection,chunkLength} = HIGHWAY_SPEC;

/** 三个周期 36 / 40 / 10 m 和积水噪声均能整除 3600 m，只传相位以保持浮点精度。 */
export class RoadProjection {
  readonly originZ = { value:0 };
  readonly carPos = { value:new THREE.Vector3() };
  readonly carDir = { value:new THREE.Vector3(0,0,-1) };
  readonly lamps = { value:1 };

  update(root: THREE.Object3D,origin: number,lamps: boolean): void {
    this.originZ.value = origin%3600;
    this.carPos.value.copy(root.position);
    const dir = this.carDir.value.set(0,0,-1).applyQuaternion(root.quaternion);
    dir.y = 0;
    dir.normalize();
    this.lamps.value = Number(lamps);
  }
}

/** 把灯座投影到相机与路面片元的连线上。道路纵向用灯具的绝对里程布相位。 */
const streaks = /* glsl */ `
  float reflectionStrip(vec2 p, float lampX, float phase, float spacing, float grain, float pool) {
    float dz = cameraPosition.z-p.y;
    float ahead = mod(sign(dz)*phase+spacing*.12,spacing)-spacing*.12;
    float t = clamp(abs(dz)/max(.2,abs(dz)+ahead),0.,1.);
    float crossDist = p.x-mix(cameraPosition.x,lampX,t);
    float width = (.14+.19*t+.12*grain)*(1.-.28*pool);
    float u = crossDist/width;
    float lengthMask = smoothstep(-.12,.08,ahead/spacing)*(1.-smoothstep(.35,.88,ahead/spacing));
    float glint = 1./(1.+u*u);
    return glint*glint*lengthMask*smoothstep(.5,4.,abs(dz));
  }
`;

export function pavement(light = new RoadLight(), projection = new RoadProjection()): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({vertexColors:true,roughness:.94});
  mat.customProgramCacheKey = () => 'block-pavement';
  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms,{
      uRain:light.rain,uNight:light.night,uDusk:light.dusk,uAurora:light.aurora,
      uOriginZ:projection.originZ,uCarPos:projection.carPos,uCarDir:projection.carDir,uLamps:projection.lamps,
    });
    shader.vertexShader = 'attribute vec3 paint; attribute float shelter; varying vec3 roadway;\n'+
      shader.vertexShader.replace('#include <color_vertex>','#include <color_vertex>\n vColor.rgb *= paint;').replace('#include <begin_vertex>',`
        #include <begin_vertex>
        roadway = vec3((modelMatrix*vec4(position,1.)).xz,shelter);
      `);
    shader.fragmentShader = `
      varying vec3 roadway;
      uniform float uRain, uNight, uDusk, uAurora, uOriginZ, uLamps;
      uniform vec3 uCarPos, uCarDir;
      ${streaks}
    `+shader.fragmentShader.replace('#include <map_fragment>',`
      #include <map_fragment>
      vec2 pRoad = roadway.xy;
      float s = uOriginZ-pRoad.y;
      float tunnel = roadway.z;
      float marking = step(.4,vColor.r);
      float wet = uRain*(1.-.85*tunnel);
      float pool = .42*wet;
      float grain = .5;
      diffuseColor.rgb *= 1.-wet*.24*(1.-.72*marking);
    `).replace('#include <roughnessmap_fragment>',`
      #include <roughnessmap_fragment>
      roughnessFactor = mix(.95-.27*marking,.29,wet);
    `).replace('#include <opaque_fragment>',`
      float headlights = max(tunnel,uNight+.37*uDusk);
      if (headlights>.001 && marking>.01) {
        vec2 r = pRoad-uCarPos.xz;
        float ahead = dot(r,uCarDir.xz);
        float across = abs(dot(r,vec2(-uCarDir.z,uCarDir.x)));
        float beam = (1.-smoothstep(.48,1.,across/max(1.,1.45+.235*ahead))) *
          smoothstep(1.,5.,ahead)*(1.-smoothstep(22.,80.,ahead));
        outgoingLight += vColor.rgb*marking*beam*headlights*vec3(.66,.77,.89);
      }
      if (wet>.001 || tunnel>.001) {
        float side = sign(pRoad.x);
        float intensity = (.32+grain*grain*1.17)*(.24+.76*pool);
        if (tunnel<1. && uLamps>.5) {
          float line = reflectionStrip(pRoad,side*2.85,15.-s,40.,grain,pool);
          outgoingLight += mix(vec3(.42,.71,1.),vec3(.30,1.,.84),uAurora)*line*intensity*wet*(1.-tunnel);
        }
        if (tunnel>.001) {
          float rail = side*(abs(pRoad.x)<8.4 ? 3.7 : 13.1);
          float line = reflectionStrip(pRoad,rail,5.-s,10.,grain,pool);
          outgoingLight += vec3(1.,.73,.42)*line*tunnel*(.035+uRain*intensity*.41);
        }
      }
      #include <opaque_fragment>
    `);
    light.staticLighting(shader,'asphalt');
  };
  return mat;
}

/** 路面顶点色烘焙高架桥与隧道的遮光，关闭阴影时洞内灯池仍可见。 */
export function roadSurface(section: 'open'|'bridge'|'tunnel', portal?: 'entrance'|'exit'): THREE.BufferGeometry {
  // 将油漆与沥青切在同一平面，消除远处叠面闪烁。标线与后视镜共用这批索引。
  const batch = new StaticBatch();
  const inner = medianWidth/2, shoulder = inner+lanesPerDirection*laneWidth;
  const bands = [
    [0,0x465065],[inner+.12,0xfbb84a],[inner+.29,0x41495b],
    [inner+laneWidth-.09,0xfff4d9],[inner+laneWidth+.09,0x41495b],
    [inner+2*laneWidth-.09,0xfff4d9],[inner+2*laneWidth+.09,0x41495b],
    [shoulder-.09,0xfff4d9],[shoulder+.09,0x555b66],
    [TOTAL_ROAD_WIDTH/2-.22,0xfff4d9],[TOTAL_ROAD_WIDTH/2,0],
  ] as const;
  const half = chunkLength/2;
  const rows = new Set([half,-half]);
  const period = chunkLength/periods;
  for (let i=0;i<periods;i++) {
    rows.add(half-(i+.12)*period);
    rows.add(half-(i+.52)*period);
  }
  if (section!=='open') for(let z=-half;z<half;z+=2) rows.add(z);
  const zs = [...rows].sort((a,b)=>b-a);
  for (let j=1;j<zs.length;j++) {
    const z = zs[j-1]!, end = zs[j]!, phase = ((half-(z+end)/2)/period)%1;
    for (let i=0;i<bands.length-1;i++) {
      const [x,value] = bands[i]!, x2 = bands[i+1]![0];
      const dash = i===3 || i===5;
      const color = new THREE.Color(dash && (phase<.12 || phase>.52) ? 0x41495b : value);
      batch.quad([x,0,z],[x2,0,z],[x2,0,end],[x,0,end],color);
      batch.quad([-x2,0,z],[-x,0,z],[-x,0,end],[-x2,0,end],color);
    }
  }
  const road = batch.geometry();
  const p = road.getAttribute('position'),uv = road.getAttribute('uv');
  const colors = new THREE.BufferAttribute(new Float32Array(3*p.count),3);
  const shelter = new THREE.BufferAttribute(new Float32Array(p.count),1);
  for (let i=0;i<p.count;i++) {
    const x = Math.abs(p.getX(i)), z = p.getZ(i);
    uv.setXY(i,p.getX(i)/TOTAL_ROAD_WIDTH+.5,.5-z/chunkLength);
    let k = 1, pool = 0;
    if (section === 'bridge') {
      k = 0.48+0.52*THREE.MathUtils.smoothstep(Math.abs(z+4.5),6.3,8.7);
    } else if (section === 'tunnel') {
      const shade = portal === 'entrance' ? 1-THREE.MathUtils.smoothstep(z,half-14,half)
        : portal === 'exit' ? THREE.MathUtils.smoothstep(z,-half,-half+14) : 1;
      const light = (1-Math.cos(z*Math.PI/5))*0.5;
      shelter.setX(i,shade);
      pool = light * shade * (0.3+0.7*Math.cos((x-3.5)*Math.PI/9.5)**2);
      k = 1-shade*0.31;
    }
    colors.setXYZ(i,k+pool*0.61,k+pool*0.52,k+pool*0.29);
  }
  road.setAttribute('paint',road.getAttribute('color'));
  road.setAttribute('color',colors);
  road.setAttribute('shelter',shelter);
  return road;
}

/** 一张图集同时绘制四处半圆标线和路侧确认牌。中心点的间距为 50 / 50 / 100 m。 */
export function distanceConfirmationBars(): THREE.Group {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const pieces = new StaticBatch(), white = new THREE.Color(0xffffff);
  ctx.textAlign = 'center';
  for (const [i,m] of [0,50,100,200].entries()) {
    const x = i*128 + 64, z = chunkLength/2-m;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.arc(x,78,51,Math.PI,2*Math.PI);
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 32px sans-serif';
    ctx.fillText(m+'m',x,110);
    ctx.fillStyle = '#086542';
    ctx.fillRect(x-61,132,122,120);
    ctx.strokeRect(x-56,137,112,110);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 36px sans-serif';
    ctx.fillText(m+'m',x,209);
    const u = i/4;
    for (let lane=0;lane<lanesPerDirection;lane++) {
      const cx = medianWidth/2+(lane+.5)*laneWidth;
      pieces.quad([cx-1.35,.025,z+2.2],[cx+1.35,.025,z+2.2],[cx+1.35,.025,z-2.2],[cx-1.35,.025,z-2.2],white,white,u,.5,u+.25,1);
    }
    pieces.quad([15.9,1.55,z],[17.6,1.55,z],[17.6,3.25,z],[15.9,3.25,z],white,white,u,0,u+.25,.5);
    pieces.quad([16.69,-.3,z],[16.81,-.3,z],[16.81,1.6,z],[16.69,1.6,z],white,white,.013,.08,.014,.12);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const group = new THREE.Group();
  group.name = 'DistanceConfirmationBars';
  group.add(pieces.mesh(new THREE.MeshBasicMaterial({map,alphaTest:.35,polygonOffset:true,polygonOffsetFactor:-2}),3));
  return group;
}
