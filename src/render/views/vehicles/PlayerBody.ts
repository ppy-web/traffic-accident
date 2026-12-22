import * as THREE from 'three';
import type { VehiclePose, VehicleSpec } from '../../../core/types';
import type { BodyDamage } from '../../effects/BodyDamage';
import { AlloyWheels } from './AlloyWheel';
import { Coachwork, badge, finish, lerp, profile, smoothstep, v } from './Coachwork';

// 车头朝 −Z，单位米。截面依次为纵向位置、半宽、肩线高度、中轴高度。
const su7 = [
  [-2.5,.887,.59,.663], [-2.46,.902,.668,.724], [-2.31,.938,.758,.815],
  [-2.12,.966,.881,.882], [-1.87,.976,.951,.954], [-1.53,.982,1.007,1.01],
  [-1.084,.956,1.021,1.046], [-.68,.937,1.018,1.046], [.19,.93,1.042,1.075],
  [.88,.965,1.066,1.118], [1.39,.981,1.118,1.142], [1.62,.986,1.126,1.151],
  [1.957,.966,1.088,1.12], [2.304,.929,1.027,1.079], [2.5,.882,.96,1.052],
];
const v800 = [
  [-2.75,.929,1.06,1.107], [-2.64,.973,1.121,1.165], [-2.405,.99,1.159,1.227],
  [-1.961,1.002,1.184,1.294], [-1.67,.994,1.211,1.311], [-1.261,.983,1.248,1.327],
  [.553,.983,1.269,1.337], [1.71,1.001,1.297,1.35], [2.41,.992,1.288,1.334],
  [2.75,.932,1.239,1.268],
];
// 顶棚中线控制风挡倾角、车顶弧度和后窗的收尾位置。
const fastback = [
  [-1.149,1.031], [-.93,1.158], [-.534,1.378], [-.187,1.489],
  [.142,1.53], [.412,1.525], [.759,1.484], [1.15,1.398],
  [1.593,1.258], [1.989,1.109], [2.101,1.069],
];
const vanRoof = [
  [-1.862,1.274], [-1.62,1.483], [-1.189,1.806], [-.937,1.935],
  [-.65,1.991], [.19,2.007], [1.9,1.997], [2.429,1.974],
  [2.554,1.91], [2.694,1.26],
];

const bayBlue = 0x46cfce;
const champagne = 0xe4dcd2;
const graphite = 0x42434a;

const dark = 0x10151c;
const sides = [-1, 1];

/** 由连续截面放样出整车，外饰、灯带和玻璃共用车身曲面坐标。 */
class Body {
  readonly parts: Coachwork;
  private readonly w: (z: number) => number;
  private readonly belt: (z: number) => number;
  private readonly deck: (z: number) => number;
  private readonly roof: (z: number) => number;
  private readonly l: number;
  private readonly mpv: boolean;
  private readonly paint: THREE.MeshStandardMaterial;
  private readonly accent: THREE.MeshStandardMaterial;
  private readonly chrome = finish(0xd0d8e1, .91, .175);
  private readonly gloss = finish(dark, .58, .21);
  private readonly seam = finish(0x0a1019, .12, .53);
  private readonly glass = finish(0x15202b, .33, .125, 'Glass');
  private readonly alloy = finish(0xb7bfc5, .7, .285);
  private readonly red = finish(0x7b050f, .48, .23);
  private readonly tail = finish(0xbb0411, .12, .22, 'Tail');
  private readonly backup = finish(0x9bafbf, .62, .21, 'Backup');
  private readonly led = finish(0xeaf8ff, .12, .19, 'Led');

  constructor(private readonly spec: VehicleSpec, reduced: boolean) {
    this.parts = new Coachwork(reduced);
    this.mpv = spec.id === 'v800';
    const rows = this.mpv ? v800 : su7;
    this.l = spec.chassisSize.length / 2;
    this.w = profile(rows, 1);
    this.belt = profile(rows, 2);
    this.deck = profile(rows, 3);
    this.roof = profile(this.mpv ? vanRoof : fastback, 1);
    this.paint = finish(this.mpv ? graphite : bayBlue, .58, .206, 'Coachwork');
    this.accent = this.mpv ? finish(champagne, .5, .28, 'Coachwork') : this.paint;
    this.paint.envMapIntensity = this.accent.envMapIntensity = 1.53;
    this.glass.transparent = true;
    this.glass.opacity = .745;
    this.glass.forceSinglePass = true;
    this.glass.envMapIntensity = 1.07;
    this.led.emissive.setHex(0xd4f7ff);
    this.tail.emissive.setHex(0xff1017);
    this.backup.emissive.setHex(0xd4f8ff);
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
    const door = 1 - smoothstep(Math.abs(z), .67, 1.49);
    const lower = .067 * (1 - smoothstep(h, .17, .42));
    const sculpt = .039 * door * Math.exp(-(((h - .49) * 6) ** 2));
    const shoulder = (.052 + .031 * (1 - door)) * smoothstep(h, .807, 1.016);
    const arc = Math.hypot(Math.abs(z - (this.spec.axleCenterZ ?? 0)) - this.spec.wheelBaseHalf, y - this.spec.wheelRadius);
    const flare = .014 * (1 - smoothstep(arc, this.spec.wheelRadius + .048, this.spec.wheelRadius + .11));
    return this.w(z) + flare - lower - sculpt - shoulder;
  }

