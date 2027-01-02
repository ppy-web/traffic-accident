import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { RoadHazard } from '../../core/types';
import { HIGHWAY_SPEC } from '../../core/world/HighwayConfig';
import { applyRoadCurveToMaterial, sampleRoadCurveAtWorldZ, type RoadCurveSample } from '../effects/RoadCurveShader';

function paintGeo(geo: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const nonIndexed = geo.index ? geo.toNonIndexed() : geo;
  nonIndexed.deleteAttribute('uv');
  const count = nonIndexed.getAttribute('position').count;
  const col = new THREE.Color(hex);
  const arr = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) col.toArray(arr, i * 3);
  nonIndexed.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return nonIndexed;
}

/** D 险情：金属破胎钉带（横铺车道、银灰尖刺 + 黄黑警示端头） */
function buildNailsMesh(): THREE.Mesh {
  const parts: THREE.BufferGeometry[] = [];
  // 金属条底座
  const bar = new THREE.BoxGeometry(2.85, 0.045, 0.42);
  bar.translate(0, 0.024, 0);
  parts.push(paintGeo(bar, 0x2c3338));

  const bar2 = new THREE.BoxGeometry(2.75, 0.036, 0.28);
  bar2.translate(0, 0.02, -0.58);
  parts.push(paintGeo(bar2, 0x374046));

  // 黄黑高可见端头
  for (const side of [-1.42, 1.42]) {
    const cap = new THREE.BoxGeometry(0.22, 0.085, 0.56);
    cap.translate(side, 0.045, 0);
    parts.push(paintGeo(cap, 0xffc107));
    const cap2 = new THREE.BoxGeometry(0.16, 0.07, 0.34);
    cap2.translate(side * 0.96, 0.038, -0.58);
    parts.push(paintGeo(cap2, 0xd32f2f));
  }

  // 两排交错银亮三角尖钉
  for (let i = -9; i <= 9; i++) {
    const x = i * 0.145;
    const spike1 = new THREE.ConeGeometry(0.036, 0.17, 5);
    spike1.translate(x, 0.125, (i % 2) * 0.12 - 0.06);
    parts.push(paintGeo(spike1, 0xe8f0f6));
    if (i % 2 === 0) {
      const spike2 = new THREE.ConeGeometry(0.034, 0.15, 5);
      spike2.translate(x, 0.11, -0.58);
      parts.push(paintGeo(spike2, 0xd8e4ec));
    }
  }

  const mesh = new THREE.Mesh(
    mergeGeometries(parts),
    new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.72, roughness: 0.28 }),
  );
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** D 险情专属：钉子所在车道的红色警示提示带（提前几十米醒目提示玩家换道躲避） */
function buildRedLaneHintMesh(): THREE.Mesh {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const g = canvas.getContext('2d')!;
  g.clearRect(0, 0, 256, 512);

  // 柔和红色预警渐变底带（靠近钉子一端更浓，远端柔和淡出）
  const grad = g.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.0, 'rgba(255, 38, 38, 0.56)');
  grad.addColorStop(0.22, 'rgba(255, 42, 42, 0.42)');
  grad.addColorStop(0.75, 'rgba(255, 32, 32, 0.22)');
  grad.addColorStop(1.0, 'rgba(255, 24, 24, 0.0)');
  g.fillStyle = grad;
  g.fillRect(10, 0, 236, 512);

  // 两侧高对比度红色警示边线
  g.fillStyle = 'rgba(255, 70, 56, 0.92)';
  g.fillRect(10, 0, 12, 470);
  g.fillRect(234, 0, 12, 470);

  // 重复的红色警示斜纹与“×”危险标识
  g.strokeStyle = 'rgba(255, 232, 224, 0.85)';
  g.lineWidth = 8;
  for (let y = 34; y < 440; y += 78) {
    g.beginPath();
    g.moveTo(48, y + 26);
    g.lineTo(128, y);
    g.lineTo(208, y + 26);
    g.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = applyRoadCurveToMaterial(new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    toneMapped: false,
    side: THREE.DoubleSide,
  }));
  const stripLen = 62;
  const plane = new THREE.PlaneGeometry(HIGHWAY_SPEC.laneWidth * 0.9, stripLen, 2, 16);
  plane.rotateX(-Math.PI / 2);
  // 钉子位于前方，提示带从钉子位置向玩家来车方向（+Z）延伸 58 米
  plane.translate(0, 0.036, stripLen * 0.5 - 3.5);
  const mesh = new THREE.Mesh(plane, mat);
  mesh.renderOrder = 2;
  mesh.frustumCulled = false;
  return mesh;
}

