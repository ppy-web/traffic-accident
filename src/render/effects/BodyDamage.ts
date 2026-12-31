import * as THREE from 'three';
import { paintReflections } from './PaintReflections';
import { SeededRandom } from '../../core/rng/SeededRandom';
import type { Damage } from '../../core/model';

let grain: THREE.DataTexture | undefined;
/** 128² 循环皮纹。RG 存微法线，B 存粗糙度，A 的独立随机样本供近景金属漆共用。 */
export function surfaceGrain(): THREE.DataTexture {
  if (grain) return grain;
  const size = 128, cells = 32;
  const rng = new SeededRandom(697);
  const points = new Float32Array(cells*cells*2);
  for (let i=0;i<points.length;i++) points[i] = rng.range(.08,.92);
  const h = new Float32Array(size*size);
  const pixels = new Uint8Array(size*size*4);
  for (let y=0;y<size;y++) for (let x=0;x<size;x++) {
    const u = x*cells/size,v = y*cells/size;
    let first = 10, second = 10;
    for (let j=Math.floor(v)-1;j<=Math.floor(v)+1;j++) {
      for (let i=Math.floor(u)-1;i<=Math.floor(u)+1;i++) {
        const k = 2*((j+cells)%cells*cells+(i+cells)%cells);
        const d = (i+points[k]!-u)**2+(j+points[k+1]!-v)**2;
        if (d<first) { second = first; first = d; }
        else if (d<second) second = d;
      }
    }
    h[y*size+x] = .76*THREE.MathUtils.smoothstep(second-first,0,.45)+.24*rng.next();
  }
  const height = (x: number,y: number) => h[(y+size)%size*size+(x+size)%size]!;
  for (let y=0;y<size;y++) for (let x=0;x<size;x++) {
    const i = 4*(y*size+x);
    pixels[i] = 128+62*(height(x-1,y)-height(x+1,y));
    pixels[i+1] = 128+62*(height(x,y-1)-height(x,y+1));
    pixels[i+2] = 219-61*height(x,y);
    pixels[i+3] = 256*rng.next();
  }
  grain = new THREE.DataTexture(pixels,size,size);
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
  grain.generateMipmaps = true;
  grain.magFilter = THREE.LinearFilter;
  grain.minFilter = THREE.LinearMipmapLinearFilter;
  grain.needsUpdate = true;
  return grain;
}

/** 按车身坐标投影漆面磨痕，玻璃裂纹与浅凹陷。原始顶点及碰撞体保持不变。 */
export class BodyDamage {
  readonly cover = {value:0};
  readonly origin = {value:0};
  readonly weather = {value:new THREE.Vector4()};
  readonly studio = {value:false};
  readonly finish = {value: new THREE.Color(-1, -1, -1)};
  readonly accentFinish = {value: new THREE.Color(-1, -1, -1)};
  private readonly wear = new THREE.Vector4(0,0,0,0);
  private readonly marks = damageTexture(false);
  private readonly cracks = damageTexture(true);
  private readonly windshield = new THREE.Mesh(new THREE.PlaneGeometry(0.66,0.43),
    new THREE.MeshBasicMaterial({ transparent: true, map: this.cracks, depthWrite: false }));
  private cracked = false;

  constructor(root: THREE.Group,private readonly trees?: THREE.Texture) {
    this.windshield.visible = false;
    root.add(this.windshield);
  }

  setView(inside: boolean, sedan: boolean, eye?: THREE.Vector3): void {
    this.windshield.visible = inside && this.cracked;
    if (!this.windshield.visible) return;
    if (eye) {
      this.windshield.position.set(eye.x + .19, eye.y + .035, eye.z - .96);
      this.windshield.rotation.x = .33;
    } else if (sedan) {
      this.windshield.position.set(-0.17,0.35,-0.5);
      this.windshield.rotation.x = 0.86;
    } else {
      this.windshield.position.set(-0.11,0.82,-0.83);
      this.windshield.rotation.x = 0.32;
    }
  }

