import * as THREE from 'three';
import { paintReflections } from './PaintReflections';
import { SeededRandom } from '../../core/rng/SeededRandom';
import { ARCADE_DAMAGE_LIMIT, damageLoad, type Damage } from '../../core/model';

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

/** 分区压溃、漆面撕裂与玻璃裂纹。几何和纹理都在未变形的车身坐标上求值。 */
export class BodyDamage {
  readonly cover = {value:0};
  readonly origin = {value:0};
  readonly weather = {value:new THREE.Vector4()};
  readonly studio = {value:false};
  readonly finish = {value: new THREE.Color(-1, -1, -1)};
  readonly accentFinish = {value: new THREE.Color(-1, -1, -1)};
  readonly previous = {value: new THREE.Color(-1, -1, -1)};
  readonly previousAccent = {value: new THREE.Color(-1, -1, -1)};
  readonly blend = {value: 1};
  private readonly grime = {value: 0};
  private readonly mud = mudTexture();
  private readonly bodyScale = new THREE.Vector3(1, 1, 1);
  private readonly wear = new THREE.Vector4(0,0,0,0);
  private readonly wreck = new THREE.Vector2(); // 结构损伤、随车速抖动的松动量
  private readonly marks = damageTexture(false);
  private readonly cracks = damageTexture(true);
  private readonly windshield = new THREE.Mesh(new THREE.PlaneGeometry(0.66,0.43),
    new THREE.MeshBasicMaterial({ transparent: true, map: this.cracks, depthWrite: false }));
  private readonly edgeCrack = new THREE.Mesh(this.windshield.geometry,this.windshield.material.clone());
  private cracked = false;

