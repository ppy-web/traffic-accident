import * as THREE from 'three';
import type { TunnelTheme } from '../../core/world/RoadCurve';
import { bridgeClearanceAt } from '../views/Scenery';
import { themeAt } from '../views/ScenicRoute';
import { StaticBatch } from '../views/StaticBatch';
import {
  ROAD_CURVE_PARS_GLSL,
  ROAD_CURVE_UNIFORMS,
  sampleRoadCurveAtWorldZ,
  type RoadCurveSample,
} from './RoadCurveShader';
import type { RoadContacts } from '../views/TrafficView';
import type { RoadProjection } from '../views/Pavement';

const LAMP_HEIGHT = 8.3;
const UNDERPASS_HEIGHT = 6.3;

/** 贴着路面的双尾灯反射，局部 Y 由灯座向车后衰减。每辆车只更新两份实例数据。 */
function tailReflections() {
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2),
    new THREE.ShaderMaterial({
      transparent:true, depthWrite:false, blending:THREE.AdditiveBlending,
      vertexShader:`
        varying vec3 band;
        void main() {
          band = vec3(uv.x*2.-1.,1.-uv.y,instanceColor.r);
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position,1.);
        }`,
      fragmentShader:`
        varying vec3 band;
        void main() {
          float y = band.y;
          float r = abs(band.x)*(.72+.56*y);
          float glow = (1.-smoothstep(.0,1.,r))*.35+.65*(1.-smoothstep(.0,.48,r));
          float broken = .79+.12*sin(y*71.)+.09*sin(y*133.+band.x*4.);
          float energy = smoothstep(.0,.10,y)*(1.-smoothstep(.06,.99,y))*glow*broken;
          gl_FragColor = vec4(1.,.063,.021,energy*band.z);
        }`,
    }),128);
  mesh.setColorAt(0,new THREE.Color());
  mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.layers.set(3);
  mesh.frustumCulled = false;
  mesh.name = 'TailReflections';
  return mesh;
}

/** 高杆灯和隧道灯共用一个批次。将灯管两端投影到视平面，光雾随透视缩短。 */
function lampHalos() {
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1,1),
    new THREE.ShaderMaterial({
      transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
      vertexShader:`
        varying vec3 capsule, radiance;
        void main() {
          vec4 eye = modelViewMatrix*instanceMatrix[3];
          // 对角线分别存灯管沿道路横、纵向的半长及柔光半径。
          float r = instanceMatrix[1].y;
          vec3 axis = mat3(modelViewMatrix)*vec3(instanceMatrix[0].x,0.,instanceMatrix[2].z);
          vec2 d = axis.xy+axis.z*eye.xy/max(.1,-eye.z);
          float len = length(d);
          vec2 dir = len>.0001 ? d/len : vec2(1.,0.);
          vec2 o = (uv*2.-1.)*vec2(r+len,r);
          eye.xy += dir*o.x+vec2(-dir.y,dir.x)*o.y;
          capsule = vec3(o,len)/r;
          radiance = instanceColor*smoothstep(.6,3.,-eye.z)*(1.-smoothstep(110.,200.,-eye.z));
          gl_Position = projectionMatrix*eye;
        }`,
      fragmentShader:`
        varying vec3 capsule, radiance;
        void main() {
          vec2 p = vec2(max(0.,abs(capsule.x)-capsule.z),capsule.y);
          float r = dot(p,p);
          float soft = max(0.,1.-r);
          gl_FragColor = vec4(radiance,soft*soft*(.24+.76/(1.+r*36.)));
        }`,
    }),144);
  mesh.name = 'LampHalos';
  mesh.layers.set(3);
  mesh.frustumCulled = false;
  mesh.setColorAt(0,new THREE.Color());
  mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  return mesh;
}

