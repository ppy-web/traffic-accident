import * as THREE from 'three';
import { HIGHWAY_SPEC, TOTAL_ROAD_WIDTH, getForwardLaneCenterX } from '../../core/world/HighwayConfig';
import type { Biome } from '../../core/world/BiomeTimeline';
import type { SignLegend } from '../../core/world/RouteScript';
import { SeededRandom } from '../../core/rng/SeededRandom';
import { applyRoadCurveToMaterial, applyRoadCurveToObject } from '../effects/RoadCurveShader';
import { RoadLight, roadShadows } from './Landscape';
import { RoadProjection } from './Pavement';
import { StaticBatch } from './StaticBatch';

const length = HIGHWAY_SPEC.chunkLength;
const mid = HIGHWAY_SPEC.medianWidth/2;
const edge = TOTAL_ROAD_WIDTH/2;
const axis = getForwardLaneCenterX(1);
const steel = 0xb3b5ae;
const frame = 0x788483;

let steelGrain: THREE.DataTexture | undefined;

/** 拉丝沿行车方向延展，斑驳和板材折痕由同一份小图过滤，远端不闪烁。 */
function galvanized(): THREE.DataTexture {
  if (steelGrain) return steelGrain;
  const size = 128,pixels = new Uint8Array(size*size);
  const rng = new SeededRandom(268);
  for (let y=0;y<size;y++) {
    const brush = rng.range(-27,27);
    for (let x=0;x<size;x++) {
      const age = 13*Math.sin(2*Math.PI*x/size+Math.sin(4*Math.PI*y/size));
      pixels[y*size+x] = 126+brush+age+rng.range(-30,30);
    }
  }
  steelGrain = new THREE.DataTexture(pixels,size,size,THREE.RedFormat);
  steelGrain.wrapS = steelGrain.wrapT = THREE.RepeatWrapping;
  steelGrain.generateMipmaps = true;
  steelGrain.minFilter = THREE.LinearMipmapLinearFilter;
  steelGrain.magFilter = THREE.LinearFilter;
  steelGrain.needsUpdate = true;
  return steelGrain;
}

