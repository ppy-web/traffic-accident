import * as THREE from 'three';
import type { VehiclePose, VehicleSpec } from '../../../core/types';
import type { BodyDamage } from '../../effects/BodyDamage';
import { AlloyWheels } from './AlloyWheel';
import { Coachwork, badge, clearcoatFinish, finish, lerp, miBadge, profile, smoothstep, v } from './Coachwork';

// 车头朝 −Z，单位米。截面依次为纵向位置、半宽、肩线高度、中轴高度。
// SU7 总长 5.42 m（axleCenterZ=+0.16）：超修长低趴 GT 长车头 + 紧致干练短俏车尾。
const su7 = [
  [-2.71, .815, .482, .544],
  [-2.58, .884, .615, .662],
  [-2.34, .942, .736, .778],
  [-2.02, .974, .840, .860],
  [-1.62, .988, .922, .932],
  [-1.26, .984, .968, .980],
  [-0.86, .952, .982, 1.014],
  [-0.34, .934, .985, 1.020],
  [ 0.42, .938, 1.014, 1.052],
  [ 1.08, .974, 1.050, 1.090],
  [ 1.56, .994, 1.086, 1.116],
  [ 1.88, .990, 1.088, 1.118],
  [ 2.24, .962, 1.048, 1.084],
  [ 2.52, .916, .994, 1.044],
  [ 2.71, .848, .946, 1.012],
];

const v800 = [
  [-2.75, .922, 1.055, 1.102],
  [-2.63, .972, 1.115, 1.158],
  [-2.38, .992, 1.152, 1.216],
  [-1.95, 1.000, 1.178, 1.272],
  [-1.62, .994, 1.202, 1.288],
  [-1.20, .984, 1.232, 1.300],
  [ 0.56, .984, 1.246, 1.306],
  [ 1.72, .998, 1.264, 1.312],
  [ 2.42, .990, 1.262, 1.302],
  [ 2.75, .938, 1.238, 1.262],
];

// 顶棚中线控制风挡倾角、车顶弧度和后窗的收尾位置。
const fastback = [
  [-0.98, .996],
  [-0.72, 1.144],
  [-0.32, 1.346],
  [ 0.04, 1.442],
  [ 0.38, 1.468],
  [ 0.70, 1.460],
  [ 1.06, 1.418],
  [ 1.44, 1.338],
  [ 1.82, 1.220],
  [ 2.18, 1.094],
  [ 2.30, 1.060],
];

const vanRoof = [
  [-1.85, 1.255],
  [-1.60, 1.465],
  [-1.18, 1.770],
  [-0.92, 1.888],
  [-0.62, 1.936],
  [ 0.20, 1.948],
  [ 1.85, 1.942],
  [ 2.40, 1.926],
  [ 2.55, 1.878],
  [ 2.70, 1.248],
];

// 车漆基准色：小米海湾蓝、尊界暖香槟金与星耀石墨灰
const bayBlue = 0x52cfcd;
const champagne = 0xe2d4be;
const graphite = 0x31343b;

const dark = 0x10151c;
const sides = [-1, 1] as const;

/** 由连续截面放样出整车，外饰、灯带和玻璃共用车身曲面坐标。 */
class Body {
  readonly parts: Coachwork;
  private readonly w: (z: number) => number;
  private readonly belt: (z: number) => number;
  private readonly deck: (z: number) => number;
  private readonly roof: (z: number) => number;
  private readonly l: number;
  private readonly mpv: boolean;
  private readonly paint: THREE.MeshPhysicalMaterial;
  private readonly accent: THREE.MeshPhysicalMaterial;
  private readonly chrome = clearcoatFinish(0xdfe5ec, .94, .12, .7, .08);
  private readonly brushedSilver = clearcoatFinish(0xc3c8cf, .76, .26, .35, .16);
  private readonly gloss = clearcoatFinish(dark, .45, .18, .9, .08);
  private readonly matteBlack = finish(0x14181e, .14, .68);
  private readonly seam = finish(0x0b0f16, .10, .58);
  private readonly glass = clearcoatFinish(0x15202b, .28, .08, 1.0, .04, 'Glass');
  private readonly privacyGlass = clearcoatFinish(0x0d141c, .32, .07, 1.0, .04, 'Glass');
  private readonly alloy = clearcoatFinish(0xc6ced5, .82, .22, .4, .14);
  private readonly red = clearcoatFinish(0x7c0610, .38, .18, .9, .08);
  private readonly tail = finish(0xc40614, .10, .18, 'Tail');
  private readonly backup = finish(0xa8bccb, .58, .20, 'Backup');
  private readonly led = finish(0xf0fbff, .10, .16, 'Led');

  constructor(private readonly spec: VehicleSpec, reduced: boolean) {
    this.parts = new Coachwork(reduced);
    this.mpv = spec.id === 'v800';
    const rows = this.mpv ? v800 : su7;
    this.l = spec.chassisSize.length / 2;
    this.w = profile(rows, 1);
    this.belt = profile(rows, 2);
    this.deck = profile(rows, 3);
    this.roof = profile(this.mpv ? vanRoof : fastback, 1);

    this.paint = this.mpv
      ? clearcoatFinish(graphite, .48, .25, 1.0, .055, 'Coachwork')
      : clearcoatFinish(bayBlue, .40, .27, 1.0, .05, 'Coachwork');
    this.accent = this.mpv
      ? clearcoatFinish(champagne, .42, .26, 1.0, .06, 'Coachwork')
      : this.paint;
    this.paint.envMapIntensity = this.mpv ? 1.40 : 1.38;
    this.accent.envMapIntensity = this.mpv ? 1.28 : 1.38;
    this.chrome.envMapIntensity = 1.55;
    this.brushedSilver.envMapIntensity = 1.42;

    this.glass.transparent = true;
    this.glass.opacity = this.mpv ? .72 : .78;
    this.glass.forceSinglePass = true;
    this.glass.envMapIntensity = 1.15;

    this.privacyGlass.transparent = true;
    this.privacyGlass.opacity = .89;
    this.privacyGlass.forceSinglePass = true;
    this.privacyGlass.envMapIntensity = 1.2;

    this.led.emissive.setHex(0xe2f9ff);
    this.led.emissiveIntensity = 1.25;
    this.tail.emissive.setHex(0xff141c);
    this.backup.emissive.setHex(0xd8f8ff);
    this.backup.emissiveIntensity = 0;
    this.tail.toneMapped = this.led.toneMapped = false;

    this.shell();
    this.cabin();
    this.doors();
    if (this.mpv) this.vanDetails();
    else this.sportDetails();
    this.badges();
  }

  private sideWidth(y: number, z: number): number {
    const h = y / this.belt(z);
    const door = 1 - smoothstep(Math.abs(z), .68, 1.52);
    const lower = (this.mpv ? .048 : .064) * (1 - smoothstep(h, .16, .40));
    // SU7 侧面下腰线带有自前翼子板导流口斜向后上方掠过的立体雕塑折面
    const sculptCenter = this.mpv ? .48 : lerp(.42, .56, smoothstep(z, -1.1, 1.2));
    const sculpt = (this.mpv ? .018 : .042) * door * Math.exp(-(((h - sculptCenter) * (this.mpv ? 5.2 : 6.2)) ** 2));
    const shoulder = (this.mpv ? .028 : .048 + .026 * (1 - door)) * smoothstep(h, .80, 1.015);
    const arc = Math.hypot(Math.abs(z - (this.spec.axleCenterZ ?? 0)) - this.spec.wheelBaseHalf, y - this.spec.wheelRadius);
    const flare = (this.mpv ? .012 : .018) * (1 - smoothstep(arc, this.spec.wheelRadius + .046, this.spec.wheelRadius + .12));
    return this.w(z) + flare - lower - sculpt - shoulder;
  }

