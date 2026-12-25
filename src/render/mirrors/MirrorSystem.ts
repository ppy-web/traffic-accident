import * as THREE from 'three';
import type { Viewer } from '@xviewer.js/core';
import type { QualityPreset } from '../quality/QualityManager';

export interface MirrorSlots {
  left: HTMLElement | null;
  center: HTMLElement | null;
  right: HTMLElement | null;
}

interface MirrorChannel {
  key: keyof MirrorSlots;
  camera: THREE.PerspectiveCamera;
  target: THREE.WebGLRenderTarget;
  localPos: THREE.Vector3;
  localLookAt: THREE.Vector3;
}

interface CachedRect {
  left: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
}

/**
 * 三面实时后视镜渲染系统（对应 doc/plan.md §5.3 & doc/architecture.md §5.9）
 * - 中央镜正后方、左镜左后方、右镜右后方，三面镜全部按光学镜像水平翻转（u = 1 - u）
 * - 渲染至紧凑离屏 RenderTarget 后，按缓存的 DOM 占位框矩形裁切绘制到主画布（避免每帧强制回流）
 * - 画质降档时仅缩减分辨率和侧镜刷新频率，绝不隐藏三面镜（T15）
 */
export class MirrorSystem {
  private readonly viewer: Viewer;
  private readonly channels: MirrorChannel[];
  private readonly blitScene = new THREE.Scene();
  private readonly blitCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly blitMaterial: THREE.ShaderMaterial;
  readonly sideFeed: THREE.ShaderMaterial;

  private slots: MirrorSlots = { left: null, center: null, right: null };
  private canvasRect: CachedRect | null = null;
  private readonly slotRects: Record<keyof MirrorSlots, CachedRect | null> = {
    left: null,
    center: null,
    right: null,
  };
  private rectsDirty = true;
  private resizeObserver?: ResizeObserver;
  private readonly onResize = (): void => {
    this.rectsDirty = true;
  };
  private frameCounter = 0;
  private sideInterval = 1;

  private readonly tmpWorldPos = new THREE.Vector3();
  private readonly tmpWorldLook = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3(0, 1, 0);

  constructor(viewer: Viewer, initialQuality: QualityPreset) {
    this.viewer = viewer;
    this.sideInterval = initialQuality.sideMirrorInterval;
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', this.onResize, { passive: true });
      window.addEventListener('orientationchange', this.onResize, { passive: true });
    }

