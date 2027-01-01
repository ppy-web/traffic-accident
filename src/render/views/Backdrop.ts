import * as THREE from 'three';
import { biomeWeight } from '../../core/world/BiomeTimeline';
import { GRADE_UNIFORMS } from '../effects/ColorGrading';
import type { RoadLight } from './Landscape';

export interface BackdropBiomeWeights {
  mountain: number;
  suburb: number;
  plain: number;
  plateau: number;
}

interface LayerConfig {
  name: string;
  radiusMeters: number;
  depthRatio: number;
  fogMix: number;
  heightScale: number;
  baseHeight: number;
  freq: number;
  seed: number;
  parallax: number;
  renderOrder: number;
  mirrorVisible: boolean;
}

const LAYERS: readonly LayerConfig[] = [
  {
    name: 'BackdropFar',
    radiusMeters: 2200,
    depthRatio: 0.955,
    fogMix: 0.80,
    heightScale: 0.135,
    baseHeight: 0.012,
    freq: 5.5,
    seed: 13.7,
    parallax: 0.00018,
    renderOrder: 101,
    mirrorVisible: true,
  },
  {
    name: 'BackdropMid',
    radiusMeters: 1400,
    depthRatio: 0.92,
    fogMix: 0.60,
    heightScale: 0.165,
    baseHeight: 0.006,
    freq: 8.5,
    seed: 41.3,
    parallax: 0.00034,
    renderOrder: 102,
    mirrorVisible: false,
  },
  {
    name: 'BackdropNear',
    radiusMeters: 900,
    depthRatio: 0.885,
    fogMix: 0.40,
    heightScale: 0.19,
    baseHeight: 0.0,
    freq: 12.0,
    seed: 89.1,
    parallax: 0.00056,
    renderOrder: 103,
    mirrorVisible: false,
  },
];

const COMMON = /* glsl */ `
  varying vec3 vDir;
  varying float vRidge;
  varying vec2 vCity;
  varying vec3 vBase;
  uniform vec3 uFogColor;
  uniform vec3 uSunColor;
  uniform vec3 uSkyColor;
  uniform vec3 uSunDir;
  uniform float uDusk;
  uniform float uNight;
  uniform float uAurora;
  uniform float uDistance;
  uniform vec4 uBiome; // x=mountain, y=suburb, z=plain, w=plateau
  uniform vec4 uLayer; // x=fogMix, y=heightScale, z=baseHeight, w=freq
  uniform vec2 uSeedParallax; // x=seed, y=parallax

  float hash1(float p) {
    p = fract(p * 0.1031);
    p *= p + 33.33;
    p *= p + p;
    return fract(p);
  }

`;

// 山脊每个方位只取样两次。窗口保留逐像素边缘，远山不重复计算八层噪声。
const VERTEX_SHADER = /* glsl */ COMMON + `
  float noise1(float x) {
    float i = floor(x);
    float f = fract(x);
    float u = f * f * (3.0 - 2.0 * f);
    return mix(hash1(i), hash1(i + 1.0), u);
  }

  float fbm(float x) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise1(x);
      x = x * 2.07 + 17.13;
      a *= 0.5;
    }
    return v;
  }

  float ridgeFbm(float x) {
    float v = 0.0;
    float a = 0.52;
    for (int i = 0; i < 4; i++) {
      float n = 1.0 - abs(noise1(x) * 2.0 - 1.0);
      v += a * n * n;
      x = x * 2.13 + 9.71;
      a *= 0.48;
    }
    return v;
  }

  void main() {
    // 圆柱的 U 对应方位角。用顶点插值避免每个像素计算 atan、sin。
    float angle = (1.0 - 2.0 * uv.x) * 3.14159265;
    float sideParallax = position.x * sin(uDistance * uSeedParallax.y * .23) * 3.0;
    float sampleX = angle * uLayer.w + uSeedParallax.x + sideParallax;
    // 1. 山体剪影（平原低矮丘陵 / 山区连绵高脊 / 高原尖锐雪峰）
    float mtnNoise = fbm(sampleX);
    float peakNoise = ridgeFbm(sampleX * 1.15 + 3.1);
    float mtnScale = mix(0.42, 1.0, uBiome.x) + uBiome.w * 0.48;
    vRidge = uLayer.z + uLayer.y * mtnScale * mix(mtnNoise, peakNoise, clamp(uBiome.x * 0.55 + uBiome.w * 0.85, 0.0, 1.0));

    float roadOpen = smoothstep(0.05, 0.24, abs(angle));
    vCity = vec2(sampleX * 7.5 - uSeedParallax.x * 4.5, mix(0.38, 1.0, roadOpen));
    // 将上沿收至山脊或最高楼的包络，避免在整片天空里执行片元着色后再丢弃。
    float maxH = mix(vRidge, max(vRidge, (uLayer.z + uLayer.y) * vCity.y), uBiome.y);
    vDir = position;
    if (position.y > 0.0) vDir.y = maxH * inversesqrt(1.0 - maxH * maxH) + .002;
    vec3 day = mix(vec3(.16,.24,.31), vec3(.24,.34,.42), uLayer.x);
    vec3 dusk = mix(vec3(.17,.11,.22), vec3(.32,.21,.34), uLayer.x);
    vec3 night = mix(vec3(.03,.06,.11), vec3(.06,.10,.16), uLayer.x);
    vec3 aurora = mix(vec3(.03,.09,.13), vec3(.05,.15,.18), uLayer.x);
    vBase = mix(day, dusk, clamp(uDusk + uNight, 0.0, 1.0));
    vBase = mix(mix(vBase, night, uNight), aurora, uAurora);
    vBase *= mix(vec3(1.0), vec3(.84,.88,.96), uBiome.y);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(vDir,1.);
  }
`;