  private arch(z: number): number {
    const d = Math.abs(Math.abs(z - (this.spec.axleCenterZ ?? 0)) - this.spec.wheelBaseHalf);
    const r = this.spec.wheelRadius + (this.mpv ? .044 : .042);
    if (d > r) return lerp(this.spec.wheelRadius, this.mpv ? .228 : .162, smoothstep(d, r, r + .024));
    return this.spec.wheelRadius + Math.sqrt(r * r - d * d);
  }

  // 保险杠收角与底缘倒角仅影响悬伸末段，轮拱和轮心始终同轴。
  private point(x: number, y: number, z: number): THREE.Vector3 {
    const a = Math.abs(z);
    const wrap = Math.pow(Math.abs(x / this.w(z)), this.mpv ? 3.5 : 3.15) * (this.mpv ? .195 : .31);
    const lip = (this.mpv ? .058 : .072) * (1 - smoothstep(y, .165, .34))
      + (this.mpv ? .052 : .064) * smoothstep(y, this.belt(z) - .14, this.belt(z));
    // MPV 尾门使用温和的倒梯形微收面，消除过陡曲率导致的反光白斑
    const recess = z > 0
      ? (this.mpv
        ? .015 * (1 - smoothstep(Math.abs(x), .34, .68)) * smoothstep(y, .72, .85) * (1 - smoothstep(y, 1.02, 1.12))
        : .048 * Math.exp(-(((y - .865) / .085) ** 2)) + .040 * (1 - smoothstep(y, .42, .58)))
      : (this.mpv ? .024 : .046) * (1 - smoothstep(y, .35, .52));
    return v(x, y, z - Math.sign(z) * (wrap + lip + recess) * smoothstep(a, this.l - .68, this.l));
  }

  private side(sign: number, y: number, z: number, out = 0) {
    return this.point(sign * (this.sideWidth(y, z) + out), y, z);
  }

  private top(x: number, z: number, out = 0) {
    const y = this.belt(z);
    const f = Math.abs(x) / this.sideWidth(y, z);
    // SU7 蚌壳式机盖两侧沿轮拱上方隆起、中央柔和下凹（适配超修长 GT 前机盖）
    const fenderMuscle = this.mpv
      ? .008 * Math.exp(-(((f - .76) * 7) ** 2)) * smoothstep(-z, 1.75, 2.2) * (1 - smoothstep(-z, 2.5, 2.72))
      : .058 * Math.exp(-(((f - .73) * 6.5) ** 2)) * smoothstep(-z, .95, 1.55) * (1 - smoothstep(-z, 2.35, 2.69)) * (1 - f ** 6)
        - .014 * (1 - smoothstep(f, 0, .55)) * smoothstep(-z, 1.02, 1.65) * (1 - smoothstep(-z, 2.38, 2.69));
    const p = this.point(x, lerp(this.deck(z), y, f ** 2.65) + fenderMuscle, z);
    p.y += out;
    return p;
  }

  private end(sign: number, x: number, y: number, out = 0) {
    const p = this.point(x, y, sign * this.l);
    p.z += sign * out;
    return p;
  }

  private shell() {
    const { parts: b, l, mpv } = this;
    const zOf = (u: number) => lerp(-l, l, u);
    // MPV 双色分界线是一条平直干脆的水平线，与大灯上沿和门窗下方香槟色带精准贯通
    const splitY = (z: number) => mpv ? this.belt(z) - (.074 + .014 * smoothstep(z, -1.8, 1.2)) : this.belt(z);
    for (const sign of sides) {
      b.skin(this.paint, 192, 22, (u, t) => {
        const z = zOf(u);
        return this.side(sign, lerp(this.arch(z), splitY(z), t), z);
      });
      if (mpv) {
        b.skin(this.accent, 128, 6, (u, t) => {
          const z = zOf(u);
          return this.side(sign, lerp(splitY(z), this.belt(z), t), z);
        });
      }
      const z = sign * l;
      const bottom = mpv ? .228 : .162;
      b.skin(this.paint, 54, 40, (u, t) => {
        const y = lerp(bottom, splitY(z), t);
        return this.end(sign, (2 * u - 1) * this.sideWidth(y, z), y);
      });
      b.skin(this.accent, 54, 7, (u, t) => {
        const x = (2 * u - 1) * this.sideWidth(this.belt(z), z);
        const y = lerp(splitY(z), this.top(x, z).y, t);
        return this.end(sign, (2 * u - 1) * this.sideWidth(Math.min(y, this.belt(z)), z), y);
      });
      for (const axle of sides) {
        const center = (this.spec.axleCenterZ ?? 0) + axle * this.spec.wheelBaseHalf;
        const cut = (u: number) => center + (u * 2 - 1) * (this.spec.wheelRadius + .072);
        b.skin(this.seam, 72, 2, (u, t) => {
          const p = cut(u);
          return this.side(sign, this.arch(p) + .002, p, -.246 * t - .004);
        });
        b.line(this.paint, 60, .011, u => this.side(sign, this.arch(cut(u)) + .005, cut(u), .003));
        const radius = this.spec.wheelRadius;
        b.skin(this.seam, 40, 2, (u, t) => {
          const a = u * Math.PI, r = radius + .032;
          return v(sign * (.657 + .292 * t), radius + r * Math.sin(a), center + r * Math.cos(a));
        });
        b.skin(this.seam, 44, 1, (u, t) => {
          const a = Math.PI * u, r = radius + .076;
          return v(sign * .657, lerp(mpv ? .235 : .172, radius + r * Math.sin(a), t), center + r * Math.cos(a));
        });
      }
    }
    // 机盖和后备厢之间留出座舱开口，透过玻璃顶可以看到座椅与中控台。
    for (const [from, to] of [[-l, this.windshield], [this.hatch, l]] as const) {
      b.skin(this.accent, 56, 30, (u, t) => {
        const z = lerp(from, to, t) + this.glassCurve(2 * u - 1, from < 0) * (from < 0 ? t : 1 - t);
        return this.top((u * 2 - 1) * this.sideWidth(this.belt(z), z), z);
      });
    }
    // 底盘腹板收在前后保险杠收角内侧，绝不捅穿前后杠下沿
    b.box(this.seam, v(0, mpv ? .265 : .208, mpv ? 0 : .12), v(mpv ? 1.46 : 1.32, .082, 2 * l - (mpv ? .56 : 1.12)), .032);
  }

  private get windshield() { return this.mpv ? -1.845 : -0.965; }
  private get hatch() { return this.mpv ? 2.695 : 2.26; }

  private glassCurve(u: number, front: boolean): number {
    const depth = front ? (this.mpv ? -.148 : -.135) : (this.mpv ? .012 : .065);
    return depth * Math.max(0, 1 - Math.abs(u / .97) ** 2.85);
  }

