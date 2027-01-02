import type { BodyDetailContext } from './bodyDetailContext';
import { finish, lerp, v } from './Coachwork';
import { sides } from './vehicleProfiles';

/**
 * 尊界 V800 MPV 专属外观细节（对齐鸿蒙智行实车与官图）：
 * - 前脸：贯穿宽幅拉丝银 MAEXTRO 前眉、立体倒 L 熏黑水晶三透镜大灯 + 满天星点阵、曜日纹六边形徽标、双层镀铬前唇 + 水平雾灯条
 * - 车尾：竖向镀铬框水晶+全彩像素交互尾灯（顶双红+底单红+中段金橙流光像素）、贯穿拉丝银饰板、双层豪华后杠与一体化扰流板
 */
export function buildVanDetails(ctx: BodyDetailContext): void {
  const { parts: b } = ctx;
  const front = (x: number, y: number, out = .016) => ctx.end(-1, x, y, out);
  const rear = (x: number, y: number, out = .016) => ctx.end(1, x, y, out);

  // 车尾全彩交互像素灯幕专用暖金流光材质（柔和自发光，与刹车红灯层次呼应）
  const pixelAmber = finish(0xd88828, .12, .22, 'PixelAmber');
  pixelAmber.emissive.setHex(0xff9c24);
  pixelAmber.emissiveIntensity = 1.05;

  // ==================== 1. 旗舰前脸：宽幅拉丝银眉 + 双层前杠与雷达格栅 ====================
  // 顶部贯穿宽幅拉丝银饰板（衔接左右大灯上沿，承托 MAEXTRO 金属字母）
  ctx.panel(-1, ctx.brushedSilver, 1.014, .058, .555, .565, .016);
  b.line(ctx.chrome, 26, .0042, u => front(.558 * (2 * u - 1), 1.044, .018));
  b.line(ctx.seam, 26, .0028, u => front(.558 * (2 * u - 1), .984, .016));

  // 中央封闭前脸左右微凸盾形折线（与两侧大灯阶梯过渡）
  for (const s of sides) {
    b.line(ctx.seam, 14, .0024, t => front(s * lerp(.625, .640, t), lerp(.445, .982, t), .004));
  }

  // 中央曜日纹六边形 3D 金属外框（实车玩家版内嵌高清水晶发光贴图，NPC 版保留亮银核心）
  const emblem: readonly [number, number][] = [
    [0, .922], [.058, .854], [.058, .742], [0, .674], [-.058, .742], [-.058, .854],
  ];
  b.polygon(ctx.gloss, emblem, (x, y) => front(x, y, .012), {
    corner: .08, border: ctx.chrome, radius: .0062, ringSteps: 2,
  });
  if (b.reduced) {
    // NPC 轻量烘焙无贴图，补充简洁亮银内框保证远中距辨识度
    b.line(ctx.chrome, 4, .0042, t => front(0, lerp(.688, .908, t), .018));
  }

  // 下前杠深邃贯通进气口 + 中央矩形智驾雷达模块 + 双层镀铬前唇
  ctx.panel(-1, ctx.matteBlack, .318, .128, .855, .868, .008);
  // 进气口横向深色导流格栅条
  if (!b.reduced) {
    for (const gy of [.280, .314, .348]) {
      b.line(ctx.gloss, 26, .0045, u => front(.34 * (2 * u - 1), gy, .013));
    }
  }
  // 牌照框正下方亮黑矩形雷达窗口 + 镀铬底框
  ctx.panel(-1, ctx.gloss, .322, .086, .145, .145, .016);
  b.line(ctx.chrome, 10, .0036, u => front(.146 * (2 * u - 1), .366, .019));
  // 贯穿全宽上/下双层厚重镀铬前唇亮条
  b.skin(ctx.chrome, 36, 3, (u, t) =>
    front(.882 * (2 * u - 1), lerp(.286, .314, t), .018 + .005 * Math.sin(Math.PI * t)),
  );
  b.skin(ctx.chrome, 36, 2, (u, t) =>
    front(.852 * (2 * u - 1), lerp(.238, .254, t), .015 + .004 * Math.sin(Math.PI * t)),
  );

  for (const s of sides) {
    // ==================== 2. 倒 L（7 字形）熏黑水晶三透镜星河大灯 ====================
    // 上水平灯眉外壳（紧贴拉丝银眉向外延展并轻包前角 4 cm）
    const topWrap = (u: number, t: number, out = .010) => {
      const y = lerp(.968, 1.044, t);
      if (u <= .82) {
        return front(s * lerp(.555, .902, u / .82), y, out);
      }
      const k = (u - .82) / .18;
      return ctx.side(s, y, lerp(-ctx.l, -ctx.l + .042, k), out * .85);
    };
    b.skin(ctx.gloss, 14, 4, (u, t) => topWrap(u, t, .009));
    // 宽厚竖向主灯腔（停在 y = 0.515，绝不直插底唇，贴合官图比例）
    const vertLamp = (u: number, t: number, out = .010) => {
      const y = lerp(.515, 1.028, t);
      const xIn = lerp(.732, .722, t);
      const xOut = lerp(.888, .902, t);
      return front(s * lerp(xIn, xOut, u), y, out);
    };
    b.skin(ctx.gloss, 8, 14, (u, t) => vertLamp(u, t, .009));
    // 紧贴前脸曲面的分段光滑镀铬外框（零折角突刺，完整勾勒倒 L 雕塑轮廓）
    b.line(ctx.chrome, 10, .0040, u => topWrap(lerp(.01, .84, u), .97, .015));
    b.line(ctx.chrome, 12, .0040, t => vertLamp(.98, lerp(.02, .96, t), .015));
    b.line(ctx.chrome, 6, .0040, u => vertLamp(lerp(.02, .98, u), .02, .015));
    b.line(ctx.chrome, 12, .0040, t => vertLamp(.02, lerp(.02, .88, t), .015));
    b.line(ctx.chrome, 8, .0040, u => topWrap(lerp(.01, .48, u), .04, .015));

    // 饱满水平水晶日行灯带（上横眉与拉丝银 MAEXTRO 眉无缝衔接）
    b.line(ctx.led, 16, .0135, t => topWrap(lerp(.02, .94, t), .56, .020));
    b.line(ctx.chrome, 14, .0042, t => topWrap(lerp(.02, .90, t), .22, .016));

    // 竖向主灯腔内 3 颗竖排百万像素水晶透镜（上 1 方框 HUAWEI XPIXEL + 下 2 竖排双透镜）
    const lensRing = (cx: number, cy: number, rx: number, ry: number, coreScale = .62) => {
      const ringPts: readonly [number, number][] = [
        [cx - rx, cy - ry], [cx + rx, cy - ry], [cx + rx, cy + ry], [cx - rx, cy + ry],
      ];
      b.polygon(ctx.matteBlack, ringPts, (x, y) => front(s * x, y, .015), {
        corner: .28, border: ctx.chrome, radius: .0045, ringSteps: 2, radialSteps: 1,
      });
      b.box(ctx.led, front(s * cx, cy, .021), v(rx * 2 * coreScale, ry * 2 * coreScale, .009), .004);
    };
    // 上方主力方框投影透镜
    lensRing(.802, .858, .042, .046, .64);
    // 下方竖排双透镜胶囊组
    lensRing(.805, .695, .038, .040, .62);
    lensRing(.806, .592, .036, .036, .60);

    // 竖灯外缘与底缘璀璨“浩瀚星河”满天星碎钻点阵（高配可见，NPC 烘焙自动跳过控制面数）
    if (!b.reduced) {
      for (let k = 0; k < 11; k++) {
        const ty = lerp(.538, .935, k / 10);
        const xo = lerp(.862, .878, k / 10);
        b.box(ctx.led, front(s * xo, ty, .020), v(.007, .009, .005), .002);
        if (k % 2 === 0) {
          b.box(ctx.led, front(s * (xo - .014), ty + .014, .019), v(.005, .006, .004), .001);
        }
      }
      for (let j = 0; j < 4; j++) {
        b.box(ctx.led, front(s * lerp(.752, .852, j / 3), .536, .020), v(.008, .007, .005), .002);
      }
    }

    // 下前杠左右醒目水平亮白 LED 雾灯/示宽光刃 + 外角镀铬回勾（对应官图 kv.jpg）
    b.skin(ctx.gloss, 8, 3, (u, t) =>
      front(s * lerp(.46, .87, u), lerp(.316, .374, t), .013),
    );
    b.line(ctx.led, 10, .0088, u => front(s * lerp(.49, .825, u), .348, .021));
    b.line(ctx.chrome, 10, .0038, u => front(s * lerp(.47, .855, u), .372, .017));

    // 机盖优雅分缝
    b.line(ctx.seam, 18, .0022, t => ctx.top(s * lerp(.56, .72, t), lerp(-2.64, -1.72, t), .002));

    // ==================== 3. 车尾竖向水晶+全彩交互像素尾灯（对应官图 light-04.jpg） ====================
    const tailWrap = (u: number, t: number, out = .008) => {
      const y = lerp(.728, 1.186, t);
      const sw = ctx.sideWidth(y, ctx.l);
      if (u <= .78) {
        return rear(s * lerp(.776, sw - .006, u / .78), y, out);
      }
      const k = (u - .78) / .22;
      return ctx.side(s, y, lerp(ctx.l, ctx.l - .052, k), out * .85);
    };
    // 1) 外圈立体的亮银/镀铬圆角金属灯框（实车极具辨识度）
    b.skin(ctx.brushedSilver, 12, 12, (u, t) => tailWrap(u, t, .007));
    // 2) 内层深邃纯黑水晶盒底座
    b.skin(ctx.gloss, 10, 12, (u, t) => tailWrap(lerp(.07, .93, u), lerp(.025, .975, t), .013));
    // 3) 顶部两道 + 底部一道：红水晶胶囊灯块（刹车时高亮响应）
    for (const [y0, y1] of [[.875, .945], [.775, .842], [.052, .118]] as const) {
      b.skin(ctx.red, 8, 3, (u, t) => tailWrap(lerp(.12, .74, u), lerp(y0, y1, t), .018));
      b.line(ctx.tail, 10, .0088, u => tailWrap(lerp(.15, .71, u), (y0 + y1) * .5, .022));
    }
    // 4) 中段全彩交互暗底像素屏（内置暖金星芒流光横纹 + 紧贴框内的侧向红光示廓边）
    b.skin(ctx.matteBlack, 8, 10, (u, t) => tailWrap(lerp(.13, .74, u), lerp(.145, .748, t), .016));
    // 收在银色金属外框内侧的纤细示廓红灯带（刹车响应 + 侧面可见，绝不探出银框外）
    b.line(ctx.tail, 14, .0052, t => tailWrap(.77, lerp(.09, .91, t), .017));
    // 中段像素屏内精致暖金水平流光像素条（还原官图交互流光）
    for (const tt of [.26, .38, .50, .62]) {
      b.line(pixelAmber, 6, .0048, u => tailWrap(lerp(.22, .65, u), tt, .019));
    }
    if (!b.reduced) {
      for (let r = 0; r < 5; r++) {
        const ty = lerp(.21, .68, r / 4);
        b.box(pixelAmber, tailWrap(.435, ty, .020), v(.048, .008, .004), .001);
      }
    }

    // 尾门干净分缝 + 倒梯形牌照槽上沿暗影折线
    b.line(ctx.seam, 18, .0022, u => rear(s * .768, lerp(.525, 1.18, u), .0025));
    b.line(ctx.seam, 14, .0022, u => rear(s * .768 * u, .510 + .018 * u ** 10, .0025));

    // 后悬侧镀铬齐平后杠高位镀铬亮条（对应官图 step_36_shot_3.png 抬升衔接）；前悬齐平前唇镀铬
    b.skin(ctx.chrome, 16, 2, (u, t) =>
      ctx.side(s, lerp(.402, .432, t), lerp(2.16, 2.742, u), .006 + .008 * Math.sin(Math.PI * t)),
    );
    b.skin(ctx.chrome, 14, 2, (u, t) =>
      ctx.side(s, lerp(.286, .316, t), lerp(-2.738, -2.33, u), .006 + .008 * Math.sin(Math.PI * t)),
    );

    // 车尾底部倒梯形银色护板框内嵌左右细长红色反光条 + 倒车灯
    ctx.panel(1, ctx.backup, .344, .013, .060, .060, .016, .62 * s);
    ctx.panel(1, ctx.red, .302, .020, .148, .138, .022, .615 * s);
    ctx.panel(1, ctx.tail, .302, .006, .128, .122, .025, .615 * s);
  }

  // ==================== 4. 贯穿后尾门拉丝银饰板 + 双层豪华后保险杠 ====================
  // 紧贴后风挡下沿且与两侧尾灯上沿严丝合缝齐平的缎面拉丝银宽饰板（承托 MAEXTRO）
  ctx.panel(1, ctx.accent, 1.190, .034, .774, .772, .010);
  ctx.panel(1, ctx.brushedSilver, 1.132, .088, .772, .774, .018);
  b.line(ctx.chrome, 32, .0048, t => rear(.770 * (2 * t - 1), 1.178, .022));
  b.line(ctx.seam, 32, .0030, t => rear(.768 * (2 * t - 1), 1.086, .019));
  // 牌照槽顶部隐蔽尾门开关/后视摄像头黑条
  ctx.panel(1, ctx.gloss, 1.068, .018, .22, .22, .008);

  // 后杠中上部全宽贯穿镀铬亮条（与后悬侧镀铬无缝平接，对应官图 step_42_shot_1.png）
  b.skin(ctx.chrome, 38, 2, (u, t) =>
    rear(.916 * (2 * u - 1), lerp(.402, .432, t), .015 + .005 * Math.sin(Math.PI * t)),
  );
  // 后杠底部宽幅倒梯形拉丝银护板外框 + 中央深黑扩散器底衬
  ctx.panel(1, ctx.brushedSilver, .302, .080, .795, .755, .015);
  ctx.panel(1, ctx.matteBlack, .278, .044, .465, .445, .018);
  b.line(ctx.chrome, 34, .0042, u => rear(.752 * (2 * u - 1), .344, .019));

  // ==================== 5. 与车顶无缝衔接的一体化香槟后扰流板 + 高位刹车灯 ====================
  b.skin(ctx.accent, 26, 6, (u, t) => {
    const f = u * 2 - 1;
    const z = lerp(2.34, 2.585, t) - .024 * f * f;
    const e = ctx.cabinSide(1, Math.min(2.55, z), 1);
    const x = f * (e.x - .004);
    const baseTop = ctx.cabinTop(f, Math.min(2.55, z)).y;
    return v(x, baseTop - .026 * t * t, z);
  });
  b.skin(ctx.gloss, 22, 3, (u, t) => {
    const f = u * 2 - 1;
    const z = lerp(2.44, 2.58, t) - .024 * f * f;
    const e = ctx.cabinSide(1, 2.52, 1);
    const x = f * (e.x - .006);
    return v(x, lerp(ctx.cabinTop(f, 2.52).y - .052, ctx.cabinTop(f, 2.52).y - .028, t), z);
  });
  for (const s of sides) {
    b.skin(ctx.accent, 5, 2, (u, t) => {
      const z = lerp(2.38, 2.56, u);
      const e = ctx.cabinSide(1, Math.min(2.55, z), 1);
      const topY = ctx.cabinTop(s, Math.min(2.55, z)).y - .024 * u * u;
      return v(s * (e.x - .004), lerp(topY - .046, topY, t), z);
    });
  }
  b.line(ctx.tail, 20, .0062, u => {
    const f = (u * 2 - 1) * .42;
    const z = 2.582 - .024 * f * f;
    return v(f * .76, ctx.cabinTop(f, 2.52).y - .030, z + .004);
  });
}
