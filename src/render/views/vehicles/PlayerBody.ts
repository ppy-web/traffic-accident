import * as THREE from 'three';
import { SU7_ORIGINAL_SWATCH } from '../../../app/Garage';
import { PLAYER_VEHICLES } from '../../../core/PlayerVehicles';
import type { VehiclePose, VehicleSpec } from '../../../core/types';
import type { BodyDamage } from '../../effects/BodyDamage';
import { dumpTruck, macaronBody } from './UtilityBodies';
import { AlloyWheels } from './AlloyWheel';
import { paintLayers } from './VehicleMaterials';
import { Coachwork, badge, clearcoatFinish, finish, lerp, maextroEmblem, miBadge, profile, smoothstep, v } from './Coachwork';
import type { BodyDetailContext } from './bodyDetailContext';
import { buildSportDetails } from './su7Details';
import { Su7Spoiler } from './Su7Spoiler';
import { buildVanDetails } from './v800Details';
import { bayBlue, champagne, dark, fastback, graphite, sides, su7, v800, vanRoof } from './vehicleProfiles';

/** 由连续截面放样出整车，外饰、灯带和玻璃共用车身曲面坐标。 */
class Body implements BodyDetailContext {
  readonly parts: Coachwork;
  private readonly w: (z: number) => number;
  private readonly belt: (z: number) => number;
  private readonly deck: (z: number) => number;
  private readonly roof: (z: number) => number;
  readonly l: number;
  private readonly mpv: boolean;
  readonly paint: THREE.MeshPhysicalMaterial;
  readonly accent: THREE.MeshPhysicalMaterial;
  readonly chrome = clearcoatFinish(0xd6dce4, .90, .14, .65, .09);
  readonly brushedSilver = clearcoatFinish(0xd4d9df, .78, .24, .38, .15);
  readonly gloss = clearcoatFinish(dark, .45, .18, .9, .08);
  readonly matteBlack = finish(0x14181e, .14, .68);
  readonly seam = finish(0x0b0f16, .10, .58);
  private readonly glass = finish(0x15202b, 0, .085, 'Glass');
  private readonly privacyGlass = finish(0x0d141c, 0, .085, 'Glass');
  readonly alloy = clearcoatFinish(0xc6ced5, .82, .22, .4, .14);
  readonly red = clearcoatFinish(0x7c0610, .38, .18, .9, .08);
  readonly tail = finish(0xc40614, .10, .18, 'Tail');
  readonly backup = finish(0xa8bccb, .58, .20, 'Backup');
  readonly led = finish(0xf0fbff, .10, .16, 'Led');

  constructor(private readonly spec: VehicleSpec, reduced: boolean, private readonly npc = false) {
    this.parts = new Coachwork(reduced, npc ? 0.24 : undefined);
    this.mpv = spec.id === 'v800';
    const rows = this.mpv ? v800 : su7;
    // 程序化备用车与 NPC 沿用原始截面，不随新版 GLB 的碰撞长度缩短。
    this.l = rows[rows.length - 1]![0]!;
    this.w = profile(rows, 1);
    this.belt = profile(rows, 2);
    this.deck = profile(rows, 3);
    this.roof = profile(this.mpv ? vanRoof : fastback, 1);

    this.paint = new THREE.MeshPhysicalMaterial({
      name:'Coachwork', side:THREE.DoubleSide, color:this.mpv ? graphite : npc ? bayBlue : SU7_ORIGINAL_SWATCH,
      ...paintLayers[this.mpv ? 'v800' : 'su7'],
    });
    this.accent = this.mpv ? new THREE.MeshPhysicalMaterial({
      name:'Accent', side:THREE.DoubleSide, color:champagne, ...paintLayers.accent,
    }) : this.paint;
    this.chrome.envMapIntensity = 1.32;
    this.brushedSilver.envMapIntensity = 1.30;

    this.glass.transparent = true;
    this.glass.opacity = this.mpv ? .54 : .50;
    this.glass.depthWrite = false;
    this.glass.forceSinglePass = true;
    this.glass.envMapIntensity = 1.18;

    this.privacyGlass.transparent = true;
    this.privacyGlass.color.setHex(this.mpv ? 0x080c12 : 0x0d141c);
    this.privacyGlass.opacity = this.mpv ? .84 : .66;
    this.privacyGlass.depthWrite = false;
    this.privacyGlass.forceSinglePass = true;
    this.privacyGlass.envMapIntensity = 1.28;

    this.led.emissive.setHex(0xe2f9ff);
    this.led.emissiveIntensity = 1.28;
    this.tail.emissive.setHex(0xff141c);
    this.backup.emissive.setHex(0xd8f8ff);
    this.backup.emissiveIntensity = 0;
    this.tail.toneMapped = this.led.toneMapped = false;

    this.shell();
    this.cabin();
    this.doors();
    if (this.mpv) buildVanDetails(this);
    else buildSportDetails(this);
    if (this.npc) this.npcPlates();
    else this.badges();
  }