/** 同一截面沿道路连续拉伸。正反面共用压弯的波形板，折边朝向路面。 */
export function barriers(outer: 'all' | 'skipRight' | 'onlyRight' = 'all', splitMirrors = false, light?: RoadLight, green = false): THREE.Group {
  const group = new THREE.Group();
  const main = new StaticBatch(), posts = new StaticBatch(), studs = new StaticBatch();
  const metal = new THREE.MeshStandardMaterial({
    metalness:.54,roughness:.43,vertexColors:true,
  });
  metal.customProgramCacheKey = () => 'galvanized-rail-v3-'+!!light;
  metal.onBeforeCompile = shader => {
    if (light) light.staticLighting(shader,'steel');
    else roadShadows(shader);
    shader.uniforms.steelGrain = {value:galvanized()};
    shader.vertexShader = 'varying vec2 railUv;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      railUv = vec2(position.z*.125,position.y*1.55);
    `);
    shader.fragmentShader = 'uniform sampler2D steelGrain; varying vec2 railUv;\n'+
      shader.fragmentShader.replace('#include <color_fragment>',`
        #include <color_fragment>
        float patina = texture2D(steelGrain,railUv).r-.5;
        diffuseColor.rgb *= 1.+patina*.52;
      `).replace('#include <roughnessmap_fragment>',`
        #include <roughnessmap_fragment>
        roughnessFactor -= patina*.46;
      `);
  };
  const base = new THREE.MeshLambertMaterial({vertexColors:true});
  base.customProgramCacheKey = () => 'barrier-shadow-v2-'+!!light;
  base.onBeforeCompile = shader => light ? light.staticLighting(shader,'stone') : roadShadows(shader);
  const reflect = applyRoadCurveToMaterial(new THREE.MeshBasicMaterial({vertexColors:true}));
  applyRoadCurveToMaterial(metal);
  applyRoadCurveToMaterial(base);
  // 纵向每 8 m 一节（25 节，接缝在 4 m 奇数倍处，避开 z = 4.7 的路缘石单测采样点），让护栏与路缘石丝滑随弯道起伏弯曲。
  const segs = 25;
  const segLen = length / segs;
  // 填料止于路缘石内侧，再向石内埋入 1 cm，避免同位置的外立面在行驶时闪烁。
  const curbWidth = 0.19;
  if (outer !== 'onlyRight') {
    for (let k = 0; k < segs; k++) {
      const cz = -length/2 + (k + 0.5) * segLen;
      main.box(0x696659,0,0.065,cz,2*(mid-curbWidth+0.01),0.13,segLen);
      main.box(0x374845,0,0.74,cz,0.28,0.12,segLen);
    }
  }
  const profile = [-0.027,0.005,0.052,0.054,0.004,-0.017,0.004,0.054,0.052,0.005,-0.027];
  for (const side of [-1,1]) {
    if (outer === 'onlyRight' && side < 0) continue;
    if (outer !== 'onlyRight') {
      for (let k = 0; k < segs; k++) {
        const cz = -length/2 + (k + 0.5) * segLen;
        main.box(0xb4b0a4,side*(mid-curbWidth/2),0.112,cz,curbWidth,0.22,segLen);
        main.box(0x7a7d72,side*(mid-0.23),0.28,cz,0.17,0.42,segLen);
      }
    }
    const skipRight = side > 0 && outer === 'skipRight';
    if (!skipRight) {
      for (let k = 0; k < segs; k++) {
        const cz = -length/2 + (k + 0.5) * segLen;
        main.box(0x96948a,side*(edge+0.24),0,cz,0.56,0.07,segLen);
      }
    }
    for (const inside of [true,false]) {
      if (inside ? outer === 'onlyRight' : skipRight) continue;
      const dir = side*(inside ? 1 : -1);
      const x = side*(inside ? mid-0.105 : edge+0.08);
      for (let k = 0; k < segs; k++) {
        const z0 = -length/2 + k * segLen;
        const z1 = z0 + segLen;
        for (let i=1;i<profile.length;i++) {
          const y0 = 0.475+(i-1)*0.036;
          const a = x+dir*profile[i-1]!, b = x+dir*profile[i]!;
          const tint = new THREE.Color(i === 1 || i === profile.length-1 ? 0x69716f : steel);
          main.quad([a,y0,z0],[a,y0,z1],[b,y0+0.036,z1],[b,y0+0.036,z0],tint);
          // 仅薄板需要内外两面。分别给出真实法线，其余封闭箱体保持背面剔除。
          main.quad([a,y0,z1],[a,y0,z0],[b,y0+0.036,z0],[b,y0+0.036,z1],tint);
        }
      }
      for (let j=0;j<length/4;j++) {
        const z = -length/2+j*4+2;
        posts.box(frame,x-dir*0.155,0.452,z,0.156,0.87,0.16);
        // 加密反光道钉与轮廓标（每 4 m），高速飞驰时提供强烈光学流速参照
        studs.box(inside ? 0xe9b146 : 0xf2eee3,x+dir*0.45,0.026,z,0.095,0.03,0.095);
        if (j%2 === 0) {
          posts.box(0x323c3c,x-dir*0.12,0.912,z,0.15,0.19,0.055);
          studs.box(inside ? 0xffb83c : 0xf3f6ed,x-dir*0.12,0.921,z,0.106,0.116,0.064);
        }
        // 外侧每 16 m 加立百米里程/轮廓标柱，增强近景刷过节奏
        if (!inside && j%4 === 0) {
          posts.box(0xeef2f4,x-dir*0.46,0.56,z,0.13,1.12,0.06);
          studs.box(0x1f9f65,x-dir*0.46,0.94,z,0.135,0.22,0.07);
        }
      }
    }
  }
  if (green && outer !== 'onlyRight') {
    // 梯田路段采用简洁优雅的低多边形梯形修剪绿篱带（告别毛毛虫圆球）。
    for (let j=0;j<40;j++) {
      const z = -length/2+(j+.5)*length/40;
      const h = .42+.06*Math.sin(2.4*j);
      posts.box(j%2 ? 0x5c8c3d : 0x477738,0,.62+h*.5,z,.52,h,4.75);
      posts.box(0x7ca947,0,.62+h+.05,z,.38,.12,4.7);
    }
  }
  for (let j=0;!green && outer !== 'onlyRight' && j<length/2.4;j++) {
    // 轻量化中央防眩板：拉宽透光间距、收窄收矮板片，打开左侧风景视野。
    const z = -length/2+(j+0.5)*2.4;
    posts.box(0x526166,0,0.44,z,0.075,0.68,0.10);
    posts.box(0x415f58,0,1.02,z,0.34,0.56,0.045,-0.29);
    posts.box(0x88a098,0,1.30,z,0.345,0.045,0.052,-0.29);
  }
  const rails = main.mesh(metal,splitMirrors ? 3 : 0);
  rails.receiveShadow = true;
  const supports = posts.mesh(base,3);
  // 与绿板顶棱共用原批次，按实际高度把泥尘渐变烘入顶点色。
  const {position,color} = supports.geometry.attributes;
  const grime = new THREE.Color(0x4b4838), tint = new THREE.Color();
  for (let i=0;i<position!.count;i++) {
    if (Math.abs(position!.getX(i))>.32) continue;
    const y = position!.getY(i);
    const dust = 1-THREE.MathUtils.smoothstep(y,.72,1.52);
    tint.fromBufferAttribute(color!,i).lerp(grime,.58*dust).multiplyScalar(1.07-.38*dust);
    color!.setXYZ(i,tint.r,tint.g,tint.b);
  }
  supports.receiveShadow = true;
  supports.castShadow = true;
  const studMesh = studs.mesh(reflect,3);
  rails.frustumCulled = supports.frustumCulled = studMesh.frustumCulled = false;
  group.add(rails,supports,studMesh);
  if (!splitMirrors) return group;
  // 三面小镜只需连续的分隔带和外侧轮廓，纵向分 10 节以贴合弯道后视镜。
  const silhouette = new StaticBatch();
  const mSegs = 10;
  const mLen = length / mSegs;
  for (let k = 0; k < mSegs; k++) {
    const cz = -length/2 + (k + 0.5) * mLen;
    if (outer !== 'onlyRight') {
      silhouette.box(0x65736e,0,.44,cz,2*mid,.8,mLen);
      silhouette.box(0x486359,0,1.16,cz,.23,.78,mLen);
    }
    for (const side of [-1,1]) {
      if (side > 0 ? outer === 'skipRight' : outer === 'onlyRight') continue;
      silhouette.box(steel,side*(edge+.08),.65,cz,.17,.36,mLen);
    }
  }
  const mirMesh = silhouette.mesh(base,4);
  mirMesh.frustumCulled = false;
  group.add(mirMesh);
  return group;
}

const legends: Record<Biome, SignLegend> = {
  plain: { code: 'G2', left: '京沪高速', right: '上海方向', en1: 'Jinghu Expwy', en2: 'Shanghai' },
  mountain: { code: 'G2', left: '青峰岭隧道', right: '保持车距', en1: 'Qingfengling Tunnel', en2: 'Keep Distance' },
  suburb: { code: 'G2', left: '城北互通', right: '上海方向', en1: 'Chengbei Interchange', en2: 'Shanghai' },
};

function boardFromLegend(legend: SignLegend): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 1536;
  canvas.height = 384;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#087151';
  g.fillRect(0,0,1536,384);
  g.lineWidth = 8;
  g.strokeStyle = '#f6f6ed';
  g.beginPath();
  g.roundRect(12,12,1512,360,21);
  g.stroke();
  g.fillStyle = '#bd2635';
  g.fillRect(71,61,193,45);
  g.lineWidth = 5;
  g.strokeRect(71,61,193,151);
  g.fillStyle = '#fffef7';
  g.textAlign = 'center';
  g.font = '700 29px "Microsoft YaHei",sans-serif';
  g.fillText('国家高速',168,96);
  g.font = '700 87px Bahnschrift,sans-serif';
  g.fillText(legend.code,168,194);
  const { left, right, en1, en2 } = legend;
  g.font = '700 101px "Microsoft YaHei","PingFang SC",sans-serif';
  g.fillText(left!,605,151,583);
  g.fillText(right!,1203,151,536);
  g.font = '600 46px "Bahnschrift",sans-serif';
  g.fillText(en1!,605,220);
  g.fillText(en2!,1203,220);
  for (const x of [256,768,1280]) {
    g.fillRect(x-10,265,20,56);
    g.beginPath();
    g.moveTo(x-44,298);
    g.lineTo(x,345);
    g.lineTo(x+44,298);
    g.lineTo(x+24,298);
    g.lineTo(x,317);
    g.lineTo(x-24,298);
    g.closePath();
    g.fill();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

function signFace(legend: SignLegend,light: RoadLight,projection: RoadProjection): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({map:boardFromLegend(legend)});
  mat.customProgramCacheKey = () => 'retroreflective-sign-v1';
  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms,{
      carPos:projection.carPos,carDir:projection.carDir,uNight:light.night,uDusk:light.dusk,
    });
    shader.vertexShader = 'varying vec3 signPoint;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      signPoint = (modelMatrix*vec4(position,1.)).xyz;
    `);
    shader.fragmentShader = `
      varying vec3 signPoint;
      uniform vec3 carPos, carDir;
      uniform float uNight,uDusk;
    `+shader.fragmentShader.replace('#include <opaque_fragment>',`
      vec3 delta = signPoint-carPos;
      float ahead = dot(delta,carDir);
      float crossRoad = abs(dot(delta.xz,vec2(-carDir.z,carDir.x)));
      float cone = (1.-smoothstep(.50,1.,crossRoad/max(1.,2.3+.21*ahead)))*
        smoothstep(1.2,4.2,ahead/max(delta.y,1.))*(1.-smoothstep(58.,122.,ahead));
      // 只让白色反光膜响应灯束，绿色底板和红色盾牌保持漫反射。
      float film = smoothstep(.26,.68,min(diffuseColor.r,diffuseColor.g));
      outgoingLight *= 1.-.16*uDusk;
      outgoingLight += diffuseColor.rgb*(.055+.15*cone)*uNight;
      outgoingLight += vec3(.86,.96,1.)*film*cone*(1.24*uNight+.53*uDusk);
      #include <opaque_fragment>
    `);
  };
  return mat;
}

