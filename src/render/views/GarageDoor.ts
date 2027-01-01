import * as THREE from 'three';
import { vehicleAssets, type GarageModel, type GaragePanel } from '../../app/Garage';
import { bedPivot, bonnets, jambs, panelDetails, passengerDoor } from './GaragePanelDetails';

type Pieces = { fixed: THREE.BufferGeometry; door: THREE.BufferGeometry };
const cache = new WeakMap<THREE.BufferGeometry, Map<string, Pieces | null>>();
export const doorDuration = 1.5;

/** 释放被淘汰车模的门板切割几何，避免反复切车累积显存缓冲。 */
export function releaseDoorGeometry(geometry: THREE.BufferGeometry): void {
  const variants = cache.get(geometry);
  if (!variants) return;
  for (const pieces of variants.values()) {
    pieces?.fixed.dispose();
    pieces?.door.dispose();
  }
  cache.delete(geometry);
}

function triangulate(face: number[], output: number[]): void {
  for (let j=2;j<face.length;j++) output.push(face[0]!,face[j-1]!,face[j]!);
}

/** 原车 GLB 已按材质合批。只在第一次进库时切割穿过门缝的三角形，
 * 其余三角形仅重排索引。两侧共享插值后的顶点，闭合时不留缝或改变原车车漆。 */
function split(geometry: THREE.BufferGeometry, matrix: THREE.Matrix4, planes: THREE.Plane[]): Pieces | null {
  const positions = geometry.getAttribute('position');
  const indices = geometry.index;
  // 绝大部分三角形不跨门缝。仅为跨缝的少量顶点保留三维坐标。
  const p = new THREE.Vector3();
  const masks = new Uint8Array(positions.count);
  let common = 0xff;
  for (let i=0;i<positions.count;i++) {
    p.fromBufferAttribute(positions,i).applyMatrix4(matrix);
    let mask = 0;
    for (let j=0;j<planes.length;j++) if (planes[j]!.distanceToPoint(p)<0) mask |= 1 << j;
    masks[i] = mask;
    common &= mask;
  }
  if (common) return null;
  const points = new Map<number, THREE.Vector3>();
  const point = (i:number) => {
    if (!points.has(i)) points.set(i,new THREE.Vector3().fromBufferAttribute(positions,i).applyMatrix4(matrix));
    return points.get(i)!;
  };
  const fixed: number[] = [], door: number[] = [];
  const cuts: { a:number; b:number; t:number }[] = [];
  const count = indices?.count ?? positions.count;
  for (let i=0;i<count;i+=3) {
    const a = indices?.getX(i) ?? i, b = indices?.getX(i+1) ?? i+1, c = indices?.getX(i+2) ?? i+2;
    if (masks[a]! & masks[b]! & masks[c]!) {
      fixed.push(a,b,c);
      continue;
    }
    const mask = masks[a]! | masks[b]! | masks[c]!;
    if (!mask) {
      door.push(a,b,c);
      continue;
    }
    let face = [a,b,c];
    for (let j=0;j<planes.length && face.length>=3;j++) {
      if (!(mask & (1<<j))) continue;
      const plane = planes[j]!;
      const inside: number[] = [], outside: number[] = [];
      let prev = face[face.length-1]!;
      let d = plane.distanceToPoint(point(prev));
      for (const next of face) {
        const e = plane.distanceToPoint(point(next));
        if ((d<0) !== (e<0)) {
          const t = d/(d-e);
          const index = positions.count+cuts.length;
          points.set(index,point(prev).clone().lerp(point(next),t));
          cuts.push({a:prev,b:next,t});
          inside.push(index);
          outside.push(index);
        }
        (e<0 ? outside : inside).push(next);
        prev = next;
        d = e;
      }
      triangulate(outside,fixed);
      face = inside;
    }
    triangulate(face,door);
  }
  if (!door.length) return null;
  const parts = { fixed:new THREE.BufferGeometry().setIndex(fixed), door:new THREE.BufferGeometry().setIndex(door) };
  for (const [name,attribute] of Object.entries(geometry.attributes)) {
    const size = attribute.itemSize;
    const values = new Float32Array((positions.count+cuts.length) * size);
    let at = 0;
    if (attribute instanceof THREE.BufferAttribute && attribute.array instanceof Float32Array) {
      values.set(attribute.array);
      at = attribute.array.length;
    } else {
      for (let i=0;i<attribute.count;i++) for (let k=0;k<size;k++) values[at++] = attribute.getComponent(i,k);
    }
    for (const {a,b,t} of cuts) for (let k=0;k<size;k++) {
      values[at++] = THREE.MathUtils.lerp(values[a*size+k]!,values[b*size+k]!,t);
    }
    const data = new THREE.BufferAttribute(values,size);
    parts.fixed.setAttribute(name,data);
    parts.door.setAttribute(name,data);
  }
  return parts;
}

