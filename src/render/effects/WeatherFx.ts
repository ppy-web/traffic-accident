import * as THREE from 'three';
import { SeededRandom } from '../../core/rng/SeededRandom';
import { StaticBatch } from '../views/StaticBatch';
import type { CarView } from '../views/CarView';
import type { RoadContacts } from '../views/TrafficView';

const density = { Q0: 0, Q1: 450, Q2: 1050, Q3: 1700 };
const puffsPerWheel = { Q0:0, Q1:2, Q2:4, Q3:6 };
const sweep = 1.31;
const cycle = Math.PI * 2;

/** 粒子以固定采样点和绝对里程定位。只有一次线段绘制，低档减少 drawRange。 */
function rainfall() {
  const rng = new SeededRandom(2117);
  const vertices = new Float32Array(6 * density.Q3);
  for (let i = 0; i < vertices.length; i += 6) {
    const x = rng.range(-12, 12), y = rng.range(0, 10), z = rng.range(0, 35);
    vertices.set([x, y, z, x, y, z], i);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
  const drops = new THREE.LineSegments(geo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { offset: { value: new THREE.Vector4() } },
    vertexShader: `
      uniform vec4 offset;
      varying float strength;
      void main(){
        float tip = float(gl_VertexID % 2);
        vec3 p = position;
        p.z = mod(p.z + offset.x, 35.) - 26.;
        p.y = mod(p.y - offset.y, 10.);
        p.x += (p.y - 5.) * .08;
        p += tip * vec3(.018, .25, -offset.z);
        vec4 eye = modelViewMatrix * vec4(p,1.);
        strength = offset.w * (.14 + .86*tip) * smoothstep(1.5,4.,-eye.z) * smoothstep(0.,1.,p.y);
        gl_Position = projectionMatrix * eye;
      }`,
    fragmentShader: `
      varying float strength;
      void main(){gl_FragColor=vec4(.54,.76,1.,strength);}`,
  }));
  drops.frustumCulled = false;
  return drops;
}
/** 雨珠在倾斜玻璃上的位置和两支雨刮经过它的相位都是常量。
 *  启动时烘进同一批小片，仅对水珠覆盖的像素着色，回放直接从时间计算干湿。 */
function wetGlass() {
  const rng = new SeededRandom(413);
  const beads: number[] = [], phases: number[] = [];
  const crossing = (x: number, y: number) => {
    const r = Math.hypot(x,y), angle = Math.atan2(y,-x);
    if (r<.10 || r>.65 || angle<.06 || angle>.06+sweep) return -1;
    return Math.acos(1-2*(angle-.06)/sweep)/cycle;
  };
  for (let i=-42;i<42;i++) for (let j=0;j<35;j++) {
    const seed = rng.next();
    if (seed>.55) continue;
    const x = (i+rng.range(.26,.74))/54, y = (j+rng.range(.26,.74))/48;
    beads.push(x,y,rng.range(.07,.26),seed);
    phases.push(crossing(x+.03,y),crossing(x-.655,y));
  }
  const quad = new THREE.PlaneGeometry(1,1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.setIndex(quad.index);
  geo.setAttribute('position',quad.getAttribute('position'));
  geo.setAttribute('bead',new THREE.InstancedBufferAttribute(new Float32Array(beads),4));
  geo.setAttribute('crossing',new THREE.InstancedBufferAttribute(new Float32Array(phases),2));
  geo.instanceCount = beads.length/4;
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0,.365,0),.87);
  return new THREE.Mesh(geo,new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,
    uniforms:{motion:{value:new THREE.Vector3()}},
    vertexShader:`
      attribute vec4 bead;
      attribute vec2 crossing;
      uniform vec3 motion;
      varying vec3 drop;
      float age(float t) {
        return t<0. ? 1. : smoothstep(.01,.29,min(fract(motion.x-t),fract(motion.x+t)));
      }
      void main() {
        float wet = min(age(crossing.x),age(crossing.y));
        drop = vec3(position.xy*2.,motion.y*wet);
        vec2 xy = bead.xy + drop.xy*bead.z/vec2(54.,48.);
        gl_Position = bead.w>motion.z || wet==0. ? vec4(2.,2.,2.,1.) :
          projectionMatrix*modelViewMatrix*vec4(xy,0.,1.);
      }`,
    fragmentShader:`
      varying vec3 drop;
      void main() {
        float r = length(drop.xy);
        float glint = smoothstep(.5,.88,r)*(.56+.44*sign(drop.y));
        vec3 tint = mix(vec3(.013,.064,.16),vec3(.73,.91,1.),glint);
        gl_FragColor = vec4(tint,drop.z*(1.-smoothstep(.84,1.,r)));
      }`,
  }));
}

function wiper() {
  const b = new StaticBatch();
  b.beam(0x2c3540, [0, 0, 0], [-.36, .017, 0], .013);
  b.box(0x0d151f, -.372, 0, 0, .55, .013, .014);
  b.box(0x66778b, -.372, .007, 0, .49, .003, .012);
  return b.mesh(new THREE.MeshBasicMaterial({ vertexColors: true }));
}

