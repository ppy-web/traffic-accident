import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { nextTunnelBounds, routeBiomeAt, routeBackdropWeights, segmentAt } from '../../src/core/world/RouteScript';
import { tunnelCoverAt } from '../../src/core/world/BiomeTimeline';
import { weatherAt } from '../../src/core/world/WeatherTimeline';
import { tunnelBlockedByInterchange } from '../../src/core/world/StageTimeline';
import { trainAt } from '../../src/render/views/DynamicLife';
import { greenPlate } from '../../src/render/views/TrafficModels';
import { applyStageGrading, GRADE_UNIFORMS, installColorGrading, setNeutralGrading } from '../../src/render/effects/ColorGrading';
import { candidateMetrics, localBody, LOCAL_TRAFFIC, trafficAppearance } from '../../src/render/views/vehicles/NpcCandidateMeshes';

describe('绝对里程与分段生成', () => {
  it('普通轿车每十组牌照中四组为新能源，重复取样不改变颜色', () => {
    const palette = Array.from({length:10},(_,i)=>greenPlate(i));
    expect(palette.filter(Boolean)).toHaveLength(4);
    expect(Array.from({length:10},(_,i)=>greenPlate(i+50))).toEqual(palette);
  });

  it('固定机位覆盖规划地貌，所有洞口、ETC、跨线桥均有净空', () => {
    expect([2000,5000,8000,12000,13785,16000,18000,22000,26000,32000].map(routeBiomeAt))
      .toEqual(['plain','suburb','windhills','windhills','mountain','watertown','bridge','logistics','suburb','plateau']);
    for (const m of [5000,8000,12000,16000,18000,22000,26000,32000]) expect(tunnelCoverAt(m)).toBe(0);
    const gates: number[] = [];
    for (let i=0;i<150;i++) {
      const seg = segmentAt(i);
      if (seg.hasEtcGantry) gates.push(i*200);
      expect([seg.hasEtcGantry,seg.hasTunnel,seg.hasVms,seg.hasOverpass].filter(Boolean).length).toBeLessThan(2);
      if (seg.isTunnelEntrance) {
        const {enterS,exitS,centerS} = nextTunnelBounds(i*200);
        expect(enterS).toBe(i*200);
        expect(exitS-enterS).toBe(1000);
        expect(tunnelBlockedByInterchange(centerS)).toBe(false);
        expect(segmentAt(i+4).isTunnelExit).toBe(true);
      }
    }
    expect(gates.length).toBeGreaterThanOrEqual(10);
    for (const [i,gate] of gates.slice(1).entries()) {
      expect(gate-gates[i]!).toBeGreaterThanOrEqual(2000);
      expect(gate-gates[i]!).toBeLessThanOrEqual(3000);
    }
  });

  it('随机访问、负里程与缓存冲突不改变路线及远景混合', () => {
    for (const i of [-9,0,4,10,54,62,77,104,111,150,399,9000]) {
      const segment = segmentAt(i), weights = routeBackdropWeights(i*200);
      segmentAt(i+256);
      expect(segmentAt(i)).toEqual(segment);
      expect(routeBackdropWeights(i*200)).toEqual(weights);
      const a = routeBackdropWeights(i*200-.01), b = routeBackdropWeights(i*200+.01);
      for (const key of ['mountain','suburb','plain','plateau'] as const) expect(a[key]).toBeCloseTo(b[key],3);
    }
    for (let m=30000;m<=48000;m+=200) expect(routeBiomeAt(m)).toBe(routeBiomeAt(m+6000));
  });

  it('高铁运动由绝对时钟推导，换原点与不同车速不改变 300 km/h', () => {
    expect(trainAt(3,1850)).toBe(trainAt(3,2100));
    expect(trainAt(3,500)-trainAt(4,500)).toBeCloseTo(300/3.6);
    expect(trainAt(0,0)).toBe(trainAt(0,0));
  });

  it('Three 克隆后的着色器仍接收天气参数，展台能切回中性', () => {
    installColorGrading();
    const uniforms = THREE.UniformsUtils.clone(THREE.ShaderLib.standard.uniforms);
    expect(uniforms.uGradeGain!.value).toBe(GRADE_UNIFORMS.uGradeGain.value);
    applyStageGrading(weatherAt(12000));
    expect(uniforms.uGradeSatGamma!.value[0]).toBeCloseTo(1.15);
    applyStageGrading(weatherAt(26000));
    expect(uniforms.uGradeGain!.value[2]).toBeCloseTo(1.06);
    setNeutralGrading();
    expect(Array.from(uniforms.uGradeGain!.value)).toEqual([1,1,1]);
  });

  it('三款本地车近远景共用外廓，保留原有任务和装货车', () => {
    expect(trafficAppearance({id:13,kind:'truck',truck:true},'su7')).toBeNull();
    expect(trafficAppearance({id:4,kind:'truck',truck:true,boss:'freight'},'su7')).toBeNull();
    for (const model of LOCAL_TRAFFIC) {
      const ref = candidateMetrics(model,1);
      for (const low of [true,false]) {
        const geo = localBody(model,low);
        geo.computeBoundingBox();
        const size = geo.boundingBox!.getSize(new THREE.Vector3());
        expect(size.x).toBeCloseTo(ref.width,1);
        expect(Math.abs(size.z-ref.length)).toBeLessThan(.15);
        expect(geo.boundingBox!.min.y).toBeCloseTo(0);
        expect(geo.boundingBox!.max.y).toBeCloseTo(ref.height,1);
        geo.dispose();
      }
    }
  });
});