  constructor(root: THREE.Group,private readonly trees?: THREE.Texture) {
    this.windshield.visible = false;
    this.windshield.add(this.edgeCrack);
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
      const key = 'body-wear-v6-'+Number(shiny)+'-'+Number(paint)+'-'+Number(tintable)+'-'+Number(tintAll)+'-'+Number(shadedPaint);
      mat.customProgramCacheKey = () => key;
      mat.onBeforeCompile = shader => {
        shader.uniforms.wear = { value: this.wear };
        shader.uniforms.wreck = { value: this.wreck };
        if (tintable) {
          shader.uniforms.garagePaint = accentTintable ? this.accentFinish : this.finish;
          shader.uniforms.oldPaint = accentTintable ? this.previousAccent : this.previous;
          shader.uniforms.paintBlend = this.blend;
        }
        shader.uniforms.grime = this.grime;
        shader.uniforms.mud = {value:this.mud};
        shader.uniforms.bodyScale = {value:this.bodyScale};
        shader.uniforms.toCar = { value: toCar };
        shader.uniforms.fromCar = { value: fromCar };
        shader.uniforms.scars = { value: glass ? this.cracks : this.marks };
        shader.uniforms.isWindow = { value: Number(glass) };
        shader.uniforms.groundOffset = { value:ground };
        shader.vertexShader = `
          uniform vec4 wear;
          uniform vec2 wreck;
          uniform mat4 toCar;
          uniform mat3 fromCar;
          uniform vec3 bodyScale;
          varying vec3 bodyPoint;
        ` + shader.vertexShader.replace('#include <begin_vertex>', `
          #include <begin_vertex>
          bodyPoint = (toCar * vec4(position,1.)).xyz * bodyScale;
          if (any(greaterThan(wear,vec4(0.)))) {
          vec3 p = bodyPoint;
          float endWear = p.z < 0. ? wear.x : wear.y;
          float sideWear = p.x < 0. ? wear.z : wear.w;
          float az = abs(p.z), ax = abs(p.x);
          float end = smoothstep(.96,2.26,az)*endWear;
          float flank = smoothstep(.46,.92,ax)*(1.-smoothstep(.87,1.99,az))*sideWear;
          float crease = sin(17.*az+3.2*p.x+2.*p.y);
          float buckle = .88+.13*crease+.09*cos(13.*p.x+9.*p.y);
          float deck = smoothstep(.02,.31,p.y)*(1.-smoothstep(.65,1.25,p.y));
          float sill = 1.-smoothstep(-.24,.12,p.y);
          float fold = smoothstep(1.04,1.68,az)*(1.-smoothstep(1.8,2.24,az));
          float crushed = endWear*endWear*(.25+.75*wreck.x);
          // 车头向内溃缩，机盖沿两道斜折线隆起，下沿扯开下垂。车尾同向收短。
          vec3 dent = vec3(0.);
          dent.z = -sign(p.z)*end*(.135+.18*endWear+.265*wreck.x)*buckle;
          dent.y = fold*deck*crushed*(.24+.16*crease+.06*sin(9.*p.x))*(1.-.53*ax);
          dent.y -= end*sill*(.052+.105*wreck.x)*(.87+.28*sin(8.*p.x));
          dent.y += wreck.y*endWear*(deck*fold-sill*end);
          dent.x = end*crushed*(.076*sin(5.*p.y+az)+.044*p.x);
          // 在门板中部形成横向凹陷，避免把轮心和驾驶员一起推向车内。
          float waist = 1.-smoothstep(.18,.85,abs(p.y-.07));
          dent.x -= sign(p.x)*flank*waist*(.095+.102*sideWear+.145*wreck.x)
                    *(.87+.19*cos(12.*p.y+2.*p.z)+.08*crease);
          dent.y += flank*(wreck.x*.079*sin(6.*p.z)-sill*.06);
          transformed += fromCar * (dent/bodyScale);
          }
        `);
        shader.fragmentShader = `
          uniform vec4 wear;
          uniform vec2 wreck;
          uniform vec3 garagePaint;
          uniform vec3 oldPaint;
          uniform float paintBlend, grime;
          uniform sampler2D mud;
          uniform sampler2D scars;
          uniform float isWindow, groundOffset;
          varying vec3 bodyPoint;
        ` + shader.fragmentShader.replace('#include <color_fragment>', `
          ${tintable ? `
          float coatMix = smoothstep(.0,.32,paintBlend*1.32 - .5 + .13*bodyPoint.z);
          ` : ''}
          ${shadedPaint ? `
          diffuseColor.rgb = mix(oldPaint.r < 0. ? diffuseColor.rgb : oldPaint,
                                 garagePaint.r < 0. ? diffuseColor.rgb : garagePaint, coatMix);
          ` : ''}
          #include <color_fragment>
          ${tintable && !shadedPaint ? `
          if (garagePaint.r >= 0. || (paintBlend < 1. && oldPaint.r >= 0.)) {
            ${!tintAll ? `
            #if defined(USE_COLOR) || defined(USE_COLOR_ALPHA)
              vec3 base = vColor.rgb;
              bool blue = base.b > .3 && base.r < .08 && base.g < .4;
              bool yellow = base.r > .55 && base.g > .12 && base.b < .13;
              if (blue || yellow)
            #endif
            ` : ''}
            diffuseColor.rgb = mix(oldPaint.r < 0. ? diffuseColor.rgb : oldPaint,
                                   garagePaint.r < 0. ? diffuseColor.rgb : garagePaint, coatMix);
          }` : ''}
          vec3 p = bodyPoint;
          float dust = 0.;
          if (grime > 0.) {
            float h = p.y + groundOffset;
            vec2 roadUV = vec2(.54*p.z + .48*p.x, .98*h + .053*p.z + .12*p.x);
            vec3 splash = texture2D(mud,roadUV).rgb;
            float arch = 1.-smoothstep(.18,.85,abs(abs(p.z)-1.36));
            float band = 1.-smoothstep(.06,.48+grime*.42+arch*.29,h-.28*splash.r);
            float dirt = (.075+band*.49+.25*arch*band)*grime;
            float flecks = smoothstep(.04,.73,splash.g)*(.045+.72*band+.20*arch);
            dust = (1.-isWindow)*clamp(dirt*(.46+.97*splash.r)+flecks*sqrt(grime),0.,.95);
            vec3 earth = mix(vec3(.067,.038,.021),vec3(.34,.233,.167),splash.b);
            diffuseColor.rgb = mix(diffuseColor.rgb,earth,dust);
          }
          float amount = 0., scar = 0., exposed = 0.;
          if (any(greaterThan(wear,vec4(0.)))) {
          float endWear = p.z < 0. ? wear.x : wear.y;
          float sideWear = p.x < 0. ? wear.z : wear.w;
          float onEnd = smoothstep(1.03 - isWindow*.91,1.88 - isWindow*1.1,abs(p.z))*endWear;
          float onSide = smoothstep(.48,.85,abs(p.x))*(1.-smoothstep(.9,1.93,abs(p.z)))*sideWear;
          amount = min(1.,max(onEnd,onSide));
          float horizontal = onEnd > onSide ? p.x : p.z;
          vec2 uvMark = vec2(horizontal*.41+.50,p.y*.85+.57);
          uvMark.y = mix(uvMark.y,p.y*.88+.13*abs(p.z)+.06,isWindow);
          vec4 mark = texture2D(scars,uvMark);
          mark.a *= 1.-smoothstep(.43,.50,max(abs(uvMark.x-.5),abs(uvMark.y-.5)));
          scar = mark.a*smoothstep(0.,.56,amount);
          float failure = smoothstep(.32,.96,amount+.19*wreck.x)*smoothstep(.01,.24,amount);
          vec2 slip = vec2(horizontal*.72+p.y*.19,p.y*2.15+horizontal*.13+.42*p.z);
          vec4 tear = texture2D(scars,fract(slip+.47));
          float chip = texture2D(mud,slip*.79).r;
          float strip = (1.-isWindow)*smoothstep(.035,.20,abs(sin(18.*slip.y+4.*chip)));
          exposed = failure*(1.-isWindow)*smoothstep(.30,.54,chip+.22*tear.a+.085*(1.-strip));
          scar = max(scar,tear.a*failure*(.32+.55*wreck.x));
          diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.025,.029,.034),amount*(.27+.27*wreck.x));
          diffuseColor.rgb = mix(diffuseColor.rgb,mix(vec3(.062,.067,.073),vec3(.45,.46,.47),
            smoothstep(.38,.43,chip)),exposed);
          diffuseColor.rgb = mix(diffuseColor.rgb,mix(mark.rgb,tear.rgb,step(mark.a,tear.a*failure)),scar);
          diffuseColor.a = max(diffuseColor.a,isWindow*scar);
          }
        `).replace('#include <roughnessmap_fragment>',`
          #include <roughnessmap_fragment>
          float soil = max(scar*.87,dust);
          float finishLoss = max(soil,exposed);
          roughnessFactor = mix(roughnessFactor,.54,exposed);
          roughnessFactor = mix(roughnessFactor,.92,soil);
        `).replace('#include <metalnessmap_fragment>',`
          #include <metalnessmap_fragment>
          ${paint ? `
          // 在光照前改变底漆的粗糙度和金属度。局部坐标和 mip 过滤让近景颗粒随车移动。
          vec2 grainUv = vec2(p.x+.59*p.z,p.y-.83*p.z)*3.8;
          float grain = texture2D(finishGrain,grainUv).a;
          float detail = (1.-smoothstep(1.5,5.,length(vViewPosition)))*(1.-finishLoss);
          float flake = smoothstep(.64,.98,grain)*detail;
          roughnessFactor = max(.08,roughnessFactor+.05*(.5-grain)*detail-.045*flake);
          metalnessFactor = mix(metalnessFactor,.83,.16*flake);
          metalnessFactor = mix(metalnessFactor,.9,exposed);
          ` : ''}
          metalnessFactor *= 1.-soil;
        `).replace('#include <normal_fragment_maps>',`
          #include <normal_fragment_maps>
          // 使用变形后三角面的朝向带出锐利折光，轻伤处保留原来的平滑法线。
          vec3 facets = cross(dFdx(vViewPosition),dFdy(vViewPosition));
          facets *= inversesqrt(max(dot(facets,facets),1.e-18));
          normal = normalize(mix(normal,facets*sign(dot(normal,facets)),
            smoothstep(.22,.87,amount)*(.24+.52*wreck.x)));
          if (isWindow > .5) {
            float grazing = 1.-saturate(dot(normal,normalize(vViewPosition)));
            diffuseColor.a = mix(diffuseColor.a,1.,grazing*grazing*grazing);
          }
        `).replace('#include <clearcoat_normal_fragment_begin>',`
          #include <clearcoat_normal_fragment_begin>
          #ifdef USE_CLEARCOAT
            clearcoatNormal = normal;
          #endif
        `).replace('#include <lights_physical_fragment>',`
          #include <lights_physical_fragment>
          #ifdef USE_CLEARCOAT
            material.clearcoat *= 1.-finishLoss;
            material.clearcoatRoughness = mix(material.clearcoatRoughness,.82,finishLoss);
          #endif
        `).replace('#include <emissivemap_fragment>',`
          #include <emissivemap_fragment>
          totalEmissiveRadiance *= 1.-smoothstep(.48,.92,amount)*(.65+.35*wreck.x);
        `);
        if (paint) {
          shader.uniforms.finishGrain = {value:surfaceGrain()};
          shader.fragmentShader = 'uniform sampler2D finishGrain;\n'+shader.fragmentShader;
        }
        if (shiny) {
          shader.uniforms.treeStrip = {value:this.trees};
          shader.uniforms.cover = this.cover;
          shader.uniforms.originZ = this.origin;
          shader.uniforms.paintWeather = this.weather;
          shader.uniforms.studio = this.studio;
          shader.fragmentShader = 'uniform sampler2D treeStrip; uniform float cover, originZ; uniform vec4 paintWeather; uniform bool studio; uniform vec3 bodyScale;\n'+
            shader.fragmentShader.replace('#include <opaque_fragment>',paintReflections+'\n#include <opaque_fragment>');
        }
      };
    });
  }

  sync(damage: Damage, dirt = 0, trip = damage, size = {width:1.8,length:4.4}, flutter = 0): void {
    this.grime.value = THREE.MathUtils.clamp(dirt / 100, 0, 1);
    this.bodyScale.set(1.8/size.width, 1, 4.4/size.length);
    const load = damageLoad(damage);
    const strain = .32*THREE.MathUtils.smoothstep(load,52,108)
      + .68*THREE.MathUtils.smoothstep(load,100,ARCADE_DAMAGE_LIMIT);
    this.wreck.set(strain, .047*strain*flutter);
    const scale = (v:number) => Math.min(1.12, Math.sqrt(Math.max(0,v)/93)*(.95+.22*strain));
    this.wear.set(scale(damage.front),scale(damage.rear),scale(damage.left),scale(damage.right));
    // 外观允许跨局，驾驶位遮挡只读取这一程。在受力一侧延伸裂纹，中央留出视线。
    const extra = THREE.MathUtils.smoothstep(damageLoad(trip),86,ARCADE_DAMAGE_LIMIT);
    const side = trip.left>=trip.right ? -1 : 1;
    this.cracked = trip.front>=22 || extra>0;
    this.windshield.material.opacity = Math.min(.78,trip.front/92);
    this.edgeCrack.visible = extra>0;
    if (this.edgeCrack.visible) {
      this.edgeCrack.position.set(side*.415,.07,.003);
      this.edgeCrack.rotation.z = side*1.91;
      this.edgeCrack.scale.setScalar(.62+.66*extra);
      this.edgeCrack.material.opacity = .72*Math.sqrt(extra);
    }
  }
}

