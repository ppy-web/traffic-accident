import * as THREE from 'three';
import type { Weather } from '../../core/world/WeatherTimeline';

// Three 在加载模块时已合并 ShaderLib，随后还会为各材质克隆 Vector。
// TypedArray 保留引用，天气变化时只需改这三个数组。
export const GRADE_UNIFORMS = {
  uGradeLift: { value: new Float32Array([0, 0, 0]) },
  uGradeGain: { value: new Float32Array([1, 1, 1]) },
  uGradeSatGamma: { value: new Float32Array([1, 1]) },
};

interface StageGrade {
  lift: [number, number, number];
  gain: [number, number, number];
  saturation: number;
  gamma: number;
}

// S2 四阶段色彩性格：晴天清爽通透、黄昏橙紫逆光、雨夜冷青低饱和、极光深蓝青紫
const STAGE_GRADES: Record<'day' | 'dusk' | 'night' | 'aurora', StageGrade> = {
  day: {
    lift: [-0.008, 0.002, 0.014],
    gain: [1.03, 1.01, 0.98],
    saturation: 1.05,
    gamma: 1.0,
  },
  dusk: {
    lift: [0.022, -0.006, 0.036],
    gain: [1.09, 0.99, 0.91],
    saturation: 1.15,
    gamma: 0.98,
  },
  night: {
    lift: [-0.012, 0.006, 0.022],
    gain: [0.96, 1.0, 1.06],
    saturation: 0.85,
    gamma: 1.02,
  },
  aurora: {
    lift: [-0.02, 0.005, 0.024],
    gain: [0.96, 0.98, 1.08],
    saturation: 1.1,
    gamma: 1.03,
  },
};

let installed = false;

/**
 * 安装零额外 Pass 的分阶段调色：通过 THREE.CustomToneMapping 在 ACES 之后执行
 * lift / gamma / gain / saturation，全部由全局共享 uniform 驱动，天气切换不重编着色器。
 */
export function installColorGrading(): void {
  if (installed) return;
  installed = true;

  for (const shader of Object.values(THREE.ShaderLib)) Object.assign(shader.uniforms, GRADE_UNIFORMS);

  const customFn = /* glsl */ `
uniform vec3 uGradeLift;
uniform vec3 uGradeGain;
uniform vec2 uGradeSatGamma;

vec3 CustomToneMapping( vec3 color ) {
  vec3 c = ACESFilmicToneMapping( color );
  float gainSum = uGradeGain.r + uGradeGain.g + uGradeGain.b;
  if ( gainSum > 0.01 ) {
    c = max( c + uGradeLift * ( 1.0 - c ), vec3( 0.0 ) );
    if ( uGradeSatGamma.y != 1.0 ) c = pow( max( c, vec3( 1e-5 ) ), vec3( uGradeSatGamma.y ) );
    c *= uGradeGain;
    float luma = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
    c = mix( vec3( luma ), c, uGradeSatGamma.x );
  }
  return clamp( c, 0.0, 1.0 );
}
`;

  const chunk = THREE.ShaderChunk.tonemapping_pars_fragment;
  if (chunk.includes('vec3 CustomToneMapping')) {
    THREE.ShaderChunk.tonemapping_pars_fragment = chunk.replace(
      /vec3\s+CustomToneMapping\s*\(\s*vec3\s+color\s*\)\s*\{[\s\S]*?\}/,
      customFn,
    );
  } else {
    THREE.ShaderChunk.tonemapping_pars_fragment = `${chunk}\n${customFn}`;
  }
}

function lerp3(
  out: Float32Array,
  a: [number, number, number],
  b: [number, number, number],
  c: [number, number, number],
  d: [number, number, number],
  duskPlusNight: number,
  night: number,
  aurora: number,
): void {
  let x = a[0] + (b[0] - a[0]) * duskPlusNight;
  let y = a[1] + (b[1] - a[1]) * duskPlusNight;
  let z = a[2] + (b[2] - a[2]) * duskPlusNight;
  x += (c[0] - x) * night;
  y += (c[1] - y) * night;
  z += (c[2] - z) * night;
  x += (d[0] - x) * aurora;
  y += (d[1] - y) * aurora;
  z += (d[2] - z) * aurora;
  out[0] = x;
  out[1] = y;
  out[2] = z;
}

function lerp1(a: number, b: number, c: number, d: number, duskPlusNight: number, night: number, aurora: number): number {
  let v = a + (b - a) * duskPlusNight;
  v += (c - v) * night;
  v += (d - v) * aurora;
  return v;
}

