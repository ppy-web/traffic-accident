import type { Impact } from '../physics/PhysicsAdapter';
import { vehicleHeight, vehicleLength, vehicleWidth, type TrafficCar } from '../traffic/TrafficSystem';
import type { VehiclePose, VehicleSpec } from '../types';

/** 重卡与车流使用单向碰撞。固定步内在双方的纵、横轴上求重叠的时间区间，
 * 避免高速穿过窄车，或车身斜向时把邻道一起扫掉。护栏与路面仍交给刚体解算。 */
export function appendRamContacts(out:Impact[], cars:readonly TrafficCar[], spec:VehicleSpec,
  prev:VehiclePose, pose:VehiclePose, origin:number):void {
  const q = pose.rotation;
  const yaw = Math.atan2(2*(q.w*q.y+q.x*q.z),1-2*(q.x*q.x+q.y*q.y));
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const w = spec.chassisSize.width/2, l = spec.chassisSize.length/2;
  const px = pose.position.x, ps = origin-pose.position.z;
  const vx = pose.position.x-prev.position.x, vs = prev.position.z-pose.position.z;
  for (const car of cars) {
    if (car.smashed || Math.abs(car.s-ps)>16 || Math.abs(car.x-px)>14 ||
        pose.position.y-spec.chassisSize.height/2>vehicleHeight(car)) continue;
    const cw = vehicleWidth(car)/2, cl = vehicleLength(car)/2;
    const a = Math.cos(car.yaw), b = Math.sin(car.yaw);
    const parallel = Math.abs(a*c+b*s), cross = Math.abs(b*c-a*s);
    const dx = car.prevX-prev.position.x, ds = car.prevS-(origin-prev.position.z);
    const ux = car.x-car.prevX-vx, us = car.s-car.prevS-vs;
    let enter = 0, exit = 1;
    const overlaps = (x:number,z:number,extent:number) => {
      const p = dx*x+ds*z, v = ux*x+us*z;
      if (Math.abs(v)<1e-7) return Math.abs(p)<=extent;
      const t = -p/v, half = extent/Math.abs(v);
      enter = Math.max(enter,t-half);
      exit = Math.min(exit,t+half);
      return enter<=exit;
    };
    const side = w+parallel*cw+cross*cl, end = l+parallel*cl+cross*cw;
    if (!overlaps(c,s,side) || !overlaps(-s,c,end) ||
        !overlaps(a,b,cw+parallel*w+cross*l) || !overlaps(-b,a,cl+parallel*l+cross*w)) continue;
    const x = dx+ux*enter, z = ds+us*enter;
    const across = c*x+s*z, along = c*z-s*x;
    const hitSide = side-Math.abs(across) < end-Math.abs(along);
    const lateral = Math.max(-w,Math.min(w,across)), forward = Math.max(-l,Math.min(l,along));
    const relative = Math.hypot(pose.linearVelocity.x, -pose.linearVelocity.z-
      car.speed*(car.reversing || car.wrongWay ? -1 : car.direction));
    // 负 ID 与 Rapier 的碰撞体句柄隔离，仍写入同一个碰撞、回放与结算通道。
    out.push({id:-1-car.id, kind:'traffic', actorId:car.id, localZ:-forward,
      region:hitSide ? (across<0 ? 'left' : 'right') : (along<0 ? 'rear' : 'front'),
      impulse:spec.massKg*(1.2+Math.min(8,relative*.22)),
      point:{x:px+c*lateral-s*forward, y:Math.min(.95,vehicleHeight(car)*.6),
        z:pose.position.z-s*lateral-c*forward}});
  }
}
