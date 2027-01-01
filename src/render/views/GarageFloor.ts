import * as THREE from 'three';
import { canopy } from './GarageLights';

/** 地面只反射展车。反射相机关于 Y=0 对称，画面倒置在地面着色器内处理。 */
export class GarageFloor {
  private readonly camera = new THREE.PerspectiveCamera();
  private readonly reflected = {value:null as THREE.Texture|null};
  private readonly matrix = new THREE.Matrix4();
  private previous = new THREE.Matrix4();
  private target?:THREE.WebGLRenderTarget;
  private model?:THREE.Group;
  private preview?:object;
  private refreshUntil = 0;
  readonly mesh:THREE.Mesh;

  constructor(map:THREE.Texture) {
    const mat = new THREE.ShaderMaterial({
      toneMapped:false,
      uniforms:{concrete:{value:map}, reflected:this.reflected,
        panel:{value:new THREE.Vector3(canopy.width*.5,canopy.length*.5,canopy.height)}},
      vertexShader:`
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
      fragmentShader:`
        varying vec4 clip;
        varying vec3 eye;
        varying vec2 base;
        uniform sampler2D concrete, reflected;
        uniform vec3 panel;
        void main(){
          vec3 surface = texture2D(concrete,base*vec2(1.,-1.)/18.+.5).rgb;
          vec3 view = normalize(eye);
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
          surface += vec3(.68,.88,1.)*(.07+.19*grazing)*(.68*softbox+.34*lights);
          // 在镜像屏幕坐标中采样，低分辨率和 mip 近似磨砂地坪，边缘随距离淡出。
          vec2 uv = .5+vec2(.5,-.5)*clip.xy/clip.w;
          float border = min(min(uv.x,1.-uv.x),min(uv.y,1.-uv.y));
          vec4 car = texture2D(reflected,uv,1.55);
          float reflectance = (.055+.22*grazing*grazing)*smoothstep(0.,.052,border);
          surface += (car.rgb-surface*car.a)*reflectance;
          gl_FragColor = vec4(surface,1.);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(18,18),mat);
    this.mesh.rotation.x = -Math.PI/2;
    this.mesh.name = 'Satin concrete';
  }

  update(renderer:THREE.WebGLRenderer,scene:THREE.Scene,source:THREE.PerspectiveCamera,
    bay:THREE.Group,model:THREE.Group,mechanic:THREE.Group,preview:object|undefined,animate:boolean):void {
    const now = performance.now();
    source.updateMatrixWorld();
    this.matrix.multiplyMatrices(source.projectionMatrix,source.matrixWorldInverse);
    if (model!==this.model || this.preview!==preview) this.refreshUntil = now+1450;
    else if (!animate && this.target && now>this.refreshUntil && this.previous.equals(this.matrix)) return;
    const mirror = this.camera.copy(source);
    mirror.position.y *= -1;
    mirror.quaternion.x *= -1;
    mirror.quaternion.z *= -1;
    // 首页和结算有偏轴取景，翻转主点确保轮胎倒影和接地点重合。
    mirror.projectionMatrix.elements[9] *= -1;
    mirror.projectionMatrixInverse.copy(mirror.projectionMatrix).invert();
    const target = this.target ??= new THREE.WebGLRenderTarget(384,256,{
      generateMipmaps:true,minFilter:THREE.LinearMipmapLinearFilter,
    });
    const old = renderer.getRenderTarget(), color = renderer.getClearColor(new THREE.Color());
    const alpha = renderer.getClearAlpha(), person = mechanic.visible;
    const contact = model.getObjectByName('PlayerContact'), shadow = contact?.visible;
    try {
      bay.visible = mechanic.visible = false;
      if (contact) contact.visible = false;
      renderer.setRenderTarget(target);
      renderer.setClearColor(0,0);
      renderer.clear();
      renderer.render(scene,mirror);
      this.reflected.value = target.texture;
      this.model = model;
      this.preview = preview;
      this.previous.copy(this.matrix);
    } finally {
      renderer.setRenderTarget(old);
      renderer.setClearColor(color,alpha);
      if (contact) contact.visible = !!shadow;
      bay.visible = true;
      mechanic.visible = person;
    }
  }

  release():void {
    this.target?.dispose();
    this.target = this.model = this.preview = undefined;
    this.reflected.value = null;
  }
}