export function overheadSigns(light = new RoadLight(),projection = new RoadProjection()) {
  const frameParts = new StaticBatch();
  const column = new THREE.CylinderGeometry(0.18,0.225,8.25,12);
  for (const x of [0.54,edge+0.83]) {
    frameParts.add(column,steel,x,4.125,0);
    frameParts.box(0x93938c,x,0.58,0,0.82,1.16,0.94);
    for (const y of [1.18,6.85,7.87]) frameParts.box(frame,x,y,0,0.46,0.1,0.56);
  }
  for (const z of [-0.26,0.26]) {
    for (const y of [6.84,7.86]) frameParts.box(steel,8.4,y,z,16.2,0.12,0.12);
    for (let j=0;j<16;j++) {
      const x = j+0.46;
      frameParts.beam(0xa9aeab,[x,j%2 ? 6.84 : 7.86,z],[x+1,j%2 ? 7.86 : 6.84,z],0.081);
    }
  }
  frameParts.box(0x707979,axis,7.12,0.49,11.36,2.9,0.094);
  for (let i=-5;i<=5;i++) frameParts.box(steel,axis+i,7.12,0.398,0.084,2.81,0.096);
  const support = frameParts.mesh(applyRoadCurveToMaterial(new THREE.MeshStandardMaterial({vertexColors:true,metalness:0.42,roughness:0.54})),3);
  support.castShadow = true;
  support.frustumCulled = false;
  const panel = new THREE.PlaneGeometry(11.25,2.82);
  const make = (legend: SignLegend) => {
    const group = new THREE.Group();
    const face = new THREE.Mesh(panel,applyRoadCurveToMaterial(signFace(legend,light,projection)));
    face.position.set(axis,7.12,0.545);
    face.layers.set(3);
    face.frustumCulled = false;
    group.add(support.clone(),face);
    return group;
  };
  return {
    plain: make(legends.plain),
    mountain: make(legends.mountain),
    suburb: make(legends.suburb),
    forLegend: make,
  };
}

