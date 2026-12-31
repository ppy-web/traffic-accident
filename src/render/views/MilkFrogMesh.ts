import * as THREE from 'three';
import type { GLTFAsset } from '@xviewer.js/core';

// 车库和驾驶员各有独立骨架。批量发射的道具只需同一 GLB 的静态网格。
let restPose: THREE.Group | undefined;
export function installFrog(asset: GLTFAsset): void {
  const group = new THREE.Group();
  asset.scene.updateMatrixWorld();
  asset.scene.traverse(o => {
    if (!(o instanceof THREE.SkinnedMesh)) return;
    if (o.material instanceof THREE.MeshStandardMaterial) {
      // 双侧车漆灯箱会把暖黄冲成米白，压低皮肤的环境反射。
      o.material.envMapIntensity = .36;
      o.material.side = THREE.FrontSide;
      if (o.name === 'MilkFrogBody') o.material.color.setRGB(.93,.69,.48);
    }
    const mesh = new THREE.Mesh(o.geometry, o.material);
    mesh.name = o.name;
    mesh.applyMatrix4(o.matrixWorld);
    group.add(mesh);
  });
  if (!group.children.length || !asset.scene.getObjectByName('Palm_L')) throw Error('Missing frog rig');
  restPose = group;
}

const YELLOW_HEX = 0xf6c43e;
const BROWN_HEX = 0x5b3e1d;

/** 懒加载并缓存躯干贴图，把暖蛋黄与圆润淡奶油椭圆肚皮无缝画在梨形 UV 上（零穿模硬边）。 */
let cachedTorsoMat: THREE.MeshStandardMaterial | undefined;
function getTorsoMaterial(): THREE.MeshStandardMaterial {
  if (cachedTorsoMat) return cachedTorsoMat;
  if (typeof document !== 'undefined') {
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#f6c43e';
      ctx.fillRect(0, 0, size, size);
      // 柔边淡奶油椭圆肚皮：正面朝 +Z，对应 UV 的 u = 0.5
      ctx.save();
      ctx.translate(size * 0.5, size * 0.59);
      const rx = size * 0.145;
      const ry = size * 0.215;
      const grad = ctx.createRadialGradient(0, 0, rx * 0.86, 0, 0, rx * 1.06);
      grad.addColorStop(0, '#ecd3a2');
      grad.addColorStop(0.76, '#ecd3a2');
      grad.addColorStop(1, '#f6c43e');
      ctx.scale(1, ry / rx);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, rx * 1.06, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      const map = new THREE.CanvasTexture(canvas);
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 4;
      cachedTorsoMat = new THREE.MeshStandardMaterial({
        map,
        roughness: 0.78,
        metalness: 0.02,
      });
      return cachedTorsoMat;
    }
  }
  cachedTorsoMat = new THREE.MeshStandardMaterial({
    color: YELLOW_HEX,
    roughness: 0.78,
    metalness: 0.02,
  });
  return cachedTorsoMat;
}

const limbMat = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.78,
  metalness: 0.02,
  side: THREE.DoubleSide,
});
const brownMat = new THREE.MeshStandardMaterial({
  color: BROWN_HEX,
  roughness: 0.76,
  metalness: 0.02,
});
const eyeGreenMat = new THREE.MeshStandardMaterial({
  color: 0x6da859,
  roughness: 0.45,
  metalness: 0.02,
});
const pupilMat = new THREE.MeshStandardMaterial({
  color: 0x101210,
  roughness: 0.12,
  metalness: 0.08,
});
const glintMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
const mouthMat = new THREE.MeshStandardMaterial({
  color: 0x3b2611,
  roughness: 0.7,
});

