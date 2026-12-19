import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { GLTFAsset, Viewer } from '@xviewer.js/core';
import { vehicleGlass } from './vehicleGlass';
import type { ModelMode } from '../../app/UIStore';
import { BodyDamage } from '../effects/BodyDamage';
import type { Damage } from '../../core/Simulation';
import type { VehiclePose } from '../../core/types';

export const PLAYER_EXTERIOR_LAYER = 2;

/**
 * 玩家车辆视图（对应 doc/architecture.md §5.1 & §5.12）
 * - 支持通过 xviewer ResourceManager + 站内 Draco 解码器加载写实 GLB 车模
 * - 内置本地程序化简化蓝灰轿车，作为加载失败降级或一键切换对照（plan.md §8.2）
 * - 座舱数字仪表读取与 HUD 完全同一份 speedKmh（plan.md T05）
 */
export class CarView {
  readonly root = new THREE.Group();
  private readonly contact = new THREE.Group();
  private readonly glbWrapper = new THREE.Group();
  private readonly fallbackGroup = new THREE.Group();
  private readonly cockpitRig = new THREE.Group();
  private readonly fallbackWheels: THREE.Group[] = [];
  private readonly bodyDamage = new BodyDamage(this.cockpitRig);
  private readonly brakeMaterials: THREE.MeshStandardMaterial[] = [];

  private steeringWheelMesh: THREE.Object3D | null = null;
  private gaugeCanvas: HTMLCanvasElement;
  private gaugeCtx: CanvasRenderingContext2D;
  private gaugeTexture: THREE.CanvasTexture;
  private lastGaugeSpeed = -1;

  private glbReady = false;
  private mode: ModelMode = 'fallback';

  private readonly tmpPrevPos = new THREE.Vector3();
  private readonly tmpNextPos = new THREE.Vector3();
  private readonly tmpPrevQuat = new THREE.Quaternion();
  private readonly tmpNextQuat = new THREE.Quaternion();

  constructor() {
    this.root.name = 'PlayerCarRoot';
    this.root.add(this.glbWrapper);
    this.root.add(this.fallbackGroup);
    this.root.add(this.cockpitRig);

    this.gaugeCanvas = document.createElement('canvas');
    this.gaugeCanvas.width = 256;
    this.gaugeCanvas.height = 128;
    const ctx = this.gaugeCanvas.getContext('2d');
    if (!ctx) throw new Error('无法创建驾驶舱仪表 2D 画布上下文');
    this.gaugeCtx = ctx;
    this.gaugeTexture = new THREE.CanvasTexture(this.gaugeCanvas);
    this.gaugeTexture.colorSpace = THREE.SRGBColorSpace;
    this.redrawGauge(80);

    // 近地接触阴影在关闭动态阴影的移动档仍可见。
    const mask = document.createElement('canvas');
    mask.width = mask.height = 64;
    const pen = mask.getContext('2d')!;
    pen.shadowBlur = 8;
    pen.shadowColor = 'black';
    pen.fillRect(8, 9, 48, 46);
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 5.1),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(mask), transparent: true, opacity: 0.55, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.name = 'ContactShadow';
    this.contact.add(shadow);
    this.root.add(this.contact);