/** 用地面光斑代替多盏实时点光源，开关夜景无需重编整场景的材质。 */
export class NightLights {
  readonly root = new THREE.Group();
  private readonly matrix = new THREE.Matrix4();
  private readonly intensity = new THREE.Color();
  private readonly curve: RoadCurveSample = { dx: 0, dy: 0, yaw: 0, pitch: 0, bank: 0 };
  private readonly tails = tailReflections();
  private readonly halos = lampHalos();
  private readonly lamps: THREE.InstancedMesh;
  private readonly pools: THREE.InstancedMesh;
  private readonly beam = new THREE.Mesh(new THREE.PlaneGeometry(20,56,4,16).rotateX(-Math.PI / 2),
    new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { ...ROAD_CURVE_UNIFORMS, amount: { value: 0 } },
      vertexShader: `
        ${ROAD_CURVE_PARS_GLSL}
        varying vec2 v;
        void main(){
          // 近端只保留光束中心两侧 3.2 m，裁掉的最大亮度不足 0.04/255，并随前方弯道自然转弯。
          float width = mix(.32,1.,min(1.,uv.y*2.));
          v = vec2((uv.x-.5)*width+.5,uv.y);
          vec4 wp = modelMatrix * vec4(position.x*width,position.yz,1.);
          wp.xyz = bendWorldPosition(wp.xyz);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: `
        varying vec2 v;
        uniform float amount;
        void main(){
          float d = v.y;
          float x = (abs(v.x-.5)*20. - .72 - 1.65*d) / (1.15 + 6.*d);
          float energy = exp(-1.75*x*x) * smoothstep(.0,.056,d) * (1.-smoothstep(.12,.97,d));
          gl_FragColor = vec4(.79,.88,1.,.235*energy*amount);
        }`,
    }));

  constructor() {
    const batch = new StaticBatch();
    batch.box(0x526078, 0, 3.83, 0, .11, 7.66, .11);
    for (const side of [-1, 1]) {
      batch.beam(0x6e7d94, [0,7.55,0], [side*2.4,LAMP_HEIGHT,0], .12);
      batch.box(0xffe4ad, side*2.72, LAMP_HEIGHT, 0, .86, .14, .32);
    }
    this.lamps = new THREE.InstancedMesh(batch.geometry(),
      new THREE.MeshBasicMaterial({ vertexColors:true,toneMapped:false,transparent:true }), 12);
    const pool = new THREE.ShaderMaterial({
      depthWrite: false, transparent: true, blending: THREE.AdditiveBlending,
      uniforms: { amount: { value: 0 } },
      vertexShader: `
        varying vec2 v;
        void main(){v=position.xz;gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);}`,
      fragmentShader: `
        varying vec2 v; uniform float amount;
        void main(){
          float falloff = max(0.,1.-dot(v,v));
          gl_FragColor=vec4(.28,.65,1.,amount*falloff*falloff);
        }`,
    });
    // 单位圆外切八边形覆盖完整的光斑，减少近景透明混合的无效片元。
    const footprint = new THREE.CircleGeometry(1/Math.cos(Math.PI/8),8,Math.PI/8);
    this.pools = new THREE.InstancedMesh(footprint.rotateX(-Math.PI/2), pool, 24);
    this.lamps.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.pools.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.lamps.frustumCulled = this.pools.frustumCulled = false;
    this.beam.layers.set(3);
    this.pools.layers.set(3);
    this.root.add(this.beam, this.lamps, this.pools, this.tails,this.halos);
  }

  private halo(x: number,y: number,z: number,tube: boolean): void {
    const mesh = this.halos;
    const radius = tube ? .92 : y === UNDERPASS_HEIGHT ? .8 : 1.68;
    this.matrix.makeScale(tube ? 0 : .52,radius,tube ? 1.6 : 0);
    this.matrix.setPosition(x,y-.01,z);
    mesh.setColorAt(mesh.count,this.intensity);
    mesh.setMatrixAt(mesh.count++,this.matrix);
  }

  private updateTails(contacts: RoadContacts,rain: number): void {
    const mesh = this.tails;
    mesh.count = 0;
    for (let i=0;i<contacts.count && mesh.count+2<=mesh.instanceMatrix.count;i++) {
      const c = contacts.items[i]!;
      const amount = c.fade*(rain*(1-c.shelter)+c.shelter*.36);
      if (amount<.005) continue;
      const length = (c.braking ? 5.2 : 2.8)*(.63+.37*amount);
      const width = c.braking ? 1.14 : .85;
      this.intensity.setRGB(amount*(c.braking ? .85 : .34),0,0);
      for (const side of [-1,1]) {
        const x = side*c.lampX, z = c.rear+length*.5-.16;
        const wz = c.z-c.sin*x+c.cos*z;
        sampleRoadCurveAtWorldZ(wz, this.curve);
        this.matrix.set(
          width*c.cos,0,length*c.sin,c.x+c.cos*x+c.sin*z,
          0,1,0,.023 + this.curve.dy,
          -width*c.sin,0,length*c.cos,wz,
          0,0,0,1);
        mesh.setColorAt(mesh.count,this.intensity);
        mesh.setMatrixAt(mesh.count++,this.matrix);
      }
    }
    mesh.visible = mesh.count>0;
    if (mesh.visible) mesh.instanceMatrix.needsUpdate = mesh.instanceColor!.needsUpdate = true;
  }

  update(projection: RoadProjection, origin: number, night: number, rain: number, shelter: number,
    contacts: RoadContacts, shelterAt: (s: number) => number, showroom: boolean, reduced: boolean,
    dusk = 0, tunnelStyle: TunnelTheme = 0): void {
    this.root.visible = !showroom;
    if (!this.root.visible) return;
    this.updateTails(contacts,rain);
    const dir = projection.carDir.value, position = projection.carPos.value;
    const amount = Math.max(night,shelter*.78);
    this.beam.visible = amount>.01;
    this.beam.position.copy(position).addScaledVector(dir, 30).y = .031;
    this.beam.rotation.y = Math.atan2(-dir.x, -dir.z);
    this.beam.material.uniforms.amount!.value = amount;
    const halos = this.halos;
    halos.count = 0;
    const glow = projection.lamps.value>0 && !reduced;
    const playerS = origin-position.z;
    if (glow) {
      const first = Math.floor(playerS/10)*10-35;
      const side = position.x<0 ? -1 : 1;
      for (let s=first;s<playerS+200;s+=10) {
        if (shelterAt(s)<.5) continue;
        const z = origin - s;
        sampleRoadCurveAtWorldZ(z, this.curve);
        const y = 6.5 + this.curve.dy;
        // 隧道灯晕同步匹配当前随机隧道灯光主题（经典暖金 / 时空虫洞 / 赛博粉青双色 / 极光翠紫）
        if (tunnelStyle === 1) {
          this.intensity.setRGB(.16, .48, .66);
          this.halo(side*3.7 + this.curve.dx, y, z, true);
          this.halo(side*13.1 + this.curve.dx, y, z, true);
        } else if (tunnelStyle === 2) {
          this.intensity.setRGB(.64, .10, .48);
          this.halo(side*3.7 + this.curve.dx, y, z, true);
          this.intensity.setRGB(.06, .56, .66);
          this.halo(side*13.1 + this.curve.dx, y, z, true);
        } else if (tunnelStyle === 3) {
          this.intensity.setRGB(.09, .58, .42);
          this.halo(side*3.7 + this.curve.dx, y, z, true);
          this.intensity.setRGB(.38, .20, .62);
          this.halo(side*13.1 + this.curve.dx, y, z, true);
        } else {
          this.intensity.setRGB(.30,.221,.126);
          this.halo(side*3.7 + this.curve.dx, y, z, true);
          this.halo(side*13.1 + this.curve.dx, y, z, true);
        }
      }
    }
    const lampLevel = night+.45*dusk;
    this.lamps.visible = projection.lamps.value>0 && lampLevel>.002;
    (this.lamps.material as THREE.Material).opacity = THREE.MathUtils.smoothstep(lampLevel,.002,.35);
    this.pools.visible = this.lamps.visible && night>.002;
    (this.pools.material as THREE.ShaderMaterial).uniforms.amount!.value = night * .052 + rain * .06;
    this.lamps.count = this.pools.count = 0;
    const start = Math.floor(playerS / 40) * 40;
    this.intensity.setRGB(.26*night+.42*dusk,.44*night+.27*dusk,.56*night+.11*dusk);
    for (let i = -3; this.lamps.visible && i < 9; i++) {
      const s = start + 40 * i + 15;
      if (shelterAt(s) > .01) continue;
      // 纯黄昏时段只在山麓保留中央路灯；荒野与自带桥缘暖灯的跨江大桥保持干净天际线。
      if (night <= 0.01) {
        const theme = themeAt(s);
        if (theme !== 'foothills') continue;
      }
      const z = origin - s;
      sampleRoadCurveAtWorldZ(z, this.curve);
      // 梁底 7.17 m。只缩短桥下灯杆，横向灯距和湿路反射的纵向相位保持不变。
      const y = bridgeClearanceAt(s) ? UNDERPASS_HEIGHT : LAMP_HEIGHT;
      this.lamps.setMatrixAt(this.lamps.count++, this.matrix.makeScale(1,y/LAMP_HEIGHT,1).setPosition(this.curve.dx,this.curve.dy,z));
      if (i > 4) continue;
      if (glow) {
        this.halo(-2.72 + this.curve.dx, y + this.curve.dy, z, false);
        this.halo(2.72 + this.curve.dx, y + this.curve.dy, z, false);
      }
      this.matrix.makeScale(10,1,16);
      for (const x of [-4.5, 4.5]) {
        this.pools.setMatrixAt(this.pools.count++, this.matrix.setPosition(x + this.curve.dx, .028 + this.curve.dy, z));
      }
    }
    this.lamps.visible = this.lamps.count > 0;
    this.pools.visible = this.pools.count > 0;
    if (this.lamps.visible) this.lamps.instanceMatrix.needsUpdate = true;
    if (this.pools.visible) this.pools.instanceMatrix.needsUpdate = true;
    halos.visible = halos.count>0;
    if (halos.visible) halos.instanceMatrix.needsUpdate = halos.instanceColor!.needsUpdate = true;
  }
}
