import type { VehiclePose, VehicleSpec } from '../core/types';

// 从抬手到击中喇叭盖。闷响和手掌共用这一时刻，鸣笛仍在按键时立即响应。
export const HORN_IMPACT_SEC = .125;

// 驾驶舱、外观方向盘、奶蛙双手都从同一前轮转角计算，单位为弧度。
export const wheelAngle = (steer: number): number => steer * 9;

// 车库手动展开和高速制动都到 P3。仪表与三维尾翼共用同一分档规则。
export function su7AeroStage(speed: number, braking: boolean, raised: boolean): 0 | 1 | 2 | 3 {
  if (raised || speed >= 140 || (braking && speed >= 70)) return 3;
  return speed >= 100 ? 2 : speed >= 70 ? 1 : 0;
}

/** 前后轴平均压缩量占悬架最大行程的百分比。第三轴沿用后轴采样，回放也从轮姿计算。 */
export function suspensionLoad(spec:VehicleSpec, pose:VehiclePose, axle:0|2):number {
  let travel = 0;
  for (let i=axle;i<axle+2;i++) {
    const wheel = pose.wheels[i];
    if (wheel?.inContact && Number.isFinite(wheel.suspensionLength)) {
      travel += Math.max(0,Math.min(spec.maxSuspensionTravel,spec.suspensionRestLength-wheel.suspensionLength));
    }
  }
  return Math.round(50*travel/spec.maxSuspensionTravel);
}

// 外车壳与近景座舱使用不同的网格。以下尺寸在奶蛙的 Blender 骨架坐标中：
// 轮心距座位的前向距离、高度、半径、转轴倾角和握距。+X 向左，-Y 向前，+Z 向上。
const sedan = { depth:.87, height:1.38, radius:.468, tilt:0, spread:.84 };
export const driverRims = {
  'sedan-v1':sedan, police:sedan,
  su7:{ depth:.883, height:1.198, radius:.468, tilt:.245, spread:1.2 },
  macaron:{ depth:.90, height:1.205, radius:.425, tilt:.24, spread:1.19 },
  v800:{ depth:.824, height:1.419, radius:.32, tilt:.139, spread:1.34 },
  'heavy-truck':{ depth:.786, height:1.12, radius:.409, tilt:1.044, spread:1.07 },
};
