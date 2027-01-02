import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  finishColors, finishes, isFinishForVehicle, loadPaints, savePaints, SU7_ORIGINAL_SWATCH, vehicleFinishes,
} from '../../src/app/Garage';
import { DEFAULT_SEDAN_SPEC, type VehiclePose } from '../../src/core/types';
import { PLAYER_VEHICLES, wheelCenter, wheelRadiusAt } from '../../src/core/PlayerVehicles';
import { VEHICLE_KIND_SPECS } from '../../src/core/traffic/VehicleKinds';
import { routeBackdropWeights, segmentAt } from '../../src/core/world/RouteScript';
import { HIGHWAY_SPEC, TOTAL_ROAD_WIDTH } from '../../src/core/world/HighwayConfig';
import { driverSeatTransform, MILK_FROG_HEIGHT } from '../../src/render/views/CarView';
import { DashboardBobblehead } from '../../src/render/views/DashboardBobblehead';
import { CockpitDriverHands } from '../../src/render/views/CockpitDriverHands';
import { driverRims } from '../../src/app/DriverControls';
import { MilkFrogMesh } from '../../src/render/views/MilkFrogMesh';
import { CombatView } from '../../src/render/views/CombatView';
import { MissileMesh } from '../../src/render/views/MissileMesh';
import { emptyCombatState } from '../../src/core/combat/CombatSystem';
import type { SimReadonlyState } from '../../src/core/Simulation';
import { BlenderBody } from '../../src/render/views/vehicles/BlenderBody';
import { vehicleMaterial } from '../../src/render/views/vehicles/VehicleMaterials';
import { RoadLight } from '../../src/render/views/Landscape';
import { rideHeight } from '../../src/render/views/vehicles/PlayerBody';
import { fitSedan, rollWheel, sedanWheels } from '../../src/render/views/SedanRig';
import { barriers, overheadBillboards } from '../../src/render/views/RoadFurniture';
import { RoadProjection, roadSurface } from '../../src/render/views/Pavement';
import { BRIDGE_HALF_DEPTH } from '../../src/render/views/Crossings';
import { billboardOffset, bridgeClearanceAt, tunnelAt, tunnelCover } from '../../src/render/views/Scenery';
import { NightLights } from '../../src/render/effects/NightLights';
import { RoadContacts } from '../../src/render/views/TrafficView';
import { billboardVariant } from '../../src/render/views/HighwayView';
import { terrainHeight } from '../../src/render/views/Terrain';

interface Primitive {
  material: number;
  indices: number;
  attributes: Record<string,number>;
}
interface Model {
  nodes: {name: string; translation?: [number,number,number]; mesh: number; extras?: Record<string, unknown>}[];
  materials: {name: string}[];
  meshes: {primitives: Primitive[]}[];
  accessors: {count: number; type: string; min?: number[]; max?: number[]}[];
  extensionsRequired: string[];
  asset: {copyright: string};
}

// 直接读发布的二进制头和 glTF JSON，不依赖可选的离线制模工具。
function readModel(name: string): Model {
  const data = readFileSync(new URL('../../public/assets/models/'+name+'.glb',import.meta.url));
  expect(data.toString('ascii',0,4)).toBe('glTF');
  expect(data.readUInt32LE(8)).toBe(data.byteLength);
  expect(data.toString('ascii',16,20)).toBe('JSON');
  return JSON.parse(data.toString('utf8',20,20+data.readUInt32LE(12))) as Model;
}

function triangles(model: Model): number {
  return model.nodes.reduce((total,n) => total+model.meshes[n.mesh]!.primitives
    .reduce((sum,p) => sum+model.accessors[p.indices]!.count/3,0),0);
}

function modelTemplate(model: Model): THREE.Group {
  const template = new THREE.Group();
  for (const node of model.nodes) {
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial());
    const primitive = model.meshes[node.mesh]?.primitives[0];
    if (primitive) mesh.material.name = model.materials[primitive.material]!.name;
    mesh.name = node.name;
    Object.assign(mesh.userData, node.extras);
    if (node.translation) mesh.position.fromArray(node.translation);
    template.add(mesh);
  }
  return template;
}

describe('车辆外饰 PBR', () => {
  it('标准底漆升级时保留顶点色、贴图、面朝向和原车颜色', () => {
    const source = new THREE.MeshStandardMaterial({
      name:'Coachwork', color:0x1259b3, vertexColors:true, map:new THREE.Texture(), side:THREE.DoubleSide,
    });
    const paint = vehicleMaterial(source,'su7','HoodPanel');
    expect(paint).toBeInstanceOf(THREE.MeshPhysicalMaterial);
    expect(paint.defines).toHaveProperty('PHYSICAL');
    expect(paint.map).toBe(source.map);
    expect(paint.color.equals(source.color)).toBe(true);
    expect(paint.vertexColors).toBe(true);
    expect(paint.side).toBe(source.side);
    paint.color.setHex(0xff0000);
    expect(source.color.getHex()).toBe(0x1259b3);
    expect(source.defines).not.toHaveProperty('PHYSICAL');
  });

  it('保留原模型清漆法线，车窗单次透明绘制且不触发折射渲染', () => {
    const source = new THREE.MeshPhysicalMaterial({name:'Coachwork', clearcoatNormalMap:new THREE.Texture()});
    const paint = vehicleMaterial(source,'sedan-v1','Coachwork') as THREE.MeshPhysicalMaterial;
    expect(paint.clearcoatNormalMap).toBe(source.clearcoatNormalMap);
    expect(paint.clearcoatRoughness).toBeLessThan(paint.roughness);
    const pane = new THREE.MeshPhysicalMaterial({name:'Glass', transmission:.8});
    expect(vehicleMaterial(pane,'sedan-v1','Glass')).toMatchObject({
      transmission:0, metalness:0, transparent:true, depthWrite:false, forceSinglePass:true,
    });
    expect(pane.transmission).toBe(.8);
  });

  for (const id of ['su7','v800','heavy-truck'] as const) {
    it(id+' 两级模型共享漆面配置，轮胎分区与车身反射可同时使用', () => {
      for (const detail of ['standard','light'] as const) {
        const file = id === 'heavy-truck' ? 'howo' : id;
        const template = modelTemplate(readModel('player-'+file+(detail === 'light' ? '-mobile' : '')));
        const body = new BlenderBody(id,template,{bind() {}},new RoadLight(),undefined,detail);
        const part = (name: string) => (body.root.getObjectByName(name) as THREE.Mesh).material as THREE.MeshPhysicalMaterial;
        const paint = part('Coachwork');
        expect(paint.clearcoat).toBeGreaterThan(0);
        expect(part('Glass').metalness).toBe(0);
        expect(part('Wheel_FL').customProgramCacheKey()).toMatch(/factory-wheel.*road-ibl/);
        expect(part('Wheel_FL')).not.toBe((template.getObjectByName('Wheel_FL') as THREE.Mesh).material);
        if (id === 'su7') expect(part('Spoiler').clearcoat).toBe(paint.clearcoat);
        if (id === 'v800') expect(part('Accent').roughness).toBeGreaterThan(paint.roughness);
        body.dispose();
      }
    });
  }
});