  bind(group: THREE.Group, root: THREE.Group, ground = -group.position.y): void {
    root.updateWorldMatrix(true,true);
    const inv = root.matrixWorld.clone().invert();
    group.traverse(node => {
      if (!(node instanceof THREE.Mesh) || !(node.material instanceof THREE.MeshStandardMaterial) ||
          /wheel|interior|rim|tire|brakepad|brakedisc/i.test(node.name) ||
          /wheel/i.test(node.parent?.name ?? '') ||
          ['Trim','Skin','Seat','Seat_Insert_Red','Upholstery','Mirror'].includes(node.material.name)) return;
      // 车身密封条、灯壳等也必须同步变形，否则黑色内衬会穿出受损的漆面。
      if (!node.name && node.material.emissive.getHex() !== 0) return;
      const glass = node.material.name === 'Glass' || node.name === 'BodyWindshield';
      const mat = node.material.clone();
      node.material = mat;
      const toCar = new THREE.Matrix4().multiplyMatrices(inv,node.matrixWorld);
      const fromCar = new THREE.Matrix3().setFromMatrix4(toCar).invert();
      const paint = mat.name === 'Coachwork' || mat.name === 'Accent' || mat.name === 'Spoiler';
      // 双拼车副色（Accent）使用独立颜色通道。GLB 原漆烘焙在顶点色中。
      const accentTintable = mat.name === 'Accent';
      const tintable = ((mat.name === 'Coachwork' || mat.name === 'Spoiler') && ![0xffedc2, 0xffb11c, 0xc8baa2].includes(mat.color.getHex())) || accentTintable;
      const tintAll = (tintable && root.name === 'V800') || accentTintable;
      // HOWO 的原色在材质上，顶点色只存接触阴影。换漆后依然保留压筋的明暗。
      const shadedPaint = tintable && root.name === 'HEAVY-TRUCK';
      const shiny = !!this.trees && (glass || paint);
      const key = 'body-wear-v3-'+Number(shiny)+'-'+Number(paint)+'-'+Number(tintable)+'-'+Number(tintAll)+'-'+Number(shadedPaint);
      mat.customProgramCacheKey = () => key;
      mat.onBeforeCompile = shader => {
        shader.uniforms.wear = { value: this.wear };
        if (tintable) shader.uniforms.garagePaint = accentTintable ? this.accentFinish : this.finish;
        shader.uniforms.toCar = { value: toCar };
        shader.uniforms.fromCar = { value: fromCar };
        shader.uniforms.scars = { value: glass ? this.cracks : this.marks };
        shader.uniforms.isWindow = { value: Number(glass) };
        shader.uniforms.groundOffset = { value:ground };
        shader.vertexShader = `
          uniform vec4 wear;
          uniform mat4 toCar;
          uniform mat3 fromCar;
          varying vec3 bodyPoint;
        ` + shader.vertexShader.replace('#include <begin_vertex>', `
          #include <begin_vertex>
          bodyPoint = (toCar * vec4(position,1.)).xyz;
          if (any(greaterThan(wear,vec4(0.)))) {
          vec3 p = bodyPoint;
          float endWear = p.z < 0. ? wear.x : wear.y;
          float sideWear = p.x < 0. ? wear.z : wear.w;
          float fold = .86+.11*sin(p.x*18.)+.1*cos(19.*p.z+14.*p.y);
          float crown = smoothstep(1.23,2.12,abs(p.z))*(1.-smoothstep(.53,.89,abs(p.x)));
          vec3 dent = vec3(-sign(p.x) * sideWear * smoothstep(.52,.93,abs(p.x)) *
            (1. - smoothstep(.65,1.8,abs(p.z))) * .115,
            .062*crown*endWear*smoothstep(.08,.31,p.y),
            -sign(p.z) * endWear * smoothstep(1.32,2.25,abs(p.z)) * .22) * fold;
          transformed += fromCar * dent;
          }
        `);
        shader.fragmentShader = `
          uniform vec4 wear;
          uniform vec3 garagePaint;
          uniform sampler2D scars;
          uniform float isWindow, groundOffset;
          varying vec3 bodyPoint;
        ` + shader.fragmentShader.replace('#include <color_fragment>', `
          ${shadedPaint ? 'if (garagePaint.r >= 0.) diffuseColor.rgb = garagePaint;' : ''}
          #include <color_fragment>
          ${tintable && !shadedPaint ? (tintAll ? `
          if (garagePaint.r >= 0.) {
            diffuseColor.rgb = garagePaint;
          }` : `
          if (garagePaint.r >= 0.) {
            #if defined(USE_COLOR) || defined(USE_COLOR_ALPHA)
              vec3 base = vColor.rgb;
              bool blue = base.b > .3 && base.r < .08 && base.g < .4;
              bool yellow = base.r > .55 && base.g > .12 && base.b < .13;
              if (blue || yellow)
            #endif
            diffuseColor.rgb = garagePaint;
          }`) : ''}
          vec3 p = bodyPoint;
          float dust = (1.-isWindow)*(1.-smoothstep(.0,.32,p.y+groundOffset));
          diffuseColor.rgb *= 1.-.38*dust;
          float amount = 0., scar = 0.;
          if (any(greaterThan(wear,vec4(0.)))) {
          float endWear = p.z < 0. ? wear.x : wear.y;
          float sideWear = p.x < 0. ? wear.z : wear.w;
          float onEnd = smoothstep(1.18 - isWindow * .94,1.88 - isWindow * 1.1,abs(p.z)) * endWear;
          float onSide = smoothstep(.5,.86,abs(p.x)) * (1. - smoothstep(.9,1.7,abs(p.z))) * sideWear;
          amount = max(onEnd,onSide);
          float horizontal = onEnd > onSide ? p.x : p.z;
          vec2 uvMark = vec2(horizontal*.44+.50,p.y*.98+.61);
          uvMark.y = mix(uvMark.y,p.y*.92+.12*abs(p.z)+.21,isWindow);
          vec4 mark = texture2D(scars,uvMark);
          scar = mark.a * smoothstep(0.,.62,amount);
          diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.032,.035,.04),amount*.29);
          diffuseColor.rgb = mix(diffuseColor.rgb,mark.rgb,scar);
          diffuseColor.a = max(diffuseColor.a,isWindow*scar);
          }
        `).replace('#include <roughnessmap_fragment>',`
          #include <roughnessmap_fragment>
          roughnessFactor = mix(min(1.,roughnessFactor+.16*dust),.82,scar*.87);
        `);
        if (paint) {
          shader.uniforms.finishGrain = {value:surfaceGrain()};
          shader.fragmentShader = 'uniform sampler2D finishGrain;\n'+
            shader.fragmentShader.replace('#include <opaque_fragment>',`
              // 车身局部坐标固定颗粒。Mipmap 会先滤掉亚像素闪点，远景再平滑淡出。
              vec2 grainUv = vec2(p.x+.59*p.z,p.y-.83*p.z)*1.27;
              float grain = texture2D(finishGrain,grainUv).a;
              float flake = smoothstep(.68,.99,grain)*(1.-smoothstep(3.,10.,length(vViewPosition)));
              outgoingLight += (outgoingLight+.035)*(.19*flake*(1.-scar)*(1.-dust));
              #include <opaque_fragment>
            `);
        }
        if (shiny) {
          shader.uniforms.treeStrip = {value:this.trees};
          shader.uniforms.cover = this.cover;
          shader.uniforms.originZ = this.origin;
          shader.uniforms.paintWeather = this.weather;
          shader.uniforms.studio = this.studio;
          shader.fragmentShader = 'uniform sampler2D treeStrip; uniform float cover, originZ; uniform vec4 paintWeather; uniform bool studio;\n'+
            shader.fragmentShader.replace('#include <opaque_fragment>',paintReflections+'\n#include <opaque_fragment>');
        }
      };
    });
  }

