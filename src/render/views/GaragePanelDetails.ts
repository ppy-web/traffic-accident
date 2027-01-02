import * as THREE from 'three';
import type { GarageModel, GaragePanel } from '../../app/Garage';
import { StaticBatch } from './StaticBatch';

export interface DoorJamb {
  x: number;
  front: number;
  rear: number;
  sill: number;
  roof: number;
  belt: number;
  slope: number;
  inner: number;
}

export const jambs: Record<GarageModel, DoorJamb> = {
  'sedan-v1': { x: -.858, front: -1.005, rear: .096, sill: .275, roof: 1.388, belt: .976, slope: .51, inner: .644 },
  su7: { x: -.936, front: -.941, rear: .254, sill: .234, roof: 1.359, belt: .948, slope: .52, inner: .688 },
  macaron: { x: -.722, front: -.58, rear: .572, sill: .25, roof: 1.49, belt: .965, slope: 1.34, inner: .55 },
  v800: { x: -.956, front: -1.366, rear: -.246, sill: .245, roof: 1.781, belt: 1.27, slope: .94, inner: .732 },
  'heavy-truck': { x: -1.148, front: -3.493, rear: -2.219, sill: 1.578, roof: 3, belt: 1.925, slope: 6.8, inner: 1.013 },
};

export const rearJambs: Partial<Record<GarageModel, DoorJamb>> = {
  'sedan-v1': { x: -.858, front: .108, rear: 1.045, sill: .275, roof: 1.372, belt: 1.01, slope: -.18, inner: .644 },
  su7: { x: -.936, front: .268, rear: 1.235, sill: .234, roof: 1.345, belt: .98, slope: -.22, inner: .688 },
};

export const passengerDoor = {
  x: .973, front: -.24, rear: 1.055, sill: .248, roof: 1.808, belt: 1.262, inner: .773,
};

// 前盖沿车头到前风挡的坡度截取，含前沿收窄量。尺寸使用展台地面坐标。
export const bonnets = {
  'sedan-v1': { nose: -2.145, pivot: -1.207, height: 1.004, rise: .225, width: .673, taper: .18 },
  su7: { nose: -2.348, pivot: -1.303, height: .971, rise: .256, width: .692, taper: .196 },
  macaron: { nose: -1.377, pivot: -.861, height: .977, rise: .198, width: .61, taper: .12 },
  v800: { nose: -2.627, pivot: -1.824, height: 1.301, rise: .188, width: .797, taper: .149 },
};

export interface TrunkSpec {
  pivotZ: number;
  pivotY: number;
  tailZ: number;
  sillY: number;
  width: number;
  taper: number;
  angle: number;
  tailgate: boolean;
}

// 后备箱与电动尾门尺寸（展台地面坐标，车尾朝 +Z）。
export const trunks: Record<Exclude<GarageModel, 'heavy-truck'>, TrunkSpec> = {
  'sedan-v1': { pivotZ: 1.44, pivotY: 1.04, tailZ: 2.26, sillY: .54, width: .66, taper: .12, angle: -1.16, tailgate: false },
  su7: { pivotZ: 1.66, pivotY: 1.02, tailZ: 2.52, sillY: .64, width: .71, taper: .15, angle: -1.12, tailgate: false },
  macaron: { pivotZ: 1.245, pivotY: 1.53, tailZ: 1.46, sillY: .54, width: .614, taper: .02, angle: -1.41, tailgate: true },
  v800: { pivotZ: 2.52, pivotY: 1.87, tailZ: 2.78, sillY: .54, width: .83, taper: .05, angle: -1.24, tailgate: true },
};

export const bedPivot = new THREE.Vector3(0, 1.194, 3.576);
export const tailboardPivot = new THREE.Vector3(0, 2.705, 3.695);

export interface HotspotAnchor {
  id: GaragePanel | 'cabin';
  pos: readonly [number, number, number];
  normal: readonly [number, number, number];
}