/** 四张 3:1 宽幅海报共用全跨门架。画面以两根立柱为中心，覆盖行车道和应急车道。 */
export function overheadBillboards(textures: readonly THREE.Texture[], light?: RoadLight): THREE.Group[] {
  if (!textures.length) return [];
  const left = 0.54, right = edge + 0.83;
  const centerX = (left + right) / 2, width = right - left, height = width / 3;
  const bottom = 4.35, top = bottom + height, centerY = (bottom + top) / 2;
  const parts = new StaticBatch();
  const column = new THREE.CylinderGeometry(0.20,0.25,top,12);
  for (const x of [left,right]) {
    parts.add(column,steel,x,top/2,0);
    parts.box(0x93938c,x,0.58,0,0.82,1.16,0.94);
    for (const y of [1.18,bottom-0.24]) parts.box(frame,x,y,0,0.52,0.12,0.54);
  }
  for (const y of [bottom+0.12,top-0.12]) {
    parts.box(steel,centerX,y,0,width,0.22,0.48);
  }
  for (let j=0;j<8;j++) {
    const x = left + j*width/8;
    parts.beam(frame,[x,j%2 ? bottom : top,0],[x+width/8,j%2 ? top : bottom,0],0.11);
  }
  parts.box(0x283239,centerX,centerY,0.38,width+0.24,height+0.24,0.28);
  const support = parts.mesh(applyRoadCurveToMaterial(new THREE.MeshStandardMaterial({vertexColors:true,metalness:0.42,roughness:0.54})),3);
  support.castShadow = true;
  support.frustumCulled = false;
  const panel = new THREE.PlaneGeometry(width,height);
  return textures.map((map, index) => {
    const group = new THREE.Group();
    group.name = `BillboardPoster-${index}`;
    const face = new THREE.Mesh(panel,applyRoadCurveToMaterial(new THREE.MeshBasicMaterial({map,toneMapped:false})));
    if (light) face.material.color = light.posterTint;
    face.name = 'BillboardArtwork';
    face.position.set(centerX,centerY,0.54);
    face.layers.set(3);
    face.frustumCulled = false;
    group.add(support.clone(),face);
    return group;
  });
}

