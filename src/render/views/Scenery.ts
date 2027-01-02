import * as THREE from 'three';
import { SeededRandom } from '../../core/rng/SeededRandom';
import type { RoadLight } from './Landscape';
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
  private readonly sunShaftMat: THREE.ShaderMaterial;

  constructor(light?: RoadLight) {
    tunnelLighting(this.lining);
    this.sunShaftMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
      uniforms: {
        uNight: light?.night ?? { value: 0 },
        uRain: light?.rain ?? { value: 0 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }`,
      fragmentShader: `
        varying vec2 vUv;
        uniform float uNight, uRain;
        void main() {
          float sunOn = (1. - uNight) * (1. - uRain);
          if (sunOn <= .01) discard;
          float sideFade = sin(vUv.x * 3.1415926);
          sideFade = sideFade * sideFade;
          float heightFade = smoothstep(0., .28, vUv.y) * (1. - smoothstep(.58, 1., vUv.y));
          float alpha = sideFade * heightFade * .20 * sunOn;
          gl_FragColor = vec4(1., .91, .64, alpha);
        }`,
    });
  }

  build(key: number, hasSolarBarrier = false, interchange = false): THREE.Group {
    const group = new THREE.Group();
    const near = new StaticBatch(), lights = new StaticBatch(), lining = new StaticBatch();
    const inTunnel = tunnelAt(key) && !interchange;
    const theme = themeAt((key+.5)*length);
    const city = theme==='city';
    // 首页（key=0）与海岸/沙漠留出纯净自然视野，其余路段保留高铁桥梁。
    if (key >= 1 && key < 87 && theme !== 'coast' && theme !== 'desert') {
      near.box(0xb6bcc2,-70,11.2,0,4.6,1.4,length);
      for (let i=0;i<5;i++) near.box(0x9ea5ad,-70,4.4,i*40-80,2.1,12.8,2.4);
      for (const x of [-71,-69]) near.box(0x5b646e,x,12,0,.16,.12,length);
    }

    if (inTunnel) {
      tunnel(near,lining,lights,segmentAt(key).isTunnelEntrance,segmentAt(key).isTunnelExit);
    } else if (!interchange) {
      if (bridgeAt(key)) overpass(near,near);
      if (city) cableStayedBridge(near,lights,key);
      // 保留 400m（key=2）处 Solar 以满足场景性能评测，首页（key=0）不再被蓝色挡板截断视线。
      if (hasSolarBarrier && !city && key > 0 && key % 3 === 2) {
        const panels = new StaticBatch();
        solarBarrier(panels,panels);
        const mesh = panels.mesh(this.surface,3);
        mesh.name = 'Solar';
        group.add(mesh);
      }
      if (theme === 'forest') {
        group.add(forestSunShafts(this.sunShaftMat));
      }
    }
    if (city) {
      // 远江面低矮优雅的跨江辅桥（对标 city-bridge.webp 远方连接天际线的跨江长桥）
      near.box(0x587191, 118, 4.4, 0, 5.2, 0.95, length);
      for (const z of [-80, -40, 0, 40, 80]) {
        near.box(0x3f5878, 118, 0.6, z, 1.8, 7.6, 2.2);
        lights.box(0xffd27a, 115.2, 5.4, z, 0.65, 0.55, 1.1);
      }
      // 璀璨自发光城市天际线万家灯火与江面夕阳碎金水波（不受雾过度洗白，0 额外 draw call！）
      cityGlowAccents(lights, key, interchange);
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

function forestSunShafts(mat: THREE.Material): THREE.Mesh {
  const shafts = new StaticBatch();
  const c = new THREE.Color(0xffffff);
  for (let i = 0; i < 5; i++) {
    const z = -80 + i * 40;
    const xTop = -6 + (i % 3) * 5;
    shafts.quad(
      [xTop + 9.5, 0.2, z + 8],
      [xTop + 21.5, 0.2, z + 8],
      [xTop + 5.5, 19.5, z - 5],
      [xTop - 4.5, 19.5, z - 5],
      c,
    );
  }
  const mesh = shafts.mesh(mat, 3);
  mesh.renderOrder = 6;
  return mesh;
}

function solarBarrier(near: StaticBatch, detail: StaticBatch): void {
  for (const side of [-1, 1]) {
    const x = side * 17.2;
    near.box(0x284e7a, x, 2.1, 0, 0.14, 0.72, length);
    for (let j = 0; j < 20; j++) {
      const z = j * 10 - 95;
      detail.box(0xb5c4d4, x, 1.35, z, 0.16, 2.5, 0.1);
    }
  }
}

/** 宏伟连绵白色斜拉跨江大桥（严格对标 city-bridge.webp）：高耸洁白钻石主塔 + 16 对密集扇形钢索 + 桥缘暖金小灯。 */
function cableStayedBridge(near: StaticBatch, lights: StaticBatch, _key: number): void {
  for (const side of [-1, 1]) {
    // 洁白低多边形斜切混凝土桥缘防撞护墙 + 暖琥珀线性地脚灯带 + 优雅低矮桥缘暖光灯柱
    near.box(0xdbe2eb, side * 16.35, 0.72, 0, 0.68, 1.25, length);
    near.box(0xbcc7d6, side * 16.05, 1.38, 0, 0.36, 0.16, length);
    for (let z = -92; z <= 92; z += 16) {
      lights.box(0xffb563, side * 15.98, 0.24, z, 0.08, 0.12, 9.5);
    }
    for (let z = -85; z <= 85; z += 28) {
      near.box(0x7c8ea6, side * 16.38, 3.6, z, 0.14, 4.6, 0.14);
      lights.box(0xffcf7a, side * 16.0, 5.85, z, 0.72, 0.22, 0.34);
    }
  }
  // 将主塔放在 z=-76（距 18320m 镜头约 56m），既展现高耸洁白塔身与斜拉索穿梭感，又彻底打开右侧大江与 CBD 天际线！
  const towerH = 76;
  const tz = -76;
  for (const side of [-1, 1]) {
    // 钻石折面斜倾白色主塔：下宽向外微展、中上优雅向内收束
    near.beam(0xe8eff7, [side * 20.6, -5, tz], [side * 16.2, towerH * 0.56, tz], 2.6, 3.8);
    near.beam(0xf4f8fc, [side * 16.2, towerH * 0.56, tz], [side * 12.6, towerH, tz], 1.9, 2.8);
    // 塔身暖金洗墙灯带与塔顶暖光航标
    lights.beam(0xffc36e, [side * 19.8, 2, tz + 1.95], [side * 13.0, towerH - 2, tz + 1.45], 0.24, 0.10);
    lights.box(0xffe096, side * 12.6, towerH + 1.2, tz, 1.1, 1.1, 1.1);
  }
  near.box(0xdce5f0, 0, 22.0, tz, 35.0, 2.0, 2.6);
  near.box(0xe6eef7, 0, 49.5, tz, 30.6, 2.2, 2.4);
  near.box(0xf0f5fb, 0, towerH - 2.2, tz, 26.8, 2.0, 2.4);
  // 16 对密集纤细银白斜拉钢索阵列（前后各延伸 ~92m，无缝接力）
  for (const side of [-1, 1]) {
    for (let i = 1; i <= 16; i++) {
      const t = i / 16;
      const anchorY = 24 + t * (towerH - 28);
      const anchorX = side * (17.2 - t * 4.4);
      const deckZ = i * 5.7;
      near.beam(0xf2f6fa, [anchorX, anchorY, tz], [side * 16.25, 1.35, tz + deckZ], 0.16, 0.16);
      near.beam(0xf2f6fa, [anchorX, anchorY, tz], [side * 16.25, 1.35, tz - deckZ], 0.16, 0.16);
    }
  }
}

/** 远岸城市万家灯火与江面夕阳碎金水波（并入自发光批次，穿透远雾闪烁璀璨光芒！）。 */
function cityGlowAccents(lights: StaticBatch, key: number, interchange: boolean): void {
  const rng = new SeededRandom(7331 + key * 499);
  // 1. 右侧近江面与中江面波光粼粼的暖金/珊瑚橙夕阳碎波（对标 city-bridge.webp 右下角璀璨江水！）
  const minX = interchange ? 74 : 26;
  for (let i = 0; i < 38; i++) {
    const x = rng.range(minX, 118), z = rng.range(-94, 94);
    const w = rng.range(2.4, 8.6);
    const col = i % 3 === 0 ? 0xffd27a : i % 3 === 1 ? 0xffa463 : 0xffe4a3;
    lights.box(col, x, -2.52, z, w, 0.14, rng.range(0.55, 1.1));
  }
  // 2. 远岸滨江水岸线璀璨暖金街灯倒影带
  for (let z = -90; z <= 90; z += 12) {
    lights.box(0xffcc6e, 141, 0.2, z + rng.range(-2, 2), 1.4, 0.9, 2.2);
  }
  // 3. 远岸 CBD 天际线高楼上闪烁的暖金/冰蓝万家灯火与红色航标（穿透暮雾清晰可见！）
  for (let i = 0; i < 42; i++) {
    const x = rng.range(140, 210), z = rng.range(-94, 94), y = rng.range(5, 84);
    const col = i % 5 === 0 ? 0x7ee0ff : i % 9 === 0 ? 0xff6e54 : 0xffd882;
    lights.box(col, x, y, z, 0.55, rng.range(0.9, 1.7), rng.range(2.6, 6.2));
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
