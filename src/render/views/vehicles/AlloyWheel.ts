import * as THREE from 'three';
import { Coachwork, clearcoatFinish, finish, lerp, miBadge, v } from './Coachwork';
import type { VehicleSpec, WheelPose } from '../../../core/types';

/** 胎面绕 X 轴旋转，制动钳只随悬挂和转向移动。局部 +X 为轮辋外侧。 */
function utilityRim(spec: VehicleSpec, reduced: boolean) {
  const r = spec.wheelRadius;
  const batch = new Coachwork(reduced);
  const tire = finish(0x191a20, .04, .76, 'Tire');
  const steel = finish(0xbfc4c1, .68, .31);
  const disk = (mat: THREE.Material, radius: number, x: number, width: number, y = 0, z = 0, n = 26) =>
    batch.add(mat, new THREE.CylinderGeometry(radius,radius,width,reduced ? Math.max(6, n/2) : n)
      .rotateZ(Math.PI/2).translate(x,y,z));
  disk(tire, r, 0, .234);
  disk(steel, .638*r, .095, .058);
  disk(tire, .343*r, .125, .022);
  disk(steel, .224*r, .147, .03);
  for (let i = 0; i < 10; i++) {
    const a = Math.PI*i/5;
    disk(tire, r*.082, .125, .009, r*.495*Math.sin(a), r*.495*Math.cos(a), 8);
  }
  const group = new THREE.Group();
  batch.build(group);
  return group;
}

