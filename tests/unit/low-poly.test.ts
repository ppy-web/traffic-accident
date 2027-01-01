import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { sceneryBlend, themeAt, themes } from '../../src/render/views/ScenicRoute';
import { Terrain, terrainHeight } from '../../src/render/views/Terrain';

describe('低多边形沿线景观', () => {
  it('前 20 km 包含全部主题，长途循环在换原点和回放后仍可按里程还原', () => {
    const first = Array.from({length:100},(_,i)=>themeAt(i*200+100));
    expect(new Set(first)).toEqual(new Set(themes));
    expect(themeAt(-300)).toBe('foothills');
    for (let s=30000;s<45600;s+=200) {
      expect(themeAt(s+15600)).toBe(themeAt(s));
      for (const x of [-90,23,107]) expect(terrainHeight(x,s-.001)).toBeCloseTo(terrainHeight(x,s+.001),2);
    }
    expect(sceneryBlend(15000)).toEqual({from:'alpine',to:'coast',t:.5});
    expect(terrainHeight(60,15900)).toBeLessThan(-2);
    expect(terrainHeight(-60,15900)).toBeGreaterThan(2);
  });

  it('地标和树木按分段确定性生成，复用原型且保留匝道净空', () => {
    const terrain = new Terrain();
    const a = terrain.build(28);
    terrain.build(88);
    const b = terrain.build(28);
    expect(a.forest.geometry).toBe(b.forest.geometry);
    expect(a.forest.instanceMatrix.array).toEqual(b.forest.instanceMatrix.array);
    expect(a.forest.count).toBeGreaterThan(30);
    const gap = terrain.build(28,true).forest;
    const matrix = new THREE.Matrix4();
    for (let i=0;i<gap.count;i++) {
      gap.getMatrixAt(i,matrix);
      expect(matrix.elements[12]).toBeLessThan(0);
    }
    for (const key of [1,6,12,28,41,56,79,91]) {
      terrain.build(key).group.traverse(obj=>{
        if (!(obj instanceof THREE.Mesh)) return;
        expect(obj.material.map).toBeNull();
        expect(obj.material.flatShading).toBe(true);
        expect(obj.geometry.getAttribute('position').array.every(Number.isFinite)).toBe(true);
      });
    }
  });
});
