import * as THREE from 'three';

const FULLSCREEN_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const THRESHOLD_FRAG = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform float uThreshold;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(tDiffuse, vUv).rgb;
    float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
    float soft = smoothstep(uThreshold, uThreshold + 0.45, luma);
    gl_FragColor = vec4(c * soft, 1.0);
  }
`;

const BLUR_FRAG = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform vec2 uStep;
  varying vec2 vUv;
  void main() {
    vec3 sum = texture2D(tDiffuse, vUv).rgb * 0.227027;
    sum += texture2D(tDiffuse, vUv + uStep * 1.384615).rgb * 0.316216;
    sum += texture2D(tDiffuse, vUv - uStep * 1.384615).rgb * 0.316216;
    sum += texture2D(tDiffuse, vUv + uStep * 3.230769).rgb * 0.070270;
    sum += texture2D(tDiffuse, vUv - uStep * 3.230769).rgb * 0.070270;
    gl_FragColor = vec4(sum, 1.0);
  }
`;

const COMPOSITE_FRAG = /* glsl */ `
  uniform sampler2D tScene;
  uniform sampler2D tBloom;
  uniform float uBloomStrength;
  uniform float uVignette;
  uniform float uDof;
  uniform float uFilter;
  uniform float uEncodeOut;
  uniform vec2 uTexel;
  varying vec2 vUv;

  vec3 neutralTone(vec3 c) {
    // 离屏导出拍照时 Three.js 跳过内置色调映射，这里补上柔和的 Filmic 压缩与 sRGB 编码。
    vec3 x = max(vec3(0.0), c * 1.05);
    vec3 mapped = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
    mapped = clamp(mapped, 0.0, 1.0);
    return mix(mapped * 12.92, 1.055 * pow(mapped, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), mapped));
  }

  void main() {
    vec3 base = texture2D(tScene, vUv).rgb;
    if (uDof > 0.01) {
      vec2 centered = (vUv - 0.5) * vec2(1.0, 1.25);
      float coc = smoothstep(0.26, 0.78, length(centered)) * uDof * 3.2;
      if (coc > 0.02) {
        vec2 off = uTexel * coc;
        vec3 blurred = base * 0.25;
        blurred += texture2D(tScene, vUv + vec2(off.x, off.y)).rgb * 0.1875;
        blurred += texture2D(tScene, vUv + vec2(-off.x, off.y)).rgb * 0.1875;
        blurred += texture2D(tScene, vUv + vec2(off.x, -off.y)).rgb * 0.1875;
        blurred += texture2D(tScene, vUv + vec2(-off.x, -off.y)).rgb * 0.1875;
        base = mix(base, blurred, clamp(coc * 0.32, 0.0, 0.85));
      }
    }
    vec3 bloom = texture2D(tBloom, vUv).rgb * uBloomStrength;
    vec3 color = base + bloom;
    if (uFilter > 0.5 && uFilter < 1.5) {
      // 冷峻银青质感滤镜
      float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
      color = mix(vec3(luma), color, 0.88) * vec3(0.93, 1.0, 1.08);
    } else if (uFilter >= 1.5) {
      // 暖色胶片滤镜
      color = color * vec3(1.07, 1.01, 0.91) + vec3(0.012, 0.006, 0.0);
    }
    // 温和的电影暗角，引导视线聚焦展车。
    vec2 d = vUv - 0.5;
    float vig = 1.0 - dot(d, d) * uVignette;
    color *= clamp(vig, 0.62, 1.0);
    if (uEncodeOut > 0.5) {
      gl_FragColor = vec4(neutralTone(color), 1.0);
    } else {
      gl_FragColor = vec4(color, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  }
`;

export interface GaragePostOptions {
  bloom: boolean;
  bloomStrength: number;
  bloomThreshold: number;
  vignette: number;
  dof: number;
  filter?: number;
}

