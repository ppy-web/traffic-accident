import * as THREE from 'three';
import { SeededRandom } from '../../core/rng/SeededRandom';
import { StaticBatch } from '../views/StaticBatch';
import type { CarView } from '../views/CarView';

const density = { Q0: 0, Q1: 450, Q2: 1050, Q3: 1700 };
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

/** 与雨刮同一块倾斜风挡。根据极角算出刮片上一次扫过水珠的时刻，跳转无需历史纹理。 */
function wetGlass() {
  return new THREE.Mesh(new THREE.PlaneGeometry(1.55, .73).translate(0, .365, 0),
    new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { motion: { value: new THREE.Vector3() } },
      vertexShader: `
        varying vec2 glass;
        void main(){glass=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `
        uniform vec3 motion;
        varying vec2 glass;
        float hash(vec2 p){return fract(sin(dot(p,vec2(71.3,139.1)))*5018.1);}
        float age(vec2 p){
          float r=length(p);
          float a=atan(p.y,-p.x);
          if(r<.10 || r>.65 || a>.06+${sweep})return 1.;
          float t=acos(clamp(1.-2.*(a-.06)/${sweep},-1.,1.))/6.283185;
          return smoothstep(.01,.29,min(fract(motion.x-t),fract(motion.x+t)));
        }
        void main(){
          vec2 sz=vec2(54.,48.);
          vec2 cell=floor(glass*sz);
          float seed=hash(cell);
          if(seed > motion.z)discard;
          vec2 center=(cell+.24+.52*vec2(hash(cell+.5),hash(cell-5.)))/sz;
          vec2 d=(glass-center)*sz;
          float r=length(d)/(.07+.21*hash(cell+25.));
          if(r>=1.)discard;
          float trail=min(age(center-vec2(-.03,0.)),age(center-vec2(.655,0.)));
          float glint=smoothstep(.5,.88,r)*(.56+.44*sign(d.y));
          vec3 tint=mix(vec3(.013,.064,.16),vec3(.73,.91,1.),glint);
          gl_FragColor=vec4(tint,motion.y*trail*(1.-smoothstep(.84,1.,r)));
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

export class WeatherFx {
  readonly rain = rainfall();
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