  private arch(z: number): number {
    const d = Math.abs(Math.abs(z - (this.spec.axleCenterZ ?? 0)) - this.spec.wheelBaseHalf);
    const r = this.spec.wheelRadius + .046;
    if (d > r) return lerp(this.spec.wheelRadius, this.mpv ? .222 : .174, smoothstep(d, r, r + .025));
    return this.spec.wheelRadius + Math.sqrt(r * r - d * d);
  }

  // 保险杠收角与底缘倒角仅影响悬伸末段，轮拱和轮心始终同轴。
  private point(x: number, y: number, z: number): THREE.Vector3 {
    const a = Math.abs(z);
    const wrap = Math.pow(Math.abs(x / this.w(z)), 3.25) * (this.mpv ? .212 : .30);
    const lip = .075 * (1 - smoothstep(y, .177, .36)) + .069 * smoothstep(y, this.belt(z) - .143, this.belt(z));
    const recess = z > 0
      ? (this.mpv
        ? .044 * (1 - smoothstep(Math.abs(x), .311, .663)) * smoothstep(y, .777, .861) * (1 - smoothstep(y,.989,1.084))
        : .068 * Math.exp(-(((y - .917) / .078) ** 2)) + .046 * (1 - smoothstep(y, .429, .592)))
      : .049 * (1 - smoothstep(y, .373, .532));
    return v(x, y, z - Math.sign(z) * (wrap + lip + recess) * smoothstep(a, this.l - .68, this.l));
  }

  private side(sign: number, y: number, z: number, out = 0) {
    return this.point(sign * (this.sideWidth(y, z) + out), y, z);
  }

  private top(x: number, z: number, out = 0) {
    const y = this.belt(z);
    const f = Math.abs(x) / this.sideWidth(y, z);
    const ridge = (this.mpv ? .01 : .052) * Math.exp(-(((f - .743) * 8) ** 2))
      * smoothstep(-z, 1.1, 1.58) * (1 - smoothstep(-z, 2.16, 2.47)) * (1 - f ** 6);
    const p = this.point(x, lerp(this.deck(z), y, f ** 2.68) + ridge, z);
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
    const height = (z: number) => mpv ? this.belt(z) - (.094 + .022 * smoothstep(z, -1.7, 1)) : this.belt(z);
    for (const sign of sides) {
      b.skin(this.paint, 192, 22, (u, t) => {
        const z = zOf(u);
        return this.side(sign, lerp(this.arch(z), height(z), t), z);
      });
      if (mpv) {
        b.skin(this.accent, 120, 5, (u, t) => {
          const z = zOf(u);
          return this.side(sign, lerp(height(z), this.belt(z), t), z);
        });
        b.line(this.chrome, 56, .005, u => this.side(sign, height(zOf(u)), zOf(u), .002));
      }
      const z = sign * l;
      const bottom = mpv ? .222 : .174;
      b.skin(this.paint, 54, 40, (u, t) => {
        const y = lerp(bottom, height(z), t);
        return this.end(sign, (2 * u - 1) * this.sideWidth(y, z), y);
      });
      b.skin(this.accent, 54, 7, (u, t) => {
        const x = (2 * u - 1) * this.sideWidth(this.belt(z), z);
        const y = lerp(height(z), this.top(x, z).y, t);
        return this.end(sign, (2 * u - 1) * this.sideWidth(Math.min(y,this.belt(z)), z), y);
      });
      for (const axle of sides) {
        const center = (this.spec.axleCenterZ ?? 0) + axle * this.spec.wheelBaseHalf;
        const cut = (u: number) => center + (u * 2 - 1) * (this.spec.wheelRadius + .074);
        b.skin(this.seam, 72, 2, (u, t) => {
          const p = cut(u);
          return this.side(sign, this.arch(p) + .002, p, -.246 * t - .004);
        });
        b.line(this.paint, 60, .012, u => this.side(sign, this.arch(cut(u)) + .005, cut(u), .003));
        // 轮拱内衬遮住底盘，侧面可见钣金折边。
        const radius = this.spec.wheelRadius;
        b.skin(this.seam, 40, 2, (u, t) => {
          const a = u * Math.PI, r = radius + .033;
          return v(sign * (.657 + .292 * t), radius + r * Math.sin(a), center + r * Math.cos(a));
        });
        // 封住拱内侧及两端。轮胎随悬挂下沉或转到极限时仍能看到深色轮舱。
        b.skin(this.seam, 44, 1, (u,t) => {
          const a = Math.PI * u, r = radius + .077;
          return v(sign * .657, lerp(mpv ? .233 : .18, radius + r * Math.sin(a), t), center + r * Math.cos(a));
        });
      }
    }
    // 机盖和后备厢之间留出座舱开口，透过玻璃顶可以看到座椅与中控台。
    for (const [from,to] of [[-l, this.windshield], [this.hatch, l]] as const) {
      b.skin(this.accent, 52, 28, (u,t) => {
        const z = lerp(from, to, t) + this.glassCurve(2 * u - 1, from < 0) * (from < 0 ? t : 1 - t);
        return this.top((u * 2 - 1) * this.sideWidth(this.belt(z), z), z);
      });
    }
    b.box(this.seam, v(0,mpv ? .266 : .208,0), v(1.50,.092,2 * l - .42), .038);
  }