/**
 * 车库专用轻量后处理与静止帧缓存。
 * - 高画质档（Q2/Q3）在离屏渲染后叠加选择性辉光、暗角与拍照可选景深；
 * - 画面完全静止时直接复绘缓存帧（1 次全屏四边形），跳过 3D 场景、地面镜像与辉光重绘；
 * - 离开车库调用 release() 释放全部显存缓冲。
 */
export class GaragePost {
  private readonly postScene = new THREE.Scene();
  private readonly postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quadGeo = new THREE.PlaneGeometry(2, 2);
  private readonly quad: THREE.Mesh;

  private readonly uThresholdDiffuse = { value: null as THREE.Texture | null };
  private readonly uThresholdVal = { value: 0.96 };
  private readonly uBlurDiffuse = { value: null as THREE.Texture | null };
  private readonly uBlurStep = { value: new THREE.Vector2(1 / 256, 0) };
  private readonly uCompScene = { value: null as THREE.Texture | null };
  private readonly uCompBloom = { value: null as THREE.Texture | null };
  private readonly uCompBloomStrength = { value: 0.34 };
  private readonly uCompVignette = { value: 0.45 };
  private readonly uCompDof = { value: 0 };
  private readonly uCompFilter = { value: 0 };
  private readonly uCompEncodeOut = { value: 0 };
  private readonly uCompTexel = { value: new THREE.Vector2(1 / 1024, 1 / 640) };

  private readonly thresholdMat = new THREE.ShaderMaterial({
    uniforms: { tDiffuse: this.uThresholdDiffuse, uThreshold: this.uThresholdVal },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: THRESHOLD_FRAG,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });

  private readonly blurMat = new THREE.ShaderMaterial({
    uniforms: { tDiffuse: this.uBlurDiffuse, uStep: this.uBlurStep },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: BLUR_FRAG,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });

  private readonly compositeMat = new THREE.ShaderMaterial({
    uniforms: {
      tScene: this.uCompScene,
      tBloom: this.uCompBloom,
      uBloomStrength: this.uCompBloomStrength,
      uVignette: this.uCompVignette,
      uDof: this.uCompDof,
      uFilter: this.uCompFilter,
      uEncodeOut: this.uCompEncodeOut,
      uTexel: this.uCompTexel,
    },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: COMPOSITE_FRAG,
    depthTest: false,
    depthWrite: false,
    toneMapped: true,
  });

  private sceneTarget?: THREE.WebGLRenderTarget;
  private bloomA?: THREE.WebGLRenderTarget;
  private bloomB?: THREE.WebGLRenderTarget;
  private width = 0;
  private height = 0;
  private lastKey = '';
  private cachedValid = false;

  constructor() {
    this.quad = new THREE.Mesh(this.quadGeo, this.compositeMat);
    this.quad.frustumCulled = false;
    this.postScene.add(this.quad);
  }

  private ensureTargets(renderer: THREE.WebGLRenderer, w: number, h: number): void {
    const pw = Math.max(16, Math.round(w));
    const ph = Math.max(16, Math.round(h));
    if (this.sceneTarget && this.width === pw && this.height === ph) return;
    this.disposeTargets();
    const samples = Math.min(4, renderer.capabilities.maxSamples);
    const type = renderer.capabilities.isWebGL2 ? THREE.HalfFloatType : THREE.UnsignedByteType;
    this.sceneTarget = new THREE.WebGLRenderTarget(pw, ph, {
      colorSpace: THREE.LinearSRGBColorSpace,
      type,
      samples,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });
    const bw = Math.max(16, Math.round(pw / 4));
    const bh = Math.max(16, Math.round(ph / 4));
    const bloomOpts: THREE.RenderTargetOptions = {
      colorSpace: THREE.LinearSRGBColorSpace,
      type,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
    };
    this.bloomA = new THREE.WebGLRenderTarget(bw, bh, bloomOpts);
    this.bloomB = new THREE.WebGLRenderTarget(bw, bh, bloomOpts);
    this.width = pw;
    this.height = ph;
    this.cachedValid = false;
  }