  sideWidth(y: number, z: number): number {
    const h = y / this.belt(z);
    const door = 1 - smoothstep(Math.abs(z), .68, 1.56);
    const lower = (this.mpv ? .048 : .066) * (1 - smoothstep(h, .16, .39));
    // SU7 侧面下腰线带有自前翼子板导流口斜向后上方掠过的立体雕塑折面
    const sculptCenter = this.mpv ? .48 : lerp(.40, .56, smoothstep(z, -1.1, 1.25));
    const sculpt = (this.mpv ? .018 : .058) * door * Math.exp(-(((h - sculptCenter) * (this.mpv ? 5.2 : 7.0)) ** 2));
    const shoulder = (this.mpv ? .028 : .052 + .028 * (1 - door)) * smoothstep(h, .79, 1.015);
    const arc = Math.hypot(Math.abs(z - (this.spec.axleCenterZ ?? 0)) - this.spec.wheelBaseHalf, y - this.spec.wheelRadius);
    const rearHaunch = this.mpv ? 0 : .022 * smoothstep(z, .55, 1.55) * (1 - smoothstep(z, 2.05, 2.65)) * smoothstep(h, .45, .90);
    const flare = (this.mpv ? .012 : .018) * (1 - smoothstep(arc, this.spec.wheelRadius + .046, this.spec.wheelRadius + .12));
    return this.w(z) + flare + rearHaunch - lower - sculpt - shoulder;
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
    const wrap = Math.pow(Math.abs(x / this.w(z)), this.mpv ? 3.5 : 3.1) * (this.mpv ? .185 : .315);
    const lip = (this.mpv ? .054 : .072) * (1 - smoothstep(y, .165, .34))
      + (this.mpv ? .048 : .062) * smoothstep(y, this.belt(z) - .14, this.belt(z));
    // MPV 尾门倒梯形内凹牌照槽 + 前脸中央微凸盾面与两侧大灯阶梯折槽（贴合官图立体曲面）
    let recess: number;
    if (z > 0) {
      if (this.mpv) {
        const trapHalfW = lerp(.335, .415, smoothstep(y, .79, 1.07));
        const platePocket = .034
          * (1 - smoothstep(Math.abs(x), trapHalfW - .05, trapHalfW + .035))
          * smoothstep(y, .78, .85) * (1 - smoothstep(y, 1.055, 1.105));
        const lowerStep = .016 * (1 - smoothstep(y, .34, .44));
        recess = platePocket + lowerStep;
      } else {
        recess = .048 * Math.exp(-(((y - .865) / .085) ** 2)) + .040 * (1 - smoothstep(y, .42, .58));
      }
    } else if (this.mpv) {
      const lampPocket = .018
        * smoothstep(Math.abs(x), .61, .69) * (1 - smoothstep(Math.abs(x), .88, .94))
        * smoothstep(y, .47, .54) * (1 - smoothstep(y, .97, 1.02));
      const lowerIntake = .028 * (1 - smoothstep(y, .32, .44));
      recess = lampPocket + lowerIntake;
    } else {
      recess = .044 * (1 - smoothstep(y, .35, .52));
    }
    return v(x, y, z - Math.sign(z) * (wrap + lip + recess) * smoothstep(a, this.l - .68, this.l));
  }

  side(sign: number, y: number, z: number, out = 0) {
    return this.point(sign * (this.sideWidth(y, z) + out), y, z);
  }

  top(x: number, z: number, out = 0) {
    const y = this.belt(z);
    const f = Math.abs(x) / this.sideWidth(y, z);
    // SU7 蚌壳式机盖两侧沿轮拱上方明显隆起、中央柔和下凹，形成立体 V 形筋线
    const fenderMuscle = this.mpv
      ? .016 * Math.exp(-(((f - .70) * 6.5) ** 2)) * smoothstep(-z, 1.72, 2.2) * (1 - smoothstep(-z, 2.48, 2.72))
        - .006 * (1 - smoothstep(f, 0, .52)) * smoothstep(-z, 1.76, 2.2) * (1 - smoothstep(-z, 2.5, 2.72))
      : .072 * Math.exp(-(((f - .73) * 6.2) ** 2)) * smoothstep(-z, .95, 1.55) * (1 - smoothstep(-z, 2.35, 2.69)) * (1 - f ** 6)
        - .022 * (1 - smoothstep(f, 0, .58)) * smoothstep(-z, 1.02, 1.65) * (1 - smoothstep(-z, 2.38, 2.69));
    // SU7 车尾后段顺畅微扬收出鸭尾
    const ducktail = !this.mpv ? .026 * smoothstep(z, 2.28, 2.68) * (1 - smoothstep(f, .72, 1.0)) : 0;
    const p = this.point(x, lerp(this.deck(z), y, f ** 2.65) + fenderMuscle + ducktail, z);
    p.y += out;
    return p;
  }

  end(sign: number, x: number, y: number, out = 0) {
    const p = this.point(x, y, sign * this.l);
    p.z += sign * out;
    return p;
  }

  private shell() {
    const { parts: b, l, mpv } = this;
    const zOf = (u: number) => lerp(-l, l, u);
    // 尊界 V800 双拼肩线：车头与拉丝银 MAEXTRO 眉齐平，侧面沿窗台下方 ~6.6 cm 平直贯通至尾灯上沿
    const splitY = (z: number) => mpv ? this.belt(z) - (.054 + .014 * smoothstep(z, -2.0, 1.0)) : this.belt(z);
    for (const sign of sides) {
      b.skin(this.paint, 92, 16, (u, t) => {
        const z = zOf(u);
        return this.side(sign, lerp(this.arch(z), splitY(z), t), z);
      });
      if (mpv) {
        b.skin(this.accent, 68, 4, (u, t) => {
          const z = zOf(u);
          return this.side(sign, lerp(splitY(z), this.belt(z), t), z);
        });
      }
      const z = sign * l;
      const bottom = mpv ? .215 : .162;
      b.skin(this.paint, 34, 22, (u, t) => {
        const y = lerp(bottom, splitY(z), t);
        return this.end(sign, (2 * u - 1) * this.sideWidth(y, z), y);
      });
      b.skin(this.accent, 34, 5, (u, t) => {
        const x = (2 * u - 1) * this.sideWidth(this.belt(z), z);
        const y = lerp(splitY(z), this.top(x, z).y, t);
        return this.end(sign, (2 * u - 1) * this.sideWidth(Math.min(y, this.belt(z)), z), y);
      });
      for (const axle of sides) {
        const center = (this.spec.axleCenterZ ?? 0) + axle * this.spec.wheelBaseHalf;
        const cut = (u: number) => center + (u * 2 - 1) * (this.spec.wheelRadius + .072);
        const radius = this.spec.wheelRadius;
        if (this.npc) {
          b.skin(this.seam, 14, 1, (u, t) => {
            const a = Math.PI * u, r = radius + .076;
            return v(sign * .657, lerp(mpv ? .235 : .172, radius + r * Math.sin(a), t), center + r * Math.cos(a));
          });
        } else {
          b.skin(this.seam, 44, 2, (u, t) => {
            const p = cut(u);
            return this.side(sign, this.arch(p) + .002, p, -.246 * t - .004);
          });
          b.line(this.paint, 40, .011, u => this.side(sign, this.arch(cut(u)) + .005, cut(u), .003));
          b.skin(this.seam, 28, 2, (u, t) => {
            const a = u * Math.PI, r = radius + .032;
            return v(sign * (.657 + .292 * t), radius + r * Math.sin(a), center + r * Math.cos(a));
          });
          b.skin(this.seam, 28, 1, (u, t) => {
            const a = Math.PI * u, r = radius + .076;
            return v(sign * .657, lerp(mpv ? .235 : .172, radius + r * Math.sin(a), t), center + r * Math.cos(a));
          });
        }
      }
    }
    // 机盖和后备厢之间留出座舱开口，透过玻璃顶可以看到座椅与中控台。
    for (const [from, to] of [[-l, this.windshield], [this.hatch, l]] as const) {
      b.skin(this.accent, 40, 20, (u, t) => {
        const z = lerp(from, to, t) + this.glassCurve(2 * u - 1, from < 0) * (from < 0 ? t : 1 - t);
        return this.top((u * 2 - 1) * this.sideWidth(this.belt(z), z), z);
      });
    }
    // 底盘腹板收在前后保险杠收角内侧，绝不捅穿前后杠下沿
    b.box(this.seam, v(0, mpv ? .265 : .208, mpv ? 0 : .12), v(mpv ? 1.46 : 1.32, .082, 2 * l - (mpv ? .56 : 1.12)), .032);
  }

