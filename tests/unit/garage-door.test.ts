import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { doorDuration, openDriverDoor } from '../../src/render/views/GarageDoor';

function surfaceArea(geometry: THREE.BufferGeometry): number {
  const vertices = geometry.getAttribute('position');
  const index = geometry.index;
  const triangle = new THREE.Triangle();
  const point = (k: number) => new THREE.Vector3().fromBufferAttribute(vertices,index?.getX(k) ?? k);
  let area = 0;
  for (let i=0;i<(index?.count ?? vertices.count);i+=3) {
    area += triangle.set(point(i),point(i+1),point(i+2)).getArea();
  }
  return area;
}

describe('车库驾驶侧车门', () => {
  it.each([true,false])('切门时保留顶点属性、面积、受损材质，关门还原原车网格 (索引 %s)', indexed => {
    const car = new THREE.Group();
    car.position.y = .67;
    const box = new THREE.BoxGeometry(.1,1.5,2.8);
    const source = indexed ? box : box.toNonIndexed();
    const body = new THREE.Mesh(source,new THREE.MeshStandardMaterial());
    body.name = 'Coachwork';
    body.position.set(-.86,.13,-.37);
    const passenger = body.clone();
    passenger.position.x *= -1;
    car.add(body,passenger);
    const area = surfaceArea(source);
    const door = openDriverDoor(car,'sedan-v1')!;
    const pivot = car.getObjectByName('DriverDoor')!;
    const panel = pivot.children[0] as THREE.Mesh;
    expect(panel.material).toBe(body.material);
    expect(panel.getWorldPosition(new THREE.Vector3()).distanceTo(
      body.getWorldPosition(new THREE.Vector3()))).toBeLessThan(1e-6);
    expect(panel.geometry.attributes.uv!.count).toBeGreaterThan(source.attributes.uv!.count);
    expect(panel.geometry.attributes.normal!.count).toBe(panel.geometry.attributes.uv!.count);
    expect(surfaceArea(panel.geometry)).toBeGreaterThan(1);
    expect(surfaceArea(body.geometry)+surfaceArea(panel.geometry)).toBeCloseTo(area,5);
    expect(passenger.geometry).toBe(source);
    door.update(.5);
    expect(pivot.rotation.y).toBeLessThan(-1);
    door.update(doorDuration);
    expect(Math.abs(pivot.rotation.y)).toBeLessThan(1e-6);
    door.close();
    expect(body.geometry).toBe(source);
    expect(car.getObjectByName('DriverDoor')).toBeUndefined();
    const next = openDriverDoor(car,'sedan-v1')!;
    expect((car.getObjectByName('DriverDoor')!.children[0] as THREE.Mesh).geometry).toBe(panel.geometry);
    next.close();
  });

  it('车窗与门框无交集时不改动原车', () => {
    const car = new THREE.Group();
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(),new THREE.MeshStandardMaterial());
    pane.name = 'Glass';
    pane.position.set(.89,.9,0);
    car.add(pane);
    expect(openDriverDoor(car,'su7')).toBeUndefined();
    expect(car.children).toHaveLength(1);
  });
});
