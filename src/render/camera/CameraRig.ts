import * as THREE from 'three';
import type { CameraMode } from '../../app/UIStore';
import type { VehicleSpec } from '../../core/types';

/**
 * 驾驶双视角镜头控制器（对应 doc/plan.md §5.1 & doc/architecture.md §5.8）
 * - 第三人称跟车：阻尼平滑跟随 + 前向预判 + 速度动态 FOV
 * - 第一人称驾驶舱：驾驶员位视角，可见方向盘与同步车内仪表
 * - 两者之间 0.3s 平滑插值过渡
 */
export class CameraRig {
  private mode: CameraMode = 'chase';
  private blend = 0; // 0 = chase, 1 = cockpit
  private readonly transitionSec = 0.3;

  private readonly chasePos = new THREE.Vector3();
  private readonly chaseLook = new THREE.Vector3();
  private readonly cockpitPos = new THREE.Vector3();
  private readonly cockpitLook = new THREE.Vector3();
  private readonly desiredPos = new THREE.Vector3();
  private readonly desiredLook = new THREE.Vector3();
  private readonly tmpOffset = new THREE.Vector3();
  private initialized = false;
  private demo = 1;
  private demoOrbit = 0;
  private reverse = 0;
  private readonly highlightOffset = new THREE.Vector3();
  private readonly highlightView = new THREE.Quaternion();
  private highlightFov = 0;
  private alignStart?: number;
  private cockpitExit?: number;
  private curveLookX = 0;
  private curveLookY = 0;
  private curveRoll = 0;

  /** 对齐期间暂缓进库。第一人称保留最后一张座舱画面，溶接到车外跟车位。 */
  get returnCover(): number | undefined {
    if (this.cockpitExit !== undefined) return this.cockpitExit;
    return this.highlightFov || this.blend ? 0 : undefined;
  }

  private rememberHighlight(root: THREE.Object3D, camera: THREE.PerspectiveCamera): void {
    this.initialized = false;
    this.blend = 0;
    this.alignStart = undefined;
    this.highlightOffset.subVectors(camera.position,root.position);
    this.highlightView.copy(camera.quaternion);
    this.highlightFov = camera.fov;
  }

  /** 从特写沿车外的圆弧绕回跟车位。回放跳到终局帧时，以车辆为锚点。 */
  private align(root: THREE.Object3D, camera: THREE.PerspectiveCamera): void {
    const now = performance.now();
    this.alignStart ??= now;
    const t = THREE.MathUtils.smoothstep(now-this.alignStart,0,580);
    if (t === 1) {
      this.highlightFov = 0;
      return;
    }
    const a = this.highlightOffset;
    const b = camera.position.sub(root.position);
    const start = Math.atan2(a.x,a.z);
    const delta = Math.atan2(b.x,b.z)-start;
    const angle = start+Math.atan2(Math.sin(delta),Math.cos(delta))*t;
    const r = THREE.MathUtils.lerp(Math.hypot(a.x,a.z),Math.hypot(b.x,b.z),t);
    b.set(Math.sin(angle)*r,THREE.MathUtils.lerp(a.y,b.y,t),Math.cos(angle)*r).add(root.position);
    camera.quaternion.slerp(this.highlightView,1-t);
    camera.fov = THREE.MathUtils.lerp(this.highlightFov,camera.fov,t);
    camera.updateProjectionMatrix();
  }

  get inside(): boolean {
    return this.blend >= 0.72;
  }

  get crossingRoof(): boolean {
    return this.blend > 0.42 && this.blend < 0.97;
  }

  get currentMode(): CameraMode {
    return this.mode;
  }

  setMode(mode: CameraMode): void {
    this.mode = mode;
  }

  toggleMode(): CameraMode {
    this.mode = this.mode === 'chase' ? 'cockpit' : 'chase';
    return this.mode;
  }

  highlight(root: THREE.Object3D, camera: THREE.PerspectiveCamera, progress: number,
    region: 'left' | 'right' | 'front' | 'rear'): void {
    const side = region === 'left' ? -1 : region === 'right' ? 1 : root.position.x < 8 ? 1 : -1;
    const end = region === 'rear' ? 1 : -1;
    const d = camera.aspect < 0.9 ? 9.4 : 5.7;
    camera.position.copy(root.position);
    camera.position.x += side * (d - progress * 0.95);
    camera.position.z += end * (4.35 - progress * 4);
    camera.position.y += 1.7 - progress * 0.83;
    camera.lookAt(root.position.x, root.position.y + 0.3, root.position.z + end * 1.55);
    camera.fov = camera.aspect < 0.9 ? 79 : 52;
    camera.updateProjectionMatrix();
    this.rememberHighlight(root,camera);
  }