function rim(spec: VehicleSpec, reduced: boolean) {
  if (spec.id === 'minivan' || spec.id === 'heavy-truck') return utilityRim(spec, reduced);
  const r = spec.wheelRadius;
  const mpv = spec.id === 'v800';

  const rubber = finish(0x16181c, .04, .78, 'Tire');
  const sidewall = finish(0x1d2025, .06, .68, 'Tire');
  const disk = finish(0x9aa0a8, .82, .28);
  const diskHat = finish(0x2c323b, .62, .42);
  const darkCavity = finish(0x14171c, .42, .46);
  const graphite = finish(0x2b313a, .72, .26);
  const brushed = clearcoatFinish(mpv ? 0xd9d6d0 : 0xd0d8e0, .86, .18, .55, .12);
  const mirrorAlloy = clearcoatFinish(mpv ? 0xe5e3dd : 0xe2eaf2, .90, .14, .72, .09);
  const satinChampagne = clearcoatFinish(0xc8c1b5, .82, .24, .42, .16);
  const blackGloss = clearcoatFinish(0x12161c, .38, .24, .88, .08);

  brushed.envMapIntensity = 1.28;
  mirrorAlloy.envMapIntensity = mpv ? 1.26 : 1.38;
  satinChampagne.envMapIntensity = 1.18;

  const wheel = new THREE.Group();
  const parts = new Coachwork(reduced);
  const latheSegs = reduced ? 20 : 32;

  const section = (material: THREE.Material, points: readonly (readonly number[])[]) => {
    const ring = points.map(([x, radius]) => new THREE.Vector2(radius!, x!));
    parts.add(material, new THREE.LatheGeometry(ring, latheSegs).rotateZ(-Math.PI / 2));
  };

  const outer = mpv ? 0.308 : 0.294;
  const halfW = mpv ? 0.136 : 0.134;

  // 饱满胎面、排水槽与圆弧胎肩
  section(rubber, [
    [-halfW + .004, outer - .028],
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

  // 外侧胎壁微光过渡圈
  section(sidewall, [
    [halfW + .001, r - .034],
    [halfW + .006, lerp(outer, r, 0.45)],
    [halfW + .003, outer + .008],
    [halfW - .008, outer - .002],
  ]);

  // 外翻连续亮银抛光轮唇环
  section(mirrorAlloy, [
    [halfW - .026, outer - .016],
    [halfW - .005, outer - .010],
    [halfW + .005, outer - .003],
    [halfW + .007, outer + .003],
    [halfW - .002, outer + .008],
    [halfW - .026, outer + .004],
  ]);

  // 深色轮桶退至刹车盘后方，避免遮挡金属刹车盘与卡钳
  section(darkCavity, [
    [halfW - .022, outer - .015],
    [.025, outer - .015],
    [-halfW + .02, outer - .015],
    [-halfW + .02, .025],
  ]);

  // 清晰可见的大尺寸通风金属刹车盘与中心盘帽
  section(disk, [
    [.044, .062], [.044, outer * 0.78], [.064, outer * 0.78], [.064, .062],
  ]);
  section(diskHat, [
    [.058, .020], [.058, .092], [.076, .092], [.076, .052],
  ]);

  const polar = (depth: number, rad: number, angle: number) =>
    v(depth, rad * Math.cos(angle), rad * Math.sin(angle));

  if (mpv) {
    // 尊界 V800 标志性 20 孔一体微凹锻造镜面大饼轮毂
    // 1. 内层深邃阴影衬盘，为外圈 20 个封闭窗孔提供立体纵深
    section(darkCavity, [
      [.088, .02], [.088, outer - .016], [.114, outer - .012],
    ]);
    // 2. 大面积一体微凹锻造镜面圆盘（占轮毂直径 ~61%）
    section(mirrorAlloy, [
      [.139, .002],
      [.139, .062],
      [.137, .078],
      [.131, .118],
      [.133, .158],
      [.137, .178],
      [.135, .188],
    ]);
    // 大饼外缘精致倒角台阶
    section(satinChampagne, [
      [.135, .186], [.130, .191], [.132, .197],
    ]);
    // 3. 外圈连续亮银轮缘面，使 20 个窗孔成为真正的封闭铣削孔
    section(mirrorAlloy, [
      [.131, outer - .024], [.134, outer - .018], [.134, outer - .004], [.128, outer + .004],
    ]);
    // 4. 20 根厚实倒角辐桥（占扇区 ~62%，留下 20 个紧致精致窄窗孔）
    const spokes = 20;
    for (let i = 0; i < spokes; i++) {
      const a = (i * 2 * Math.PI) / spokes;
      const spokeFace = (u: number, t: number, depthOff: number, widthScale: number) => {
        const rad = lerp(.185, outer - .020, t);
        const halfAng = lerp(.104, .092, t) * widthScale;
        const depth = lerp(.134, .131, t) + Math.sin(t * Math.PI) * .0035 + depthOff;
        return polar(depth, rad, a + (u - .5) * 2 * halfAng);
      };
      parts.skin(mirrorAlloy, 2, 2, (u, t) => spokeFace(u, t, 0, 1));
      if (!reduced) {
        for (const edge of [0, 1]) {
          parts.skin(satinChampagne, 1, 2, (u, t) =>
            spokeFace(edge, t, 0, 1).lerp(spokeFace(edge, t, -.020, 1.12), u),
          );
        }
      }
    }
    // 5. 中心尊界黑底亮银外圈徽标盖 + 立体双菱形星标
    section(blackGloss, [[.147, 0], [.147, .048], [.139, .054]]);
    section(mirrorAlloy, [[.148, .046], [.149, .056], [.142, .064]]);
    const crest = (radY: number, radZ: number, radTube: number) => {
      parts.polyline(mirrorAlloy, [
        v(.151, radY, 0), v(.151, radY * .45, radZ), v(.151, -radY * .45, radZ),
        v(.151, -radY, 0), v(.151, -radY * .45, -radZ), v(.151, radY * .45, -radZ),
      ], radTube, true);
    };
    crest(.034, .016, .0026);
    if (!reduced) {
      parts.polyline(mirrorAlloy, [v(.152, .031, 0), v(.152, -.031, 0)], .002);
      parts.polyline(mirrorAlloy, [v(.152, .014, -.014), v(.152, -.014, .014)], .0018);
      parts.polyline(mirrorAlloy, [v(.152, .014, .014), v(.152, -.014, -.014)], .0018);
    }
  } else {
    // 小米 SU7 5 辐低风阻双色切割轮毂：
    // 亮银切削宽辐条 + 两侧微凹枪灰低风阻饰板 + 5 个清晰 V 形镂空透出刹车盘与红卡钳
    section(graphite, [
      [.102, outer - .019], [.122, outer - .014], [.122, outer - .007],
    ]);
    // 中心连接盘（枪灰低层）
    section(graphite, [
      [.096, .040], [.118, .072], [.118, .086],
    ]);

    for (let i = 0; i < 5; i++) {
      const a = (2 * Math.PI * i) / 5;

      // 亮银切削主叶片（微拱折面 + 清晰外扩比例）
      const silverFace = (u: number, t: number) => {
        const rad = lerp(.078, outer - .010, t);
        const halfSpan = lerp(.175, .245, t);
        const crown = .006 * Math.sin(t * 2.3) - .009 * (u - .5) ** 2;
        return polar(.129 + crown, rad, a + (u - .5) * 2 * halfSpan);
      };
      parts.skin(brushed, 4, 3, silverFace);

      // 两侧退让的深枪灰斜切饰板（阶梯凹入，中间留出 5 个深 V 镂空窗口）
      for (const sideDir of [-1, 1] as const) {
        const edgeU = sideDir < 0 ? 0 : 1;
        const insertFace = (u: number, t: number) => {
          const rad = lerp(.076, outer - .011, t);
          const innerAng = a + sideDir * lerp(.175, .245, t);
          const outerAng = a + sideDir * lerp(.285, .395, t);
          const ang = lerp(innerAng, outerAng, u);
          const depth = lerp(.116, .109, u) + .004 * Math.sin(t * 2.2);
          return polar(depth, rad, ang);
        };
        parts.skin(graphite, 2, 3, insertFace);
        // 亮银辐条到枪灰阶梯之间的斜切竖壁
        parts.skin(graphite, 1, 3, (u, t) => silverFace(edgeU, t).lerp(insertFace(0, t), u));
        // 锋利亮银切角棱线
        parts.line(mirrorAlloy, 4, .0022, t => silverFace(edgeU, t));
      }

      // 中心黑盖外缘辐间螺栓点缀
      const boltA = a + Math.PI / 5;
      const bolt = polar(.124, .062, boltA);
      parts.add(darkCavity, new THREE.CylinderGeometry(.008, .008, .012, 8)
        .rotateZ(Math.PI / 2).translate(bolt.x, bolt.y, bolt.z));
    }

    // 精致深亮黑中心盖 + 细亮银外圈 + mi 中心标（正确 UV 平面）
    section(blackGloss, [[.134, 0], [.134, .066], [.120, .078]]);
    section(mirrorAlloy, [[.135, .064], [.136, .073], [.126, .079]]);
    const logoMat = miBadge();
    const capGeo = new THREE.PlaneGeometry(.056, .056).rotateY(Math.PI / 2);
    parts.add(logoMat, capGeo.translate(.138, 0, 0));
  }

  parts.build(wheel);
  return wheel;
}

export class AlloyWheels {
  private readonly hubs: THREE.Group[] = [];
  constructor(group: THREE.Group, spec: VehicleSpec, reduced: boolean) {
    const template = rim(spec, reduced);
    const caliper = new Coachwork(reduced);
    // SU7 配加大饱满鲜红 4 活塞卡钳（透过 5 个 V 形镂空清晰可见），V800 配低调枪灰卡钳
    const calMat = clearcoatFinish(spec.id === 'su7' ? 0xe11f18 : 0x3b424d, .42, .25, .82, .12);
    if (spec.id === 'su7') {
      caliper.box(calMat, v(.056, .02, .175), v(.048, .205, .074), .020);
    } else {
      caliper.box(calMat, v(.056, .015, .175), v(.038, .185, .062), .018);
    }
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
      if (spec.id === 'heavy-truck' && i >= 2) {
        // 双后桥共用同侧悬挂采样，内外双胎随各自主轮同步转动。
        const rear = hub.children[0]!;
        const inner = template.clone();
        inner.position.x = -.249;
        rear.add(inner);
        const extra = rear.clone();
        extra.position.z = 1.08;
        hub.add(extra);
      }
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
      if (hub.children[2]) hub.children[2].rotation.x = hub.children[0]!.rotation.x;
    }
  }
}