  private cabinSide(sign: number, z: number, t: number, out = 0) {
    const edge = this.sideWidth(this.belt(z), z) - .018;
    const sill = this.top(edge, z).y;
    const h = Math.max(.001, this.roof(z) - sill);
    const rise = smoothstep(h, 0, .24);
    const crown = (this.mpv ? .052 : .052) * rise;
    const width = edge - h * (this.mpv ? .175 : .382) * t + Math.sin(Math.PI * t) * rise * .022;
    return this.point(sign * (width + out), lerp(sill, this.roof(z) - crown, t), z);
  }

  private cabinTop(u: number, z: number, out = 0) {
    const e = this.cabinSide(1, z, 1);
    const height = (s: number, y: number) => lerp(this.roof(s), y, Math.abs(u) ** 2.75);
    const p = this.point(u * e.x, height(z, e.y) + out, z);
    const front = z < 0, edge = front ? this.windshield : this.hatch;
    const w = 1 - smoothstep(Math.abs(z - edge), 0, front ? .74 : (this.mpv ? .12 : .42));
    if (w > 0) {
      const end = this.cabinSide(1, edge, 1);
      const joint = this.top(u * end.x, edge + this.glassCurve(u, front));
      const old = this.point(u * end.x, height(edge, end.y), edge);
      p.addScaledVector(joint.sub(old), w);
    }
    return p;
  }

  private cabin() {
    const { parts: b, mpv } = this;
    const a = this.windshield, d = this.hatch;
    const zOf = (t: number) => lerp(a, d, t);
    const front = mpv ? -.98 : -.04, rear = mpv ? 2.52 : 1.54;
    const roofPanel = (from: number, to: number, mat: THREE.Material, inset = 1, out = 0) =>
      b.skin(mat, 28, 30, (u, t) => this.cabinTop(inset * (2 * u - 1), lerp(from, to, t), out));

    roofPanel(a, front, this.glass);
    roofPanel(rear, d, mpv ? this.privacyGlass : this.glass);
    roofPanel(front, rear, mpv ? this.accent : this.glass);

    if (mpv) {
      // 香槟色平整大顶盖与两段极细隐形顶棚分缝（取消突兀车顶凸管）
      for (const sign of sides) {
        b.line(this.seam, 40, .0022, t => this.cabinTop(sign * .70, lerp(-.68, 2.08, t), .002));
      }
      for (const z of [-.68, 1.46, 2.08]) {
        b.line(this.seam, 24, .0022, u => this.cabinTop((2 * u - 1) * .70, z, .002));
      }
      // 车顶前缘流线鹅卵石激光雷达瞭望塔（紧贴顶棚、扁平修长、水滴收尾）
      const lidarBaseZ = -1.03;
      const lidarLen = .26;
      const lidarHalfW = .118;
      const lidarH = .056;
      b.skin(this.accent, 22, 14, (u, t) => {
        const ang = u * Math.PI; // 从右到左横截面圆弧
        const z = lidarBaseZ + t * lidarLen;
        // 前宽圆、后渐收窄压低无缝贴回车顶
        const taperW = lerp(.96, .52, t ** 1.6) * (0.28 + 0.72 * Math.sin(Math.min(1, t * 4.5) * Math.PI * 0.5));
        const taperH = Math.sin(Math.pow(t, .55) * Math.PI) * (1 - 0.18 * t);
        const x = Math.cos(ang) * lidarHalfW * taperW;
        const roofP = this.cabinTop(x / Math.max(.4, this.cabinSide(1, z, 1).x), z, .001);
        const dy = Math.sin(ang) * lidarH * Math.max(0, taperH);
        return v(x, roofP.y + dy, z);
      });
      // 激光雷达前端纯黑光学玻璃视窗（清晰饱满、微斜贴合水滴前额）
      b.skin(this.gloss, 16, 8, (u, t) => {
        const s = u * 2 - 1;
        const w = .094 * (1 - .12 * t);
        const x = s * w;
        const z = lidarBaseZ - .004 + t * .022 + (s * s) * .020;
        const roofP = this.cabinTop(x / Math.max(.4, this.cabinSide(1, z, 1).x), z, .003);
        const h = .044 * Math.sqrt(Math.max(0, 1 - s * s * .55));
        return v(x, roofP.y + .004 + t * h, z);
      });
    } else {
      // SU7 后风挡极细腻内嵌除霜微丝（贴在玻璃内侧，绝不从侧面或后方突兀成铁栅栏）
      if (!b.reduced) {
        for (let i = 0; i < 8; i++) {
          b.line(this.seam, 18, .0008, u => this.cabinTop((2 * u - 1) * .76, 1.64 + .056 * i, -.002));
        }
      }
    }

    for (const z of [front, rear]) b.line(this.gloss, 30, .0032, u => this.cabinTop(.93 * (2 * u - 1), z, -.002));
    for (const z of [a, d]) b.line(this.gloss, 46, .008, u => this.cabinTop(2 * u - 1, z, -.001));

    for (const sign of sides) {
      const window = (z: number, t: number, out = 0) => this.cabinSide(sign, z, t, out);
      b.skin(this.accent, 84, 2, (u, t) => {
        const z = zOf(u);
        return this.top(sign * (this.sideWidth(this.belt(z), z) - .024 * t), z);
      });

      if (mpv) {
        // MPV 前排用透亮窗玻璃，B 柱往后使用深色豪华隐私玻璃
        const bSplit = -.18;
        b.skin(this.glass, 44, 10, (u, t) => window(lerp(a, bSplit, u), t));
        b.skin(this.privacyGlass, 76, 10, (u, t) => window(lerp(bSplit, d, u), t));
      } else {
        b.skin(this.glass, 116, 10, (u, t) => window(zOf(u), t));
      }

      const frame = mpv ? this.chrome : this.gloss;
      // 车顶侧梁与车顶无缝过渡
      b.skin(this.accent, 84, 5, (u, t) => this.cabinTop(sign * lerp(mpv ? .908 : .935, 1, t), zOf(u), .004));
      b.skin(this.accent, 84, 3, (u, t) => window(zOf(u), lerp(mpv ? .912 : .918, 1, t), .006));
      b.line(this.accent, 90, .013, u => window(zOf(u), 1, .004));

      const pillar = (bottom: number, top: number, width: number) => {
        b.skin(this.gloss, 4, 14, (u, t) => window(lerp(bottom, top, t) + (u - .5) * width, t, .005));
      };
      pillar(mpv ? -.18 : .39, mpv ? -.14 : .51, mpv ? .18 : .125);
      pillar(mpv ? 1.18 : 1.34, mpv ? 1.15 : 1.28, mpv ? .13 : .076);
      if (mpv) pillar(-1.26, -1.07, .036);

      // 后侧窗优雅收尾：MPV 宽厚香槟 D 柱 + 招牌宽银镀铬曲棍球杆折带；SU7 流畅溜背 C 柱
      const back = (t: number) => mpv
        ? 2.28 - .11 * t - .055 * (2 * t - 1) ** 8
        : 1.66 - .16 * t - .055 * (2 * t - 1) ** 4;
      b.skin(this.accent, 34, 18, (u, t) => window(lerp(back(t), d, u), t, .010));

      if (mpv) {
        // MPV 精致贴面高亮镀铬窗框 + D 柱前缘标志性宽幅镀铬回旋饰带
        b.skin(this.chrome, 72, 2, (u, t) => window(lerp(a + .04, back(.04), u), .004 + t * .042, .009));
        b.skin(this.chrome, 64, 2, (u, t) => window(lerp(a + .09, back(.91), u), .882 + t * .042, .010));
        // 标志性宽幅亮银 D 柱镀铬折带（随窗后沿向上加宽再平滑折回上下框）
        b.skin(this.chrome, 8, 22, (u, t) => {
          const tt = lerp(.004, .924, t);
          const bandW = .062 + .038 * Math.sin(t * Math.PI);
          return window(back(tt) - (1 - u) * bandW, tt, .012);
        });
      } else {
        // SU7 纤细流线钢琴黑窗框
        b.line(frame, 68, .008, u => window(lerp(a, back(0), u), .005, .008));
        b.line(frame, 58, .008, u => window(lerp(a + .06, back(.92), u), .92, .010));
        b.line(frame, 26, .009, t => window(back(t * .92), t * .92, .010));
      }
      b.line(this.gloss, 35, .009, u => this.cabinTop(.92 * sign, lerp(a, front, u), .005));
      b.line(this.gloss, 30, .007, u => this.cabinTop(.925 * sign, lerp(rear, d, u), .004));
    }
    this.interior(a, d);
  }

