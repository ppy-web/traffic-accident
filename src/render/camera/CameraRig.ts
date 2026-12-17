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

  get inside(): boolean {
    return this.blend >= 0.72;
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

  snap(carRoot: THREE.Object3D, camera: THREE.PerspectiveCamera, spec: VehicleSpec): void {
    this.initialized = false;
    this.blend = this.mode === 'cockpit' ? 1 : 0;
    this.update(carRoot, camera, spec, 80, 1 / 60);
  }

  update(
    carRoot: THREE.Object3D,
    camera: THREE.PerspectiveCamera,
    spec: VehicleSpec,
    speedKmh: number,
    dt: number,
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

    // 第三人称目标位置与观察点
    const portrait = camera.aspect < 0.85;
    this.tmpOffset.set(
      spec.chaseCameraOffset.x,
      spec.chaseCameraOffset.y + speedRatio * 0.25,
      spec.chaseCameraOffset.z + speedRatio * 1.6 + (portrait ? 1.25 : 0),
    );
    this.tmpOffset.applyQuaternion(carRoot.quaternion);
    if (!this.initialized) {
      this.chasePos.copy(this.tmpOffset);
      this.initialized = true;
    } else {
      const posDamp = 1 - Math.exp(-9.5 * dt);
      this.chasePos.lerp(this.tmpOffset, posDamp);
    }

    this.chaseLook.set(0, portrait ? -0.64 : -0.25, -16 - speedRatio * 6).applyQuaternion(carRoot.quaternion).add(carRoot.position);

    // 第一人称驾驶舱目标位置与观察点
    this.cockpitPos
      .set(spec.cockpitCameraOffset.x, spec.cockpitCameraOffset.y, spec.cockpitCameraOffset.z)
      .applyQuaternion(carRoot.quaternion)
      .add(carRoot.position);
    this.cockpitLook.set(-0.38, -1.0, -24).applyQuaternion(carRoot.quaternion).add(carRoot.position);

    // 混合两个视角
    // 阻尼只作用于车身局部偏移，避免帧率、瞬移或换原点造成视觉跳跃。
    this.desiredPos.copy(this.chasePos).add(carRoot.position).lerp(this.cockpitPos, smoothT);
    this.desiredLook.lerpVectors(this.chaseLook, this.cockpitLook, smoothT);

    camera.position.copy(this.desiredPos);
    camera.lookAt(this.desiredLook);

    const targetFov = THREE.MathUtils.lerp(57 + speedRatio * 6, 62 + speedRatio * 5, smoothT);
    if (Math.abs(camera.fov - targetFov) > 0.05) {
      camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, 1 - Math.exp(-8 * dt));
      camera.updateProjectionMatrix();
    }
  }
}