  private disposeTargets(): void {
    this.sceneTarget?.dispose();
    this.bloomA?.dispose();
    this.bloomB?.dispose();
    this.sceneTarget = this.bloomA = this.bloomB = undefined;
    this.width = this.height = 0;
    this.cachedValid = false;
  }

  invalidate(): void {
    this.cachedValid = false;
    this.lastKey = '';
  }

  /**
   * 渲染或复用已缓存的车库帧。
   * 返回 true 表示复用了静止缓存帧（无需重绘 3D 场景）。
   */
  render(
    renderer: THREE.WebGLRenderer,
    pixelW: number,
    pixelH: number,
    cacheKey: string | null,
    options: GaragePostOptions,
    drawScene: () => void,
  ): boolean {
    this.ensureTargets(renderer, pixelW, pixelH);
    const sceneTarget = this.sceneTarget!;
    const bloomA = this.bloomA!;
    const bloomB = this.bloomB!;

    const reuse = cacheKey !== null && this.cachedValid && cacheKey === this.lastKey;
    const prevTarget = renderer.getRenderTarget();
    const prevViewport = new THREE.Vector4();
    const prevScissor = new THREE.Vector4();
    const prevScissorTest = renderer.getScissorTest();
    renderer.getViewport(prevViewport);
    renderer.getScissor(prevScissor);

    try {
      if (!reuse) {
        renderer.setRenderTarget(sceneTarget);
        renderer.setScissorTest(false);
        renderer.setViewport(0, 0, this.width, this.height);
        renderer.clear();
        drawScene();

        if (options.bloom) {
          this.uThresholdDiffuse.value = sceneTarget.texture;
          this.uThresholdVal.value = options.bloomThreshold;
          this.quad.material = this.thresholdMat;
          renderer.setRenderTarget(bloomA);
          renderer.setViewport(0, 0, bloomA.width, bloomA.height);
          renderer.render(this.postScene, this.postCamera);

          this.uBlurDiffuse.value = bloomA.texture;
          this.uBlurStep.value.set(1 / bloomA.width, 0);
          this.quad.material = this.blurMat;
          renderer.setRenderTarget(bloomB);
          renderer.render(this.postScene, this.postCamera);

          this.uBlurDiffuse.value = bloomB.texture;
          this.uBlurStep.value.set(0, 1 / bloomA.height);
          renderer.setRenderTarget(bloomA);
          renderer.render(this.postScene, this.postCamera);
        }
        this.cachedValid = cacheKey !== null;
        this.lastKey = cacheKey ?? '';
      }

      // 合成回原目标和原视口区域。
      renderer.setRenderTarget(prevTarget);
      renderer.setViewport(prevViewport);
      renderer.setScissor(prevScissor);
      renderer.setScissorTest(prevScissorTest);
      this.uCompScene.value = sceneTarget.texture;
      this.uCompBloom.value = bloomA.texture;
      this.uCompBloomStrength.value = options.bloom ? options.bloomStrength : 0;
      this.uCompVignette.value = options.vignette;
      this.uCompDof.value = options.dof;
      this.uCompFilter.value = options.filter ?? 0;
      this.uCompEncodeOut.value = prevTarget ? 1 : 0;
      this.uCompTexel.value.set(1 / this.width, 1 / this.height);
      this.quad.material = this.compositeMat;
      renderer.render(this.postScene, this.postCamera);
    } finally {
      renderer.setRenderTarget(prevTarget);
      renderer.setViewport(prevViewport);
      renderer.setScissor(prevScissor);
      renderer.setScissorTest(prevScissorTest);
    }
    return reuse;
  }

  release(): void {
    this.disposeTargets();
    this.lastKey = '';
  }

  dispose(): void {
    this.release();
    this.quadGeo.dispose();
    this.thresholdMat.dispose();
    this.blurMat.dispose();
    this.compositeMat.dispose();
  }
}