// 货斗、遮篷和驾驶室已按材质焊在一起。原件沿底梁、前挡板及驾驶室顶棚留有间隙，
// 按三角面分组可保留拉带和警示条。原车静态油缸由随斗移动的伸缩油缸替代。
function splitBed(geometry: THREE.BufferGeometry, matrix: THREE.Matrix4, name:string): Pieces | null {
  const vertices = geometry.getAttribute('position'), indices = geometry.index;
  const moving:number[] = [], fixed:number[] = [];
  const center = new THREE.Vector3(), p = new THREE.Vector3();
  const count = indices?.count ?? vertices.count;
  for (let i=0;i<count;i+=3) {
    const a = indices?.getX(i) ?? i, b = indices?.getX(i+1) ?? i+1, c = indices?.getX(i+2) ?? i+2;
    center.fromBufferAttribute(vertices,a).add(p.fromBufferAttribute(vertices,b)).add(p.fromBufferAttribute(vertices,c));
    center.multiplyScalar(1/3).applyMatrix4(matrix);
    const {x,y,z} = center;
    if ((name==='Details' || name==='Metal') && Math.abs(x)<.146 && z> -1.494 && z< -1.199 &&
        y>1.14 && y<2.958) continue;
    // 七根底梁按 70 cm 间距横跨车架。避免把相邻的纵梁、油箱和挡泥板也抬起。
    const crossmember = name==='Details' && y>1.134 && y<1.255 && z>-.88 && z<3.44 &&
      Math.abs(z+.82-Math.round((z+.82)/.7)*.7)<.057;
    const bed = (y>=1.204 && z>=-1.23) || (y>3.197 && z>=-2.145)
      || (Math.abs(x)>1.036 && y>2.325 && z> -1.602 && z> -1.228-(y-2.33)*.43)
      || crossmember;
    (bed ? moving : fixed).push(a,b,c);
  }
  if (!moving.length) return null;
  const subset = (list:number[]) => {
    const part = new THREE.BufferGeometry().setIndex(list);
    for (const [name,attr] of Object.entries(geometry.attributes)) part.setAttribute(name,attr);
    return part;
  };
  return {fixed:subset(fixed),door:subset(moving)};
}

const plane = (x:number,y:number,z:number,d:number) => new THREE.Plane(new THREE.Vector3(x,y,z),d);

function panelCut(id:GarageModel, kind:GaragePanel) {
  if (kind === 'bed') {
    return { pivot:bedPivot, names:/^(Coachwork|Canvas|Metal|Details|Rubber)$/, planes:[] };
  }
  if (kind === 'hood' && id !== 'heavy-truck') {
    const {nose,pivot,height,rise,width,taper} = bonnets[id];
    return {pivot:new THREE.Vector3(0,height,pivot),names:/^(Coachwork|Accent|Chrome|Details|Trim|Moulding)$/,
      planes:[
        plane(0,0,1,-nose),plane(0,0,-1,pivot),
        plane(1,0,taper,width-taper*pivot),plane(-1,0,taper,width-taper*pivot),
        plane(0,1,-rise,-height+rise*pivot+.056),plane(0,-1,rise,height-rise*pivot+.102),
      ]};
  }
  const names = /^(Coachwork|Glass|Accent|Chrome|Details|Trim|Interior|Moulding|Mirror|Metal|Rubber)$/;
  if (kind === 'slider') {
    const {x,front,rear,inner,sill,roof} = passengerDoor;
    return {pivot:new THREE.Vector3(x,0,front),names,planes:[
      plane(1,0,0,-inner),plane(0,1,0,-sill),plane(0,-1,0,roof),
      plane(0,0,1,-front),plane(0,0,-1,rear),
    ]};
  }
  const {x,front,rear,sill,roof,belt,slope,inner} = jambs[id];
  return {pivot:new THREE.Vector3(x,0,front),names,planes:[
    plane(-1,0,0,-inner),plane(0,1,0,-sill),plane(0,-1,0,roof),
    plane(0,0,1,-front),plane(0,0,-1,rear),plane(0,-1,slope,belt-slope*front),
  ]};
}

