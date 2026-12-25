import * as THREE from 'three';
import type { SimReadonlyState } from '../../core/Simulation';
import { vehicleLength } from '../../core/traffic/TrafficSystem';
import { nextTunnelBounds } from '../../core/world/BiomeTimeline';

const STREAK_COUNT = 34;

/**
 * 高速速度感特效系统（F2 + F5）：
 * - 全档：动态微抖、桥面/路面伸缩缝“咯噔”、擦肩超车侧向气流推力、出隧道曝光过冲
 * - Q1+：仅主镜头可见的 3D 气流速度线（挂在 layer 3，不污染三面后视镜）
 * - Q2+：单通道径向动态模糊 + 边缘微色差 + 暗角（复用当前帧缓冲，零重绘）
 * - 支持“减弱动效”开关一键收敛强度
 */
export class SpeedFx {
  readonly streaks: THREE.InstancedMesh;
  reducedMotion = false;

  private readonly dummy = new THREE.Object3D();
  private readonly streakSeeds: Array<{ angle: number; radius: number; phase: number; len: number }> = [];
  private readonly passedIds = new Map<number, number>();
  private kickX = 0;
  private jointImpulse = 0;
  private lastJointIndex = -1;
  private prevTunnelCover = 0;
  private tunnelDark = 0;
  private tunnelFlash = 0;
  private lastPlayerS = NaN;
  private phase = 0;

  // 单通道后处理资源（仅 Q2+ 按需初始化，在 MirrorComponent 之前执行）
  private fbTex: THREE.FramebufferTexture | null = null;
  private fbW = 0;
  private fbH = 0;
  private postScene: THREE.Scene | null = null;
  private postCam: THREE.OrthographicCamera | null = null;
  private postMat: THREE.ShaderMaterial | null = null;
  private readonly copyOrigin = new THREE.Vector2(0, 0);
  private readonly drawSize = new THREE.Vector2();

  constructor() {
    const geo = new THREE.BoxGeometry(0.022, 0.022, 1);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xeef8ff,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    this.streaks = new THREE.InstancedMesh(geo, mat, STREAK_COUNT);
    this.streaks.frustumCulled = false;
    this.streaks.layers.set(3);
    this.streaks.visible = false;

    for (let i = 0; i < STREAK_COUNT; i++) {
      // 避开屏幕正中视线，集中在左右两侧和车顶上方外缘
      const side = i % 2 === 0 ? 1 : -1;
      const band = ((i * 7) % 17) / 17;
      const angle = side * (0.28 + band * 1.15);
      const radius = 2.6 + ((i * 13) % 11) * 0.36;
      const phase = ((i * 29) % 100) / 100;
      const len = 1.6 + ((i * 5) % 7) * 0.45;
      this.streakSeeds.push({ angle, radius, phase, len });
    }
  }

  /** 返回当前归一化高速强度（105→249 km/h）与极速段强度（165→249 km/h） */
  intensity(speedKmh: number): { s01: number; high01: number } {
    const scale = this.reducedMotion ? 0.25 : 1;
    const s01 = THREE.MathUtils.clamp((speedKmh - 105) / 144, 0, 1) * scale;
    const high01 = THREE.MathUtils.clamp((speedKmh - 165) / 84, 0, 1) * scale;
    return { s01, high01 };
  }