/** 构造平滑变半径弯曲手臂，清晰绕过圆滚肚皮外侧，并赋予暖黄→巧克力棕顶点色渐变。 */
function buildTaperedArm(sign: -1 | 1): THREE.BufferGeometry {
  // 肚皮在 y≈1.15 处半宽≈0.63、前凸 z≈0.66，手臂从肩内侧圆润长出，沿外弧自然环绕到肚皮前两侧
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.24 * sign, 1.66, -0.02),
    new THREE.Vector3(0.51 * sign, 1.50, 0.11),
    new THREE.Vector3(0.64 * sign, 1.33, 0.35),
    new THREE.Vector3(0.54 * sign, 1.24, 0.56),
    new THREE.Vector3(0.35 * sign, 1.21, 0.66),
  ]);
  const segs = 18;
  const radial = 14;
  const frames = curve.computeFrenetFrames(segs, false);
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const cYellow = new THREE.Color(YELLOW_HEX);
  const cBrown = new THREE.Color(BROWN_HEX);
  const cTmp = new THREE.Color();
  const pt = new THREE.Vector3();
  const vPos = new THREE.Vector3();

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(t, pt);
    // 肩部浑圆饱满融入躯干，肘部微粗，手腕温和收圆
    const radius = THREE.MathUtils.lerp(0.145, 0.090, Math.pow(t, 0.85))
      + 0.018 * Math.sin(t * Math.PI);
    const blend = THREE.MathUtils.smoothstep(t, 0.66, 0.96);
    cTmp.copy(cYellow).lerp(cBrown, blend);
    const N = frames.normals[i]!;
    const B = frames.binormals[i]!;

    for (let j = 0; j <= radial; j++) {
      const theta = (j / radial) * Math.PI * 2;
      const cos = Math.cos(theta);
      const sin = Math.sin(theta);
      vPos.copy(pt)
        .addScaledVector(N, cos * radius)
        .addScaledVector(B, sin * radius);
      positions.push(vPos.x, vPos.y, vPos.z);
      colors.push(cTmp.r, cTmp.g, cTmp.b);
      if (i < segs && j < radial) {
        const a = i * (radial + 1) + j;
        const b = (i + 1) * (radial + 1) + j;
        // 外法线朝外的正确绕序
        indices.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** 构造平滑梨形躯干（36 边旋转体，正面朝 +Z，u=0.5 精确对准 +Z 肚皮中心）。 */
function buildTorsoGeometry(): THREE.BufferGeometry {
  // 轮廓 [半径, 高度]，圆润可爱的头顶穹顶、柔和外展肩颈、圆滚下腹与饱满圆臀
  const profile: readonly (readonly [number, number])[] = [
    [0.00, 0.54],
    [0.18, 0.55],
    [0.34, 0.61],
    [0.47, 0.72],
    [0.57, 0.87],
    [0.62, 1.04],
    [0.625, 1.20],
    [0.59, 1.37],
    [0.52, 1.53],
    [0.43, 1.68],
    [0.34, 1.82],
    [0.275, 1.96],
    [0.235, 2.09],
    [0.215, 2.20],
    [0.188, 2.30],
    [0.150, 2.36],
    [0.098, 2.392],
    [0.045, 2.404],
    [0.00, 2.408],
  ];
  const geo = new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)),
    36,
    -Math.PI,
    Math.PI * 2,
  );
  const pos = geo.getAttribute('position');
  const uv = geo.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const headForward = Math.max(0, y - 1.65) * 0.16;
    const bellyPush = 0.08 * Math.exp(-(((y - 1.08) / 0.42) ** 2)) * (z > 0 ? 1 : 0.45);
    const snout = z > 0.05
      ? 0.052 * Math.exp(-(((y - 2.13) / 0.065) ** 2)) * Math.exp(-((x / 0.14) ** 2))
      : 0;
    const newZ = z + headForward + bellyPush + snout;
    pos.setXYZ(i, x * 1.01, y, newZ * 0.96);

    const u = 0.5 + Math.atan2(x, newZ) / (Math.PI * 2);
    const v = THREE.MathUtils.clamp((y - 0.54) / (2.408 - 0.54), 0, 1);
    uv.setXY(i, u, v);
  }
  geo.computeVertexNormals();
  return geo;
}

/** 构造粗短渐变小腿（脚踝处平滑过渡到巧克力棕）。 */
function buildLegGeometry(): THREE.BufferGeometry {
  const geo = new THREE.LatheGeometry([
    new THREE.Vector2(0.085, 0.06),
    new THREE.Vector2(0.082, 0.16),
    new THREE.Vector2(0.115, 0.34),
    new THREE.Vector2(0.168, 0.54),
    new THREE.Vector2(0.215, 0.78),
  ], 20);
  const pos = geo.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);
  const cYellow = new THREE.Color(YELLOW_HEX);
  const cBrown = new THREE.Color(BROWN_HEX);
  const cTmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const blend = 1 - THREE.MathUtils.smoothstep(y, 0.12, 0.42);
    cTmp.copy(cYellow).lerp(cBrown, blend);
    colors[i * 3] = cTmp.r;
    colors[i * 3 + 1] = cTmp.g;
    colors[i * 3 + 2] = cTmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

const torsoGeo = buildTorsoGeometry();
const legGeo = buildLegGeometry();
const armLeftGeo = buildTaperedArm(-1);
const armRightGeo = buildTaperedArm(1);
const eyeGeo = new THREE.SphereGeometry(1, 20, 14);
const pupilGeo = new THREE.SphereGeometry(1, 16, 12);
const glintGeo = new THREE.SphereGeometry(1, 8, 6);
const palmGeo = new THREE.SphereGeometry(1, 14, 10);
const fingerGeo = new THREE.CapsuleGeometry(0.032, 0.105, 6, 10);
const thumbGeo = new THREE.CapsuleGeometry(0.030, 0.068, 6, 10);
const footBaseGeo = new THREE.SphereGeometry(1, 16, 10);
const toeGeo = new THREE.CapsuleGeometry(0.056, 0.115, 6, 10);
const mouthGeo = new THREE.CapsuleGeometry(0.009, 0.118, 4, 8).rotateZ(Math.PI / 2);

/**
 * 黄色梨形生物（奶蛙）程序化 3D 模型。
 * 对照四视图比例：正面朝 +Z，足底严格贴 y = 0，总高 2.4 m。
 */