  exitHighlight(root: THREE.Object3D, camera: THREE.PerspectiveCamera, progress: number,
    reducedMotion: boolean): void {
    const t = reducedMotion ? .5 : THREE.MathUtils.smoothstep(progress, 0, 1);
    const portrait = camera.aspect < .9;
    camera.position.copy(root.position);
    camera.position.x -= (portrait ? 5 : 4.5) + 1.9 * t;
    camera.position.y += 2.2 - .45 * t;
    camera.position.z += (portrait ? 9 : 6.6) - 1.45 * t;
    camera.lookAt(root.position.x + .18, root.position.y + .4, root.position.z - .65);
    camera.fov = portrait ? 68 : 43;
    camera.updateProjectionMatrix();
    this.rememberHighlight(root,camera);
  }

  snap(carRoot: THREE.Object3D, camera: THREE.PerspectiveCamera, spec: VehicleSpec): void {
    this.initialized = false;
    this.blend = this.mode === 'cockpit' ? 1 : 0;
    this.update(carRoot, camera, spec, 80, 1 / 60,true);
  }

  /** 车辆一键复位后立刻摆正跟车机位，避免镜头阻尼从翻转车底扫过。 */
  snapOrientation(): void {
    this.initialized = false;
    this.reverse = 0;
    this.curveLookX = 0;
    this.curveLookY = 0;
    this.curveRoll = 0;
  }