  private get windshield() { return this.mpv ? -1.86 : -1.125; }
  private get hatch() { return this.mpv ? 2.696 : 2.063; }

  private glassCurve(u: number, front: boolean): number {
    const depth = front ? (this.mpv ? -.151 : -.14) : (this.mpv ? .013 : .071);
    return depth * Math.max(0, 1 - Math.abs(u / .97) ** 2.85);
  }

  private cabinSide(sign: number, z: number, t: number, out = 0) {
    const edge = this.sideWidth(this.belt(z), z) - .018;
    const sill = this.top(edge, z).y;
    const h = Math.max(.001, this.roof(z) - sill);
    const rise = smoothstep(h, 0, .25);
    const crown = (this.mpv ? .066 : .079) * rise;
    const width = edge - h * (this.mpv ? .181 : .374) * t + Math.sin(Math.PI * t) * rise * .02;
    return this.point(sign * (width + out), lerp(sill, this.roof(z) - crown, t), z);
  }

  private cabinTop(u: number, z: number, out = 0) {
    const e = this.cabinSide(1, z, 1);
    const height = (s: number, y: number) => lerp(this.roof(s), y, Math.abs(u) ** 2.8);
    const p = this.point(u * e.x, height(z, e.y) + out, z);
    // 风挡两端随车身收圆，弧形下沿与机盖、行李厢盖接合。
    const front = z < 0, edge = front ? this.windshield : this.hatch;
    const w = 1 - smoothstep(Math.abs(z - edge), 0, front ? .75 : (this.mpv ? .13 : .45));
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
    const front = mpv ? -.99 : -.226, rear = mpv ? 2.532 : 1.328;
    const roofPanel = (from: number, to: number, mat: THREE.Material, inset = 1, out = 0) =>
      b.skin(mat, 28, 30, (u, t) => this.cabinTop(inset * (2 * u - 1), lerp(from, to, t), out));
    roofPanel(a, front, this.glass);
    roofPanel(rear, d, this.glass);
    roofPanel(front, rear, mpv ? this.accent : this.glass);
    if (mpv) {
      // 香槟色长顶板与两段顶盖接缝。
      for (const sign of sides) {
        b.line(this.seam, 40, .003, t => this.cabinTop(sign * .705, lerp(-.682, 2.081, t), .004));
        b.line(this.accent, 60, .016, t => this.cabinTop(sign * .915, lerp(-.755, 2.392, t), .015));
      }
      for (const z of [-.682, 1.455, 2.081]) {
        b.line(this.seam, 24, .003, u => this.cabinTop((2 * u - 1) * .705, z, .004));
      }
      b.box(this.accent, v(0,1.983,-.92), v(.282,.144,.269), .058);
      b.box(this.gloss, v(0,1.996,-1.03), v(.221,.113,.121), .04);
    } else {
      for (let i = 0; i < 10; i++) {
        b.line(this.gloss, 20, .0018, u => this.cabinTop((2 * u - 1) * .803, 1.44 + .054 * i, .005));
      }
    }
    for (const z of [front, rear]) b.line(this.gloss, 30, .006, u => this.cabinTop(.927 * (2 * u - 1), z, .002));
    for (const z of [a,d]) b.line(this.gloss, 46, .012, u => this.cabinTop(2*u-1, z));
    for (const sign of sides) {
      const window = (z: number, t: number, out = 0) => this.cabinSide(sign, z, t, out);
      b.skin(this.accent, 84, 2, (u, t) => {
        const z = zOf(u);
        return this.top(sign * (this.sideWidth(this.belt(z), z) - .026 * t), z);
      });
      b.skin(this.glass, 116, 10, (u, t) => window(zOf(u), t));
      const frame = mpv ? this.chrome : this.gloss;
      b.skin(this.accent, 84, 5, (u, t) => this.cabinTop(sign * lerp(mpv ? .907 : .943, 1, t), zOf(u), .006));
      b.skin(this.accent, 84, 3, (u, t) => window(zOf(u), lerp(.905, 1, t), .009));
      b.line(this.accent, 90, .017, u => window(zOf(u), 1, .006));
      const pillar = (bottom: number, top: number, width: number) => {
        b.skin(this.gloss, 4, 14, (u, t) => window(lerp(bottom, top, t) + (u - .5) * width, t, .006));
      };
      pillar(mpv ? -.18 : .219, mpv ? -.135 : .35, mpv ? .21 : .143);
      pillar(mpv ? 1.186 : 1.203, mpv ? 1.153 : 1.144, mpv ? .134 : .081);
      if (mpv) pillar(-1.235,-1.081,.042);

      // 后侧窗压圆收尾，宽 D 柱或溜背 C 柱连接后风挡。
      const back = (t: number) => mpv
        ? 2.313 - .115 * t - .075 * (2 * t - 1) ** 8
        : 1.502 - .159 * t - .065 * (2 * t - 1) ** 4;
      b.skin(this.accent, 34, 18, (u, t) => window(lerp(back(t), d, u), t, .013));
      b.line(frame, 68, .011, u => window(lerp(a, back(0), u), .006, .011));
      b.line(frame, 58, .01, u => window(lerp(a + .066, back(.91), u), .91, .016));
      b.line(frame, 26, mpv ? .024 : .012, t => window(back(t * .91), t * .91, .015));
      b.line(this.gloss, 35, .012, u => this.cabinTop(.916 * sign, lerp(a, front, u), .008));
      b.line(this.gloss, 30, .009, u => this.cabinTop(.924 * sign, lerp(rear, d, u), .007));
    }
    this.interior(a, d);
  }

