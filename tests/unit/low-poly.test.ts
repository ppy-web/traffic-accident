import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { sceneryBlend, themeAt, themes } from '../../src/render/views/ScenicRoute';
import { landmarks } from '../../src/render/views/Landmarks';
import { StaticBatch } from '../../src/render/views/StaticBatch';
import { SeededRandom } from '../../src/core/rng/SeededRandom';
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

  it('地标避开右侧匝道，不能只裁掉树木', () => {
    for (const theme of themes) {
      for (let key=0;key<12;key++) {
        const batch = new StaticBatch();
        landmarks(batch,key,theme,true,new SeededRandom(2314+key*911));
        const geometry = batch.geometry();
        const positions = geometry.getAttribute('position');
        let nearest = Infinity;
        for (let i=0;i<positions.count;i++) {
          const x = positions.getX(i);
          // 森林左侧的树冠会跨过道路中线。只检查路面上方 10 米以内的行车空间。
          if (x>0 && positions.getY(i)<=10) nearest = Math.min(nearest,x);
        }
        expect(nearest,theme+' / '+key).toBeGreaterThan(58);
        geometry.dispose();
      }
    }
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
