import * as THREE from 'three';
import type { GarageModel, GaragePanel } from '../../app/Garage';
import { StaticBatch } from './StaticBatch';

export const jambs = {
  'sedan-v1': { x:-.858, front:-1.005, rear:.096, sill:.275, roof:1.388, belt:.976, slope:.51, inner:.644 },
  su7: { x:-.936, front:-.941, rear:.254, sill:.234, roof:1.359, belt:.948, slope:.52, inner:.688 },
  v800: { x:-.956, front:-1.366, rear:-.246, sill:.245, roof:1.781, belt:1.27, slope:.94, inner:.732 },
  'heavy-truck': { x:-1.148, front:-3.493, rear:-2.219, sill:1.578, roof:3, belt:1.925, slope:6.8, inner:1.013 },
};

export const passengerDoor = {
  x:.973,front:-.24,rear:1.055,sill:.248,roof:1.808,belt:1.262,inner:.773,
};

// 前盖沿车头到前风挡的坡度截取，含前沿收窄量。尺寸使用展台地面坐标。
export const bonnets = {
  'sedan-v1': { nose:-2.145, pivot:-1.207, height:1.004, rise:.225, width:.673, taper:.18 },
  su7: { nose:-2.348, pivot:-1.303, height:.971, rise:.256, width:.692, taper:.196 },
  v800: { nose:-2.627, pivot:-1.824, height:1.301, rise:.188, width:.797, taper:.149 },
};
export const bedPivot = new THREE.Vector3(0,1.194,3.576);
type Hood = typeof bonnets.su7;
type Ram = {base:THREE.Vector3; top:THREE.Vector3; radius:number; stages:number};
const trim = 0x252e37, alloy = 0x9ba8b3, seal = 0x0f1419;
const up = new THREE.Vector3(0,1,0);

function doorTrim(body: StaticBatch, door: StaticBatch, id: GarageModel, slider:boolean): void {
  const {x,front,rear,sill,belt,inner} = slider ? passengerDoor : jambs[id];
  const s = Math.sign(x), mid = (front+rear)/2, depth = rear-front;
  const width = Math.abs(x)-inner;
  const height = belt-sill;
  const inset = x-s*.088;
  // 原车保留仪表、座椅与内饰面。补足下门边、拉手、密封条、踏步与滑轨。
  door.box(trim,x-s*.043,sill+.056,mid,.074,.108,depth-.052);
  door.box(trim,inset,(belt+sill)/2-.02,mid,.038,height*.77,depth*.87);
  door.box(id === 'v800' ? 0xb69a75 : 0x48545c,inset-s*.045,belt-height*.34,mid,.081,.047,depth*.73);
  door.box(alloy,inset-s*.05,belt-height*.23,mid-depth*.21,.032,.022,depth*.18);
  for (const end of [front+.029,rear-.029]) {
    door.box(seal,x-s*.064,sill+height*.46,end,.049,height*.83,.027);
  }
  body.box(seal,x-s*width*.56,sill-.008,mid,width*.98,.044,depth);
  body.box(alloy,x-s*.071,sill+.018,mid,.069,.008,depth*.72);
  if (slider) {
    body.box(trim,.94,.376,mid,.184,.073,depth-.06);
    body.box(trim,.857,.561,mid,.169,.064,depth-.06);
    for (const [a,b] of [[.94,.418],[.857,.598]] as const) {
      for (const k of [-1,0,1]) body.box(alloy,a+k*.041,b,mid,.022,.01,depth-.12);
    }
    body.box(seal,.983,1.104,1.576,.024,.035,1.18);
    body.box(alloy,.975,.236,.51,.037,.024,1.59);
    for (const y of [.287,1.115]) door.box(alloy,.917,y,rear-.062,.156,.042,.042);
  } else {
    for (const h of [.22,.73]) body.box(alloy,x-s*.065,sill+height*h,front+.026,.076,.068,.059);
  }
}

