import * as THREE from 'three';
import type { SimReadonlyState } from '../../core/Simulation';
import type { ItemKind } from '../../core/combat/CombatSystem';
import { vehicleHeight, vehicleWidth } from '../../core/traffic/TrafficSystem';
import { cargoHeight } from '../../core/combat/BossCargo';
import { DriftSmoke, obstacle } from './BossVehicles';
import { MilkFrogMesh } from './MilkFrogMesh';
import { StaticBatch } from './StaticBatch';

const unlit = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
const ring = new THREE.RingGeometry(.92, 1, 32).rotateX(-Math.PI / 2);
const ground = new THREE.MeshBasicMaterial({ color: 0xffda43, transparent: true, opacity: .72, depthWrite: false });
const cube = new THREE.BoxGeometry(1.52, 1.52, 1.52);
const sides = new THREE.EdgesGeometry(cube);
const edge = new THREE.LineBasicMaterial({ color: 0xfff49a, toneMapped: false });
const empDome = new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2);
const empRing = new THREE.RingGeometry(0.76, 1, 36).rotateX(-Math.PI / 2);
let supplyMatCache: THREE.MeshBasicMaterial | null = null;
let missileGeoCache: THREE.BufferGeometry | null = null;

function getSupplyMaterial(): THREE.MeshBasicMaterial {
  if (!supplyMatCache) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const pen = canvas.getContext('2d')!;
    pen.fillStyle = '#ffd449';
    pen.fillRect(0, 0, 128, 128);
    pen.fillStyle = '#142c42';
    pen.fillRect(7, 7, 114, 114);
    pen.fillStyle = '#ffe260';
    pen.textAlign = 'center';
    pen.font = 'bold 108px sans-serif';
    pen.fillText('?', 64, 103);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    supplyMatCache = new THREE.MeshBasicMaterial({ map, toneMapped: false });
  }
  return supplyMatCache;
}

function getMissileGeometry(): THREE.BufferGeometry {
  if (!missileGeoCache) {
    const batch = new StaticBatch();
    const barrel = new THREE.CylinderGeometry(.32, .34, 2.85, 10).rotateX(Math.PI / 2);
    batch.add(barrel, 0xffede1, 0, 1.35, 0);
    batch.add(new THREE.ConeGeometry(.36, 1.15, 10).rotateX(-Math.PI / 2), 0xff3b22, 0, 1.35, -1.95);
    batch.add(new THREE.ConeGeometry(.36, 3.6, 10).rotateX(Math.PI / 2), 0xffbe22, 0, 1.35, 3.15);
    batch.add(new THREE.TorusGeometry(0.55, 0.08, 6, 16), 0xff7020, 0, 1.35, 0.9);
    batch.box(0xff3020, 0, 1.35, 1.15, 1.45, .14, .85);
    batch.box(0xff3020, 0, 1.35, 1.15, .14, 1.45, .85);
    missileGeoCache = batch.geometry();
  }
  return missileGeoCache;
}

function supply() {
  const group = new THREE.Group();
  const box = new THREE.Mesh(cube, getSupplyMaterial());
  box.add(new THREE.LineSegments(sides, edge));
  const light = new THREE.Mesh(ring, ground);
  light.position.y = .06;
  group.add(box, light);
  return group;
}