const FRAGMENT_SHADER = /* glsl */ COMMON + `
  void main() {
    vec3 dir = normalize(vDir);
    float mtnH = vRidge;
    // 2. 城郊楼群矩形剪影
    float blockCoord = vCity.x;
    float blockId = floor(blockCoord);
    float blockFrac = fract(blockCoord);
    float towerMask = step(0.16, hash1(blockId * 1.37 + uSeedParallax.x));
    float towerRaw = hash1(blockId * 3.11 + 5.7);
    float towerH = uLayer.z + uLayer.y * (0.28 + 0.72 * towerRaw * towerRaw) * towerMask;
    // 城郊在正前方略微降低，为道路留出地平线开口
    float cityH = towerH * vCity.y;

    // 融合山体与楼群高度
    float silhouetteH = mix(mtnH, max(mtnH * 0.55, cityH), uBiome.y);
    // 地平线以下始终保留，避免坡面缝隙透出天空
    float elev = dir.y;
    if (elev > silhouetteH) discard;

    // 基础山体/楼体颜色（近层深、远层浅）
    vec3 baseCol = vBase;

    // 高原雪山顶部积雪反光
    float ridgeBand = smoothstep(silhouetteH - 0.028, silhouetteH - 0.004, elev);
    vec3 snowCol = mix(vec3(0.84, 0.89, 0.95), vec3(0.55, 0.86, 0.92), uAurora) * (1.0 - uNight * 0.55);
    baseCol = mix(baseCol, snowCol, uBiome.w * ridgeBand * 0.72);

    // 太阳逆光边缘轮廓光（黄昏尤其明显）
    float sunAlign = pow(max(dot(dir, normalize(uSunDir)), 0.0), 8.0);
    float rim = smoothstep(silhouetteH - 0.014, silhouetteH, elev);
    baseCol += uSunColor * sunAlign * rim * (0.18 + 0.55 * uDusk) * (1.0 - uNight * 0.7);

    // 夜间城郊楼群稀疏窗灯点
    float nightWin = clamp(uNight + uDusk * 0.45, 0.0, 1.0) * uBiome.y * towerMask;
    if (nightWin > 0.05 && elev > 0.004 && elev < cityH - 0.005) {
      float colCell = floor(blockFrac * 4.0);
      float rowCell = floor(elev * 220.0);
      float winHash = hash1(blockId * 19.3 + colCell * 7.1 + rowCell * 31.7);
      float winOn = step(0.84, winHash) * step(0.18, fract(blockFrac * 4.0)) * step(0.25, fract(elev * 220.0));
      vec3 winTint = mix(vec3(1.0, 0.82, 0.48), vec3(0.68, 0.88, 1.0), step(0.93, winHash));
      baseCol += winTint * winOn * nightWin * (1.0 - uLayer.x * 0.55) * 0.72;
    }

    // 底部大气雾化与顶缘轻度雾混，保证与 Terrain / StageSky 无接缝
    float heightFog = 1.0 - smoothstep(-0.02, max(0.03, silhouetteH * 0.85), elev);
    float fogAmount = clamp(uLayer.x + heightFog * (1.0 - uLayer.x) * 0.52, 0.0, 0.96);
    vec3 color = mix(baseCol, uFogColor, fogAmount);

    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/**
 * S1 远景天际层：3 层环形程序化剪影（900 / 1400 / 2200 m 视差层级），
 * 0 贴图，3 次绘制调用（Q0 与后视镜仅保留最远 1 层），完全由绝对里程驱动。
 */
export class Backdrop {
  readonly root = new THREE.Group();
  private readonly meshes: THREE.Mesh[] = [];
  private readonly materials: THREE.ShaderMaterial[] = [];
  private readonly sharedFog = { value: new THREE.Color(0xc7d8e1) };
  private readonly sharedDistance = { value: 0 };
  private readonly sharedBiome = { value: new THREE.Vector4(0, 0, 1, 0) };
  private detailLow = false;

  constructor(light: RoadLight) {
    this.root.name = 'HorizonBackdrop';
    // 同一圆柱覆盖完整山脊包络，3 层合计 4608 个三角形。
    const geom = new THREE.CylinderGeometry(1, 1, .39, 768, 1, true);
    geom.translate(0,.105,0);

    for (const cfg of LAYERS) {
      const mat = new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        depthTest: true,
        fog: false,
        uniforms: {
          ...GRADE_UNIFORMS,
          uFogColor: this.sharedFog,
          uSunColor: light.sunlight,
          uSkyColor: light.skylight,
          uSunDir: light.sunDir,
          uDusk: light.dusk,
          uNight: light.night,
          uAurora: light.aurora,
          uDistance: this.sharedDistance,
          uBiome: this.sharedBiome,
          uLayer: { value: new THREE.Vector4(cfg.fogMix, cfg.heightScale, cfg.baseHeight, cfg.freq) },
          uSeedParallax: { value: new THREE.Vector2(cfg.seed, cfg.parallax) },
        },
        vertexShader: VERTEX_SHADER,
        fragmentShader: FRAGMENT_SHADER,
      });

      const mesh = new THREE.Mesh(geom, mat);
      mesh.name = cfg.name;
      mesh.frustumCulled = false;
      mesh.renderOrder = cfg.renderOrder;
      // 最远层放在 Layer 0（主镜头与后视镜可见），中/近层放在 Layer 3（仅主镜头）
      mesh.layers.set(cfg.mirrorVisible ? 0 : 3);
      mesh.onBeforeRender = (_renderer, _scene, camera) => {
        const far = (camera as THREE.PerspectiveCamera).far || 500;
        const scale = far * cfg.depthRatio;
        mesh.matrixWorld.makeScale(scale, scale, scale);
        // X/Z 跟随相机，Y 保持固定地平线高度
        mesh.matrixWorld.elements[12] = camera.matrixWorld.elements[12]!;
        mesh.matrixWorld.elements[13] = 0;
        mesh.matrixWorld.elements[14] = camera.matrixWorld.elements[14]!;
      };
      this.meshes.push(mesh);
      this.materials.push(mat);
      this.root.add(mesh);
    }
  }

  setLowDetail(low: boolean): void {
    this.detailLow = low;
    this.syncVisibility(this.root.visible);
  }

  setVisible(visible: boolean): void {
    this.root.visible = visible;
    this.syncVisibility(visible);
  }

  private syncVisibility(visible: boolean): void {
    for (let i = 0; i < this.meshes.length; i++) {
      this.meshes[i]!.visible = visible && (i === 0 || !this.detailLow);
    }
  }

  update(s: number, fogColor: THREE.Color, weights?: BackdropBiomeWeights): void {
    this.sharedDistance.value = s;
    this.sharedFog.value.copy(fogColor);
    if (weights) {
      this.sharedBiome.value.set(weights.mountain, weights.suburb, weights.plain, weights.plateau);
    } else {
      const mtn = biomeWeight(s, 'mountain');
      const sub = biomeWeight(s, 'suburb');
      const pln = biomeWeight(s, 'plain');
      const plateau = s >= 30000 ? Math.min(1, (s - 30000) / 1200) : 0;
      this.sharedBiome.value.set(mtn, sub, pln, plateau);
    }
  }

  dispose(): void {
    this.meshes[0]?.geometry.dispose();
    for (const mat of this.materials) mat.dispose();
  }
}
