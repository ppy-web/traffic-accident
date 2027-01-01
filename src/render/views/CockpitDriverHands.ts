import * as THREE from 'three';
import type { CombatState } from '../../core/combat/CombatSystem';
import { HORN_IMPACT_SEC } from '../../app/DriverControls';

const YELLOW_HEX = 0xf6c43e;
const BROWN_HEX = 0x5b3e1d;

/** 10:15 / 1:45 经典安全握姿（相对 12 点方向的夹角），在桌面横屏与手机竖屏驾驶舱都清晰可见且完全不遮挡仪表盘。 */
export const DEFAULT_GRIP_SPREAD_RAD = 0.84;
/** 方向盘极低速打死时手部平滑限幅角度，涵盖全部高速变道与大角度转弯，同时避免手肘反折。 */
const MAX_HAND_FOLLOW_RAD = 1.95;

const ARM_SEGS = 14;
const ARM_RADIAL = 12;
const HORN_WINDUP_SEC = 0.065;
const HORN_MIN_HOLD_SEC = 0.24;
const HORN_RETURN_SEC = 0.18;

export interface CockpitHandsOptions {
  /** 方向盘轮缘中心线半径（局部坐标系） */
  rimRadius: number;
  /** 方向盘轮缘截面半径 */
  tubeRadius: number;
  /** 方向盘轮缘沿驾驶位方向（+Z 朝向驾驶员，-Z 朝向前风挡）的偏移 */
  rimOffsetZ?: number;
  /** 握持角度（相对 12 点，弧度） */
  gripSpread?: number;
  /** 手掌与手臂整体缩放系数 */
  handScale?: number;
}

interface DynamicArm {
  readonly side: -1 | 1;
  readonly mesh: THREE.Mesh;
  readonly geometry: THREE.BufferGeometry;
  readonly positions: Float32Array;
  readonly wristAnchor: THREE.Object3D;
  readonly shoulder: THREE.Vector3;
}

const armMat = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.78,
  metalness: 0.02,
});
const handBrownMat = new THREE.MeshStandardMaterial({
  color: BROWN_HEX,
  roughness: 0.76,
  metalness: 0.02,
});

const palmGeo = new THREE.SphereGeometry(1, 14, 10);
const knuckleGeo = new THREE.SphereGeometry(1, 10, 8);
const fingerProxGeo = new THREE.CapsuleGeometry(0.0108, 0.026, 5, 10);
const fingerDistGeo = new THREE.CapsuleGeometry(0.0098, 0.020, 5, 10);
const thumbGeo = new THREE.CapsuleGeometry(0.0105, 0.028, 5, 10);

function clampWheelFollow(angle: number): number {
  const abs = Math.abs(angle);
  if (abs <= MAX_HAND_FOLLOW_RAD) return angle;
  // 超过常规转向区间后平滑过渡到极限，防止原地满舵时双臂打结穿模
  const extra = Math.tanh((abs - MAX_HAND_FOLLOW_RAD) * 0.9) * 0.28;
  return Math.sign(angle) * (MAX_HAND_FOLLOW_RAD + extra);
}