/** 一批面向相机的软粒子，矩阵存中心和尺寸。实例 Alpha 存入独立属性以便插值淡出。 */
function tireSpray() {
  const capacity = 64*2*puffsPerWheel.Q3;
  const geometry = new THREE.PlaneGeometry(1,1);
  geometry.setAttribute('mist',new THREE.InstancedBufferAttribute(new Float32Array(capacity),1)
    .setUsage(THREE.DynamicDrawUsage));
  const mesh = new THREE.InstancedMesh(geometry,new THREE.ShaderMaterial({
    transparent:true, depthWrite:false,
    vertexShader:`
      attribute float mist;
      varying vec3 veil;
      void main() {
        vec4 center = modelViewMatrix * instanceMatrix[3];
        center.xy += position.xy*vec2(instanceMatrix[0].x,instanceMatrix[1].y);
        veil = vec3(uv*2.-1.,mist*smoothstep(.45,1.7,-center.z));
        gl_Position = projectionMatrix*center;
      }`,
    fragmentShader:`
      varying vec3 veil;
      void main() {
        float fog = max(0.,1.-dot(veil.xy,veil.xy));
        gl_FragColor = vec4(.66,.75,.83,fog*fog*veil.z);
      }`,
  }),capacity);
  mesh.name = 'TireSpray';
  mesh.layers.set(3);
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.visible = false;
  return mesh;
}

export class WeatherFx {
  readonly rain = rainfall();
  readonly spray = tireSpray();
  private readonly matrix = new THREE.Matrix4();
  readonly windshield = new THREE.Group();
  private readonly glass = wetGlass();
  private readonly blades = [wiper(), wiper()];

  constructor() {
    this.blades[0]!.position.set(-.03, 0, .006);
    this.blades[1]!.position.set(.655, 0, .006);
    this.windshield.add(this.glass, ...this.blades);
    this.windshield.rotation.x = .49;
    this.glass.renderOrder = 3;
  }

  /** 使用记录的仿真时刻和车号求粒龄，拖动回放时无需维护或重建历史粒子池。 */
  updateSpray(contacts: RoadContacts,time: number,rain: number,tier: keyof typeof density,reduced: boolean): void {
    const mesh = this.spray;
    const n = puffsPerWheel[tier];
    mesh.count = 0;
    mesh.visible = false;
    if (reduced || !n || rain<=.01) return;
    const mist = mesh.geometry.getAttribute('mist');
    for (let i=0;i<contacts.count;i++) {
      const c = contacts.items[i]!;
      if (c.speed<=50 || c.shelter>=1) continue;
      const speed = THREE.MathUtils.smoothstep(c.speed,50,126);
      const strength = (.69+.39*speed)*rain*c.fade*(1-c.shelter)*Math.min(1,(c.speed-50)*.1)/n;
      for (const sign of [-1,1]) {
        for (let j=0;j<n;j++) {
          const seed = c.id*.731+sign*.16+j/n;
          const age = THREE.MathUtils.euclideanModulo(time*2.55+seed,1);
          const spread = age*(.58+.67*speed);
          const x = sign*(c.wheelX+spread*(.26+.19*Math.sin(seed*127)));
          const z = c.wheelZ+.22+age*(2.8+speed*2.7);
          const h = .24+spread*(.65+.23*Math.sin(seed*53));
          this.matrix.makeScale(.36+1.24*spread,h,1).setPosition(
            c.x+c.cos*x+c.sin*z,.04+h*.43,c.z-c.sin*x+c.cos*z);
          mist.setX(mesh.count,strength*Math.min(1,age*8)*(1-age*age));
          mesh.setMatrixAt(mesh.count++,this.matrix);
        }
      }
    }
    if (mesh.count>0) {
      mesh.visible = true;
      mesh.instanceMatrix.needsUpdate = true;
      mist.needsUpdate = true;
    }
  }

  update(car: CarView, inside: boolean, s: number, t: number, speed: number,
    amount: number, tier: keyof typeof density, reduced: boolean): void {
    this.rain.visible = amount > .01 && tier !== 'Q0';
    this.windshield.visible = inside && amount > .01;
    if (this.rain.visible) {
      this.rain.position.copy(car.root.position);
      this.rain.position.y = 0;
      this.rain.geometry.setDrawRange(0, 2 * Math.round(density[tier] * (reduced ? .25 : 1)));
      this.rain.material.uniforms.offset!.value.set(s % 35, t * (reduced ? 5 : 14) % 10,
        Math.min(1.05, speed / 210), amount * (reduced ? .10 : .24));
    }
    if (!this.windshield.visible) return;
    const eye = car.cockpitEye ?? car.spec.cockpitCameraOffset;
    this.windshield.position.set(0, eye.y - (car.cockpitEye ? .21 : .3), eye.z - 1.17);
    const phase = reduced ? 0 : t * 1.13 % 1;
    const angle = .06 + sweep * (.5 - .5 * Math.cos(phase * cycle));
    for (const blade of this.blades) blade.rotation.z = -angle;
    this.glass.visible = tier !== 'Q0';
    this.glass.material.uniforms.motion!.value.set(phase, amount * (reduced ? .18 : .46),
      reduced ? .16 : tier === 'Q1' ? .32 : .55);
  }
}
