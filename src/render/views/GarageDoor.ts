import * as THREE from 'three';
import type { GarageModel } from '../../app/Garage';

// 以车位地面为零点。沿原车门缝和前柱裁出驾驶侧门板、玻璃、内衬和把手。
const jambs = {
  'sedan-v1': { x:-.858, front:-1.005, rear:.096, sill:.275, roof:1.388, belt:.976, slope:.51, inner:.644 },
  su7: { x:-.936, front:-.941, rear:.254, sill:.234, roof:1.359, belt:.948, slope:.52, inner:.688 },
  v800: { x:-.956, front:-1.366, rear:-.246, sill:.245, roof:1.781, belt:1.27, slope:.94, inner:.732 },
  'heavy-truck': { x:-1.148, front:-3.493, rear:-2.219, sill:1.578, roof:3, belt:1.925, slope:6.8, inner:1.013 },
};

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

export function openDriverDoor(model: THREE.Group, id: GarageModel) {
  const {x,front,rear,sill,roof,belt,slope,inner} = jambs[id];
  const plane = (x:number,y:number,z:number,d:number) => new THREE.Plane(new THREE.Vector3(x,y,z),d);
  const planes = [
    plane(-1,0,0,-inner), plane(0,1,0,-sill), plane(0,-1,0,roof),
    plane(0,0,1,-front), plane(0,0,-1,rear), plane(0,-1,slope,belt-slope*front),
  ];
  const hinge = new THREE.Group();
  hinge.name = 'DriverDoor';
  hinge.position.set(x,-model.position.y,front);
  const originals = new Map<THREE.Mesh,THREE.BufferGeometry>();
  model.updateMatrixWorld(true);
  model.traverseVisible(mesh => {
    if (!(mesh instanceof THREE.Mesh) || !(mesh.material instanceof THREE.MeshStandardMaterial) ||
        !/^(Coachwork|Glass|Accent|Chrome|Details|Trim|Interior|Moulding|Mirror|Metal|Rubber)$/.test(mesh.name)) return;
    const geometry = mesh.geometry;
    // 同一份网格可能也实例化在副驾侧。按静止展车的车型和变换区分。
    let variants = cache.get(geometry);
    if (!variants) cache.set(geometry,variants = new Map());
    const key = id + mesh.matrixWorld.elements.join(',');
    if (!variants.has(key)) variants.set(key,split(geometry,mesh.matrixWorld,planes));
    const pieces = variants.get(key);
    if (!pieces) return;
    originals.set(mesh,geometry);
    mesh.geometry = pieces.fixed;
    const panel = new THREE.Mesh(pieces.door,mesh.material);
    panel.applyMatrix4(mesh.matrixWorld);
    panel.position.x -= x;
    panel.position.z -= front;
    hinge.add(panel);
  });
  if (!hinge.children.length) return;
  model.add(hinge);
  return {
    update(age: number): void {
      const ease = THREE.MathUtils.smoothstep;
      hinge.rotation.y = -1.17*ease(age,0,.38)*(1-ease(age,1,doorDuration));
    },
    close(): void {
      model.remove(hinge);
      for (const [mesh,geometry] of originals) mesh.geometry = geometry;
    },
  };
}
