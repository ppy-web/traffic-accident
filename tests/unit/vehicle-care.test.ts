import { afterEach, describe, expect, it, vi } from 'vitest';
import { garageModel } from '../../src/app/Garage';
import {
  cleanCar, damagePercent, loadFleet, roadCondition, saveCondition, serviceCar,
} from '../../src/app/VehicleCare';

const impact = {front:20, rear:4, left:0, right:6};

afterEach(() => vi.unstubAllGlobals());

describe('车库跨局车况', () => {
  it('发车时固定基准，渲染、切后台、回放、结算不会叠加同一段里程', () => {
    const departure = roadCondition(cleanCar(), impact, 400);
    const out = cleanCar();
    const now = {...impact, left:5};
    for (let i = 0; i < 10; i++) roadCondition(departure, now, 1200, out);
    expect(out.damage).toEqual({front:40, rear:8, left:5, right:12});
    expect(out.dirt).toBeCloseTo(40 + .28*65);
    expect(departure.damage).toEqual(impact);
    expect(departure.dirt).toBeCloseTo(10 + .28*30);
    expect(now.left).toBe(5);
    const severe = roadCondition(out,{...impact, front:90},8500);
    expect(severe.damage.front).toBe(100);
    expect(damagePercent(severe)).toBe(100);
    expect(severe.dirt).toBe(100);
  });

  it('扳手只修车，水枪只洗泥；预览不改原始车况', () => {
    const car = {damage:impact, dirt:92};
    expect(serviceCar(car,'repair',.5)).toEqual({damage:{front:10, rear:2, left:0, right:3}, dirt:92});
    expect(serviceCar(car,'wash',.75)).toEqual({damage:impact,dirt:23});
    expect(serviceCar(car,'wash',-.1)).toEqual(car);
    const repaired = serviceCar(car,'repair',1.1);
    expect(repaired.damage).toEqual(cleanCar().damage);
    expect(repaired.dirt).toBe(92);
    expect(serviceCar(repaired,'wash')).toEqual(cleanCar());
    expect(car.damage.front).toBe(20);
    expect(car.dirt).toBe(92);
  });

  it('按底盘单独保存，警用涂装沿用轩逸车况，损坏数据安全降级', () => {
    let data = '{"su7":{"damage":{"front":-4,"rear":156,"right":"80"},"dirt":12},"unknown":{},"police":{}}';
    vi.stubGlobal('localStorage',{getItem:()=>data, setItem:(_:string,v:string)=>{data=v;}});
    const fleet = loadFleet();
    expect(fleet).toEqual({su7:{damage:{front:0,rear:100,left:0,right:0},dirt:12}});
    const next = saveCondition(fleet, garageModel('police'), {damage:impact,dirt:12});
    saveCondition(next,'v800',cleanCar());
    expect(loadFleet()['sedan-v1']).toEqual({damage:impact,dirt:12});
    expect(loadFleet().su7).toEqual(fleet.su7);
    expect(fleet['sedan-v1']).toBeUndefined();
    data = '{';
    expect(loadFleet()).toEqual({});
    vi.stubGlobal('localStorage',undefined);
    expect(loadFleet()).toEqual({});
    expect(saveCondition({},'heavy-truck',cleanCar())['heavy-truck']).toEqual(cleanCar());
  });
});