  private get windshield() { return this.mpv ? -1.845 : -0.965; }
  private get hatch() { return this.mpv ? 2.695 : 2.30; }

  private glassCurve(u: number, front: boolean): number {
    const depth = front ? (this.mpv ? -.148 : -.135) : (this.mpv ? .012 : .095);
    return depth * Math.max(0, 1 - Math.abs(u / .97) ** 2.6);
  }

  cabinSide(sign: number, z: number, t: number, out = 0) {
    // SU7 水滴收腰座舱：从 B 柱后逐步收窄，俯视与追尾视角清晰露出宽体后肩肌肉
    const rearTaper = this.mpv ? 0 : .148 * smoothstep(z, .22, 2.18);
    const edge = this.sideWidth(this.belt(z), z) - .018 - rearTaper;
    const sill = this.top(edge, z).y;
    const h = Math.max(.001, this.roof(z) - sill);
    const rise = smoothstep(h, 0, .24);
    const crown = .052 * rise;
    const width = edge - h * (this.mpv ? .175 : .425) * t + Math.sin(Math.PI * t) * rise * .020;
    return this.point(sign * (width + out), lerp(sill, this.roof(z) - crown, t), z);
  }

  cabinTop(u: number, z: number, out = 0) {
    const e = this.cabinSide(1, z, 1);
    const height = (s: number, y: number) => lerp(this.roof(s), y, Math.abs(u) ** 2.75);
    const p = this.point(u * e.x, height(z, e.y) + out, z);
    const front = z < 0, edge = front ? this.windshield : this.hatch;
    const w = 1 - smoothstep(Math.abs(z - edge), 0, front ? .74 : (this.mpv ? .12 : .46));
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
      b.skin(mat, 22, 20, (u, t) => this.cabinTop(inset * (2 * u - 1), lerp(from, to, t), out));

    roofPanel(a, front, this.glass);
    if (mpv) {
      // 尊界 V800 实车全景黑玻璃大顶 + 左右香槟金纵梁 + 后部扰流顶盖（非重叠分区，零 z-fighting）
      roofPanel(rear, d, this.privacyGlass);
      const glassEnd = 2.28;
      const railU = .845;
      b.skin(this.privacyGlass, 22, 18, (u, t) => this.cabinTop(railU * (2 * u - 1), lerp(front, glassEnd, t), 0));
      for (const sign of sides) {
        b.skin(this.accent, 5, 18, (u, t) => this.cabinTop(sign * lerp(railU, 1.0, u), lerp(front, glassEnd, t), 0));
      }
      b.skin(this.accent, 22, 6, (u, t) => this.cabinTop(2 * u - 1, lerp(glassEnd, rear, t), 0));
    } else {
      // SU7 全景黑顶 + 圆润收窄后风挡（非重叠分区：内侧玻璃、外侧 C 柱海湾蓝肩面，彻底消除 z-fighting）
      const rearHalfU = (t: number) => lerp(.915, .74, t * t);
      b.skin(this.glass, 20, 14, (u, t) => {
        const z = lerp(rear, d, t);
        return this.cabinTop(rearHalfU(t) * (2 * u - 1), z, 0);
      });
      for (const sign of sides) {
        b.skin(this.paint, 6, 14, (u, t) => {
          const z = lerp(rear, d, t);
          return this.cabinTop(sign * lerp(rearHalfU(t), 1.0, u), z, 0);
        });
      }
      roofPanel(front, rear, this.glass);
    }

    if (mpv) {
      // 全景黑玻璃顶边细密封胶条 + 极简纯黑流线激光雷达瞭望塔（无缝融入黑顶前缘，无香槟底托）
      for (const sign of sides) {
        b.line(this.seam, 24, .0032, t => this.cabinTop(sign * .845, lerp(front, 2.28, t), .002));
      }
      b.line(this.seam, 20, .0032, u => this.cabinTop((2 * u - 1) * .845, 2.28, .002));

      const lidarBaseZ = -1.08;
      const lidarLen = .285;
      const lidarHalfW = .130;
      const lidarH = .048;
      // 低趴宽扁纯黑高光瞭望塔外壳（下沉嵌入全景黑顶前缘，彻底消除悬空缝隙）
      b.skin(this.gloss, 18, 10, (u, t) => {
        const ang = u * Math.PI;
        const z = lidarBaseZ + t * lidarLen;
        const taperW = lerp(.96, .54, t ** 1.25) * (0.50 + 0.50 * Math.sin(Math.min(1, t * 5.0) * Math.PI * 0.5));
        const taperH = Math.sin(Math.pow(t, .42) * Math.PI) * (1 - 0.14 * t);
        const x = Math.cos(ang) * lidarHalfW * taperW;
        const roofP = this.cabinTop(x / Math.max(.4, this.cabinSide(1, z, 1).x), z, -.007);
        return v(x, roofP.y + Math.sin(ang) * lidarH * Math.max(0, taperH), z);
      });
      // 前端梯形暗光光学视窗 + 精致枪灰细框
      b.skin(this.matteBlack, 14, 5, (u, t) => {
        const s = u * 2 - 1;
        const w = .100 * (1 - .14 * t);
        const x = s * w;
        const z = lidarBaseZ + .004 + t * .018 + (s * s) * .016;
        const roofP = this.cabinTop(x / Math.max(.4, this.cabinSide(1, z, 1).x), z, -.005);
        const h = .038 * Math.sqrt(Math.max(0, 1 - s * s * .35));
        return v(x, roofP.y + .003 + t * h, z);
      });
      if (!b.reduced) {
        b.line(this.brushedSilver, 12, .0020, u => {
          const s = u * 2 - 1;
          const x = s * .090;
          const z = lidarBaseZ + .016 + (s * s) * .014;
          const roofP = this.cabinTop(x / Math.max(.4, this.cabinSide(1, z, 1).x), z, -.004);
          return v(x, roofP.y + .034 * Math.sqrt(Math.max(0, 1 - s * s * .35)), z);
        });
      }
    } else {
      // SU7 后风挡极细腻内嵌除霜微丝
      if (!b.reduced) {
        for (let i = 0; i < 6; i++) {
          b.line(this.seam, 14, .0008, u => this.cabinTop((2 * u - 1) * .68, 1.66 + .064 * i, -.002));
        }
      }
    }

    for (const z of [front, rear]) b.line(this.gloss, 24, .0032, u => this.cabinTop(.93 * (2 * u - 1), z, -.002));
    for (const z of [a, d]) b.line(this.gloss, 34, .008, u => this.cabinTop((mpv ? 1 : .92) * (2 * u - 1), z, -.001));

    for (const sign of sides) {
      const window = (z: number, t: number, out = 0) => this.cabinSide(sign, z, t, out);
      // 窗台下方肩面顺畅连接到收腰后的温室边缘
      b.skin(this.accent, 64, 2, (u, t) => {
        const z = zOf(u);
        const outerX = this.sideWidth(this.belt(z), z);
        const innerX = this.cabinSide(1, z, 0).x;
        return this.top(sign * lerp(outerX, innerX, t), z);
      });

      if (mpv) {
        const bSplit = -.18;
        b.skin(this.glass, 32, 8, (u, t) => window(lerp(a, bSplit, u), t));
        b.skin(this.privacyGlass, 48, 8, (u, t) => window(lerp(bSplit, d, u), t));
      } else {
        b.skin(this.glass, 72, 8, (u, t) => window(zOf(u), t));
      }

      const frame = mpv ? this.chrome : this.gloss;
      if (mpv) {
        // MPV 香槟色 A 柱与车顶侧梁（紧贴前挡边缘无外悬黑线）
        b.skin(this.accent, 60, 4, (u, t) => this.cabinTop(sign * lerp(.865, 1, t), zOf(u), .003));
        b.skin(this.accent, 60, 3, (u, t) => window(zOf(u), lerp(.915, 1, t), .005));
        b.line(this.accent, 60, .012, u => window(zOf(u), 1, .003));
      } else {
        // SU7 顶部外侧包边仅覆盖前风挡与全景天幕段 [a..rear]，避开后风挡 C 柱海湾蓝肩面（零重叠零斑马纹）
        const roofSpan = (u: number) => lerp(a, rear, u);
        b.skin(this.seam, 36, 3, (u, t) => this.cabinTop(sign * lerp(.925, 1, t), roofSpan(u), .001));
        b.skin(this.seam, 36, 2, (u, t) => window(roofSpan(u), lerp(.945, 1, t), .002));
        b.line(this.seam, 42, .006, u => window(zOf(u), 1, .001));
      }

      const pillar = (bottom: number, top: number, width: number) => {
        b.skin(this.gloss, 4, 10, (u, t) => window(lerp(bottom, top, t) + (u - .5) * width, t, .005));
      };
      pillar(mpv ? -.18 : .39, mpv ? -.14 : .51, mpv ? .16 : .125);
      pillar(mpv ? 1.18 : 1.32, mpv ? 1.15 : 1.24, mpv ? .12 : .076);
      if (mpv) pillar(-1.28, -1.10, .034);

      // 后侧窗优雅收尾：MPV 厚实香槟 D 柱 + 招牌宽幅倾斜银色曲棍球杆饰板；SU7 杏仁水滴收尾 C 柱
      const back = (t: number) => mpv
        ? 2.22 - .17 * t - .032 * (2 * t - 1) ** 6
        : 1.72 - .22 * t - .18 * (2 * t - 1) ** 2;
      b.skin(this.accent, 24, 14, (u, t) => window(lerp(back(t), d, u), t, .010));

      if (mpv) {
        // 密合 C/D 柱隐私玻璃与香槟柱体顶角封口
        b.skin(this.accent, 14, 4, (u, t) => window(lerp(2.02, d + .02, u), lerp(.88, 1.0, t), .010));
        // 上下贯通镜面镀铬窗框
        b.skin(this.chrome, 52, 2, (u, t) => window(lerp(a + .04, back(.04), u), .004 + t * .040, .009));
        b.skin(this.chrome, 48, 2, (u, t) => window(lerp(a + .08, back(.91), u), .882 + t * .042, .010));
        // 实车标志性宽幅拉丝亮银 D 柱“曲棍球杆”折带（下宽上收、顺滑连接上下镀铬窗线）
        b.skin(this.brushedSilver, 6, 18, (u, t) => {
          const tt = lerp(.004, .926, t);
          const bandW = lerp(.125, .088, t) + .018 * Math.sin(t * Math.PI);
          return window(back(tt) - (1 - u) * bandW, tt, .012);
        });
        b.line(this.chrome, 18, .0045, t => window(back(lerp(.01, .92, t)) - lerp(.125, .088, t), lerp(.01, .92, t), .013));
        // 后侧三角窗右下角精致斜体银色 Maextro 徽标（对应官图）
        if (!this.npc) {
          const scriptMat = badge('Maextro', '#e6ecf2', {
            width: 320, height: 84, fontSize: 48, weight: 500, fontStyle: 'italic',
            fontFamily: 'Georgia,"Times New Roman",serif', metalness: .65, roughness: .22,
          });
          b.skin(scriptMat, 4, 2, (u, t) => {
            const uu = sign > 0 ? 1 - u : u;
            return window(lerp(1.82, 2.05, uu), lerp(.085, .175, t), .013);
          });
        }
      } else {
        // SU7 纤细流线钢琴黑窗框（杏仁水滴尾角）
        b.line(frame, 48, .008, u => window(lerp(a, back(0), u), .005, .008));
        b.line(frame, 42, .008, u => window(lerp(a + .06, back(.92), u), .92, .009));
        b.line(frame, 20, .009, t => window(back(t * .92), t * .92, .009));
      }
      b.line(this.gloss, 26, mpv ? .005 : .008, u => this.cabinTop((mpv ? .865 : .92) * sign, lerp(a, front, u), .003));
      b.line(this.gloss, 22, mpv ? .005 : .007, u => this.cabinTop((mpv ? .865 : .92) * sign, lerp(rear, d, u), .003));
    }
    if (!this.npc) this.interior(a, d);
  }

