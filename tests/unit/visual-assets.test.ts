import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SEDAN_SPEC } from '../../src/core/types';
import { BIOME_LENGTH, BIOMES } from '../../src/core/world/BiomeTimeline';
import { HIGHWAY_SPEC, TOTAL_ROAD_WIDTH } from '../../src/core/world/HighwayConfig';
import { fitSedan, rollWheel, sedanWheels } from '../../src/render/views/SedanRig';
import { barriers } from '../../src/render/views/RoadFurniture';
import { roadSurface } from '../../src/render/views/Pavement';
import { tunnelCover } from '../../src/render/views/Scenery';
import { terrainHeight } from '../../src/render/views/Terrain';

interface Primitive {
  material: number;
  indices: number;
  attributes: Record<string,number>;
}
interface Model {
  nodes: {name: string; translation?: [number,number,number]; mesh: number}[];
  materials: {name: string}[];
  meshes: {primitives: Primitive[]}[];
  accessors: {count: number; type: string}[];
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

describe('车模导出与实际挂点', () => {
  for (const name of ['player-sedan-draco','player-sedan-mobile','traffic-sedan']) {
    it(name+' 保留独立轮毂以及运行时贴图坐标', () => {
      const model = readModel(name);
      expect(model.asset.copyright).toContain('CC BY 4.0');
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
      const parts = new Map(model.meshes.flatMap(mesh =>
        mesh.primitives.map(p=>[model.materials[p.material]!.name,p] as const)));
      if (player) {
        expect(car.getObjectByName('Steering_Wheel')).toBeDefined();
        expect(parts.has('Stop_lamp')).toBe(true);
        expect(parts.has('Projector')).toBe(true);
        for (const wheel of wheels) {
          const caliper = car.getObjectByName(wheel.name.replace('Wheel_','BrakePad_'));
          expect(caliper?.position.toArray()).toEqual(wheel.position.toArray());
        }
      }
      for (const key of ['Coachwork','Mirror','LED_Red','Glass']) expect(parts.has(key)).toBe(true);
      for (const key of player ? ['Plate','Screens'] : ['Plate']) {
        const attributes = parts.get(key)!.attributes;
        const uv = model.accessors[attributes.TEXCOORD_0!];
        expect(uv?.type).toBe('VEC2');
        expect(uv?.count).toBe(model.accessors[attributes.POSITION!]!.count);
      }
    });
  }

  it('移动版与交通车使用更少的三角形', () => {
    const high = triangles(readModel('player-sedan-draco'));
    const low = triangles(readModel('player-sedan-mobile'));
    expect(low).toBeLessThan(high/3);
    expect(triangles(readModel('traffic-sedan'))).toBeLessThan(low);
  });

  it('将不对称的原模型校准到路面和物理车长，左右轮胎朝同一方向滚动', () => {
    const model = new THREE.Group();
    model.add(new THREE.Mesh(new THREE.BoxGeometry(2,1.5,5).translate(0.1,1,0.35)));
    fitSedan(model,DEFAULT_SEDAN_SPEC.chassisSize.length);
    const box = new THREE.Box3().setFromObject(model,true);
    expect(box.min.y).toBeCloseTo(0);
    expect(box.min.z).toBeCloseTo(-2.2);
    expect(box.max.z).toBeCloseTo(2.2);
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
        expect(geo.getAttribute('color').getX(i)).toBe(1);
        expect(geo.getAttribute('uv').getY(i)).toBe(p.getZ(i)<0 ? 1 : 0);
      }
    }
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
    const cycle = BIOME_LENGTH*BIOMES.length;
    for (let s=-400;s<=cycle;s+=100) {
      for (const x of [-93,19,67,120]) expect(terrainHeight(x,s+cycle)).toBeCloseTo(terrainHeight(x,s));
      expect(tunnelCover(s)).toBeCloseTo(tunnelCover(s-cycle));
    }
    expect(tunnelCover(1100)).toBe(1);
    expect(tunnelCover(980)).toBe(0);
    expect(tunnelCover(1035)).toBeGreaterThan(0);
    expect(tunnelCover(1035)).toBeCloseTo(tunnelCover(1165));
  });
});