  // 透过前后挡与全景玻璃可见的仪表台、独立头枕和后排靠背。
  private interior(a: number, d: number) {
    const b = this.parts;
    const liner = finish(0x10151a, .05, .85, 'Interior');
    const fabric = finish(this.mpv ? 0x514d48 : 0x293238, .04, .67, 'Seat');
    const base = this.mpv ? 1.334 : 1.079;
    b.skin(liner, 32, 50, (u,t) => {
      const f = 2 * u - 1, z = lerp(a + this.glassCurve(f,true), d + this.glassCurve(f,false), t);
      const p = this.top(f * (this.sideWidth(this.belt(z),z) - .023), z);
      const opening = smoothstep(z, a + .08, a + .45) * (1 - smoothstep(z, d - .67, d - .2));
      p.y -= .49 * opening * (1 - smoothstep(Math.abs(f), .765, 1));
      return p;
    });
    const frontSeat = this.mpv ? -.436 : .033;
    for (const side of sides) {
      const x = .405 * side;
      for (const z of [frontSeat, this.mpv ? 1.794 : 1.047]) {
        const tilt = new THREE.Euler(.192, 0, 0);
        b.box(fabric, v(x, base - .146, z), v(.473, .582, .166), .079, tilt);
        b.box(fabric, v(x, base + (this.mpv ? .25 : .197), z + .046), v(.242, .174, .129), .049);
        b.box(fabric, v(x, base - .379, z - .244), v(.475, .115, .479), .051);
        if (!b.reduced) {
          for (const edge of sides) {
            b.box(fabric, v(x + edge * .181, base - .124, z - .082), v(.101,.431,.092),.043,tilt);
          }
          b.box(liner, v(x,base+.129,z+.036), v(.107,.127,.049), .019);
        }
      }
    }
    const z = this.mpv ? -1.131 : -.612;
    b.box(liner, v(0, base - .052, z - .104), v(1.468, .182, .412), .081);
    b.box(liner, v(0, base - .263, z + .549), v(.258, .212, .907), .038);
    b.box(this.gloss, v(0, base + .031, z + .087), v(.319, .16, .021), .01, new THREE.Euler(-.26,0,0));
    b.add(this.gloss, new THREE.TorusGeometry(.135,.016,6,24).rotateX(-.28).translate(-.405,base+.038,z+.165));
    const mirrorZ = z + .206, mirrorY = this.roof(mirrorZ) - .126;
    b.box(this.gloss, v(0,mirrorY,mirrorZ), v(.236,.066,.035), .016);
    b.box(this.gloss, v(0,mirrorY+.069,mirrorZ-.009), v(.031,.107,.036), .009);
    b.box(this.alloy, v(0,mirrorY,mirrorZ+.017), v(.217,.055,.003), .001);
  }