/** S4: 中国高速 ETC 自由流龙门架（横跨正向车道 + RSU 天线盒 + 蓝白标志牌）。 */
export function etcGantry(light?: RoadLight): THREE.Group {
  const group = new THREE.Group();
  group.name = 'EtcGantry';
  const left = 0.54, right = edge + 0.83;
  const centerX = (left + right) / 2, span = right - left;
  const parts = new StaticBatch();
  const leds = new StaticBatch();
  const col = new THREE.CylinderGeometry(0.18, 0.22, 7.6, 10);
  for (const x of [left, right]) {
    parts.add(col, steel, x, 3.8, 0);
    parts.box(0x8e928b, x, 0.55, 0, 0.8, 1.1, 0.9);
  }
  for (const y of [6.15, 7.15]) {
    parts.box(steel, centerX, y, -0.22, span, 0.14, 0.14);
    parts.box(steel, centerX, y, 0.22, span, 0.14, 0.14);
  }
  for (let j = 0; j < 14; j++) {
    const x0 = left + (j * span) / 14;
    const x1 = left + ((j + 1) * span) / 14;
    parts.beam(frame, [x0, j % 2 ? 6.15 : 7.15, 0], [x1, j % 2 ? 7.15 : 6.15, 0], 0.08);
  }
  // 每条正向车道上方悬挂 ETC RSU 天线盒与补光灯
  for (const lane of [0, 1, 2] as const) {
    const lx = getForwardLaneCenterX(lane);
    parts.box(0xdce2e8, lx, 5.78, 0.36, 0.58, 0.42, 0.32);
    parts.box(0x28323c, lx, 5.76, 0.53, 0.44, 0.26, 0.05);
    leds.box(0x22d3ee, lx - 0.14, 5.66, 0.56, 0.08, 0.06, 0.04);
    leds.box(0x4ade80, lx + 0.14, 5.66, 0.56, 0.08, 0.06, 0.04);
  }
  // 顶部蓝底白字 ETC 标牌背板
  parts.box(0x1656a0, centerX, 7.52, 0.32, 4.2, 0.92, 0.1);
  leds.box(0xf4f8ff, centerX, 7.52, 0.39, 3.8, 0.56, 0.03);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.45, roughness: 0.5 });
  if (light) {
    mat.customProgramCacheKey = () => 'etc-gantry-v1';
    mat.onBeforeCompile = shader => light.staticLighting(shader, 'steel');
  }
  const frameMesh = parts.mesh(mat, 3);
  frameMesh.castShadow = true;
  const ledMesh = leds.mesh(new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }), 3);
  group.add(frameMesh, ledMesh);
  applyRoadCurveToObject(group);
  return group;
}