/** 车库环视时的机身直接交互热区（地面局部坐标）。 */
export function panelHotspots(id: GarageModel): readonly HotspotAnchor[] {
  const d = jambs[id];
  const list: HotspotAnchor[] = [
    { id: 'door', pos: [d.x - .06, (d.sill + d.belt) * .56, (d.front + d.rear) * .52], normal: [-1, .15, 0] },
    { id: 'door_r', pos: [-d.x + .06, (d.sill + d.belt) * .56, (d.front + d.rear) * .52], normal: [1, .15, 0] },
    { id: 'cabin', pos: [d.x * .42, d.roof + .08, (d.front + d.rear) * .48], normal: [-.35, 1, -.25] },
  ];
  if (id === 'v800') {
    list.push(
      { id: 'slider', pos: [passengerDoor.x + .06, 1.05, .36], normal: [1, .1, 0] },
      { id: 'slider_l', pos: [-passengerDoor.x - .06, 1.05, .36], normal: [-1, .1, 0] },
    );
  }
  if (id !== 'heavy-truck') {
    const h = bonnets[id];
    const t = trunks[id];
    list.push(
      { id: 'hood', pos: [0, h.height - .02, (h.nose + h.pivot) * .5], normal: [0, .85, -.52] },
      { id: 'trunk', pos: [0, t.tailgate ? 1.18 : t.pivotY - .06, t.tailZ - .08], normal: [0, .35, .94] },
    );
  } else {
    list.push({ id: 'bed', pos: [0, 2.35, 3.68], normal: [0, .3, .95] });
  }
  return list;
}

type Hood = typeof bonnets.su7;
type Ram = { base: THREE.Vector3; top: THREE.Vector3; radius: number; stages: number };
const trimCol = 0x263039, alloyCol = 0xb0bec8, sealCol = 0x10151b, feltCol = 0x1c2228;
const up = new THREE.Vector3(0, 1, 0);

interface DetailBatches {
  bodyTrim: StaticBatch;
  bodyFelt: StaticBatch;
  bodyAlloy: StaticBatch;
  lidTrim: StaticBatch;
  lidFelt: StaticBatch;
  lidAlloy: StaticBatch;
  lamp: StaticBatch;
}

function doorSpecFor(id: GarageModel, kind: GaragePanel): { spec: DoorJamb; slider: boolean } {
  if (kind === 'slider') {
    return { spec: { ...passengerDoor, slope: 0 }, slider: true };
  }
  if (kind === 'slider_l') {
    return { spec: { ...passengerDoor, x: -passengerDoor.x, slope: 0 }, slider: true };
  }
  if (kind === 'door_r') {
    const base = jambs[id];
    return { spec: { ...base, x: -base.x }, slider: false };
  }
  if (kind === 'door_rl') {
    const base = rearJambs[id] ?? jambs[id];
    return { spec: base, slider: false };
  }
  if (kind === 'door_rr') {
    const base = rearJambs[id] ?? jambs[id];
    return { spec: { ...base, x: -base.x }, slider: false };
  }
  return { spec: jambs[id], slider: false };
}

