import * as THREE from 'three';
import { ARCADE_DAMAGE_LIMIT, damageLoad, type Damage } from '../../core/model';
import type { SimReadonlyState } from '../../core/Simulation';
import type { VehicleSpec } from '../../core/types';

/** 烟和拖地火花用车身局部发射点和模拟时钟求值，倒拖回放时不保留上次粒子。 */
export class WreckTrail {
  readonly root:THREE.Mesh<THREE.InstancedBufferGeometry,THREE.ShaderMaterial>;
  private readonly phase = new THREE.Vector3();
  private readonly source = new THREE.Vector3();
  private readonly drift = new THREE.Vector3();

  constructor() {
    const quad = new THREE.PlaneGeometry(1,1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.setIndex(quad.index);
    geo.setAttribute('position',quad.getAttribute('position'));
    geo.instanceCount = 36;
    const mat = new THREE.ShaderMaterial({
      uniforms:{phase:{value:this.phase}, source:{value:this.source}, drift:{value:this.drift}},
      transparent:true, depthWrite:false, toneMapped:false,
      vertexShader:`
        uniform vec3 phase, source, drift;
        varying vec2 mark;
        varying vec4 tint;
        varying float seed;
        void main() {
          float i = float(gl_InstanceID);
          seed = fract(i*.61803+.07);
          float side = fract(i*.75488)*2.-1.;
          mark = position.xy*2.;
          bool ember = mod(i,3.)>0.;
          float t = fract(phase.x*(ember ? 2.6+seed*1.1 : .68+seed*.31)+seed);
          float fade = smoothstep(0.,.09,t)*(1.-smoothstep(.38,1.,t));
          vec3 p = source;
          if (ember) {
            p.y = .064;
            p.x += .18*side;
          }
          vec3 center = (modelMatrix*vec4(p,1.)).xyz;
          vec3 offset = drift*t*(ember ? .13+.09*seed : .27+.11*seed);
          offset.x += side*t*(ember ? 1.23 : .65);
          offset.y += ember ? 1.55*seed*t*(1.-t) : t*(1.12+seed);
          vec4 eye = viewMatrix*vec4(center+offset,1.);
          if (ember) {
            vec2 along = (viewMatrix*vec4(drift*.15+vec3(side,1.5*(1.-2.*t),0.),0.)).xy;
            along = normalize(along+vec2(.001,.0));
            eye.xy += position.y*along*(.078+seed*.19)+position.x*vec2(-along.y,along.x)*.025;
            tint = vec4(1.,.37+.56*seed,.09,fade*phase.z);
          } else {
            eye.xy += position.xy*(.34+1.34*t)*(.74+.43*seed);
            tint = vec4(mix(vec3(.43,.46,.48),vec3(.065,.076,.088),phase.y),fade*phase.y*.49);
          }
          gl_Position = projectionMatrix*eye;
        }`,
      fragmentShader:`
        varying vec2 mark;
        varying vec4 tint;
        varying float seed;
        void main() {
          float r = dot(mark,mark)+.086*sin(mark.x*12.+seed*7.)*cos(mark.y*11.);
          gl_FragColor = vec4(tint.rgb,tint.a*(1.-smoothstep(.05,1.,r)));
          #include <colorspace_fragment>
        }`,
    });
    this.root = new THREE.Mesh(geo,mat);
    this.root.name = 'Wreck trail';
    this.root.frustumCulled = false;
    this.root.visible = false;
  }

  update(state:SimReadonlyState, damage:Damage, spec:VehicleSpec, car:THREE.Object3D, enabled:boolean,
    reducedMotion:boolean, compact:boolean):void {
    const load = damageLoad(damage);
    this.root.visible = enabled && load>64 && !state.flipped;
    if (!this.root.visible) return;
    const { smoothstep } = THREE.MathUtils;
    const { linearVelocity:v, speedKmh } = state.pose;
    const severity = .38*smoothstep(load,64,106)+.62*smoothstep(load,100,ARCADE_DAMAGE_LIMIT);
    const sparks = smoothstep(load,92,145)*smoothstep(speedKmh,9,48);
    this.phase.set(state.simTime, reducedMotion ? .28*severity : severity, reducedMotion ? 0 : sparks);
    this.root.geometry.instanceCount = reducedMotion ? 9 : compact ? 21 : 36;
    const {width,length} = spec.chassisSize;
    const end = Math.max(damage.front,damage.rear) >= Math.max(damage.left,damage.right);
    const side = damage.left>damage.right ? -1 : 1;
    this.source.set(side*width*(end ? .31 : .49),end ? .66 : .29,
      end ? (damage.front>=damage.rear ? -.41 : .41)*length : .15*length);
    this.drift.set(-v.x,0,-v.z).clampLength(0,28);
    const rise = car.position.y-(spec.wheelRadius+spec.suspensionRestLength*.72+.08);
    this.root.position.set(car.position.x,Math.max(0,rise),car.position.z);
    this.root.rotation.y = Math.atan2(2*(car.quaternion.w*car.quaternion.y+car.quaternion.x*car.quaternion.z),
      1-2*(car.quaternion.x**2+car.quaternion.y**2));
  }
}
