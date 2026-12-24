import * as THREE from 'three';
import { Coachwork, clearcoatFinish, finish, lerp, v } from './Coachwork';
import type { VehicleSpec, WheelPose } from '../../../core/types';

/** 胎面绕 X 轴旋转，制动钳只随悬挂和转向移动。局部 +X 为轮辋外侧。 */
function rim(spec: VehicleSpec, reduced: boolean) {
  const r = spec.wheelRadius;
  const mpv = spec.id === 'v800';

  const rubber = finish(0x16181c, .04, .78, 'Tire');
  const sidewall = finish(0x1d2025, .06, .68, 'Tire');
  const disk = finish(0x7e8389, .78, .32);
  const darkCavity = finish(0x14171c, .42, .42);
  const graphite = finish(0x373e47, .78, .24);
  const brushed = clearcoatFinish(mpv ? 0xd9d6d0 : 0xcdd6df, .86, .19, .55, .12);
  const mirrorAlloy = clearcoatFinish(mpv ? 0xe8e4dc : 0xe0e8f0, .92, .13, .75, .08);
  const satinChampagne = clearcoatFinish(0xcbc5ba, .84, .22, .45, .14);
  const blackGloss = clearcoatFinish(0x12161c, .38, .26, .85, .10);

  brushed.envMapIntensity = 1.35;
  mirrorAlloy.envMapIntensity = 1.5;
  satinChampagne.envMapIntensity = 1.35;

  const wheel = new THREE.Group();
  const parts = new Coachwork(reduced);
  const latheSegs = reduced ? 24 : 48;

  const section = (material: THREE.Material, points: readonly (readonly number[])[]) => {
    const ring = points.map(([x, radius]) => new THREE.Vector2(radius!, x!));
    parts.add(material, new THREE.LatheGeometry(ring, latheSegs).rotateZ(-Math.PI / 2));
  };

  const outer = mpv ? 0.308 : 0.294;
  const halfW = mpv ? 0.132 : 0.128;

  // 胎面、四道排水槽与饱满圆弧胎肩
  section(rubber, [
    [-halfW + .004, outer - .03],
    [-halfW - .002, r - .036],
    [-halfW + .008, r - .014],
    [-halfW + .03, r],
    ...(reduced ? [] : [-.056, -.018, .018, .056]).flatMap(x => [
      [x - .006, r], [x - .004, r - .008], [x + .004, r - .008], [x + .006, r],
    ]),
    [halfW - .03, r],
    [halfW - .008, r - .014],
    [halfW + .002, r - .036],
    [halfW - .004, outer + .004],
  ]);

  // 外侧胎壁微光装饰圈（区分胎肩与轮缘）
  section(sidewall, [
    [halfW + .001, r - .034],
    [halfW + .006, lerp(outer, r, 0.45)],
    [halfW + .003, outer + .008],
    [halfW - .008, outer - .002],
  ]);

  // 外翻抛光轮缘与深色轮桶
  section(mirrorAlloy, [
    [halfW - .025, outer - .016],
    [halfW - .004, outer - .010],
    [halfW + .005, outer - .004],
    [halfW + .007, outer + .003],
    [halfW - .002, outer + .008],
    [halfW - .026, outer + .004],
  ]);
  section(darkCavity, [
    [halfW - .02, outer - .015],
    [-halfW + .02, outer - .015],
    [-halfW + .02, .01],
  ]);

  // 通风金属刹车盘
  section(disk, [
    [.028, .05], [.028, outer * 0.72], [.052, outer * 0.72], [.052, .05],
  ]);

  const polar = (depth: number, rad: number, angle: number) =>
    v(depth, rad * Math.cos(angle), rad * Math.sin(angle));

  if (mpv) {
    // 尊界 V800 标志性 20 孔雕塑镜面大饼轮毂
    // 1. 内层深邃阴影衬盘，让外圈 20 个窗孔产生真实纵深感
    section(darkCavity, [
      [.088, .02], [.088, outer - .016], [.118, outer - .012],
    ]);
    // 2. 中央镜面微拱大饼主体（内凹过渡 → 饱满中环 → 外缘阶梯）
    section(mirrorAlloy, [
      [.138, .002],
      [.138, .056],
      [.146, .068],
      [.144, .106],
      [.138, .138],
      [.133, .156],
    ]);
    // 中环精致拉丝台阶槽
    section(satinChampagne, [
      [.133, .154], [.128, .162], [.132, .172],
    ]);
    // 3. 外圈 20 根修长楔形立体抛光辐条 + 侧壁倒角（更贴近尊界原厂细密大饼比例）
    const spokes = 20;
    for (let i = 0; i < spokes; i++) {
      const a = (i * 2 * Math.PI) / spokes;
      const spokeFace = (u: number, t: number, depthOff: number, widthScale: number) => {
        const rad = lerp(.156, outer - .009, t);
        const halfAng = lerp(.095, .066, t) * widthScale;
        const depth = lerp(.133, .129, t) + Math.sin(t * Math.PI) * .005 + depthOff;
        return polar(depth, rad, a + (u - .5) * 2 * halfAng);
      };
      parts.skin(mirrorAlloy, 2, 3, (u, t) => spokeFace(u, t, 0, 1));
      if (!reduced) {
        for (const edge of [0, 1]) {
          parts.skin(satinChampagne, 1, 3, (u, t) =>
            spokeFace(edge, t, 0, 1).lerp(spokeFace(edge, t, -.020, 1.15), u),
          );
        }
        const midA = a + Math.PI / spokes;
        parts.skin(brushed, 3, 2, (u, t) =>
          polar(lerp(.127, .130, t), lerp(outer - .022, outer - .007, t), midA + (u - .5) * .13),
        );
      }
    }
    // 4. 中心尊界徽标轮心盖（深邃黑底 + 镜面银环 + 立体双菱形星标）
    section(blackGloss, [[.149, 0], [.149, .048], [.140, .054]]);
    section(mirrorAlloy, [[.150, .046], [.151, .056], [.143, .064]]);
    // Toy 版不绘制品牌轮心标。
    if (import.meta.env.MODE !== 'toy') {
      const crest = (radY: number, radZ: number, radTube: number) => {
        parts.polyline(mirrorAlloy, [
          v(.153, radY, 0), v(.153, radY * .45, radZ), v(.153, -radY * .45, radZ),
          v(.153, -radY, 0), v(.153, -radY * .45, -radZ), v(.153, radY * .45, -radZ),
        ], radTube, true);
      };
      crest(.034, .016, .0026);
      if (!reduced) {
        parts.polyline(mirrorAlloy, [v(.154, .031, 0), v(.154, -.031, 0)], .002);
        parts.polyline(mirrorAlloy, [v(.154, .014, -.014), v(.154, -.014, .014)], .0018);
        parts.polyline(mirrorAlloy, [v(.154, .014, .014), v(.154, -.014, -.014)], .0018);
      }
    }
  } else {
    // 小米 SU7 标志性 5 辐低风阻双色切割轮毂
    // 1. 深枪灰内层风道底环（不过度死黑，保留运动机械质感）
    section(darkCavity, [[.084, .04], [.084, outer - .02], [.104, outer - .014]]);
    // 2. 五片宽大双色扇形低风阻叶片
    for (let i = 0; i < 5; i++) {
      const a = (2 * Math.PI * i) / 5;
      // 外层亮银切削主面 + 下层枪灰双色斜切衬面（更接近 SU7 宽叶片低风阻双色轮毂）
      const silverFace = (u: number, t: number) => {
        const rad = lerp(.074, outer - .009, t);
        const span = lerp(.68, .82, t);
        const depth = .125 + .011 * Math.sin(t * 2.4) - .015 * (u - .5) ** 2;
        return polar(depth, rad, a + (u - .5) * span);
      };
      const bevelFace = (u: number, t: number) => {
        const rad = lerp(.068, outer - .010, t);
        const span = lerp(.84, .96, t);
        const depth = .110 + .009 * Math.sin(t * 2.4) - .011 * (u - .5) ** 2;
        return polar(depth, rad, a + (u - .5) * span);
      };

      // 枪灰斜切底层叶片
      parts.skin(graphite, 6, 4, bevelFace);
      // 亮银拉丝切削表层叶片
      parts.skin(brushed, 6, 5, silverFace);

      // 两侧清晰的金属切角棱线，增强立体雕刻感
      for (const edge of [0, 1]) {
        parts.skin(graphite, 1, 5, (u, t) => silverFace(edge, t).lerp(bevelFace(edge, t), u));
        parts.line(mirrorAlloy, 6, .0024, t => silverFace(edge, t));
      }

      // 中心螺栓孔（嵌在 5 片叶片的黑色交汇凹槽里）
      const boltA = a + Math.PI / 5;
      const bolt = polar(.131, .054, boltA);
      parts.add(graphite, new THREE.CylinderGeometry(.009, .009, .010, 8)
        .rotateZ(Math.PI / 2).translate(bolt.x, bolt.y, bolt.z));
    }

    // 3. 精致暗色中心盖 + 亮银装饰环 + 小米极简 mi 中心点
    section(blackGloss, [[.134, 0], [.134, .064], [.122, .076]]);
    section(mirrorAlloy, [[.136, .034], [.136, .040], [.132, .044]]);
    section(blackGloss, [[.137, 0], [.137, .034]]);
    parts.box(mirrorAlloy, v(.139, 0, 0), v(.004, .016, .022), .002);
  }

  parts.build(wheel);
  return wheel;
}

export class AlloyWheels {
  private readonly hubs: THREE.Group[] = [];
  constructor(group: THREE.Group, spec: VehicleSpec, reduced: boolean) {
    const template = rim(spec, reduced);
    const caliper = new Coachwork(reduced);
    // SU7 配鲜红 4 活塞圆弧卡钳，V800 配低调枪灰卡钳
    const calMat = clearcoatFinish(spec.id === 'su7' ? 0xd81f18 : 0x3b424d, .42, .26, .8, .12);
    caliper.box(calMat, v(.058, .015, .172), v(.038, .185, .062), .018);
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
