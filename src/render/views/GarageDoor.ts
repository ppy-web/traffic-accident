import * as THREE from 'three';
import { vehicleAssets, type GarageModel, type GaragePanel } from '../../app/Garage';
import { SU7_AERO_NODES } from './vehicles/Su7Spoiler';
import {
  bedPivot, bonnets, jambs, panelDetails, passengerDoor, rearJambs, tailboardPivot, trunks,
} from './GaragePanelDetails';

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
  for (let j = 2; j < face.length; j++) output.push(face[0]!, face[j - 1]!, face[j]!);
}

/** 原车 GLB 已按材质合批。只在第一次进库时切割穿过门缝的三角形，
 * 其余三角形仅重排索引。两侧共享插值后的顶点，闭合时不留缝或改变原车车漆。 */
function split(geometry: THREE.BufferGeometry, matrix: THREE.Matrix4, planes: THREE.Plane[]): Pieces | null {
  const positions = geometry.getAttribute('position');
  const indices = geometry.index;
  const p = new THREE.Vector3();
  const masks = new Uint8Array(positions.count);
  let common = 0xff;
  for (let i = 0; i < positions.count; i++) {
    p.fromBufferAttribute(positions, i).applyMatrix4(matrix);
    let mask = 0;
    for (let j = 0; j < planes.length; j++) if (planes[j]!.distanceToPoint(p) < 0) mask |= 1 << j;
    masks[i] = mask;
    common &= mask;
  }
  if (common) return null;
  const points = new Map<number, THREE.Vector3>();
  const point = (i: number) => {
    if (!points.has(i)) points.set(i, new THREE.Vector3().fromBufferAttribute(positions, i).applyMatrix4(matrix));
    return points.get(i)!;
  };
  const fixed: number[] = [], door: number[] = [];
  const cuts: { a: number; b: number; t: number }[] = [];
  const count = indices?.count ?? positions.count;
  for (let i = 0; i < count; i += 3) {
    const a = indices?.getX(i) ?? i, b = indices?.getX(i + 1) ?? i + 1, c = indices?.getX(i + 2) ?? i + 2;
    if (masks[a]! & masks[b]! & masks[c]!) {
      fixed.push(a, b, c);
      continue;
    }
    const mask = masks[a]! | masks[b]! | masks[c]!;
    if (!mask) {
      door.push(a, b, c);
      continue;
    }
    let face = [a, b, c];
    for (let j = 0; j < planes.length && face.length >= 3; j++) {
      if (!(mask & (1 << j))) continue;
      const plane = planes[j]!;
      const inside: number[] = [], outside: number[] = [];
      let prev = face[face.length - 1]!;
      let d = plane.distanceToPoint(point(prev));
      for (const next of face) {
        const e = plane.distanceToPoint(point(next));
        if ((d < 0) !== (e < 0)) {
          const t = d / (d - e);
          const index = positions.count + cuts.length;
          points.set(index, point(prev).clone().lerp(point(next), t));
          cuts.push({ a: prev, b: next, t });
          inside.push(index);
          outside.push(index);
        }
        (e < 0 ? outside : inside).push(next);
        prev = next;
        d = e;
      }
      triangulate(outside, fixed);
      face = inside;
    }
    triangulate(face, door);
  }
  if (!door.length) return null;
  const parts = { fixed: new THREE.BufferGeometry().setIndex(fixed), door: new THREE.BufferGeometry().setIndex(door) };
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    const size = attribute.itemSize;
    const values = new Float32Array((positions.count + cuts.length) * size);
    let at = 0;
    if (attribute instanceof THREE.BufferAttribute && attribute.array instanceof Float32Array) {
      values.set(attribute.array);
      at = attribute.array.length;
    } else {
      for (let i = 0; i < attribute.count; i++) for (let k = 0; k < size; k++) values[at++] = attribute.getComponent(i, k);
    }
    for (const { a, b, t } of cuts) for (let k = 0; k < size; k++) {
      values[at++] = THREE.MathUtils.lerp(values[a * size + k]!, values[b * size + k]!, t);
    }
    const data = new THREE.BufferAttribute(values, size);
    parts.fixed.setAttribute(name, data);
    parts.door.setAttribute(name, data);
  }
  return parts;
}

