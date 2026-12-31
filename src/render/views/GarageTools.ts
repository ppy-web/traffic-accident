import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { SeededRandom } from '../../core/rng/SeededRandom';
import type { GarageJob } from '../../app/VehicleCare';

const enamel = (color: number, metalness = .15) =>
  new THREE.MeshStandardMaterial({ color, metalness, roughness: .32 });
const steel = enamel(0xc9d9e2, .75);
const dark = enamel(0x182333);
const ivory = enamel(0xf7faff);
const orange = enamel(0xff7315);
const blue = enamel(0x0071d2);

function part(parent: THREE.Group, geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) {
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x,y,z);
  parent.add(mesh);
  return mesh;
}

function paintCan(label: THREE.Material) {
  const can = new THREE.Group();
  part(can,new THREE.CylinderGeometry(.085,.085,.294,28),label,0,.033,0);
  for (const y of [-.118,.184]) part(can,new THREE.CylinderGeometry(.09,.09,.016,28),steel,0,y,0);
  for (const y of [-.087,.128]) part(can,new THREE.CylinderGeometry(.086,.086,.026,28),ivory,0,y,0);
  part(can,new THREE.CylinderGeometry(.036,.084,.046,28),steel,0,.21,0);
  part(can,new THREE.CylinderGeometry(.035,.035,.051,20),orange,0,.251,0);
  part(can,new THREE.CylinderGeometry(.012,.012,.02,10),dark,0,.254,.034).rotation.x = Math.PI/2;
  return can;
}

function waterGun() {
  const gun = new THREE.Group();
  part(gun,new RoundedBoxGeometry(.096,.225,.114,2,.02),dark,0,0,0).rotation.x = .21;
  part(gun,new RoundedBoxGeometry(.126,.134,.34,2,.036),blue,0,.116,.05);
  part(gun,new RoundedBoxGeometry(.092,.09,.052,2,.014),orange,0,.037,.083);
  part(gun,new THREE.CapsuleGeometry(.061,.171,6,16),ivory,0,.208,.024).rotation.x = Math.PI/2;
  for (const [z, radius, length, mat] of [
    [-.122,.056,.038,orange], [.252,.045,.129,dark], [.326,.059,.065,orange], [.371,.036,.034,steel],
  ] as const) part(gun,new THREE.CylinderGeometry(radius,radius,length,16),mat,0,.125,z).rotation.x = Math.PI/2;
  return gun;
}

function spanner() {
  const tool = new THREE.Group();
  part(tool,new RoundedBoxGeometry(.05,.082,.443,2,.016),steel,0,0,.137);
  part(tool,new RoundedBoxGeometry(.062,.096,.237,2,.02),orange,0,0,.012);
  part(tool,new THREE.TorusGeometry(.058,.022,8,24),steel,0,0,-.122).rotation.y = Math.PI/2;
  // Open jaws and ring end are silhouetted even at phone scale.
  const jaws = new THREE.Shape();
  jaws.moveTo(.082,-.06);
  jaws.bezierCurveTo(-.10,-.24,-.225,.04,-.06,.122);
  jaws.quadraticCurveTo(.033,.155,.095,.062);
  jaws.lineTo(-.009,.062);
  jaws.lineTo(-.046,.004);
  jaws.lineTo(-.009,-.06);
  jaws.closePath();
  const head = new THREE.ExtrudeGeometry(jaws,{depth:.038,bevelSize:.008,bevelThickness:.007,bevelSegments:2});
  head.rotateY(-Math.PI/2).translate(.019,0,0);
  part(tool,head,steel,0,0,.42);
  return tool;
}

function dot() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const ramp = ctx.createRadialGradient(32,32,1,32,32,32);
  ramp.addColorStop(0,'#fff');
  ramp.addColorStop(.44,'#ffffffb8');
  ramp.addColorStop(1,'#ffffff00');
  ctx.fillStyle = ramp;
  ctx.fillRect(0,0,64,64);
  return new THREE.CanvasTexture(c);
}

/** 工具尖端、喷流和落点都在车位坐标系内。切换动作仅重用已有网格。 */
export class GarageTools extends THREE.Group {
  private readonly label = enamel(0xe2b338);
  private readonly can = paintCan(this.label);
  private readonly gun = waterGun();
  private readonly wrench = spanner();
  private readonly origin = new THREE.Vector3();
  private readonly target = new THREE.Vector3();
  private readonly delta = new THREE.Vector3();
  private readonly direction = new THREE.Vector3();
  private readonly drops = new THREE.BufferAttribute(new Float32Array(220*3),3);
  private readonly seeds: number[] = [];
  private readonly mist = new THREE.Points(new THREE.BufferGeometry().setAttribute('position',this.drops),
    new THREE.PointsMaterial({map:dot(),transparent:true,depthWrite:false,toneMapped:false}));
  private readonly jet = new THREE.Mesh(new THREE.CylinderGeometry(.045,.013,1,10),
    new THREE.MeshBasicMaterial({color:0xa9edff,transparent:true,opacity:.68,depthWrite:false}));

