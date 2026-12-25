import type { BodyDetailContext } from './bodyDetailContext';
import { lerp, v } from './Coachwork';
import { sides } from './vehicleProfiles';

/** 尊界 V800 MPV 专属外观细节：封闭前脸、星河大灯与尾灯、拉丝银饰板及扰流唇。 */
export function buildVanDetails(ctx: BodyDetailContext): void {
  const { parts: b } = ctx;
  const front = (x: number, y: number, out = .016) => ctx.end(-1, x, y, out);
  const rear = (x: number, y: number, out = .016) => ctx.end(1, x, y, out);

  // 1. 旗舰封闭式前脸：柔和贯穿顶部镀铬眉 + 底部连贯 U 形镀铬前唇
  ctx.panel(-1, ctx.matteBlack, .315, .074, .840, .850, .010);
  ctx.panel(-1, ctx.chrome, 1.064, .022, .886, .892, .014);
  b.line(ctx.gloss, 36, .0045, u => front(.885 * (2 * u - 1), 1.046, .015));
  b.skin(ctx.chrome, 40, 3, (u, t) => front(.885 * (2 * u - 1), lerp(.268, .295, t), .017 + .004 * Math.sin(Math.PI * t)));
  b.line(ctx.gloss, 36, .0055, u => front(.84 * (2 * u - 1), .350, .014));

  // 2. 中央精致尊界双菱形水晶徽标（略微放大提升锐度）
  const emblem: readonly [number, number][] = [
    [0, .962], [.062, .876], [.062, .718], [0, .632], [-.062, .718], [-.062, .876],
  ];
  b.polygon(ctx.gloss, emblem, (x, y) => front(x, y, .010), {
    corner: .05, border: ctx.chrome, radius: .0056, ringSteps: 1,
  });
  for (let i = 0; i < 3; i++) {
    const mid = .716 + i * .081;
    for (const dx of sides) for (const dy of sides) {
      b.line(ctx.chrome, 2, .0036, t => front(dx * .055 * t, mid + dy * .065 * (1 - t), .017));
    }
  }
  b.line(ctx.chrome, 6, .0038, t => front(0, lerp(.640, .954, t), .018));

  for (const s of sides) {
    // 3. 左右连贯包裹前角的倒 L 星河熏黑水晶大灯（延展至侧面 4.5 cm）
    const topWrap = (u: number, t: number, out = .011) => {
      const y = lerp(.964, 1.048, t);
      if (u <= .80) {
        const k = u / .80;
        return front(s * lerp(.555, .908, k), y, out);
      }
      const k = (u - .80) / .20;
      return ctx.side(s, y, lerp(-ctx.l, -ctx.l + .045, k), out * .85);
    };
    b.skin(ctx.gloss, 16, 4, (u, t) => topWrap(u, t, .010));
    b.skin(ctx.gloss, 6, 14, (u, t) => {
      const y = lerp(.332, 1.046, t);
      return front(s * lerp(.822, .904, u), y, .011);
    });
    // 双层饱满水平 LED 眉灯（顺拐角延伸）
    b.line(ctx.led, 16, .0092, t => topWrap(lerp(.06, .95, t), .78, .021));
    b.polyline(ctx.led, [
      topWrap(.06, .34, .022),
      topWrap(.70, .38, .022),
      front(s * .862, .978, .022),
      front(s * .848, .340, .024),
    ], .0102);
    // 竖灯柱内侧星河水晶点阵棱柱
    b.line(ctx.chrome, 16, .0052, t => front(s * lerp(.826, .836, t), lerp(.350, .945, t), .020));
    if (!b.reduced) {
      for (let k = 0; k < 10; k++) {
        const ly = lerp(.37, .91, k / 9);
        b.box(ctx.led, front(s * lerp(.828, .837, k / 9), ly, .025), v(.010, .015, .007), .002);
      }
    }

    // 机盖优雅分缝
    b.line(ctx.seam, 18, .0022, t => ctx.top(s * lerp(.58, .74, t), lerp(-2.66, -1.73, t), .002));

    // 4. 车尾竖向包裹星河红水晶尾灯（深邃红水晶 + 双主光柱 + 横向水晶分段光桥）
    const tailWrap = (u: number, t: number, out = .008) => {
      const y = lerp(.775, 1.258, t);
      const sw = ctx.sideWidth(y, ctx.l);
      if (u <= .76) {
        return rear(s * lerp(.768, sw - .008, u / .76), y, out);
      }
      const k = (u - .76) / .24;
      return ctx.side(s, y, lerp(ctx.l, ctx.l - .065, k), out * .85);
    };
    b.skin(ctx.gloss, 14, 12, (u, t) => tailWrap(u, t, .006));
    b.skin(ctx.red, 14, 12, (u, t) => tailWrap(lerp(.04, .95, u), lerp(.022, .978, t), .012));
    for (const uu of [.22, .56]) {
      b.line(ctx.tail, 18, .0082, t => tailWrap(uu, lerp(.045, .955, t), .018));
    }
    // 横向水晶分段光桥
    for (const tt of [.28, .50, .735]) {
      b.line(ctx.tail, 10, tt > .7 ? .0072 : .0048, u => tailWrap(lerp(.07, .75, u), tt, .019));
    }

    // 尾门干净分缝
    b.line(ctx.seam, 18, .0022, u => rear(s * .760, lerp(.555, 1.23, u), .0025));
    b.line(ctx.seam, 14, .0022, u => rear(s * .760 * u, .535 + .022 * u ** 10, .0025));

    // 前后悬底部连贯纤细镀铬侧裙
    b.skin(ctx.chrome, 18, 2, (u, t) =>
      ctx.side(s, lerp(.272, .302, t), lerp(2.16, 2.742, u), .006 + .007 * Math.sin(Math.PI * t)),
    );
    b.skin(ctx.chrome, 16, 2, (u, t) =>
      ctx.side(s, lerp(.272, .302, t), lerp(-2.735, -2.33, u), .006 + .007 * Math.sin(Math.PI * t)),
    );

    // 车尾底部左右细长红色反光条与倒车灯
    ctx.panel(1, ctx.backup, .348, .015, .068, .068, .017, .65 * s);
    ctx.panel(1, ctx.red, .324, .022, .152, .140, .019, .645 * s);
    ctx.panel(1, ctx.tail, .326, .006, .132, .126, .023, .645 * s);
  }

  // 5. 贯穿后尾门缎面拉丝银饰板
  ctx.panel(1, ctx.accent, 1.215, .072, .765, .762, .012);
  ctx.panel(1, ctx.brushedSilver, 1.135, .098, .762, .764, .018);
  b.line(ctx.chrome, 32, .0050, t => rear(.760 * (2 * t - 1), 1.186, .023));
  b.line(ctx.seam, 32, .0030, t => rear(.758 * (2 * t - 1), 1.084, .019));
  b.skin(ctx.chrome, 40, 2, (u, t) => rear(.912 * (2 * u - 1), lerp(.274, .302, t), .014 + .004 * Math.sin(Math.PI * t)));

  // 6. 与车顶无缝衔接的一体化香槟小扰流唇（左右封口零缝隙）
  b.skin(ctx.accent, 26, 6, (u, t) => {
    const f = u * 2 - 1;
    const z = lerp(2.38, 2.605, t) - .026 * f * f;
    const e = ctx.cabinSide(1, Math.min(2.55, z), 1);
    const x = f * (e.x - .004);
    const baseTop = ctx.cabinTop(f, Math.min(2.55, z)).y;
    return v(x, baseTop - .020 * t * t, z);
  });
  b.skin(ctx.gloss, 22, 2, (u, t) => {
    const f = u * 2 - 1;
    const z = lerp(2.51, 2.60, t) - .026 * f * f;
    const e = ctx.cabinSide(1, 2.52, 1);
    const x = f * (e.x - .008);
    return v(x, ctx.cabinTop(f, 2.52).y - .038 + .016 * t, z);
  });
  for (const s of sides) {
    b.skin(ctx.accent, 5, 2, (u, t) => {
      const z = lerp(2.44, 2.58, u);
      const e = ctx.cabinSide(1, Math.min(2.55, z), 1);
      const topY = ctx.cabinTop(s, Math.min(2.55, z)).y - .018 * u * u;
      return v(s * (e.x - .004), lerp(topY - .030, topY, t), z);
    });
  }
  b.line(ctx.tail, 20, .0062, u => {
    const f = (u * 2 - 1) * .46;
    const z = 2.60 - .026 * f * f;
    return v(f * .76, ctx.cabinTop(f, 2.52).y - .028, z + .004);
  });
}