// 货斗、遮篷和驾驶室已按材质焊在一起。原件沿底梁、前挡板及驾驶室顶棚留有间隙，
// 按三角面分组可保留拉带和警示条。原车静态油缸由随斗移动的伸缩油缸替代。
function splitBed(geometry: THREE.BufferGeometry, matrix: THREE.Matrix4, name: string): Pieces | null {
  const vertices = geometry.getAttribute('position'), indices = geometry.index;
  const moving: number[] = [], fixed: number[] = [];
  const center = new THREE.Vector3(), p = new THREE.Vector3();
  const count = indices?.count ?? vertices.count;
  for (let i = 0; i < count; i += 3) {
    const a = indices?.getX(i) ?? i, b = indices?.getX(i + 1) ?? i + 1, c = indices?.getX(i + 2) ?? i + 2;
    center.fromBufferAttribute(vertices, a).add(p.fromBufferAttribute(vertices, b)).add(p.fromBufferAttribute(vertices, c));
    center.multiplyScalar(1 / 3).applyMatrix4(matrix);
    const { x, y, z } = center;
    if ((name === 'Details' || name === 'Metal') && Math.abs(x) < .146 && z > -1.494 && z < -1.199 &&
        y > 1.14 && y < 2.958) continue;
    // 七根底梁按 70 cm 间距横跨车架。避免把相邻的纵梁、油箱和挡泥板也抬起。
    const crossmember = name === 'Details' && y > 1.134 && y < 1.255 && z > -.88 && z < 3.44 &&
      Math.abs(z + .82 - Math.round((z + .82) / .7) * .7) < .057;
    const bed = (y >= 1.204 && z >= -1.23) || (y > 3.197 && z >= -2.145)
      || (Math.abs(x) > 1.036 && y > 2.325 && z > -1.602 && z > -1.228 - (y - 2.33) * .43)
      || crossmember;
    (bed ? moving : fixed).push(a, b, c);
  }
  if (!moving.length) return null;
  const subset = (list: number[]) => {
    const part = new THREE.BufferGeometry().setIndex(list);
    for (const [attrName, attr] of Object.entries(geometry.attributes)) part.setAttribute(attrName, attr);
    return part;
  };
  return { fixed: subset(fixed), door: subset(moving) };
}

/** 切出重卡货斗尾端的后挡板，随举升按重力向外掀开。 */
function splitTailboard(geometry: THREE.BufferGeometry, matrix: THREE.Matrix4): Pieces | null {
  const vertices = geometry.getAttribute('position'), indices = geometry.index;
  const moving: number[] = [], fixed: number[] = [];
  const center = new THREE.Vector3(), p = new THREE.Vector3();
  const count = indices?.count ?? vertices.count;
  for (let i = 0; i < count; i += 3) {
    const a = indices?.getX(i) ?? i, b = indices?.getX(i + 1) ?? i + 1, c = indices?.getX(i + 2) ?? i + 2;
    center.fromBufferAttribute(vertices, a).add(p.fromBufferAttribute(vertices, b)).add(p.fromBufferAttribute(vertices, c));
    center.multiplyScalar(1 / 3).applyMatrix4(matrix);
    const tail = center.z >= 3.58 && center.y >= 1.32 && center.y <= 2.78 && Math.abs(center.x) <= 1.18;
    (tail ? moving : fixed).push(a, b, c);
  }
  if (!moving.length) return null;
  const subset = (list: number[]) => {
    const part = new THREE.BufferGeometry().setIndex(list);
    for (const [attrName, attr] of Object.entries(geometry.attributes)) part.setAttribute(attrName, attr);
    return part;
  };
  return { fixed: subset(fixed), door: subset(moving) };
}

const plane = (x: number, y: number, z: number, d: number) => new THREE.Plane(new THREE.Vector3(x, y, z), d);