function doorTrim(b: DetailBatches, id: GarageModel, kind: GaragePanel): void {
  const { spec, slider } = doorSpecFor(id, kind);
  const { x, front, rear, sill, belt, inner } = spec;
  const s = Math.sign(x), mid = (front + rear) / 2, depth = rear - front;
  const width = Math.abs(x) - inner;
  const height = belt - sill;
  const inset = x - s * .088;
  // 门内衬、扶手、拉手、密封胶条与金属踏板。
  b.lidTrim.box(trimCol, x - s * .043, sill + .056, mid, .074, .108, depth - .052);
  b.lidTrim.box(trimCol, inset, (belt + sill) / 2 - .02, mid, .038, height * .77, depth * .87);
  b.lidTrim.box(id === 'v800' ? 0xc2a47c : 0x48545c, inset - s * .045, belt - height * .34, mid, .081, .047, depth * .73);
  b.lidAlloy.box(alloyCol, inset - s * .05, belt - height * .23, mid - depth * .21, .032, .022, depth * .18);
  for (const end of [front + .029, rear - .029]) {
    b.lidFelt.box(sealCol, x - s * .064, sill + height * .46, end, .049, height * .83, .027);
  }
  b.bodyFelt.box(sealCol, x - s * width * .56, sill - .008, mid, width * .98, .044, depth);
  b.bodyAlloy.box(alloyCol, x - s * .071, sill + .018, mid, .069, .008, depth * .72);
  if (slider) {
    b.bodyTrim.box(trimCol, s * .94, .376, mid, .184, .073, depth - .06);
    b.bodyTrim.box(trimCol, s * .857, .561, mid, .169, .064, depth - .06);
    for (const [a, c] of [[.94, .418], [.857, .598]] as const) {
      for (const k of [-1, 0, 1]) b.bodyAlloy.box(alloyCol, s * a + k * .041, c, mid, .022, .01, depth - .12);
    }
    b.bodyFelt.box(sealCol, s * .983, 1.104, 1.576, .024, .035, 1.18);
    b.bodyAlloy.box(alloyCol, s * .975, .236, .51, .037, .024, 1.59);
    for (const y of [.287, 1.115]) b.lidAlloy.box(alloyCol, s * .917, y, rear - .062, .156, .042, .042);
  } else {
    for (const h of [.22, .73]) b.bodyAlloy.box(alloyCol, x - s * .065, sill + height * h, front + .026, .076, .068, .059);
  }
}

function underHood(b: DetailBatches, h: Hood, electric: boolean, rams: Ram[]): void {
  const { nose, pivot, height, rise, width, taper } = h;
  const length = pivot - nose, mid = (nose + pivot) / 2;
  const top = (z: number) => height + (z - pivot) * rise;
  const y = top(nose) - .076;
  const w = width - length * taper;
  b.bodyFelt.box(sealCol, 0, y - .135, mid, 2 * width, .22, length + .015);
  b.bodyTrim.box(trimCol, 0, y - .02, nose + .025, w * 2, .087, .079);
  b.bodyTrim.box(trimCol, 0, height - .203, pivot - .062, width * 2, .289, .136);
  const cap = new THREE.CylinderGeometry(1, 1, 1, 16);
  for (const sign of [-1, 1]) {
    const fx = (w - .031) * sign, rx = (width - .038) * sign;
    b.bodyTrim.beam(trimCol, [fx, top(nose) - .075, nose], [rx, height - .075, pivot], .09, .09);
    b.bodyFelt.beam(sealCol, [fx, top(nose) - .036, nose], [rx, height - .036, pivot], .018);
    b.bodyTrim.box(trimCol, sign * (w + .026), y - .044, mid, .178, .132, length - .06);
    b.lidTrim.beam(trimCol, [sign * w * .65, top(nose) - .03, nose + .085], [sign * .13, height - .058, pivot - .064], .032);
    b.lidTrim.beam(trimCol, [sign * w * .76, top(nose) - .021, nose + .062], [sign * width * .78, height - .034, pivot - .052], .038);
    const x = sign * (w - .005);
    rams.push({
      base: new THREE.Vector3(x, top(mid) - .126, mid + .091),
      top: new THREE.Vector3(x, top(nose + .16) - .024, nose + .16),
      radius: .014,
      stages: 2,
    });
    b.bodyAlloy.add(cap, alloyCol, rx * .74, top(mid) - .093, mid + .18, .083, .06, .083);
    b.bodyTrim.add(cap, trimCol, rx * .74, top(mid) - .055, mid + .18, .038, .025, .038);
  }
  // 机盖内侧隔音棉与横梁。
  b.lidFelt.box(feltCol, 0, top(mid) - .038, mid, w * 1.44, .016, length * .64);
  for (const z of [nose + .097, mid, pivot - .098]) {
    b.lidTrim.box(trimCol, 0, top(z) - .037, z, (width + (z - pivot) * taper) * 1.48, .018, .036);
  }
  b.lidAlloy.box(alloyCol, 0, top(nose) - .014, nose + .054, .074, .043, .023);
  if (electric) {
    // SU7 电动前备箱：植绒内衬、防滑筋、照明灯条与随车充电包。
    b.bodyFelt.box(0x212830, 0, y - .035, mid, w * 1.75, .029, length * .78);
    for (const sign of [-1, 1]) {
      b.bodyTrim.box(trimCol, sign * w * .84, y + .022, mid, .062, .135, length * .78);
      b.bodyTrim.box(trimCol, 0, y + .022, mid + sign * length * .36, w * 1.72, .135, .068);
      b.bodyFelt.box(sealCol, sign * w * .84, y + .094, mid, .029, .013, length * .76);
      b.bodyFelt.box(sealCol, 0, y + .094, mid + sign * length * .36, w * 1.72, .013, .028);
    }
    for (let i = -3; i <= 3; i++) b.bodyFelt.box(0x36404a, i * .083, y - .016, mid, .023, .01, length * .54);
    b.bodyAlloy.box(alloyCol, 0, y + .038, nose + .051, .135, .032, .039);
    // 前备箱随车收纳包与白色照明小灯。
    b.bodyTrim.box(0x1f2832, -w * .36, y + .026, mid + .04, .28, .085, .22);
    b.bodyTrim.box(0xf4c430, -w * .36, y + .071, mid + .04, .18, .012, .06);
    b.lamp.box(0xf4fbff, 0, y + .082, pivot - .14, .22, .016, .022);
  } else {
    // 燃油/混动发动机舱：金属散热筋、护板、蓄电池、冷却液壶与机油盖。
    b.bodyAlloy.box(0x5b6670, 0, y + .034, mid, .553, .15, length * .56);
    b.bodyTrim.box(trimCol, 0, y + .12, mid, .482, .052, length * .49);
    for (let i = -2; i <= 2; i++) b.bodyAlloy.box(alloyCol, i * .065, y + .151, mid, .018, .008, length * .36);
    b.bodyTrim.box(trimCol, -w * .71, y + .038, mid, .183, .155, .284);
    b.bodyTrim.box(0xc83822, -w * .71, y + .129, mid - .09, .07, .03, .052);
    b.bodyTrim.box(0xe2e2da, w * .712, y + .047, mid - .072, .143, .124, .195);
    b.bodyTrim.add(cap, 0x327fba, w * .712, y + .122, mid - .072, .047, .034, .047);
    b.bodyTrim.add(cap, 0xe1aa3e, .189, y + .155, mid - .11, .027, .017, .027);
    b.bodyFelt.beam(sealCol, [-w * .73, y + .087, mid - .16], [-.143, y + .074, nose + .115], .054);
    b.bodyFelt.beam(sealCol, [-.143, y + .074, nose + .115], [.05, y + .065, mid - .178], .054);
  }
  cap.dispose();
}