  // 透过前后挡与全景玻璃可见的仪表台、独立头枕和后排靠背。
  private interior(a: number, d: number) {
    const b = this.parts;
    const liner = finish(0x13171d, .05, .84, 'Interior');
    const fabric = finish(this.mpv ? 0x8c6d52 : 0x2a3138, .06, .58, 'Seat');
    const buckle = finish(0xc42828, .2, .45);
    const base = this.mpv ? 1.245 : 1.045;
    b.skin(liner, 24, 34, (u, t) => {
      const f = 2 * u - 1, z = lerp(a + this.glassCurve(f, true), d + this.glassCurve(f, false), t);
      const p = this.top(f * (this.sideWidth(this.belt(z), z) - .023), z);
      const opening = smoothstep(z, a + .08, a + .45) * (1 - smoothstep(z, d - .67, d - .2));
      p.y -= .48 * opening * (1 - smoothstep(Math.abs(f), .765, 1));
      return p;
    });

    const frontSeat = this.mpv ? -.44 : .19;
    const seatRows = this.mpv ? [frontSeat, 0.72, 1.78] : [frontSeat, 1.18];
    for (const side of sides) {
      const x = (this.mpv ? .405 : .365) * side;
      for (const z of seatRows) {
        const tilt = new THREE.Euler(.19, 0, 0);
        b.box(fabric, v(x, base - .15, z), v(.44, .54, .16), .07, tilt);
        b.box(fabric, v(x, base + (this.mpv ? .235 : .185), z + .045), v(.225, .165, .12), .044);
        b.box(fabric, v(x, base - .38, z - .24), v(.44, .11, .45), .046);
        if (!b.reduced) {
          for (const edge of sides) {
            b.box(fabric, v(x + edge * .17, base - .128, z - .08), v(.094, .40, .086), .038, tilt);
          }
          b.box(liner, v(x, base + .12, z + .035), v(.10, .12, .046), .018);
        }
      }
      // SU7 后排座椅小红安全带扣点缀（贴合俯视图参考细节）
      if (!this.mpv && !b.reduced) {
        b.box(buckle, v(side * .135, base - .29, 1.04), v(.042, .036, .048), .008);
      }
    }
    if (this.mpv) {
      b.box(fabric, v(0, base + .20, 1.82), v(.21, .14, .115), .04);
      b.box(fabric, v(0, base - .15, 1.78), v(.36, .52, .15), .06, new THREE.Euler(.19, 0, 0));
    }

    const z = this.mpv ? -1.13 : -.44;
    b.box(liner, v(0, base - .055, z - .10), v(1.42, .178, .40), .075);
    b.box(liner, v(0, base - .265, z + .54), v(.24, .205, .88), .035);
    b.box(this.gloss, v(0, base + .03, z + .085), v(.32, .155, .02), .01, new THREE.Euler(-.26, 0, 0));
    b.add(this.gloss, new THREE.TorusGeometry(.135, .015, 6, 20).rotateX(-.28).translate(this.mpv ? -.405 : -.365, base + .035, z + .16));
    const mirrorZ = z + .205, mirrorY = this.roof(mirrorZ) - .12;
    b.box(this.gloss, v(0, mirrorY, mirrorZ), v(.23, .062, .034), .015);
    b.box(this.gloss, v(0, mirrorY + .065, mirrorZ - .008), v(.028, .10, .032), .008);
    b.box(this.alloy, v(0, mirrorY, mirrorZ + .016), v(.21, .052, .003), .001);
  }