  private doors() {
    const { parts: b, mpv } = this;
    const breaks = mpv ? [-1.456, -.182, 1.182] : [-.942, .236, 1.294];
    const base = mpv ? .306 : .285;
    const sill = this.spec.wheelBaseHalf - this.spec.wheelRadius - .045;
    const offset = this.spec.axleCenterZ ?? 0;
    for (const sign of sides) {
      for (const seam of breaks) {
        b.line(this.seam, 34, .0032, t => {
          const z = mpv ? seam + (seam < -1 ? .064 : .01) * (1 - t) ** 2
            : seam > 1 ? seam - .414 * (1 - smoothstep(t, 0, .89)) + .069 * Math.sin(t * Math.PI)
            : seam - .011 * Math.sin(t * Math.PI) + .021 * (1 - t);
          const bottom = Math.max(this.arch(z), base);
          return this.side(sign, lerp(bottom, this.belt(z), t), z, .002);
        });
      }
      b.line(this.seam, 42, .004, t => this.side(sign, base, offset + lerp(-sill, sill, t), .006));
      b.skin(mpv ? this.chrome : this.gloss, 36, 4, (u, t) => {
        const z = offset + lerp(-sill, sill, u);
        const y = lerp(mpv ? .281 : .179, mpv ? .32 : .266, t);
        return this.side(sign, y, z, .012 + .02 * Math.sin(Math.PI * t));
      });
      // 两款车采用不同位置的齐平拉手。MPV 的滑门拉手紧邻前门。
      for (const z of mpv ? [-.389, .015] : [.035, 1.052]) {
        const y = this.belt(z) - (mpv ? .175 : .132);
        const angle = new THREE.Euler(0, sign * (z > 1 ? .058 : 0), -.042 * sign);
        const width = mpv ? .276 : .218;
        b.box(this.gloss, this.side(sign, y, z, .004), v(.019, .055, width), .009, angle);
        b.box(mpv ? this.chrome : this.paint, this.side(sign, y + .005, z, .014), v(.026, .039, width - .012), .012, angle);
      }
      if (sign === 1 || mpv) {
        const width = mpv ? .145 : .105, height = mpv ? .086 : .068;
        b.line(this.seam, 48, .0035, t => {
          const a = Math.PI * 2 * t;
          const rounded = (x: number) => Math.sign(x) * Math.abs(x) ** .44;
          return this.side(sign, (mpv ? 1.064 : .965) + height * rounded(Math.sin(a)),
            (mpv ? 2.009 : 1.918) + width * rounded(Math.cos(a)), .002);
        });
      }
      if (!mpv) {
        b.skin(this.gloss, 14, 4, (u,t) =>
          this.side(sign, .785 + t * .063 + .032 * (1-u) ** 2, lerp(-1.206 + .06 * (1 - t), -.946, u), .008));
        b.line(this.seam, 16, .004, u => this.side(sign, .831, lerp(-1.177, -.964, u), .012));
        b.line(this.seam, 14, .008, u => this.side(sign, lerp(.585, .811, u), -.952, .003));
      }
      const z = mpv ? -1.211 : -.795;
      const y = this.belt(z) + (mpv ? .078 : .07);
      const housing = (mat: THREE.Material, w: number, h: number, d: number, dy: number, dz: number) => {
        const geo = new THREE.SphereGeometry(1, 22, 12).scale(w, h, d).rotateY(.18 * sign);
        b.add(mat, geo.translate(sign * 1.042, y + dy, z + dz));
      };
      b.tube(this.gloss, [this.side(sign, y - .124, z - .076, -.039),
        v(sign * .974, y - .074, z), v(sign * 1.041, y, z)], .043);
      housing(this.gloss,.145,.077,.092,0,0);
      housing(this.accent,.142,.066,.089,.018,-.008);
      housing(this.alloy,.12,.054,.018,.004,.077);
      b.line(this.led, 14, .004, u => v(sign * (1.025 + .133 * u), y - .012, z - .086 + .026 * u ** 2));
    }
  }

  private panel(sign: number, mat: THREE.Material, y: number, height: number,
    lower: number, upper: number, out: number, center = 0) {
    const nx = Math.max(4, Math.ceil(42 * Math.max(lower, upper)));
    const ny = height > .14 ? 12 : 4;
    const at = (u: number, t: number, depth = out) => {
      const width = lerp(lower, upper, t) - .009 * (2 * t - 1) ** 6;
      return this.end(sign, center + width * (2 * u - 1), y + (t - .5) * height, depth);
    };
    this.parts.skin(mat, nx, ny, at);
    if (height > .09 && out > .008 && !('map' in mat && mat.map)) {
      for (const edge of [0,1]) {
        this.parts.skin(mat, nx, 1, (u, t) => at(u, edge, out*t));
        this.parts.skin(mat, ny, 1, (u, t) => at(edge, u, out*t));
      }
    }
  }