function rearTrunk(b: DetailBatches, id: Exclude<GarageModel, 'heavy-truck'>, rams: Ram[]): void {
  const t = trunks[id];
  const floorY = t.sillY + .035;
  const depth = id === 'macaron' ? .32 : t.tailgate ? .78 : t.tailZ - t.pivotZ + .12;
  const backZ = t.tailZ - .09;
  const frontZ = backZ - depth;
  const midZ = (frontZ + backZ) * .5;
  const carpet = id === 'v800' ? 0x3d352e : 0x1d232a;
  const seatBack = id === 'v800' ? 0xc2b4a1 : 0x252d35;

  // 植绒底板、左右轮包壁、后排靠背与门槛不锈钢护板。
  b.bodyFelt.box(carpet, 0, floorY, midZ, t.width * 1.92, .04, depth);
  b.bodyAlloy.box(alloyCol, 0, floorY + .024, backZ + .02, t.width * 1.56, .018, .055);
  b.bodyAlloy.box(alloyCol, 0, floorY + .04, backZ + .03, .11, .036, .032);
  b.bodyFelt.box(seatBack, 0, floorY + (t.tailgate ? .48 : .27), frontZ, t.width * 1.78, t.tailgate ? .88 : .52, .09);
  if (id === 'v800') {
    // 尊界 V800 三排座椅头枕与独立靠背分缝。
    for (const sx of [-.42, 0, .42]) {
      b.bodyTrim.box(seatBack, sx, floorY + .98, frontZ + .01, .24, .18, .09);
    }
  }
  for (const s of [-1, 1]) {
    const wallH = t.tailgate ? .64 : .24;
    const wallX = s * (t.width - (t.tailgate ? .06 : .11));
    b.bodyFelt.box(carpet, wallX, floorY + wallH * .5 + .01, midZ, .06, wallH, depth * .92);
    b.bodyFelt.box(sealCol, wallX, t.tailgate ? (t.pivotY + t.sillY) / 2 : floorY + wallH + .01, t.tailgate ? t.tailZ - .14 : midZ + .06,
      .024, t.tailgate ? t.pivotY - t.sillY : .024, t.tailgate ? .035 : depth * .78);
    const rx = s * (t.width - .09);
    if (t.tailgate) {
      rams.push({
        base: new THREE.Vector3(rx, t.sillY + .52, t.tailZ - .18),
        top: new THREE.Vector3(rx, t.pivotY - .48, t.tailZ - .09),
        radius: .016,
        stages: 2,
      });
    } else {
      rams.push({
        base: new THREE.Vector3(rx, t.sillY + .16, t.pivotZ + .14),
        top: new THREE.Vector3(rx, t.pivotY - .05, t.pivotZ + .34),
        radius: .013,
        stages: 2,
      });
    }
  }
  // 备胎盖拉手、红色三角警示牌与尾箱照明灯条。
  b.bodyTrim.box(0x2f3942, 0, floorY + .024, midZ + .06, t.width * 1.1, .012, depth * .58);
  b.bodyTrim.box(0xd93025, t.width * .42, floorY + .055, midZ + .08, .28, .048, .065);
  b.lamp.box(id === 'v800' ? 0xfff1d6 : 0xf2faff, 0, floorY + (t.tailgate ? .84 : .44), frontZ + .09, .24, .018, .024);

  // 盖板/尾门内侧植绒衬板与锁钩。
  if (t.tailgate) {
    b.lidFelt.box(feltCol, 0, (t.sillY + t.pivotY) * .5 - .12, t.tailZ - .11, t.width * 1.66, .62, .045);
    b.lidAlloy.box(alloyCol, 0, t.sillY + .06, t.tailZ - .09, .09, .036, .035);
    b.lamp.box(0xfff1d6, 0, t.sillY + .12, t.tailZ - .12, .22, .016, .02);
  } else {
    b.lidFelt.box(feltCol, 0, t.pivotY - .04, (t.pivotZ + t.tailZ) * .5, t.width * 1.48, .022, (t.tailZ - t.pivotZ) * .72);
    b.lidAlloy.box(alloyCol, 0, t.sillY + .09, t.tailZ - .06, .072, .036, .032);
  }
}

