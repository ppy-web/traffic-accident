import * as THREE from 'three';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface MirrorSlotRects {
  left: Rect | null;
  center: Rect | null;
  right: Rect | null;
}

interface MirrorChannel {
  key: keyof MirrorSlotRects;
  camera: THREE.PerspectiveCamera;
  target: THREE.WebGLRenderTarget;
  localPos: THREE.Vector3;
  localLookAt: THREE.Vector3;
}

/**
 * 纯画布坐标版三面实时后视镜（脱离 DOM getBoundingClientRect()，适用于抖音小站容器）。
 * 所有离屏 RenderTarget 严格使用 samples: 0，避免真机 MSAA FBO 故障。
 */
export class CanvasMirrorSystem {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly channels: MirrorChannel[];
  private readonly blitScene = new THREE.Scene();
  private readonly blitCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly blitMaterial: THREE.ShaderMaterial;
  readonly sideFeed: THREE.ShaderMaterial;
  private rects: MirrorSlotRects = { left: null, center: null, right: null };
  private frameCounter = 0;
  private sideInterval = 4;

  private readonly tmpWorldPos = new THREE.Vector3();
  private readonly tmpWorldLook = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3(0, 1, 0);

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
    this.renderer = renderer;
    this.scene = scene;

    this.blitMaterial = new THREE.ShaderMaterial({
      uniforms: {
        tMirror: { value: null },
        size: { value: new THREE.Vector2(128, 64) },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: `
        precision highp float;
        uniform sampler2D tMirror;
        uniform vec2 size;
        varying vec2 vUv;
        void main() {
          vec2 p = vUv * 2. - 1.;
          vec2 corner = abs(p) * size * .5 - size * .5 + 8.;
          if (length(max(corner, 0.)) > 8.) discard;
          float r = dot(p, p);
          vec2 mirroredUv = .5 + vec2(-p.x, p.y) * (.49 + .005 * r);
          vec4 col = texture2D(tMirror, mirroredUv);
          gl_FragColor = vec4(col.rgb * vec3(.93, .98, 1.) * (1. - .105 * r), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
      depthTest: false,
      depthWrite: false,
    });

    this.blitScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.blitMaterial));

    const makeChannel = (
      key: keyof MirrorSlotRects,
      w: number,
      h: number,
      fov: number,
      localPos: THREE.Vector3,
      localLookAt: THREE.Vector3,
    ): MirrorChannel => {
      const cam = new THREE.PerspectiveCamera(fov, w / h, 0.25, 220);
      cam.layers.enable(4);
      const target = new THREE.WebGLRenderTarget(w, h, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: true,
        stencilBuffer: false,
        samples: 0,
      });
      return { key, camera: cam, target, localPos, localLookAt };
    };

    this.channels = [
      makeChannel('center', 224, 72, 25, new THREE.Vector3(0, 0.92, 0.35), new THREE.Vector3(0, 0.72, 26)),
      makeChannel('left', 140, 76, 31, new THREE.Vector3(-1.05, 0.42, -0.35), new THREE.Vector3(-1.68, 0.24, 24)),
      makeChannel('right', 140, 76, 31, new THREE.Vector3(1.05, 0.42, -0.35), new THREE.Vector3(1.68, 0.24, 24)),
    ];

    this.sideFeed = new THREE.ShaderMaterial({
      uniforms: {
        left: { value: this.channels[1]!.target.texture },
        right: { value: this.channels[2]!.target.texture },
      },
      vertexShader: `
        varying vec3 mirrorUV;
        void main() {
          float l = step(0., position.x);
          mirrorUV = vec3((position.x + mix(1.04, -.86, l)) / .18, (position.y - .95) / .10, l);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }
      `,
      fragmentShader: `
        precision highp float;
        uniform sampler2D left;
        uniform sampler2D right;
        varying vec3 mirrorUV;
        void main() {
          vec2 st = clamp(mirrorUV.xy, 0., 1.);
          gl_FragColor = mirrorUV.z > .5 ? texture2D(left, st) : texture2D(right, st);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
  }

  setRects(rects: MirrorSlotRects): void {
    this.rects = rects;
  }

  /** 将三面镜离屏渲染至 RenderTarget 并合成到主画布指定逻辑像素矩形内 */
  renderMirrors(carRoot: THREE.Object3D, viewWidth: number, viewHeight: number): void {
    if (viewWidth <= 0 || viewHeight <= 0) return;
    if (!this.rects.center && !this.rects.left && !this.rects.right) return;

    this.frameCounter++;
    const renderer = this.renderer;
    const wasCarVisible = carRoot.visible;
    const prevShadowAuto = renderer.shadowMap.autoUpdate;
    carRoot.visible = false;
    renderer.shadowMap.autoUpdate = false;

    for (let i = 0; i < this.channels.length; i++) {
      const ch = this.channels[i]!;
      const rect = this.rects[ch.key];
      if (!rect || rect.w < 4 || rect.h < 4) continue;

      const shouldUpdate = this.frameCounter === 1 ||
        (ch.key === 'center' ? this.frameCounter % 2 === 0 : this.frameCounter % this.sideInterval === (ch.key === 'left' ? 1 : 3));
      if (!shouldUpdate) continue;

      const aspect = rect.w / rect.h;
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
      renderer.render(this.scene, ch.camera);
    }

    renderer.shadowMap.autoUpdate = prevShadowAuto;
    carRoot.visible = wasCarVisible;

    renderer.setRenderTarget(null);
    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setScissorTest(true);

    for (const ch of this.channels) {
      const rect = this.rects[ch.key];
      if (!rect || rect.w < 4 || rect.h < 4) continue;
      const vx = Math.floor(rect.x);
      const vy = Math.floor(viewHeight - (rect.y + rect.h));
      const vw = Math.ceil(rect.w);
      const vh = Math.ceil(rect.h);
      renderer.setViewport(vx, vy, vw, vh);
      renderer.setScissor(vx, vy, vw, vh);
      this.blitMaterial.uniforms.tMirror!.value = ch.target.texture;
      this.blitMaterial.uniforms.size!.value.set(vw, vh);
      renderer.render(this.blitScene, this.blitCamera);
    }

    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, viewWidth, viewHeight);
    renderer.autoClear = prevAutoClear;
  }

  dispose(): void {
    for (const ch of this.channels) ch.target.dispose();
    this.blitMaterial.dispose();
    this.sideFeed.dispose();
  }
}