/** K 险情变体 1：高辨识度大号亮黄香蕉皮 */
function buildBananaMesh(): THREE.Mesh {
  const parts: THREE.BufferGeometry[] = [];
  // 中心果蒂
  const stem = new THREE.CylinderGeometry(0.08, 0.12, 0.24, 8);
  stem.translate(0, 0.42, 0);
  parts.push(paintGeo(stem, 0x5c3a1e));

  // 四瓣向外弧形翻开的亮黄香蕉皮
  for (let i = 0; i < 4; i++) {
    const angle = (i * Math.PI) / 2 + 0.35;
    const upper = new THREE.BoxGeometry(0.24, 0.075, 0.62);
    upper.rotateX(0.45);
    upper.translate(0, 0.24, 0.28);
    upper.rotateY(angle);
    parts.push(paintGeo(upper, i % 2 === 0 ? 0xffd60a : 0xffc300));

    const tip = new THREE.BoxGeometry(0.18, 0.06, 0.44);
    tip.rotateX(-0.18);
    tip.translate(0, 0.08, 0.72);
    tip.rotateY(angle);
    parts.push(paintGeo(tip, 0xffe14d));

    const inner = new THREE.BoxGeometry(0.16, 0.04, 0.46);
    inner.rotateX(0.35);
    inner.translate(0, 0.16, 0.34);
    inner.rotateY(angle);
    parts.push(paintGeo(inner, 0xfff3b0));
  }

  const mesh = new THREE.Mesh(
    mergeGeometries(parts),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.06 }),
  );
  mesh.castShadow = true;
  return mesh;
}

