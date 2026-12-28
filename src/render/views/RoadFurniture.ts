import * as THREE from 'three';
import { HIGHWAY_SPEC, TOTAL_ROAD_WIDTH, getForwardLaneCenterX } from '../../core/world/HighwayConfig';
import type { Biome } from '../../core/world/BiomeTimeline';
import { SeededRandom } from '../../core/rng/SeededRandom';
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
export function barriers(outer: 'all' | 'skipRight' | 'onlyRight' = 'all', splitMirrors = false, light?: RoadLight): THREE.Group {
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
  const reflect = new THREE.MeshBasicMaterial({vertexColors:true});
  // 填料止于路缘石内侧，再向石内埋入 1 cm，避免同位置的外立面在行驶时闪烁。
  const curbWidth = 0.19;
  if (outer !== 'onlyRight') {
    main.box(0x696659,0,0.065,0,2*(mid-curbWidth+0.01),0.13,length);
    main.box(0x374845,0,0.74,0,0.28,0.12,length);
  }
  const profile = [-0.027,0.005,0.052,0.054,0.004,-0.017,0.004,0.054,0.052,0.005,-0.027];
  for (const side of [-1,1]) {
    if (outer === 'onlyRight' && side < 0) continue;
    if (outer !== 'onlyRight') {
      main.box(0xb4b0a4,side*(mid-curbWidth/2),0.112,0,curbWidth,0.22,length);
      main.box(0x7a7d72,side*(mid-0.23),0.28,0,0.17,0.42,length);
    }
    const skipRight = side > 0 && outer === 'skipRight';
    if (!skipRight) main.box(0x96948a,side*(edge+0.24),0,0,0.56,0.07,length);
    for (const inside of [true,false]) {
      if (inside ? outer === 'onlyRight' : skipRight) continue;
      const dir = side*(inside ? 1 : -1);
      const x = side*(inside ? mid-0.105 : edge+0.08);
      for (let i=1;i<profile.length;i++) {
        const y0 = 0.475+(i-1)*0.036;
        const a = x+dir*profile[i-1]!, b = x+dir*profile[i]!;
        const tint = new THREE.Color(i === 1 || i === profile.length-1 ? 0x69716f : steel);
        main.quad([a,y0,-length/2],[a,y0,length/2],[b,y0+0.036,length/2],[b,y0+0.036,-length/2],tint);
        // 仅薄板需要内外两面。分别给出真实法线，其余封闭箱体保持背面剔除。
        main.quad([a,y0,length/2],[a,y0,-length/2],[b,y0+0.036,-length/2],[b,y0+0.036,length/2],tint);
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
  for (let j=0;outer !== 'onlyRight' && j<length/1.6;j++) {
    const z = -length/2+(j+0.5)*1.6;
    posts.box(0x395047,0,0.47,z,0.09,0.76,0.12);
    posts.box(0x36584a,0,1.195,z,0.49,0.85,0.053,-0.29);
    posts.box(0x698170,0,1.595,z,0.495,0.053,0.06,-0.29);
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
  group.add(rails,supports,studs.mesh(reflect,3));
  if (!splitMirrors) return group;
  // 三面小镜只需连续的分隔带和外侧轮廓，省去波形折边、立柱、道钉和 PBR。
  const silhouette = new StaticBatch();
  if (outer !== 'onlyRight') {
    silhouette.box(0x65736e,0,.44,0,2*mid,.8,length);
    silhouette.box(0x486359,0,1.16,0,.23,.78,length);
  }
  for (const side of [-1,1]) {
    if (side > 0 ? outer === 'skipRight' : outer === 'onlyRight') continue;
    silhouette.box(steel,side*(edge+.08),.65,0,.17,.36,length);
  }
  group.add(silhouette.mesh(base,4));
  return group;
}

const legends = {
  plain: ['京沪高速','上海方向','Jinghu Expwy','Shanghai'],
  mountain: ['青峰岭隧道','保持车距','Qingfengling Tunnel','Keep Distance'],
  suburb: ['城北互通','上海方向','Chengbei Interchange','Shanghai'],
};

function board(biome: Biome): THREE.Texture {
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
  g.fillText('G2',168,194);
  const [left,right,en1,en2] = legends[biome];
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

function signFace(biome: Biome,light: RoadLight,projection: RoadProjection): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({map:board(biome)});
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

export function overheadSigns(light = new RoadLight(),projection = new RoadProjection()): Record<Biome,THREE.Group> {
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
  const support = frameParts.mesh(new THREE.MeshStandardMaterial({vertexColors:true,metalness:0.42,roughness:0.54}),3);
  support.castShadow = true;
  const panel = new THREE.PlaneGeometry(11.25,2.82);
  const make = (biome: Biome) => {
    const group = new THREE.Group();
    const face = new THREE.Mesh(panel,signFace(biome,light,projection));
    face.position.set(axis,7.12,0.545);
    face.layers.set(3);
    group.add(support.clone(),face);
    return group;
  };
  return {plain:make('plain'),mountain:make('mountain'),suburb:make('suburb')};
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
  const support = parts.mesh(new THREE.MeshStandardMaterial({vertexColors:true,metalness:0.42,roughness:0.54}),3);
  support.castShadow = true;
  const panel = new THREE.PlaneGeometry(width,height);
  return textures.map((map, index) => {
    const group = new THREE.Group();
    group.name = `BillboardPoster-${index}`;
    const face = new THREE.Mesh(panel,new THREE.MeshBasicMaterial({map,toneMapped:false}));
    if (light) face.material.color = light.posterTint;
    face.name = 'BillboardArtwork';
    face.position.set(centerX,centerY,0.54);
    face.layers.set(3);
    group.add(support.clone(),face);
    return group;
  });
}