function panelCut(id: GarageModel, kind: GaragePanel) {
  if (kind === 'bed') {
    return { pivot: bedPivot.clone(), names: /^(Coachwork|Canvas|Metal|Details|Rubber)$/, planes: [] as THREE.Plane[] };
  }
  if (kind === 'hood' && id !== 'heavy-truck') {
    const { nose, pivot, height, rise, width, taper } = bonnets[id];
    return {
      pivot: new THREE.Vector3(0, height, pivot),
      names: /^(Coachwork|Accent|Chrome|Details|Trim|Moulding)$/,
      planes: [
        plane(0, 0, 1, -nose), plane(0, 0, -1, pivot),
        plane(1, 0, taper, width - taper * pivot), plane(-1, 0, taper, width - taper * pivot),
        plane(0, 1, -rise, -height + rise * pivot + .056), plane(0, -1, rise, height - rise * pivot + .102),
      ],
    };
  }
  if (kind === 'trunk' && id !== 'heavy-truck') {
    const t = trunks[id];
    const names = t.tailgate
      ? /^(Coachwork|Accent|Glass|Chrome|Details|Trim|Moulding|Tail|TailKoi|Backup|Plate|Rubber)$/
      : /^(Coachwork|Chrome|Details|Trim|Moulding|Tail|LED_Red|Stop_lamp|Lens_Smoke|Ruby|Backup|Plate)$/;
    return {
      pivot: new THREE.Vector3(0, t.pivotY, t.pivotZ),
      names,
      planes: [
        plane(0, 0, 1, -t.pivotZ),
        plane(0, 0, -1, t.tailZ + .08),
        plane(0, 1, 0, -t.sillY),
        plane(0, -1, 0, t.pivotY + .18),
        plane(1, 0, -t.taper, t.width + t.taper * t.pivotZ),
        plane(-1, 0, -t.taper, t.width + t.taper * t.pivotZ),
      ],
    };
  }
  const names = /^(Coachwork|Glass|Accent|Chrome|Details|Trim|Interior|Moulding|Mirror|Metal|Rubber)$/;
  if (kind === 'slider' || kind === 'slider_l') {
    const sign = kind === 'slider' ? 1 : -1;
    const { x, front, rear, inner, sill, roof } = passengerDoor;
    return {
      pivot: new THREE.Vector3(sign * x, 0, front),
      names,
      planes: [
        plane(sign, 0, 0, -inner), plane(0, 1, 0, -sill), plane(0, -1, 0, roof),
        plane(0, 0, 1, -front), plane(0, 0, -1, rear),
      ],
    };
  }
  const isRight = kind === 'door_r' || kind === 'door_rr';
  const isRear = kind === 'door_rl' || kind === 'door_rr';
  const base = isRear ? (rearJambs[id] ?? jambs[id]) : jambs[id];
  const sign = isRight ? 1 : -1;
  const x = sign * Math.abs(base.x);
  return {
    pivot: new THREE.Vector3(x, 0, base.front),
    names,
    planes: [
      plane(sign, 0, 0, -base.inner),
      plane(0, 1, 0, -base.sill),
      plane(0, -1, 0, base.roof),
      plane(0, 0, 1, -base.front),
      plane(0, 0, -1, base.rear),
      plane(0, -1, base.slope, base.belt - base.slope * base.front),
    ],
  };
}

function applyPanelPose(
  hinge: THREE.Group,
  rest: THREE.Vector3,
  id: GarageModel,
  kind: GaragePanel,
  progress: number,
  tailboard?: THREE.Group,
): void {
  if (kind === 'slider' || kind === 'slider_l') {
    const sign = kind === 'slider' ? 1 : -1;
    hinge.position.x = rest.x + sign * .208 * THREE.MathUtils.smoothstep(progress, 0, .28);
    hinge.position.z = rest.z + 1.137 * THREE.MathUtils.smoothstep(progress, .13, 1);
  } else if (kind === 'door' || kind === 'door_rl') {
    hinge.rotation.y = -(kind === 'door_rl' ? 1.05 : 1.17) * progress;
  } else if (kind === 'door_r' || kind === 'door_rr') {
    hinge.rotation.y = (kind === 'door_rr' ? 1.05 : 1.17) * progress;
  } else if (kind === 'trunk' && id !== 'heavy-truck') {
    hinge.rotation.x = trunks[id].angle * progress;
  } else if (kind === 'bed') {
    hinge.rotation.x = .54 * progress;
    if (tailboard) tailboard.rotation.x = -.52 * THREE.MathUtils.smoothstep(progress, .18, 1);
  } else {
    hinge.rotation.x = 1.15 * progress;
  }
}