  // 透过前后挡与全景玻璃可见的仪表台、独立头枕和后排靠背。
  private interior(a: number, d: number) {
    const b = this.parts;
    const liner = finish(0x13171d, .05, .84, 'Interior');
    // MPV 采用豪华暖米浅灰真皮内饰，SU7 采用运动深炭灰内饰
    const fabric = finish(this.mpv ? 0x9b9488 : 0x2a3138, .05, .64, 'Seat');
    const base = this.mpv ? 1.315 : 1.045;
    b.skin(liner, 32, 50, (u, t) => {
      const f = 2 * u - 1, z = lerp(a + this.glassCurve(f, true), d + this.glassCurve(f, false), t);
      const p = this.top(f * (this.sideWidth(this.belt(z), z) - .023), z);
      const opening = smoothstep(z, a + .08, a + .45) * (1 - smoothstep(z, d - .67, d - .2));
      p.y -= .48 * opening * (1 - smoothstep(Math.abs(f), .765, 1));
      return p;
    });

    const frontSeat = this.mpv ? -.44 : .19;
    const seatRows = this.mpv ? [frontSeat, 0.72, 1.78] : [frontSeat, 1.18];
    for (const side of sides) {
      const x = .405 * side;
      for (const z of seatRows) {
        const tilt = new THREE.Euler(.19, 0, 0);
        b.box(fabric, v(x, base - .15, z), v(.46, .56, .16), .075, tilt);
        b.box(fabric, v(x, base + (this.mpv ? .235 : .185), z + .045), v(.235, .168, .125), .046);
        b.box(fabric, v(x, base - .38, z - .24), v(.46, .11, .46), .048);
        if (!b.reduced) {
          for (const edge of sides) {
            b.box(fabric, v(x + edge * .178, base - .128, z - .08), v(.098, .41, .088), .04, tilt);
          }
          b.box(liner, v(x, base + .12, z + .035), v(.10, .12, .046), .018);
        }
      }
    }
    // MPV 第三排中间头枕（对齐设计图背视图清晰可见的三头枕布局）
    if (this.mpv) {
      b.box(fabric, v(0, base + .20, 1.82), v(.21, .14, .115), .04);
      b.box(fabric, v(0, base - .15, 1.78), v(.36, .52, .15), .06, new THREE.Euler(.19, 0, 0));
    }

    const z = this.mpv ? -1.13 : -.44;
    b.box(liner, v(0, base - .055, z - .10), v(1.46, .178, .40), .078);
    b.box(liner, v(0, base - .265, z + .54), v(.25, .205, .90), .036);
    b.box(this.gloss, v(0, base + .03, z + .085), v(.32, .155, .02), .01, new THREE.Euler(-.26, 0, 0));
    b.add(this.gloss, new THREE.TorusGeometry(.135, .015, 6, 24).rotateX(-.28).translate(-.405, base + .035, z + .16));
    const mirrorZ = z + .205, mirrorY = this.roof(mirrorZ) - .12;
    b.box(this.gloss, v(0, mirrorY, mirrorZ), v(.23, .062, .034), .015);
    b.box(this.gloss, v(0, mirrorY + .065, mirrorZ - .008), v(.028, .10, .032), .008);
    b.box(this.alloy, v(0, mirrorY, mirrorZ + .016), v(.21, .052, .003), .001);
  }

  private doors() {
    const { parts: b, mpv } = this;
    const breaks = mpv ? [-1.45, -.18, 1.18] : [-.78, .40, 1.45];
    const base = mpv ? .305 : .268;
    const sill = this.spec.wheelBaseHalf - this.spec.wheelRadius - .042;
    const offset = this.spec.axleCenterZ ?? 0;

    for (const sign of sides) {
      // 精致纤细车门缝线
      for (const seam of breaks) {
        b.line(this.seam, 34, .0022, t => {
          const z = mpv ? seam + (seam < -1 ? .06 : .008) * (1 - t) ** 2
            : seam > 1 ? seam - .40 * (1 - smoothstep(t, 0, .89)) + .065 * Math.sin(t * Math.PI)
            : seam - .01 * Math.sin(t * Math.PI) + .02 * (1 - t);
          const bottom = Math.max(this.arch(z), base);
          return this.side(sign, lerp(bottom, this.belt(z), t), z, .0015);
        });
      }
      b.line(this.seam, 42, .0028, t => this.side(sign, base, offset + lerp(-sill, sill, t), .004));

      // 侧裙饰条：MPV 纤细低位镜面镀铬侧裙条；SU7 流畅刀锋亮黑运动侧裙
      if (mpv) {
        b.skin(this.chrome, 40, 4, (u, t) => {
          const z = offset + lerp(-sill, sill, u);
          const y = lerp(.272, .302, t);
          return this.side(sign, y, z, .008 + .012 * Math.sin(Math.PI * t));
        });
      } else {
        b.skin(this.gloss, 40, 4, (u, t) => {
          const z = offset + lerp(-sill, sill, u);
          const y = lerp(.164, lerp(.222, .242, u), t);
          return this.side(sign, y, z, .008 + .016 * Math.sin(Math.PI * t));
        });
      }

      // 门把手：SU7 半隐藏式流畅内凹拉槽；MPV 对称齐平黑银双色镀铬滑门拉手
      for (const z of mpv ? [-.39, .02] : [.18, 1.20]) {
        const y = this.belt(z) - (mpv ? .162 : .122);
        const angle = new THREE.Euler(0, sign * (z > 1 ? .05 : 0), -.03 * sign);
        if (mpv) {
          b.box(this.gloss, this.side(sign, y, z, .003), v(.014, .042, .255), .007, angle);
          b.box(this.chrome, this.side(sign, y + .010, z, .009), v(.016, .016, .248), .006, angle);
          b.box(this.paint, this.side(sign, y - .006, z, .008), v(.015, .016, .242), .005, angle);
        } else {
          // SU7 半隐藏式拉手：柔和贴面暗影小凹槽 + 齐平同色上沿（不再显生硬黑线）
          b.box(this.seam, this.side(sign, y - .002, z, .001), v(.006, .022, .184), .005, angle);
          b.box(this.paint, this.side(sign, y + .005, z, .004), v(.010, .016, .186), .006, angle);
        }
      }

      // 充电口盖精致细线
      if (sign === 1 || mpv) {
        const width = mpv ? .14 : .102, height = mpv ? .082 : .066;
        b.line(this.seam, 44, .0024, t => {
          const a = Math.PI * 2 * t;
          const rounded = (x: number) => Math.sign(x) * Math.abs(x) ** .44;
          return this.side(sign, (mpv ? 1.05 : .94) + height * rounded(Math.sin(a)),
            (mpv ? 2.01 : 2.12) + width * rounded(Math.cos(a)), .0018);
        });
      }

      if (!mpv) {
        // SU7 前翼子板黑色横向楔形侧导流饰件（紧贴前门缝前、前轮拱后上方）
        b.polygon(this.gloss, [
          [-1.02, .805], [-.795, .808], [-.795, .752], [-.94, .758],
        ], (zPos, yPos) => this.side(sign, yPos, zPos, .008), {
          corner: .14, border: this.seam, radius: .003,
        });
      } else {
        // MPV 前翼子板双色线下方智驾侧视黑翼摄像头
        b.box(this.gloss, this.side(sign, 1.045, -1.42, .010), v(.024, .036, .115), .012);
        b.box(this.chrome, this.side(sign, 1.045, -1.46, .018), v(.010, .014, .022), .004);
      }

      // 优雅扁平流线水滴双色后视镜（上同色/香槟金、下亮黑、纤细转向灯条）
      const z = mpv ? -1.22 : -.64;
      const y = this.belt(z) + (mpv ? .062 : .058);
      const housing = (mat: THREE.Material, w: number, h: number, d: number, dy: number, dz: number) => {
        const geo = new THREE.SphereGeometry(1, 24, 14).scale(w, h, d).rotateY(.20 * sign);
        b.add(mat, geo.translate(sign * 1.055, y + dy, z + dz));
      };
      // 前掠流线底座（从门肩线斜向托起）
      b.tube(this.gloss, [
        this.side(sign, y - .11, z - .07, -.03),
        v(sign * .985, y - .065, z - .01),
        v(sign * 1.048, y - .008, z),
      ], .028);
      housing(this.gloss, .148, .062, .088, -.004, .002);
      housing(this.accent, .146, .054, .086, .016, -.006);
      housing(this.alloy, .122, .048, .015, .004, .076);
      b.line(this.led, 14, .0032, u => v(sign * (1.015 + .145 * u), y - .006, z - .084 + .028 * u ** 2));
    }
  }

