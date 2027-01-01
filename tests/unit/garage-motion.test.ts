import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { arrivalTime, departureTime, garageMotion } from '../../src/render/views/GarageMotion';
import { doorDuration } from '../../src/render/views/GarageDoor';
import { CameraRig } from '../../src/render/camera/CameraRig';
import { PLAYER_VEHICLES } from '../../src/core/PlayerVehicles';
import { scoreSession } from '../../src/core/scoring/ScoringEngine';
import { inResultGarage } from '../../src/app/Garage';

describe('出库和回库时间轴', () => {
  afterEach(() => vi.restoreAllMocks());

  it('提前结束仍回到车库，回放、特写和练习期间不遮住原场景', () => {
    const result = scoreSession({
      distanceMeters: 6, damage: { front:0, left:0, rear:0, right:0 }, damagePct: 0,
      incidents: [], impacts: [], reason: 'normal', replayAvailable: false,
    });
    const review = { result, replay: false, highlight: false, practiceOriginal: null };
    expect(result.score).toBeNull();
    expect(inResultGarage(review)).toBe(true);
    expect(inResultGarage({ ...review, result: null })).toBe(false);
    expect(inResultGarage({ ...review, replay: true })).toBe(false);
    expect(inResultGarage({ ...review, highlight: true })).toBe(false);
    expect(inResultGarage({ ...review, practiceOriginal: {
      type: 'suddenBrake', id: 'practice', targetId: 1, start: 2, end: 3, firstVisible: 2,
      firstInput: null, contact: null, outcome: 'avoided', damageAtStart: 0, damageDelta: 0,
    }})).toBe(false);
  });

  it('奶蛙坐稳关门后才前进，回库停稳后再下车', () => {
    expect(garageMotion(0,true)).toMatchObject({seated:false,expand:0,road:0,shutter:0});
    expect(garageMotion(doorDuration,true)).toMatchObject({seated:true,finished:false});
    expect(garageMotion(doorDuration,true).z).toBeCloseTo(0);
    expect(garageMotion(2.2,true).z).toBeLessThan(0);
    expect(garageMotion(departureTime,true)).toMatchObject({seated:true,road:1,shutter:1,finished:true});
    expect(garageMotion(0,false)).toMatchObject({seated:true,road:1,shutter:1,finished:false});
    expect(garageMotion(0,false).z).toBeCloseTo(garageMotion(departureTime,true).z);
    expect(garageMotion(arrivalTime,false)).toMatchObject({seated:false,expand:0,road:0,shutter:0,finished:true});
    for (const leaving of [false,true]) {
      for (let t=0;t<departureTime;t+=1/60) {
        const sample = garageMotion(t,leaving);
        if (sample.road > 0) expect(sample).toMatchObject({expand:1,chase:1,seated:true});
        if (!sample.seated) expect(sample.z).toBeCloseTo(0);
      }
    }
  });

  it('驾驶舱、事故特写和出口特写先过渡到跟车位，期间不穿过车身', () => {
    const car = new THREE.Group();
    const cam = new THREE.PerspectiveCamera(54,16/9);
    const rig = new CameraRig();
    const clock = vi.spyOn(performance,'now').mockReturnValue(0);
    const align = (at: number) => {
      clock.mockReturnValue(at);
      rig.update(car,cam,PLAYER_VEHICLES.su7,80,1/60,false,undefined,false,false,true);
      return rig.returnCover;
    };
    rig.setMode('cockpit');
    rig.snap(car,cam,PLAYER_VEHICLES.su7);
    expect(align(0)).toBe(1);
    expect(align(220)).toBeCloseTo(.5);
    expect(rig.crossingRoof).toBe(false);
    expect(align(440)).toBeUndefined();
    expect(rig.inside).toBe(false);
    for (const exit of [false,true]) {
      if (exit) rig.exitHighlight(car,cam,1,false);
      else rig.highlight(car,cam,.8,'front');
      const before = cam.position.clone();
      expect(align(600)).toBe(0);
      expect(cam.position.distanceTo(before)).toBeLessThan(.001);
      expect(align(890)).toBe(0);
      expect(cam.position.length()).toBeGreaterThan(4);
      expect(align(1180)).toBeUndefined();
      expect(cam.position.z).toBeGreaterThan(4);
    }
  });
});
