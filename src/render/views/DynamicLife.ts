import * as THREE from 'three';
import { themeAt } from './ScenicRoute';
import { segmentAt } from '../../core/world/RouteScript';
import type { Weather } from '../../core/world/WeatherTimeline';
import { StaticBatch } from './StaticBatch';
import { applyRoadCurveToMaterial } from '../effects/RoadCurveShader';

const SPEED = 300 / 3.6;
const INTERVAL = 75 * SPEED;
const matrix = new THREE.Matrix4();

/** 最近的一班车。每班有独立的发车相位，换班点在雾距之外。 */
export function trainAt(time: number, s: number): number {
  const start = 560 - time * SPEED;
  const index = Math.round((s-start)/INTERVAL);
  return start + index*INTERVAL + Math.sin(index*37.19)*160;
}

function carriage() {
  const batch = new StaticBatch();
  batch.box(0xe6edf1,0,0,0,3.24,3.34,25);
  batch.box(0xba2c28,0,-.49,0,3.26,.2,25);
  batch.box(0x243542,0,.34,0,3.28,.85,24.7);
  batch.box(0x38434b,0,-1.73,0,2.6,.43,23.8);
  batch.box(0x4e585e,0,0,12.58,2.85,2.96,.35);
  for (let i=-5;i<=5;i++) batch.box(0xabb7be,0,.34,i*2.2,3.3,.88,.11);
  return new THREE.InstancedMesh(batch.geometry(),applyRoadCurveToMaterial(new THREE.MeshLambertMaterial({vertexColors:true})),8);
}

function turbines(time: THREE.IUniform<number>) {
  const batch = new StaticBatch();
  batch.add(new THREE.CylinderGeometry(.54,1.27,61,8),0xe9edf2,0,-30.5,-2);
  batch.box(0xe1e7e9,0,0,-1.8,2.4,2.1,5);
  for (let i=0;i<3;i++) {
    const a = i*Math.PI*2/3;
    batch.beam(0xfafafa,[0,0,1],[Math.cos(a)*23,Math.sin(a)*23,1],.91,.23);
    batch.beam(0xc94b3e,[Math.cos(a)*23,Math.sin(a)*23,1],[Math.cos(a)*24,Math.sin(a)*24,1],.72,.2);
  }
  const mat = new THREE.MeshLambertMaterial({vertexColors:true});
  mat.customProgramCacheKey = () => 'rotor-v1';
  mat.onBeforeCompile = shader => {
    shader.uniforms.uTime = time;
    shader.vertexShader = 'uniform float uTime;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      if(position.z>.75) {
        float a = uTime*.68 + instanceMatrix[3].x;
        transformed.xy = mat2(cos(a),sin(a),-sin(a),cos(a))*position.xy;
      }`);
  };
  return new THREE.InstancedMesh(batch.geometry(),applyRoadCurveToMaterial(mat),12);
}

function flock(time: THREE.IUniform<number>) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute([0,0,-.55,-1,.15,.35,0,0,.25,0,0,-.55,0,0,.25,1,.15,.35],3));
  const mat = new THREE.MeshBasicMaterial({ color:0x27313a, side:THREE.DoubleSide });
  mat.customProgramCacheKey = () => 'flock-v1';
  mat.onBeforeCompile = shader => {
    shader.uniforms.uTime = time;
    shader.vertexShader = 'uniform float uTime;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      float a = uTime + float(gl_InstanceID)*.83;
      transformed.y += sin(a*7.)*.55*abs(position.x)+sin(a)*1.1;
      transformed.x += sin(.43*a)*2.;
    `);
  };
  const birds = new THREE.InstancedMesh(geo,mat,24);
  for (let i=0;i<24;i++) birds.setMatrixAt(i,matrix.makeTranslation((i-12)*3.2,Math.sin(i*4),Math.abs(i-12)*2.6+Math.sin(i)*4));
  return birds;
}