  private panel(sign: number, mat: THREE.Material, y: number, height: number,
    lower: number, upper: number, out: number, center = 0) {
    const nx = Math.max(4, Math.ceil(42 * Math.max(lower, upper)));
    const ny = height > .14 ? 12 : 4;
    const at = (u: number, t: number, depth = out) => {
      const width = lerp(lower, upper, t) - .008 * (2 * t - 1) ** 6;
      return this.end(sign, center + width * (2 * u - 1), y + (t - .5) * height, depth);
    };
    this.parts.skin(mat, nx, ny, at);
    if (height > .09 && out > .008 && !('map' in mat && mat.map)) {
      for (const edge of [0, 1]) {
        this.parts.skin(mat, nx, 1, (u, t) => at(u, edge, out * t));
        this.parts.skin(mat, ny, 1, (u, t) => at(edge, u, out * t));
      }
    }
  }

  private sportDetails() {
    const { parts: b } = this;
    const front = (x: number, y: number, d = .012) => this.end(-1, x, y, d);
    const rear = (x: number, y: number, d = .012) => this.end(1, x, y, d);

    // 1. 扁宽梯形前下进气大嘴（干净平顺，底部无黑疙瘩、内面严格高于车身不穿模）
    const intake: [number, number][] = [
      [-.675, .175], [-.61, .288], [-.485, .352], [.485, .352], [.61, .288], [.675, .175],
    ];
    b.polygon(this.matteBlack, intake, (x, y, ins = 0) => front(x, y, .014 - ins * .004), {
      corner: .14, border: this.gloss, radius: .0075, radialSteps: 6,
    });
    // 低调细腻的 3 条水平横幅格栅（去掉生硬竖栏杆）
    for (const y of [.216, .260, .304]) {
      const half = lerp(.55, .43, (y - .20) / .14);
      b.line(this.gloss, 24, .0042, u => front(half * (2 * u - 1), y, .017));
    }
    // 纤薄平直亮黑运动前下唇
    b.line(this.gloss, 68, .010, t => front(lerp(-.76, .76, t), .166, .012));

    for (const s of sides) {
      // 2. 格栅左右标志性“海湾蓝尖角梯形导流框”（锐利折角 + 零穿模深黑内腔）
      const scoop: [number, number][] = [
        [.355, .192], [.375, .308], [.515, .312], [.635, .206], [.615, .188],
      ];
      b.polygon(this.matteBlack, scoop, (x, y, ins = 0) => front(s * x, y, .021 - ins * .004), {
        corner: .14, border: this.paint, radius: .0085, radialSteps: 5,
      });

      // 3. 外侧修长倒三角竖向空气帘风道（保证内底严格高于车身表皮，彻底杜绝青色穿模碎斑）
      const curtain: [number, number][] = [
        [.738, .448], [.836, .464], [.828, .358], [.776, .248], [.750, .258], [.735, .372],
      ];
      b.polygon(this.matteBlack, curtain, (x, y, ins = 0) => front(s * x, y, .013 - ins * .004), {
        corner: .14, border: this.gloss, radius: .0055, radialSteps: 5,
      });

      // 4. 小米 SU7 扁长锐利水滴前大灯（顺应超修长 GT 车头流畅拉伸）
      const project = (x: number, z: number, d = .008) => this.top(s * x, z, d);
      const lens: [number, number][] = [
        [.494, -2.575], // 尖锐内角
        [.596, -2.478],
        [.724, -2.345],
        [.844, -2.218], // 外上挑尖角
        [.888, -2.295],
        [.872, -2.448],
        [.806, -2.568],
        [.674, -2.616],
        [.548, -2.612],
      ];
      b.polygon(this.gloss, lens, (x, z, ins = 0) => project(x, z, .010 - ins * .003), {
        corner: .18, border: this.seam, radius: .005, ringSteps: 4, radialSteps: 6,
      });
      // “米”字形平缓外扬主 DRL 光刃 + 外侧精致微折光眉
      b.tube(this.led, [
        [.516, -2.588], [.630, -2.548], [.754, -2.488], [.856, -2.404],
      ].map(([x, z]) => project(x!, z!, .016)), .0072);
      b.line(this.led, 8, .0036, u => project(lerp(.798, .864, u), lerp(-2.452, -2.322, u), .0155));
      // 上下双排 4 颗精致扁矩形矩阵 LED 透镜
      const pods: readonly [number, number, number][] = [
        [.710, -2.428, .044], [.796, -2.350, .042],
        [.710, -2.560, .042], [.794, -2.505, .040],
      ];
      for (const [px, pz, pw] of pods) {
        b.skin(this.alloy, 5, 3, (u, t) => project(px + pw * (u - .5), pz + .020 * (t - .5), .015));
        b.line(this.led, 5, .0048, u => project(px + pw * .65 * (u - .5), pz, .0185));
      }

      // 机盖蚌壳分缝（沿超修长 GT 长车头一直延伸至后移后的 A 柱根部）
      b.line(this.seam, 48, .0020, u => project(lerp(.42, .77, Math.sqrt(u)), lerp(-2.51, -.93, u), .003));
      b.line(this.seam, 14, .0020, u => project(.42 * u, -2.51 + .006 * (1 - u), .003));

      // 5. 车尾斜向内收的锐利侧通风槽（零穿模）
      const rearVent: [number, number][] = [
        [.835, .690], [.864, .630], [.846, .505], [.824, .465], [.798, .582],
      ];
      b.polygon(this.matteBlack, rearVent, (x, y, ins = 0) => rear(s * x, y, .012 - ins * .005), {
        corner: .14, border: this.gloss, radius: .0045,
      });

      // 纤细后备厢盖分缝（适配收紧干练的短俏车尾）
      b.line(this.seam, 14, .0020, t => rear(s * (.565 + .032 * t), lerp(.65, .82, t), .002));
      b.line(this.seam, 10, .0020, t => rear(s * (.605 + .025 * t), lerp(.92, 1.00, t), .002));
      b.line(this.seam, 24, .0020, u => rear(s * .565 * u, .635 + .018 * u ** 8, .002));
      b.line(this.seam, 30, .0020, u => this.top(s * lerp(.63, .56, u), lerp(2.71, 2.20, u), .002));
    }

    // 6. 纤细优雅的“土星光环”贯穿尾灯
    const tailBand = (a: number, upper: boolean, inset = 0) => {
      const x = .878 * a;
      const wing = smoothstep(Math.abs(a), .52, .70);
      const falloff = Math.sqrt(Math.max(0, 1 - Math.abs(a) ** 14));
      const halfH = (.024 + .016 * wing - inset) * falloff;
      const y = .858 + .020 * wing + (upper ? halfH : -halfH);
      return rear(x, y, .009);
    };
    b.skin(this.gloss, 128, 8, (u, t) => tailBand(2 * u - 1, false).lerp(tailBand(2 * u - 1, true), t));

    const haloLoop = (scaleX: number, scaleY: number, depth: number) => Array.from({ length: 144 }, (_, i) => {
      const a = (i * 2 * Math.PI) / 144;
      const k = Math.sin(a), cx = Math.cos(a);
      const wing = smoothstep(Math.abs(cx), .50, .70);
      const y = .858 + .019 * wing + Math.sign(k) * scaleY * (.009 + .021 * wing) * Math.abs(k) ** .65;
      return rear(cx * scaleX, y, depth);
    });
    b.tube(this.red, haloLoop(.845, 1.04, .013), .010, true, 144);
    b.tube(this.tail, haloLoop(.840, .98, .018), .0058, true, 144);
    b.line(this.tail, 60, .0048, u => rear(.68 * (2 * u - 1), .848, .022));

    // 7. 数学级光滑拱形钢琴黑运动后包围扩散器（从车尾最底缘 y=0.160 严丝合缝向上包覆，零漏蓝、零折角）
    const diffuserTop = (x: number) => {
      const f = Math.min(1, Math.abs(x) / .83);
      return lerp(.522, .162, Math.pow(f, 3.6));
    };
    b.skin(this.gloss, 56, 14, (u, t) => {
      const x = (u * 2 - 1) * .83;
      const y = lerp(.160, diffuserTop(x), t);
      return rear(x, y, .016 + .004 * Math.sin(t * Math.PI));
    });
    b.line(this.seam, 56, .0055, u => {
      const x = (u * 2 - 1) * .825;
      return rear(x, diffuserTop(x), .017);
    });
    // 底部水平扩散器刀锋与 4 道简洁运动导流鳍片
    b.line(this.gloss, 50, .010, t => rear(lerp(-.76, .76, t), .168, .024));
    for (const fx of [-.42, -.16, .16, .42]) {
      b.line(this.gloss, 6, .009, t => rear(fx, lerp(.166, .225, t), .028 + .005 * (1 - t)));
    }
    for (const s of sides) {
      // 牌照框外侧平直简洁的水平细长红反光条与倒车灯
      b.line(this.matteBlack, 18, .012, u => rear(s * lerp(.445, .715, u), .282 - .007 * u ** 2, .024));
      b.line(this.red, 18, .0072, u => rear(s * lerp(.455, .705, u), .284 - .007 * u ** 2, .031));
      b.line(this.tail, 16, .0036, u => rear(s * lerp(.465, .695, u), .284 - .007 * u ** 2, .034));
      this.panel(1, this.backup, .254, .014, .072, .070, .029, .575 * s);
    }
  }

