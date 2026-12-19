import type { SeededRandom } from '../rng/SeededRandom';
import type { CargoPose } from '../types';
import type { TrafficOverride } from '../scenarios/types';
import { getForwardLaneCenterX, getOppositeLaneCenterX } from '../world/HighwayConfig';

export type Lane = 0 | 1 | 2;
interface RoadUser {
  s: number;
  x: number;
  speed: number;
  truck?: boolean;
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
  loaded?: boolean;
}

export const TRAFFIC_LENGTH = 4.4;
export const TRAFFIC_WIDTH = 1.82;
export const TRUCK_LENGTH = 8.17;
export const TRUCK_WIDTH = 2.34;
export const vehicleLength = (car: RoadUser) => car.truck ? TRUCK_LENGTH : TRAFFIC_LENGTH;
export const vehicleWidth = (car: RoadUser) => car.truck ? TRUCK_WIDTH : TRAFFIC_WIDTH;
const LANES: Lane[] = [0, 1, 2];
const BACK = 340;
const FRONT = 520;

// IDM 自由加速项和动态期望间距项，单位 m、s。
function acceleration(car: TrafficCar, leader?: RoadUser): number {
  const v = car.speed;
  let penalty = 0;
  if (leader) {
    const gap = Math.max(0.1, (leader.s - car.s) * car.direction - (vehicleLength(car) + vehicleLength(leader)) / 2);
    const desired = 2.5 + Math.max(0, v * 1.35 + v * (v - leader.speed) / (2 * Math.sqrt(2 * 3)));
    penalty = (desired / gap) ** 2;
  }
  return Math.max(-9, 2 * (1 - (v / car.cruise) ** 4 - penalty));
}

/** 绝对沿路坐标 s 向前递增。换原点只影响显示与刚体坐标，不影响跟车。 */
export class TrafficSystem {
  readonly cars: TrafficCar[] = [];

  reset(rng?: SeededRandom): void {
    this.cars.length = 0;
    const add = (lane: Lane, s: number, kmh: number, direction: 1 | -1, truck: boolean) => {
      const x = direction === 1 ? getForwardLaneCenterX(lane) : getOppositeLaneCenterX(lane);
      const speed = kmh / 3.6;
      this.cars.push({
        id: this.cars.length + 1, lane, direction, s, x, prevS: s, prevX: x,
        speed, cruise: speed, yaw: direction === 1 ? 0 : Math.PI, braking: false, cooldown: 0,
        truck, loaded: truck,
      });
    };
    for (const lane of LANES) {
      const baseOffset = [-32, -54, -48][lane]!;
      const offset = rng ? baseOffset + rng.range(-16, 16) : baseOffset;
      const spacing = [168, 204, 184][lane]!;
      for (let i = -1; i <= 2; i++) {
        const baseSpeed = [108, 84, 92][lane]! + i * (lane === 1 ? 0 : -4);
        const speed = rng ? Math.max(60, baseSpeed + rng.range(-4, 4)) : baseSpeed;
        let forwardS = i === 1 && lane === 2 ? 51 : offset + spacing * i;
        if (rng) {
          forwardS += rng.range(-10, 10);
          // 保护玩家出生点（中车道 s = 0），避免同车道紧贴或重叠
          if (lane === 1 && forwardS > -35 && forwardS < 45) {
            forwardS = forwardS < 0 ? -42 : 52;
          } else if (lane !== 1 && Math.abs(forwardS) < 12) {
            forwardS = forwardS < 0 ? -18 : 18;
          }
        }
        add(lane, forwardS, speed, 1, i === (lane === 1 ? 1 : 2));
        const oppS = 52 + lane * 67 + i * 159 + (rng ? rng.range(-18, 18) : 0);
        const oppSpeed = 114 - lane * 14 + (rng ? rng.range(-4, 4) : 0);
        add(lane, oppS, oppSpeed, -1, lane === 2 && i === 0);
      }
    }
  }

  /** 新增的车只从视距外加入，每级各增加一辆同向车和对向车。 */
  growTo(count: number, playerS: number, rng: SeededRandom): void {
    while (this.cars.length < count) {
      const id = this.cars.length + 1;
      const direction = id % 2 === 0 ? -1 : 1;
      const lane = rng.pick(LANES)!;
      const x = direction * getForwardLaneCenterX(lane);
      const behind = direction === 1 && id % 4 === 1;
      let s = playerS + (behind ? -350 : 365);
      while (this.cars.some(c => Math.abs(c.x - x) < 2 && Math.abs(c.s - s) < 50)) {
        s += behind ? -55 : 55;
      }
      const truck = !behind && id % 5 === 0;
      const speed = behind ? rng.range(30, 34) : rng.range(21, truck ? 25 : 30);
      this.cars.push({ id, lane, direction, s, x, prevS: s, prevX: x, speed, cruise: speed,
        truck, loaded: truck, yaw: direction === 1 ? 0 : Math.PI, braking: false, cooldown: 0 });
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

  step(h: number, player: RoadUser, brakingOrOverrides?: number | readonly TrafficOverride[], cargo?: CargoPose | null): void {
    const overrides = typeof brakingOrOverrides === 'number'
      ? [{ id: brakingOrOverrides, braking: true, brakeDecel: -7 }]
      : brakingOrOverrides;
    for (const car of this.cars) {
      car.prevS = car.s;
      car.prevX = car.x;
      car.cooldown = Math.max(0, car.cooldown - h);
      const override = overrides?.find(o => o.id === car.id);
      if (override?.targetLane !== undefined) {
        car.lane = override.targetLane;
      }
      let leader = this.leader(car, car.x, player);
      if (cargo && car.direction > 0 && cargo.s > car.s && Math.abs(cargo.x - car.x) < 1.9 &&
          (!leader || cargo.s < leader.s)) leader = cargo;
      let a = acceleration(car, leader);
      if (override?.approachSpeed !== undefined) {
        const desired = Math.max(-3.8, Math.min(3.2, (override.approachSpeed - car.speed) * 1.6));
        a = leader ? Math.min(desired, acceleration({ ...car, cruise: 42 }, leader)) : desired;
      }
      if (override?.braking) a = Math.min(a, override.brakeDecel ?? -7);
      if (!override) this.chooseLane(car, player, a);
      car.braking = a < -0.8;
      car.speed = Math.max(0, car.speed + a * h);
      car.s += car.direction * car.speed * h;
      const target = car.direction * getForwardLaneCenterX(car.lane);
      const limit = override?.lateralSpeed ?? 1.6;
      const lateral = Math.max(-limit, Math.min(limit, (target - car.x) * (override?.lateralSpeed ? 4 : 2)));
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
        car.loaded = car.truck;
      }
    }
  }
}
