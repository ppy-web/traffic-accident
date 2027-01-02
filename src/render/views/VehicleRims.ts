import * as THREE from 'three';
import type { GarageModel, RimStyle } from '../../app/Garage';
import { StaticBatch } from './StaticBatch';

// 轮胎、制动盘和原厂轮辐在同一个 GLB 网格内。轮面以轮心为原点，+X 指向车外。
// 半径取自各模型轮辋外唇，轴向偏移区分 SU7 前后胎宽和重卡的外侧双胎。
const fit: Record<GarageModel, {radius:number; front:number; rear:number}> = {
  'sedan-v1': {radius:.203, front:.104, rear:.104},
  su7: {radius:.28, front:.125, rear:.135},
  macaron: {radius:.16, front:.083, rear:.083},
  v800: {radius:.311, front:.141, rear:.141},
  'heavy-truck': {radius:.303, front:.158, rear:.151},
};

type Style = Exclude<RimStyle,'factory'>;
type Point = [number,number,number];
const point = (x:number,r:number,a:number): Point => [x, r*Math.cos(a), r*Math.sin(a)];

function face(style: Style): THREE.BufferGeometry {
  const batch = new StaticBatch();
  const split = style === 'split';
  const metal = split ? 0xe4edf3 : 0xd4a063;
  const dark = split ? 0x343c45 : 0x151d25;
  const edge = split ? 0x8997a3 : 0x785738;
  const tau = 2*Math.PI;
  // 车轴沿 X。用连续环带做唇口、轮辐下的暗面、带凹槽的轴盖和外圈倒角。
  function band(x0:number,r0:number,x1:number,r1:number,color:number): void {
    const shade = new THREE.Color(color);
    for (let i=0;i<48;i++) {
      const a = tau*i/48, b = tau*(i+1)/48;
      batch.quad(point(x0,r0,a),point(x1,r1,a),point(x1,r1,b),point(x0,r0,b),shade);
    }
  }
  band(.012,.19,.004,.94,0x10161c);
  band(.004,.92,.063,.94,dark);
  band(.063,.94,.068,.975,metal);
  band(.068,.975,.038,1,edge);
  band(.038,1,-.09,1,dark);
  const spoke = (a:number, flare:number, width:number, color:number) => {
    const front = [
      point(.081,.2,a-width), point(.044,.95,a+flare-width*.46),
      point(.044,.95,a+flare+width*.46), point(.081,.2,a+width),
    ];
    const shade = new THREE.Color(color), side = new THREE.Color(edge);
    batch.quad(front[0]!,front[1]!,front[2]!,front[3]!,shade);
    for (let n=0;n<4;n++) {
      const p = front[n]!, q = front[(n+1)%4]!;
      batch.quad(q,p,[.003,p[1],p[2]],[.003,q[1],q[2]],side);
    }
  };
  const count = split ? 5 : 12;
  for (let i=0;i<count;i++) {
    const a = i*tau/count;
    if (split) {
      for (const s of [-1,1]) spoke(a+s*.134,s*.18,.108,metal);
    } else {
      spoke(a,.22,.241,0x424b52);
      spoke(a-.204,.313,.041,metal);
    }
  }
  band(.094,.22,.086,.29,metal);
  band(.086,.29,.008,.316,dark);
  band(.108,.144,.094,.22,dark);
  band(.124,.132,.108,.144,metal);
  const fastener = new THREE.CylinderGeometry(1,1,1,8).rotateZ(Math.PI/2);
  batch.add(fastener,edge,.118,0,0,.022,.133,.133);
  batch.add(fastener,dark,.132,0,0,.009,.105,.105);
  for (let i=0;i<5;i++) {
    batch.add(fastener,metal,...point(.109,.184,i*tau/5),.029,.025,.025);
  }
  fastener.dispose();
  return batch.geometry();
}

/** 每种轮面共用一组缓冲，挂到当前可见的轮心下，随原车转向、自转和压缩。 */
export class VehicleRims {
  private readonly shapes = new Map<Style, THREE.BufferGeometry>();
  private readonly material = new THREE.MeshStandardMaterial({vertexColors:true, metalness:.68, roughness:.31});
  private readonly mounts: THREE.Mesh[] = [];
  private owner?: THREE.Group;
  private style: RimStyle = 'factory';

  detach(root?: THREE.Group): void {
    if (root && root !== this.owner) return;
    for (const mesh of this.mounts) mesh.removeFromParent();
    this.mounts.length = 0;
    this.owner = undefined;
    this.style = 'factory';
  }

  apply(root: THREE.Group | undefined, id: GarageModel, style: RimStyle): boolean {
    if (this.style === style && this.owner === root) return false;
    const hadRims = this.mounts.length > 0;
    this.detach();
    if (!root) return hadRims;
    this.owner = root;
    this.style = style;
    if (style === 'factory') return hadRims;
    if (!this.shapes.has(style)) this.shapes.set(style,face(style));
    const shape = this.shapes.get(style)!;
    const {radius,front,rear} = fit[id];
    for (const axle of ['FL','FR','RL','RR','TL','TR']) {
      const hub = root.getObjectByName('Wheel_'+axle);
      if (!hub) continue;
      const mesh = new THREE.Mesh(shape,this.material);
      mesh.name = 'Rim_'+axle;
      mesh.position.x = axle.startsWith('F') ? front : rear;
      mesh.scale.setScalar(radius);
      // 重卡前桥的减速轮毂伸出辋面约 5 cm。
      if (id==='heavy-truck' && axle.startsWith('F')) mesh.scale.x *= 1.72;
      mesh.receiveShadow = true;
      hub.add(mesh);
      this.mounts.push(mesh);
    }
    return true;
  }
}