  private vanDetails() {
    const { parts: b } = this;
    const front = (x: number, y: number, out = .016) => this.end(-1, x, y, out);
    const rear = (x: number, y: number, out = .016) => this.end(1, x, y, out);

    // 1. 旗舰封闭式前脸：极细贯穿顶部镀铬饰条（位于双横眉正上方）+ 底部纤细连贯 U 形镀铬前唇
    this.panel(-1, this.matteBlack, .315, .074, .840, .850, .010);
    // 顶部精致贯穿镀铬眉（贯通全宽，压在大灯双横眉正上方）
    this.panel(-1, this.chrome, 1.064, .022, .886, .892, .015);
    b.line(this.gloss, 52, .0045, u => front(.885 * (2 * u - 1), 1.046, .016));
    // 底部纤细高亮镀铬前唇（与两侧侧裙镀铬条高度精准齐平）
    b.skin(this.chrome, 56, 3, (u, t) => front(.885 * (2 * u - 1), lerp(.268, .295, t), .018 + .005 * Math.sin(Math.PI * t)));
    b.line(this.gloss, 50, .0055, u => front(.84 * (2 * u - 1), .350, .014));

    // 2. 原版徽标；Toy 版使用无标识的车身。
    if (import.meta.env.MODE !== 'toy') {
      const emblem: readonly [number, number][] = [
        [0, .942], [.054, .864], [.054, .716], [0, .638], [-.054, .716], [-.054, .864],
      ];
      b.polygon(this.gloss, emblem, (x, y) => front(x, y, .010), {
        corner: .05, border: this.chrome, radius: .0052, ringSteps: 1,
      });
      for (let i = 0; i < 3; i++) {
        const mid = .714 + i * .076;
        for (const dx of sides) for (const dy of sides) {
          b.line(this.chrome, 2, .0032, t => front(dx * .048 * t, mid + dy * .060 * (1 - t), .017));
        }
      }
      b.line(this.chrome, 6, .0034, t => front(0, lerp(.646, .934, t), .018));
    }

    for (const s of sides) {
      // 3. 左右双层倒 L 星河大灯（拆成两块纯凸四边形无缝拼接，彻底消除凹角斜三角畸变！）
      // 横臂灯腔（内窄外宽，紧贴顶部镀铬眉下方）
      b.skin(this.gloss, 14, 4, (u, t) => {
        const x = lerp(.565, .898, u);
        const yBot = lerp(.968, .974, u);
        const yTop = lerp(1.036, 1.050, u);
        return front(s * x, lerp(yBot, yTop, t), .011);
      });
      // 竖臂灯腔（沿车头外沿笔直垂落到底部镀铬唇）
      b.skin(this.gloss, 6, 18, (u, t) => {
        const y = lerp(.335, 1.045, t);
        const xIn = lerp(.832, .838, t);
        const xOut = lerp(.886, .902, t);
        return front(s * lerp(xIn, xOut, u), y, .011);
      });
      // 上横眉 LED
      b.line(this.led, 18, .0075, t => front(s * lerp(.578, .886, t), lerp(1.024, 1.038, t), .020));
      // 下横眉平滑折转垂直贯穿竖灯柱（正前与斜前皆从顶到底完整明亮贯通）
      b.polyline(this.led, [
        front(s * .582, .992, .022),
        front(s * .844, 1.004, .022),
        front(s * .856, .982, .022),
        front(s * .844, .342, .024),
      ], .0088);
      // 竖灯柱内侧伴生星河水晶镀铬点阵光带
      b.line(this.chrome, 22, .0048, t => front(s * lerp(.830, .838, t), lerp(.352, .945, t), .020));
      if (!b.reduced) {
        for (let k = 0; k < 10; k++) {
          const ly = lerp(.37, .91, k / 9);
          b.box(this.led, front(s * lerp(.832, .839, k / 9), ly, .024), v(.008, .013, .006), .002);
        }
      }

      // 机盖优雅分缝
      b.line(this.seam, 24, .0022, t => this.top(s * lerp(.58, .74, t), lerp(-2.66, -1.73, t), .002));

      // 4. 车尾左右竖向星河尾灯（单一连续包裹拐角曲面，正面饱满端正、侧面平滑贴合，彻底消灭分裂红丝带！）
      const tailWrap = (u: number, t: number, out = .008) => {
        const y = lerp(.775, 1.258, t);
        const sw = this.sideWidth(y, this.l);
        if (u <= .76) {
          // 车尾正面区域：x 从 .768 到 sw - .008
          const k = u / .76;
          return rear(s * lerp(.768, sw - .008, k), y, out);
        }
        // 顺着车尾拐角向车身侧面平滑延展 5.5 cm
        const k = (u - .76) / .24;
        const z = lerp(this.l, this.l - .062, k);
        return this.side(s, y, z, out * .85);
      };
      b.skin(this.gloss, 16, 16, (u, t) => tailWrap(u, t, .006));
      b.skin(this.red, 16, 16, (u, t) => {
        const uu = lerp(.05, .94, u);
        const tt = lerp(.022, .978, t);
        return tailWrap(uu, tt, .011);
      });
      // 尾灯正面双竖主光柱 + 精致横向光桥（与红水晶腔严密对齐）
      for (const uu of [.24, .56]) {
        b.line(this.tail, 24, .0070, t => tailWrap(uu, lerp(.045, .955, t), .017));
      }
      b.line(this.tail, 12, .0064, u => tailWrap(lerp(.07, .74, u), .735, .018));

      // 尾门干净分缝
      b.line(this.seam, 24, .0022, u => rear(s * .760, lerp(.555, 1.23, u), .0025));
      b.line(this.seam, 18, .0022, u => rear(s * .760 * u, .535 + .022 * u ** 10, .0025));

      // 前后悬底部连贯纤细镀铬侧裙（与中段高度 y = 0.272~0.302 严格平齐！）
      b.skin(this.chrome, 26, 3, (u, t) =>
        this.side(s, lerp(.272, .302, t), lerp(2.16, 2.742, u), .006 + .007 * Math.sin(Math.PI * t)),
      );
      b.skin(this.chrome, 22, 3, (u, t) =>
        this.side(s, lerp(.272, .302, t), lerp(-2.735, -2.33, u), .006 + .007 * Math.sin(Math.PI * t)),
      );

      // 车尾底部左右细长红色反光条与倒车灯（干练紧贴底镀铬饰条上方）
      this.panel(1, this.backup, .348, .015, .068, .068, .017, .65 * s);
      this.panel(1, this.red, .324, .022, .152, .140, .019, .645 * s);
      this.panel(1, this.tail, .326, .006, .132, .126, .023, .645 * s);
    }

    // 5. 贯穿后尾门拉丝金属银饰板（平整融入香槟色窗台与深炭灰尾门之间）
    this.panel(1, this.accent, 1.215, .072, .765, .762, .012);
    this.panel(1, this.brushedSilver, 1.135, .098, .762, .764, .018);
    b.line(this.chrome, 44, .0050, t => rear(.760 * (2 * t - 1), 1.186, .023));
    b.line(this.seam, 44, .0030, t => rear(.758 * (2 * t - 1), 1.084, .019));

    // 后杠底部一条干练水平贯穿高亮镀铬条（无缝延展到两侧底角）
    b.skin(this.chrome, 56, 3, (u, t) => rear(.912 * (2 * u - 1), lerp(.274, .302, t), .014 + .004 * Math.sin(Math.PI * t)));

    // 6. 与车顶无缝衔接的一体化流线小扰流唇（严格对齐 D 柱顶宽，左右封闭零缝隙！）
    b.skin(this.accent, 34, 8, (u, t) => {
      const f = u * 2 - 1;
      const z = lerp(2.38, 2.605, t) - .026 * f * f;
      const e = this.cabinSide(1, Math.min(2.55, z), 1);
      const x = f * (e.x - .004);
      const baseTop = this.cabinTop(f, Math.min(2.55, z)).y;
      const y = baseTop - .020 * t * t;
      return v(x, y, z);
    });
    // 扰流唇下底薄亮黑饰面 + 细长嵌入式高位刹车灯
    b.skin(this.gloss, 30, 3, (u, t) => {
      const f = u * 2 - 1;
      const z = lerp(2.51, 2.60, t) - .026 * f * f;
      const e = this.cabinSide(1, 2.52, 1);
      const x = f * (e.x - .008);
      const baseTop = this.cabinTop(f, 2.52).y;
      return v(x, baseTop - .038 + .016 * t, z);
    });
    // 左右两侧端面封口，确保任何视角无空隙
    for (const s of sides) {
      b.skin(this.accent, 6, 2, (u, t) => {
        const z = lerp(2.44, 2.58, u);
        const e = this.cabinSide(1, Math.min(2.55, z), 1);
        const topY = this.cabinTop(s, Math.min(2.55, z)).y - .018 * u * u;
        return v(s * (e.x - .004), lerp(topY - .030, topY, t), z);
      });
    }
    b.line(this.tail, 24, .0062, u => {
      const f = (u * 2 - 1) * .46;
      const z = 2.60 - .026 * f * f;
      const baseTop = this.cabinTop(f, 2.52).y;
      return v(f * .76, baseTop - .028, z + .004);
    });
  }

