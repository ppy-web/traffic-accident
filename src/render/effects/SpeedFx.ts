import * as THREE from 'three';
import type { SimReadonlyState } from '../../core/Simulation';
import { vehicleLength } from '../../core/traffic/TrafficSystem';
import { nextTunnelBounds } from '../../core/world/BiomeTimeline';
import { tunnelBlockedByInterchange } from '../../core/world/StageTimeline';

const STREAK_COUNT = 34;

/** 回放可能暂停、倒拖或跨帧，按距洞口的距离还原同一帧的亮度。 */
function replayAdaptation(distance: number, range: number): number {
  return THREE.MathUtils.smoothstep(distance,-4,0)*(1-THREE.MathUtils.clamp(distance/range,0,1));
}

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
  private prevTunnelCover = 0;
  private tunnelDark = 0;
  private tunnelFlash = 0;
  private lastPlayerS = NaN;
  private lastTime = NaN;
  private phase = 0;

  // 单通道后处理资源（仅 Q2+ 按需初始化，在 MirrorComponent 之前执行）
  private fbTex: THREE.FramebufferTexture | null = null;
  private fbW = 0;
  private fbH = 0;
  private readonly postScene = new THREE.Scene();
  private readonly postCam = new THREE.OrthographicCamera(-1,1,1,-1,0,1);
  private readonly postMat = radialBlur();
  private readonly quad = new THREE.Mesh(new THREE.PlaneGeometry(2,2),this.postMat);
  private readonly copyOrigin = new THREE.Vector2(0, 0);
  private readonly drawSize = new THREE.Vector2();

  constructor() {
    this.postScene.add(this.quad);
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

  /** 启动只编译程序，真正进入高速时再按当前分辨率分配拷贝纹理。 */
  prepare(renderer: THREE.WebGLRenderer): void {
    renderer.compile(this.postScene,this.postCam);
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
    const playerS = state.originOffsetZ-state.pose.position.z;
    const jumped = Number.isNaN(this.lastPlayerS) || Math.abs(playerS-this.lastPlayerS)>35 ||
      state.simTime<this.lastTime || state.simTime-this.lastTime>.4;
    this.lastTime = state.simTime;
    // 与沥青横缝共用绝对坐标。回拖和浮动原点平移不累加抖动相位。
    this.phase = state.simTime + playerS*.039;
    const driven = state.originOffsetZ-carRoot.position.z;
    const sinceJoint = THREE.MathUtils.euclideanModulo(driven,36);
    this.jointImpulse = activeDrive && !this.reducedMotion && speedKmh>95 && !state.pose.reversing
      ? (.35+.65*s01)*Math.exp(-18*sinceJoint*3.6/speedKmh) : 0;

    // 2. 擦肩超车侧向气流推力
    if (state.replay || jumped || !activeDrive || this.reducedMotion) {
      this.kickX = 0;
      this.passedIds.clear();
    } else this.kickX *= Math.exp(-11*d);
    if (activeDrive && (state.replay || !jumped) && !this.reducedMotion && speedKmh >= 110) {
      for (const car of state.traffic) {
        const ds = car.s - playerS;
        const dx = car.x - state.pose.position.x;
        const halfLen = vehicleLength(car) * 0.5 + 2.4;
        if (Math.abs(ds) < halfLen && Math.abs(dx) < 3.5 && Math.abs(dx) > 1.2) {
          const push = (dx > 0 ? -1 : 1) * (0.45 + s01 * 0.55);
          if (state.replay) {
            // 由两车重叠程度重建侧推，避免在暂停后的下一渲染帧再次触发。
            this.kickX += push * (1-THREE.MathUtils.smoothstep(Math.abs(ds),0,halfLen));
          } else if (state.simTime - (this.passedIds.get(car.id) ?? -99) > 1.8) {
            this.passedIds.set(car.id, state.simTime);
            this.kickX += push;
          }
          this.kickX = THREE.MathUtils.clamp(this.kickX,-1,1);
        }
      }
      if (this.passedIds.size > 48) this.passedIds.clear();
    }

    // 3. I 险情与隧道明暗视觉适应（全画质档均可见）：
    //    - 进隧道瞬间：眼睛刚从刺眼阳光切进昏暗灯光，短暂暗适应后慢慢恢复
    //    - 出隧道瞬间：刚冲出隧道被强光闪眼，随后视野慢慢恢复清晰
    if (!activeDrive) {
      this.tunnelDark = this.tunnelFlash = 0;
    } else if (state.replay) {
      const tunnel = nextTunnelBounds(playerS-78);
      // 与 HighwayView 一致，互通或服务区占用的路段没有真实洞口。
      const blocked = state.mode === 'arcade' && !state.demo &&
        tunnelBlockedByInterchange(state.distanceMeters + tunnel.centerS - playerS);
      this.tunnelDark = blocked ? 0 : .9*replayAdaptation(playerS-tunnel.enterS,62);
      this.tunnelFlash = blocked ? 0 : .92*replayAdaptation(playerS-tunnel.exitS,78);
    } else {
      if (jumped) {
        this.tunnelDark = this.tunnelFlash = 0;
      } else if (this.prevTunnelCover < 0.32 && tunnelCover >= 0.32) {
        this.tunnelDark = 1.0;
        this.tunnelFlash = 0;
      } else if (this.prevTunnelCover > 0.55 && tunnelCover <= 0.55) {
        this.tunnelFlash = 1.0;
        this.tunnelDark = 0;
      }
      // 正常驾驶仍按实际经过的时间恢复，停车时也能逐渐适应。
      this.tunnelDark *= Math.exp(-0.92 * d);
      this.tunnelFlash *= Math.exp(-0.82 * d);
      if (this.tunnelDark < 0.01) this.tunnelDark = 0;
      if (this.tunnelFlash < 0.01) this.tunnelFlash = 0;
    }
    this.prevTunnelCover = tunnelCover;
    this.lastPlayerS = playerS;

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
    if (!activeDrive || this.reducedMotion) return;
    const { s01, high01 } = this.intensity(speedKmh);

    // 伸缩缝垂向“咯噔”
    if (this.jointImpulse > 0.01) {
      camera.translateY(Math.sin(this.jointImpulse * Math.PI) * 0.016);
    }

    // 超车侧向气流推力
    if (Math.abs(this.kickX) > 0.01) {
      camera.translateX(this.kickX * 0.038);
      camera.rotateZ(-this.kickX * 0.0055);
    }

    // D 险情：爆胎后的瘪胎重拍颠簸与车身歪斜感
    if (tireBlowout && speedKmh > 15) {
      const thumpT = this.phase * 14;
      const amp = Math.min(1, speedKmh / 100);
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

    this.postMat.uniforms.tDiffuse!.value = this.fbTex;
    this.postMat.uniforms.uSix!.value = qualityTier === 'Q3';
    this.postMat.uniforms.uStrength!.value = blurAmt * (qualityTier === 'Q3' ? 1.0 : 0.72);
    this.postMat.uniforms.uChroma!.value = THREE.MathUtils.clamp((speedKmh - 180) / 69, 0, 1);
    this.postMat.uniforms.uVignette!.value = blurAmt * 0.24;
    this.postMat.uniforms.uRays!.value = Math.sin(this.phase*14)*1.6;

    renderer.copyFramebufferToTexture(this.fbTex, this.copyOrigin);
    const prevAutoClear = renderer.autoClear;
    try {
      renderer.autoClear = false;
      renderer.render(this.postScene, this.postCam);
    } finally {
      renderer.autoClear = prevAutoClear;
    }
  }

  reset(): void {
    this.passedIds.clear();
    this.kickX = 0;
    this.jointImpulse = 0;
    this.tunnelDark = 0;
    this.tunnelFlash = 0;
    this.lastPlayerS = this.lastTime = NaN;
    this.phase = this.prevTunnelCover = 0;
  }

  dispose(): void {
    this.fbTex?.dispose();
    this.fbTex = null;
    this.postMat.dispose();
    this.quad.geometry.dispose();
  }
}

/** 中央区域只需原图。Q2 复用四个样本的红蓝通道，切档仅改变 uniform。 */
function radialBlur(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    depthTest:false,depthWrite:false,
    uniforms:{
      tDiffuse:{value:null}, uStrength:{value:0}, uChroma:{value:0},
      uVignette:{value:0}, uRays:{value:0}, uSix:{value:false},
    },
    vertexShader:`
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy,0.,1.);
      }`,
    fragmentShader:`
      uniform sampler2D tDiffuse;
      uniform float uStrength,uChroma,uVignette,uRays;
      uniform bool uSix;
      varying vec2 vUv;
      void main() {
        vec2 delta = vUv-vec2(.5,.46);
        float dist = length(delta);
        vec3 base = texture2D(tDiffuse,vUv).rgb;
        if (dist<=.24) {
          gl_FragColor = vec4(base,1.);
          return;
        }
        float edge = smoothstep(.24,.88,dist);
        vec2 stepVec = delta*(uStrength*edge*.026);
        vec3 a = texture2D(tDiffuse,vUv-stepVec*.4).rgb;
        vec3 b = texture2D(tDiffuse,vUv-stepVec*.85).rgb;
        vec3 c = texture2D(tDiffuse,vUv-stepVec*1.35).rgb;
        vec3 col = base*.28+a*.22+b*.18+c*.14;
        if (uSix) {
          col += texture2D(tDiffuse,vUv-stepVec*1.95).rgb*.10;
          col += texture2D(tDiffuse,vUv-stepVec*2.65).rgb*.08;
          if (uChroma>.001 && edge>.15) {
            vec2 cOff = delta*(uChroma*edge*.009);
            col.r = mix(col.r,texture2D(tDiffuse,vUv+cOff).r,.55);
            col.b = mix(col.b,texture2D(tDiffuse,vUv-cOff).b,.55);
          }
        } else {
          col /= .82;
          col.rb = mix(col.rb,vec2(base.r,b.b),.47*uChroma*edge);
        }
        if (dist>.52) {
          float rays = pow(abs(sin(atan(delta.y,delta.x)*38.+uRays)),18.);
          col += vec3(.85,.94,1.)*rays*smoothstep(.52,.92,dist)*uStrength*.16;
        }
        float vig = 1.-smoothstep(.42,1.02,dist)*uVignette;
        gl_FragColor = vec4(col*vig,1.);
      }`,
  });
}