export function openGaragePanel(model:THREE.Group, id:GarageModel, kind:GaragePanel, manual=true) {
  if (!vehicleAssets[id].panels.includes(kind)) return;
  const {pivot,names,planes} = panelCut(id,kind);
  // 两款轿车从真实分缝导出了机盖，铰链落在后缘两角，车标随盖板一起动。
  // 旧版缓存模型与 MPV 仍可用截面裁切。
  let molded = false;
  if (kind === 'hood' && (id === 'su7' || id === 'sedan-v1')) {
    model.traverseVisible(node => {
      if (node instanceof THREE.Mesh && node.name === 'HoodPanel') molded = true;
    });
  }
  const lifted: THREE.Mesh[] = [];
  if (molded) pivot.z = id === 'su7' ? -.943 : -1.109;
  const hinge = new THREE.Group();
  hinge.name = kind === 'door' ? 'DriverDoor' : 'Garage_'+kind;
  hinge.position.copy(pivot).sub(model.position);
  const originals = new Map<THREE.Mesh,THREE.BufferGeometry>();
  const backing = manual ? new THREE.MeshStandardMaterial({color:0x2b3238,roughness:.71,side:THREE.BackSide}) : undefined;
  model.updateMatrixWorld(true);
  model.traverseVisible(mesh => {
    if (!(mesh instanceof THREE.Mesh) || !(mesh.material instanceof THREE.Material) ||
        !(molded ? /^(HoodPanel|HoodBadge)$/.test(mesh.name) : names.test(mesh.name))) return;
    if (molded) {
      lifted.push(mesh);
      mesh.visible = false;
      const panel = new THREE.Mesh(mesh.geometry,mesh.material);
      panel.applyMatrix4(mesh.matrixWorld);
      panel.position.sub(pivot);
      if (backing && mesh.name === 'HoodPanel') panel.add(new THREE.Mesh(mesh.geometry,backing));
      hinge.add(panel);
      return;
    }
    const geometry = mesh.geometry;
    let variants = cache.get(geometry);
    if (!variants) cache.set(geometry,variants = new Map());
    const key = id + '/' + kind + '/' + mesh.matrixWorld.elements.join(',');
    if (!variants.has(key)) variants.set(key,kind === 'bed'
      ? splitBed(geometry,mesh.matrixWorld,mesh.name) : split(geometry,mesh.matrixWorld,planes));
    const pieces = variants.get(key);
    if (!pieces) return;
    originals.set(mesh,geometry);
    mesh.geometry = pieces.fixed;
    const panel = new THREE.Mesh(pieces.door,mesh.material);
    panel.applyMatrix4(mesh.matrixWorld);
    panel.position.sub(pivot);
    if (backing && (mesh.name === 'Coachwork' || mesh.name === 'Accent')) {
      panel.add(new THREE.Mesh(pieces.door,backing));
    }
    hinge.add(panel);
  });
  if (!hinge.children.length) {
    backing?.dispose();
    return;
  }
  model.add(hinge);
  const details = manual ? panelDetails(model,hinge,pivot,id,kind) : undefined;
  const rest = hinge.position.clone();
  return {
    kind,
    set(progress:number): void {
      if (kind === 'slider') {
        // 先脱离门框，再沿车身外侧滑向第三排。
        hinge.position.x = rest.x+.208*THREE.MathUtils.smoothstep(progress,0,.28);
        hinge.position.z = rest.z+1.137*THREE.MathUtils.smoothstep(progress,.13,1);
      } else if (kind === 'door') hinge.rotation.y = -1.17*progress;
      else hinge.rotation.x = (kind === 'bed' ? .54 : 1.15)*progress;
      details?.update();
    },
    close(): void {
      details?.dispose();
      backing?.dispose();
      model.remove(hinge);
      for (const mesh of lifted) mesh.visible = true;
      for (const [mesh,geometry] of originals) mesh.geometry = geometry;
    },
  };
}

/** 上下车动画继续使用原有时序，和手动查看共用同一套门缝。 */
export function openDriverDoor(model: THREE.Group, id: GarageModel) {
  const door = openGaragePanel(model,id,'door',false);
  if (!door) return;
  return {
    update(age:number): void {
      const ease = THREE.MathUtils.smoothstep;
      door.set(ease(age,0,.38)*(1-ease(age,1,doorDuration)));
    },
    close:door.close,
  };
}