function hasMoldedHood(model: THREE.Group, id: GarageModel): boolean {
  if (id === 'heavy-truck') return false;
  let found = false;
  model.traverseVisible(node => {
    if (node instanceof THREE.Mesh && node.name === 'HoodPanel') found = true;
  });
  return found;
}

function hoodMoldedPivotZ(id: GarageModel): number {
  if (id === 'su7') return -.943;
  if (id === 'sedan-v1') return -1.109;
  return id === 'macaron' ? bonnets.macaron.pivot : bonnets.v800.pivot;
}

export function openGaragePanel(model: THREE.Group, id: GarageModel, kind: GaragePanel, manual = true) {
  if (!vehicleAssets[id].panels.includes(kind)) return;
  const { pivot, names, planes } = panelCut(id, kind);
  const molded = kind === 'hood' && hasMoldedHood(model, id);
  const lifted: THREE.Mesh[] = [];
  if (molded) pivot.z = hoodMoldedPivotZ(id);
  const hinge = new THREE.Group();
  hinge.name = kind === 'door' ? 'DriverDoor' : 'Garage_' + kind;
  hinge.position.copy(pivot).sub(model.position);
  const originals = new Map<THREE.Mesh, THREE.BufferGeometry>();
  const backing = manual ? new THREE.MeshStandardMaterial({ color: 0x2b3238, roughness: .71, side: THREE.BackSide }) : undefined;
  model.updateMatrixWorld(true);
  model.traverseVisible(mesh => {
    if (!(mesh instanceof THREE.Mesh) || !(mesh.material instanceof THREE.Material) ||
        !(molded ? /^(HoodPanel|HoodBadge)$/.test(mesh.name) : names.test(mesh.name))) return;
    if (molded) {
      lifted.push(mesh);
      mesh.visible = false;
      const panel = new THREE.Mesh(mesh.geometry, mesh.material);
      panel.applyMatrix4(mesh.matrixWorld);
      panel.position.sub(pivot);
      if (backing && mesh.name === 'HoodPanel') panel.add(new THREE.Mesh(mesh.geometry, backing));
      hinge.add(panel);
      return;
    }
    const geometry = mesh.geometry;
    let variants = cache.get(geometry);
    if (!variants) cache.set(geometry, variants = new Map());
    const key = id + '/' + kind + '/' + mesh.matrixWorld.elements.join(',');
    if (!variants.has(key)) {
      variants.set(key, kind === 'bed' ? splitBed(geometry, mesh.matrixWorld, mesh.name) : split(geometry, mesh.matrixWorld, planes));
    }
    const pieces = variants.get(key);
    if (!pieces) return;
    originals.set(mesh, geometry);
    mesh.geometry = pieces.fixed;
    const panel = new THREE.Mesh(pieces.door, mesh.material);
    panel.applyMatrix4(mesh.matrixWorld);
    panel.position.sub(pivot);
    if (backing && (mesh.name === 'Coachwork' || mesh.name === 'Accent')) {
      panel.add(new THREE.Mesh(pieces.door, backing));
    }
    hinge.add(panel);
  });
  if (!hinge.children.length) {
    backing?.dispose();
    return;
  }
  model.add(hinge);
  const details = manual ? panelDetails(model, hinge, pivot, id, kind) : undefined;
  const rest = hinge.position.clone();
  return {
    kind,
    set(progress: number): void {
      applyPanelPose(hinge, rest, id, kind, progress);
      details?.update();
    },
    close(): void {
      details?.dispose();
      backing?.dispose();
      model.remove(hinge);
      for (const mesh of lifted) mesh.visible = true;
      for (const [mesh, geometry] of originals) mesh.geometry = geometry;
    },
  };
}