function hoist(b: DetailBatches, rams: Ram[]): void {
  for (const s of [-1, 1]) {
    b.lidTrim.box(0x46505a, s * .474, 1.166, 1.178, .134, .083, 4.832);
    b.bodyTrim.box(trimCol, s * .469, 1.137, 3.53, .198, .114, .303);
    b.bodyTrim.box(trimCol, s * .22, 1.118, -1.345, .104, .217, .37);
  }
  const pin = new THREE.CylinderGeometry(1, 1, 1, 16).rotateZ(Math.PI / 2);
  b.bodyAlloy.add(pin, alloyCol, 0, bedPivot.y, bedPivot.z, .058, 1.38, .058);
  b.bodyAlloy.add(pin, alloyCol, 0, 1.141, -1.346, .078, .61, .078);
  b.lidAlloy.add(pin, alloyCol, 0, 2.949, -1.346, .078, .55, .078);
  b.lidTrim.box(trimCol, 0, 2.981, -1.278, .306, .244, .113);
  pin.dispose();
  rams.push({ base: new THREE.Vector3(0, 1.141, -1.346), top: new THREE.Vector3(0, 2.949, -1.346), radius: .14, stages: 4 });
}

/** 为车库开合部件生成多材质内衬、储物仓与伸缩撑杆。 */
export function panelDetails(
  model: THREE.Group,
  hinge: THREE.Group,
  pivot: THREE.Vector3,
  id: GarageModel,
  kind: GaragePanel,
) {
  const b: DetailBatches = {
    bodyTrim: new StaticBatch(),
    bodyFelt: new StaticBatch(),
    bodyAlloy: new StaticBatch(),
    lidTrim: new StaticBatch(),
    lidFelt: new StaticBatch(),
    lidAlloy: new StaticBatch(),
    lamp: new StaticBatch(),
  };
  const rams: Ram[] = [];
  if (kind === 'bed') hoist(b, rams);
  else if (kind === 'hood' && id !== 'heavy-truck') underHood(b, bonnets[id], id === 'su7', rams);
  else if (kind === 'trunk' && id !== 'heavy-truck') rearTrunk(b, id, rams);
  else doorTrim(b, id, kind);

  const trimMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .46, metalness: .22 });
  const feltMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .9, metalness: .04 });
  const alloyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .26, metalness: .8 });
  const lampMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    emissive: 0xffffff,
    emissiveIntensity: 1.5,
    roughness: .2,
    metalness: 0,
  });

  const frame = new THREE.Group();
  frame.position.copy(model.position).negate();
  const liner = new THREE.Group();
  liner.position.copy(pivot).negate();

  const geos: THREE.BufferGeometry[] = [];
  const attach = (group: THREE.Group, batch: StaticBatch, mat: THREE.Material) => {
    const mesh = batch.mesh(mat);
    if (mesh.geometry.attributes.position && mesh.geometry.attributes.position.count > 0) {
      group.add(mesh);
      geos.push(mesh.geometry);
    } else {
      mesh.geometry.dispose();
    }
  };
  attach(frame, b.bodyTrim, trimMat);
  attach(frame, b.bodyFelt, feltMat);
  attach(frame, b.bodyAlloy, alloyMat);
  attach(frame, b.lamp, lampMat);
  attach(liner, b.lidTrim, trimMat);
  attach(liner, b.lidFelt, feltMat);
  attach(liner, b.lidAlloy, alloyMat);

  model.add(frame);
  hinge.add(liner);

  const rod = rams.length ? new THREE.CylinderGeometry(1, 1, 1, 14) : undefined;
  const paints = rams.length
    ? [trimCol, alloyCol].map((color, idx) => new THREE.MeshStandardMaterial({
      color,
      metalness: idx === 0 ? .5 : .85,
      roughness: idx === 0 ? .36 : .2,
    }))
    : [];
  const struts = rams.map(({ base, top, radius, stages }) => {
    const tubes = Array.from({ length: stages }, (_, i) => {
      const mesh = new THREE.Mesh(rod!, paints[Number(i > 0)]!);
      mesh.scale.x = mesh.scale.z = radius * (1 - i * .62 / (stages - 1));
      frame.add(mesh);
      return mesh;
    });
    const sleeve = base.distanceTo(top) * .78;
    const axis = new THREE.Vector3(), anchor = top.clone().sub(pivot);
    return () => {
      axis.copy(anchor).applyQuaternion(hinge.quaternion).add(pivot).sub(base);
      const length = axis.length();
      if (length < 1e-4) return;
      axis.normalize();
      tubes.forEach((mesh, i) => {
        mesh.scale.y = Math.min(length, Math.max(sleeve, length / stages + .009));
        mesh.position.copy(base).addScaledVector(axis, mesh.scale.y / 2 + (length - mesh.scale.y) * i / (stages - 1));
        mesh.quaternion.setFromUnitVectors(up, axis);
      });
    };
  });

  return {
    update() {
      for (const move of struts) move();
    },
    dispose() {
      frame.removeFromParent();
      liner.removeFromParent();
      for (const geo of geos) geo.dispose();
      trimMat.dispose();
      feltMat.dispose();
      alloyMat.dispose();
      lampMat.dispose();
      rod?.dispose();
      for (const paint of paints) paint.dispose();
    },
  };
}