function cityLights(time: THREE.IUniform<number>) {
  const geo = new THREE.PlaneGeometry(1,1);
  const mat = new THREE.MeshBasicMaterial({transparent:true,depthWrite:false,toneMapped:false,side:THREE.DoubleSide});
  mat.customProgramCacheKey = () => 'city-beacons-v1';
  mat.onBeforeCompile = shader => {
    shader.uniforms.uTime = time;
    shader.vertexShader = 'varying vec3 vStrip;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      vStrip = vec3(uv, length(instanceMatrix[0].xyz));`);
    shader.fragmentShader = 'uniform float uTime; varying vec3 vStrip;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
      if (vStrip.z < 10.) {
        float r = length(vStrip.xy-.5);
        diffuseColor = vec4(1., .09, .03, (1.-smoothstep(.03,.48,r)) * smoothstep(.15,.65,cos(uTime*4.18879)));
      } else {
        float side = step(.5,vStrip.y);
        float v = abs(fract(vStrip.y*2.)-.5);
        float phase = fract(vStrip.x*12.+mix(-1.,1.,side)*uTime*1.35);
        diffuseColor = vec4(mix(vec3(1.,.12,.04),vec3(1.,.94,.75),side),
          (1.-smoothstep(.05,.46,v)) * smoothstep(.22,.88,phase));
      }`);
  };
  return new THREE.InstancedMesh(geo,applyRoadCurveToMaterial(mat),36);
}

/** 所有动画来自回放时钟和绝对分段，不需要保存上一帧状态。 */
export class DynamicLife {
  readonly root = new THREE.Group();
  private readonly time = {value:0};
  private readonly train = carriage();
  private readonly turbines = turbines(this.time);
  private readonly birds = flock(this.time);
  private readonly lights = cityLights(this.time);
  private reducedMotion = false;
  private lowDetail = false;

  constructor() {
    this.root.name = 'DynamicLife';
    for (const m of [this.train,this.turbines,this.birds,this.lights]) {
      m.layers.set(3);
      m.frustumCulled = false;
      this.root.add(m);
    }
    for (let i=0;i<8;i++) this.train.setMatrixAt(i,matrix.makeTranslation(0,0,-i*25.4));
  }

  setReducedMotion(reduced: boolean): void { this.reducedMotion = reduced; }
  setLowDetail(low: boolean): void { this.lowDetail = low; }

  update(time: number, s: number, _playerZ: number, origin: number, weather: Weather, inTunnel: boolean): void {
    this.root.visible = !inTunnel;
    if (inTunnel) return;
    this.time.value = this.reducedMotion ? 0 : time;
    const head = trainAt(time,s);
    const currentTheme = themeAt(s);
    const railway = head > 150 && head < 17100 && currentTheme !== 'coast' && currentTheme !== 'desert';
    this.train.visible = !this.reducedMotion && railway && Math.abs(head-s)<740;
    this.train.position.set(-70,14,origin-head);
    this.birds.visible = !this.reducedMotion && !this.lowDetail && weather.night<.2;
    (this.birds.material as THREE.MeshBasicMaterial).color.setHex(currentTheme === 'coast' ? 0xfaf5eb : 0x323f4d);
    const center = Math.round((s-14*time)/1200)*1200 + 14*time;
    this.birds.position.set(currentTheme === 'coast' ? 48 + 18*Math.sin(time*.14) : 80*Math.sin(time*.14),
      (currentTheme === 'coast' ? 21 : 37) + Math.sin(time)*3, origin-center);

    this.turbines.count = this.lights.count = 0;
    const base = Math.floor(s/200);
    for (let i=base-3;i<=base+3;i++) {
      const seg = segmentAt(i);
      const z = origin - (i+.5)*200;
      if (seg.hasTunnel) continue;
      const theme = themeAt((i+.5)*200);
      if (theme === 'terraces') {
        const x = (i%2 ? -1 : 1)*(76+seg.variant*5);
        this.turbines.setMatrixAt(this.turbines.count++,matrix.makeTranslation(x,52+seg.variant,z+seg.variant*8));
      }
      if (weather.night > .25 && theme === 'city') {
        if (weather.rain>.1) this.lights.setMatrixAt(this.lights.count++,
          matrix.makeRotationY(Math.PI/2).scale(ribbonSize).setPosition(110,16.2,z));
      }
    }
    for (const mesh of [this.turbines,this.lights]) {
      mesh.visible = mesh.count>0;
      if (mesh.visible) mesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const mesh of [this.train,this.turbines,this.birds,this.lights]) {
      mesh.dispose();
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }
}
const ribbonSize = new THREE.Vector3(200,2.2,1);