/** 上下车动画继续使用原有时序，和手动查看共用同一套门缝。 */
export function openDriverDoor(model: THREE.Group, id: GarageModel) {
  const door = openGaragePanel(model, id, 'door', false);
  if (!door) return;
  return {
    update(age: number): void {
      const ease = THREE.MathUtils.smoothstep;
      door.set(ease(age, 0, .38) * (1 - ease(age, 1, doorDuration)));
    },
    close: door.close,
  };
}

interface MountedPanel {
  kind: GaragePanel;
  hinge: THREE.Group;
  rest: THREE.Vector3;
  tailboard?: THREE.Group;
  details?: ReturnType<typeof panelDetails>;
  progress: number;
  lastFrame: number;
}

interface AeroBinding {
  node: THREE.Object3D;
  parent: THREE.Object3D;
  localPos: THREE.Vector3;
  localQuat: THREE.Quaternion;
  host: THREE.Group;
}

/**
 * 车库多部件同时开合控制器。
 * 支持门、前备箱/机盖、后备箱/尾门与重卡货斗任意组合独立开关，
 * 自动联动 SU7 尾翼与重卡后挡板，且释放所有临时切分缓冲。
 */
export class GaragePanelRig {
  private readonly mounted = new Map<GaragePanel, MountedPanel>();
  private readonly originals = new Map<THREE.Mesh, THREE.BufferGeometry>();
  private readonly matrices = new Map<THREE.Mesh, THREE.Matrix4>();
  private readonly hiddenLifted = new Set<THREE.Mesh>();
  private readonly tempGeos: THREE.BufferGeometry[] = [];
  private readonly aeroBindings: AeroBinding[] = [];
  private backing?: THREE.MeshStandardMaterial;
  private activeKey = '';

  constructor(private readonly model: THREE.Group, private readonly id: GarageModel) {}

  get hasActive(): boolean {
    return this.mounted.size > 0;
  }

  get isAnimating(): boolean {
    for (const item of this.mounted.values()) {
      if (item.progress > 0 && item.progress < 1) return true;
    }
    return false;
  }

  progressOf(kind: GaragePanel): number {
    return this.mounted.get(kind)?.progress ?? 0;
  }

  /** 将 SU7 活动尾翼随动同步到尾箱盖内，防止开后备箱时尾翼悬空或穿模。 */
  syncAero(pairs: readonly { source: THREE.Object3D; copy: THREE.Object3D }[]): void {
    for (const { source, copy } of pairs) {
      copy.visible = source.visible;
      copy.position.copy(source.position);
      copy.quaternion.copy(source.quaternion);
    }
  }

  sync(desired: readonly GaragePanel[], now: number, still: boolean): void {
    const valid = desired.filter(k => vehicleAssets[this.id].panels.includes(k));
    const desiredSet = new Set(valid);
    // 正在关闭的部件在 progress 回到 0 之前继续保留。
    const needed = new Set<GaragePanel>(valid);
    for (const [kind, item] of this.mounted) {
      if (item.progress > 0) needed.add(kind);
    }
    const nextKey = [...needed].sort().join(',');
    if (nextKey !== this.activeKey) {
      this.rebuild(needed, now);
    }

    let removedAny = false;
    for (const [kind, item] of this.mounted) {
      const open = desiredSet.has(kind);
      const duration = kind === 'bed' ? 1280 : kind === 'slider' || kind === 'slider_l' ? 820 : kind === 'trunk' ? 760 : 560;
      const delta = Math.max(0, (now - item.lastFrame) / duration);
      item.lastFrame = now;
      item.progress = still ? Number(open) : THREE.MathUtils.clamp(item.progress + (open ? delta : -delta), 0, 1);
      applyPanelPose(item.hinge, item.rest, this.id, kind, THREE.MathUtils.smoothstep(item.progress, 0, 1), item.tailboard);
      item.details?.update();
      if (!open && item.progress <= 0) removedAny = true;
    }
    if (removedAny) {
      const remaining = new Set<GaragePanel>();
      for (const [kind, item] of this.mounted) {
        if (desiredSet.has(kind) || item.progress > 0) remaining.add(kind);
      }
      this.rebuild(remaining, now);
    }
  }

