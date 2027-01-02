import * as THREE from 'three';
import { StaticBatch } from './StaticBatch';
import { SeededRandom } from '../../core/rng/SeededRandom';
import { HIGHWAY_SPEC, TOTAL_ROAD_WIDTH } from '../../core/world/HighwayConfig';
import { applyRoadCurveToMaterial } from '../effects/RoadCurveShader';
import { RoadLight, type Landscape } from './Landscape';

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

/** 标线单独铺满横断面，纵向每块正好 13 个周期。虚实交界和石料纹理使用独立的采样尺度。 */
function markings(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 1024;
  const g = canvas.getContext('2d')!;
  const unit = canvas.width/TOTAL_ROAD_WIDTH;
  const center = canvas.width/2;
  const rng = new SeededRandom(377);
  const wear = new SeededRandom(846);
  const inner = medianWidth/2;
  const shoulder = inner+lanesPerDirection*laneWidth;
  const stripe = (x: number, w: number, color: string, dashed = false) => {
    g.fillStyle = color;
    g.fillRect(x-w/2,dashed ? 126 : 0,w,dashed ? 400 : canvas.height);
  };
  // 保留标线中心的识别度，断边和骨料露底只写入启动时的贴图。
  const paint = (x: number,w: number,color: string,dashed = false) => {
    stripe(x,w,color,dashed);
    const start = dashed ? 126 : 0, end = dashed ? 526 : canvas.height;
    for (let j=0;j<(end-start)*.53;j++) {
      const chip = wear.next()<.62;
      const dx = chip ? (wear.next()<.5 ? -1 : 1)*.47 : wear.range(-.45,.45);
      g.fillStyle = chip ? '#42454766' : '#4a4b4c45';
      g.fillRect(x+dx*w-.5,wear.range(start,end),wear.range(.28,1.7),wear.range(.5,chip?4.6:2));
    }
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
    paint(at(inner+0.21),unit*0.16,'#efb638');
    for (let lane=1;lane<lanesPerDirection;lane++) {
      const x = at(inner+lane*laneWidth);
      stripe(x+unit*0.105,2.4,'#25272860');
      paint(x,unit*0.155,'#e9e8e2',true);
    }
    paint(at(shoulder),unit*0.17,'#e3e2dc');
    stripe(at(shoulder+0.135),unit*0.027,'#414141');
    paint(at(TOTAL_ROAD_WIDTH/2-0.15),unit*0.115,'#d4d2c8');
    // 轻微沥青修补块与重刹轮胎印，增强路面质感而不破坏标线识别
    for (let p = 0; p < 3; p++) {
      const px = at(inner + (0.4 + rng.next() * (lanesPerDirection - 0.8)) * laneWidth);
      const py = rng.range(80, canvas.height - 160);
      g.fillStyle = p === 0 ? 'rgba(38,42,46,0.22)' : 'rgba(26,28,31,0.16)';
      g.fillRect(px - unit * 0.7, py, unit * 1.4, rng.range(55, 130));
    }
    // 不透明路面不使用混合，空闲 Alpha 存横向车辙权重，标线从同一采样的红通道提取。
    g.globalCompositeOperation = 'destination-out';
    for (let lane=0;lane<lanesPerDirection;lane++) {
      const x = at(inner+(lane+.5)*laneWidth);
      for (const offset of [-.84,.84]) {
        gradient(x+unit*offset,1.42*unit,'#0000','#000a','#0000');
      }
    }
    g.globalCompositeOperation = 'source-over';
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1,periods);
  tex.anisotropy = 8;
  return tex;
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

export function pavement(maps: Landscape, light = new RoadLight(), projection = new RoadProjection()): THREE.MeshStandardMaterial {
  const normalMap = maps['asphalt-normal'] ?? null;
  normalMap?.repeat.set(10,5*periods);
  const mat = new THREE.MeshStandardMaterial({
    map:markings(), vertexColors:true, roughness:.91, normalMap, normalScale:new THREE.Vector2(.43,.43),
  });
  const aggregate = maps.asphalt;
  mat.customProgramCacheKey = () => 'pavement-v7-'+!!aggregate;
  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms,{
      aggregate:{value:aggregate},uRain:light.rain,uNight:light.night,uDusk:light.dusk,uAurora:light.aurora,
      uTunnelStyle:light.tunnelStyle,uTime:light.time,
      uOriginZ:projection.originZ,uCarPos:projection.carPos,uCarDir:projection.carDir,uLamps:projection.lamps,
    });
    shader.vertexShader = 'attribute float shelter; varying vec3 roadway;\n'+
      shader.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        roadway = vec3((modelMatrix*vec4(position,1.)).xz,shelter);
      `);
    shader.fragmentShader = `
      varying vec3 roadway;
      uniform sampler2D aggregate;
      uniform float uRain, uNight, uDusk, uAurora, uTunnelStyle, uTime, uOriginZ, uLamps;
      uniform vec3 uCarPos, uCarDir;
      ${streaks}
    `+shader.fragmentShader.replace('#include <map_fragment>',`
      #include <map_fragment>
      vec2 pRoad = roadway.xy;
      float s = uOriginZ-pRoad.y;
      float tunnel = roadway.z;
      float marking = smoothstep(.20,.66,sampledDiffuseColor.r);
      float track = clamp(1.5*(1.-sampledDiffuseColor.a),0.,1.);
      float wet = uRain*(1.-.85*tunnel);
      float pool = 0.;
      float grain = .5;
      ${aggregate ? `
        float stones = texture2D(aggregate,vMapUv*vec2(10.,5.)).r;
        float patches = texture2D(aggregate,vMapUv*vec2(2.44,16./13.)).g;
        grain = clamp(.5+6.2*(stones-.11)+3.*(patches-.11),0.,1.);
        diffuseColor.rgb *= 1.+(grain-.5)*(.69-.43*marking);
        if (wet>.001) {
          // 固定 mip 从同一张骨料图提取米级凹陷与更小的水洼边缘，避免随镜头缩放改变形状。
          vec2 pos = vec2(pRoad.x,s);
          float basin = textureLod(aggregate,pos*vec2(.061,.025),5.).r;
          float ripple = textureLod(aggregate,pos*vec2(.24,.125),4.).g;
          pool = smoothstep(.109,.122,basin*.68+ripple*.32+track*.008)*(1.-.62*marking);
        }
      ` : 'pool = .32*track;'}
      // 每 200 m 对三条车道独立错位。里程原点 3600 m 正好是 18 段。
      float lane = floor((abs(pRoad.x)-1.2)/3.75);
      float phase = fract(floor(s/200.)*7./18.+lane*.37);
      float center = abs(pRoad.x)-(lane*3.75+3.075);
      float ds = mod(s,200.)-24.-phase*95.;
      float repairMask = 1.-smoothstep(.93,1.,max(abs(center-.19)/1.3,abs(ds)/(1.8+phase)));
      float skid = (1.-smoothstep(.07,.135,abs(abs(center+.009*ds)-.78))) *
        smoothstep(15.,18.,ds)*(1.-smoothstep(22.,42.,ds));
      diffuseColor.rgb *= 1.-(.27*repairMask+.44*skid)*(1.-marking)*step(0.,lane)*step(lane,2.);
      float aa = max(.016,fwidth(s));
      float joint = 1.-smoothstep(.009,.024+aa,abs(mod(s+18.,36.)-18.));
      diffuseColor.rgb *= 1.-joint*.37*min(1.,.049/aa);
      diffuseColor.rgb *= 1.-wet*(.22+.29*pool)*(1.-.72*marking);
    `).replace('#include <roughnessmap_fragment>',`
      #include <roughnessmap_fragment>
      // 干态沥青保持高级哑光微砾质感，避免黄昏低角度逆光产生刺眼塑料油光条，同时保留雨天湿地漂亮反光。
      float dry = mix(.95-.14*track,.62,marking);
      float damp = mix(.51-.105*track-.065*marking,.075+.038*grain,pool);
      roughnessFactor = mix(dry,damp,wet);
    `).replace('#include <normal_fragment_maps>',`
      #ifdef USE_NORMALMAP_TANGENTSPACE
        // 路面始终水平，切线恒为 +X，副切线为 -Z，无需每片元重建 TBN。
        vec2 grit = texture2D(normalMap,vNormalMapUv).xy*2.-1.;
        grit *= normalScale*(1.-wet*(.40+.58*pool))*(1.-.44*marking);
        normal = normalize(mat3(viewMatrix)*vec3(grit.x,1.,-grit.y));
      #endif
    `).replace('#include <opaque_fragment>',`
      float headlights = max(tunnel,uNight+.37*uDusk);
      if (headlights>.001 && marking>.01) {
        vec2 r = pRoad-uCarPos.xz;
        float ahead = dot(r,uCarDir.xz);
        float across = abs(dot(r,vec2(-uCarDir.z,uCarDir.x)));
        float beam = (1.-smoothstep(.48,1.,across/max(1.,1.45+.235*ahead))) *
          smoothstep(1.,5.,ahead)*(1.-smoothstep(22.,80.,ahead));
        outgoingLight += sampledDiffuseColor.rgb*marking*beam*headlights*vec3(.66,.77,.89);
      }
      if (wet>.001 || tunnel>.001) {
        float side = sign(pRoad.x);
        float intensity = (.32+grain*grain*1.17)*(.24+.76*pool);
        if (tunnel<1. && uLamps>.5) {
          float line = reflectionStrip(pRoad,side*2.85,15.-s,40.,grain,pool);
          outgoingLight += mix(vec3(.42,.71,1.),vec3(.30,1.,.84),uAurora)*line*intensity*wet*(1.-tunnel);
        }
        if (tunnel>.001) {
          float innerLane = step(abs(pRoad.x), 8.4);
          float rail = side*(innerLane > .5 ? 3.7 : 13.1);
          float line = reflectionStrip(pRoad,rail,5.-s,10.,grain,pool);
          vec3 tunColor = vec3(1.,.73,.42);
          float tunBoost = .035+uRain*intensity*.41;
          if (uTunnelStyle > .5 && uTunnelStyle < 1.5) {
            // 时空虫洞隧道：流动星海冰青光轨 + 能量环路面脉冲倒影
            float ringWave = .55 + .45*sin(s*.42 - uTime*7.5);
            tunColor = mix(vec3(.18,.82,1.), vec3(.65,.42,1.), .35+.35*sin(s*.18-uTime*3.2));
            tunBoost = (.11 + .09*ringWave) + uRain*intensity*.45;
          } else if (uTunnelStyle >= 1.5 && uTunnelStyle < 2.5) {
            // 赛博朋克隧道：内侧品红霓虹 × 外侧赛博电光青双轨倒影
            tunColor = mix(vec3(.04,.94,1.), vec3(1.,.14,.68), innerLane);
            tunBoost = .13 + uRain*intensity*.52;
          } else if (uTunnelStyle >= 2.5) {
            // 极光棱镜隧道：翡翠青绿与极光紫流动倒影
            float wave = .5 + .5*sin(s*.16 + uTime*1.8);
            tunColor = mix(vec3(.08,.96,.62), vec3(.52,.32,1.), wave);
            tunBoost = .10 + uRain*intensity*.46;
          }
          outgoingLight += tunColor*line*tunnel*tunBoost;
        }
      }
      #include <opaque_fragment>
    `);
    light.staticLighting(shader,'asphalt');
  };
  return applyRoadCurveToMaterial(mat);
}

/** 路面顶点色烘焙高架桥与隧道的遮光，关闭阴影时洞内灯池仍可见。纵向加密至 40 段以丝滑贴合弯道与起伏坡道。 */
export function roadSurface(section: 'open'|'bridge'|'tunnel', portal?: 'entrance'|'exit'): THREE.BufferGeometry {
  const covered = section !== 'open';
  const road = new THREE.PlaneGeometry(TOTAL_ROAD_WIDTH,chunkLength,section === 'tunnel' ? 14 : 4,covered ? 100 : 40);
  road.rotateX(-Math.PI/2);
  const p = road.getAttribute('position');
  const colors = new THREE.BufferAttribute(new Float32Array(3*p.count),3);
  const shelter = new THREE.BufferAttribute(new Float32Array(p.count),1);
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
      shelter.setX(i,shade);
      pool = light * shade * (0.3+0.7*Math.cos((x-3.5)*Math.PI/9.5)**2);
      k = 1-shade*0.31;
    }
    colors.setXYZ(i,k+pool*0.61,k+pool*0.52,k+pool*0.29);
  }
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
  const bars = pieces.mesh(applyRoadCurveToMaterial(new THREE.MeshBasicMaterial({map,alphaTest:.35,polygonOffset:true,polygonOffsetFactor:-2})),3);
  bars.frustumCulled = false;
  group.add(bars);
  return group;
}
