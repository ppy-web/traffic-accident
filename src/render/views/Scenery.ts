import * as THREE from 'three';
import { SeededRandom } from '../../core/rng/SeededRandom';
import { roadCurvatureAt } from '../../core/world/RoadCurve';
import { applyRoadCurveToMaterial, ROAD_CURVE_PARS_GLSL, ROAD_CURVE_UNIFORMS } from '../effects/RoadCurveShader';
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
  private readonly surface = applyRoadCurveToMaterial(new THREE.MeshLambertMaterial({vertexColors:true,flatShading:true}));
  private readonly lining = applyRoadCurveToMaterial(new THREE.MeshBasicMaterial({vertexColors:true,toneMapped:false}));
  private readonly marker: THREE.MeshBasicMaterial;
  private readonly sunShaftMat: THREE.ShaderMaterial;

  constructor(light?: RoadLight) {
    this.marker = applyRoadCurveToMaterial(tunnelMarkers(light));
    tunnelLighting(this.lining, light);
    this.sunShaftMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
      uniforms: {
        ...ROAD_CURVE_UNIFORMS,
        uNight: light?.night ?? { value: 0 },
        uRain: light?.rain ?? { value: 0 },
      },
      vertexShader: `
        ${ROAD_CURVE_PARS_GLSL}
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.);
          wp.xyz = bendWorldPosition(wp.xyz);
          gl_Position = projectionMatrix * viewMatrix * wp;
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
    // 首页（key=0）与海岸/沙漠留出纯净自然视野，其余路段保留分段高铁桥梁以丝滑贴合弯道起伏。
    if (key >= 1 && key < 87 && theme !== 'coast' && theme !== 'desert') {
      const segs = 10;
      const segL = length / segs;
      for (let k = 0; k < segs; k++) {
        const cz = -length / 2 + (k + 0.5) * segL;
        near.box(0xb6bcc2,-70,11.2,cz,4.6,1.4,segL);
        for (const x of [-71,-69]) near.box(0x5b646e,x,12,cz,.16,.12,segL);
      }
      for (let i=0;i<5;i++) near.box(0x9ea5ad,-70,4.4,i*40-80,2.1,12.8,2.4);
    }

    if (inTunnel) {
      tunnel(near,lining,lights,segmentAt(key).isTunnelEntrance,segmentAt(key).isTunnelExit);
    } else if (!interchange) {
      if (bridgeAt(key)) overpass(near,near);
      if (city) cableStayedBridge(near,lights,key);
      else curveChevrons(near, lights, key);
      // 保留 400m（key=2）处 Solar 以满足场景性能评测，首页（key=0）不再被蓝色挡板截断视线。
      if (hasSolarBarrier && !city && key > 0 && key % 3 === 2) {
        const panels = new StaticBatch();
        solarBarrier(panels,panels);
        const mesh = panels.mesh(this.surface,3);
        mesh.name = 'Solar';
        mesh.frustumCulled = false;
        group.add(mesh);
      }
      if (theme === 'forest') {
        const shafts = forestSunShafts(this.sunShaftMat);
        shafts.frustumCulled = false;
        group.add(shafts);
      }
    }
    if (city) {
      // 远江面低矮优雅的跨江辅桥（分段构建，随桥拱与弯道丝滑弯曲）
      const segs = 10;
      const segL = length / segs;
      for (let k = 0; k < segs; k++) {
        near.box(0x587191, 118, 4.4, -length / 2 + (k + 0.5) * segL, 5.2, 0.95, segL);
      }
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
      mesh.frustumCulled = false;
      group.add(mesh);
    }
    if (!lights.empty) {
      const lm = lights.mesh(this.marker);
      lm.frustumCulled = false;
      group.add(lm);
    }
    if (!lining.empty) {
      const ln = lining.mesh(this.lining);
      ln.frustumCulled = false;
      group.add(ln);
    }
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
  const segs = 10;
  const segL = length / segs;
  for (const side of [-1, 1]) {
    const x = side * 17.2;
    for (let k = 0; k < segs; k++) {
      near.box(0x284e7a, x, 2.1, -length / 2 + (k + 0.5) * segL, 0.14, 0.72, segL);
    }
    for (let j = 0; j < 20; j++) {
      const z = j * 10 - 95;
      detail.box(0xb5c4d4, x, 1.35, z, 0.16, 2.5, 0.1);
    }
  }
}

/** 急弯外侧高速公路黑黄箭头线性诱导标（Chevron Signs），强化弯道视距预判与低多边形公路质感。 */
function curveChevrons(near: StaticBatch, lights: StaticBatch, key: number): void {
  const centerS = (key + 0.5) * length;
  for (let z = -84; z <= 84; z += 28) {
    const s = centerS - z;
    const k = roadCurvatureAt(s);
    if (Math.abs(k) < 0.00145) continue;
    const dir = k > 0 ? 1 : -1; // dir=1 右弯（诱导标立于中央分隔带右侧），dir=-1 左弯（诱导标立于右侧护栏外）
    const x = dir > 0 ? 0.52 : 17.32;
    near.box(0x6d7882, x, 0.92, z, 0.08, 1.85, 0.08);
    near.box(0x1b2229, x, 1.72, z + 0.02, 0.74, 0.92, 0.07);
    // 醒目亮黄双折箭头（> 或 <），零贴图自发光合批
    const tipX = x + dir * 0.20;
    const tailX = x - dir * 0.14;
    const fz = z + 0.075;
    lights.beam(0xffcf2e, [tailX, 2.02, fz], [tipX, 1.72, fz], 0.11, 0.04);
    lights.beam(0xffcf2e, [tipX, 1.72, fz], [tailX, 1.42, fz], 0.11, 0.04);
  }
}

/** 宏伟连绵白色斜拉跨江大桥（严格对标 city-bridge.webp）：高耸洁白钻石主塔 + 16 对密集扇形钢索 + 桥缘暖金小灯。 */
function cableStayedBridge(near: StaticBatch, lights: StaticBatch, _key: number): void {
  const segs = 20;
  const segL = length / segs;
  for (const side of [-1, 1]) {
    // 洁白低多边形斜切混凝土桥缘防撞护墙（分段贴合桥拱与弯道） + 暖琥珀线性地脚灯带 + 优雅桥缘暖光灯柱
    for (let k = 0; k < segs; k++) {
      const cz = -length / 2 + (k + 0.5) * segL;
      near.box(0xdbe2eb, side * 16.35, 0.72, cz, 0.68, 1.25, segL);
      near.box(0xbcc7d6, side * 16.05, 1.38, cz, 0.36, 0.16, segL);
    }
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

function tunnelMarkers(light?: RoadLight): THREE.MeshBasicMaterial {
  const mat = new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide,toneMapped:false});
  const door = cabinetDoor();
  mat.customProgramCacheKey = () => 'tunnel-marker-v2';
  mat.onBeforeCompile = shader => {
    shader.uniforms.cabinet = {value:door};
    shader.uniforms.uTunnelStyle = light?.tunnelStyle ?? {value:0};
    shader.vertexShader = 'varying vec2 doorUv; varying vec3 markerPos;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      doorUv = uv-vec2(2.,0.);
      markerPos = position;
    `);
    shader.fragmentShader = 'uniform sampler2D cabinet; uniform float uTunnelStyle; varying vec2 doorUv; varying vec3 markerPos;\n'+
      shader.fragmentShader.replace('#include <color_fragment>',`
        #include <color_fragment>
        if (doorUv.x>=0.) {
          diffuseColor.rgb *= texture2D(cabinet,doorUv).rgb;
        } else if (uTunnelStyle > .5 && markerPos.y > 5.0 && markerPos.y < 7.6) {
          // 隧道顶灯管随随机主题变色（时空电光冰青 / 赛博左品红右赛博青 / 极光翠绿紫）
          float inner = step(abs(markerPos.x), 8.4);
          if (uTunnelStyle < 1.5) diffuseColor.rgb = vec3(.52, .94, 1.0);
          else if (uTunnelStyle < 2.5) diffuseColor.rgb = mix(vec3(.12, .95, 1.0), vec3(1.0, .24, .76), inner);
          else diffuseColor.rgb = mix(vec3(.62, .38, 1.0), vec3(.24, 1.0, .74), inner);
        }
      `);
  };
  return mat;
}

