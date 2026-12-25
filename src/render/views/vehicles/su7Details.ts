import type { BodyDetailContext } from './bodyDetailContext';
import { lerp, smoothstep } from './Coachwork';
import { sides } from './vehicleProfiles';

/** 小米 SU7 车型专属外观细节：进气大嘴、矩阵大灯、土星光环尾灯与后包围扩散器。 */
export function buildSportDetails(ctx: BodyDetailContext): void {
  const { parts: b } = ctx;
  const front = (x: number, y: number, d = .012) => ctx.end(-1, x, y, d);
  const rear = (x: number, y: number, d = .012) => ctx.end(1, x, y, d);

  // 1. 扁宽贴地梯形前下进气大嘴 + 横幅细格栅 + 连贯亮黑前唇
  const intake: [number, number][] = [
    [-.695, .172], [-.635, .282], [-.495, .348], [.495, .348], [.635, .282], [.695, .172],
  ];
  b.polygon(ctx.matteBlack, intake, (x, y, ins = 0) => front(x, y, .014 - ins * .004), {
    corner: .14, border: ctx.gloss, radius: .007, radialSteps: 4,
  });
  for (const y of [.212, .258, .302]) {
    const half = lerp(.56, .44, (y - .20) / .14);
    b.line(ctx.gloss, 20, .0042, u => front(half * (2 * u - 1), y, .017));
  }
  b.line(ctx.gloss, 44, .011, t => front(lerp(-.78, .78, t), .166, .013));

  for (const s of sides) {
    // 2. 下进气口两侧实心雕塑海湾蓝回旋导流角翼（柔和圆润融入下格栅）
    const wing: [number, number][] = [
      [.395, .195], [.435, .288], [.565, .290], [.645, .206], [.615, .185],
    ];
    b.polygon(ctx.paint, wing, (x, y, ins = 0) => front(s * x, y, .019 - ins * .002), {
      corner: .18, border: ctx.gloss, radius: .004, radialSteps: 3,
    });
    b.polygon(ctx.matteBlack, [
      [.438, .212], [.458, .268], [.550, .270], [.596, .216],
    ], (x, y, ins = 0) => front(s * x, y, .022 - ins * .002), {
      corner: .18, radialSteps: 2,
    });

    // 3. 外侧细长锐利竖向空气帘风道（告别肥黑菱形块）
    const curtain: [number, number][] = [
      [.756, .456], [.818, .472], [.824, .348], [.804, .248], [.784, .256], [.762, .372],
    ];
    b.polygon(ctx.matteBlack, curtain, (x, y, ins = 0) => front(s * x, y, .013 - ins * .003), {
      corner: .14, border: ctx.gloss, radius: .0045, radialSteps: 3,
    });

    // 4. 圆润饱满的“米”字形杏仁水滴矩阵大灯
    const project = (x: number, z: number, d = .008) => ctx.top(s * x, z, d);
    const lens: [number, number][] = [
      [.472, -2.578],
      [.576, -2.476],
      [.714, -2.332],
      [.852, -2.192],
      [.904, -2.288],
      [.882, -2.462],
      [.808, -2.586],
      [.668, -2.634],
      [.528, -2.628],
    ];
    b.polygon(ctx.gloss, lens, (x, z, ins = 0) => project(x, z, .011 - ins * .003), {
      corner: .22, border: ctx.alloy, radius: .0045, ringSteps: 3, radialSteps: 4,
    });
    // 横向外扬主 LED 光刃
    b.tube(ctx.led, [
      [.506, -2.592], [.628, -2.548], [.758, -2.482], [.868, -2.388],
    ].map(([x, z]) => project(x!, z!, .017)), .0076);
    // 上下对称 4 颗规整圆角矩形矩阵 LED 透镜
    const pods: readonly [number, number, number][] = [
      [.682, -2.426, .058], [.782, -2.338, .054],
      [.682, -2.566, .056], [.778, -2.500, .052],
    ];
    for (const [px, pz, pw] of pods) {
      b.skin(ctx.alloy, 4, 2, (u, t) => project(px + pw * (u - .5), pz + .034 * (t - .5), .015));
      b.line(ctx.led, 4, .0068, u => project(px + pw * .72 * (u - .5), pz, .020));
    }

    // 蚌壳式机盖立体分缝
    b.line(ctx.seam, 34, .0022, u => project(lerp(.42, .77, Math.sqrt(u)), lerp(-2.51, -.93, u), .003));
    b.line(ctx.seam, 12, .0022, u => project(.42 * u, -2.51 + .006 * (1 - u), .003));

    // 5. 车尾细窄锐利弧形侧导流缝（告别肥黑菱形块）
    const rearVent: [number, number][] = [
      [.832, .678], [.854, .646], [.842, .498], [.826, .488], [.818, .608],
    ];
    b.polygon(ctx.matteBlack, rearVent, (x, y, ins = 0) => rear(s * x, y, .012 - ins * .003), {
      corner: .14, border: ctx.gloss, radius: .0038, radialSteps: 2,
    });

    // 后备厢盖精致分缝
    b.line(ctx.seam, 12, .0020, t => rear(s * (.565 + .032 * t), lerp(.65, .82, t), .002));
    b.line(ctx.seam, 8, .0020, t => rear(s * (.605 + .025 * t), lerp(.92, 1.00, t), .002));
    b.line(ctx.seam, 18, .0020, u => rear(s * .565 * u, .635 + .018 * u ** 8, .002));
    b.line(ctx.seam, 22, .0020, u => ctx.top(s * lerp(.63, .56, u), lerp(2.71, 2.24, u), .002));
  }

  // 6. 连续拐角包裹曲面“土星光环”贯穿尾灯（熏黑灯腔 + 饱满红光带 + 两侧紧凑双环）
  const tailWrap = (a: number, yOff: number, out = .008) => {
    const absA = Math.abs(a);
    const s = a < 0 ? -1 : 1;
    const wing = smoothstep(absA, .50, .74);
    const yBase = .868 + .020 * wing + yOff;
    if (absA <= .88) {
      return rear(a * .96, yBase, out);
    }
    // 顺着车尾拐角向车身侧面平滑延展收尖（紧贴鸭尾侧弧）
    const k = (absA - .88) / .12;
    const z = lerp(ctx.l, ctx.l - .11, k);
    return ctx.side(s, yBase, z, out * .62);
  };
  b.skin(ctx.gloss, 68, 6, (u, t) => {
    const a = 2 * u - 1;
    const wing = smoothstep(Math.abs(a), .48, .72);
    const falloff = Math.sqrt(Math.max(0, 1 - Math.abs(a) ** 10));
    const halfH = (.026 + .020 * wing) * falloff;
    return tailWrap(a, (t * 2 - 1) * halfH, .008);
  });

  const haloLoop = (scaleX: number, scaleY: number, depth: number) => Array.from({ length: 96 }, (_, i) => {
    const ang = (i * 2 * Math.PI) / 96;
    const k = Math.sin(ang), cx = Math.cos(ang);
    const a = cx * scaleX;
    const wing = smoothstep(Math.abs(cx), .48, .72);
    const halfH = (.012 + .022 * wing) * scaleY * Math.sign(k) * Math.abs(k) ** .65;
    return tailWrap(a, halfH, depth);
  });
  b.tube(ctx.red, haloLoop(.90, 1.04, .012), .010, true, 96);
  b.tube(ctx.tail, haloLoop(.895, .96, .017), .0062, true, 96);
  b.line(ctx.tail, 44, .0054, u => tailWrap(.74 * (2 * u - 1), -.008, .021));

  // 7. 光滑拱形钢琴黑运动后包围扩散器
  const diffuserTop = (x: number) => {
    const f = Math.min(1, Math.abs(x) / .83);
    return lerp(.526, .162, Math.pow(f, 3.6));
  };
  b.skin(ctx.gloss, 40, 10, (u, t) => {
    const x = (u * 2 - 1) * .83;
    return rear(x, lerp(.160, diffuserTop(x), t), .016 + .004 * Math.sin(t * Math.PI));
  });
  b.line(ctx.seam, 40, .0055, u => {
    const x = (u * 2 - 1) * .825;
    return rear(x, diffuserTop(x), .017);
  });
  b.line(ctx.gloss, 36, .010, t => rear(lerp(-.76, .76, t), .168, .024));
  for (const fx of [-.42, -.16, .16, .42]) {
    b.line(ctx.gloss, 5, .009, t => rear(fx, lerp(.166, .225, t), .028 + .005 * (1 - t)));
  }
  for (const s of sides) {
    b.line(ctx.matteBlack, 14, .012, u => rear(s * lerp(.445, .715, u), .282 - .007 * u ** 2, .024));
    b.line(ctx.red, 14, .0072, u => rear(s * lerp(.455, .705, u), .284 - .007 * u ** 2, .031));
    b.line(ctx.tail, 12, .0036, u => rear(s * lerp(.465, .695, u), .284 - .007 * u ** 2, .034));
    ctx.panel(1, ctx.backup, .254, .014, .072, .070, .029, .575 * s);
  }
}
