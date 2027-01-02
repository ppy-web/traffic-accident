import { afterEach, describe, expect, it, vi } from 'vitest';
import { ARCADE_DAMAGE_LIMIT } from '../../src/core/model';
import { garageModel } from '../../src/app/Garage';
import {
  applyScars, cleanCar, damagePercent, loadFleet, loadScars, roadCondition, saveCondition, saveScars,
  serviceCar, toggleSideScar,
} from '../../src/app/VehicleCare';

const impact = {front:20, rear:4, left:0, right:6};

afterEach(() => vi.unstubAllGlobals());

describe('车库跨局车况', () => {
  it('发车时固定基准，渲染、切后台、回放、结算不会叠加同一段里程', () => {
    const departure = roadCondition(cleanCar(), impact, 400);
    const originalDirt = departure.dirt;
    const now = {...impact, left:5};
    const once = roadCondition(departure, now, 1200);
    const out = cleanCar();
    for (let i = 0; i < 10; i++) roadCondition(departure, now, 1200, out);
    expect(out).toEqual(once);
    expect(out.damage).toEqual({front:40, rear:8, left:5, right:12});
    expect(out.dirt).toBeGreaterThan(originalDirt);
    expect(departure.damage).toEqual(impact);
    expect(departure.dirt).toBe(originalDirt);
    expect(now.left).toBe(5);
  });

  it('满损后保留分区损伤，车况百分比与泥污仍封顶 100', () => {
    const base = { damage: { ...impact, front: 100 }, dirt: 90 };
    const severe = roadCondition(base, impact, 8500);
    expect(severe.damage.front).toBe(base.damage.front + impact.front);
    expect(damagePercent(severe)).toBe(100);
    expect(severe.dirt).toBe(100);
    const capped = roadCondition(base, { ...impact, front: ARCADE_DAMAGE_LIMIT }, 8500);
    expect(capped.damage.front).toBe(ARCADE_DAMAGE_LIMIT);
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
    const rear = ARCADE_DAMAGE_LIMIT - 1;
    let data = JSON.stringify({
      su7: { damage: { front: -4, rear, left: ARCADE_DAMAGE_LIMIT + 1, right: '80' }, dirt: 12 },
      unknown: {}, police: {},
    });
    vi.stubGlobal('localStorage',{getItem:()=>data, setItem:(_:string,v:string)=>{data=v;}});
    const fleet = loadFleet();
    expect(fleet).toEqual({su7:{damage:{front:0,rear,left:ARCADE_DAMAGE_LIMIT,right:0},dirt:12}});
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

  it('战痕留念独立存档并封顶磨损，一键修车后外观仍保留勾选的战痕', () => {
    let raw = '';
    vi.stubGlobal('localStorage', { getItem: () => raw || null, setItem: (_: string, v: string) => { raw = v; } });
    const bruised = { damage: { front: 82, rear: 0, left: 26, right: 0 }, dirt: 40 };
    const keptFront = toggleSideScar(bruised, undefined, 'front');
    expect(keptFront.front).toBe(45);
    expect(toggleSideScar(bruised, keptFront, 'rear').rear).toBeUndefined();
    saveScars({ su7: keptFront });
    expect(loadScars().su7).toEqual({ front: 45 });

    const repaired = serviceCar(bruised, 'repair');
    expect(repaired.damage.front).toBe(0);
    const visual = applyScars(repaired, loadScars().su7);
    expect(visual.damage.front).toBe(45);
    expect(visual.damage.left).toBe(0);

    // 再次点击同一侧取消保留
    expect(toggleSideScar(bruised, keptFront, 'front')).toEqual({});
    raw = '{broken';
    expect(loadScars()).toEqual({});
  });
});