/** S4: LED 可变情报板（VMS），共用单张 256×64 CanvasTexture，仅在文案或颜色变化时重绘。 */
export class VmsController {
  readonly texture: THREE.CanvasTexture;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private lastText = '';
  private lastColor = '';

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 256;
    this.canvas.height = 64;
    this.ctx = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.setMessage('');
  }

  setMessage(text: string, color = '#ffb020'): void {
    if (text === this.lastText && color === this.lastColor) return;
    this.lastText = text;
    this.lastColor = color;
    const g = this.ctx;
    const w = this.canvas.width, h = this.canvas.height;
    g.fillStyle = '#090d12';
    g.fillRect(0, 0, w, h);
    // 微妙 LED 点阵底纹
    g.fillStyle = 'rgba(255,255,255,0.035)';
    for (let y = 4; y < h; y += 6) g.fillRect(0, y, w, 1);
    g.strokeStyle = color;
    g.lineWidth = 4;
    g.strokeRect(3, 3, w - 6, h - 6);
    g.fillStyle = color;
    g.shadowColor = color;
    g.shadowBlur = 4;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '700 20px "Judge SC","Microsoft YaHei","PingFang SC",sans-serif';
    g.fillText(text, w / 2, h / 2 + 1, w - 18);
    g.shadowBlur = 0;
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
  }
}

export function vmsGantry(vms: VmsController, light?: RoadLight): THREE.Group {
  const group = new THREE.Group();
  group.name = 'VmsGantry';
  const left = 0.54, right = edge + 0.83;
  const centerX = (left + right) / 2, span = right - left;
  const parts = new StaticBatch();
  const col = new THREE.CylinderGeometry(0.18, 0.22, 7.4, 10);
  for (const x of [left, right]) {
    parts.add(col, steel, x, 3.7, 0);
    parts.box(0x8e928b, x, 0.55, 0, 0.78, 1.1, 0.88);
  }
  parts.box(steel, centerX, 6.4, 0, span, 0.3, 0.28);
  parts.box(0x161b22, centerX, 6.45, 0.34, 9.6, 2.45, 0.36);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.42, roughness: 0.52 });
  if (light) {
    mat.customProgramCacheKey = () => 'vms-gantry-v1';
    mat.onBeforeCompile = shader => light.staticLighting(shader, 'steel');
  }
  const support = parts.mesh(mat, 3);
  support.castShadow = true;
  const screen = new THREE.Mesh(
    new THREE.PlaneGeometry(9.2, 2.15),
    new THREE.MeshBasicMaterial({ map: vms.texture, toneMapped: false }),
  );
  screen.position.set(centerX, 6.45, 0.54);
  screen.layers.set(3);
  group.add(support, screen);
  applyRoadCurveToObject(group);
  return group;
}

/** S4: 路侧测速/监控 L 型立杆。 */
export function speedPole(light?: RoadLight): THREE.Group {
  const group = new THREE.Group();
  group.name = 'SpeedPole';
  const parts = new StaticBatch();
  const x = edge + 0.92;
  parts.box(0x8a8f92, x, 0.42, 0, 0.54, 0.84, 0.54);
  parts.box(steel, x, 3.6, 0, 0.16, 6.4, 0.16);
  parts.box(steel, x - 2.1, 6.55, 0, 4.3, 0.14, 0.14);
  // 枪机与补光灯盒
  parts.box(0xe6ebf0, x - 2.2, 6.32, 0.18, 0.38, 0.24, 0.44);
  parts.box(0xe6ebf0, x - 3.6, 6.32, 0.18, 0.38, 0.24, 0.44);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.48, roughness: 0.48 });
  if (light) {
    mat.customProgramCacheKey = () => 'speed-pole-v1';
    mat.onBeforeCompile = shader => light.staticLighting(shader, 'steel');
  }
  const mesh = parts.mesh(mat, 3);
  mesh.castShadow = true;
  group.add(mesh);
  applyRoadCurveToObject(group);
  return group;
}