  /** 在保险杠或机盖上绘制封闭的曲面灯壳与饰板，层间距离随车身弧度保持一致。 */
  private inset(mat: THREE.Material, profile: number[][],
    project: (x: number, y: number) => THREE.Vector3, border?: THREE.Material, radius = .006) {
    const points = profile.map(([x,y]) => v(x!,y!,0));
    const ring = new THREE.CatmullRomCurve3(points, true);
    const center = points.reduce((sum,p) => sum.add(p), v(0,0,0)).multiplyScalar(1 / points.length);
    const steps = points.length * 6;
    this.parts.skin(mat, steps, 6, (u,t) => {
      const p = ring.getPoint(u).lerp(center, (1 - t) ** 1.45);
      return project(p.x,p.y);
    });
    if (border) this.parts.tube(border, ring.getPoints(steps).slice(0,-1).map(p => project(p.x,p.y)), radius, true, steps);
  }

  private sportDetails() {
    const { parts: b } = this;
    const front = (x: number,y: number,d = .016) => this.end(-1,x,y,d);
    const rear = (x: number,y: number,d = .016) => this.end(1,x,y,d);
    const intake = [[-.699,.223],[-.648,.298],[-.532,.386],[-.341,.405],[0,.408],
      [.341,.405],[.532,.386],[.648,.298],[.699,.223],[.639,.202],[-.639,.202]];
    this.inset(this.seam, intake, front, this.gloss, .021);
    for (const y of [.268,.329]) b.line(this.gloss, 28, .011, u => front(.531 * (2 * u - 1),y,.029));
    for (let i=-2;i<=2;i++) b.line(this.gloss, 6, .007, t => front(.142 * i, .221 + .174 * t, .027));
    for (const s of sides) {
      const scoop = [[.38,.235],[.385,.341],[.502,.368],[.624,.281],[.629,.235],[.5,.225]];
      this.inset(this.gloss, scoop, (x,y) => front(s*x,y,.042), this.paint, .009);
      // 水滴式前照灯。外廓沿翼子板延伸，斜置灯眉分隔上下两排透镜。
      const project = (x: number,z: number,d = .011) => this.top(s*x,z,d);
      const lens = [[.536,-2.478],[.634,-2.352],[.751,-2.18],[.834,-2.121],[.866,-2.197],
        [.864,-2.345],[.829,-2.452],[.72,-2.493],[.592,-2.497]];
      this.inset(this.gloss, lens, project, this.seam, .009);
      b.tube(this.led, [[.552,-2.478],[.635,-2.442],[.745,-2.392],[.842,-2.335]]
        .map(([x,z]) => project(x!,z!,.022)), .012);
      for (const [x,z] of [[.782,-2.243],[.738,-2.294],[.801,-2.407],[.744,-2.441]] as const) {
        b.skin(this.alloy, 6, 4, (u,t) => project(x+.045*(u-.5), z+.043*(t-.5), .021));
        b.line(this.led, 6, .008, u => project(x+.023*(u-.5),z,.027));
      }
      b.line(this.seam, 42, .003, u => project(lerp(.419,.769,Math.sqrt(u)),lerp(-2.347,-1.088,u),.004));
      b.line(this.seam, 14, .003, u => project(.419 * u,-2.347 + .007 * (1-u),.004));
      this.inset(this.gloss, [[.735,.519],[.843,.533],[.835,.441],[.784,.312],[.762,.308],[.735,.426]],
        (x,y) => front(s*x,y,.014), this.seam,.009);
      b.line(this.seam, 12, .006, u => front(s * (.75 + .019 * u),.492 - .17 * u,.022));
      // 车尾侧通风口和保险杠下方反光片。
      this.inset(this.seam, [[.837,.742],[.865,.689],[.849,.543],[.829,.489],[.795,.646]],
        (x,y) => rear(s*x,y,.016), this.gloss, .007);
      b.line(this.seam, 25, .0032, t => rear(s*(.573 + .066*t),.675 + .356*t,.003));
      b.line(this.seam, 24, .0032, u => rear(s * .573 * u,.65 + .025*u**8,.003));
      b.line(this.seam, 29, .0032, u => this.top(s*lerp(.642,.566,u),lerp(2.5,1.989,u),.003));
    }
    b.line(this.gloss, 68, .024, t => front(lerp(-.82,.82,t), .179, .009));
    // 横贯式细灯环。黑色底座两端回卷，中央保留车身色的后备厢盖。
    const tailShape = (a: number, upper: boolean, inset = 0) => {
      const x = .886 * a;
      const wing = smoothstep(Math.abs(a), .531,.674);
      const falloff = Math.sqrt(Math.max(0, 1 - Math.abs(a) ** 12));
      const y = .874 + .025 * wing + (upper ? 1 : -1) * (.037 + .017 * wing - inset) * falloff;
      return rear(x,y,.013);
    };
    b.skin(this.gloss, 120, 8, (u,t) => tailShape(2*u-1,false).lerp(tailShape(2*u-1,true),t));
    const contour = (scale: number, height: number, depth: number) => Array.from({length: 144}, (_,i) => {
      const a = i * 2 * Math.PI / 144;
      const k = Math.sin(a), x = Math.cos(a);
      const wing = smoothstep(Math.abs(x), .49,.68);
      const y = .871 + .019 * wing + Math.sign(k) * height * (.013 + .025 * wing) * Math.abs(k) ** .62;
      return rear(x * scale, y, depth);
    });
    b.tube(this.red, contour(.837,1.06,.019),.016,true,144);
    b.tube(this.tail, contour(.831,1,.027),.0074,true,144);
    b.line(this.tail, 54, .005, u => rear(.662 * (2*u-1),.862,.033));
    // 黑色后扩散器和内嵌车牌。
    this.inset(this.gloss, [[-.86,.226],[-.835,.384],[-.722,.498],[-.498,.54],[.498,.54],[.722,.498],
      [.835,.384],[.86,.226],[.576,.168],[-.576,.168]], (x,y) => rear(x,y,.021), this.seam,.014);
    this.panel(1, this.seam, .351, .284, .387, .407, .037);
    for (const s of sides) {
      this.inset(this.seam, [[.409,.241],[.421,.321],[.522,.355],[.703,.329],[.774,.259],[.738,.233]],
        (x,y) => rear(s*x,y,.042), this.gloss,.011);
      b.line(this.red, 23, .011, u => rear(s*(.462 + .263*u), .306 - .018*u**3, .06));
      this.panel(1, this.backup, .267, .019, .089,.088,.052, .581*s);
    }
    b.line(this.gloss, 48, .021, t => rear(lerp(-.776,.776,t), .182, .031));
  }