/** 预分配可动态更新的手臂渐变管道几何体（零运行期 GC），配色与 MilkFrogMesh 完全一致。 */
function createDynamicArmGeometry(): { geometry: THREE.BufferGeometry; positions: Float32Array } {
  const vertCount = (ARM_SEGS + 1) * (ARM_RADIAL + 1);
  const positions = new Float32Array(vertCount * 3);
  const colors = new Float32Array(vertCount * 3);
  const indices: number[] = [];

  const cYellow = new THREE.Color(YELLOW_HEX);
  const cBrown = new THREE.Color(BROWN_HEX);
  const cTmp = new THREE.Color();

  for (let i = 0; i <= ARM_SEGS; i++) {
    const t = i / ARM_SEGS;
    // 暖蛋黄前臂平滑过渡到巧克力棕手腕，与奶蛙四视图及 MilkFrogMesh 统一
    const blend = THREE.MathUtils.smoothstep(t, 0.62, 0.95);
    cTmp.copy(cYellow).lerp(cBrown, blend);
    for (let j = 0; j <= ARM_RADIAL; j++) {
      const idx = (i * (ARM_RADIAL + 1) + j) * 3;
      colors[idx] = cTmp.r;
      colors[idx + 1] = cTmp.g;
      colors[idx + 2] = cTmp.b;
      if (i < ARM_SEGS && j < ARM_RADIAL) {
        const a = i * (ARM_RADIAL + 1) + j;
        const b = (i + 1) * (ARM_RADIAL + 1) + j;
        indices.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  return { geometry, positions };
}

/**
 * 构造单只握紧方向盘轮缘的奶蛙巧克力棕小手（1 拇指 + 3 胖手指，与 MilkFrogMesh 特征一致）。
 * 局部坐标约定：原点在轮缘中心线，side * +X 朝轮外侧，+Y 沿轮缘指向 12 点，+Z 朝向驾驶员。
 */
function buildGrippingHand(
  side: -1 | 1,
  tubeRadius: number,
  handScale: number,
): { group: THREE.Group; wristAnchor: THREE.Object3D } {
  const group = new THREE.Group();
  group.name = side < 0 ? 'CockpitHandLeft' : 'CockpitHandRight';
  group.scale.setScalar(handScale);

  const tr = tubeRadius / handScale;

  // 圆润饱满的手掌外包在轮缘外后侧
  const palm = new THREE.Mesh(palmGeo, handBrownMat);
  palm.position.set(side * (tr + 0.015), -0.008, 0.014);
  palm.rotation.set(0.18, -side * 0.42, side * 0.12);
  palm.scale.set(0.025, 0.036, 0.024);
  group.add(palm);

  // 手背与手腕过渡软垫，与前臂末端平滑融合成一体
  const wristCuff = new THREE.Mesh(knuckleGeo, handBrownMat);
  wristCuff.position.set(side * (tr + 0.020), -0.026, 0.024);
  wristCuff.scale.set(0.0255, 0.0255, 0.0255);
  group.add(wristCuff);

  // 3 根胖嘟嘟弧形手指从外侧绕过轮缘扣住前侧（食指/中指/无名指）
  for (let i = 0; i < 3; i++) {
    const yOff = (1 - i) * 0.0225 - 0.001;
    const bulge = i === 1 ? 0.003 : 0;

    // 近端指节：沿轮缘外侧向前包绕，从驾驶位俯视可清晰辨认三根圆润小手指
    const prox = new THREE.Mesh(fingerProxGeo, handBrownMat);
    prox.name = 'FingerBase' + i;
    prox.position.set(side * (tr + 0.014 + bulge), yOff, -0.001);
    prox.rotation.set(Math.PI / 2 - 0.18, 0, -side * (0.26 + (i - 1) * 0.07));
    group.add(prox);

    // 远端指尖：紧扣轮缘朝向风挡的一侧
    const dist = new THREE.Mesh(fingerDistGeo, handBrownMat);
    dist.name = 'Fingertip' + i;
    dist.position.set(side * (tr * 0.24), yOff, -(tr + 0.008 + bulge * 0.5));
    dist.rotation.set(0.08, side * 0.18, Math.PI / 2 - side * 0.08);
    group.add(dist);
  }

  // 上方短胖拇指：自然斜搭在轮缘内侧上方（经典握盘姿势，辨识度极高）
  const thumb = new THREE.Mesh(thumbGeo, handBrownMat);
  thumb.name = 'Thumb';
  thumb.position.set(side * (tr * 0.22), 0.026, tr + 0.008);
  thumb.rotation.set(-0.22, side * 0.32, side * 0.58);
  group.add(thumb);

  // 拇指根部肉垫
  const thumbBase = new THREE.Mesh(knuckleGeo, handBrownMat);
  thumbBase.position.set(side * (tr + 0.006), 0.014, tr + 0.008);
  thumbBase.scale.set(0.016, 0.017, 0.015);
  group.add(thumbBase);

  // 手腕挂点深入手腕软垫中心，消除前臂与手掌间的可见接缝
  const wristAnchor = new THREE.Object3D();
  wristAnchor.name = side < 0 ? 'CockpitWristLeft' : 'CockpitWristRight';
  wristAnchor.position.set(side * (tr + 0.021), -0.028, 0.025);
  group.add(wristAnchor);

  return { group, wristAnchor };
}

/**
 * 第一人称驾驶舱视角专用奶蛙双手与渐变前臂组件。
 * 局部坐标约定：原点在方向盘旋转中心，+Y 为 12 点方向，-X 为左侧，+X 为右侧，+Z 朝向驾驶员。
 * `setWheelAngle(rad)` 接受逆时针（左转）为正的弧度角，与方向盘旋转实时同步。
 */
export class CockpitDriverHands {
  /** 手掌、手指和材质由各座舱共享，只有手臂的动态顶点缓冲按实例分配。 */
  dispose(): void {
    this.root.removeFromParent();
    for (const arm of this.arms) arm.geometry.dispose();
  }

  readonly root = new THREE.Group();
  readonly wheelFollowGroup = new THREE.Group();
  readonly leftHand: THREE.Group;
  readonly rightHand: THREE.Group;

  private readonly arms: DynamicArm[] = [];
  private readonly digits: { node: THREE.Object3D; rest: THREE.Vector3; rotation: THREE.Quaternion;
    raised: THREE.Vector3; target: THREE.Quaternion; thumb: boolean }[] = [];
  private celebration = 0;
  private startled = 0;
  private readonly rimRadius: number;
  private readonly rimOffsetZ: number;
  private readonly gripSpread: number;
  private readonly handScale: number;
  private wheelAngle = Number.NaN;
  private appliedAngle = 0;

  // 按喇叭砸方向盘动画状态机（右手抬起蓄力 -> 猛砸中央喇叭盖 -> 按住持续微震 -> 松手平滑回握）
  private hornHeld = false;
  private hornActive = false;
  private hornTime = 0;
  private hornReturning = false;
  private hornReturnTime = 0;
  private hornBlend = 0;
  private hornLift = 0;
  private hornSquash = 0;
  private recoil = 0;
  private hornPhase = 0;

  // 预分配临时向量与四元数，保证每帧更新零堆分配
  private readonly p0 = new THREE.Vector3();
  private readonly p1 = new THREE.Vector3();
  private readonly p2 = new THREE.Vector3();
  private readonly p3 = new THREE.Vector3();
  private readonly pt = new THREE.Vector3();
  private readonly tan = new THREE.Vector3();
  private readonly prevTan = new THREE.Vector3();
  private readonly normal = new THREE.Vector3();
  private readonly binormal = new THREE.Vector3();
  private readonly upRef = new THREE.Vector3(0, 1, 0);
  private readonly rotQuat = new THREE.Quaternion();
  private readonly vPos = new THREE.Vector3();
  private readonly wristLocal = new THREE.Vector3();
  private readonly wristBackDir = new THREE.Vector3();
  private readonly rimPos = new THREE.Vector3();
  private readonly hubPos = new THREE.Vector3();
  private readonly rimQuat = new THREE.Quaternion();
  private readonly hubQuat = new THREE.Quaternion();
  private readonly tmpEuler = new THREE.Euler();

  constructor(options: CockpitHandsOptions) {
    this.root.name = 'CockpitMilkFrogHands';

    this.rimRadius = options.rimRadius;
    const tubeRadius = options.tubeRadius;
    this.rimOffsetZ = options.rimOffsetZ ?? 0;
    this.gripSpread = options.gripSpread ?? DEFAULT_GRIP_SPREAD_RAD;
    this.handScale = options.handScale ?? (this.rimRadius / 0.178);

    this.wheelFollowGroup.name = 'CockpitHandsWheelFollow';
    this.wheelFollowGroup.position.set(0, 0, this.rimOffsetZ);
    this.root.add(this.wheelFollowGroup);

    const buildSide = (side: -1 | 1) => {
      const { group, wristAnchor } = buildGrippingHand(side, tubeRadius, this.handScale);
      const phi = Math.PI / 2 - side * this.gripSpread;
      if (side < 0) {
        group.position.set(Math.cos(phi) * this.rimRadius, Math.sin(phi) * this.rimRadius, 0);
        group.rotation.z = phi - Math.PI;
        this.wheelFollowGroup.add(group);
      } else {
        // 右手直接挂在 root 下，常规握盘与 wheelFollowGroup 完全同位，按喇叭时可自由脱离轮缘猛砸中心
        group.position.set(Math.cos(phi) * this.rimRadius, Math.sin(phi) * this.rimRadius, this.rimOffsetZ);
        group.rotation.z = phi;
        this.root.add(group);
      }

      const { geometry, positions } = createDynamicArmGeometry();
      const mesh = new THREE.Mesh(geometry, armMat);
      mesh.name = side < 0 ? 'CockpitArmLeft' : 'CockpitArmRight';
      mesh.frustumCulled = false;
      this.root.add(mesh);

      const shoulder = new THREE.Vector3(
        side * 0.285 * this.handScale,
        -0.235 * this.handScale,
        this.rimOffsetZ + 0.43 * this.handScale,
      );
      this.arms.push({ side, mesh, geometry, positions, wristAnchor, shoulder });
      return group;
    };

    this.leftHand = buildSide(-1);
    this.rightHand = buildSide(1);
    // 两节胶囊绕指根伸展。保留原握姿供鸣笛、松手和回放跳转时精确还原。
    for (const [name, x, y, z, angle] of [
      ['FingerBase0', 0.042, 0.036, 0.009, -0.36],
      ['Fingertip0', 0.054, 0.066, 0.009, -0.42],
      ['FingerBase1', 0.025, 0.034, 0.009, 0.27],
      ['Fingertip1', 0.015, 0.064, 0.009, 0.34],
      ['Thumb', 0.018, 0.05, 0.025, 0.24],
    ] as const) {
      const node = this.rightHand.getObjectByName(name)!;
      this.digits.push({ node, rest: node.position.clone(), rotation: node.quaternion.clone(),
        raised: new THREE.Vector3(x, y, z), target: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, angle)),
        thumb: name === 'Thumb' });
    }
    this.setWheelAngle(0);
  }

  /** 当前已应用到手部的方向盘跟随转角（弧度，左转为正）。 */
  get currentAngle(): number {
    return this.appliedAngle;
  }

  /** 当前右手拍向方向盘中心喇叭盖的插值进度（0 = 正常握盘，1 = 按在喇叭中心）。 */
  get hornSlamBlend(): number {
    return this.hornBlend;
  }

  get hornWindup(): number {
    return this.hornLift;
  }

  /** 手掌砸中方向盘瞬间的阻尼回弹量（0..1），可供方向盘本体的微幅抖动反馈复用。 */
  get wheelRecoil(): number {
    return this.recoil;
  }

  /** 同步方向盘转角（弧度，左转/逆时针为正），自动更新双手姿态与渐变前臂曲面。 */
  setWheelAngle(angleRad: number): void {
    const safeAngle = Number.isFinite(angleRad) ? angleRad : 0;
    if (Math.abs(safeAngle - this.wheelAngle) < 1e-4) return;
    this.wheelAngle = safeAngle;
    this.appliedAngle = clampWheelFollow(safeAngle);
    this.wheelFollowGroup.rotation.z = this.appliedAngle;
    this.wheelFollowGroup.updateMatrix();
    this.applyRightHandPose(false);
    for (const arm of this.arms) {
      this.updateArmMesh(arm);
    }
  }

  /** 推进按喇叭拍方向盘动画；短按触发完整一记拍盘，长按则紧压喇叭中心，连按可反复砸盘。 */
  updateHorn(pressed: boolean, dt: number, reducedMotion = false): void {
    const safeDt = Math.max(0, Math.min(0.1, Number.isFinite(dt) ? dt : 0));
    const justPressed = pressed && !this.hornHeld;
    this.hornHeld = pressed;

    if (justPressed) {
      this.hornActive = true;
      this.hornReturning = false;
      this.hornTime = 0;
      this.hornReturnTime = 0;
    }

    if (!this.hornActive && this.recoil < 1e-4 && this.hornBlend < 1e-4) return;

    this.hornPhase += safeDt;
    let nextBlend = 0;
    let nextLift = 0;
    let nextSquash = 0;
    let nextRecoil = 0;

    if (this.hornActive) {
      if (!this.hornReturning) {
        this.hornTime += safeDt;
        if (this.hornTime < HORN_WINDUP_SEC) {
          // 抬手蓄力：快速上扬并内收，制造清晰的拍击起手动作
          const p = this.hornTime / HORN_WINDUP_SEC;
          const ease = 1 - (1 - p) * (1 - p);
          nextBlend = ease * 0.42;
          nextLift = ease;
        } else if (this.hornTime < HORN_IMPACT_SEC) {
          // 加速猛砸：三次方加速拍向中央喇叭盖
          const p = (this.hornTime - HORN_WINDUP_SEC) / (HORN_IMPACT_SEC - HORN_WINDUP_SEC);
          const slam = p * p * p;
          nextBlend = THREE.MathUtils.lerp(0.42, 1, slam);
          nextLift = 1 - slam;
          if (p > 0.72) nextSquash = (p - 0.72) / 0.28;
        } else {
          // 砸中回弹并持续按压喇叭中心
          const sinceImpact = this.hornTime - HORN_IMPACT_SEC;
          nextBlend = 1;
          nextLift = 0;
          const damp = Math.exp(-sinceImpact * 22);
          nextSquash = damp * Math.cos(sinceImpact * 34);
          nextRecoil = damp * Math.sin(Math.min(Math.PI, sinceImpact * 30));
          if (!this.hornHeld && this.hornTime >= HORN_MIN_HOLD_SEC) {
            this.hornReturning = true;
            this.hornReturnTime = 0;
          }
        }
      } else {
        // 松手回握：带轻微弧线顺滑回到当前方向盘转角对应的 1:45 握点
        this.hornReturnTime += safeDt;
        const p = Math.min(1, this.hornReturnTime / HORN_RETURN_SEC);
        const smooth = p * p * (3 - 2 * p);
        nextBlend = 1 - smooth;
        nextLift = Math.sin(p * Math.PI) * 0.34;
        if (p >= 1) {
          this.hornActive = false;
          this.hornReturning = false;
          nextBlend = 0;
          nextLift = 0;
        }
      }
    }

    const changed =
      Math.abs(nextBlend - this.hornBlend) > 1e-4 ||
      Math.abs(nextLift - this.hornLift) > 1e-4 ||
      Math.abs(nextSquash - this.hornSquash) > 1e-4 ||
      Math.abs(nextRecoil - this.recoil) > 1e-4 ||
      (nextBlend > 0.99 && !reducedMotion);

    this.hornBlend = nextBlend;
    this.hornLift = nextLift;
    this.hornSquash = nextSquash;
    this.recoil = reducedMotion ? 0 : nextRecoil;

    if (changed) {
      this.applyRightHandPose(reducedMotion);
      this.updateArmMesh(this.arms[1]!);
    }
  }

  /** 以模拟时钟求姿态，拖回进度条时不必重放一遍动画。鸣笛优先占用右手。 */
  react(launch: CombatState['lastLaunch'], time: number, danger: boolean, reduced: boolean): void {
    const age = launch ? time - launch.at : -1;
    const active = !reduced && !this.hornActive && age >= 0 && age < 0.45;
    const blend = active ? THREE.MathUtils.smoothstep(age, 0, 0.13) * (1 - THREE.MathUtils.smoothstep(age, 0.27, 0.45)) : 0;
    const tension = danger && !reduced ? Math.sin(time * 56) * 0.0024 : 0;
    if (!blend && !this.celebration && !tension && !this.startled) return;
    this.celebration = blend;
    this.startled = tension;
    const lift = launch?.kind === 'emp' ? blend : 0;
    const s = this.handScale;
    this.wheelFollowGroup.position.y = (lift * 0.012 + tension) * s;
    this.wheelFollowGroup.position.z = this.rimOffsetZ + lift * 0.015 * s;
    this.wheelFollowGroup.updateMatrix();
    this.applyRightHandPose(reduced);
    if (lift) {
      this.rightHand.position.y += lift * 0.012 * s;
      this.rightHand.position.z += lift * 0.015 * s;
    } else if (blend) {
      this.hubPos.set(0.16 * s, 0.177 * s, this.rimOffsetZ + 0.082 * s);
      this.rightHand.position.lerp(this.hubPos, blend);
      this.hubQuat.setFromEuler(this.tmpEuler.set(-0.18, -0.3, -0.08));
      this.rightHand.quaternion.slerp(this.hubQuat, blend);
    }
    this.rightHand.position.y -= tension * s;
    for (const d of this.digits) {
      const amount = !lift && d.thumb === (launch?.kind !== 'frog') ? blend : 0;
      d.node.position.lerpVectors(d.rest, d.raised, amount);
      d.node.quaternion.slerpQuaternions(d.rotation, d.target, amount);
    }
    for (const arm of this.arms) this.updateArmMesh(arm);
  }

  private applyRightHandPose(reducedMotion: boolean): void {
    const s = this.handScale;
    const phi = Math.PI / 2 - this.gripSpread + this.appliedAngle;
    this.rimPos.set(Math.cos(phi) * this.rimRadius, Math.sin(phi) * this.rimRadius, this.rimOffsetZ);
    this.tmpEuler.set(0, 0, phi, 'XYZ');
    this.rimQuat.setFromEuler(this.tmpEuler);

    if (this.hornBlend <= 1e-4 && this.hornLift <= 1e-4) {
      this.rightHand.position.copy(this.rimPos);
      this.rightHand.quaternion.copy(this.rimQuat);
      this.rightHand.scale.setScalar(s);
      return;
    }

    // 落点位于方向盘中央喇叭盖中上部，桌面横屏与手机竖屏视角都完整可见且不挡车速表
    const pressDepth = Math.max(0, this.hornSquash) * 0.011 * s;
    const tremorX = !reducedMotion && this.hornBlend > 0.98 && this.hornHeld
      ? Math.sin(this.hornPhase * 58) * 0.0028 * s
      : 0;
    const tremorY = !reducedMotion && this.hornBlend > 0.98 && this.hornHeld
      ? Math.cos(this.hornPhase * 71) * 0.0024 * s
      : 0;
    this.hubPos.set(
      0.016 * s + tremorX,
      0.044 * s + tremorY,
      this.rimOffsetZ + 0.018 * s - pressDepth,
    );

    // 拍盘手势：平掌面向喇叭盖（-Z），抬手蓄力时微微翘腕增加喜剧张力
    const cockWrist = -this.hornLift * 0.36;
    this.tmpEuler.set(0.28 + cockWrist, -0.46, 1.16, 'XYZ');
    this.hubQuat.setFromEuler(this.tmpEuler);

    this.rightHand.position.lerpVectors(this.rimPos, this.hubPos, this.hornBlend);
    // 挥手弧线：抬高并略向驾驶员一侧提起，明显呈现“举手砸下去”的立体轨迹
    this.rightHand.position.y += this.hornLift * 0.072 * s;
    this.rightHand.position.z += this.hornLift * 0.068 * s;

    this.rightHand.quaternion.slerpQuaternions(this.rimQuat, this.hubQuat, this.hornBlend);
    // 砸中瞬间轻微弹性压扁（squash-and-stretch），强化肉乎乎奶蛙小手的打击感
    const sq = reducedMotion ? 0 : Math.max(0, this.hornSquash) * 0.09;
    this.rightHand.scale.set(s * (1 + sq), s * (1 + sq * 0.5), s * (1 - sq * 1.1));
  }

  private evalCubic(t: number, out: THREE.Vector3): THREE.Vector3 {
    const u = 1 - t;
    const uu = u * u;
    const tt = t * t;
    const b0 = uu * u;
    const b1 = 3 * uu * t;
    const b2 = 3 * u * tt;
    const b3 = tt * t;
    out.set(
      b0 * this.p0.x + b1 * this.p1.x + b2 * this.p2.x + b3 * this.p3.x,
      b0 * this.p0.y + b1 * this.p1.y + b2 * this.p2.y + b3 * this.p3.y,
      b0 * this.p0.z + b1 * this.p1.z + b2 * this.p2.z + b3 * this.p3.z,
    );
    return out;
  }

  private evalCubicTangent(t: number, out: THREE.Vector3): THREE.Vector3 {
    const u = 1 - t;
    const c0 = 3 * u * u;
    const c1 = 6 * u * t;
    const c2 = 3 * t * t;
    out.set(
      c0 * (this.p1.x - this.p0.x) + c1 * (this.p2.x - this.p1.x) + c2 * (this.p3.x - this.p2.x),
      c0 * (this.p1.y - this.p0.y) + c1 * (this.p2.y - this.p1.y) + c2 * (this.p3.y - this.p2.y),
      c0 * (this.p1.z - this.p0.z) + c1 * (this.p2.z - this.p1.z) + c2 * (this.p3.z - this.p2.z),
    );
    if (out.lengthSq() < 1e-10) out.set(0, 0, -1);
    else out.normalize();
    return out;
  }

  private updateArmMesh(arm: DynamicArm): void {
    const hand = arm.side < 0 ? this.leftHand : this.rightHand;
    hand.updateMatrix();
    // 把手腕挂点变换到 CockpitDriverHands 局部坐标（左手随 wheelFollowGroup，右手直接挂在 root 下）
    this.wristLocal.copy(arm.wristAnchor.position).applyMatrix4(hand.matrix);
    this.wristBackDir
      .set(arm.side * 0.28, -0.46, 0.84)
      .normalize()
      .transformDirection(hand.matrix);
    if (arm.side < 0) {
      this.wristLocal.applyMatrix4(this.wheelFollowGroup.matrix);
      this.wristBackDir.transformDirection(this.wheelFollowGroup.matrix);
    }

    const s = this.handScale;
    this.p0.copy(arm.shoulder);
    this.p3.copy(this.wristLocal);
    // 手肘外扩并随手腕高度轻柔联动，避免大幅转弯时僵直或穿进仪表台
    this.p1.set(
      arm.shoulder.x * 0.72 + this.p3.x * 0.36 + arm.side * 0.055 * s,
      arm.shoulder.y * 0.62 + this.p3.y * 0.38 - 0.055 * s,
      arm.shoulder.z * 0.56 + this.p3.z * 0.44,
    );
    this.p2
      .copy(this.p3)
      .addScaledVector(this.wristBackDir, 0.115 * s);
    // 确保手腕段始终向驾驶员方向自然伸出，不穿入方向盘前方
    this.p2.z = Math.max(this.p2.z, this.p3.z + 0.055 * s);

    // 平行输运标架（无 Frenet 拐点翻转扭曲）
    this.evalCubicTangent(0, this.tan);
    this.prevTan.copy(this.tan);
    this.normal.crossVectors(this.upRef, this.tan);
    if (this.normal.lengthSq() < 1e-6) this.normal.set(1, 0, 0);
    else this.normal.normalize();
    this.binormal.crossVectors(this.tan, this.normal).normalize();

    const posArr = arm.positions;
    for (let i = 0; i <= ARM_SEGS; i++) {
      const t = i / ARM_SEGS;
      this.evalCubic(t, this.pt);
      if (i > 0) {
        this.evalCubicTangent(t, this.tan);
        this.rotQuat.setFromUnitVectors(this.prevTan, this.tan);
        this.normal.applyQuaternion(this.rotQuat).normalize();
        this.binormal.crossVectors(this.tan, this.normal).normalize();
        this.prevTan.copy(this.tan);
      }

      // 胖嘟嘟的奶蛙前臂半径：靠近肩部饱满，手腕处与 wristCuff 等径无缝融合
      const radius = (THREE.MathUtils.lerp(0.044, 0.0255, Math.pow(t, 0.82))
        + 0.0055 * Math.sin(t * Math.PI)) * s;

      for (let j = 0; j <= ARM_RADIAL; j++) {
        const theta = (j / ARM_RADIAL) * Math.PI * 2;
        const cos = Math.cos(theta);
        const sin = Math.sin(theta);
        this.vPos
          .copy(this.pt)
          .addScaledVector(this.normal, cos * radius)
          .addScaledVector(this.binormal, sin * radius);
        const idx = (i * (ARM_RADIAL + 1) + j) * 3;
        posArr[idx] = this.vPos.x;
        posArr[idx + 1] = this.vPos.y;
        posArr[idx + 2] = this.vPos.z;
      }
    }

    (arm.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    arm.geometry.computeVertexNormals();
  }
}