function tunnelLighting(mat: THREE.Material, light?: RoadLight): void {
  const prevCompile = mat.onBeforeCompile.bind(mat);
  const prevKey = mat.customProgramCacheKey.bind(mat);
  mat.customProgramCacheKey = () => prevKey() + '-tunnel-fx-v2';
  mat.onBeforeCompile = (shader, renderer) => {
    prevCompile(shader, renderer);
    Object.assign(shader.uniforms, {
      uTunnelStyle: light?.tunnelStyle ?? { value: 0 },
      uTime: light?.time ?? { value: 0 },
    });
    shader.vertexShader = 'varying vec3 point,wallEye;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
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
      // 拱顶环形坐标 theta ∈ [-PI/2, PI/2] 与沿隧道纵向坐标 pz
      float localX = abs(point.x) - 8.4;
      float theta = atan(localX, max(.1, point.y - 3.2));

      if (uTunnelStyle < .5) {
        // 0: 经典暖金高速隧道
        diffuseColor.rgb *= (mix(.37,.24,arc)+warm*.84)*(1.-.47*soot);
        diffuseColor.rgb *= 1.-mix(.27*joints,.24*ceiling,arc);
        diffuseColor.rgb += vec3(1.,.85,.63)*(.018*warm+.15*halo*strip*strip*strip);
        float glaze = smoothstep(.99,1.38,point.y)*(1.-smoothstep(3.13,3.4,point.y));
        if (glaze>0.) {
          float glance = 1.-abs(normalize(wallEye).x);
          float seam = abs(mod(point.z-wallEye.z*(2.55/max(.4,abs(wallEye.x))),10.)-5.);
          float shine = (.024+.105*(1.-smoothstep(.0,2.75,seam)))*glance*glance;
          diffuseColor.rgb += vec3(1.,.88,.69)*shine*glaze*(1.-joints);
        }
      } else if (uTunnelStyle < 1.5) {
        // 1: 时空虫洞隧道（深邃宇宙暗底 + 锐利跃迁能量光环 + 超光速星际流光丝线）
        float warpZ = point.z + uTime * 30.0;
        float ringDist = abs(fract(warpZ / 15.0) - .5);
        float ringCore = exp(-ringDist * 52.0);
        float ringHalo = exp(-ringDist * 14.0);
        float subRing = exp(-abs(fract((point.z + uTime * 52.0) / 7.5) - .5) * 44.0) * .55;
        // 沿隧道飞驰的纤细超光速星芒（不同角度相位错落，避免呆板白条）
        float laneAng = theta * 11.0;
        float starCell = floor(laneAng);
        float starLine = exp(-abs(fract(laneAng) - .5) * 28.0);
        float starSeed = fract(sin(starCell * 127.1 + 31.7) * 43758.5453);
        float dashPhase = fract((point.z + uTime * (46.0 + starSeed * 34.0)) / (18.0 + starSeed * 16.0) + starSeed);
        float starDash = smoothstep(.62, .94, dashPhase) * smoothstep(1.0, .94, dashPhase);
        float hyperStars = starLine * starDash * (.35 + .65 * arc);
        // 柔和深空星云旋涡暗纹
        float nebula = (.5 + .5 * sin(theta * 4.0 + point.z * .12 + uTime * 3.0)) * arc;
        vec3 baseSpace = mix(vec3(.008, .018, .058), vec3(.004, .010, .036), arc);
        float hueShift = .5 + .5 * sin(point.z * .085 - uTime * 2.4);
        vec3 ringTint = mix(vec3(.08, .82, 1.0), vec3(.58, .30, 1.0), hueShift);
        vec3 wallRail = mix(vec3(.12, .78, 1.0), vec3(.62, .38, 1.0), .35 + .35 * sin(point.z * .25 + uTime * 5.0))
          * exp(-abs(point.y - 2.15) * 5.5) * (.55 + .45 * sin(point.z * .38 + uTime * 6.5));
        diffuseColor.rgb = baseSpace * (1. - .15 * joints)
          + vec3(.05, .14, .34) * nebula * .65
          + ringTint * (ringHalo * .72 + subRing) * (.48 + .52 * arc)
          + vec3(.86, .97, 1.0) * ringCore * 1.15 * (.55 + .45 * arc)
          + mix(vec3(.55, .92, 1.0), vec3(.92, .80, 1.0), starSeed) * hyperStars * 1.35
          + wallRail * .95;
      } else if (uTunnelStyle < 2.5) {
        // 2: 赛博朋克 OVA 霓虹隧道（深邃曜石紫暗底 + 左洋红粉 × 右赛博青双侧霓虹灯管 + 拱顶发光激光网格）
        float sideMix = smoothstep(-2.4, 2.4, localX);
        vec3 neonSide = mix(vec3(1.0, .08, .58), vec3(.02, .90, 1.0), sideMix);
        float wallStripA = exp(-abs(point.y - 1.55) * 8.0);
        float wallStripB = exp(-abs(point.y - 3.10) * 9.5);
        float wallCoreA = exp(-abs(point.y - 1.55) * 28.0);
        float roofGridZ = exp(-abs(fract((point.z + uTime * 14.0) / 10.0) - .5) * 32.0);
        float roofGridX = exp(-abs(fract(theta * 3.5) - .5) * 26.0) * arc;
        float scanPulse = .72 + .28 * sin(point.z * .32 + uTime * 5.8);
        vec3 cyberBase = mix(vec3(.024, .010, .062), vec3(.012, .005, .038), arc);
        vec3 gridCol = mix(vec3(.62, .14, 1.0), neonSide, .58);
        diffuseColor.rgb = cyberBase * (1. - .24 * joints)
          + neonSide * (wallStripA * 1.35 + wallStripB * 1.12) * scanPulse
          + vec3(1.0, .92, .98) * wallCoreA * .55 * scanPulse
          + gridCol * (roofGridZ * 1.22 * (.32 + .68 * arc) + roofGridX * .68)
          + neonSide * halo * strip * .88;
      } else {
        // 3: 极光棱镜隧道（深邃冰夜暗底 + 流动翡翠青绿与紫罗兰极光幕布 + 棱镜光肋）
        float waveA = sin(point.z * .09 + theta * 2.4 + uTime * 1.8);
        float waveB = cos(point.z * .15 - theta * 3.6 - uTime * 1.3);
        float curtain = smoothstep(-.18, .88, waveA * .6 + waveB * .4);
        vec3 auroraCol = mix(vec3(.04, .92, .60), vec3(.52, .20, 1.0), smoothstep(-.55, .75, waveB));
        float archRib = exp(-abs(fract(point.z / 12.0) - .5) * 30.0);
        vec3 baseIce = mix(vec3(.010, .032, .058), vec3(.006, .018, .042), arc);
        diffuseColor.rgb = baseIce * (1. - .2 * joints)
          + auroraCol * (curtain * .68 * (.35 + .65 * arc) + archRib * 1.05)
          + vec3(.65, 1.0, .94) * halo * strip * .55;
      }
    `;
    shader.fragmentShader = 'varying vec3 point,wallEye;\nuniform float uTunnelStyle,uTime;\n' +
      shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + shade);
  };
}