  private vanDetails() {
    const { parts: b } = this;
    const front = (x: number, y: number, out = .022) => this.end(-1,x,y,out);
    const rear = (x: number, y: number, out = .022) => this.end(1,x,y,out);
    // 封闭式车头。下方横向进气口、镀铬饰条和中间的立体菱形徽记。
    this.panel(-1, this.seam, .336,.094,.879,.879,.018);
    b.line(this.chrome, 52, .016, u => front(.877 * (2*u-1),.302,.035));
    b.line(this.chrome, 52, .025, u => front(.878 * (2*u-1),.254,.011));
    b.line(this.chrome, 58, .029, u => front(.859 * (2*u-1),1.058,.013));
    b.line(this.gloss, 52, .009, u => front(.845 * (2*u-1),1.021,.026));
    const emblem = [[0,.945],[.056,.865],[.056,.716],[0,.639],[-.056,.716],[-.056,.865]] as const;
    for (const [i,[x,y]] of emblem.entries()) {
      const [x2,y2] = emblem[(i+1)%emblem.length]!;
      const edge = (u: number, t: number) => front(lerp(x,x2,u)*t,lerp(.793,lerp(y,y2,u),t),.009 + .004*t);
      b.skin(this.gloss, 2, 2, edge);
      b.line(this.chrome, 3, .006, u => edge(u,1));
    }
    for (let i = 0; i < 3; i++) {
      const mid = .712 + i*.081;
      for (const dx of sides) for (const dy of sides) {
        b.line(this.chrome, 2, .0036, t => front(dx*.049*t,mid+dy*.064*(1-t),.019));
      }
    }
    b.line(this.alloy, 6, .0037, t => front(0,.643+.298*t,.019));
    for (const s of sides) {
      // 双层横眉转折到竖向日行灯，前脸大面积留白。
      this.inset(this.gloss, [[.577,1.05],[.862,1.086],[.926,1.037],[.903,.977],[.879,.512],[.832,.457],
        [.818,.535],[.828,.943],[.582,.971]], (x,y) => front(s*x,y,.015),this.chrome,.006);
      b.line(this.led, 18, .013, t => front(s*(.595+.291*t),1.016+.036*t,.034));
      b.tube(this.led, [[.595,.983],[.789,.998],[.884,1.012],[.85,.952],[.854,.835],[.843,.448]]
        .map(([x,y]) => front(s*x!,y!,.034)), .012, false, 36);
      b.line(this.chrome, 21, .01, t => front(s*.862,.344 + t*.567,.029));
      b.line(this.alloy, 21, .009, t => front(s*(.832+.013*t), .393+t*.554, .037));
      b.line(this.seam, 24, .003, t => this.top(s*(.589+.157*t),-2.67+t*.931,.003));
      this.panel(1,this.gloss,1.043,.511,.081,.071,.009,.84*s);
      this.panel(1,this.red,1.043,.485,.069,.061,.014,.84*s);
      for (const x of [.821, .879]) {
        b.line(this.tail, 30, .009, u => rear(s*(x-.024*smoothstep(u,.76,1)), .817+.451*u, .025));
      }
      b.line(this.tail, 12, .008, t => rear(s*(.773+.128*t), 1.143,.026));
      b.line(this.seam, 24, .004, u => rear(s*.762, .576+.651*u, .004));
      b.line(this.seam, 18, .004, u => rear(s*.762*u, .54+.036*u**10, .004));
      b.line(this.seam, 24, .004, u => rear(s*.764*u, .779, .004));
      b.line(this.chrome, 38, .018, u => this.side(s, .313, 2.169 + u*.568, .004));
      b.line(this.chrome, 28, .016, u => this.side(s, .304, -2.74 + u*.404, .004));
      this.panel(1, this.backup, .342, .022, .077, .076, .029, .681 * s);
      this.panel(1, this.red, .321, .031, .167, .147, .036, .666 * s);
      this.panel(1, this.tail, .326, .008, .148, .136, .044, .666 * s);
    }
    this.panel(1,this.accent,1.215,.166,.76,.758,.025);
    this.panel(1,this.alloy,1.143,.112,.751,.758,.034);
    b.line(this.chrome, 42, .008, t => rear(.747*(2*t-1),1.205,.043));
    b.line(this.chrome, 50, .018, t => rear(.899*(2*t-1),.285,.016));
    b.box(this.accent, v(0,1.94,2.534), v(1.672,.06,.29), .029);
    b.box(this.gloss, v(0,1.916,2.54), v(1.641,.04,.301), .019);
    b.box(this.tail, v(0,1.918,2.694), v(.797,.015,.014), .006);
  }