/** K 险情变体 2：大片高反光积水潭 */
function buildPuddleMesh(): THREE.Mesh {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const g = canvas.getContext('2d')!;
  g.clearRect(0, 0, 256, 512);

  const drawBlob = (cx: number, cy: number, rx: number, ry: number, alpha: number, color: string) => {
    g.save();
    g.translate(cx, cy);
    g.scale(1, ry / rx);
    const grad = g.createRadialGradient(0, 0, rx * 0.12, 0, 0, rx);
    grad.addColorStop(0, color);
    grad.addColorStop(0.72, color);
    grad.addColorStop(1, 'rgba(30, 82, 128, 0)');
    g.globalAlpha = alpha;
    g.fillStyle = grad;
    g.beginPath();
    g.arc(0, 0, rx, 0, Math.PI * 2);
    g.fill();
    g.restore();
  };

  drawBlob(128, 256, 108, 224, 0.88, 'rgba(34, 98, 152, 0.92)');
  drawBlob(104, 170, 74, 130, 0.65, 'rgba(66, 158, 214, 0.85)');
  drawBlob(148, 336, 78, 135, 0.65, 'rgba(54, 138, 196, 0.85)');

  // 亮白天空反光波纹
  g.strokeStyle = 'rgba(218, 245, 255, 0.65)';
  g.lineWidth = 4;
  for (let i = 0; i < 6; i++) {
    g.beginPath();
    g.ellipse(128 + (i % 2 ? 14 : -14), 100 + i * 62, 52 - (i % 3) * 10, 14, 0, 0, Math.PI * 2);
    g.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    transparent: true,
    roughness: 0.08,
    metalness: 0.45,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const geo = new THREE.PlaneGeometry(3.2, 9.2);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0.032;
  return mesh;
}

/** K 险情变体 3：路面白色积雪与暗冰带 */
function buildSnowMesh(): THREE.Mesh {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const g = canvas.getContext('2d')!;
  g.clearRect(0, 0, 256, 512);

  const patch = (cx: number, cy: number, rx: number, ry: number, col: string) => {
    g.save();
    g.translate(cx, cy);
    g.scale(1, ry / rx);
    const grad = g.createRadialGradient(0, 0, rx * 0.2, 0, 0, rx);
    grad.addColorStop(0, col);
    grad.addColorStop(0.78, col);
    grad.addColorStop(1, 'rgba(218, 240, 255, 0)');
    g.fillStyle = grad;
    g.beginPath();
    g.arc(0, 0, rx, 0, Math.PI * 2);
    g.fill();
    g.restore();
  };

  patch(128, 256, 118, 240, 'rgba(232, 246, 255, 0.95)');
  patch(95, 160, 82, 130, 'rgba(250, 253, 255, 0.96)');
  patch(160, 340, 84, 138, 'rgba(200, 232, 250, 0.92)');

  // 冰晶高亮条纹
  g.strokeStyle = 'rgba(255, 255, 255, 0.85)';
  g.lineWidth = 5;
  for (let i = 0; i < 8; i++) {
    const y = 70 + i * 52;
    g.beginPath();
    g.moveTo(48 + (i % 2) * 18, y);
    g.lineTo(204 - (i % 3) * 16, y + 14);
    g.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    transparent: true,
    roughness: 0.16,
    metalness: 0.22,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const geo = new THREE.PlaneGeometry(3.4, 11.2);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0.034;
  return mesh;
}

interface HazardSlot {
  root: THREE.Group;
  nails: THREE.Mesh;
  redLane: THREE.Mesh;
  banana: THREE.Mesh;
  puddle: THREE.Mesh;
  snow: THREE.Mesh;
}

/**
 * 渲染 D（钉子 + 红色车道提示带）与 K（香蕉皮 / 积水 / 积雪）路面可躲避障碍物。
 * 最多同时支持 2 组障碍物（匹配 L 多重险情并发上限）。
 */
export class RoadHazardView {
  readonly root = new THREE.Group();
  private readonly slots: HazardSlot[] = [];
  private readonly curve: RoadCurveSample = { dx: 0, dy: 0, yaw: 0, pitch: 0, bank: 0 };

  constructor() {
    for (let i = 0; i < 2; i++) {
      const slotRoot = new THREE.Group();
      slotRoot.visible = false;
      const nails = buildNailsMesh();
      const redLane = buildRedLaneHintMesh();
      const banana = buildBananaMesh();
      const puddle = buildPuddleMesh();
      const snow = buildSnowMesh();
      // 红色预警带长达 62m，直接挂在 root 下靠 GPU 弯道着色器贴地；其余近距单点障碍由 slotRoot 精准贴合。
      slotRoot.add(nails, banana, puddle, snow);
      this.root.add(slotRoot, redLane);
      this.slots.push({ root: slotRoot, nails, redLane, banana, puddle, snow });
    }
  }

  update(hazards: readonly RoadHazard[], origin: number, playerS: number, simTime: number, reducedMotion = false): void {
    const pulse = reducedMotion ? 0.85 : 0.62 + 0.34 * (0.5 + 0.5 * Math.sin(simTime * 11));
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i]!;
      const hz = hazards[i];
      if (!hz || Math.abs(hz.s - playerS) > 360) {
        slot.root.visible = false;
        slot.redLane.visible = false;
        continue;
      }
      const wz = origin - hz.s;
      sampleRoadCurveAtWorldZ(wz, this.curve);
      const roadX = THREE.MathUtils.clamp(hz.x, -18, 18);
      slot.root.visible = true;
      slot.root.position.set(hz.x + this.curve.dx, this.curve.dy + roadX * this.curve.bank, wz);
      slot.root.rotation.set(this.curve.pitch, -this.curve.yaw, this.curve.bank, 'YXZ');
      slot.nails.visible = hz.kind === 'nails';
      slot.redLane.visible = hz.kind === 'nails' && !!hz.redLaneHint;
      slot.redLane.position.set(hz.x, 0, wz);
      slot.banana.visible = hz.kind === 'banana';
      slot.puddle.visible = hz.kind === 'puddle';
      slot.snow.visible = hz.kind === 'snow';
      if (slot.redLane.visible) {
        (slot.redLane.material as THREE.MeshBasicMaterial).opacity = pulse;
      }
      if (slot.banana.visible) {
        slot.banana.rotation.y = simTime * 0.4;
      }
    }
  }
}