    this.blitMaterial = new THREE.ShaderMaterial({
      uniforms: {
        tMirror: { value: null },
        size: {value:new THREE.Vector2()},
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tMirror;
        uniform vec2 size;
        varying vec2 vUv;
        void main() {
          // 光学镜面水平翻转：确保后车在左/右镜与中央镜中的左右相对位置与真实驾驶一致
          vec2 p = vUv*2.-1.;
          vec2 corner = abs(p)*size*.5-size*.5+10.;
          if (length(max(corner,0.))>10.) discard;
          float r = dot(p,p);
          vec2 mirroredUv = .5 + vec2(-p.x,p.y)*(.49+.005*r);
          vec4 col = texture2D(tMirror, mirroredUv);
          gl_FragColor = vec4(col.rgb*vec3(.93,.98,1.)*(1.-.105*r), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
      depthTest: false,
      depthWrite: false,
    });

    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.blitMaterial);
    this.blitScene.add(quad);

    const makeChannel = (
      key: keyof MirrorSlots,
      width: number,
      height: number,
      fov: number,
      localPos: THREE.Vector3,
      localLookAt: THREE.Vector3,
    ): MirrorChannel => {
      const cam = new THREE.PerspectiveCamera(fov, width / height, 0.25, initialQuality.farClip * 0.65);
      cam.layers.enable(4);
      const rt = viewer.createRenderTarget(width, height, false, false, 0, false, true);
      return { key, camera: cam, target: rt, localPos, localLookAt };
    };

    this.channels = [
      makeChannel(
        'center',
        initialQuality.mirrorWidthCenter,
        initialQuality.mirrorHeightCenter,
        25,
        new THREE.Vector3(0, 1.05, 1.2),
        new THREE.Vector3(0, 0.72, 26),
      ),
      // 侧镜向外偏约 16°，镜心对准落后约 9 m 的邻道车辆，两侧仍与中央镜重叠。
      makeChannel(
        'left',
        initialQuality.mirrorWidthSide,
        initialQuality.mirrorHeightSide,
        30,
        new THREE.Vector3(-1.05, 0.58, -0.55),
        new THREE.Vector3(-7.65, 0.17, 22),
      ),
      makeChannel(
        'right',
        initialQuality.mirrorWidthSide,
        initialQuality.mirrorHeightSide,
        30,
        new THREE.Vector3(1.05, 0.58, -0.55),
        new THREE.Vector3(7.65, 0.17, 22),
      ),
    ];
    // 车门上的实体镜面采样对应侧镜。共用现有离屏目标，避免额外两次场景绘制。
    this.sideFeed = new THREE.ShaderMaterial({
      uniforms: {
        left: {value:this.channels[1]!.target.texture},
        right: {value:this.channels[2]!.target.texture},
      },
      vertexShader: `
        varying vec3 mirrorUV;
        void main() {
          float l = step(0.,position.x);
          mirrorUV = vec3((position.x + mix(1.04,-.86,l))/.18, (position.y-.95)/.10, l);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
        }
      `,
      fragmentShader: `
        uniform sampler2D left;
        uniform sampler2D right;
        varying vec3 mirrorUV;
        void main() {
          vec2 st = clamp(mirrorUV.xy, 0., 1.);
          gl_FragColor = mirrorUV.z > .5 ? texture2D(left,st) : texture2D(right,st);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
  }

  bindSlots(slots: MirrorSlots): void {
    this.slots = slots;
    this.rectsDirty = true;
    this.resizeObserver?.disconnect();
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(this.onResize);
      this.resizeObserver.observe(this.viewer.canvas);
      for (const key of ['left', 'center', 'right'] as const) {
        const el = slots[key];
        if (el) this.resizeObserver.observe(el);
      }
    }
  }

  invalidateRects(): void {
    this.rectsDirty = true;
  }

  private syncRects(): void {
    const cRect = this.viewer.canvas.getBoundingClientRect();
    this.canvasRect = {
      left: cRect.left,
      top: cRect.top,
      bottom: cRect.bottom,
      width: cRect.width,
      height: cRect.height,
    };
    for (const key of ['left', 'center', 'right'] as const) {
      const el = this.slots[key];
      if (!el) {
        this.slotRects[key] = null;
        continue;
      }
      const r = el.getBoundingClientRect();
      this.slotRects[key] = {
        left: r.left,
        top: r.top,
        bottom: r.bottom,
        width: r.width,
        height: r.height,
      };
    }
    this.rectsDirty = false;
  }

  /** 镜面使用线性离屏目标。加载期间先用中央镜绘制车模，三面镜共用这批材质程序。 */
  prepareTraffic(models: THREE.Object3D): void {
    const { renderer, scene } = this.viewer;
    const mirror = this.channels[0]!;
    const previous = renderer.getRenderTarget();
    const hidden = models.children.filter(model => !model.visible);
    const updateShadows = renderer.shadowMap.autoUpdate;
    try {
      for (const model of hidden) model.visible = true;
      mirror.camera.position.set(0, 2, 14);
      mirror.camera.lookAt(0, 1, 0);
      renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(mirror.target);
      renderer.render(scene, mirror.camera);
    } finally {
      renderer.setRenderTarget(previous);
      renderer.shadowMap.autoUpdate = updateShadows;
      for (const model of hidden) model.visible = false;
    }
  }

  applyQuality(preset: QualityPreset): void {
    this.sideInterval = preset.sideMirrorInterval;
    this.frameCounter = 0;
    for (const ch of this.channels) {
      const w = ch.key === 'center' ? preset.mirrorWidthCenter : preset.mirrorWidthSide;
      const h = ch.key === 'center' ? preset.mirrorHeightCenter : preset.mirrorHeightSide;
      ch.target.setSize(w, h);
      ch.camera.far = Math.min(325,preset.farClip*0.65);
      ch.camera.updateProjectionMatrix();
    }
  }

  renderMirrors(carRoot: THREE.Object3D): void {
    const renderer = this.viewer.renderer;
    const needsSync =
      this.rectsDirty ||
      !this.canvasRect ||
      this.canvasRect.width <= 0 ||
      this.canvasRect.height <= 0 ||
      (['left', 'center', 'right'] as const).some(key => {
        if (!this.slots[key]) return false;
        const r = this.slotRects[key];
        return !r || r.width < 4 || r.height < 4;
      });
    if (needsSync) this.syncRects();
    const canvasRect = this.canvasRect;
    if (!canvasRect || canvasRect.width <= 0 || canvasRect.height <= 0) return;

    this.frameCounter++;
    const wasCarVisible = carRoot.visible;

    // 1. 离屏更新三面镜 RenderTarget（临时隐藏自车壳避免挡住镜面视野）
    carRoot.visible = false;
    const prevShadowAuto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;

    for (let i = 0; i < this.channels.length; i++) {
      const ch = this.channels[i]!;
      const rect = this.slotRects[ch.key];
      if (!rect || rect.width < 4 || rect.height < 4) continue;

      // 低画质档位下左右侧镜隔帧轮流更新，中央镜始终每帧刷新
      const shouldUpdateTarget =
        this.frameCounter === 1 || ch.key === 'center' ||
        this.sideInterval <= 1 ||
        this.frameCounter % this.sideInterval === (ch.key === 'left' ? 0 : 1);

      if (shouldUpdateTarget) {
        const aspect = rect.width / rect.height;
        if (Math.abs(ch.camera.aspect - aspect) > 0.02) {
          ch.camera.aspect = aspect;
          ch.camera.updateProjectionMatrix();
        }

        this.tmpWorldPos.copy(ch.localPos).applyQuaternion(carRoot.quaternion).add(carRoot.position);
        this.tmpWorldLook.copy(ch.localLookAt).applyQuaternion(carRoot.quaternion).add(carRoot.position);

        ch.camera.position.copy(this.tmpWorldPos);
        ch.camera.up.copy(this.tmpUp).applyQuaternion(carRoot.quaternion);
        ch.camera.lookAt(this.tmpWorldLook);

        renderer.setRenderTarget(ch.target);
        renderer.clear();
        renderer.render(this.viewer.scene, ch.camera);
      }
    }

    renderer.shadowMap.autoUpdate = prevShadowAuto;
    carRoot.visible = wasCarVisible;

    // 2. 将三面镜翻转后按缓存矩形坐标绘制到主画布顶层
    renderer.setRenderTarget(null);
    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setScissorTest(true);

    for (const ch of this.channels) {
      const rect = this.slotRects[ch.key];
      if (!rect || rect.width < 4 || rect.height < 4) continue;

      const vx = Math.floor(rect.left - canvasRect.left);
      const vy = Math.floor(canvasRect.height - (rect.bottom - canvasRect.top));
      const vw = Math.ceil(rect.width);
      const vh = Math.ceil(rect.height);

      renderer.setViewport(vx, vy, vw, vh);
      renderer.setScissor(vx, vy, vw, vh);
      this.blitMaterial.uniforms.tMirror!.value = ch.target.texture;
      this.blitMaterial.uniforms.size!.value.set(vw,vh);
      renderer.render(this.blitScene, this.blitCamera);
    }

    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, canvasRect.width, canvasRect.height);
    renderer.autoClear = prevAutoClear;
  }

  dispose(): void {
    this.resizeObserver?.disconnect();
    this.resizeObserver = undefined;
    if (typeof window !== 'undefined') {
      window.removeEventListener('resize', this.onResize);
      window.removeEventListener('orientationchange', this.onResize);
    }
    for (const ch of this.channels) {
      ch.target.dispose();
    }
    this.blitMaterial.dispose();
    this.sideFeed.dispose();
  }
}