/** 按当前天气插值写入全局调色 uniform。 */
export function applyStageGrading(weather: Weather): void {
  const { dusk, night, aurora } = weather;
  const dn = Math.min(1, dusk + night);
  lerp3(
    GRADE_UNIFORMS.uGradeLift.value,
    STAGE_GRADES.day.lift,
    STAGE_GRADES.dusk.lift,
    STAGE_GRADES.night.lift,
    STAGE_GRADES.aurora.lift,
    dn,
    night,
    aurora,
  );
  lerp3(
    GRADE_UNIFORMS.uGradeGain.value,
    STAGE_GRADES.day.gain,
    STAGE_GRADES.dusk.gain,
    STAGE_GRADES.night.gain,
    STAGE_GRADES.aurora.gain,
    dn,
    night,
    aurora,
  );
  const sat = lerp1(
    STAGE_GRADES.day.saturation,
    STAGE_GRADES.dusk.saturation,
    STAGE_GRADES.night.saturation,
    STAGE_GRADES.aurora.saturation,
    dn,
    night,
    aurora,
  );
  const gamma = lerp1(
    STAGE_GRADES.day.gamma,
    STAGE_GRADES.dusk.gamma,
    STAGE_GRADES.night.gamma,
    STAGE_GRADES.aurora.gamma,
    dn,
    night,
    aurora,
  );
  GRADE_UNIFORMS.uGradeSatGamma.value[0] = sat;
  GRADE_UNIFORMS.uGradeSatGamma.value[1] = gamma;
}

/** 车库与战绩卡使用中性参数，完全保持既有 ACES 车漆颜色。 */
export function setNeutralGrading(): void {
  GRADE_UNIFORMS.uGradeLift.value.fill(0);
  GRADE_UNIFORMS.uGradeGain.value.fill(1);
  GRADE_UNIFORMS.uGradeSatGamma.value.fill(1);
}

/** 黄昏太阳镜头光晕（3 个程序化光晕精灵，仅 Q2+ 开启，进隧道自动淡出）。 */
export class DuskSunFlare {
  readonly root = new THREE.Group();
  private readonly sprites: THREE.Sprite[] = [];
  private readonly baseOpacities = [0.42, 0.24, 0.16];
  private readonly distances = [1.0, 0.62, 0.34];
  private readonly texture: THREE.CanvasTexture;
  private readonly sunPos = new THREE.Vector3();
  private readonly camForward = new THREE.Vector3();
  enabled = true;

  constructor() {
    this.root.name = 'DuskSunFlare';
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
      grad.addColorStop(0, 'rgba(255, 246, 214, 1)');
      grad.addColorStop(0.22, 'rgba(255, 190, 108, 0.72)');
      grad.addColorStop(0.55, 'rgba(255, 128, 62, 0.22)');
      grad.addColorStop(1, 'rgba(255, 96, 48, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 128, 128);
    }
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    const tints = [0xffcf88, 0xff9b54, 0xd992ff];
    const scales = [58, 30, 18];
    for (let i = 0; i < 3; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.texture,
        color: tints[i],
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthTest: false,
        depthWrite: false,
        fog: false,
        toneMapped: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.scale.setScalar(scales[i]!);
      sprite.layers.set(3);
      sprite.renderOrder = 105;
      sprite.frustumCulled = false;
      this.sprites.push(sprite);
      this.root.add(sprite);
    }
    this.root.visible = false;
  }

  update(camera: THREE.Camera, sunDir: THREE.Vector3, dusk: number, night: number, cover: number, showroom: boolean): void {
    const strength = this.enabled && !showroom ? dusk * (1 - night) * (1 - cover) : 0;
    if (strength <= 0.02) {
      this.root.visible = false;
      return;
    }
    camera.getWorldDirection(this.camForward);
    const align = Math.max(0, this.camForward.dot(sunDir));
    const facing = THREE.MathUtils.smoothstep(align, 0.48, 0.94);
    const alpha = strength * facing;
    if (alpha <= 0.01) {
      this.root.visible = false;
      return;
    }
    this.root.visible = true;
    const dist = 260;
    this.sunPos.copy(camera.position).addScaledVector(sunDir, dist);
    for (let i = 0; i < this.sprites.length; i++) {
      const s = this.sprites[i]!;
      const t = this.distances[i]!;
      s.position.copy(camera.position)
        .addScaledVector(this.camForward, dist * (1 - t))
        .addScaledVector(sunDir, dist * t);
      (s.material as THREE.SpriteMaterial).opacity = this.baseOpacities[i]! * alpha;
    }
  }

  dispose(): void {
    for (const s of this.sprites) (s.material as THREE.SpriteMaterial).dispose();
    this.texture.dispose();
  }
}