  update(
    carRoot: THREE.Object3D,
    camera: THREE.PerspectiveCamera,
    spec: VehicleSpec,
    speedKmh: number,
    dt: number,
    home = false,
    eye?: THREE.Vector3,
    reducedMotion = false,
    reversing = false,
    returning = false,
    roadCurvature = 0,
    roadGrade = 0,
    roadBank = 0,
  ): void {
    if (!returning || reducedMotion) {
      this.cockpitExit = undefined;
      this.highlightFov = 0;
    } else if (this.blend >= .97 && this.cockpitExit === undefined) {
      this.cockpitExit = 1;
      this.alignStart = performance.now();
      return;
    } else if (this.cockpitExit !== undefined) {
      const t = THREE.MathUtils.smoothstep(performance.now()-this.alignStart!,0,440);
      this.cockpitExit = t === 1 ? undefined : 1-t;
      // 直接从车顶之外起步，避免过渡时只剩车影。
      this.blend = .36*(1-t);
    }
    const targetBlend = !returning && this.mode === 'cockpit' ? 1 : 0;
    const step = this.cockpitExit === undefined ? dt / this.transitionSec : 0;
    if (this.blend < targetBlend) {
      this.blend = Math.min(targetBlend, this.blend + step);
    } else if (this.blend > targetBlend) {
      this.blend = Math.max(targetBlend, this.blend - step);
    }

    // 平滑 S 曲线
    const smoothT = this.blend * this.blend * (3 - 2 * this.blend);
    const speedRatio = Math.min(1, Math.max(0, (speedKmh - 40) / 120));
    const hyperRatio = Math.min(1, Math.max(0, (speedKmh - 120) / 129)) * (reducedMotion ? 0.35 : 1);

    // 第三人称目标位置与观察点（高速时微压低机位、微后拉，强化贴地疾驰感）
    const portrait = camera.aspect < 0.85;
    this.demo = THREE.MathUtils.damp(this.demo,home ? 1 : 0,7.5,dt);
    this.reverse = THREE.MathUtils.damp(this.reverse, reversing && !home ? 1 : 0, 5, dt);
    const demo = this.demo;
    const reverse = this.reverse * (reducedMotion ? .72 : 1);
    // U5: 首页展车 20s 缓慢环绕（减弱动效模式固定构图），同时保持右侧 60% 展车视觉焦点
    if (home && !reducedMotion) {
      this.demoOrbit = (this.demoOrbit + dt * ((Math.PI * 2) / 20)) % (Math.PI * 2);
    } else if (!home) {
      this.demoOrbit = 0;
    }
    const orbitSwing = home && !reducedMotion ? Math.sin(this.demoOrbit) * (portrait ? 0.14 : 0.28) : 0;
    const angle = demo * ((portrait ? 0.205 : 0.58) + orbitSwing);
    const truck = spec.id === 'heavy-truck';
    const mpv = spec.id === 'v800';
    const extraRoom = mpv ? (portrait ? 1.58 : 2.84) : (spec.chassisSize.length - 4.4) * 1.22;
    const radius = THREE.MathUtils.lerp(spec.chaseCameraOffset.z + speedRatio * 1.15 + hyperRatio * 0.55 + reverse * 2.6,
      (portrait ? 8.52 : 8.12) + extraRoom, demo) +
      (portrait ? 1.35 : 0);
    this.tmpOffset.set(
      spec.chaseCameraOffset.x + Math.sin(angle)*radius,
      THREE.MathUtils.lerp(spec.chaseCameraOffset.y - 0.23 + speedRatio * 0.16 - hyperRatio * 0.14 + reverse * 4.2,
        (truck ? 3.37 : mpv ? 1.82 : 1.56) + (home && !reducedMotion ? Math.cos(this.demoOrbit) * 0.12 : 0), demo),
      Math.cos(angle)*radius,
    );
    this.tmpOffset.applyQuaternion(carRoot.quaternion);
    if (!this.initialized) {
      this.chasePos.copy(this.tmpOffset);
      this.initialized = true;
    } else {
      const posDamp = 1 - Math.exp(-9.5 * dt);
      this.chasePos.lerp(this.tmpOffset, posDamp);
    }

    // 演示使用后侧视角，接管后逐渐将视线移向前方路面。
    // 倒车时俯视车尾附近的路面，仍保持镜头和车辆朝向一致，便于反打方向。
    const ahead = THREE.MathUtils.lerp(14 + speedRatio * 5 + hyperRatio * 4 - reverse * 15.7,.5,demo);
    // 弯道切弯视线预判与坡道仰俯微调：入弯时镜头自然看向弯心，上坡抬头、下坡俯瞰。
    const curveDriveMask = (!home && !reversing && !returning)
      ? (1 - demo) * (1 - reverse) * THREE.MathUtils.clamp((speedKmh - 18) / 72, 0, 1)
      : 0;
    const targetLookX = THREE.MathUtils.clamp(roadCurvature * 920, -3.2, 3.2) * curveDriveMask * (1 - smoothT * 0.55);
    const targetLookY = THREE.MathUtils.clamp(roadGrade * 14, -0.9, 1.1) * curveDriveMask * (1 - smoothT * 0.65);
    const targetRoll = reducedMotion
      ? 0
      : THREE.MathUtils.clamp(roadBank * 0.36 - roadCurvature * 4.5, -0.028, 0.028) * curveDriveMask * (1 - smoothT * 0.55);
    this.curveLookX = THREE.MathUtils.damp(this.curveLookX, targetLookX, 5.2, dt);
    this.curveLookY = THREE.MathUtils.damp(this.curveLookY, targetLookY, 4.8, dt);
    this.curveRoll = THREE.MathUtils.damp(this.curveRoll, targetRoll, 5.5, dt);

    // SU7 的车顶雷达在宽屏选车时需要留出按钮下方的间隙。
    const demoRise = truck ? 1.17 : mpv ? .435 : spec.id === 'su7' && !portrait ? .127 : 0;
    this.chaseLook.set(-Math.sin(angle)*ahead + this.curveLookX,
      THREE.MathUtils.lerp(truck ? -.65 : portrait ? -.76 : -.28, (portrait ? 1.35 : 1.08) + demoRise, demo) + this.curveLookY,
      -Math.cos(angle)*ahead);
    if (camera.aspect >= 1.32 && typeof window !== 'undefined' &&
        (window.innerWidth >= 960 && window.innerHeight >= 600 || window.innerHeight <= 550)) {
      const shift = demo * Math.min(2.65, camera.aspect*1.26) * (truck ? 1.36 : 1);
      this.chaseLook.x -= Math.cos(angle)*shift;
      this.chaseLook.z += Math.sin(angle)*shift;
    }
    this.chaseLook.applyQuaternion(carRoot.quaternion).add(carRoot.position);

    // 第一人称驾驶舱目标位置与观察点
    const driver = eye ?? spec.cockpitCameraOffset;
    this.cockpitPos
      .set(driver.x, driver.y, driver.z)
      .applyQuaternion(carRoot.quaternion)
      .add(carRoot.position);
    this.cockpitLook.set(driver.x + this.curveLookX * 0.45, (eye ? -1.7 : -1) + this.curveLookY * 0.5, -24)
      .applyQuaternion(carRoot.quaternion).add(carRoot.position);

    // 混合两个视角
    // 阻尼只作用于车身局部偏移，避免帧率、瞬移或换原点造成视觉跳跃。
    this.desiredPos.copy(this.chasePos).add(carRoot.position).lerp(this.cockpitPos, smoothT);
    this.desiredLook.lerpVectors(this.chaseLook, this.cockpitLook, smoothT);

    camera.position.copy(this.desiredPos);
    camera.lookAt(this.desiredLook);
    if (Math.abs(this.curveRoll) > 0.0002) camera.rotateZ(this.curveRoll);

    const exteriorFov = THREE.MathUtils.lerp(53 + speedRatio * 6 + hyperRatio * 11,portrait ? 54 : 43.5,demo);
    const targetFov = THREE.MathUtils.lerp(exteriorFov, 62 + speedRatio * 3.5 + hyperRatio * 4.5, smoothT);
    if (Math.abs(camera.fov - targetFov) > 0.05) {
      camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, 1 - Math.exp(-8 * dt));
      camera.updateProjectionMatrix();
    }
    if (this.highlightFov) this.align(carRoot,camera);
  }
}
