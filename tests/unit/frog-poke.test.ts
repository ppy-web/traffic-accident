import { describe, expect, it } from 'vitest';
import { laughs, laughPose, pokeFrog } from '../../src/app/FrogPoke';

describe('奶蛙戳戳', () => {
  it('两声、四声、完整笑声依次衔接，按压立即生效', () => {
    const one = pokeFrog(undefined,0,1);
    const two = pokeFrog(one,60,-1);
    const three = pokeFrog(two,120,1);
    expect(laughs.slice(0,2).map(c=>c.beats.length)).toEqual([2,4]);
    expect(three.starts).toEqual([0,356,1053]);
    expect(three.until).toBe(1053+2590);
    expect(laughPose(three,450,false)!.frame).toBeGreaterThan(17);
    expect(laughPose(three,three.until+340,false)).toBeUndefined();
    expect(pokeFrog(three,three.until+400).starts).toHaveLength(1);
  });

  it('隔开两次短笑时平滑起落，连戳力度增强，长停顿后重新从两声开始', () => {
    const one = pokeFrog(undefined,0);
    const two = pokeFrog(one,830);
    const three = pokeFrog(two,2020);
    const heights = [one,two,three].map(p=>laughPose(p,p.hit+66,false)!.squash);
    expect(heights[0]).toBeGreaterThan(heights[1]!);
    expect(heights[1]).toBeGreaterThan(heights[2]!);
    expect(laughPose(one,735,false)).toBeUndefined();
    expect(laughPose(two,830,false)!.frame).toBe(0);
    expect(laughPose(one,80,false)!.sway).toBeGreaterThan(0);
    expect(laughPose(pokeFrog(undefined,0,-1),80,false)!.sway).toBeLessThan(0);
    expect(pokeFrog(two,2330).starts).toHaveLength(3);
    expect(pokeFrog(two,2331).starts).toEqual([2331]);
  });

  it('持续连戳不把弯腰重置，不叠加音轨，也不会排队很久', () => {
    let poke = pokeFrog(undefined,0);
    for (let t=30;t<=12300;t+=30) {
      poke = pokeFrog(poke,t);
      const pose = laughPose(poke,t+5,false)!;
      expect(poke.kicks.length).toBeLessThanOrEqual(6);
      expect(pose.squash).toBeGreaterThan(.7);
      expect(pose.squash).toBeLessThan(1.3);
      if (t > 400) {
        expect(pose.frame).toBeGreaterThanOrEqual(18);
        expect(pose.frame).toBeLessThan(24);
        expect(poke.starts).toEqual([0,356,1053]);
        expect(poke.until-t).toBeGreaterThan(0);
        expect(poke.until-t).toBeLessThanOrEqual(4090);
      }
    }
    expect(laughPose(poke,12340,true)).toMatchObject({squash:1, sway:0, lean:0});
    expect(laughPose(poke,poke.until+340,true)).toBeUndefined();
  });

  it.each([85,95,110,145])('间隔 %d 毫秒的新按压能压住刚才的回弹', interval => {
    const one = pokeFrog(undefined,0);
    const two = pokeFrog(one,interval);
    const three = pokeFrog(two,interval*2);
    const squeeze = (p: typeof one) => laughPose(p,p.hit+68,false)!.squash;
    expect(squeeze(two)).toBeLessThan(squeeze(one));
    expect(squeeze(three)).toBeLessThan(squeeze(two));
  });
});