  private restoreMeshes(): void {
    for (const b of this.aeroBindings) {
      b.parent.add(b.node);
      b.node.position.copy(b.localPos);
      b.node.quaternion.copy(b.localQuat);
    }
    this.aeroBindings.length = 0;
    for (const item of this.mounted.values()) {
      item.details?.dispose();
      item.hinge.removeFromParent();
    }
    for (const mesh of this.hiddenLifted) mesh.visible = true;
    this.hiddenLifted.clear();
    for (const [mesh, geo] of this.originals) mesh.geometry = geo;
    this.originals.clear();
    for (const geo of this.tempGeos) geo.dispose();
    this.tempGeos.length = 0;
    this.backing?.dispose();
    this.backing = undefined;
  }

  private rebuild(needed: Set<GaragePanel>, now: number): void {
    const savedProgress = new Map<GaragePanel, number>();
    for (const [kind, item] of this.mounted) savedProgress.set(kind, item.progress);
    this.restoreMeshes();
    this.mounted.clear();
    this.activeKey = [...needed].sort().join(',');
    if (!needed.size) return;

    this.backing = new THREE.MeshStandardMaterial({ color: 0x2b3238, roughness: .72, side: THREE.BackSide });
    this.model.updateMatrixWorld(true);
    const moldedHood = needed.has('hood') && hasMoldedHood(this.model, this.id);

    const panelsList = [...needed];
    const cuts = new Map<GaragePanel, ReturnType<typeof panelCut>>();
    const hinges = new Map<GaragePanel, { hinge: THREE.Group; tailboard?: THREE.Group; pivot: THREE.Vector3 }>();
    for (const kind of panelsList) {
      const cut = panelCut(this.id, kind);
      if (kind === 'hood' && moldedHood) cut.pivot.z = hoodMoldedPivotZ(this.id);
      cuts.set(kind, cut);
      const hinge = new THREE.Group();
      hinge.name = kind === 'door' ? 'DriverDoor' : 'Garage_' + kind;
      hinge.position.copy(cut.pivot).sub(this.model.position);
      let tailboard: THREE.Group | undefined;
      if (kind === 'bed') {
        tailboard = new THREE.Group();
        tailboard.name = 'Garage_tailboard';
        tailboard.position.copy(tailboardPivot).sub(cut.pivot);
        hinge.add(tailboard);
      }
      hinges.set(kind, { hinge, tailboard, pivot: cut.pivot });
    }

    // 收集原始车身网格，依次按需要开启的部位切分，避免多次覆盖损坏原几何。
    const meshes: THREE.Mesh[] = [];
    this.model.traverseVisible(node => {
      if (node instanceof THREE.Mesh && node.material instanceof THREE.Material && !node.name.startsWith('Garage')) {
        meshes.push(node);
      }
    });

    const single = panelsList.length === 1;
    for (const mesh of meshes) {
      if (moldedHood && /^(HoodPanel|HoodBadge)$/.test(mesh.name)) {
        const { hinge, pivot } = hinges.get('hood')!;
        mesh.visible = false;
        this.hiddenLifted.add(mesh);
        const clone = new THREE.Mesh(mesh.geometry, mesh.material);
        clone.applyMatrix4(mesh.matrixWorld);
        clone.position.sub(pivot);
        if (mesh.name === 'HoodPanel') clone.add(new THREE.Mesh(mesh.geometry, this.backing));
        hinge.add(clone);
        continue;
      }

      const origGeo = mesh.geometry;
      const worldMat = this.matrices.get(mesh) ?? mesh.matrixWorld.clone();
      this.matrices.set(mesh, worldMat);
      let currentGeo = origGeo;
      let modified = false;

      for (const kind of panelsList) {
        if (kind === 'hood' && moldedHood) continue;
        const cut = cuts.get(kind)!;
        if (!cut.names.test(mesh.name)) continue;

        let pieces: Pieces | null;
        if (single && currentGeo === origGeo) {
          let variants = cache.get(origGeo);
          if (!variants) cache.set(origGeo, variants = new Map());
          const key = this.id + '/' + kind + '/' + worldMat.elements.join(',');
          if (!variants.has(key)) {
            variants.set(key, kind === 'bed' ? splitBed(origGeo, worldMat, mesh.name) : split(origGeo, worldMat, cut.planes));
          }
          pieces = variants.get(key) ?? null;
        } else {
          pieces = kind === 'bed' ? splitBed(currentGeo, worldMat, mesh.name) : split(currentGeo, worldMat, cut.planes);
          if (pieces) {
            this.tempGeos.push(pieces.fixed, pieces.door);
          }
        }
        if (!pieces) continue;
        currentGeo = pieces.fixed;
        modified = true;

        const { hinge, tailboard, pivot } = hinges.get(kind)!;
        if (kind === 'bed' && tailboard && (mesh.name === 'Coachwork' || mesh.name === 'Details' || mesh.name === 'Metal')) {
          const tb = splitTailboard(pieces.door, worldMat);
          if (tb) {
            this.tempGeos.push(tb.fixed, tb.door);
            const mainPart = new THREE.Mesh(tb.fixed, mesh.material);
            mainPart.applyMatrix4(worldMat);
            mainPart.position.sub(pivot);
            hinge.add(mainPart);
            const boardPart = new THREE.Mesh(tb.door, mesh.material);
            boardPart.applyMatrix4(worldMat);
            boardPart.position.sub(tailboardPivot);
            tailboard.add(boardPart);
            continue;
          }
        }
        const panelMesh = new THREE.Mesh(pieces.door, mesh.material);
        panelMesh.applyMatrix4(worldMat);
        panelMesh.position.sub(pivot);
        if (mesh.name === 'Coachwork' || mesh.name === 'Accent') {
          panelMesh.add(new THREE.Mesh(pieces.door, this.backing));
        }
        hinge.add(panelMesh);
      }

      if (modified) {
        this.originals.set(mesh, origGeo);
        mesh.geometry = currentGeo;
      }
    }

    // SU7 开后备箱时将主动尾翼和连杆随动挂入尾盖铰链。
    if (this.id === 'su7' && needed.has('trunk')) {
      const trunkEntry = hinges.get('trunk')!;
      const host = new THREE.Group();
      host.name = 'TrunkAeroHost';
      // 抵消尾盖铰链到车身壳体原点的偏移，使尾翼在局部坐标中保持原位并随尾盖转动。
      for (const nodeName of SU7_AERO_NODES) {
        const node = this.model.getObjectByName(nodeName);
        if (!node || !node.parent) continue;
        const parent = node.parent;
        if (!host.parent) {
          parent.updateMatrixWorld(true);
          const parentPos = new THREE.Vector3();
          parent.getWorldPosition(parentPos);
          host.position.copy(parentPos).sub(trunkEntry.pivot);
          trunkEntry.hinge.add(host);
        }
        this.aeroBindings.push({
          node,
          parent,
          localPos: node.position.clone(),
          localQuat: node.quaternion.clone(),
          host,
        });
        host.add(node);
      }
    }

    for (const kind of panelsList) {
      const { hinge, tailboard, pivot } = hinges.get(kind)!;
      if (!hinge.children.length) continue;
      this.model.add(hinge);
      const details = panelDetails(this.model, hinge, pivot, this.id, kind);
      const rest = hinge.position.clone();
      const progress = savedProgress.get(kind) ?? 0;
      const item: MountedPanel = { kind, hinge, rest, tailboard, details, progress, lastFrame: now };
      applyPanelPose(hinge, rest, this.id, kind, THREE.MathUtils.smoothstep(progress, 0, 1), tailboard);
      details.update();
      this.mounted.set(kind, item);
    }
  }

  dispose(): void {
    this.restoreMeshes();
    this.mounted.clear();
    this.matrices.clear();
    this.activeKey = '';
  }
}