/** 循环泥点。R 大片尘土，G 轮胎甩出的水滴，B 干湿色差，共一次采样。 */
function mudTexture(): THREE.DataTexture {
  const n = 256, data = new Uint8Array(n*n*4);
  const rng = new SeededRandom(471);
  for (let i=0;i<data.length;i+=4) {
    data[i] = rng.range(12,83);
    data[i+2] = rng.range(28,190);
    data[i+3] = 255;
  }
  for (let k=0;k<2200;k++) {
    const stain = k<120;
    const x = rng.range(0,n), y = rng.range(0,n);
    const r = stain ? rng.range(4,21) : .42 + rng.next()**6*2.8;
    const shade = rng.range(20,225);
    for (let j=Math.floor(-r*2);j<=r*2;j++) for (let i=Math.floor(-r*2);i<=r*2;i++) {
      const d = ((i+.48*j)**2 + .58*j*j)/(r*r);
      if (d>1) continue;
      const at = 4*((Math.floor(y+j+n)%n)*n+Math.floor(x+i+n)%n);
      if (stain) data[at] = Math.min(255,data[at]! + (1-d)*56);
      else data[at+1] = Math.max(data[at+1]!,255*Math.min(1,(1-d)*2));
      data[at+2] = (data[at+2]!+shade)*.5;
    }
  }
  const map = new THREE.DataTexture(data,n,n);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = map.needsUpdate = true;
  return map;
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