  private badges() {
    const { mpv } = this;
    if (import.meta.env.MODE === 'toy') {
      const plate = badge(mpv ? 'CHALLENGE' : 'GT', '#e9f2f6', {
        background: '#111419', border: '#c4cdd688', width: 768, height: 168,
        fontSize: 76, weight: 600, letterSpacing: 4, radius: 10,
      });
      for (const sign of sides) {
        const y = mpv ? (sign === 1 ? .912 : .445) : (sign === 1 ? .362 : .422);
        const out = mpv ? .018 : sign > 0 ? .034 : .018;
        this.panel(sign, plate, y, .148, .258, .258, out);
      }
      return;
    }
    // 尾部主字标：SU7 使用小写宽字距几何 `xiaomi`；V800 使用纤细清晰 `MAEXTRO`
    const mark = mpv
      ? badge('MAEXTRO', '#ffffff', { width: 820, height: 140, fontSize: 68, weight: 600, letterSpacing: 34, metalness: .25, roughness: .22 })
      : badge('xiaomi', '#f5f8fa', { width: 768, height: 140, fontSize: 70, weight: 500, letterSpacing: 48, metalness: .35, roughness: .22 });
    this.panel(1, mark, mpv ? 1.135 : .952, mpv ? .078 : .066, mpv ? .42 : .31, mpv ? .42 : .31, mpv ? .024 : .007);

    if (mpv) {
      this.panel(1, badge('尊界', '#eef3f7', { width: 400, height: 140, fontSize: 80, weight: 600, letterSpacing: 16 }), .655, .072, .135, .135, .008, -.605);
      this.panel(1, badge('V800', '#eef3f7', { width: 400, height: 140, fontSize: 76, weight: 600, letterSpacing: 8 }), .655, .072, .138, .138, .008, .605);
    }

    for (const sign of sides) {
      const y = mpv ? (sign === 1 ? .912 : .445) : (sign === 1 ? .362 : .422);
      const out = mpv ? .018 : sign > 0 ? .034 : .018;
      const plate = mpv
        ? badge(sign === 1 ? 'V800' : 'MAEXTRO V800', '#f4f7fa', {
          background: '#111419', border: '#c4cdd688', width: 768, height: 168,
          fontSize: sign === 1 ? 82 : 68, weight: 500, letterSpacing: sign === 1 ? 8 : 3, radius: 10,
        })
        : badge('xiaomi SU7', '#131921', {
          background: '#e9ecee', border: '#8a959e88', width: 768, height: 168,
          fontSize: 78, weight: 600, letterSpacing: 2, radius: 10,
        });
      // 车牌保持平面，底座四条侧边与弧形保险杠无缝连接。
      const halfW = mpv ? (sign === 1 ? .245 : .268) : .258;
      const halfH = .074;
      const depth = this.end(sign, 0, y, out).z;
      const mount = (u: number, t: number, f: number) => {
        const p = this.end(sign, (2 * u - 1) * (halfW + .012), y + (halfH * 2 + .018) * (t - .5));
        p.z = lerp(p.z, depth, f);
        return p;
      };
      for (const edge of [0, 1]) {
        this.parts.skin(this.seam, 14, 1, (u, t) => mount(u, edge, t));
        this.parts.skin(this.seam, 8, 1, (u, t) => mount(edge, u, t));
      }
      this.parts.skin(this.seam, 1, 1, (u, t) => mount(u, t, 1));
      this.parts.skin(plate, 1, 1, (u, t) => v(sign * (2 * u - 1) * halfW, y + halfH * 2 * (t - .5), depth + sign * .003));
    }

    if (!mpv) {
      // SU7 机盖前沿精致几何 mi 车标
      const logo = miBadge();
      this.parts.skin(logo, 6, 6, (u, t) => this.top((.5 - u) * .076, -2.475 + .074 * t, .006));
    }
  }
}