  private doors() {
    const { parts: b, mpv } = this;
    const breaks = mpv ? [-1.36, -.18, 1.18] : [-.78, .40, 1.45];
    const base = mpv ? .305 : .268;
    const sill = this.spec.wheelBaseHalf - this.spec.wheelRadius - .042;
    const offset = this.spec.axleCenterZ ?? 0;

    for (const sign of sides) {
      for (const seam of breaks) {
        b.line(this.seam, 24, .0022, t => {
          const z = mpv ? seam + (seam < -1 ? .06 : .008) * (1 - t) ** 2
            : seam > 1 ? seam - .40 * (1 - smoothstep(t, 0, .89)) + .065 * Math.sin(t * Math.PI)
            : seam - .01 * Math.sin(t * Math.PI) + .02 * (1 - t);
          const bottom = Math.max(this.arch(z), base);
          return this.side(sign, lerp(bottom, this.belt(z), t), z, .0015);
        });
      }
      b.line(this.seam, 30, .0028, t => this.side(sign, base, offset + lerp(-sill, sill, t), .004));

      // 侧裙饰条：MPV 贯通厚重亮银镀铬条（齐平前后杠镀铬）；SU7 流畅刀锋亮黑运动侧裙
      if (mpv) {
        b.skin(this.chrome, 28, 3, (u, t) => {
          const z = offset + lerp(-sill, sill, u);
          const y = lerp(.278, .316, t);
          return this.side(sign, y, z, .008 + .013 * Math.sin(Math.PI * t));
        });
      } else {
        b.skin(this.gloss, 28, 3, (u, t) => {
          const z = offset + lerp(-sill, sill, u);
          const y = lerp(.164, lerp(.222, .244, u), t);
          return this.side(sign, y, z, .008 + .016 * Math.sin(Math.PI * t));
        });
        b.skin(this.gloss, 14, 2, (u, t) => {
          const z = lerp(2.14, 2.66, u);
          return this.side(sign, lerp(.164, .218, t), z, .006 + .008 * Math.sin(Math.PI * t));
        });
      }

      // 门把手：MPV 紧贴 B 柱对开连体“摘星”立体镜面电镀拉手 + 星光凹槽
      for (const z of mpv ? [-.335, -.025] : [.16, 1.18]) {
        const y = this.belt(z) - (mpv ? .142 : .125);
        const angle = new THREE.Euler(0, sign * (z > 1 ? .05 : 0), -.02 * sign);
        if (mpv) {
          // 深邃内凹手扣杯槽
          b.box(this.gloss, this.side(sign, y, z, .002), v(.012, .052, .285), .009, angle);
          // 立体外拉式镜面电镀拉杆（紧靠 B 柱形成连体星光长拉手）
          b.box(this.chrome, this.side(sign, y + .002, z, .016), v(.022, .026, .276), .009, angle);
          if (!b.reduced) {
            // 杯槽内微距“摘星”星光点缀
            for (let k = -2; k <= 2; k++) {
              b.box(this.led, this.side(sign, y - .012, z + k * .038, .008), v(.004, .005, .006), .001);
            }
          }
        } else {
          // SU7 半隐藏式门把手：柔和暗影凹槽 + 齐平车漆上沿
          b.box(this.seam, this.side(sign, y - .002, z, .001), v(.006, .022, .182), .005, angle);
          b.box(this.paint, this.side(sign, y + .005, z, .004), v(.010, .015, .184), .006, angle);
        }
      }

      // 充电口盖精致细线
      if (sign === 1 || mpv) {
        const width = mpv ? .14 : .112, height = mpv ? .082 : .072;
        b.line(this.seam, 30, .0024, t => {
          const a = Math.PI * 2 * t;
          const rounded = (x: number) => Math.sign(x) * Math.abs(x) ** .40;
          return this.side(sign, (mpv ? 1.00 : .95) + height * rounded(Math.sin(a)),
            (mpv ? 2.01 : 2.12) + width * rounded(Math.cos(a)), .0018);
        });
      }

      if (!mpv) {
        // SU7 前翼子板黑色横向楔形侧导流饰件（精准对齐前门缝）
        b.polygon(this.gloss, [
          [-1.06, .808], [-.788, .812], [-.788, .754], [-.96, .760],
        ], (zPos, yPos) => this.side(sign, yPos, zPos, .008), {
          corner: .14, border: this.seam, radius: .003,
        });
      } else {
        // MPV 实车前翼子板双色线下方醒目宽银梯形智驾摄像头饰翼（完全位于前门缝前方的翼子板上，不跨门缝）
        b.box(this.gloss, this.side(sign, 1.028, -1.50, .008), v(.024, .046, .205), .012);
        b.box(this.chrome, this.side(sign, 1.044, -1.50, .015), v(.020, .018, .194), .007);
        b.box(this.matteBlack, this.side(sign, 1.018, -1.56, .018), v(.010, .015, .032), .004);
      }

      // 后视镜：MPV 实车大气电镀亮银上壳 + 亮黑底壳行政后视镜；SU7 水滴流线后视镜
      const z = mpv ? -1.19 : -.64;
      const y = this.belt(z) + (mpv ? .068 : .052);
      if (mpv) {
        b.tube(this.gloss, [
          this.side(sign, y - .11, z - .04, -.02),
          v(sign * .975, y - .052, z - .005),
          v(sign * 1.035, y - .008, z),
        ], .030);
        const mirRot = new THREE.Euler(0, .14 * sign, -.04 * sign);
        b.box(this.gloss, v(sign * 1.08, y - .014, z + .004), v(.225, .072, .128), .026, mirRot);
        b.box(this.chrome, v(sign * 1.082, y + .022, z - .006), v(.228, .062, .126), .028, mirRot);
        b.box(this.alloy, v(sign * 1.075, y + .004, z + .064), v(.185, .086, .010), .004, mirRot);
        b.line(this.led, 10, .0036, u => v(sign * (.985 + .185 * u), y - .006, z - .064 + .026 * u ** 2));
      } else {
        const housing = (mat: THREE.Material, w: number, h: number, d: number, dy: number, dz: number) => {
          const geo = new THREE.SphereGeometry(1, this.npc ? 8 : 18, this.npc ? 5 : 10).scale(w, h, d).rotateY(.20 * sign);
          b.add(mat, geo.translate(sign * 1.015, y + dy, z + dz));
        };
        b.tube(this.gloss, [
          this.side(sign, y - .10, z - .06, -.03),
          v(sign * .955, y - .055, z - .01),
          v(sign * 1.008, y - .006, z),
        ], .028);
        housing(this.gloss, .125, .052, .074, -.004, .002);
        housing(this.accent, .124, .046, .072, .014, -.005);
        housing(this.alloy, .102, .040, .013, .003, .064);
        b.line(this.led, 10, .0028, u => v(sign * (.985 + .115 * u), y - .005, z - .070 + .022 * u ** 2));
      }
    }
  }