export class MilkFrogMesh extends THREE.Group {
  constructor() {
    super();
    if (restPose) {
      this.add(restPose.clone());
      return;
    }

    // 梨形主体（含无缝淡奶油肚皮贴图）
    const body = new THREE.Mesh(torsoGeo, getTorsoMaterial());
    body.name = 'MilkFrogBody';
    this.add(body);

    // 呆萌横向细小平嘴（精确嵌贴吻部表皮前沿：y=2.115 处表皮 z≈0.335）
    const mouth = new THREE.Mesh(mouthGeo, mouthMat);
    mouth.position.set(0, 2.112, 0.326);
    this.add(mouth);

    // 左右对称部件：眼、渐变臂、4 指棕手、渐变腿、3 趾平底棕蹼足
    for (const sign of [-1, 1] as const) {
      // 草绿眼眶 + 高光黑瞳 + 小白高光点
      const eyeGroup = new THREE.Group();
      eyeGroup.position.set(sign * 0.128, 2.248, 0.256);
      eyeGroup.rotation.y = sign * 0.24;

      const eye = new THREE.Mesh(eyeGeo, eyeGreenMat);
      eye.scale.set(0.070, 0.074, 0.054);
      eyeGroup.add(eye);

      const pupil = new THREE.Mesh(pupilGeo, pupilMat);
      pupil.scale.set(0.038, 0.044, 0.025);
      pupil.position.set(0, -0.002, 0.040);
      eyeGroup.add(pupil);

      const glint = new THREE.Mesh(glintGeo, glintMat);
      glint.scale.setScalar(0.010);
      glint.position.set(-sign * 0.012, 0.016, 0.060);
      eyeGroup.add(glint);
      this.add(eyeGroup);

      // 胖嘟嘟渐变手臂（绕过圆肚外侧）
      const arm = new THREE.Mesh(sign < 0 ? armLeftGeo : armRightGeo, limbMat);
      this.add(arm);

      // 圆润深棕手掌 + 4 根饱满胶囊短手指（无缝衔接手腕，轻放在奶油肚皮两侧表皮外）
      const hand = new THREE.Group();
      hand.position.set(sign * 0.34, 1.21, 0.656);
      hand.rotation.y = sign * 0.26;
      const palm = new THREE.Mesh(palmGeo, brownMat);
      palm.scale.set(0.106, 0.095, 0.078);
      hand.add(palm);

      // 上方微翘短拇指
      const thumb = new THREE.Mesh(thumbGeo, brownMat);
      thumb.position.set(-sign * 0.052, 0.088, 0.012);
      thumb.rotation.z = sign * 0.62;
      hand.add(thumb);

      // 3 根弧形水平并排小胖指
      for (let i = 0; i < 3; i++) {
        const finger = new THREE.Mesh(fingerGeo, brownMat);
        const yOff = (1 - i) * 0.052 - 0.012;
        finger.position.set(-sign * (0.098 - i * 0.008), yOff, 0.018 + (i === 1 ? 0.010 : 0));
        finger.rotation.z = Math.PI / 2 + sign * (0.06 - i * 0.14);
        hand.add(finger);
      }
      this.add(hand);

      // 粗短渐变小腿
      const leg = new THREE.Mesh(legGeo, limbMat);
      leg.position.set(sign * 0.255, 0, -0.02);
      this.add(leg);

      // 宽厚圆润平底棕蹼足（足底严格压平贴 y = 0）
      const foot = new THREE.Group();
      foot.position.set(sign * 0.275, 0, 0.03);

      const heel = new THREE.Mesh(footBaseGeo, brownMat);
      heel.scale.set(0.145, 0.082, 0.175);
      heel.position.set(0, 0.062, -0.01);
      foot.add(heel);

      // 3 根微张的饱满光滑胶囊脚趾
      for (const toeIdx of [-1, 0, 1]) {
        const toe = new THREE.Mesh(toeGeo, brownMat);
        const splay = toeIdx * 0.30 + sign * 0.06;
        toe.rotation.x = Math.PI / 2;
        toe.rotation.z = -splay;
        toe.position.set(
          Math.sin(splay) * 0.135,
          0.056,
          0.145 - Math.abs(toeIdx) * 0.018,
        );
        foot.add(toe);
      }
      this.add(foot);
    }

    // 把足底整体对齐 y = 0，确保任何状态下脚底严丝合缝贴地
    const box = new THREE.Box3().setFromObject(this);
    if (box.min.y !== 0) {
      for (const child of this.children) {
        child.position.y -= box.min.y;
      }
    }
  }

  bounce(age: number, reduced: boolean): void {
    const t = (age * 3.15) % 1;
    const lift = 4 * t * (1 - t);
    const stretch = reduced ? 0 : .38 * lift - .26 * Math.pow(1 - lift, 3);
    const base = 1.9;
    this.scale.set(base * (1 - stretch * .46), base * (1 + stretch), base * (1 - stretch * .46));
    this.position.y = .05 + lift * (reduced ? 1.1 : 4.2);
    this.rotation.x = reduced ? 0 : -.24 * Math.sin(t * 2 * Math.PI);
  }
}