/** 平路上的底盘高度，展台与驾驶共用。射线悬架的静态压缩量约 7.3 cm。 */
export const rideHeight = (spec: VehicleSpec) =>
  spec.wheelRadius + spec.chassisSize.height * .22 + spec.suspensionRestLength - .073;

/** 轮心在底盘坐标系中运动，车身按静态悬挂高度安装。 */
export class PlayerBody {
  readonly root = new THREE.Group();
  private readonly wheels: AlloyWheels;
  private tail!: THREE.MeshStandardMaterial;
  private backup!: THREE.MeshStandardMaterial;
  private readonly spoiler?: THREE.Group;

  constructor(spec: VehicleSpec, damage: BodyDamage, readonly reduced: boolean) {
    const shell = new THREE.Group();
    shell.position.y = .006 - rideHeight(spec);
    new Body(spec, reduced).parts.build(shell);
    this.root.add(shell);
    damage.bind(shell, this.root);
    shell.traverse(mesh => {
      if (!(mesh instanceof THREE.Mesh)) return;
      if (mesh.name === 'Tail') this.tail = mesh.material;
      if (mesh.name === 'Backup') this.backup = mesh.material;
    });
    this.wheels = new AlloyWheels(this.root, spec, reduced);
    if (spec.id === 'su7') {
      // 原厂流线弧形电动升降尾翼（无夸张端板，适度加宽加厚并加大升程与双色剪影，高速升起清晰醒目）
      const spoiler = this.spoiler = new THREE.Group();
      const blade = new Coachwork(reduced);
      const wingPaint = clearcoatFinish(bayBlue, .40, .27, 1.0, .05);
      wingPaint.envMapIntensity = 1.38;
      const wingTrim = clearcoatFinish(0x11161e, .55, .20, .90, .08);

      const wingPoint = (u: number, t: number, upper: boolean) => {
        const s = u * 2 - 1;
        const halfSpan = .725; // 1.45 m，紧贴原厂鸭尾双肩宽度
        const x = s * halfSpan;
        const sweep = .048 * s * s;  // 两端随车尾弧线自然微后掠
        const droop = -.016 * s * s; // 两端贴合溜背微微下扣
        const chord = lerp(.188, .132, Math.abs(s) ** 1.55);
        const z = (t - .48) * chord + sweep;
        // 饱满流线翼型：上表面海湾蓝、下表面深亮黑形成清晰分层对比
        const thickness = Math.sin(Math.pow(t, .60) * Math.PI) * .023 * (1 - .22 * Math.abs(s));
        const camber = .012 * Math.sin(t * Math.PI) + .008 * t * t;
        const y = droop + camber + (upper ? thickness : -thickness * .82);
        return v(x, y, z);
      };
      blade.skin(wingPaint, 30, 8, (u, t) => wingPoint(u, t, true));
      blade.skin(wingTrim, 30, 6, (u, t) => wingPoint(u, t, false));
      // 前后缘极细亮黑收边，让翼片在高速追尾视角下轮廓更清晰
      blade.line(wingTrim, 30, .0045, u => wingPoint(u, 1, true).add(v(0, -.002, .002)));
      for (const side of sides) {
        // 纤细稳健的斜置亮黑金属双液压连杆（下端深埋车尾盖，升到最高也不悬空）
        blade.box(wingTrim, v(side * .41, -.112, -.008), v(.028, .215, .062), .009, new THREE.Euler(.16, 0, -side * .07));
      }
      blade.build(spoiler);
      shell.add(spoiler);
    }
  }

  update(prev: VehiclePose, curr: VehiclePose, alpha: number) {
    this.wheels.update(prev.wheels, curr.wheels, alpha);
    this.tail.emissiveIntensity = curr.braking ? 3.4 : .65;
    this.backup.emissiveIntensity = curr.reversing ? 2.6 : 0;
    if (this.spoiler) {
      // 85–125 km/h 平滑明显升起（+18.5 cm 行程，保持原厂优雅线条同时拉开清晰镂空影隙）
      const lift = smoothstep(lerp(prev.speedKmh, curr.speedKmh, alpha), 85, 125);
      this.spoiler.visible = lift > .035;
      this.spoiler.position.set(0, 1.005 + lift * .185, 2.51);
      const airBrake = curr.braking && lift > .35 ? .11 * lift : 0;
      this.spoiler.rotation.x = .08 - lift * .24 - airBrake;
    }
  }
}
