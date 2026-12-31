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
  private reverse = 0;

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
    this.initialized = false;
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
    this.initialized = false;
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
  ): void {
    const targetBlend = this.mode === 'cockpit' ? 1 : 0;
    const step = dt / this.transitionSec;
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
    const angle = demo * (portrait ? 0.205 : 0.54);
    const truck = spec.id === 'heavy-truck';
    const van = spec.id === 'v800' || spec.id === 'minivan';
    const extraRoom = van ? (portrait ? 1.58 : 2.84) : (spec.chassisSize.length - 4.4) * 1.22;
    const radius = THREE.MathUtils.lerp(spec.chaseCameraOffset.z + speedRatio * 1.15 + hyperRatio * 0.55 + reverse * 2.6,
      (portrait ? 8.52 : 8.12) + extraRoom, demo) +
      (portrait ? 1.35 : 0);
    this.tmpOffset.set(
      spec.chaseCameraOffset.x + Math.sin(angle)*radius,
      THREE.MathUtils.lerp(spec.chaseCameraOffset.y - 0.23 + speedRatio * 0.16 - hyperRatio * 0.14 + reverse * 4.2,
        truck ? 3.37 : van ? 1.82 : 1.56, demo),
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
    // SU7 的车顶雷达在宽屏选车时需要留出按钮下方的间隙。
    const demoRise = truck ? 1.17 : van ? .435 : spec.id === 'su7' && !portrait ? .127 : 0;
    this.chaseLook.set(-Math.sin(angle)*ahead,
      THREE.MathUtils.lerp(truck ? -.65 : portrait ? -.76 : -.28, (portrait ? 1.35 : 1.08) + demoRise, demo),
      -Math.cos(angle)*ahead);
    this.chaseLook.applyQuaternion(carRoot.quaternion).add(carRoot.position);

    // 第一人称驾驶舱目标位置与观察点
    const driver = eye ?? spec.cockpitCameraOffset;
    this.cockpitPos
      .set(driver.x, driver.y, driver.z)
      .applyQuaternion(carRoot.quaternion)
      .add(carRoot.position);
    this.cockpitLook.set(driver.x,eye ? -1.7 : -1,-24).applyQuaternion(carRoot.quaternion).add(carRoot.position);

    // 混合两个视角
    // 阻尼只作用于车身局部偏移，避免帧率、瞬移或换原点造成视觉跳跃。
    this.desiredPos.copy(this.chasePos).add(carRoot.position).lerp(this.cockpitPos, smoothT);
    this.desiredLook.lerpVectors(this.chaseLook, this.cockpitLook, smoothT);

    camera.position.copy(this.desiredPos);
    camera.lookAt(this.desiredLook);

    const exteriorFov = THREE.MathUtils.lerp(53 + speedRatio * 6 + hyperRatio * 11,portrait ? 54 : 43.5,demo);
    const targetFov = THREE.MathUtils.lerp(exteriorFov, 62 + speedRatio * 3.5 + hyperRatio * 4.5, smoothT);
    if (Math.abs(camera.fov - targetFov) > 0.05) {
      camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, 1 - Math.exp(-8 * dt));
      camera.updateProjectionMatrix();
    }
  }
}
