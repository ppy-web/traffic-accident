import * as THREE from 'three';
import { SeededRandom } from '../../core/rng/SeededRandom';
import type { RoadLight } from './Landscape';
import { palettes, sceneryBlend } from './ScenicRoute';
import { StaticBatch } from './StaticBatch';

// 三圈不规则山脊。每段断面上下错开，分裂法线保留岩壁的折面。
function ridge(layer: number) {
  const rng = new SeededRandom(4132+layer);
  const vertices: number[] = [];
  const count = 88-layer*12;
  const rings = Array.from({length:count},(_,i)=>{
    const a = Math.PI*2*i/count;
    // 顺着公路留出一条逐层变窄的谷口，让远处天光透进来。
    const valley = THREE.MathUtils.smoothstep(Math.abs(Math.sin(a)),.03,.43-layer*.09);
    const h = (.53+.23*Math.sin(7*a+layer)+rng.range(-.19,.33))*(1-layer*.19)*(.39+.61*valley);
    const ridgePoint = (r:number,y:number,shift:number) =>
      [Math.sin(a+shift)*r,y,-Math.cos(a+shift)*r];
    return [ridgePoint(.8,-.13,0),ridgePoint(rng.range(.82,.97),h*rng.range(.24,.64),rng.range(-.06,.06)),
      ridgePoint(1,h,rng.range(-.024,.024))];
  });
  rings.forEach((left,i)=>{
    const right = rings[(i+1)%count]!;
    for (let j=0;j<2;j++) vertices.push(...left[j]!,...right[j]!,...left[j+1]!,
      ...right[j]!,...right[j+1]!,...left[j+1]!);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  return geometry;
}

function cloudBank() {
  const rng = new SeededRandom(901);
  const parts = new StaticBatch(), puff = new THREE.IcosahedronGeometry(1,0);
  for (let i=0;i<34;i++) {
    const a = i*Math.PI/17+rng.range(-.048,.048), y = rng.range(.11,.48);
    const size = rng.range(.024,.077);
    for (let j=-2;j<=2;j++) {
      const b = a+j*size*.83;
      const r = size*(1-Math.abs(j)*.24)*rng.range(.8,1.2);
      parts.add(puff,0xffffff,Math.sin(b),y+r*.28,-Math.cos(b),r*1.4,r*.68,r,
        new THREE.Quaternion().setFromEuler(new THREE.Euler(.18,b,rng.range(-.24,.24))));
    }
  }
  puff.dispose();
  return parts.geometry();
}

export class Backdrop {
  readonly root = new THREE.Group();
  private readonly height = {value:.25};
  private readonly rock = {value:new THREE.Color()};
  private readonly haze = {value:new THREE.Color()};
  private readonly snow = {value:0};
  private readonly distance = {value:0};
  private readonly layers: THREE.Mesh<THREE.BufferGeometry,THREE.ShaderMaterial>[] = [];

  constructor(light: RoadLight) {
    this.root.name = 'HorizonBackdrop';
    for (let i=-1;i<3;i++) {
      const cloud = i<0;
      const material = new THREE.ShaderMaterial({
        side:THREE.DoubleSide, depthWrite:false, toneMapped:false,
        uniforms:{height:this.height,rock:this.rock,haze:this.haze,snow:this.snow,
          dusk:light.dusk,night:light.night,clock:light.time,travel:this.distance,layer:{value:i}},
        vertexShader:`
          uniform float height,clock,travel,layer;
          varying vec3 local;
          void main() {
            local = position;
            float a = layer<0. ? clock*.003 : sin(travel*.00032+layer)*.12;
            if(layer>=0.) local.y *= height;
            local.xz = mat2(cos(a),sin(a),-sin(a),cos(a))*local.xz;
            gl_Position = projectionMatrix*modelViewMatrix*vec4(local,1.);
          }`,
        fragmentShader:`
          varying vec3 local;
          uniform vec3 rock,haze;
          uniform float dusk,night,layer,snow,height;
          void main() {
            vec3 n = normalize(cross(dFdx(local),dFdy(local)));
            float lit = max(0.,dot(n,normalize(vec3(.65,.45,-.45))));
            vec3 color;
            if(layer<0.) {
              vec3 shadow = mix(vec3(.45,.43,.62),vec3(.39,.16,.29),dusk);
              color = mix(shadow,vec3(1.,.88,.71),clamp(.34+lit*.6+n.y*.43,0.,1.));
              color += vec3(.29,.088,.01)*dusk*max(0.,-n.y);
              color *= 1.-.92*night;
            } else {
              float ice = snow*smoothstep(.26,.46,local.y/height+.22*n.y);
              vec3 face = mix(rock,vec3(.72,.84,1.),ice);
              face = face*(.57+lit*1.24)+vec3(.22,.095,.064)*lit;
              face *= 1.-.83*night;
              float mist = .51-layer*.18+.41*(1.-smoothstep(.0,.12,local.y));
              vec3 skyTint = mix(haze,vec3(.31,.45,.67),snow*.47*(1.-night));
              color = mix(face,skyTint,clamp(mist,0.,1.));
            }
            gl_FragColor = vec4(color,1.);
            #include <colorspace_fragment>
          }`,
      });
      const mesh = new THREE.Mesh(cloud ? cloudBank() : ridge(i),material);
      mesh.name = cloud ? 'CloudBank' : 'Ridge'+i;
      mesh.renderOrder = 102+i;
      mesh.frustumCulled = false;
      mesh.layers.set(i>0 ? 3 : 0);
      mesh.onBeforeRender = (_renderer,_scene,camera)=>{
        const scale = (camera as THREE.PerspectiveCamera).far*(cloud ? .78 : .86-i*.06);
        mesh.matrixWorld.makeScale(scale,scale,scale).copyPosition(camera.matrixWorld);
      };
      this.layers.push(mesh);
      this.root.add(mesh);
    }
  }

  setLowDetail(low: boolean): void {
    for (let i=0;i<this.layers.length;i++) this.layers[i]!.visible = !low || i===1;
  }

  setVisible(visible: boolean): void { this.root.visible = visible; }

  update(s: number, fog: THREE.Color): void {
    const {from,to,t} = sceneryBlend(s);
    this.height.value = THREE.MathUtils.lerp(palettes[from].height,palettes[to].height,t);
    this.rock.value.setHex(palettes[from].ridge).lerp(target.setHex(palettes[to].ridge),t);
    this.snow.value = THREE.MathUtils.lerp(+(from==='alpine'),+(to==='alpine'),t);
    this.haze.value.copy(fog);
    this.distance.value = s;
  }

  dispose(): void {
    for (const layer of this.layers) {
      layer.geometry.dispose();
      layer.material.dispose();
    }
  }
}
const target = new THREE.Color();
