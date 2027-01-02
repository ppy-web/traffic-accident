import * as THREE from 'three';
import type { GarageLightPreset } from '../../app/Garage';
import { canopy, GARAGE_LIGHT_PALETTES } from './GarageLights';

/** 地面只反射展车，并叠加环氧地坪微粗糙度变化与灯光预设色调。 */
export class GarageFloor {
  private readonly camera = new THREE.PerspectiveCamera();
  private readonly reflected = { value: null as THREE.Texture | null };
  private readonly lightTint = { value: new THREE.Vector3(...GARAGE_LIGHT_PALETTES.studio.floorLightTint) };
  private readonly stripTint = { value: new THREE.Vector3(...GARAGE_LIGHT_PALETTES.studio.floorStripTint) };
  private readonly softboxBoost = { value: GARAGE_LIGHT_PALETTES.studio.floorSoftbox };
  private readonly floorShade = { value: GARAGE_LIGHT_PALETTES.studio.floorShade };
  private readonly matrix = new THREE.Matrix4();
  private previous = new THREE.Matrix4();
  private target?: THREE.WebGLRenderTarget;
  private model?: THREE.Group;
  private preview?: object;
  private refreshUntil = 0;
  readonly mesh: THREE.Mesh;

  constructor(map: THREE.Texture) {
    const mat = new THREE.ShaderMaterial({
      toneMapped: true,
      uniforms: {
        concrete: { value: map },
        reflected: this.reflected,
        panel: { value: new THREE.Vector3(canopy.width * 0.5, canopy.length * 0.5, canopy.height) },
        lightTint: this.lightTint,
        stripTint: this.stripTint,
        softboxBoost: this.softboxBoost,
        floorShade: this.floorShade,
      },
      vertexShader: `
        varying vec4 clip;
        varying vec3 eye;
        varying vec2 base;
        void main(){
          vec4 world = modelMatrix * vec4(position,1.);
          clip = projectionMatrix * viewMatrix * world;
          gl_Position = clip;
          eye = cameraPosition-world.xyz;
          base = vec2(position.x,-position.y);
        }`,
      fragmentShader: `
        varying vec4 clip;
        varying vec3 eye;
        varying vec2 base;
        uniform sampler2D concrete, reflected;
        uniform vec3 panel, lightTint, stripTint;
        uniform float softboxBoost, floorShade;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float microNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = hash21(i);
          float b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0));
          float d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }

        void main(){
          vec3 surface = texture2D(concrete,base*vec2(1.,-1.)/18.+.5).rgb * floorShade;
          vec3 view = normalize(eye);
          // 模拟磨光环氧地坪微细的釉面光泽起伏，中心停泊区略光滑，外侧略哑。
          float sheenNoise = microNoise(base * 1.45) * 0.65 + microNoise(base * 4.8) * 0.35;
          float bayPolish = 1.0 - smoothstep(2.2, 7.6, length(base));
          float glossMod = mix(0.76, 1.18, sheenNoise * 0.55 + bayPolish * 0.45);

          vec2 sky = abs(base-view.xz*panel.z/max(.035,view.y));
          vec2 mask = 1.-smoothstep(panel.xy-1.25,panel.xy+1.35,sky);
          float softbox = mask.x*mask.y*(1.-.24*(1.-smoothstep(.06,.75,abs(sky.x-4.75))));
          float grazing = 1.-clamp(view.y,0.,1.);
          vec2 wall = (vec2(8.36)+sign(view.xz)*base)/max(abs(view.xz),vec2(.001));
          float dist = min(wall.x,wall.y);
          vec2 hit = abs(base-view.xz*dist);
          float strip = 1.-smoothstep(.0,.68,abs(min(hit.x,hit.y)-4.25));
          float height = dist*view.y;
          float lights = strip*smoothstep(.0,1.6,height)*(1.-smoothstep(3.3,5.,height));
          float fresnel = (.07+.21*grazing)*glossMod;
          surface += lightTint*fresnel*(softboxBoost*softbox) + stripTint*fresnel*(.38*lights);

          // 在镜像屏幕坐标中采样，随地坪釉面调节模糊和边缘衰减。
          vec2 uv = .5+vec2(.5,-.5)*clip.xy/clip.w;
          float border = min(min(uv.x,1.-uv.x),min(uv.y,1.-uv.y));
          float mip = mix(1.95, 1.25, bayPolish * 0.65 + sheenNoise * 0.35);
          vec4 car = texture2D(reflected,uv,mip);
          float reflectance = (.06+.24*grazing*grazing)*glossMod*smoothstep(0.,.055,border);
          surface += (car.rgb-surface*car.a)*reflectance;
          gl_FragColor = vec4(surface,1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(18, 18), mat);
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.name = 'Satin concrete';
  }

  setLighting(preset: GarageLightPreset): void {
    const p = GARAGE_LIGHT_PALETTES[preset];
    this.lightTint.value.set(p.floorLightTint[0], p.floorLightTint[1], p.floorLightTint[2]);
    this.stripTint.value.set(p.floorStripTint[0], p.floorStripTint[1], p.floorStripTint[2]);
    this.softboxBoost.value = p.floorSoftbox;
    this.floorShade.value = p.floorShade;
    this.invalidate();
  }

  invalidate(): void {
    this.refreshUntil = performance.now() + 300;
  }

  update(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    source: THREE.PerspectiveCamera,
    bay: THREE.Group,
    model: THREE.Group,
    mechanic: THREE.Group,
    preview: object | undefined,
    animate: boolean,
  ): void {
    const now = performance.now();
    source.updateMatrixWorld();
    this.matrix.multiplyMatrices(source.projectionMatrix, source.matrixWorldInverse);
    if (model !== this.model || this.preview !== preview) this.refreshUntil = now + 1450;
    else if (!animate && this.target && now > this.refreshUntil && this.previous.equals(this.matrix)) return;
    const mirror = this.camera.copy(source);
    mirror.position.y *= -1;
    mirror.quaternion.x *= -1;
    mirror.quaternion.z *= -1;
    // 首页和结算有偏轴取景，翻转主点确保轮胎倒影和接地点重合。
    mirror.projectionMatrix.elements[9] *= -1;
    mirror.projectionMatrixInverse.copy(mirror.projectionMatrix).invert();
    const target = this.target ??= new THREE.WebGLRenderTarget(384, 256, {
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
    });
    const old = renderer.getRenderTarget(), color = renderer.getClearColor(new THREE.Color());
    const alpha = renderer.getClearAlpha(), person = mechanic.visible;
    const contact = model.getObjectByName('PlayerContact'), shadow = contact?.visible;
    const wheelShadow = model.getObjectByName('GarageWheelShadow'), wheelVis = wheelShadow?.visible;
    try {
      bay.visible = mechanic.visible = false;
      if (contact) contact.visible = false;
      if (wheelShadow) wheelShadow.visible = false;
      renderer.setRenderTarget(target);
      renderer.setClearColor(0, 0);
      renderer.clear();
      renderer.render(scene, mirror);
      this.reflected.value = target.texture;
      this.model = model;
      this.preview = preview;
      this.previous.copy(this.matrix);
    } finally {
      renderer.setRenderTarget(old);
      renderer.setClearColor(color, alpha);
      if (contact) contact.visible = !!shadow;
      if (wheelShadow) wheelShadow.visible = !!wheelVis;
      bay.visible = true;
      mechanic.visible = person;
    }
  }

  release(): void {
    this.target?.dispose();
    this.target = this.model = this.preview = undefined;
    this.reflected.value = null;
  }
}
