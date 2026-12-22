import * as THREE from 'three';
import { Coachwork, finish, lerp, v } from './Coachwork';
import type { VehicleSpec, WheelPose } from '../../../core/types';

/** 胎面绕 X 轴旋转，制动钳只随悬挂和转向移动。局部 +X 为轮辋外侧。 */
function rim(spec: VehicleSpec, reduced: boolean) {
  const r = spec.wheelRadius;
  const mpv = spec.id === 'v800';
  const alloy = finish(mpv ? 0xe6dccb : 0xe1e9ef, .86, .19);
  const graphite = finish(0x30373f, .7, .28);
  const rubber = finish(0x15171a, .02, .76, 'Tire');
  const disk = finish(0x868783, .7, .38);
  const wheel = new THREE.Group();
  const parts = new Coachwork(reduced);
  const section = (material: THREE.Material, points: number[][]) => {
    const ring = points.map(([x, radius]) => new THREE.Vector2(radius!, x!));
    parts.add(material, new THREE.LatheGeometry(ring, reduced ? 24 : 48).rotateZ(-Math.PI / 2));
  };
  // 双层胎壁、三道排水槽与外翻的抛光轮缘。
  section(rubber, [
    [-.123, .253], [-.127, r - .04], [-.119, r - .016], [-.096, r],
    ...(reduced ? [] : [-.05, 0, .05]).flatMap(x => [[x - .007, r], [x - .005, r - .008], [x + .005, r - .008], [x + .007, r]]),
    [.096, r], [.119, r - .016], [.13, r - .04], [.131, .294], [.126, .275], [.12, .25],
  ]);
  const polished = finish(0xf4f4f6, .68, .236);
  const black = finish(0x111418, .31, .34);
  const outer = mpv ? .294 : .289;
  section(polished, [[.1,.25],[.123,outer-.012],[.132,outer-.006],[.134,outer],[.125,outer+.006],[.096,outer]]);
  section(graphite, [[.12,outer-.012],[-.09,outer-.012],[-.09,.002]]);
  section(disk, [[.032, .001], [.032, .212], [.054, .212], [.054, .001]]);
  const polar = (depth: number, rad: number, angle: number) => v(depth, rad * Math.cos(angle), rad * Math.sin(angle));
  if (mpv) {
    // 抛光的整面轮盖，外圈二十条独立窄槽。
    section(polished, [[.134,.002],[.134,.062],[.143,.089],[.13,.173],[.12,.238],[.12,.243]]);
    section(alloy, [[.118,.232],[.128,.242],[.132,.249]]);
    for (let i = 0; i < 20; i++) {
      const angle = i * Math.PI / 10;
      parts.skin(polished, 1, 2, (u, t) => polar(.129, .238 + .051 * t, angle + (u - .5) * (.084 - t * .041)));
      parts.skin(alloy, 1, 2, (u, t) => polar(.128, .132 + .114 * t, angle + (u - .5) * .011));
    }
    section(black, [[.149,0],[.149,.044],[.136,.047]]);
    section(alloy, [[.149,.045],[.149,.052],[.135,.063]]);
    parts.tube(polished, [v(.152, .036, 0), v(.152, 0, .015), v(.152, -.036, 0), v(.152, 0, -.015)], .004, true);
  } else {
    // 五片扇形双色轮辐和内层黑色风道，中心盖外侧保留螺栓。
    section(black, [[.092,0],[.092,.27],[.118,.274]]);
    for (let i = 0; i < 5; i++) {
      const a = 2 * Math.PI * i / 5;
      const blade = (u: number, t: number, base: boolean) => {
        const width = lerp(.507,.592,t) + (base ? .082 : 0);
        return polar((base ? .111 : .124) + .013 * Math.sin(t * 2.5) - .015 * (u - .5) ** 2,
          lerp(.086, .275, t), a + (u - .5) * width);
      };
      parts.skin(graphite, 6, 5, (u, t) => blade(u,t,true));
      parts.skin(alloy, 6, 6, (u, t) => blade(u,t,false));
      for (const edge of [0, 1]) {
        parts.skin(black, 1, 5, (u, t) => blade(edge,t,false).lerp(blade(edge,t,true), u));
        parts.line(polished, 7, .0027, t => blade(edge,t,false));
      }
      const bolt = polar(.141, .058, a);
      parts.add(graphite, new THREE.CylinderGeometry(.012, .012, .009, 8).rotateZ(Math.PI / 2)
        .translate(bolt.x, bolt.y, bolt.z));
    }
    section(black, [[.132,0],[.132,.087],[.114,.102]]);
    section(polished, [[.142,0],[.142,.031],[.13,.035]]);
    parts.box(black, v(.144,0,0), v(.005,.018,.028));
  }
  parts.build(wheel);
  return wheel;
}

export class AlloyWheels {
  private readonly hubs: THREE.Group[] = [];
  constructor(group: THREE.Group, spec: VehicleSpec, reduced: boolean) {
    const template = rim(spec, reduced);
    const caliper = new Coachwork(reduced);
    caliper.box(finish(spec.id === 'su7' ? 0xe42213 : 0x364051), v(.069, .015, .167), v(.044, .212, .07), .022);
    const brake = new THREE.Group();
    caliper.build(brake);
    for (let i = 0; i < 4; i++) {
      const side = i % 2 ? 1 : -1;
      const hub = new THREE.Group();
      hub.name = 'Wheel' + i;
      hub.position.set(side * spec.wheelTrackHalf, -.4, (spec.axleCenterZ ?? 0) + (i < 2 ? -1 : 1) * spec.wheelBaseHalf);
      hub.scale.x = side;
      hub.add(template.clone(), brake.clone());
      group.add(hub);
      this.hubs.push(hub);
    }
  }

  update(prev: WheelPose[], curr: WheelPose[], alpha: number): void {
    for (let i = 0; i < this.hubs.length; i++) {
      const b = curr[i];
      if (!b) continue;
      const a = prev[i] ?? b, hub = this.hubs[i]!;
      hub.position.y = lerp(a.localPosition.y, b.localPosition.y, alpha);
      hub.rotation.y = lerp(a.steering, b.steering, alpha);
      hub.children[0]!.rotation.x = lerp(a.rotation, b.rotation, alpha);
    }
  }
}
