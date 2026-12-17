import { getForwardLaneCenterX, getOppositeLaneCenterX } from '../world/HighwayConfig';

type Lane = 0 | 1 | 2;
interface RoadUser {
  s: number;
  x: number;
  speed: number;
}

export interface TrafficCar extends RoadUser {
  id: number;
  lane: Lane;
  direction: 1 | -1;
  cruise: number;
  prevS: number;
  prevX: number;
  yaw: number;
  braking: boolean;
  cooldown: number;
}

export const TRAFFIC_LENGTH = 4.4;
export const TRAFFIC_WIDTH = 1.82;
const LANES: Lane[] = [0, 1, 2];
const BACK = 340;
const FRONT = 520;

// IDM 自由加速项和动态期望间距项，单位 m、s。
function acceleration(car: TrafficCar, leader?: RoadUser): number {
  const v = car.speed;
  let penalty = 0;
  if (leader) {
    const gap = Math.max(0.1, (leader.s - car.s) * car.direction - TRAFFIC_LENGTH);
    const desired = 2.5 + Math.max(0, v * 1.35 + v * (v - leader.speed) / (2 * Math.sqrt(2 * 3)));
    penalty = (desired / gap) ** 2;
  }
  return Math.max(-9, 2 * (1 - (v / car.cruise) ** 4 - penalty));
}

/** 绝对沿路坐标 s 向前递增。换原点只影响显示与刚体坐标，不影响跟车。 */
export class TrafficSystem {
  readonly cars: TrafficCar[] = [];

  reset(): void {
    this.cars.length = 0;
    const add = (lane: Lane, s: number, kmh: number, direction: 1 | -1) => {
      const x = direction === 1 ? getForwardLaneCenterX(lane) : getOppositeLaneCenterX(lane);
      const speed = kmh / 3.6;
      this.cars.push({
        id: this.cars.length + 1, lane, direction, s, x, prevS: s, prevX: x,
        speed, cruise: speed, yaw: direction === 1 ? 0 : Math.PI, braking: false, cooldown: 0,
      });
    };
    for (const lane of LANES) {
      const offset = [-32, -54, -48][lane]!;
      const spacing = [168, 204, 184][lane]!;
      for (let i = -1; i <= 2; i++) {
        const speed = [108, 84, 92][lane]! + i * (lane === 1 ? 0 : -4);
        add(lane, i === 1 && lane === 2 ? 51 : offset + spacing * i, speed, 1);
        add(lane, 52 + lane * 67 + i * 159, 114 - lane * 14, -1);
      }
    }
  }

  private leader(car: TrafficCar, x: number, player: RoadUser): RoadUser | undefined {
    let closest: RoadUser | undefined;
    let gap = Infinity;
    if (car.direction === 1 && Math.abs(player.x - x) < 1.95 && player.s > car.s) {
      closest = player;
      gap = player.s - car.s;
    }
    for (const other of this.cars) {
      if (other.direction !== car.direction || Math.abs(other.x - x) > 1.95) continue;
      const ds = (other.s - car.s) * car.direction;
      if (ds > 0 && ds < gap) {
        gap = ds;
        closest = other;
      }
    }
    return closest;
  }

  // 简化 MOBIL：有显著加速度收益、后车无需急刹且目标车道有空位时才变道。
  private chooseLane(car: TrafficCar, player: RoadUser, current: number): void {
    if (car.direction < 0 || car.cooldown > 0 || current > -0.6) return;
    car.cooldown = 1;
    for (const lane of LANES) {
      if (Math.abs(lane - car.lane) !== 1) continue;
      const x = getForwardLaneCenterX(lane);
      if (Math.abs(x - player.x) < 2.5 && Math.abs(player.s - car.s) < 45) continue;
      const ahead = this.leader(car, x, player);
      if (acceleration(car, ahead) < current + 0.8) continue;
      const unsafe = this.cars.some(other => other !== car && other.direction > 0 &&
        (other.lane === lane || Math.abs(other.x - x) < 2) &&
        (Math.abs(other.s - car.s) < 32 ||
          (other.s < car.s && acceleration(other, car) < -2.5)));
      if (unsafe) continue;
      car.lane = lane;
      car.cooldown = 7;
      break;
    }
  }

  step(h: number, player: RoadUser, brakingCarId?: number): void {
    for (const car of this.cars) {
      car.prevS = car.s;
      car.prevX = car.x;
      car.cooldown = Math.max(0, car.cooldown - h);
      const leader = this.leader(car, car.x, player);
      const a = car.id === brakingCarId ? -7 : acceleration(car, leader);
      if (car.id !== brakingCarId) this.chooseLane(car, player, a);
      car.braking = a < -0.8;
      car.speed = Math.max(0, car.speed + a * h);
      car.s += car.direction * car.speed * h;
      const target = car.direction * getForwardLaneCenterX(car.lane);
      const lateral = Math.max(-1.6, Math.min(1.6, (target - car.x) * 2));
      car.x += lateral * h;
      car.yaw = car.direction < 0 ? Math.PI : -Math.atan2(lateral, Math.max(5, car.speed));

      // 在雾外回收，避开同车道车辆。重置前态，防止插值横穿视野。
      const relative = car.s - player.s;
      if ((relative < -BACK && car.direction * car.speed < player.speed) ||
          (relative > FRONT && car.direction * car.speed > player.speed)) {
        const edge = relative > FRONT ? -BACK : FRONT;
        let s = player.s + edge;
        for (let attempt = 0; attempt < this.cars.length; attempt++) {
          if (!this.cars.some(o => o !== car && Math.abs(o.x - target) < 2 && Math.abs(o.s - s) < 55)) break;
          s += Math.sign(edge) * 56;
        }
        car.prevS = car.s = s;
        car.prevX = car.x = target;
        car.speed = car.cruise;
      }
    }
  }
}