describe('冲击弹', () => {
  it('导出为带顶点色的单一网格，尾翼关于弹轴对称', () => {
    const model = readModel('impact');
    expect(model.extensionsRequired).toContain('KHR_draco_mesh_compression');
    expect(model.nodes.map(n => n.name)).toEqual(['Impact']);
    expect(triangles(model)).toBeLessThan(5500);
    const primitives = model.meshes[0]!.primitives;
    expect(primitives).toHaveLength(1);
    const attrs = primitives[0]!.attributes;
    expect(attrs.COLOR_0).toBeDefined();
    const pos = model.accessors[attrs.POSITION!]!;
    for (const axis of [0, 1]) {
      expect(pos.max![axis]).toBeCloseTo(-pos.min![axis]!, 3);
      expect(pos.max![axis]).toBeGreaterThan(.75);
    }
    expect(pos.min![2]).toBeLessThan(-2);
    expect(pos.max![2]).toBeGreaterThan(1.61);
  });

  it('滚转不改变中心线，换原点和倒带后可复现，低动态模式下尾焰保持稳定', () => {
    const combat = emptyCombatState();
    const view = new CombatView();
    const state = { mode: 'arcade', simTime: 2, pose: { position: { z: 0 } } as VehiclePose,
      originOffsetZ: 400, combat, traffic: [] as SimReadonlyState['traffic'] } as SimReadonlyState;
    const shot = { kind: 'missile' as const, id: 1, s: 418, x: 6.8, age: .1, hostile: false };
    combat.projectiles.push(shot);
    view.update(state, false, true, 7);
    const missile = view.root.children.find(o => o instanceof MissileMesh)!;
    expect(missile.visible).toBe(true);
    const body = missile.getObjectByName('Impact') as THREE.Mesh;
    const plume = missile.getObjectByName('Exhaust')!;
    const roll = missile.rotation.z, length = plume.scale.z;
    for (let i = 1; i < 60; i++) {
      shot.age = i/60;
      view.update(state, false, true, 7);
      missile.updateMatrixWorld();
      const bounds = new THREE.Box3().setFromObject(body, true);
      const center = bounds.getCenter(new THREE.Vector3());
      expect(bounds.min.y).toBeGreaterThan(0);
      expect(center.x).toBeCloseTo(shot.x);
      expect(center.y).toBeCloseTo(1.48);
      expect(missile.position.z).toBe(-18);
    }
    shot.age = .1;
    state.originOffsetZ += 10;
    state.pose.position.z += 10;
    view.update(state, false, true, 7);
    expect(missile.position.z).toBe(-8);
    expect(missile.rotation.z).toBe(roll);
    expect(plume.scale.z).toBe(length);
    view.update(state, true, true, 7);
    const reduced = plume.scale.z;
    shot.age = .64;
    view.update(state, true, true, 7);
    expect(missile.rotation.z).toBe(0);
    expect(plume.scale.z).toBe(reduced);
    expect(reduced).toBeLessThan(length);
  });

  it('连发共用网格，重卡驾驶舱发射和回收后再发都按当前视距缩放', () => {
    const first = new MissileMesh(), next = new MissileMesh();
    first.fly(.2, false, 25);
    next.fly(1/60, false, 1.6);
    expect(first.scale.x).toBe(1);
    expect(next.scale.x).toBeLessThan(.2);
    for (const name of ['Impact', 'Exhaust']) {
      const a = first.getObjectByName(name) as THREE.Mesh;
      const b = next.getObjectByName(name) as THREE.Mesh;
      expect(a.geometry).toBe(b.geometry);
      expect(a.material).toBe(b.material);
    }
    first.fly(1/60, false, 1.6);
    expect(first.scale).toEqual(next.scale);
    expect(first.rotation.z).toBe(next.rotation.z);
    expect(first.getObjectByName('Exhaust')!.scale).toEqual(next.getObjectByName('Exhaust')!.scale);
  });
});