  private badges() {
    const { mpv } = this;
    const mark = badge(mpv ? 'M A E X T R O' : 'X I A O M I', '#f7f8fa');
    this.panel(1, mark, mpv ? 1.139 : .976, mpv ? .092 : .076, mpv ? .421 : .301, mpv ? .421 : .301, mpv ? .042 : .01);
    if (mpv) {
      this.panel(1, badge('尊 界','#f4f1e9','',512),.671,.077,.122,.122,.009,-.619);
      this.panel(1, badge('V800','#e4edf3','',512),.671,.077,.126,.126,.009,.621);
    }
    for (const sign of sides) {
      const y = mpv ? (sign === 1 ? .925 : .453) : (sign === 1 ? .374 : .464);
      const out = mpv ? .024 : sign > 0 ? .05 : .022;
      const plate = mpv
        ? badge(sign === 1 ? 'V800' : 'MAEXTRO  V800','#f8f9fa','#101216')
        : badge('xiaomi SU7','#121921','#e3e4e5');
      // 车牌保持平面，底座四条侧边与弧形保险杠连接。
      const depth = this.end(sign,0,y,out).z;
      const mount = (u: number, t: number, f: number) => {
        const p = this.end(sign,(2*u-1)*.281, y+.17*(t-.5));
        p.z = lerp(p.z,depth,f);
        return p;
      };
      for (const edge of [0,1]) {
        this.parts.skin(this.seam, 14, 1, (u,t) => mount(u,edge,t));
        this.parts.skin(this.seam, 8, 1, (u,t) => mount(edge,u,t));
      }
      this.parts.skin(this.seam, 1, 1, (u,t) => mount(u,t,1));
      this.parts.skin(plate, 1, 1, (u,t) => v(sign * (2*u-1)*.268, y+.147*(t-.5), depth+sign*.004));
    }
    if (!mpv) {
      const mark = badge('mi', '#0b0d16', '#eaf2f5', 184);
      this.parts.skin(mark, 6, 6, (u, t) => this.top((.5 - u) * .093, -2.302 + .081 * t, .008));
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
      const spoiler = this.spoiler = new THREE.Group();
      const blade = new Coachwork(reduced);
      const trim = finish(0x141c28, .5, .33);
      blade.box(finish(bayBlue, .56, .208), v(0,0,0), v(1.35,.033,.158), .016);
      blade.box(trim, v(0,-.015,.014), v(1.34,.022,.144), .01);
      for (const x of [-.412, .412]) blade.box(trim, v(x,-.083,0), v(.034,.152,.064));
      blade.build(spoiler);
      shell.add(spoiler);
    }
  }

  update(prev: VehiclePose, curr: VehiclePose, alpha: number) {
    this.wheels.update(prev.wheels, curr.wheels, alpha);
    this.tail.emissiveIntensity = curr.braking ? 3.4 : .6;
    this.backup.emissiveIntensity = curr.reversing ? 2.6 : 0;
    if (this.spoiler) {
      const lift = smoothstep(lerp(prev.speedKmh, curr.speedKmh, alpha), 95, 135);
      this.spoiler.visible = lift > .045;
      this.spoiler.position.set(0, 1.05 + lift * .157, 2.297);
      this.spoiler.rotation.x = .085 - lift * .24;
    }
  }
}