  /** 每帧更新 3D 风线、伸缩缝脉冲、超车气流推力与隧道进出明暗视觉适应 */
  update(
    dt: number,
    state: SimReadonlyState,
    carRoot: THREE.Object3D,
    qualityTier: 'Q0' | 'Q1' | 'Q2' | 'Q3',
    tunnelCover: number,
    activeDrive: boolean,
  ): { exposureBoost: number; darkAdapt: number; glareAdapt: number } {
    const speedKmh = state.pose.speedKmh;
    const { s01 } = this.intensity(speedKmh);
    const d = Math.min(dt, 0.05);
    this.phase += d * (1 + s01 * 2.8);

    // 1. 伸缩缝“咯噔”感（每 36 米一次轻微垂向脉冲）
    const playerS = state.originOffsetZ - state.pose.position.z;
    const jointIndex = Math.floor(playerS / 36);
    if (activeDrive && speedKmh > 95 && this.lastJointIndex >= 0 && jointIndex > this.lastJointIndex) {
      this.jointImpulse = Math.min(1, 0.35 + s01 * 0.65);
    }
    this.lastJointIndex = jointIndex;
    this.jointImpulse *= Math.exp(-18 * d);

    // 2. 擦肩超车侧向气流推力
    this.kickX *= Math.exp(-11 * d);
    if (activeDrive && speedKmh >= 110) {
      for (const car of state.traffic) {
        const ds = car.s - playerS;
        const dx = car.x - state.pose.position.x;
        const halfLen = vehicleLength(car) * 0.5 + 2.4;
        if (Math.abs(ds) < halfLen && Math.abs(dx) < 3.5 && Math.abs(dx) > 1.2) {
          const prev = this.passedIds.get(car.id) ?? -99;
          if (state.simTime - prev > 1.8) {
            this.passedIds.set(car.id, state.simTime);
            const pushDir = dx > 0 ? -1 : 1;
            this.kickX = THREE.MathUtils.clamp(this.kickX + pushDir * (0.45 + s01 * 0.55), -1, 1);
          }
        }
      }
      if (this.passedIds.size > 48) this.passedIds.clear();
    }

    // 3. I 险情与隧道明暗视觉适应（全画质档均可见）：
    //    - 进隧道瞬间：眼睛刚从刺眼阳光切进昏暗灯光，短暂暗适应后慢慢恢复
    //    - 出隧道瞬间：刚冲出隧道被强光闪眼，随后视野慢慢恢复清晰
    const jumped = Number.isNaN(this.lastPlayerS) || Math.abs(playerS - this.lastPlayerS) > 35;
    if (activeDrive) {
      if (jumped && state.replay) {
        // 回放拖动直接跳转时，按距洞口距离还原暗适应/强光闪眼程度
        const tunnel = nextTunnelBounds(playerS);
        const intoTunnel = playerS - tunnel.enterS;
        const outOfTunnel = playerS - tunnel.exitS;
        this.tunnelDark = intoTunnel >= -4 && intoTunnel <= 62
          ? Math.max(0, 1 - Math.max(0, intoTunnel) / 62) * 0.9
          : 0;
        this.tunnelFlash = outOfTunnel >= -4 && outOfTunnel <= 78
          ? Math.max(0, 1 - Math.max(0, outOfTunnel) / 78) * 0.92
          : 0;
      } else if (!jumped) {
        if (this.prevTunnelCover < 0.32 && tunnelCover >= 0.32) {
          this.tunnelDark = 1.0;
          this.tunnelFlash = 0;
        } else if (this.prevTunnelCover > 0.55 && tunnelCover <= 0.55) {
          this.tunnelFlash = 1.0;
          this.tunnelDark = 0;
        }
      }
    } else {
      this.tunnelDark = 0;
      this.tunnelFlash = 0;
    }
    this.prevTunnelCover = tunnelCover;
    this.lastPlayerS = playerS;
    // 慢慢恢复：约 2.5–3.2 秒平滑褪去
    this.tunnelDark *= Math.exp(-0.92 * d);
    this.tunnelFlash *= Math.exp(-0.82 * d);
    if (this.tunnelDark < 0.01) this.tunnelDark = 0;
    if (this.tunnelFlash < 0.01) this.tunnelFlash = 0;

    const adaptScale = this.reducedMotion ? 0.35 : 1;
    const darkAdapt = this.tunnelDark * adaptScale;
    const glareAdapt = this.tunnelFlash * adaptScale;
    const exposureBoost = glareAdapt * 0.95 - darkAdapt * 0.72;

    // 4. 3D 气流速度线（Q1+，开启减弱动效时隐藏）
    const showStreaks = activeDrive && !this.reducedMotion && qualityTier !== 'Q0' && s01 > 0.08;
    this.streaks.visible = showStreaks;
    if (showStreaks) {
      const mat = this.streaks.material as THREE.MeshBasicMaterial;
      mat.opacity = 0.08 + s01 * 0.34;
      const speedMs = Math.max(20, state.pose.forwardSpeedMs);
      const count = qualityTier === 'Q1' ? Math.floor(STREAK_COUNT * 0.55) : STREAK_COUNT;
      this.streaks.count = count;
      for (let i = 0; i < count; i++) {
        const seed = this.streakSeeds[i]!;
        const span = 44;
        const travel = ((seed.phase * span + (playerS % span)) % span) - 8;
        const zLocal = -span + travel + 10;
        const xLocal = Math.sin(seed.angle) * seed.radius;
        const yLocal = 0.55 + Math.abs(Math.cos(seed.angle)) * seed.radius * 0.62;
        this.dummy.position.set(xLocal, yLocal, zLocal).applyQuaternion(carRoot.quaternion).add(carRoot.position);
        this.dummy.quaternion.copy(carRoot.quaternion);
        const streakLen = seed.len * (0.65 + (speedMs / 69) * 2.2);
        this.dummy.scale.set(1, 1, streakLen);
        this.dummy.updateMatrix();
        this.streaks.setMatrixAt(i, this.dummy.matrix);
      }
      this.streaks.instanceMatrix.needsUpdate = true;
    }

    return { exposureBoost, darkAdapt, glareAdapt };
  }