function projectile(kind: ItemKind): THREE.Object3D {
  if (kind === 'grapple-net') {
    const net = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshBasicMaterial({
      color: 0x3cf7ff, wireframe: true, transparent: true, opacity: 0.82, depthWrite: false, toneMapped: false,
    }));
    return net;
  }
  if (kind === 'oil-banana') {
    const batch = new StaticBatch();
    batch.add(new THREE.CylinderGeometry(1.72, 1.81, 0.045, 20), 0x302745, 0, 0.06, 0);
    for (let i = 0; i < 3; i++) {
      const curl = new THREE.TorusGeometry(0.61, 0.17, 6, 12, Math.PI * 0.8)
        .rotateZ(Math.PI).translate(0.6, 0.87, 0).rotateY(i * Math.PI * 2 / 3);
      batch.add(curl, 0xffcd1c, 0, 0, 0);
    }
    batch.add(new THREE.CylinderGeometry(0.11, 0.28, 0.96, 8), 0xffeb52, 0, 0.91, 0);
    return batch.mesh(unlit);
  }
  if (kind === 'frog') {
    const group = new THREE.Group();
    const frog = new MilkFrogMesh();
    const shock = new THREE.Mesh(
      ring,
      new THREE.MeshBasicMaterial({ color: 0xffe252, transparent: true, opacity: 0.75, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
    );
    shock.position.y = 0.14;
    shock.scale.setScalar(2.6);
    group.add(frog, shock);
    return group;
  }
  if (kind === 'emp') {
    const group = new THREE.Group();
    const dome = new THREE.Mesh(empDome, new THREE.MeshBasicMaterial({
      color: 0x4ee8ff, transparent: true, opacity: 0.36, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false,
    }));
    const outer = new THREE.Mesh(empRing, new THREE.MeshBasicMaterial({
      color: 0x9ef6ff, transparent: true, opacity: 0.92, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false,
    }));
    outer.position.y = 0.18;
    const mid = new THREE.Mesh(ring, new THREE.MeshBasicMaterial({
      color: 0x22c8ff, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false,
    }));
    mid.position.y = 1.4;
    mid.scale.setScalar(0.72);
    group.add(dome, outer, mid);
    return group;
  }
  const group = new THREE.Group();
  group.add(new THREE.Mesh(getMissileGeometry(), unlit));
  return group;
}

// 在主相机和镜面通道中共用同一标记。远处适当放大，避免血条缩成一个像素。
function marker() {
  const g = new THREE.Group();
  const triangle = new THREE.ConeGeometry(.32, .42, 4).rotateZ(Math.PI);
  const red = new THREE.MeshBasicMaterial({ color: 0xff3739, toneMapped: false, depthTest: false, depthWrite: false });
  const pin = new THREE.Mesh(triangle, red);
  const bar = new THREE.BoxGeometry(2.1, .165, .08);
  const back = new THREE.Mesh(bar, new THREE.MeshBasicMaterial({ color: 0x230e0f, depthTest: false, depthWrite: false }));
  const health = new THREE.Mesh(bar, red);
  health.position.y = back.position.y = .42;
  back.scale.set(1.05, 1.55, 1);
  back.renderOrder = 8;
  pin.renderOrder = health.renderOrder = 9;
  g.add(pin, back, health);
  return { g, health };
}

function reticle() {
  const batch = new StaticBatch();
  for (const x of [-1, 1]) for (const y of [-1, 1]) {
    batch.box(0xffffff, x * .8, y, 0, .48, .068, .07);
    batch.box(0xffffff, x, y * .8, 0, .068, .48, .07);
  }
  const mesh = batch.mesh(new THREE.MeshBasicMaterial({ depthTest: false, depthWrite: false, toneMapped: false }));
  mesh.renderOrder = 7;
  return mesh;
}

function repairSparks() {
  const batch = new StaticBatch();
  for (let i = 0; i < 18; i++) {
    const x = Math.cos(i * 2.4) * 1.65, z = Math.sin(i * 2.4) * 2.65;
    const y = (i * 0.39) % 1.5;
    const color = i % 3 ? 0x56ffbe : 0xe0ff9c;
    batch.box(color, x, y, z, 0.22, 0.055, 0.045);
    batch.box(color, x, y, z, 0.055, 0.22, 0.045);
  }
  return batch.mesh(new THREE.MeshBasicMaterial({
    transparent: true, vertexColors: true, toneMapped: false, depthWrite: false,
  }));
}

export class CombatView {
  private readonly sparks = repairSparks();
  readonly root = new THREE.Group();
  private readonly smoke = new DriftSmoke();
  private readonly cargo: THREE.Object3D[] = [];
  private readonly boxes: THREE.Group[] = [];
  private readonly shots = new Map<ItemKind, THREE.Object3D[]>();
  private readonly nets: THREE.Object3D[] = [];
  private readonly shield = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `varying float edge;
      void main(){vec4 p=modelViewMatrix*vec4(position,1.);
      edge=pow(1.-abs(dot(normalize(normalMatrix*normal),normalize(-p.xyz))),2.);
      gl_Position=projectionMatrix*p;}`,
    fragmentShader: `varying float edge;
      void main(){gl_FragColor=vec4(1.,.64,.06,.028+.92*edge);}`,
  }));
  private readonly wanted = marker();
  private readonly lock = reticle();

  constructor() {
    this.root.add(this.smoke.mesh, this.sparks, this.wanted.g, this.lock, this.shield);
  }

  update(state: SimReadonlyState, reduced: boolean, visible: boolean): void {
    const c = state.combat;
    this.root.visible = !!c && visible && state.mode === 'arcade' && !state.demo;
    if (!this.root.visible || !c) return;
    const repaired = state.simTime - (c.pit?.servicedAt ?? -Infinity);
    this.sparks.visible = repaired >= 0 && repaired < 1.2;
    if (this.sparks.visible) {
      const pos = state.pose.position;
      this.sparks.position.set(pos.x, pos.y + (reduced ? 0 : repaired * 1.9), pos.z);
      (this.sparks.material as THREE.Material).opacity = (1 - repaired / 1.2) * (reduced ? 0.55 : 1);
    }
    this.shield.visible = !!c.shieldSec;
    if (this.shield.visible) {
      const pos = state.pose.position;
      this.shield.position.set(pos.x, pos.y + 0.22, pos.z);
      this.shield.quaternion.copy(state.pose.rotation);
      if (state.vehicle === 'heavy-truck') {
        this.shield.position.y += .39;
        this.shield.scale.set(2.18, 2.7, 5.52);
      } else this.shield.scale.set(1.68, 1.65, 3.45);
    }
    const origin = state.originOffsetZ;
    const s = origin - state.pose.position.z;
    const time = reduced ? 0 : state.simTime;
    for (const obj of this.cargo) obj.visible = false;
    for (const d of c.cargoDrops ?? []) {
      let obj = this.cargo.find(o => !o.visible && o.name === d.kind);
      if (!obj) {
        obj = obstacle(d.kind);
        obj.name = d.kind;
        this.cargo.push(obj);
        this.root.add(obj);
      }
      obj.visible = true;
      obj.position.set(d.x, cargoHeight(d), origin - d.s);
      obj.rotation.y = reduced ? 0 : d.vx * .2;
      obj.rotation.x = reduced ? 0 : Math.sin(d.age * 9) * Math.max(0, 1 - d.age);
    }
    for (const box of this.boxes) box.visible = false;
    let boxUsed = 0;
    for (let i = 0; i < c.boxes.length; i++) {
      const item = c.boxes[i]!;
      if (Math.abs(item.s - s) > 310) continue;
      let box = this.boxes[boxUsed++];
      if (!box) {
        box = supply();
        this.boxes.push(box);
        this.root.add(box);
      }
      box.visible = true;
      const travel = item.reward && !reduced ? Math.max(0, 1 - (time - item.reward.at) / .37) : 0;
      box.position.set(THREE.MathUtils.lerp(item.x, item.reward?.x ?? item.x, travel),
        11 * travel * (1 - travel), origin - item.s);
      box.children[0]!.position.y = 1.48 + Math.sin(time * 3.4) * .24;
      box.children[0]!.rotation.y = time * 1.6;
      box.children[1]!.scale.setScalar(1.48 + Math.sin(time * 4.2) * .22);
    }
    for (const pool of this.shots.values()) for (const shot of pool) shot.visible = false;
    for (const p of c.projectiles) {
      let pool = this.shots.get(p.kind);
      if (!pool) this.shots.set(p.kind, pool = []);
      let obj = pool.find(item => !item.visible);
      if (!obj) {
        obj = projectile(p.kind);
        pool.push(obj);
        this.root.add(obj);
      }
      obj.visible = true;
      obj.position.set(p.x, 0, origin - p.s);
      if (p.kind === 'grapple-net') {
        obj.position.y = 1.1;
        obj.scale.setScalar(0.35 + Math.min(1.3, p.age * 5));
        obj.rotation.z = reduced ? 0 : p.age * 7;
      } else if (p.kind === 'oil-banana') {
        obj.scale.setScalar(Math.min(1, p.age * 7, (8 - p.age) * 4));
        if (!reduced) obj.rotation.y = Math.min(1, p.age * 3) * Math.PI;
      } else if (p.kind === 'frog') {
        const frog = obj.children[0] as MilkFrogMesh;
        const shock = obj.children[1] as THREE.Mesh;
        frog.bounce(p.age, reduced);
        const hop = (p.age * 3.15) % 1;
        shock.scale.setScalar(2.2 + hop * 2.8);
        (shock.material as THREE.MeshBasicMaterial).opacity = (reduced ? 0.3 : 0.72) * (1 - hop);
      } else if (p.kind === 'emp') {
        const progress = Math.min(1, p.age / 0.6);
        const radius = 28 * (1 - (1 - progress) * (1 - progress));
        const fade = Math.max(0, 1 - p.age / 0.85);
        obj.scale.set(radius, Math.max(0.5, radius * 0.42), radius);
        for (let cIdx = 0; cIdx < obj.children.length; cIdx++) {
          const mat = (obj.children[cIdx] as THREE.Mesh).material as THREE.MeshBasicMaterial;
          mat.opacity = (reduced ? 0.25 : cIdx === 0 ? 0.34 : 0.92) * fade;
        }
      } else {
        obj.rotation.z = reduced ? 0 : p.age * 14;
      }
    }

    let used = 0;
    for (const car of state.traffic) {
      if (!car.tethered || car.smashed || Math.abs(car.s - s) > 150) continue;
      let net = this.nets[used++];
      if (!net) {
        net = projectile('grapple-net');
        this.root.add(net);
        this.nets.push(net);
      }
      net.visible = true;
      net.position.set(car.x, vehicleHeight(car) / 2, origin - car.s);
      net.scale.set(vehicleWidth(car) * 0.76, vehicleHeight(car) * 0.82, car.truck ? 5 : 3);
    }
    for (; used < this.nets.length; used++) this.nets[used]!.visible = false;
    this.wanted.g.visible = this.lock.visible = false;
    this.smoke.mesh.visible = false;
    const p = c.pursuit;
    if (p?.end === null) {
      const target = state.traffic.find(car => car.id === p.targetId);
      if (target) {
        if (p.counter === 'smoke') this.smoke.update(
          target.x, origin - target.s, time, p.counterUntil - state.simTime, reduced);
        const { g, health } = this.wanted;
        const scale = Math.max(1, Math.abs(target.s - s) * .04);
        g.visible = true;
        g.position.set(target.x, vehicleHeight(target) + .44 * scale, origin - target.s);
        g.scale.setScalar(scale);
        health.scale.x = p.hp / p.maxHp;
        health.position.x = (health.scale.x - 1) * 1.05;
      }
    }
    if (c.lock) {
      const target = state.traffic.find(car => car.id === c.lock!.targetId);
      if (target) {
        this.lock.visible = true;
        this.lock.position.set(target.x, vehicleHeight(target) * .55, origin - target.s);
        this.lock.scale.set(vehicleWidth(target) * .72, vehicleHeight(target) * .65, 1);
        (this.lock.material as THREE.MeshBasicMaterial).color.setHex(c.slots[c.selected]?.kind === 'grapple-net' ? 0x33eeff : 0xff362e);
      }
    }
  }
}