  sync(damage: Damage): void {
    const scale = (v: number) => Math.min(1,Math.sqrt(v / 75));
    this.wear.set(scale(damage.front),scale(damage.rear),scale(damage.left),scale(damage.right));
    this.cracked = damage.front >= 22;
    this.windshield.material.opacity = Math.min(0.8, damage.front / 90);
  }
}

function damageTexture(glass: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 384;
  const ctx = canvas.getContext('2d')!;
  const rng = new SeededRandom(31);
  if (glass) {
    const cx = 308, cy = 154;
    const spokes = Array.from({length:19},(_,i) => (i+rng.range(-0.3,0.3))*Math.PI*2/19);
    ctx.lineCap = 'round';
    for (const a of spokes) {
      let x = cx, y = cy;
      const steps = rng.range(7,19);
      const bend = rng.range(-0.019,0.019);
      for (let j=0;j<steps;j++) {
        const angle = a+rng.range(-0.24,0.24)+bend*j;
        const nx = x+Math.cos(angle)*rng.range(9,23);
        const ny = y+Math.sin(angle)*rng.range(7,15);
        ctx.beginPath();
        ctx.moveTo(x,y);
        ctx.lineTo(nx,ny);
        ctx.strokeStyle = j%3 ? '#eaf7fbc2' : '#74909da6';
        ctx.lineWidth = 2.33-j/10;
        ctx.stroke();
        if (j>1 && rng.next()<0.3) {
          ctx.beginPath();
          ctx.moveTo(nx,ny);
          ctx.lineTo(nx+Math.cos(angle+0.61)*23,ny+Math.sin(angle+0.61)*19);
          ctx.lineWidth = 0.9;
          ctx.stroke();
        }
        x = nx;
        y = ny;
      }
    }
    for (let i=0;i<7;i++) {
      const radius = (i+1)*10;
      ctx.lineWidth = rng.range(0.6,1.6);
      ctx.strokeStyle = '#e5f4f9b0';
      for (const a of spokes) {
        if (rng.next()>1-i/9) continue;
        ctx.beginPath();
        ctx.moveTo(cx+Math.cos(a)*radius,cy+Math.sin(a)*radius*0.74);
        ctx.lineTo(cx+Math.cos(a+0.39)*(radius+3),cy+Math.sin(a+0.39)*radius*0.75);
        ctx.stroke();
      }
    }
  } else {
    for (let i=0;i<14;i++) {
      const x = rng.range(72,610), y = rng.range(90,306);
      const slope = rng.range(-0.22,0.12);
      for (let j=0;j<19;j++) {
        const u = x+rng.range(-28,30), v = y+rng.range(-12,14);
        const length = rng.range(4,83);
        ctx.strokeStyle = rng.pick(['#a5adb196','#1d2325ba','#5559588e','#24272bef'])!;
        ctx.lineWidth = rng.range(0.45,2.2);
        ctx.beginPath();
        ctx.moveTo(u,v);
        ctx.lineTo(u+length*0.41,v+length*slope*0.46+rng.range(-1,1));
        ctx.lineTo(u+length,v+length*slope);
        ctx.stroke();
      }
      for (let j=0;j<102;j++) {
        ctx.fillStyle = j%3 ? '#282c30b9' : '#99a0a485';
        ctx.fillRect(x+rng.range(-16,56),y+rng.range(-13,13),rng.range(0.7,5),rng.range(0.5,2));
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