  /** 将高速微抖、伸缩缝颠簸、擦肩气流侧推以及爆胎颠簸叠加到主相机 */
  applyCameraMotion(
    camera: THREE.PerspectiveCamera,
    speedKmh: number,
    activeDrive: boolean,
    tireBlowout = false,
    blowoutSide: -1 | 1 = 1,
  ): void {
    if (!activeDrive) return;
    const { s01, high01 } = this.intensity(speedKmh);
    const scale = this.reducedMotion ? 0.2 : 1;

    // 伸缩缝垂向“咯噔”
    if (this.jointImpulse > 0.01) {
      camera.translateY(Math.sin(this.jointImpulse * Math.PI) * 0.016 * scale);
    }

    // 超车侧向气流推力
    if (Math.abs(this.kickX) > 0.01) {
      camera.translateX(this.kickX * 0.038 * scale);
      camera.rotateZ(-this.kickX * 0.0055 * scale);
    }

    // D 险情：爆胎后的瘪胎重拍颠簸与车身歪斜感
    if (tireBlowout && speedKmh > 15) {
      const thumpT = this.phase * 14;
      const amp = Math.min(1, speedKmh / 100) * scale;
      camera.translateY(Math.sin(thumpT) * 0.022 * amp);
      camera.translateX(Math.cos(thumpT * 0.5) * 0.014 * amp);
      camera.rotateZ((-blowoutSide * 0.018 + Math.sin(thumpT) * 0.009) * amp);
    }

    // 高速细微高频振动
    if (s01 > 0.05) {
      const amp = (s01 * 0.006 + high01 * 0.011);
      const t = this.phase * 22;
      camera.translateX(Math.sin(t * 1.7) * amp);
      camera.translateY(Math.cos(t * 2.3) * amp * 0.85);
      camera.rotateZ(Math.sin(t * 1.1) * high01 * 0.0022);
    }
  }

