import * as THREE from 'three';
import type { Viewer } from '@xviewer.js/core';
import { GRADE_UNIFORMS } from '../effects/ColorGrading';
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
  // 补给箱按需创建，启动时场景里还没有线段。保留一次预编译用的引用，覆盖主画面和线性镜面。
  private readonly outline = new THREE.LineSegments(
    // Three 将 position 属性是否存在计入程序键，必须与 EdgesGeometry 一致。
    new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute([0,0,0,1,0,0],3)),
    new THREE.LineBasicMaterial({ toneMapped: false }),
  );
  private readonly rects = [new THREE.Vector4(),new THREE.Vector4(),new THREE.Vector4()];
  private readonly viewport = new THREE.Vector2();
  readonly cabinFeed: THREE.ShaderMaterial;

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
  private readonly channelEnabled: Record<keyof MirrorSlots, boolean> = { left: true, center: true, right: true };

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
        ...GRADE_UNIFORMS,
        centerMap: { value:null }, leftMap: { value:null }, rightMap: { value:null },
        rects: { value:this.rects }, viewport: { value:this.viewport },
      },
      vertexShader: /* glsl */ `
        uniform vec4 rects[3];
        uniform vec2 viewport;
        varying vec2 vUv, size;
        flat varying int slot;
        void main() {
          slot = gl_InstanceID;
          vec4 rect = rects[gl_InstanceID];
          size = rect.zw;
          vUv = uv;
          gl_Position = vec4((rect.xy + uv*size)*2./viewport-1.,0.,1.);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D centerMap, leftMap, rightMap;
        varying vec2 vUv, size;
        flat varying int slot;
        void main() {
          // 光学镜面水平翻转：确保后车在左/右镜与中央镜中的左右相对位置与真实驾驶一致
          vec2 p = vUv*2.-1.;
          vec2 corner = abs(p)*size*.5-size*.5+10.;
          if (length(max(corner,0.))>10.) discard;
          float r = dot(p,p);
          vec2 mirroredUv = .5 + vec2(-p.x,p.y)*(.49+.005*r);
          vec4 col = slot == 0 ? texture2D(centerMap,mirroredUv) :
            slot == 1 ? texture2D(leftMap,mirroredUv) : texture2D(rightMap,mirroredUv);
          gl_FragColor = vec4(col.rgb*vec3(.93,.98,1.)*(1.-.105*r), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
      depthTest: false,
      depthWrite: false,
    });

    const quad = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2), this.blitMaterial, 3);
    quad.frustumCulled = false;
    this.blitScene.add(quad);

    const makeChannel = (
      key: keyof MirrorSlots,
      width: number,
      height: number,
      fov: number,
      localPos: THREE.Vector3,
      localLookAt: THREE.Vector3,
    ): MirrorChannel => {
      // 220 px 侧镜 175 m 外的轿车仅余约 2 px，保留近车和连续远景。
      const cam = new THREE.PerspectiveCamera(fov,width / height,.25,key === 'center' ? 240 : 175);
      // 0 为共享主体，3 仅主摄像机，4 为后视镜专用替身。始终保留三路真实车流。
      cam.layers.set(0);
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
    this.blitMaterial.uniforms.centerMap!.value = this.channels[0]!.target.texture;
    this.blitMaterial.uniforms.leftMap!.value = this.channels[1]!.target.texture;
    this.blitMaterial.uniforms.rightMap!.value = this.channels[2]!.target.texture;
    // 轩逸三块镜面共用一个网格。局部 X 只选镜头，采样位置由各自的 GLB UV 决定。
    this.cabinFeed = new THREE.ShaderMaterial({
      uniforms: {
        ...GRADE_UNIFORMS,
        enabledSides: {value:new THREE.Vector2(1,1)},
        center: {value:this.channels[0]!.target.texture},
        left: {value:this.channels[1]!.target.texture},
        right: {value:this.channels[2]!.target.texture},
      },
      vertexShader: `
        varying vec2 mirrorUV;
        flat varying int channel;
        void main() {
          channel = abs(position.x) < .5 ? 0 : (position.x > 0. ? 1 : 2);
          // GLB 的 UV 原点在左上角。垂直转换到渲染目标，水平做镜像。
          mirrorUV = 1. - uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
        }
      `,
      fragmentShader: `
        uniform vec2 enabledSides;
        uniform sampler2D center;
        uniform sampler2D left;
        uniform sampler2D right;
        varying vec2 mirrorUV;
        flat varying int channel;
        void main() {
          vec2 st = clamp(mirrorUV, 0., 1.);
          vec4 col = channel == 0 ? texture2D(center,st) :
            channel == 1 ? texture2D(left,st) : texture2D(right,st);
          // 收起侧镜后同步熄灭座舱内的实时画面，不能残留上次渲染的车流。
          float enabled = channel == 0 ? 1. : channel == 1 ? enabledSides.x : enabledSides.y;
          gl_FragColor = vec4(mix(vec3(.045,.065,.084),col.rgb*vec3(.91,.96,1.),enabled), 1.);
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

  /** U4 情境后视镜：隐藏侧镜时跳过渲染与合成，每帧节省 1–2 次完整场景绘制。 */
  setChannelVisibility(left: boolean, right: boolean): void {
    if (this.channelEnabled.left === left && this.channelEnabled.right === right) return;
    this.channelEnabled.left = left;
    this.channelEnabled.right = right;
    this.cabinFeed.uniforms.enabledSides!.value.set(+left,+right);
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
    this.viewport.set(cRect.width,cRect.height);
    this.channels.forEach((channel,i) => {
      const r = this.slotRects[channel.key];
      const rect = this.rects[i]!;
      if (!this.channelEnabled[channel.key] || !r || r.width<4 || r.height<4) rect.set(0,0,0,0);
      else rect.set(Math.floor(r.left-cRect.left),Math.floor(cRect.bottom-r.bottom),
        Math.ceil(r.width),Math.ceil(r.height));
    });
    this.rectsDirty = false;
  }

  /** 主画布与线性离屏目标各预热一次。compile 会访问隐藏的材质，也会忽略层过滤，
   * 因此只收集镜面需要的对象引用，避免为车内饰和近景高模编译离屏变体。 */
  prepare(carRoot: THREE.Object3D): void {
    const { renderer, scene } = this.viewer;
    const mirror = this.channels[0]!;
    const previous = renderer.getRenderTarget();
    renderer.compile(scene,this.viewer.camera);
    renderer.compile(this.outline,this.viewer.camera,scene);
    renderer.compile(this.blitScene,this.blitCamera);
    const feed = new THREE.Group();
    feed.children.push(this.outline);
    for (const root of scene.children) {
      if (root === carRoot) continue;
      root.traverse(node => {
        if (!node.layers.test(mirror.camera.layers)) return;
        if (node instanceof THREE.Mesh || node instanceof THREE.Line ||
            node instanceof THREE.Sprite || node instanceof THREE.Points) feed.children.push(node);
      });
    }
    try {
      renderer.setRenderTarget(mirror.target);
      renderer.compile(feed,mirror.camera,scene);
    } finally {
      renderer.setRenderTarget(previous);
    }
  }

  applyQuality(preset: QualityPreset): void {
    this.sideInterval = preset.sideMirrorInterval;
    this.frameCounter = 0;
    for (const ch of this.channels) {
      const w = ch.key === 'center' ? preset.mirrorWidthCenter : preset.mirrorWidthSide;
      const h = ch.key === 'center' ? preset.mirrorHeightCenter : preset.mirrorHeightSide;
      ch.target.setSize(w, h);
      ch.camera.far = ch.key === 'center' ? 240 : 175;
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

    // 主镜头已经更新整棵场景树，三个独立相机只需要各自的新矩阵。
    const scene = this.viewer.scene;
    const updateWorld = scene.matrixWorldAutoUpdate;
    const previous = renderer.getRenderTarget();
    scene.matrixWorldAutoUpdate = false;
    carRoot.visible = false;
    const prevShadowAuto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;

    try {
      this.updateTargets(renderer,carRoot);
    } finally {
      scene.matrixWorldAutoUpdate = updateWorld;
      renderer.shadowMap.autoUpdate = prevShadowAuto;
      carRoot.visible = wasCarVisible;
      renderer.setRenderTarget(previous);
    }
    // 三个独立光学机位共用一次合成，顶点阶段映射至 CSS 槽位，省去逐镜切视口与裁剪。
    const prevAutoClear = renderer.autoClear;
    try {
      renderer.autoClear = false;
      renderer.render(this.blitScene,this.blitCamera);
    } finally {
      renderer.autoClear = prevAutoClear;
    }
  }

  private updateTargets(renderer: THREE.WebGLRenderer, carRoot: THREE.Object3D): void {
    for (const ch of this.channels) {
      if (!this.channelEnabled[ch.key]) continue;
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
        if (!renderer.autoClear) renderer.clear();
        renderer.render(this.viewer.scene, ch.camera);
      }
    }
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
    const quad = this.blitScene.children[0] as THREE.InstancedMesh;
    quad.geometry.dispose();
    quad.dispose();
    this.blitMaterial.dispose();
    this.outline.geometry.dispose();
    this.outline.material.dispose();
    this.cabinFeed.dispose();
  }
}