describe('车模导出与实际挂点', () => {
  it.each([
    { key:'su7', wheel:'SU7Wheel', hub:[-.398,.866,-.475], mirrors:3 },
    { key:'lumin', wheel:'LuminWheel', hub:[-.365,.965,-.36], mirrors:3 },
    { key:'v800', wheel:'V800Wheel', hub:[-.411,1.159,-1.314], mirrors:3 },
    { key:'howo', wheel:'HOWOWheel', hub:[-.53,2.268,-3.075], mirrors:4 },
  ])('$key 专属座舱保留方向盘转轴、外漆、镜面和独立屏幕', ({key,wheel,hub,mirrors}) => {
    const model = readModel('player-'+key+'-cockpit');
    expect(model.extensionsRequired).toContain('KHR_draco_mesh_compression');
    expect(triangles(model)).toBeLessThan(40_000);
    const part = (name: string) => model.nodes.find(n => n.name === name)!;
    const attributes = (name: string) => model.meshes[part(name).mesh]!.primitives[0]!.attributes;
    for (const name of ['Media', 'Cluster', 'CabinMirror']) {
      expect(attributes(name).TEXCOORD_0).toBeDefined();
    }
    const mirror = model.accessors[attributes('CabinMirror').POSITION!]!;
    expect(mirror.min![0]).toBeLessThan(-1);
    expect(mirror.max![0]).toBeGreaterThan(1);
    for (const name of ['Nappa', 'Hardware', wheel, 'LightGuide']) {
      expect(attributes(name).COLOR_0).toBeDefined();
    }
    expect(attributes('Paint').COLOR_0).toBeUndefined();
    const aperture = model.meshes[part('CabinMirror').mesh]!.primitives[0]!;
    expect(model.accessors[aperture.indices]!.count).toBe(mirrors * 22 * 3);
    const pivot = part(wheel).translation!;
    hub.forEach((v,i) => expect(pivot[i]).toBeCloseTo(v, 4));
  });

  it.each(['su7','v800','heavy-truck','lumin'] as const)('%s 外观方向盘与手腕共用倾斜转轴，拍完喇叭回位', id => {
    const { depth, height, tilt } = driverRims[id];
    const { position, scale } = driverSeatTransform(id,'glb');
    const wristCenter = new THREE.Vector3(...position).add(new THREE.Vector3(0,height,-depth).multiplyScalar(scale));
    const axis = new THREE.Vector3(0,Math.sin(tilt),Math.cos(tilt));
    for (const variant of ['','-mobile']) {
      const model = readModel('player-'+(id==='heavy-truck' ? 'howo' : id)+variant);
      const body = new BlenderBody(id,modelTemplate(model),{bind() {}},new RoadLight());
      const rim = body.root.getObjectByName('SteeringWheel')!;
      const center = rim.getWorldPosition(new THREE.Vector3());
      expect(center.distanceTo(wristCenter)).toBeLessThan(.01);
      const pose = {speedKmh:60,steerAngle:0,wheels:[]} as unknown as VehiclePose;
      body.update(pose,{...pose,steerAngle:.1},.6);
      expect(rim.quaternion.angleTo(new THREE.Quaternion().setFromAxisAngle(axis,.54))).toBeLessThan(1e-6);
      body.updateHorn(1);
      expect(rim.getWorldPosition(new THREE.Vector3()).sub(center).dot(axis)).toBeCloseTo(-.008);
      body.updateHorn(0);
      expect(rim.getWorldPosition(new THREE.Vector3()).distanceTo(center)).toBeLessThan(1e-6);
    }
  });

  it.each(['player-howo', 'player-howo-mobile'])('%s 的双后桥各有独立轮心，共用同侧悬挂', name => {
    const model = readModel(name);
    const spec = PLAYER_VEHICLES['heavy-truck'];
    expect(model.extensionsRequired).toContain('KHR_draco_mesh_compression');
    expect(triangles(model)).toBeLessThan(name.endsWith('mobile') ? 40_000 : 110_000);
    expect(model.nodes.map(node => node.name)).toEqual(expect.arrayContaining([
      'Coachwork', 'Glass', 'Interior', 'Canvas', 'Led', 'Tail', 'Backup',
    ]));
    const primitive = (id: string) => model.meshes[model.nodes.find(n => n.name === id)!.mesh]!.primitives[0]!;
    expect(primitive('Canvas').attributes.TEXCOORD_0).toBeDefined();
    expect(primitive('Coachwork').attributes.COLOR_0).toBeDefined();
    const rear = model.accessors[primitive('Wheel_RR').attributes.POSITION!]!;
    expect(rear.min![0]).toBeLessThan(-.4); // 双胎一并挂到轮轴，各自绕轴心旋转。
    expect(rear.max![1]).toBeCloseTo(spec.wheelRadius, 4);
    expect(rear.min![1]).toBeCloseTo(-spec.wheelRadius, 4);
    const body = new BlenderBody('heavy-truck', modelTemplate(model), { bind() {} }, new RoadLight());
    const pose = { steerAngle: .13, braking: true, reversing: false, wheels: [0, 1, 2, 3].map(i => ({
      localPosition: { y: -.55 + .01*i }, steering: i < 2 ? .13 : 0, rotation: -.45*i,
    })) } as VehiclePose;
    body.update(pose, pose, 1);
    const rearMeshes = new Set<number>();
    for (const [index, label] of ['FL', 'FR', 'RL', 'RR', 'TL', 'TR'].entries()) {
      const i = [0, 1, 2, 3, 2, 3][index]!;
      const node = model.nodes.find(n => n.name === 'Wheel_' + label)!;
      const mount = wheelCenter(spec, i, spec.suspensionRestLength - .073);
      const hub = body.root.getObjectByName(node.name)!;
      expect(hub.position.x).toBeCloseTo(mount.x, 5);
      expect(hub.position.z).toBeCloseTo(mount.z + (index >= 4 ? 1.08 : 0), 5);
      expect(node.translation![1]).toBeCloseTo(mount.y + rideHeight(spec), 5);
      expect(hub.position.y).toBeCloseTo(pose.wheels[i]!.localPosition.y);
      expect(hub.rotation.x).toBeCloseTo(pose.wheels[i]!.rotation);
      expect(hub.rotation.y).toBeCloseTo(pose.wheels[i]!.steering);
      expect(hub.scale.x).toBe(i % 2 ? 1 : -1);
      if (i >= 2) rearMeshes.add(node.mesh);
    }
    expect(rearMeshes.size).toBe(1);
    const lamp = (id: string) => (body.root.getObjectByName(id) as THREE.Mesh<THREE.BufferGeometry,
      THREE.MeshStandardMaterial>).material.emissiveIntensity;
    const braking = lamp('Tail');
    expect(lamp('Backup')).toBe(0);
    body.update(pose, { ...pose, braking: false, reversing: true }, 1);
    expect(lamp('Tail')).toBeLessThan(braking);
    expect(lamp('Backup')).toBeGreaterThan(0);
  });

  it.each(['player-su7', 'player-su7-mobile'])('%s 对齐新一代 SU7 Max 的前后配、底盘挂点和主动尾翼', name => {
    const model = readModel(name);
    const spec = PLAYER_VEHICLES.su7;
    expect(model.extensionsRequired).toContain('KHR_draco_mesh_compression');
    expect(triangles(model)).toBeLessThan(name.endsWith('mobile') ? 40_000 : 110_000);
    expect(model.nodes.map(n => n.name)).toEqual(expect.arrayContaining([
      'Coachwork', 'Interior', 'Glass', 'Led', 'Tail', 'Backup', 'Spoiler', 'AeroFront', 'AeroRear',
    ]));
    expect(spec.chassisSize).toMatchObject({ width: 1.963, length: 4.997 });
    expect(2 * spec.wheelBaseHalf).toBeCloseTo(3, 5);
    const wing = model.nodes.find(n => n.name === 'Spoiler')!;
    expect(wing.translation![1]).toBeCloseTo(1.02, 5);
    expect(wing.translation![2]).toBeCloseTo(2.32, 5);
    expect(wing.extras).toMatchObject({
      pitch:[0,5,12,25], lift:[0,.055,.073,.093], setback:[0,.012,.021,.030], guideHeight:.945,
    });
    const vertices = model.meshes[wing.mesh]!.primitives[0]!.attributes.POSITION!;
    const { min, max } = model.accessors[vertices]!;
    expect(max![0]! - min![0]!).toBeCloseTo(1.32,1);
    expect(max![1]! - min![1]!).toBeLessThan(.105); // 连杆不能与翼板焊成一体。
    const wheels = new Set<number>();
    for (const [i, label] of ['FL', 'FR', 'RL', 'RR'].entries()) {
      const hub = model.nodes.find(n => n.name === 'Wheel_' + label)!;
      const caliper = model.nodes.find(n => n.name === 'Caliper_' + label)!;
      wheels.add(hub.mesh);
      expect(caliper.translation).toEqual(hub.translation);
      const [x, y, z] = hub.translation!;
      const mount = wheelCenter(spec, i, spec.suspensionRestLength - .073);
      expect(x).toBeCloseTo((i % 2 ? 1 : -1) * (i < 2 ? .8465 : .841), 5);
      expect(y).toBeCloseTo(i < 2 ? .35245 : .35945, 5);
      expect(z).toBeCloseTo(i < 2 ? -1.5235 : 1.4765, 5);
      expect(x).toBeCloseTo(mount.x, 5);
      expect(y).toBeCloseTo(wheelRadiusAt(spec, i), 5);
      expect(y).toBeCloseTo(mount.y + rideHeight(spec), 5);
      expect(z).toBeCloseTo(mount.z, 5);
    }
    expect(wheels.size).toBe(2);
    expect(model.meshes.every(m => m.primitives.length === 1 && m.primitives[0]!.attributes.COLOR_0 !== undefined)).toBe(true);
  });

  function su7Body(name: string): BlenderBody {
    return new BlenderBody('su7', modelTemplate(readModel(name)), { bind() {} }, new RoadLight());
  }

  it.each(['player-su7','player-su7-mobile'])('%s 按车速分档，翼下连杆始终指向固定导向座', name => {
    const body = su7Body(name);
    const wing = body.root.getObjectByName('Spoiler')!;
    const home = wing.position.clone();
    const links = ['AeroFront','AeroRear'].map(id => {
      const part = body.root.getObjectByName(id)!;
      return {part,anchor:part.position.clone()};
    });
    for (const [speedKmh,degrees,lift,setback] of [
      [0,0,0,0],[69,0,0,0],[70,5,.055,.012],[99,5,.055,.012],
      [100,12,.073,.021],[139,12,.073,.021],[140,25,.093,.030],[320,25,.093,.030],[0,0,0,0],
    ] as const) {
      const pose = { speedKmh, wheels:[] } as unknown as VehiclePose;
      body.update(pose, pose, 1);
      expect(wing.position.y).toBeCloseTo(home.y+lift,6);
      expect(wing.position.z).toBeCloseTo(home.z+setback,6);
      expect(wing.rotation.x).toBeCloseTo(-THREE.MathUtils.degToRad(degrees),6);
      for (const {part,anchor} of links) {
        const tip = anchor.clone().sub(home).applyQuaternion(wing.quaternion).add(wing.position);
        expect(tip.distanceTo(part.position)).toBeLessThan(1e-6);
        expect(tip.z - (tip.y - .945)*Math.tan(part.rotation.x)).toBeCloseTo(anchor.z,6);
      }
    }
  });

  it('车库开合途中可以反转，重复渲染同一时刻不改变行程', () => {
    const body = su7Body('player-su7');
    const wing = body.root.getObjectByName('Spoiler')!;
    const parked = {speedKmh:0, wheels:[]} as unknown as VehiclePose;
    const y = wing.position.y;
    body.update(parked,parked,1,false,0);
    body.update(parked,parked,1,true,.5);
    expect(wing.position.y).toBeCloseTo(y+.064,6);
    body.update(parked,parked,1,false,.5);
    expect(wing.position.y).toBeCloseTo(y+.064,6);
    body.update(parked,parked,1,false,.75);
    expect(wing.position.y).toBeGreaterThan(y);
    expect(wing.position.y).toBeLessThan(y+.064);
    body.update(parked,parked,1,false,1);
    expect(wing.position.y).toBe(y);
    body.update(parked,parked,1,true,1.1);
    // 回放回到较早时刻，或进入减少动态效果模式时，不能保留半开状态。
    body.update(parked,parked,1,false,0);
    expect(wing.position.y).toBe(y);
    body.update(parked,parked,1,true);
    expect(wing.position.y).toBeCloseTo(y+.093,6);
    body.update(parked,parked,1,false);
    expect(wing.position.y).toBe(y);
  });

  it('SU7 Max 低速时尾翼封住凹槽，制动加大倾角，卡钳只随悬挂和转向运动', () => {
    const body = su7Body('player-su7');
    const wing = body.root.getObjectByName('Spoiler')!;
    const wheel = body.root.getObjectByName('Wheel_FL')!;
    const caliper = body.root.getObjectByName('Caliper_FL')!;
    const pose = { speedKmh: 130, steerAngle: .18, braking: false, wheels: [
      { localPosition: { y: -.35 }, steering: .18, rotation: -1.3 },
    ] } as VehiclePose;
    body.update(pose, pose, 1);
    expect(wing.position.y).toBeCloseTo(1.093, 5);
    expect(wing.rotation.x).toBeCloseTo(-THREE.MathUtils.degToRad(12), 5);
    expect(caliper.position.toArray()).toEqual(wheel.position.toArray());
    expect(caliper.scale.toArray()).toEqual([-1, 1, 1]);
    expect(caliper.rotation.y).toBeCloseTo(.18);
    expect(Math.abs(caliper.rotation.x)).toBe(0);
    expect(wheel.rotation.x).toBeCloseTo(-1.3);
    body.update(pose, { ...pose, braking: true }, 1);
    expect(wing.rotation.x).toBeCloseTo(-THREE.MathUtils.degToRad(25), 5);
    body.update(pose, { ...pose, speedKmh: 35, braking: true }, 1);
    expect(wing.visible).toBe(true);
    expect(wing.rotation.x).toBeCloseTo(0);
    expect(wing.position.y).toBeCloseTo(1.02, 5);
    body.update(pose, { ...pose, speedKmh: 0 }, 1, true);
    expect(wing.position.y).toBeCloseTo(1.113, 5);
  });

  it.each(['player-lumin', 'player-lumin-mobile'])('%s 对齐长安糯玉米尺寸、三瓣四轮实例与卡钳挂点', name => {
    const model = readModel(name);
    const spec = PLAYER_VEHICLES.lumin;
    expect(model.extensionsRequired).toContain('KHR_draco_mesh_compression');
    expect(triangles(model)).toBeLessThan(name.endsWith('mobile') ? 40_000 : 110_000);
    expect(model.nodes.map(n => n.name)).toEqual(expect.arrayContaining([
      'Coachwork', 'Accent', 'HoodPanel', 'Interior', 'Glass', 'Led', 'Tail', 'Backup', 'Plate', 'SteeringWheel',
    ]));
    expect(spec.chassisSize).toMatchObject({ width: 1.7, length: 3.27 });
    expect(2 * spec.wheelBaseHalf).toBeCloseTo(1.98, 5);
    const wheels = new Set<number>();
    const calipers = new Set<number>();
    for (const [i, label] of ['FL', 'FR', 'RL', 'RR'].entries()) {
      const hub = model.nodes.find(n => n.name === 'Wheel_' + label)!;
      const caliper = model.nodes.find(n => n.name === 'Caliper_' + label)!;
      wheels.add(hub.mesh);
      calipers.add(caliper.mesh);
      expect(caliper.translation).toEqual(hub.translation);
      const [x, y, z] = hub.translation!;
      const mount = wheelCenter(spec, i, spec.suspensionRestLength - .073);
      expect(x).toBeCloseTo((i % 2 ? 1 : -1) * spec.wheelTrackHalf, 5);
      expect(y).toBeCloseTo(spec.wheelRadius, 5);
      expect(z).toBeCloseTo((i < 2 ? -1 : 1) * spec.wheelBaseHalf + (spec.axleCenterZ ?? 0), 5);
      expect(x).toBeCloseTo(mount.x, 5);
      expect(y).toBeCloseTo(wheelRadiusAt(spec, i), 5);
      expect(y).toBeCloseTo(mount.y + rideHeight(spec), 5);
      expect(z).toBeCloseTo(mount.z, 5);
    }
    expect(wheels.size).toBe(1);
    expect(calipers.size).toBe(1);
    expect(model.meshes.every(m => m.primitives.length === 1 && m.primitives[0]!.attributes.COLOR_0 !== undefined)).toBe(true);
  });

  it.each(['player-v800', 'player-v800-mobile'])('%s 对齐尊界 V800 双色车身、四轮实例与卡钳挂点', name => {
    const model = readModel(name);
    const spec = PLAYER_VEHICLES.v800;
    expect(model.extensionsRequired).toContain('KHR_draco_mesh_compression');
    expect(triangles(model)).toBeLessThan(name.endsWith('mobile') ? 40_000 : 110_000);
    expect(model.nodes.map(n => n.name)).toEqual(expect.arrayContaining([
      'Coachwork', 'Accent', 'Interior', 'Glass', 'Led', 'Tail', 'TailKoi', 'Backup',
    ]));
    const koiNode = model.nodes.find(n => n.name === 'TailKoi')!;
    const koiPrim = model.meshes[koiNode.mesh]!.primitives[0]!;
    const koiUv = model.accessors[koiPrim.attributes.TEXCOORD_0!];
    expect(koiUv?.type).toBe('VEC2');
    expect(koiUv?.count).toBe(model.accessors[koiPrim.attributes.POSITION!]!.count);
    const wheels = new Set<number>();
    const calipers = new Set<number>();
    for (const [i, label] of ['FL', 'FR', 'RL', 'RR'].entries()) {
      const hub = model.nodes.find(n => n.name === 'Wheel_' + label)!;
      const caliper = model.nodes.find(n => n.name === 'Caliper_' + label)!;
      wheels.add(hub.mesh);
      calipers.add(caliper.mesh);
      expect(caliper.translation).toEqual(hub.translation);
      const [x, y, z] = hub.translation!;
      const mount = wheelCenter(spec, i, spec.suspensionRestLength - .073);
      expect(x).toBeCloseTo((i % 2 ? 1 : -1) * spec.wheelTrackHalf, 5);
      expect(y).toBeCloseTo(spec.wheelRadius, 5);
      expect(z).toBeCloseTo((i < 2 ? -1 : 1) * spec.wheelBaseHalf + (spec.axleCenterZ ?? 0), 5);
      expect(x).toBeCloseTo(mount.x, 5);
      expect(y).toBeCloseTo(wheelRadiusAt(spec, i), 5);
      expect(y).toBeCloseTo(mount.y + rideHeight(spec), 5);
      expect(z).toBeCloseTo(mount.z, 5);
    }
    expect(wheels.size).toBe(1);
    expect(calipers.size).toBe(1);
    expect(model.meshes.every(m => m.primitives.length === 1 && m.primitives[0]!.attributes.COLOR_0 !== undefined)).toBe(true);
  });

  it('尊界 V800 BlenderBody 独立驱动四轮、卡钳与灯组', () => {
    const template = modelTemplate(readModel('player-v800'));
    const koiMap = new THREE.Texture();
    const body = new BlenderBody('v800', template, { bind() {} }, new RoadLight(), koiMap);
    expect(body.root.name).toBe('V800');
    const koiMesh = body.root.getObjectByName('TailKoi') as THREE.Mesh;
    const koiMat = koiMesh.material as THREE.MeshStandardMaterial;
    expect(koiMat.emissiveMap).toBe(koiMap);
    expect(koiMap.flipY).toBe(false);
    const wheel = body.root.getObjectByName('Wheel_FL')!;
    const caliper = body.root.getObjectByName('Caliper_FL')!;
    const pose = { speedKmh: 90, steerAngle: .14, braking: false, reversing: false, wheels: [
      { localPosition: { y: -.41 }, steering: .14, rotation: -.9 },
    ] } as VehiclePose;
    body.update(pose, pose, 1);
    const cruiseIntensity = koiMat.emissiveIntensity;
    expect(cruiseIntensity).toBeGreaterThan(0.5);
    body.update(pose, { ...pose, braking: true }, 1);
    expect(koiMat.emissiveIntensity).toBeGreaterThan(cruiseIntensity);
    expect(caliper.position.toArray()).toEqual(wheel.position.toArray());
    expect(caliper.scale.toArray()).toEqual([-1, 1, 1]);
    expect(caliper.rotation.y).toBeCloseTo(.14);
    expect(Math.abs(caliper.rotation.x)).toBe(0);
    expect(wheel.rotation.x).toBeCloseTo(-.9);
  });

  it('SU7 两代量产色和限定色合计 16 款，卡布里蓝沿用模型原漆', () => {
    const colors = vehicleFinishes('su7');
    const zh = JSON.parse(readFileSync(new URL('../../public/locales/zh-CN.json', import.meta.url), 'utf8'));
    const names = colors.map(id => zh[id === 'original' ? 'paint_su7_original' : 'paint_' + id]);
    expect(names).toEqual([
      '卡布里蓝', '薰衣草紫', '霞光紫', '流金粉', '璀璨洋红', '赤霞红', '熔岩橙', '珍珠白',
      '流星蓝', '海湾蓝', '靛石绿', '橄榄绿', '雅灰', '寒武岩灰', '钻石黑', '曜石黑',
    ]);
    expect(colors[0]).toBe('original');
    expect(new Set(colors.map(color => finishColors(color).body || SU7_ORIGINAL_SWATCH)).size).toBe(16);
    for (const color of colors.slice(1)) {
      expect(finishColors(color)).toEqual({ body: expect.stringMatching(/^#[0-9a-f]{6}$/), accent: '' });
      for (const other of ['sedan-v1', 'heavy-truck', 'v800'] as const) expect(isFinishForVehicle(other, color)).toBe(false);
    }
    for (const color of vehicleFinishes('sedan-v1')) expect(isFinishForVehicle('su7', color)).toBe(color === 'original');
  });

  it('SU7 旧通用漆按相近色读取且不写回，新色可保存并读回', () => {
    let stored = '';
    const setItem = vi.fn((_key: string, value: string) => { stored = value; });
    vi.stubGlobal('localStorage', { getItem: () => stored, setItem });
    try {
      const legacy = {
        pearl: 'su7_pearl_white', graphite: 'su7_basalt_gray', cobalt: 'original',
        jade: 'su7_viridian_green', amber: 'su7_lava_orange', ruby: 'su7_blazing_red',
      };
      for (const [old, next] of Object.entries(legacy)) {
        stored = JSON.stringify({ su7: old, 'heavy-truck': old, 'sedan-v1': 'police' });
        expect(loadPaints()).toEqual({ su7: next, 'heavy-truck': old, 'sedan-v1': 'police' });
      }
      expect(setItem).not.toHaveBeenCalled();
      for (const color of vehicleFinishes('su7')) {
        savePaints({ su7: color, v800: 'v800_dawn' });
        expect(loadPaints()).toEqual({ su7: color, v800: 'v800_dawn' });
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('尊界 V800 车漆限定为官方六款配色，双色通道隔离且双语词条齐全', () => {
    const v800List = vehicleFinishes('v800');
    expect(v800List).toEqual([
      'original',
      'v800_dawn',
      'v800_silver_red',
      'v800_ink_white',
      'v800_azure',
      'v800_starry_black',
    ]);
    expect(isFinishForVehicle('v800', 'ruby')).toBe(false);
    expect(isFinishForVehicle('v800', 'police')).toBe(false);
    expect(isFinishForVehicle('su7', 'v800_azure')).toBe(false);
    expect(isFinishForVehicle('sedan-v1', 'v800_dawn')).toBe(false);
    expect(isFinishForVehicle('sedan-v1', 'police')).toBe(true);

    expect(finishColors('original')).toEqual({ body: '', accent: '' });
    expect(finishColors('ruby')).toEqual({ body: '#d91b35', accent: '' });
    expect(finishColors('v800_dawn')).toEqual({ body: '#c5a670', accent: '#171a20' });
    expect(finishColors('v800_silver_red')).toEqual({ body: '#5e1524', accent: '#d8dfe8' });
    expect(finishColors('v800_ink_white')).toEqual({ body: '#353b45', accent: '#e6ebf0' });
    expect(finishColors('v800_azure')).toEqual({ body: '#79a8b0', accent: '#e8efec' });
    expect(finishColors('v800_starry_black')).toEqual({ body: '#161a21', accent: '#161a21' });

    const stored = JSON.stringify({
      v800: 'ruby',
      su7: 'v800_azure',
      'sedan-v1': 'police',
      'heavy-truck': 'cobalt',
      retired: 'ruby',
    });
    vi.stubGlobal('localStorage', { getItem: () => stored });
    try {
      expect(loadPaints()).toEqual({ 'sedan-v1': 'police', 'heavy-truck': 'cobalt' });
    } finally {
      vi.unstubAllGlobals();
    }

    const keys = [...Object.keys(finishes).map(k => 'paint_' + k), 'paint_v800_original', 'paint_su7_original'];
    for (const file of ['zh-CN.json', 'en.json']) {
      const dict = JSON.parse(readFileSync(new URL('../../public/locales/' + file, import.meta.url), 'utf8')) as Record<string, string>;
      for (const key of keys) expect(dict[key], file + '.' + key).toBeTruthy();
    }
  });

  for (const name of ['player-sedan-draco','player-sedan-mobile','traffic-sedan']) {
    it(name+' 保留独立轮毂以及运行时贴图坐标', () => {
      const model = readModel(name);
      if (name === 'traffic-sedan') expect(model.asset.copyright).toContain('CC BY 4.0');
      expect(model.extensionsRequired).toContain('KHR_draco_mesh_compression');
      const car = new THREE.Group();
      for (const n of model.nodes) {
        const part = new THREE.Object3D();
        part.name = n.name;
        if (n.translation) part.position.fromArray(n.translation);
        car.add(part);
      }
      const wheels = sedanWheels(car);
      expect(wheels.map(w=>Math.sign(w.position.x))).toEqual([1,-1,1,-1]);
      expect(wheels.map(w=>Math.sign(w.position.z))).toEqual([1,1,-1,-1]);
      const player = name.startsWith('player');
      // 车身和独立机盖可共用车漆。材质不能作为单个网格的唯一标识。
      const parts = model.meshes.flatMap(mesh => mesh.primitives);
      const byMaterial = (key: string) => {
        const matches = parts.filter(p => model.materials[p.material]?.name === key);
        expect(matches.length, name + ' ' + key).toBeGreaterThan(0);
        return matches;
      };
      for (const key of ['Coachwork', 'Mirror', 'LED_Red', 'Glass']) byMaterial(key);
      if (player) {
        const wheelMeshes = wheels.map(w => model.nodes.find(n => n.name === w.name)!.mesh);
        expect(new Set(wheelMeshes).size).toBe(1);
        for (const [i, wheel] of wheels.entries()) {
          const hub = wheelCenter(DEFAULT_SEDAN_SPEC, i);
          expect(wheel.position.x).toBeCloseTo(-hub.x, 4);
          expect(wheel.position.z).toBeCloseTo(-hub.z, 4);
          expect(wheel.position.y).toBeCloseTo(DEFAULT_SEDAN_SPEC.wheelRadius, 4);
        }
        for (const key of ['Reverse', 'Trim', 'Lens', 'Optics', 'Ruby', 'Chrome', 'Stop_lamp', 'Projector']) {
          byMaterial(key);
        }
        // 合并同材质所有部件的包围盒，排除突出的牌照、车标和轮胎花纹。
        const bounds = (key: string) => {
          const box = new THREE.Box3();
          for (const part of byMaterial(key)) {
            const { min, max } = model.accessors[part.attributes.POSITION!]!;
            box.expandByPoint(new THREE.Vector3().fromArray(min!));
            box.expandByPoint(new THREE.Vector3().fromArray(max!));
          }
          return box;
        };
        const body = bounds('Coachwork');
        expect(body.max.z - body.min.z).toBeCloseTo(DEFAULT_SEDAN_SPEC.chassisSize.length, 2);
        expect(body.max.y).toBeCloseTo(1.503, 2);
        const steering = car.getObjectByName('Steering_Wheel')!.position;
        expect(steering.x).toBeCloseTo(.365, 4);
        expect(steering.y).toBeCloseTo(.906, 4);
        expect(steering.z).toBeCloseTo(.5605, 4);
        // 左右外镜及内后视镜共用一个材质，按局部横坐标选择三路画面。
        const mirrors = bounds('Mirror');
        expect(mirrors.min.x).toBeLessThan(-.8);
        expect(mirrors.max.x).toBeGreaterThan(.8);
        expect(mirrors.max.y).toBeGreaterThan(1.25);
        for (const wheel of wheels) {
          const caliper = car.getObjectByName(wheel.name.replace('Wheel_','BrakePad_'));
          expect(caliper?.position.toArray()).toEqual(wheel.position.toArray());
        }
      }
      for (const key of player ? ['Plate','Screens','Mirror'] : ['Plate']) {
        for (const { attributes } of byMaterial(key)) {
          const uv = model.accessors[attributes.TEXCOORD_0!];
          expect(uv?.type).toBe('VEC2');
          expect(uv?.count).toBe(model.accessors[attributes.POSITION!]!.count);
        }
      }
    });
  }

  it('轩逸各精度符合面数预算，移动版和交通车依次减面', () => {
    const high = triangles(readModel('player-sedan-draco'));
    const low = triangles(readModel('player-sedan-mobile'));
    expect(high).toBeLessThan(115_000);
    expect(low).toBeLessThan(40_000);
    expect(low).toBeLessThan(high);
    expect(triangles(readModel('traffic-sedan'))).toBeLessThan(low);
  });

  it('将不对称的原模型校准到路面和物理车长，左右轮胎朝同一方向滚动', () => {
    const model = new THREE.Group();
    model.add(new THREE.Mesh(new THREE.BoxGeometry(2,1.5,5).translate(0.1,1,0.35)));
    fitSedan(model,DEFAULT_SEDAN_SPEC.chassisSize.length);
    const box = new THREE.Box3().setFromObject(model,true);
    expect(box.min.y).toBeCloseTo(0);
    expect(box.min.z).toBeCloseTo(-2.3155);
    expect(box.max.z).toBeCloseTo(2.3155);
    expect(box.getCenter(new THREE.Vector3()).x).toBeCloseTo(0);
    for (let i=0;i<4;i++) {
      const wheel = new THREE.Object3D();
      model.add(wheel);
      const caliper = new THREE.Object3D();
      wheel.position.y = 0.29;
      rollWheel(wheel,i,-Math.PI/2,i<2 ? 0.2 : 0,caliper);
      expect(caliper.position.y).toBe(wheel.position.y);
      expect(caliper.rotation.y).toBeCloseTo(i<2 ? 0.2 : 0);
      expect(caliper.rotation.x).toBe(0);
      const top = new THREE.Vector3(0,1,0).applyQuaternion(wheel.getWorldQuaternion(new THREE.Quaternion()));
      expect(top.z).toBeLessThan(-0.97);
      expect(top.x).toBeCloseTo(i<2 ? -Math.sin(0.2) : 0);
    }
  });
});

describe('道路流式分段', () => {
  it('三类路面的边界、法线和标线相位相同', () => {
    for (const kind of ['open','bridge','tunnel'] as const) {
      const geo = roadSurface(kind);
      geo.computeBoundingBox();
      const span = geo.boundingBox!.getSize(new THREE.Vector3());
      expect(span.x).toBeCloseTo(TOTAL_ROAD_WIDTH);
      expect(span.z).toBeCloseTo(HIGHWAY_SPEC.chunkLength);
      const p = geo.getAttribute('position');
      for (let i=0;i<p.count;i++) {
        if (Math.abs(p.getZ(i))!==HIGHWAY_SPEC.chunkLength/2) continue;
        expect(geo.getAttribute('normal').getY(i)).toBeCloseTo(1);
        if (kind !== 'tunnel') expect(geo.getAttribute('color').getX(i)).toBe(1);
        expect(geo.getAttribute('uv').getY(i)).toBe(p.getZ(i)<0 ? 1 : 0);
      }
    }
  });

  it('一公里隧道的五个分段无中途洞口，洞内路面与两端渐变连续', () => {
    expect(Array.from({ length: 12 }, (_, key) => tunnelAt(key)))
      .toEqual([false,false,false,false,false,true,true,true,true,true,false,false]);
    const entrance = roadSurface('tunnel','entrance');
    const middle = roadSurface('tunnel');
    const exit = roadSurface('tunnel','exit');
    const edgeColors = (geo: THREE.BufferGeometry, z: number) => {
      const p = geo.getAttribute('position'), color = geo.getAttribute('color');
      return Array.from({length:p.count}, (_, i) => i).filter(i => p.getZ(i) === z)
        .map(i => [color.getX(i),color.getY(i),color.getZ(i)]);
    };
    const half = HIGHWAY_SPEC.chunkLength / 2;
    expect(edgeColors(entrance,half).every(c => c.every(v => v === 1))).toBe(true);
    expect(edgeColors(entrance,-half)).toEqual(edgeColors(middle,half));
    expect(edgeColors(middle,-half)).toEqual(edgeColors(exit,half));
    expect(edgeColors(exit,-half).every(c => c.every(v => v === 1))).toBe(true);
  });

  it('广告按绝对路段稳定随机，长距离可见四种海报', () => {
    const choices = Array.from({length:120}, (_, i) => i)
      .filter(i => billboardOffset(i) !== null).map(i => billboardVariant(i, 4));
    expect(new Set(choices)).toEqual(new Set([0,1,2,3]));
    expect(billboardVariant(13, 4)).toBe(choices[3]);
    expect(billboardVariant(1, 0)).toBe(-1);
  });

  it('宽幅画面覆盖正向全幅路面，降低门架后最高车辆仍可通过', () => {
    const [poster] = overheadBillboards([new THREE.Texture()]);
    const face = poster!.getObjectByName('BillboardArtwork')!;
    const bounds = new THREE.Box3().setFromObject(face);
    const size = bounds.getSize(new THREE.Vector3());
    expect(bounds.min.x).toBeLessThanOrEqual(HIGHWAY_SPEC.medianWidth / 2);
    expect(bounds.max.x).toBeGreaterThanOrEqual(TOTAL_ROAD_WIDTH / 2);
    expect(size.x / size.y).toBeCloseTo(3);
    expect(bounds.min.y).toBeLessThanOrEqual(4.5);
    const tallest = Math.max(...Object.values(VEHICLE_KIND_SPECS).map(kind => kind.height));
    const ray = new THREE.Raycaster(new THREE.Vector3(7,tallest,5),new THREE.Vector3(0,0,-1));
    expect(ray.intersectObject(poster!,true)).toHaveLength(0);
    expect(bounds.min.y).toBeGreaterThan(tallest);
  });

  it('中央分隔带两侧的路缘石各有一个朝外的立面', () => {
    const median = barriers();
    median.updateMatrixWorld();
    for (const side of [-1,1]) {
      const edge = side*HIGHWAY_SPEC.medianWidth/2;
      const ray = new THREE.Raycaster(new THREE.Vector3(edge+side,0.087,4.7),
        new THREE.Vector3(-side,0,0));
      const faces = ray.intersectObject(median,true).filter(hit=>Math.abs(hit.point.x-edge)<0.001);
      expect(faces).toHaveLength(1);
    }
  });

  it('负里程后视镜、回放跳转和跨周期时地形连续，隧道光照可逆', () => {
    for (let key = -2; key <= 180; key++) {
      const s = key * HIGHWAY_SPEC.chunkLength;
      for (const x of [-93,19,67,120]) expect(terrainHeight(x,s-.001)).toBeCloseTo(terrainHeight(x,s+.001),2);
      expect(routeBackdropWeights(s-.001).mountain).toBeCloseTo(routeBackdropWeights(s+.001).mountain,4);
      expect(tunnelCover(s-.001)).toBeCloseTo(tunnelCover(s+.001),3);
      expect(tunnelCover(s+100)).toBe(+segmentAt(key).hasTunnel);
    }
    expect(segmentAt(5).isTunnelEntrance).toBe(true);
    expect(segmentAt(17).hasTunnel).toBe(false);
    expect(segmentAt(31).isTunnelEntrance).toBe(true);
    expect(tunnelCover(1100)).toBe(1);
    expect(tunnelCover(980)).toBe(0);
    expect(tunnelCover(1000)).toBeGreaterThan(0);
    expect(tunnelCover(1000)).toBeCloseTo(tunnelCover(2000));
  });

  it('跨线桥下按绝对里程缩短路灯并收紧光晕，换原点和负里程保持同一灯高', () => {
    for (const s of [895, 2095, 3295, -305, 900 + BRIDGE_HALF_DEPTH + 0.17]) {
      expect(bridgeClearanceAt(s)).toBe(true);
    }
    for (const s of [855, 935, 2055, 2135, 900 + BRIDGE_HALF_DEPTH + 0.25]) {
      expect(bridgeClearanceAt(s)).toBe(false);
    }

    const lights = new NightLights();
    const projection = new RoadProjection();
    const contacts = new RoadContacts();
    const car = new THREE.Object3D();
    const lamps = lights.root.children[1] as THREE.InstancedMesh;
    const pools = lights.root.children[2] as THREE.InstancedMesh;
    const halos = lights.root.getObjectByName('LampHalos') as THREE.InstancedMesh;
    const m = new THREE.Matrix4();

    for (const [playerS, origin, expectedUnder] of [
      [860, 0, 895],
      [2060, 2000, 2095],
      [-340, -2000, -305],
    ] as const) {
      car.position.set(6.825, 0, origin - playerS);
      projection.update(car, origin, true);
      lights.update(projection, origin, 1, 1, 0, contacts, () => 0, false, false);

      let checkedUnder = false;
      for (let i = 0; i < lamps.count; i++) {
        lamps.getMatrixAt(i, m);
        const z = m.elements[14]!;
        const s = origin - z;
        const height = 8.3 * m.elements[5]!;
        const under = bridgeClearanceAt(s);
        expect(height).toBeCloseTo(under ? 6.3 : 8.3, 4);
        if (Math.abs(s - expectedUnder) < 1e-4) {
          checkedUnder = true;
          const matchingHalos: Array<[number, number]> = [];
          for (let j = 0; j < halos.count; j++) {
            halos.getMatrixAt(j, m);
            if (Math.abs(m.elements[14]! - z) < 1e-4) {
              matchingHalos.push([m.elements[13]!, m.elements[5]!]);
            }
          }
          expect(matchingHalos).toHaveLength(2);
          for (const [cy, radius] of matchingHalos) {
            expect(cy + 0.01).toBeCloseTo(6.3, 4);
            expect(cy + radius).toBeLessThan(7.17);
          }

          const matchingPools: Array<[number, number, number]> = [];
          for (let j = 0; j < pools.count; j++) {
            pools.getMatrixAt(j, m);
            if (Math.abs(m.elements[14]! - z) < 1e-4) {
              matchingPools.push([m.elements[12]!, m.elements[0]!, m.elements[10]!]);
            }
          }
          expect(matchingPools).toEqual([[-4.5, 10, 16], [4.5, 10, 16]]);
        }
      }
      expect(checkedUnder).toBe(true);
    }
  });
});

describe('奶蛙司机模型与车顶净空', () => {
  it('仪表台公仔按加速度回弹，暂停、跳转和减弱动效时保持稳定', () => {
    const doll = new DashboardBobblehead();
    const pose = { forwardSpeedMs: 30, angularVelocity: { y: 0.4 } } as import('../../src/core/types').VehiclePose;
    doll.update(pose, 1, false);
    doll.update({ ...pose, forwardSpeedMs: 29 }, 1.06, false);
    expect(doll.head.rotation.x).toBeLessThan(0);
    const roll = doll.head.rotation.z;
    expect(roll).toBeLessThan(0);
    doll.update(pose, 1.06, false);
    expect(doll.head.rotation.z).toBe(roll);
    doll.update(pose, 0, false);
    expect(doll.head.rotation.z).toBe(0);
    doll.update(pose, 0.02, true);
    expect(doll.head.rotation.x).toBe(0);
  });

  it('驾驶舱按发射时间还原手势，回握、拍盘与减弱动效不会残留手势', () => {
    const hands = new CockpitDriverHands({ rimRadius: 0.178, tubeRadius: 0.019 });
    const finger = hands.rightHand.getObjectByName('Fingertip0')!;
    const initial = finger.position.clone();
    const launch = { id: 1, at: 2, kind: 'frog' as const };
    hands.react(launch, 2.2, false, false);
    expect(finger.position.y).toBeGreaterThan(0.06);
    hands.react(launch, 2.6, false, false);
    expect(finger.position.equals(initial)).toBe(true);
    hands.react({ ...launch, kind: 'emp' }, 2.2, true, false);
    expect(hands.wheelFollowGroup.position.y).toBeGreaterThan(0.009);
    hands.react(launch, 2.2, true, true);
    expect(hands.wheelFollowGroup.position.y).toBe(0);
    hands.updateHorn(true, 0.1);
    hands.react(launch, 2.2, false, false);
    expect(finger.position.equals(initial)).toBe(true);
  });

  it('MilkFrogMesh 足底贴地且缩放后在 SU7 与 V800 车顶以下留有净空', () => {
    const frog = new MilkFrogMesh();
    const box = new THREE.Box3().setFromObject(frog);
    expect(box.min.y).toBeCloseTo(0, 3);
    expect(box.max.y).toBeCloseTo(MILK_FROG_HEIGHT, 1);

    const su7Seat = driverSeatTransform('su7', 'glb');
    const su7TopY = su7Seat.position[1] + box.max.y * su7Seat.scale + rideHeight(PLAYER_VEHICLES.su7) - 0.006;
    expect(su7TopY).toBeLessThan(1.445);
    expect(su7TopY).toBeGreaterThan(1.30);

    const v800Seat = driverSeatTransform('v800', 'glb');
    const v800TopY = v800Seat.position[1] + box.max.y * v800Seat.scale + rideHeight(PLAYER_VEHICLES.v800) - 0.006;
    expect(v800TopY).toBeLessThan(1.936);
    expect(v800TopY).toBeGreaterThan(1.70);

    const eye = new THREE.Vector3(-0.33, 0.362, 0.184);
    const sedanSeat = driverSeatTransform('sedan-v1', 'glb', eye);
    expect(sedanSeat.position[0]).toBeCloseTo(eye.x);
    expect(sedanSeat.position[1] + box.max.y * sedanSeat.scale).toBeLessThan(eye.y + 0.15);
  });

  it('驾驶舱奶蛙双手紧握方向盘轮缘，随左右转向实时同步转动并更新动态前臂（支持安全克隆）', () => {
    const hands = new CockpitDriverHands({ rimRadius: 0.178, tubeRadius: 0.019, rimOffsetZ: -0.01 });
    const leftArm = hands.root.getObjectByName('CockpitArmLeft') as THREE.Mesh;
    const rightArm = hands.root.getObjectByName('CockpitArmRight') as THREE.Mesh;
    expect(leftArm).toBeInstanceOf(THREE.Mesh);
    expect(rightArm).toBeInstanceOf(THREE.Mesh);
    expect(() => hands.root.clone(true)).not.toThrow();

    const worldPos = (obj: THREE.Object3D) => {
      hands.root.updateMatrixWorld(true);
      return obj.getWorldPosition(new THREE.Vector3());
    };

    // 居中握姿：左手在左上（-X, +Y），右手在右上（+X, +Y），对称且不遮挡 12 点仪表区域
    const centerL = worldPos(hands.leftHand);
    const centerR = worldPos(hands.rightHand);
    expect(centerL.x).toBeLessThan(-0.1);
    expect(centerR.x).toBeGreaterThan(0.1);
    expect(centerL.x).toBeCloseTo(-centerR.x, 4);
    expect(centerL.y).toBeCloseTo(centerR.y, 4);
    expect(centerL.y).toBeGreaterThan(0.08);
    expect(Math.hypot(centerL.x, centerL.y)).toBeCloseTo(0.178, 3);

    const armAttr = leftArm.geometry.getAttribute('position') as THREE.BufferAttribute;
    const beforeWristY = armAttr.getY(armAttr.count - 1);

    // 左转（逆时针为正）：左手下移、右手上移，且始终保持在方向盘轮缘半径上
    hands.setWheelAngle(0.6);
    expect(hands.currentAngle).toBeCloseTo(0.6, 4);
    const leftTurnL = worldPos(hands.leftHand);
    const leftTurnR = worldPos(hands.rightHand);
    expect(leftTurnL.y).toBeLessThan(centerL.y - 0.05);
    expect(leftTurnR.y).toBeGreaterThan(centerR.y + 0.03);
    expect(Math.hypot(leftTurnL.x, leftTurnL.y)).toBeCloseTo(0.178, 3);
    expect(Math.hypot(leftTurnR.x, leftTurnR.y)).toBeCloseTo(0.178, 3);
    expect(armAttr.getY(armAttr.count - 1)).not.toBeCloseTo(beforeWristY, 2);

    // 右转（顺时针为负）：左手上移、右手下移
    hands.setWheelAngle(-0.6);
    const rightTurnL = worldPos(hands.leftHand);
    const rightTurnR = worldPos(hands.rightHand);
    expect(rightTurnL.y).toBeGreaterThan(centerL.y + 0.03);
    expect(rightTurnR.y).toBeLessThan(centerR.y - 0.05);

    // 极低速满舵平滑限幅且顶点无 NaN
    hands.setWheelAngle(3.8);
    expect(hands.currentAngle).toBeGreaterThan(1.95);
    expect(hands.currentAngle).toBeLessThan(2.3);
    for (let i = 0; i < armAttr.count; i++) {
      expect(Number.isFinite(armAttr.getX(i))).toBe(true);
      expect(Number.isFinite(armAttr.getY(i))).toBe(true);
      expect(Number.isFinite(armAttr.getZ(i))).toBe(true);
    }

    // 按喇叭砸方向盘：右手抬手后砸向中央喇叭盖，左手保持握盘，松开后顺滑回到轮缘
    hands.setWheelAngle(0);
    const gripR = worldPos(hands.rightHand);
    const gripL = worldPos(hands.leftHand);
    // 抬手蓄力阶段（~50 ms）
    for (let f = 0; f < 3; f++) hands.updateHorn(true, 1 / 60);
    const windupR = worldPos(hands.rightHand);
    expect(windupR.y).toBeGreaterThan(gripR.y);
    expect(windupR.z).toBeGreaterThan(gripR.z);

    // 砸中中央喇叭盖（~140 ms）
    let peakRecoil = 0;
    for (let f = 0; f < 10; f++) {
      hands.updateHorn(true, 1 / 60);
      peakRecoil = Math.max(peakRecoil, hands.wheelRecoil);
    }
    const slammedR = worldPos(hands.rightHand);
    const stillL = worldPos(hands.leftHand);
    expect(hands.hornSlamBlend).toBeCloseTo(1, 3);
    expect(Math.abs(slammedR.x)).toBeLessThan(0.05);
    expect(slammedR.y).toBeGreaterThan(0.02);
    expect(slammedR.y).toBeLessThan(0.08);
    expect(peakRecoil).toBeGreaterThan(0.1);
    expect(stillL.distanceTo(gripL)).toBeLessThan(1e-4);

    // 松开后经过回握时间平滑回到 1:45 握点且右臂顶点无 NaN
    for (let f = 0; f < 40; f++) hands.updateHorn(false, 1 / 60);
    expect(hands.hornSlamBlend).toBeCloseTo(0, 3);
    expect(worldPos(hands.rightHand).distanceTo(gripR)).toBeLessThan(1e-3);
    const rightArmAttr = rightArm.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < rightArmAttr.count; i++) {
      expect(Number.isFinite(rightArmAttr.getX(i))).toBe(true);
      expect(Number.isFinite(rightArmAttr.getY(i))).toBe(true);
      expect(Number.isFinite(rightArmAttr.getZ(i))).toBe(true);
    }
  });
});