  /** 单通道径向动态模糊 + 边缘微色差 + 速度暗角（仅 Q2+ 且速度 > 130 km/h） */
  renderPost(
    renderer: THREE.WebGLRenderer,
    speedKmh: number,
    qualityTier: 'Q0' | 'Q1' | 'Q2' | 'Q3',
    active: boolean,
  ): void {
    if (!active || this.reducedMotion || (qualityTier !== 'Q2' && qualityTier !== 'Q3')) return;
    const blurAmt = THREE.MathUtils.clamp((speedKmh - 130) / 119, 0, 1);
    if (blurAmt <= 0.02) return;

    const size = renderer.getDrawingBufferSize(this.drawSize);
    const w = Math.max(1, Math.floor(size.x));
    const h = Math.max(1, Math.floor(size.y));

    if (!this.fbTex || this.fbW !== w || this.fbH !== h) {
      this.fbTex?.dispose();
      this.fbTex = new THREE.FramebufferTexture(w, h);
      this.fbTex.minFilter = THREE.LinearFilter;
      this.fbTex.magFilter = THREE.LinearFilter;
      this.fbW = w;
      this.fbH = h;
    }

    if (!this.postScene || !this.postCam || !this.postMat) {
      this.postScene = new THREE.Scene();
      this.postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      this.postMat = new THREE.ShaderMaterial({
        depthTest: false,
        depthWrite: false,
        uniforms: {
          tDiffuse: { value: this.fbTex },
          uStrength: { value: 0 },
          uChroma: { value: 0 },
          uVignette: { value: 0 },
          uTime: { value: 0 },
        },
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = vec4(position.xy, 0.0, 1.0);
          }
        `,
        fragmentShader: `
          uniform sampler2D tDiffuse;
          uniform float uStrength;
          uniform float uChroma;
          uniform float uVignette;
          uniform float uTime;
          varying vec2 vUv;

          void main() {
            vec2 center = vec2(0.5, 0.46);
            vec2 delta = vUv - center;
            float dist = length(delta);
            // 中央清晰区保留视野，外围按径向拉伸模糊
            float edge = smoothstep(0.24, 0.88, dist);
            vec2 stepVec = delta * (uStrength * edge * 0.026);

            vec3 col = texture2D(tDiffuse, vUv).rgb * 0.28;
            col += texture2D(tDiffuse, vUv - stepVec * 0.4).rgb * 0.22;
            col += texture2D(tDiffuse, vUv - stepVec * 0.85).rgb * 0.18;
            col += texture2D(tDiffuse, vUv - stepVec * 1.35).rgb * 0.14;
            col += texture2D(tDiffuse, vUv - stepVec * 1.95).rgb * 0.10;
            col += texture2D(tDiffuse, vUv - stepVec * 2.65).rgb * 0.08;

            // 极速段边缘微色差
            if (uChroma > 0.001 && edge > 0.15) {
              vec2 cOff = delta * (uChroma * edge * 0.009);
              float r = texture2D(tDiffuse, vUv + cOff).r;
              float b = texture2D(tDiffuse, vUv - cOff).b;
              col.r = mix(col.r, r, 0.55);
              col.b = mix(col.b, b, 0.55);
            }

            // 屏幕外缘柔和速度线丝纹
            float angle = atan(delta.y, delta.x);
            float rays = pow(abs(sin(angle * 38.0 + sin(uTime * 14.0) * 1.6)), 18.0);
            col += vec3(0.85, 0.94, 1.0) * rays * smoothstep(0.52, 0.92, dist) * uStrength * 0.16;

            // 柔和暗角聚焦前方道路
            float vig = 1.0 - smoothstep(0.42, 1.02, dist) * uVignette;
            gl_FragColor = vec4(col * vig, 1.0);
          }
        `,
      });
      this.postScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.postMat));
    }

    this.postMat.uniforms.tDiffuse!.value = this.fbTex;
    this.postMat.uniforms.uStrength!.value = blurAmt * (qualityTier === 'Q3' ? 1.0 : 0.72);
    this.postMat.uniforms.uChroma!.value = THREE.MathUtils.clamp((speedKmh - 180) / 69, 0, 1);
    this.postMat.uniforms.uVignette!.value = blurAmt * 0.24;
    this.postMat.uniforms.uTime!.value = this.phase;

    renderer.copyFramebufferToTexture(this.fbTex, this.copyOrigin);
    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.render(this.postScene, this.postCam);
    renderer.autoClear = prevAutoClear;
  }

  reset(): void {
    this.passedIds.clear();
    this.kickX = 0;
    this.jointImpulse = 0;
    this.lastJointIndex = -1;
    this.tunnelDark = 0;
    this.tunnelFlash = 0;
    this.lastPlayerS = NaN;
  }

  dispose(): void {
    this.fbTex?.dispose();
    this.fbTex = null;
    this.postMat?.dispose();
    this.postMat = null;
  }
}