  constructor() {
    super();
    this.name = 'GarageTools';
    this.can.name = 'SprayCan';
    this.gun.name = 'WaterGun';
    this.wrench.name = 'Spanner';
    const rng = new SeededRandom(818);
    for (let i=0;i<this.drops.count;i++) this.seeds.push(rng.next());
    this.mist.frustumCulled = false;
    this.add(this.can,this.wrench,this.gun,this.jet,this.mist);
  }

  update(kind: GarageJob['kind'], t: number, palm: THREE.Vector3, width: number, z: number, color: string,
    size: number, reduced: boolean): void {
    const repair = kind === 'repair', wash = kind === 'wash';
    this.gun.visible = wash;
    this.wrench.visible = repair;
    this.can.visible = !repair && !wash;
    this.label.color.set(color);
    const tool = repair ? this.wrench : wash ? this.gun : this.can;
    const stroke = Math.sin((t-.14)*Math.PI*(repair ? 11 : 5));
    const fade = THREE.MathUtils.smoothstep(t,0,.13)*(1-THREE.MathUtils.smoothstep(t,.87,1));
    tool.position.copy(palm);
    tool.scale.setScalar(size*fade);
    const side = -width/2+.064;
    if (repair) this.target.set(side,.78*size,z-.57*size);
    else this.target.set(side,(wash ? .68 : .84)*size + .19*stroke,
      palm.z - size*(.67+.32*Math.cos(5*Math.PI*t)));
    tool.lookAt(this.target);
    const distance = this.target.distanceTo(palm);
    if (repair) {
      // 开口卡在同一个维修点上。手掌带动柄端，围绕钳口来回转腕。
      tool.rotateZ(.54+.52*stroke);
      tool.scale.z = THREE.MathUtils.clamp(distance/.42,size*.76,size*1.2)*fade;
      this.origin.set(0,0,.42);
    } else if (wash) {
      // 枪管在握把上方，补偿高度使喷流和枪管同轴。
      tool.rotateX(Math.asin(.125*size/distance));
      this.origin.set(0,.125,.387);
    } else {
      tool.rotateX(Math.asin(.254*size/distance));
      this.origin.set(0,.254,.044);
    }
    tool.updateMatrix();
    this.origin.applyMatrix4(tool.matrix);
    if (repair) this.target.copy(this.origin);
    this.jet.visible = this.mist.visible = false;
    if (reduced || t<.16 || t>.85 || (repair && stroke>-.24)) return;
    this.delta.subVectors(this.target,this.origin);
    if (wash) {
      this.jet.visible = true;
      this.jet.position.lerpVectors(this.origin,this.target,.5);
      this.jet.scale.set(size,this.delta.length(),size);
      this.jet.quaternion.setFromUnitVectors(this.up,this.direction.copy(this.delta).normalize());
    }
    this.mist.visible = true;
    this.mist.material.color.set(repair ? '#ffda5e' : wash ? '#cbf7ff' : color);
    this.mist.material.size = (repair ? .075 : wash ? .072 : .31)*size;
    this.mist.material.opacity = repair ? .96 : wash ? .82 : .145;
    const count = repair ? 25 : this.drops.count;
    this.mist.geometry.setDrawRange(0,count);
    for (let i=0;i<count;i++) {
      const seed = this.seeds[i]!;
      const a = i*2.4;
      const u = (seed + t*(repair ? 8 : wash ? 10 : 5))%1;
      const scatter = repair || (wash && i>62);
      const distance = scatter ? 1 : u;
      const r = size*(scatter ? .30 : wash ? .075 : .215)*u*Math.sqrt(this.seeds[(i+11)%count]!);
      this.drops.setXYZ(i,
        this.origin.x+this.delta.x*distance-(scatter ? r*seed : 0),
        this.origin.y+this.delta.y*distance+r*Math.cos(a)-(wash && scatter ? .43*u*u : 0),
        this.origin.z+this.delta.z*distance+r*Math.sin(a));
    }
    this.drops.needsUpdate = true;
  }
}