  panel(sign: number, mat: THREE.Material, y: number, height: number,
    lower: number, upper: number, out: number, center = 0) {
    const nx = Math.max(4, Math.ceil(32 * Math.max(lower, upper)));
    const ny = height > .14 ? 8 : 3;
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

  /** NPC 烘焙版本使用纯色新能源/商务车牌，避免额外生成 Canvas 贴图与独立绘制批次。 */
  private npcPlates() {
    const { mpv } = this;
    const plateMat = finish(mpv ? 0x1a4a92 : 0xbef0d4, .2, .35);
    for (const sign of sides) {
      const y = mpv ? (sign === 1 ? .912 : .445) : (sign === 1 ? .362 : .422);
      const out = mpv ? .018 : sign > 0 ? .034 : .018;
      const halfW = mpv ? (sign === 1 ? .245 : .268) : .258;
      const halfH = .074;
      const depth = this.end(sign, 0, y, out).z;
      this.parts.skin(this.seam, 1, 1, (u, t) =>
        v(sign * (2 * u - 1) * (halfW + .012), y + (halfH * 2 + .018) * (t - .5), depth));
      this.parts.skin(plateMat, 1, 1, (u, t) =>
        v(sign * (2 * u - 1) * halfW, y + halfH * 2 * (t - .5), depth + sign * .004));
    }
  }

  private badges() {
    const { mpv } = this;
    const mark = mpv
      ? badge('MAEXTRO', '#1c2026', { width: 880, height: 140, fontSize: 66, weight: 600, letterSpacing: 46, metalness: .55, roughness: .22 })
      : badge('xiaomi', '#f5f8fa', { width: 768, height: 140, fontSize: 70, weight: 500, letterSpacing: 48, metalness: .35, roughness: .22 });
    this.panel(1, mark, mpv ? 1.132 : .968, mpv ? .068 : .070, mpv ? .46 : .34, mpv ? .46 : .34, mpv ? .025 : .007);

    if (mpv) {
      // 前脸顶部拉丝银饰板上的 MAEXTRO 等距金属字母（对应官图）
      const frontWord = badge('MAEXTRO', '#2b3038', {
        width: 820, height: 110, fontSize: 52, weight: 600, letterSpacing: 44, metalness: .62, roughness: .24,
      });
      this.parts.skin(frontWord, 14, 2, (u, t) =>
        this.end(-1, (1 - 2 * u) * .36, lerp(.996, 1.032, t), .023),
      );
      // 前脸中央曜日纹发光水晶徽标贴图（嵌于 3D 金属六边形外框内）
      const crestMat = maextroEmblem();
      this.parts.skin(crestMat, 6, 8, (u, t) =>
        this.end(-1, (1 - 2 * u) * .058, lerp(.685, .915, t), .021),
      );
      // 车尾实车左下“江淮” + 右下“尊界 V800”金属尾标
      this.panel(1, badge('江淮', '#e6ebf0', { width: 320, height: 120, fontSize: 64, weight: 600, letterSpacing: 14, metalness: .65, roughness: .22 }), .638, .056, .105, .105, .009, -.615);
      this.panel(1, badge('尊界 V800', '#e6ebf0', { width: 560, height: 120, fontSize: 62, weight: 600, letterSpacing: 6, metalness: .65, roughness: .22 }), .638, .058, .185, .185, .009, .545);
    }

    for (const sign of sides) {
      const y = mpv ? (sign === 1 ? .932 : .475) : (sign === 1 ? .362 : .422);
      const out = mpv ? (sign === 1 ? .012 : .018) : sign > 0 ? .034 : .018;
      const plate = mpv
        ? badge('尊界 V800', '#f4f7fa', {
          background: '#111419', border: '#c4cdd688', width: 768, height: 168,
          fontSize: 74, weight: 500, letterSpacing: 6, radius: 10,
        })
        : badge('xiaomi SU7', '#131921', {
          background: '#e9ecee', border: '#8a959e88', width: 768, height: 168,
          fontSize: 78, weight: 600, letterSpacing: 2, radius: 10,
        });
      const halfW = mpv ? (sign === 1 ? .240 : .258) : .258;
      const halfH = .072;
      const depth = this.end(sign, 0, y, out).z;
      const mount = (u: number, t: number, f: number) => {
        const p = this.end(sign, (2 * u - 1) * (halfW + .012), y + (halfH * 2 + .018) * (t - .5));
        p.z = lerp(p.z, depth, f);
        return p;
      };
      for (const edge of [0, 1]) {
        this.parts.skin(this.seam, 10, 1, (u, t) => mount(u, edge, t));
        this.parts.skin(this.seam, 6, 1, (u, t) => mount(edge, u, t));
      }
      this.parts.skin(this.seam, 1, 1, (u, t) => mount(u, t, 1));
      this.parts.skin(plate, 1, 1, (u, t) => v(sign * (2 * u - 1) * halfW, y + halfH * 2 * (t - .5), depth + sign * .003));
    }

    if (!mpv) {
      const logo = miBadge();
      this.parts.skin(logo, 5, 5, (u, t) => this.top((.5 - u) * .078, -2.478 + .076 * t, .006));
    }
  }
}

/** 为 NPC 车流构造轻量候选车型（含贴地车轮），保持与玩家车库同款外观轮廓与配色。 */
export function buildNpcCandidateCoachwork(id: 'su7' | 'v800' | 'heavy-truck'): Coachwork {
  // 车流的简化曲面按 vehicleProfiles 中的独立轮拱生成。
  const spec = id === 'su7'
    ? { ...PLAYER_VEHICLES.su7, axleCenterZ: .16, wheelBaseHalf: 1.535, wheelTrackHalf: .827, wheelRadius: .382 }
    : PLAYER_VEHICLES[id];
  const parts = id === 'heavy-truck'
    ? dumpTruck(true, true)
    : new Body(spec, true, true).parts;

  const tire = finish(0x171a1f, .06, .76, 'Tire');
  const rimMat = finish(id === 'v800' ? 0xe4e2dc : id === 'su7' ? 0xd2dbe3 : 0xbfc4c1, .75, .24);
  const hubMat = finish(id === 'su7' ? 0x202630 : 0x2d3238, .4, .4);
  const caliperMat = finish(0xe11f18, .35, .28);
  const r = spec.wheelRadius;
  const width = id === 'heavy-truck' ? 0.24 : 0.26;
  const addWheel = (x: number, z: number, side: -1 | 1, showCaliper: boolean) => {
    parts.add(tire, new THREE.CylinderGeometry(r, r, width, 12).rotateZ(Math.PI / 2).translate(x, r, z));
    parts.add(rimMat, new THREE.CylinderGeometry(r * (id === 'v800' ? 0.72 : 0.66), r * (id === 'v800' ? 0.72 : 0.66), width + 0.014, 12)
      .rotateZ(Math.PI / 2).translate(x + side * 0.004, r, z));
    parts.add(hubMat, new THREE.CylinderGeometry(r * (id === 'v800' ? 0.18 : 0.34), r * (id === 'v800' ? 0.18 : 0.34), width + 0.024, 8)
      .rotateZ(Math.PI / 2).translate(x + side * 0.008, r, z));
    if (showCaliper) {
      parts.box(caliperMat, v(x + side * (width * 0.36), r + 0.02, z + 0.14), v(0.05, 0.18, 0.075));
    }
  };

  const centerZ = spec.axleCenterZ ?? 0;
  for (let i = 0; i < 4; i++) {
    const side: -1 | 1 = i % 2 ? 1 : -1;
    const x = side * spec.wheelTrackHalf;
    const z = centerZ + (i < 2 ? -1 : 1) * spec.wheelBaseHalf;
    addWheel(x, z, side, id === 'su7');
    if (id === 'heavy-truck' && i >= 2) {
      // 双后桥内外双胎，与玩家重卡完全一致
      const innerX = x - side * 0.249;
      addWheel(innerX, z, side, false);
      addWheel(x, z + 1.08, side, false);
      addWheel(innerX, z + 1.08, side, false);
    }
  }
  return parts;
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
  private readonly spoiler?: Su7Spoiler;

  constructor(spec: VehicleSpec, damage: BodyDamage, readonly reduced: boolean) {
    const shell = new THREE.Group();
    shell.position.y = .006 - rideHeight(spec);
    if (spec.id === 'heavy-truck') dumpTruck(reduced).build(shell);
    else if (spec.id === 'macaron') macaronBody(reduced).build(shell);
    else new Body(spec, reduced).parts.build(shell);
    this.root.add(shell);
    if (spec.id === 'su7') {
      const spoiler = new THREE.Group();
      spoiler.name = 'Spoiler';
      spoiler.position.set(0,1.089,2.51);
      spoiler.userData = {
        lift:[0,.055,.073,.093], setback:[0,.012,.021,.030], pitch:[0,5,12,25], guideHeight:1.014,
      };
      const blade = new Coachwork(reduced);
      const wingPaint = new THREE.MeshPhysicalMaterial({
        name:'Spoiler', side:THREE.DoubleSide, color:SU7_ORIGINAL_SWATCH, ...paintLayers.su7,
      });
      const wingTrim = clearcoatFinish(0x11161e, .55, .20, .90, .08);

      const wingPoint = (u: number, t: number, upper: boolean) => {
        const s = u * 2 - 1;
        const halfSpan = .665;
        const x = s * halfSpan;
        const sweep = -.085 * s * s;
        const droop = -.046 * s * s;
        const chord = lerp(.198, .165, Math.abs(s) ** 1.55);
        const z = (t - .48) * chord + sweep;
        const thickness = Math.sin(Math.pow(t, .60) * Math.PI) * .011 * (1 - .22 * Math.abs(s));
        const camber = -.045*t + .025*t*t;
        const y = droop + camber + (upper ? thickness : -thickness * .82);
        return v(x, y, z);
      };
      blade.skin(wingPaint, 24, 6, (u, t) => wingPoint(1-u, t, true));
      blade.skin(wingTrim, 24, 5, (u, t) => wingPoint(u, t, false));
      blade.line(wingTrim, 24, .0045, u => wingPoint(u, 1, true).add(v(0, -.002, .002)));
      blade.build(spoiler);
      shell.add(spoiler);
      for (const [name, y, z] of [['AeroFront',1.055,2.49], ['AeroRear',1.041,2.551]] as const) {
        const pivot = new THREE.Group(), links = new Coachwork(reduced);
        pivot.name = name;
        pivot.position.set(0,y,z);
        for (const side of sides) {
          links.box(wingTrim, v(side*.35,-.075,0), v(.012,.166,.018), .003);
        }
        links.build(pivot);
        shell.add(pivot);
      }
      // 备用车身使用一体式尾门，收起时直接显示原有鸭尾。
      this.spoiler = new Su7Spoiler(shell, true);
    }
    // 与 GLB 一样把活动尾翼纳入车漆绑定。
    damage.bind(shell, this.root);
    shell.traverse(mesh => {
      if (!(mesh instanceof THREE.Mesh)) return;
      if (mesh.name === 'Tail') this.tail = mesh.material;
      if (mesh.name === 'Backup') this.backup = mesh.material;
    });
    this.wheels = new AlloyWheels(this.root, spec, reduced);
  }

  update(prev: VehiclePose, curr: VehiclePose, alpha: number, preview = false, time?: number) {
    this.wheels.update(prev.wheels, curr.wheels, alpha);
    this.tail.emissiveIntensity = curr.braking ? 3.4 : .65;
    this.backup.emissiveIntensity = curr.reversing ? 2.6 : 0;
    this.spoiler?.update(lerp(prev.speedKmh,curr.speedKmh,alpha), curr.braking, preview, time);
  }

  dispose(): void {
    this.root.removeFromParent();
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.MeshStandardMaterial>();
    this.root.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return;
      geometries.add(o.geometry);
      materials.add(o.material);
    });
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) {
      if (material.map instanceof THREE.CanvasTexture && !material.map.userData.shared) material.map.dispose();
      material.dispose();
    }
  }
}