function underHood(body:StaticBatch, lid:StaticBatch, h:Hood, electric:boolean, rams:Ram[]): void {
  const {nose,pivot,height,rise,width,taper} = h;
  const length = pivot-nose, mid = (nose+pivot)/2;
  const top = (z:number) => height+(z-pivot)*rise;
  const y = top(nose)-.076;
  const w = width-length*taper;
  body.box(seal,0,y-.135,mid,2*width,.22,length+.015);
  body.box(trim,0,y-.02,nose+.025,w*2,.087,.079);
  body.box(trim,0,height-.203,pivot-.062,width*2,.289,.136);
  const cap = new THREE.CylinderGeometry(1,1,1,16);
  for (const sign of [-1,1]) {
    const fx = (w-.031)*sign, rx = (width-.038)*sign;
    body.beam(trim,[fx,top(nose)-.075,nose],[rx,height-.075,pivot],.09,.09);
    body.beam(seal,[fx,top(nose)-.036,nose],[rx,height-.036,pivot],.018);
    body.box(trim,sign*(w+.026),y-.044,mid,.178,.132,length-.06);
    lid.beam(trim,[sign*w*.65,top(nose)-.03,nose+.085],[sign*.13,height-.058,pivot-.064],.032);
    lid.beam(trim,[sign*w*.76,top(nose)-.021,nose+.062],[sign*width*.78,height-.034,pivot-.052],.038);
    const x = sign*(w-.005);
    rams.push({
      base:new THREE.Vector3(x,top(mid)-.126,mid+.091),
      top:new THREE.Vector3(x,top(nose+.16)-.024,nose+.16), radius:.014, stages:2,
    });
    body.add(cap,alloy,rx*.74,top(mid)-.093,mid+.18,.083,.06,.083);
    body.add(cap,trim,rx*.74,top(mid)-.055,mid+.18,.038,.025,.038);
  }
  for (const z of [nose+.097,mid,pivot-.098]) {
    lid.box(trim,0,top(z)-.037,z,(width+(z-pivot)*taper)*1.48,.018,.036);
  }
  lid.box(alloy,0,top(nose)-.014,nose+.054,.074,.043,.023);
  if (electric) {
    // 前备厢有下沉底板、密封圈与前锁扣。
    body.box(0x262e35,0,y-.035,mid,w*1.75,.029,length*.78);
    for (const sign of [-1,1]) {
      body.box(trim,sign*w*.84,y+.022,mid,.062,.135,length*.78);
      body.box(trim,0,y+.022,mid+sign*length*.36,w*1.72,.135,.068);
      body.box(seal,sign*w*.84,y+.094,mid,.029,.013,length*.76);
      body.box(seal,0,y+.094,mid+sign*length*.36,w*1.72,.013,.028);
    }
    for (let i=-3;i<=3;i++) body.box(0x3a444e,i*.083,y-.016,mid,.023,.01,length*.54);
    body.box(alloy,0,y+.038,nose+.051,.135,.032,.039);
  } else {
    body.box(0x4e565e,0,y+.034,mid,.553,.15,length*.56);
    body.box(trim,0,y+.12,mid,.482,.052,length*.49);
    for (let i=-2;i<=2;i++) body.box(alloy,i*.065,y+.151,mid,.018,.008,length*.36);
    body.box(trim,-w*.71,y+.038,mid,.183,.155,.284);
    body.box(0xb63621,-w*.71,y+.129,mid-.09,.07,.03,.052);
    body.box(0xdadad2,w*.712,y+.047,mid-.072,.143,.124,.195);
    body.add(cap,0x327fba,w*.712,y+.122,mid-.072,.047,.034,.047);
    body.add(cap,0xe1aa3e,.189,y+.155,mid-.11,.027,.017,.027);
    body.beam(seal,[-w*.73,y+.087,mid-.16],[-.143,y+.074,nose+.115],.054);
    body.beam(seal,[-.143,y+.074,nose+.115],[.05,y+.065,mid-.178],.054);
  }
  cap.dispose();
}

function hoist(body:StaticBatch, bed:StaticBatch, rams:Ram[]): void {
  for (const s of [-1,1]) {
    bed.box(0x46505a,s*.474,1.166,1.178,.134,.083,4.832);
    body.box(trim,s*.469,1.137,3.53,.198,.114,.303);
    body.box(trim,s*.22,1.118,-1.345,.104,.217,.37);
  }
  const pin = new THREE.CylinderGeometry(1,1,1,16).rotateZ(Math.PI/2);
  body.add(pin,alloy,0,bedPivot.y,bedPivot.z,.058,1.38,.058);
  body.add(pin,alloy,0,1.141,-1.346,.078,.61,.078);
  bed.add(pin,alloy,0,2.949,-1.346,.078,.55,.078);
  bed.box(trim,0,2.981,-1.278,.306,.244,.113);
  pin.dispose();
  rams.push({base:new THREE.Vector3(0,1.141,-1.346),top:new THREE.Vector3(0,2.949,-1.346),radius:.14,stages:4});
}

/** 只为手动查看创建补件。固定框架和随动内衬各自合批，活塞在两个挂点间伸缩。 */
export function panelDetails(model:THREE.Group, hinge:THREE.Group, pivot:THREE.Vector3,
  id:GarageModel, kind:GaragePanel) {
  const body = new StaticBatch(), moving = new StaticBatch(), rams:Ram[] = [];
  if (kind === 'bed') hoist(body,moving,rams);
  else if (kind === 'hood' && id !== 'heavy-truck') underHood(body,moving,bonnets[id],id === 'su7',rams);
  else doorTrim(body,moving,id,kind === 'slider');
  const material = new THREE.MeshStandardMaterial({vertexColors:true,roughness:.48,metalness:.29});
  const frame = body.mesh(material), liner = moving.mesh(material);
  frame.position.copy(model.position).negate();
  liner.position.copy(pivot).negate();
  model.add(frame);
  hinge.add(liner);
  const rod = rams.length ? new THREE.CylinderGeometry(1,1,1,14) : undefined;
  const paints = rams.length ? [trim,alloy].map(color => new THREE.MeshStandardMaterial({color,metalness:.61,roughness:.28})) : [];
  const struts = rams.map(({base,top,radius,stages}) => {
    const tubes = Array.from({length:stages},(_,i)=>{
      const mesh = new THREE.Mesh(rod!,paints[Number(i>0)]!);
      mesh.scale.x = mesh.scale.z = radius*(1-i*.62/(stages-1));
      frame.add(mesh);
      return mesh;
    });
    const sleeve = base.distanceTo(top)*.78;
    const axis = new THREE.Vector3(), anchor = top.sub(pivot);
    return () => {
      axis.copy(anchor).applyQuaternion(hinge.quaternion).add(pivot).sub(base);
      const length = axis.length();
      axis.normalize();
      tubes.forEach((mesh,i)=>{
        mesh.scale.y = Math.min(length,Math.max(sleeve,length/stages+.009));
        mesh.position.copy(base).addScaledVector(axis,mesh.scale.y/2+(length-mesh.scale.y)*i/(stages-1));
        mesh.quaternion.setFromUnitVectors(up,axis);
      });
    };
  });
  return {
    update() { for (const move of struts) move(); },
    dispose() {
      frame.removeFromParent();
      liner.removeFromParent();
      frame.geometry.dispose();
      liner.geometry.dispose();
      material.dispose();
      rod?.dispose();
      for (const paint of paints) paint.dispose();
    },
  };
}