    this.buildFallbackSedan();
    this.bodyDamage.bind(this.fallbackGroup,this.root);
    this.buildCockpitInterior();
    this.setMode('fallback');
  }

  get isGlbLoaded(): boolean {
    return this.glbReady;
  }

  get currentMode(): ModelMode {
    return this.mode;
  }

  async loadGlbModel(viewer: Viewer, url: string): Promise<boolean> {
    // 加载外观时准备座舱材质，避免第一次按 C 才编译仪表、玻璃和内饰。
    void viewer.compiler.add(this.cockpitRig).catch(error => console.warn('[Cockpit precompile]', error));
    try {
      const asset = await viewer.resources.load<GLTFAsset>({ url });
      const holder = this.addModel(asset.scene, false);
      await viewer.compiler.add(holder);

      this.glbReady = true;
      this.setMode('glb');
      return true;
    } catch (err) {
      console.warn('[CarView] 写实 GLB 车模加载失败，已自动切换为本地简化车辆模型：', err);
      this.glbReady = false;
      this.setMode('fallback');
      return false;
    }
  }

  private addModel(template: THREE.Object3D, lowDetail: boolean): THREE.Group {
    const scene = template.clone();

    // CarConcept.glb 原生车头朝 +Z，绕 Y 轴旋转 180° 对齐本项目 −Z 前进方向
    const holder = new THREE.Group();
    holder.add(scene);
    holder.rotation.y = Math.PI;

    // 统一等比缩放（保留车轮正圆）并对齐底盘高度，使轮胎贴地
    const box = new THREE.Box3().setFromObject(holder, true);
    const size = new THREE.Vector3();
    box.getSize(size);

    const targetLength = 4.4;
    const uniformScale = size.z > 0.1 ? targetLength / size.z : 1;
    holder.scale.setScalar(uniformScale);

    // 缩放后重新计算包围盒以居中 X/Z 并将轮胎底部放至底盘下沿（−0.62 m）
    holder.updateMatrixWorld(true);
    const scaledBox = new THREE.Box3().setFromObject(holder, true);
    const scaledCenter = new THREE.Vector3();
    scaledBox.getCenter(scaledCenter);
    holder.position.set(-scaledCenter.x, -scaledBox.min.y - 0.62, -scaledCenter.z);

    holder.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        if (obj.material instanceof THREE.MeshPhysicalMaterial && obj.material.transmission > 0) {
          obj.material = vehicleGlass();
        }
        if (lowDetail && obj.name.startsWith('Interior')) obj.visible = false;
        obj.castShadow = true;
        obj.receiveShadow = true;
        // 让外车身在第一人称后视镜相机中可按需过滤，默认主相机渲染层 0 + 外观层 2
        obj.layers.enable(PLAYER_EXTERIOR_LAYER);

        if (/taillight|brake$/i.test(obj.name)) {
          const mat = obj.material.clone();
          obj.material = mat;
          if (mat instanceof THREE.MeshStandardMaterial) {
            mat.emissive.setHex(0xe51c17);
          }
        }
      }
    });

    this.glbWrapper.add(holder);
    this.glbWrapper.position.y = -0.115;
    this.bodyDamage.bind(holder, this.root);
    holder.traverse(node => {
      if (node instanceof THREE.Mesh && /taillight|brake$/i.test(node.name) &&
          node.material instanceof THREE.MeshStandardMaterial) this.brakeMaterials.push(node.material);
    });
    return holder;
  }

  /** 复用车流已加载的轻量版车模，共享贴图和几何，尾灯、车损材质独立。 */
  addLightModel(template: THREE.Group): void {
    if (!this.glbReady) return;
    this.addModel(template, true).visible = false;
  }

  setDetail(reduced: boolean): void {
    const [high, low] = this.glbWrapper.children;
    if (!high || !low) return;
    high.visible = !reduced;
    low.visible = reduced;
  }

  setMode(mode: ModelMode): void {
    if (mode === 'glb' && !this.glbReady) {
      this.mode = 'fallback';
    } else {
      this.mode = mode;
    }
    this.glbWrapper.visible = this.mode === 'glb';
    this.fallbackGroup.visible = this.mode === 'fallback';
  }

  setCameraPerspective(isCockpit: boolean): void {
    // 驾驶舱视角显示内置方向盘与同步数字仪表，并隐藏外部车壳防止遮挡视野
    this.cockpitRig.visible = isCockpit;
    this.contact.visible = !isCockpit;
    if (isCockpit) {
      this.glbWrapper.visible = false;
      this.fallbackGroup.visible = false;
    } else {
      this.glbWrapper.visible = this.mode === 'glb';
      this.fallbackGroup.visible = this.mode === 'fallback';
    }
  }

  /** 在加载遮罩下提交一次座舱绘制。部分显卡要到第一次 draw 才完成程序链接。 */
  warmCockpit(viewer: Viewer): void {
    const renderer = viewer.renderer;
    const scissor = renderer.getScissor(new THREE.Vector4());
    const clipped = renderer.getScissorTest();
    const wasCockpit = this.cockpitRig.visible;
    try {
      this.setCameraPerspective(true);
      renderer.setScissor(0, 0, 2, 2);
      renderer.setScissorTest(true);
      renderer.render(viewer.scene, viewer.camera);
    } finally {
      renderer.setScissor(scissor);
      renderer.setScissorTest(clipped);
      this.setCameraPerspective(wasCockpit);
    }
  }

  syncDamage(damage: Damage): void {
    this.bodyDamage.sync(damage);
  }

  syncPose(prev: VehiclePose, curr: VehiclePose, alpha: number): void {
    this.tmpPrevPos.set(prev.position.x, prev.position.y, prev.position.z);
    this.tmpNextPos.set(curr.position.x, curr.position.y, curr.position.z);
    this.root.position.lerpVectors(this.tmpPrevPos, this.tmpNextPos, alpha);

    this.tmpPrevQuat.set(prev.rotation.x, prev.rotation.y, prev.rotation.z, prev.rotation.w);
    this.tmpNextQuat.set(curr.rotation.x, curr.rotation.y, curr.rotation.z, curr.rotation.w);
    this.root.quaternion.slerpQuaternions(this.tmpPrevQuat, this.tmpNextQuat, alpha);

    this.contact.position.y = 0.025 - this.root.position.y;
    this.contact.quaternion.copy(this.root.quaternion).invert();
    this.contact.rotateY(this.root.rotation.y);
    // 模型原点位于轮胎下沿上方 0.62 m，静止悬挂时底盘中心约高 0.75 m。
    this.glbWrapper.position.y = -0.115;

    // 同步程序化简化车轮悬挂高度、转向角与滚动角
    for (let i = 0; i < this.fallbackWheels.length && i < curr.wheels.length; i++) {
      const wheelGroup = this.fallbackWheels[i]!;
      const w = curr.wheels[i]!;
      wheelGroup.position.set(w.localPosition.x, w.localPosition.y, w.localPosition.z);
      wheelGroup.rotation.set(0, w.steering, 0);
      const tire = wheelGroup.children[0];
      if (tire) {
        tire.rotation.x = -w.rotation;
      }
    }

    // 同步方向盘转角
    if (this.steeringWheelMesh) {
      this.steeringWheelMesh.rotation.z = curr.steerAngle * 9;
    }

    // 同步刹车尾灯亮度
    const emissiveIntensity = curr.braking ? 3.2 : 0.7;
    for (const mat of this.brakeMaterials) {
      mat.emissiveIntensity = emissiveIntensity;
    }

    // 同步车内仪表数字车速（与 HUD 共享同一 speedKmh）
    const rounded = Math.round(curr.speedKmh);
    if (rounded !== this.lastGaugeSpeed) {
      this.lastGaugeSpeed = rounded;
      this.redrawGauge(rounded);
    }
  }

  private buildFallbackSedan(): void {
    // 贴合 ui/ 蓝灰色无品牌四门轿车的本地简化降级模型
    const paintMat = new THREE.MeshStandardMaterial({
      color: 0x3b5163,
      metalness: 0.62,
      roughness: 0.28,
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x16222c,
      metalness: 0.2,
      roughness: 0.08,
      transparent: true,
      opacity: 0.78,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0x181d22,
      metalness: 0.3,
      roughness: 0.7,
    });
    const headlightMat = new THREE.MeshStandardMaterial({
      color: 0xf6fbff,
      emissive: 0xeef7ff,
      emissiveIntensity: 1.2,
    });
    const taillightMat = new THREE.MeshStandardMaterial({
      color: 0x991b1b,
      emissive: 0xff2a36,
      emissiveIntensity: 0.7,
    });
    this.brakeMaterials.push(taillightMat);

    // 下车身
    const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.56, 4.46), paintMat);
    lowerBody.position.set(0, -0.02, 0);
    lowerBody.castShadow = true;
    lowerBody.receiveShadow = true;
    this.fallbackGroup.add(lowerBody);

    // 引擎盖与车顶乘员舱
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.48, 2.25), paintMat);
    cabin.position.set(0, 0.46, 0.14);
    cabin.castShadow = true;
    this.fallbackGroup.add(cabin);

    // 前后挡风玻璃
    const frontGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.48, 0.66), glassMat);
    frontGlass.position.set(0, 0.44, -1.0);
    frontGlass.rotation.set(-0.98, 0, 0);
    this.fallbackGroup.add(frontGlass);

    const rearGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.46, 0.64), glassMat);
    rearGlass.position.set(0, 0.44, 1.28);
    rearGlass.rotation.set(0.96, Math.PI, 0);
    this.fallbackGroup.add(rearGlass);

    // 贯穿式红尾灯条（匹配 ui/ 设计稿特征）
    const tailStrip = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.08, 0.06), taillightMat);
    tailStrip.position.set(0, 0.1, 2.23);
    this.fallbackGroup.add(tailStrip);

    // 前大灯
    const leftLamp = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.1, 0.06), headlightMat);
    leftLamp.position.set(-0.64, 0.06, -2.23);
    const rightLamp = leftLamp.clone();
    rightLamp.position.x = 0.64;
    this.fallbackGroup.add(leftLamp, rightLamp);

    // 后保险杠与双边排气饰框
    const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.18, 0.12), trimMat);
    rearBumper.position.set(0, -0.22, 2.21);
    this.fallbackGroup.add(rearBumper);

    // 左右外后视镜壳
    const leftMirror = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.1, 0.12), paintMat);
    leftMirror.position.set(-0.98, 0.34, -0.78);
    const rightMirror = leftMirror.clone();
    rightMirror.position.x = 0.98;
    this.fallbackGroup.add(leftMirror, rightMirror);

    // 4 只独立车轮
    const tireGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 20);
    tireGeo.rotateZ(Math.PI / 2);
    const rimGeo = new THREE.CylinderGeometry(0.21, 0.21, 0.255, 12);
    rimGeo.rotateZ(Math.PI / 2);
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x191c20, roughness: 0.85 });
    const rimMat = new THREE.MeshStandardMaterial({ color: 0xb7c2cc, metalness: 0.8, roughness: 0.25 });

    for (let i = 0; i < 4; i++) {
      const wg = new THREE.Group();
      const spinGroup = new THREE.Group();
      const tire = new THREE.Mesh(tireGeo, tireMat);
      tire.castShadow = true;
      const rim = new THREE.Mesh(rimGeo, rimMat);
      spinGroup.add(tire, rim);
      wg.add(spinGroup);
      this.fallbackGroup.add(wg);
      this.fallbackWheels.push(wg);
    }
  }

  private buildCockpitInterior(): void {
    const dashMat = new THREE.MeshStandardMaterial({
      color: 0x1b2229,
      roughness: 0.78,
      metalness: 0.12,
    });
    const pillarMat = new THREE.MeshStandardMaterial({
      color: 0x151b21,
      roughness: 0.85,
    });

    // 石墨色仪表台
    const dash = new THREE.Mesh(new RoundedBoxGeometry(1.84, 0.42, 0.71, 3, 0.065), dashMat);
    dash.position.set(0, 0.176, -0.99);
    this.cockpitRig.add(dash);
    const trim = new THREE.MeshStandardMaterial({ color: 0x596570, metalness: 0.7, roughness: 0.32 });
    for (const side of [-1, 1]) {
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.62, 1.3), dashMat);
      door.position.set(side * 0.81, 0.05, -0.24);
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.012, 1.25), trim);
      strip.position.set(side * 0.81, 0.314, -0.24);
      this.cockpitRig.add(door, strip);
    }
    const dashStrip = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.012, 0.024), trim);
    dashStrip.position.set(0, 0.273, -0.636);
    this.cockpitRig.add(dashStrip);
    for (const x of [-0.688, 0.113, 0.69]) {
      const width = x === 0.113 ? 0.304 : 0.14;
      const vent = new THREE.Mesh(new RoundedBoxGeometry(width,0.067,0.024,2,0.01),pillarMat);
      vent.position.set(x,0.319,-0.632);
      this.cockpitRig.add(vent);
      for (let i = -1; i<=1; i++) {
        const slat = new THREE.Mesh(new THREE.BoxGeometry(width-0.016,0.003,0.012),trim);
        slat.position.set(x,0.319+i*0.016,-0.621);
        this.cockpitRig.add(slat);
      }
    }
    const cowl = new THREE.Mesh(new RoundedBoxGeometry(0.423,0.22,0.27,4,0.054), pillarMat);
    cowl.position.set(-0.38,0.45,-0.902);
    cowl.rotation.x = -0.21;
    this.cockpitRig.add(cowl);

    // 左右 A 柱与顶棚横梁，形成完整前风挡框
    const leftPillar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.9, 0.08), pillarMat);
    leftPillar.position.set(-0.78, 0.72, -0.74);
    leftPillar.rotation.set(0.42, 0, -0.14);
    const rightPillar = leftPillar.clone();
    rightPillar.position.x = 0.78;
    rightPillar.rotation.z = 0.14;
    const roofBeam = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.14, 0.65), pillarMat);
    roofBeam.position.set(0, 1.22, -0.32);
    this.cockpitRig.add(leftPillar, rightPillar, roofBeam);

    // 数字仪表盘屏幕（CanvasTexture 与 HUD 共享同一 speedKmh，确保方向盘上沿完全不遮挡读数）
    const gaugeMat = new THREE.MeshBasicMaterial({ map: this.gaugeTexture, toneMapped: false });
    const gaugeMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.16), gaugeMat);
    gaugeMesh.position.set(-0.38, 0.48, -0.739);
    gaugeMesh.rotation.x = -0.24;
    this.cockpitRig.add(gaugeMesh);

    // 方向盘（随转向角实时旋转）
    const wheelGroup = new THREE.Group();
    wheelGroup.position.set(-0.38, 0.278, -0.49);
    wheelGroup.rotation.x = -0.26;

    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.018, 12, 48), dashMat);
    const seam = new THREE.Mesh(new THREE.TorusGeometry(0.151, 0.002, 5, 48),trim);
    seam.position.z = 0.012;
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.03, 16), pillarMat);
    hub.rotation.x = Math.PI / 2;
    const spokeH = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.025, 0.02), pillarMat);
    const spokeV = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.14, 0.02), pillarMat);
    spokeV.position.y = -0.07;

    const accent = new THREE.Mesh(new THREE.TorusGeometry(0.057, 0.003, 6, 32), trim);
    accent.position.z = 0.016;
    const mark = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.035, 0.035),
      new THREE.MeshBasicMaterial({ color: 0xf5d94e }));
    mark.position.y = 0.165;
    wheelGroup.add(rim, seam, hub, spokeH, spokeV, accent, mark);
    for (const side of [-1,1]) {
      const key = new THREE.Mesh(new RoundedBoxGeometry(0.052,0.039,0.018,2,0.005),trim);
      key.position.set(side*0.108,0,0.007);
      const rocker = new THREE.Mesh(new THREE.BoxGeometry(0.035,0.021,0.005),pillarMat);
      rocker.position.set(side*0.108,0,0.018);
      wheelGroup.add(key,rocker);
    }
    this.steeringWheelMesh = wheelGroup;
    this.cockpitRig.add(wheelGroup);

    this.cockpitRig.visible = false;
  }

  private redrawGauge(speedKmh: number): void {
    const ctx = this.gaugeCtx;
    const w = this.gaugeCanvas.width;
    const h = this.gaugeCanvas.height;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#0e161d';
    ctx.fillRect(0, 0, w, h);

    // 外缘刻度与顶部速度弧
    ctx.strokeStyle = 'rgba(241, 248, 255, 0.35)';
    ctx.lineWidth = 2;
    ctx.strokeRect(4, 4, w - 8, h - 8);
    for (let i=0; i<=32; i++) {
      const a = Math.PI * (1.18 + 0.64 * i / 32);
      ctx.lineWidth = i % 4 ? 1 : 2;
      ctx.strokeStyle = i > 24 ? '#ff8e78' : '#83929c';
      ctx.beginPath();
      const outer = i % 4 ? 137 : 140;
      ctx.moveTo(w/2 + Math.cos(a)*outer,h + 18 + Math.sin(a)*outer);
      ctx.lineTo(w/2 + Math.cos(a)*134,h + 18 + Math.sin(a)*134);
      ctx.stroke();
    }

    const ratio = Math.min(1, speedKmh / 160);
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(w / 2, h + 18, 128, Math.PI * 1.18, Math.PI * 1.82);
    ctx.stroke();

    ctx.strokeStyle = speedKmh > 120 ? '#FF8E78' : '#F5D94E';
    ctx.beginPath();
    ctx.arc(w / 2, h + 18, 128, Math.PI * 1.18, Math.PI * (1.18 + 0.64 * ratio));
    ctx.stroke();

    ctx.fillStyle = '#FBFDFF';
    ctx.font = 'italic 700 54px "Chakra Petch", "Bahnschrift", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(speedKmh), w / 2, h / 2 + 4);

    ctx.fillStyle = '#C0CBCF';
    ctx.font = '600 16px "Chakra Petch", sans-serif';
    ctx.fillText('km/h', w / 2, h - 18);

    this.gaugeTexture.needsUpdate = true;
  }
}
