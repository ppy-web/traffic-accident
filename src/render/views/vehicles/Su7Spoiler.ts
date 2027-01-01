import { MathUtils, type Object3D, type Vector3 } from 'three';

export const SU7_AERO_NODES = ['Spoiler', 'AeroFront', 'AeroRear'] as const;

// 2026 款 P1 / P2 / P3。车库手动展开和高速制动都到 P3。
export function su7AeroStage(speed: number, braking: boolean, raised: boolean): 0 | 1 | 2 | 3 {
  if (raised || speed >= 140 || (braking && speed >= 70)) return 3;
  return speed >= 100 ? 2 : speed >= 70 ? 1 : 0;
}

/** 翼板和两组连杆在 GLB 中都以收起时的铰点为原点，单位为米。 */
export class Su7Spoiler {
  private readonly blade: Object3D;
  private readonly closed: Vector3;
  private readonly links: { part: Object3D; offset: Vector3; guideZ: number }[];
  private readonly lift: number[];
  private readonly setback: number[];
  private readonly pitch: number[];
  private readonly guideHeight: number;
  private stage = 0;
  private lastTime?: number;

  constructor(shell: Object3D, private readonly hideWhenClosed = false) {
    const node = (name: string) => {
      const part = shell.getObjectByName(name);
      if (!part) throw new Error('Missing SU7 ' + name);
      return part;
    };
    this.blade = node(SU7_AERO_NODES[0]);
    this.closed = this.blade.position.clone();
    const { lift, setback, pitch, guideHeight } = this.blade.userData;
    if (!Number.isFinite(guideHeight) || [lift, setback, pitch].some(values =>
      !Array.isArray(values) || values.length !== 4 || !values.every(Number.isFinite))) {
      throw new Error('Missing SU7 spoiler travel data');
    }
    this.lift = lift;
    this.setback = setback;
    this.pitch = pitch.map(MathUtils.degToRad);
    this.guideHeight = guideHeight;
    this.links = SU7_AERO_NODES.slice(1).map(name => {
      const part = node(name);
      return { part, offset:part.position.clone().sub(this.closed), guideZ:part.position.z };
    });
  }

  update(speed: number, braking: boolean, raised: boolean, time?: number): void {
    const target = su7AeroStage(speed, braking, raised);
    const dt = time === undefined || this.lastTime === undefined ? -1 : time - this.lastTime;
    this.lastTime = time;
    // 首次显示、回放跳转和减少动态效果时直接定位。中途反向从当前行程继续。
    const step = dt < 0 ? 3 : dt * 3;
    this.stage += MathUtils.clamp(target - this.stage, -step, step);
    this.applyStage();
  }

  copyStateFrom(source: Su7Spoiler): void {
    this.stage = source.stage;
    this.lastTime = source.lastTime;
    this.applyStage();
  }

  private applyStage(): void {
    const i = Math.min(2, Math.floor(this.stage));
    const t = this.stage - i;
    const blade = this.blade;
    if (this.hideWhenClosed) blade.visible = this.stage > 0;
    blade.position.y = this.closed.y + MathUtils.lerp(this.lift[i]!, this.lift[i+1]!, t);
    blade.position.z = this.closed.z + MathUtils.lerp(this.setback[i]!, this.setback[i+1]!, t);
    blade.rotation.x = -MathUtils.lerp(this.pitch[i]!, this.pitch[i+1]!, t);
    for (const {part, offset, guideZ} of this.links) {
      if (this.hideWhenClosed) part.visible = blade.visible;
      // 上端跟随翼板，杆身始终穿过尾门上的固定导向座。
      const tip = part.position.copy(offset).applyQuaternion(blade.quaternion).add(blade.position);
      part.rotation.x = Math.atan2(tip.z - guideZ, tip.y - this.guideHeight);
    }
  }

}
