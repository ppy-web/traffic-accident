import * as THREE from 'three';
import { SeededRandom } from '../../core/rng/SeededRandom';
import { HIGHWAY_SPEC, TOTAL_ROAD_WIDTH } from '../../core/world/HighwayConfig';
import type { Landscape } from './Landscape';

const periods = 13;
const {laneWidth,medianWidth,lanesPerDirection,chunkLength} = HIGHWAY_SPEC;

/** 标线单独铺满横断面，纵向每块正好 13 个周期。虚实交界和石料纹理使用独立的采样尺度。 */
function markings(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 1024;
  const g = canvas.getContext('2d')!;
  const unit = canvas.width/TOTAL_ROAD_WIDTH;
  const center = canvas.width/2;
  const rng = new SeededRandom(377);
  const inner = medianWidth/2;
  const shoulder = inner+lanesPerDirection*laneWidth;
  const stripe = (x: number, w: number, color: string, dashed = false) => {
    g.fillStyle = color;
    g.fillRect(x-w/2,dashed ? 126 : 0,w,dashed ? 400 : canvas.height);
  };
  const gradient = (x: number,w: number,a: string,b: string,c: string) => {
    const fill = g.createLinearGradient(x-w/2,0,x+w/2,0);
    fill.addColorStop(0,a);
    fill.addColorStop(0.5,b);
    fill.addColorStop(1,c);
    g.fillStyle = fill;
    g.fillRect(x-w/2,0,w,canvas.height);
  };
  stripe(center,canvas.width,'#4c5055');
  for (const side of [-1,1]) {
    const at = (m: number) => center+side*m*unit;
    stripe(at(shoulder+1.5),3*unit,'#555556');
    stripe(at(inner+0.3),0.6*unit,'#525252');
    for (let i=0;i<lanesPerDirection;i++) {
      const x = at(inner+(i+0.5)*laneWidth);
      gradient(x,3.6*unit,'#a8a6a126','#4d505200','#b8b3a925');
      for (const offset of [-0.84,0.84]) {
        const pos = x+offset*unit;
        gradient(pos,unit*1.42,'#181e2500','#181e2527','#181e2500');
        for (let j=0;j<25;j++) {
          stripe(pos+rng.range(-0.36,0.36)*unit,rng.range(0.3,2.2),'#15191d0a');
        }
      }
    }
    for (const m of [inner,TOTAL_ROAD_WIDTH/2]) {
      gradient(at(m),unit*2.2,'#443d3300','#181b20ab','#443d3300');
      gradient(at(m),unit*0.6,'#181b2000','#0e1319ac','#181b2000');
    }
    stripe(at(inner+0.21),unit*0.16,'#efb638');
    for (let lane=1;lane<lanesPerDirection;lane++) {
      const x = at(inner+lane*laneWidth);
      stripe(x+unit*0.105,2.4,'#25272860');
      stripe(x,unit*0.155,'#e9e8e2',true);
    }
    stripe(at(shoulder),unit*0.17,'#e3e2dc');
    stripe(at(shoulder+0.135),unit*0.027,'#414141');
    stripe(at(TOTAL_ROAD_WIDTH/2-0.15),unit*0.115,'#d4d2c8');
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1,periods);
  tex.anisotropy = 8;
  return tex;
}

export function pavement(maps: Landscape): THREE.MeshStandardMaterial {
  const normalMap = maps['asphalt-normal'] ?? null;
  normalMap?.repeat.set(10,5*periods);
  const mat = new THREE.MeshStandardMaterial({
    map:markings(), vertexColors:true, roughness:0.855, normalMap, normalScale:new THREE.Vector2(0.43,0.43),
  });
  const aggregate = maps.asphalt;
  if (aggregate) {
    // 同一张实拍沥青分两层取样。一层的粒径接近物理尺寸，另一层缓慢改变纵向明暗。
    mat.onBeforeCompile = shader => {
      shader.uniforms.aggregate = {value:aggregate};
      shader.fragmentShader = 'uniform sampler2D aggregate;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
        #include <map_fragment>
        float stones = texture2D(aggregate,vMapUv*vec2(10.,5.)).r;
        float patches = texture2D(aggregate,vMapUv*vec2(2.44,16./13.)).g;
        float marking = smoothstep(0.22,0.66,diffuseColor.r);
        float variation = clamp((stones-.11)*4.3+(patches-.11)*1.92,-.57,.85);
        diffuseColor.rgb *= 1.+variation*(1.-marking*.62);
      `);
    };
  }
  return mat;
}

/** 路面顶点色烘焙高架桥与隧道的遮光，关闭阴影时洞内灯池仍可见。 */
export function roadSurface(section: 'open'|'bridge'|'tunnel', portal?: 'entrance'|'exit'): THREE.BufferGeometry {
  const covered = section !== 'open';
  const road = new THREE.PlaneGeometry(TOTAL_ROAD_WIDTH,chunkLength,section === 'tunnel' ? 14 : 1,covered ? 100 : 1);
  road.rotateX(-Math.PI/2);
  const p = road.getAttribute('position');
  const colors = new THREE.BufferAttribute(new Float32Array(3*p.count),3);
  for (let i=0;i<p.count;i++) {
    const x = Math.abs(p.getX(i)), z = p.getZ(i);
    let k = 1, pool = 0;
    if (section === 'bridge') {
      k = 0.48+0.52*THREE.MathUtils.smoothstep(Math.abs(z+4.5),6.3,8.7);
    } else if (section === 'tunnel') {
      const half = chunkLength/2;
      const shade = portal === 'entrance' ? 1-THREE.MathUtils.smoothstep(z,half-14,half)
        : portal === 'exit' ? THREE.MathUtils.smoothstep(z,-half,-half+14) : 1;
      const light = (1-Math.cos(z*Math.PI/5))*0.5;
      pool = light * shade * (0.3+0.7*Math.cos((x-3.5)*Math.PI/9.5)**2);
      k = 1-shade*0.31;
    }
    colors.setXYZ(i,k+pool*0.61,k+pool*0.52,k+pool*0.29);
  }
  road.setAttribute('color',colors);
  return road;
}
