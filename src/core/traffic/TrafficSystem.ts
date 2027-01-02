import type { DamageRegion } from '../model';
import type { SeededRandom } from '../rng/SeededRandom';
import type { CargoPose } from '../types';
import type { TrafficOverride } from '../scenarios/types';
import type { Biome } from '../world/BiomeTimeline';
import { getForwardLaneCenterX, getOppositeLaneCenterX, HIGHWAY_SPEC, TOTAL_ROAD_WIDTH } from '../world/HighwayConfig';
import { pickArcadeKind, VEHICLE_KIND_SPECS, type VehicleKind } from './VehicleKinds';

export type Lane = 0 | 1 | 2 | 3;
export type BossKind = 'freight' | 'drift';
interface RoadUser {
  boss?: BossKind;
  sirenActive?: boolean;
  demo?: boolean;
  s: number;
  x: number;
  speed: number;
  truck?: boolean;
  kind?: VehicleKind;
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
  kind?: VehicleKind;
  /** 违规/乱入高速目标（电动三轮、二轮、农机、逆行、倒车、恶意加塞等） */
  rogue?: boolean;
  /** 通缉期间保留同一辆交通车，避免距离回收将其突然传送。 */
  bounty?: 2000 | 4000 | 8000;
  hp?: number;
  counterCooldown?: number;
  disabledSec?: number;
  tethered?: boolean;
  slipSec?: number;
  punctureSec?: number;
  /** 危险报警双闪灯 */
  hazardLights?: boolean;
  indicator?: -1 | 1;
  /** 正在高速倒车 */
  reversing?: boolean;
  /** 在正向车道内逆向驶来 */
  wrongWay?: boolean;
  /** J 险情：后方失控大货车正在猛鸣喇叭 */
  honking?: boolean;
  /** F 险情：多车龟速并排堵路车 */
  blockade?: boolean;
  /** I 险情：隧道内/出口静止事故车 */
  wrecked?: boolean;
  /** 横向摇摆相位（非机动车/蛇形用） */
  wobblePhase?: number;
  /** 街机模式被撞飞清理状态 */
  smashed?: boolean;
  launchY?: number;
  launchPitch?: number;
  launchRoll?: number;
  launchVx?: number;
  launchVy?: number;
  launchVz?: number;
  launchAge?: number;
  /** 飞行途中定时爆炸的飞行年龄（秒）；undefined 表示纯撞飞不爆炸 */
  explodeAtAge?: number;
  /** 是否已完成爆炸触发 */
  exploded?: boolean;
  /** 大车/轻擦碰撞后的偏离路线与车身摇晃反馈状态 */
  knockTimer?: number;
  knockVx?: number;
  knockYaw?: number;
  knockRoll?: number;
  knockPhase?: number;
}

export const TRAFFIC_LENGTH = 4.4;
export const TRAFFIC_WIDTH = 1.82;
export const TRUCK_LENGTH = 8.17;
export const TRUCK_WIDTH = 2.34;
export const vehicleKind = (car: RoadUser): VehicleKind => car.boss === 'freight' ? 'truck' : car.boss === 'drift' ? 'sedan' : car.kind ?? (car.truck ? 'truck' : 'sedan');
export const vehicleLength = (car: RoadUser) => car.boss === 'freight' ? 13.2 : VEHICLE_KIND_SPECS[vehicleKind(car)].length;
export const vehicleWidth = (car: RoadUser) => VEHICLE_KIND_SPECS[vehicleKind(car)].width;
export const vehicleHeight = (car: RoadUser) => car.boss === 'freight' ? 4.05 : VEHICLE_KIND_SPECS[vehicleKind(car)].height;
const LANES: (0 | 1 | 2)[] = [0, 1, 2];
const BACK = 340;
const FRONT = 520;

// IDM 自由加速项和动态期望间距项，单位 m、s。
function acceleration(car: TrafficCar, leader?: RoadUser): number {
  const v = car.speed;
  // 静止车的期望车速可能为 0。避免 IDM 自由加速项计算 0 / 0。
  if (car.cruise <= 0) return v > 0 ? -9 : 0;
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

  reset(rng?: SeededRandom, arcade = false): void {
    this.cars.length = 0;
    const add = (
      lane: Lane,
      s: number,
      kmh: number,
      direction: 1 | -1,
      truck: boolean,
      kindOverride?: VehicleKind,
    ) => {
      const x = direction === 1 ? getForwardLaneCenterX(lane) : getOppositeLaneCenterX(lane === 3 ? 2 : lane);
      const kind: VehicleKind = kindOverride ?? (truck ? 'truck' : 'sedan');
      const spec = VEHICLE_KIND_SPECS[kind];
      const speed = kmh / 3.6;
      const isTruck = kind === 'truck';
      this.cars.push({
        id: this.cars.length + 1, lane, direction, s, x, prevS: s, prevX: x,
        speed, cruise: speed, yaw: direction === 1 ? 0 : Math.PI, braking: false, cooldown: 0,
        truck: isTruck, loaded: isTruck, kind,
        rogue: arcade && spec.innateRogue,
        wobblePhase: arcade && rng ? rng.range(0, Math.PI * 2) : 0,
      });
    };
    for (const lane of LANES) {
      const baseOffset = [-32, -54, -48][lane]!;
      const offset = rng ? baseOffset + rng.range(-16, 16) : baseOffset;
      const spacing = [168, 204, 184][lane]!;
      for (let i = -1; i <= 2; i++) {
        const baseSpeed = [118, 100, 92][lane]! + i * (lane === 1 ? 0 : -3);
        const speed = rng ? Math.max(86, baseSpeed + rng.range(-4, 4)) : baseSpeed;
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
        const defaultTruck = i === (lane === 1 ? 1 : 2);
        let fwdKind: VehicleKind | undefined;
        let fwdSpeed = speed;
        if (arcade && rng && !defaultTruck) {
          if (lane === 0 && i === 0) fwdKind = 'suv';
          else if (lane === 2 && i === 0) {
            fwdKind = 'bus';
            fwdSpeed = 100;
          } else if (lane === 2 && i === 2 && forwardS > 95) {
            fwdKind = rng.next() < 0.55 ? 'etrike' : 'ebike';
            const range = VEHICLE_KIND_SPECS[fwdKind].cruiseKmh;
            fwdSpeed = rng.range(range[0], range[1]);
          }
        }
        add(lane, forwardS, fwdSpeed, 1, defaultTruck, fwdKind);
        const oppS = 52 + lane * 67 + i * 159 + (rng ? rng.range(-18, 18) : 0);
        const oppSpeed = 128 - lane * 10 + (rng ? rng.range(-4, 4) : 0);
        const oppKind: VehicleKind | undefined = arcade && !((lane === 2 && i === 0)) && lane === 1 && i === 1 ? 'bus' : undefined;
        // 留出一个原本用于远端对向车的槽位，保持两种模式的车流预算和随机序列。
        if (lane === 2 && i === 2) {
          add(3, 72, VEHICLE_KIND_SPECS.police.cruiseKmh[0], 1, false, 'police');
        } else {
          add(lane, oppS, oppSpeed, -1, lane === 2 && i === 0, oppKind);
        }
      }
    }
    // 街机模式在应急车道与远端预置 3 辆误入的非机动车与拖拉机，保留正义执行乐趣且不拖慢主车道平均车速
    if (arcade && rng) {
      add(3, 165 + rng.range(0, 35), rng.range(38, 52), 1, false, 'etrike');
      add(2, 260 + rng.range(0, 45), rng.range(46, 62), 1, false, 'ebike');
      add(3, 390 + rng.range(0, 55), rng.range(30, 42), 1, false, 'tractor');
    }
  }

  /** 新增的车只从视距外加入，每级各增加一辆同向车和对向车。 */
  growTo(count: number, playerS: number, rng: SeededRandom, arcade = false, biome: Biome = 'plain'): void {
    while (this.cars.length < count) {
      const id = this.cars.length + 1;
      const direction = id % 2 === 0 ? -1 : 1;
      const pickEmergency = arcade && direction === 1 && id % 9 === 0;
      const lane: Lane = pickEmergency ? 3 : rng.pick(LANES)!;
      const x = direction === 1 ? getForwardLaneCenterX(lane) : getOppositeLaneCenterX(lane === 3 ? 2 : lane);
      const behind = direction === 1 && !pickEmergency && id % 4 === 1;
      let s = playerS + (behind ? -350 : 365);
      while (this.cars.some(c => Math.abs(c.x - x) < 2 && Math.abs(c.s - s) < 50)) {
        s += behind ? -55 : 55;
      }
      const kind: VehicleKind = arcade
        ? pickArcadeKind(biome, rng.next(), lane, behind)
        : (!behind && id % 5 === 0 ? 'truck' : 'sedan');
      const spec = VEHICLE_KIND_SPECS[kind];
      const truck = kind === 'truck';
      const speed = arcade
        ? (behind ? rng.range(32, 38) : rng.range(spec.cruiseKmh[0], spec.cruiseKmh[1]) / 3.6)
        : (behind ? rng.range(32, 37) : rng.range(truck ? 24.5 : 28.5, truck ? 29 : 36.5));
      this.cars.push({
        id, lane, direction, s, x, prevS: s, prevX: x, speed, cruise: speed,
        truck, loaded: truck, kind,
        rogue: arcade && spec.innateRogue,
        wobblePhase: arcade ? rng.range(0, Math.PI * 2) : 0,
        yaw: direction === 1 ? 0 : Math.PI, braking: false, cooldown: 0,
      });
    }
  }

  /** 街机模式正义执行：沿车头正前方高抛撞飞；可选当场或飞行途中二次爆炸 */
  launchRogue(
    carId: number,
    playerSpeedMs: number,
    playerX: number,
    explodeAtAge?: number,
    allowPolice = false,
    powerBoost = 1,
  ): TrafficCar | null {
    const car = this.cars.find(c => c.id === carId);
    if (!car || car.smashed || (!allowPolice && car.kind === 'police')) return null;
    const spec = VEHICLE_KIND_SPECS[vehicleKind(car)];
    const lightBoost = spec.lightTarget ? 1.28 : 1.05;
    car.smashed = true;
    car.explodeAtAge = explodeAtAge;
    car.exploded = false;
    // 稍微向左右偏移一点点，主方向强势往前（+s）高高飞出，让玩家亲眼看着它从车头往前翻滚飞远
    const sideOffset = car.x - playerX;
    const pushSide = Math.abs(sideOffset) > 0.15 ? Math.sign(sideOffset) : (car.id % 2 === 0 ? 1 : -1);
    car.launchAge = 0;
    car.launchY = 0.3;
    car.launchPitch = 0;
    car.launchRoll = 0;
    car.launchVx = pushSide * (2.6 + Math.min(3.8, playerSpeedMs * 0.055)) * lightBoost * (0.85 + powerBoost * 0.45);
    car.launchVy = (11.5 + Math.min(8.5, playerSpeedMs * 0.14)) * lightBoost * powerBoost;
    car.launchVz = Math.max(40, playerSpeedMs * 1.48 + 16) * (0.75 + powerBoost * 0.35);
    return car;
  }

  /**
   * 碰撞反馈：路人车与巡逻警车被撞都不会纹丝不动！
   * - 巡逻警车：轻微剐蹭时摇晃偏离并保留继续行驶；高速重撞则高抛翻滚撞飞
   * - 大车（货车/大客车）：沉重撞偏离路线、车身剧烈摇晃并开启双闪急刹
   * - 小车（轿车/SUV）：高速碰撞直接翻滚撞飞，低速轻擦则大幅甩尾偏离路线
   */
  reactToImpact(
    carId: number,
    playerSpeedMs: number,
    playerX: number,
    impulseRatio: number,
    region?: DamageRegion,
  ): 'launched' | 'deflected' | null {
    const car = this.cars.find(c => c.id === carId);
    if (!car || car.smashed || car.direction < 0 || car.bounty) return null;
    const kind = vehicleKind(car);
    const isHeavy = kind === 'truck' || kind === 'bus';
    const isPolice = kind === 'police';
    const sideOffset = car.x - playerX;
    // 优先顺着撞击偏移侧推开；若几乎正尾追，则往道路更宽敞的一侧偏离
    let pushSide = Math.abs(sideOffset) > 0.12 ? Math.sign(sideOffset) : 0;
    if (pushSide === 0) {
      pushSide = car.x > (HIGHWAY_SPEC.medianWidth / 2 + TOTAL_ROAD_WIDTH / 2) * 0.5 ? -1 : 1;
    }

    // 巡逻警车按撞击强度分级：侧向轻擦需更大冲击才撞飞，保证轻微剐蹭可继续开、重撞才会撞飞
    const sideGraze = region === 'left' || region === 'right';
    const policeLaunchThreshold = sideGraze ? 7.2 : 5.2;
    const shouldLaunch = isPolice
      ? impulseRatio >= policeLaunchThreshold
      : (!isHeavy && (impulseRatio >= 3.0 || playerSpeedMs >= 22));

    if (shouldLaunch) {
      car.smashed = true;
      car.exploded = false;
      car.explodeAtAge = undefined;
      car.knockTimer = 0;
      car.launchAge = 0;
      car.launchY = 0.28;
      car.launchPitch = 0;
      car.launchRoll = 0;
      const forceScale = Math.min(1.4, 0.85 + impulseRatio * 0.04);
      car.launchVx = pushSide * (4.4 + Math.min(5.2, playerSpeedMs * 0.08)) * forceScale;
      car.launchVy = (8.2 + Math.min(5.8, playerSpeedMs * 0.11)) * forceScale;
      car.launchVz = Math.max(32, playerSpeedMs * 1.32 + 12);
      return 'launched';
    }

    // 大车、小车低速轻擦或警车轻微剐蹭：产生可见偏离与车身摇晃
    const heavyScale = isHeavy ? 1.0 : isPolice ? 0.85 : 1.35;
    const clampedImp = Math.max(2, Math.min(24, impulseRatio));
    car.knockTimer = isHeavy ? 2.1 : isPolice ? 1.35 : 1.5;
    car.knockPhase = 0;
    car.knockVx = pushSide * Math.min(9.0, (3.6 + clampedImp * 0.26) * heavyScale);
    car.knockYaw = -pushSide * Math.min(0.46, (0.20 + clampedImp * 0.013) * heavyScale);
    car.knockRoll = pushSide * Math.min(0.30, (0.14 + clampedImp * 0.008) * heavyScale);
    car.speed = Math.max(car.speed, Math.min(36, car.speed + Math.min(9, 2.2 + clampedImp * 0.32)));
    car.hazardLights = true;
    car.braking = true;
    car.cooldown = Math.max(car.cooldown, 3.0);
    return 'deflected';
  }

  private leader(car: TrafficCar, x: number, player: RoadUser): RoadUser | undefined {
    let closest: RoadUser | undefined;
    let gap = Infinity;
    if (car.direction === 1 && Math.abs(player.x - x) < 1.95 && player.s > car.s) {
      closest = player;
      gap = player.s - car.s;
    }
    for (const other of this.cars) {
      if (other.smashed || other.wrongWay || other.direction !== car.direction || Math.abs(other.x - x) > 1.95) continue;
      const ds = (other.s - car.s) * car.direction;
      if (ds > 0 && ds < gap) {
        gap = ds;
        closest = other;
      }
    }
    return closest;
  }

  // 简化 MOBIL：有显著加速度收益、后车无需急刹且目标车道有空位时才变道。
  /** 同车道整车让道前检查前后两秒的纵向间距。相邻车只在本车道内靠边。 */
  private yieldToSiren(car: TrafficCar, player: RoadUser): number | undefined {
    const ahead = car.s - player.s;
    if (!player.sirenActive || player.speed < 0 || ahead < 15 || ahead > 90 ||
        car.direction < 0 || car.lane === 3 || car.rogue || car.bounty || car.hazardLights ||
        car.wrongWay || car.reversing || car.blockade || car.wrecked || car.disabledSec) return;
    const center = getForwardLaneCenterX(car.lane);
    const dx = center - player.x;
    const width = HIGHWAY_SPEC.laneWidth;
    if (Math.abs(dx) > 1.5 * width) return;
    if (Math.abs(dx) > width / 2) {
      const side = dx < 0 ? -1 : 1;
      car.indicator = side;
      return center + side * Math.min(0.42, (width - vehicleWidth(car)) / 2 - 0.16);
    }
    if (Math.abs(car.x - center) > 0.4) return center;
    for (const lane of LANES) {
      if (Math.abs(lane - car.lane) !== 1) continue;
      const x = getForwardLaneCenterX(lane);
      const blocked = this.cars.some(other => {
        if (other === car || other.smashed || (other.lane !== lane && Math.abs(other.x - x) > 2.4)) return false;
        if (other.direction < 0) return false;
        const gap = other.s - car.s;
        const relative = (other.wrongWay || other.reversing ? -other.speed : other.speed) - car.speed;
        const clearance = (vehicleLength(car) + vehicleLength(other)) / 2 + 9;
        return Math.abs(gap) < clearance || Math.sign(gap) * (gap + 2.3 * relative) < clearance;
      });
      if (blocked) continue;
      car.indicator = lane < car.lane ? -1 : 1;
      car.lane = lane;
      car.cooldown = 6;
      return x;
    }
    return center;
  }

  private chooseLane(car: TrafficCar, player: RoadUser, current: number): void {
    if (car.direction < 0 || car.lane === 3 || car.wrongWay || car.reversing || car.smashed) return;
    if (VEHICLE_KIND_SPECS[vehicleKind(car)].innateRogue) return;
    if (car.cooldown > 0 || current > -0.6) return;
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
      car.indicator = undefined;
      car.cooldown = Math.max(0, car.cooldown - h);

      // 已被街机模式撞飞的违规目标：高抛翻滚飞出高速，随后在远端重置回收
      if (car.smashed) {
        car.launchAge = (car.launchAge ?? 0) + h;
        car.launchVy = (car.launchVy ?? 0) - 16.5 * h;
        car.x += (car.launchVx ?? 0) * h;
        car.s += (car.launchVz ?? 0) * h;
        car.launchY = Math.max(0, (car.launchY ?? 0) + (car.launchVy ?? 0) * h);
        car.yaw += 8.6 * h;
        car.launchPitch = (car.launchPitch ?? 0) + 7.2 * h;
        car.launchRoll = (car.launchRoll ?? 0) + 10.4 * h;
        if (car.launchAge > 2.6) {
          this.recycleCar(car, player, Math.max(FRONT, player.speed * 9.5));
        }
        continue;
      }

      // 失灵与打滑优先于险情的油门/转向覆盖，倒车与逆行仍按原方向减速。
      if (car.disabledSec || car.slipSec) {
        car.disabledSec = Math.max(0, (car.disabledSec ?? 0) - h);
        car.slipSec = Math.max(0, (car.slipSec ?? 0) - h);
        car.braking = true;
        car.hazardLights = true;
        car.speed = Math.max(0, car.speed - (car.disabledSec ? 13 : 8) * h);
        car.s += car.speed * (car.wrongWay || car.reversing ? -1 : car.direction) * h;
        const sway = car.slipSec ? 0.56 * Math.sin(car.slipSec * Math.PI * 2 / 1.5) : 0;
        car.yaw = (car.wrongWay || car.direction < 0 ? Math.PI : 0) + sway;
        const halfWidth = vehicleWidth(car) * 0.5 + 0.10;
        const minX = car.direction > 0 ? HIGHWAY_SPEC.medianWidth / 2 + halfWidth : -TOTAL_ROAD_WIDTH / 2 + halfWidth;
        const maxX = car.direction > 0 ? TOTAL_ROAD_WIDTH / 2 - halfWidth : -HIGHWAY_SPEC.medianWidth / 2 - halfWidth;
        car.x = Math.min(maxX, Math.max(minX, car.x - Math.sin(sway) * Math.min(7, car.speed) * h));
        if (car.tethered) {
          const rail = car.x < (minX + maxX) * 0.5 ? minX : maxX;
          car.x += (rail - car.x) * Math.min(1, 7 * h);
          car.lane = rail === minX ? 0 : 2;
          if (!car.disabledSec) car.tethered = false;
        }
        if (!car.disabledSec && !car.slipSec) car.hazardLights = false;
        continue;
      }

      // 被撞偏离路线的大车或轻擦小车：横向甩偏、车身摇晃，随后稳住车身并入落点车道
      if ((car.knockTimer ?? 0) > 0) {
        const remaining = Math.max(0, (car.knockTimer ?? 0) - h);
        car.knockTimer = remaining;
        car.knockPhase = (car.knockPhase ?? 0) + h * 7.8;
        const decay = Math.min(1, remaining / 1.4);
        car.braking = remaining > 0.35;
        car.speed = Math.max(8, car.speed - 3.6 * h);
        car.s += car.speed * h;
        car.knockVx = (car.knockVx ?? 0) * Math.exp(-2.1 * h);
        car.x += (car.knockVx ?? 0) * h;

        const halfW = vehicleWidth(car) * 0.5 + 0.15;
        const minX = HIGHWAY_SPEC.medianWidth / 2 + halfW;
        const maxX = TOTAL_ROAD_WIDTH / 2 - halfW;
        if (car.x < minX) {
          car.x = minX;
          car.knockVx = Math.abs(car.knockVx ?? 0) * 0.45;
        } else if (car.x > maxX) {
          car.x = maxX;
          car.knockVx = -Math.abs(car.knockVx ?? 0) * 0.45;
        }

        // 使用 sin 平滑起势，避免第一帧 16ms 内刚体瞬时旋转把玩家拍飞出护栏
        const sway = Math.sin(car.knockPhase) * decay;
        const rollWave = Math.sin(car.knockPhase * 1.15) * decay;
        car.yaw = (car.knockYaw ?? 0) * sway;
        car.launchRoll = (car.knockRoll ?? 0) * rollWave;
        if (remaining <= 0) {
          car.knockVx = 0;
          car.knockYaw = 0;
          car.knockRoll = 0;
          car.launchRoll = 0;
          if (car.kind === 'police') {
            car.lane = 3;
            car.hazardLights = false;
          } else {
            // 稳定后落入当前最接近的正向车道，不会突兀弹回原车道
            let nearestLane: 0 | 1 | 2 = 1;
            let bestDist = Infinity;
            for (const lane of LANES) {
              const dist = Math.abs(car.x - getForwardLaneCenterX(lane));
              if (dist < bestDist) {
                bestDist = dist;
                nearestLane = lane;
              }
            }
            car.lane = nearestLane;
          }
        }
        continue;
      }

      const patrol = car.kind === 'police';
      if (patrol) car.lane = 3;
      const override = patrol ? undefined : overrides?.find(o => o.id === car.id);
      if (override?.targetLane !== undefined) {
        car.lane = override.targetLane;
      }
      if (override?.hazardLights !== undefined) car.hazardLights = override.hazardLights;
      if (override?.reversing !== undefined) car.reversing = override.reversing;
      if (override?.wrongWay !== undefined) car.wrongWay = override.wrongWay;
      car.honking = !!override?.honking;
      if (override?.blockade !== undefined) car.blockade = override.blockade;
      else if (!override) car.blockade = false;
      if (override?.wrecked !== undefined) car.wrecked = override.wrecked;
      if (override?.rogue !== undefined) {
        car.rogue = override.rogue;
      } else if (!car.wrongWay && !car.reversing && !car.blockade) {
        car.rogue = VEHICLE_KIND_SPECS[vehicleKind(car)].innateRogue;
      }

      // I 险情：隧道静止事故车（停稳斜摆并开双闪，不自动驶离）
      if (car.wrecked) {
        car.speed = 0;
        car.braking = false;
        car.hazardLights = true;
        if (override?.fixedYaw !== undefined) car.yaw = override.fixedYaw;
        const backEdgeWreck = Math.max(BACK, player.speed * 5.5, -player.speed * 9.5);
        if (car.s - player.s < -backEdgeWreck) {
          this.recycleCar(car, player, Math.max(FRONT, player.speed * 9.5));
        }
        continue;
      }

      // 逆行与倒车车辆采用独立纵向/横向运动
      if (car.wrongWay || car.reversing) {
        const desiredSpeed = override?.approachSpeed ?? (car.wrongWay ? 23 : 6.5);
        car.speed = Math.max(0, car.speed + Math.max(-6, Math.min(6, (desiredSpeed - car.speed) * 2.5)) * h);
        car.braking = false;
        car.s -= car.speed * h;
        const targetX = override?.targetX ?? getForwardLaneCenterX(car.lane);
        const limit = override?.lateralSpeed ?? 2.2;
        const lateral = Math.max(-limit, Math.min(limit, (targetX - car.x) * 3.5));
        car.x += lateral * h;
        car.yaw = car.wrongWay
          ? Math.PI + Math.atan2(lateral, Math.max(5, car.speed))
          : -Math.atan2(lateral, Math.max(5, car.speed));
      } else {
        let leader = override?.ignoreLeader ? undefined : this.leader(car, car.x, player);
        if (!override?.ignoreLeader && cargo && car.direction > 0 && cargo.s > car.s && Math.abs(cargo.x - car.x) < 1.9 &&
            (!leader || cargo.s < leader.s)) leader = cargo;
        let a = override?.ignoreLeader ? 0 : acceleration(car, leader);
        if (override?.approachSpeed !== undefined) {
          const maxAccel = override.ignoreLeader || car.bounty ? 9.5 : 3.2;
          const minAccel = override.ignoreLeader || car.bounty ? -6.0 : -3.8;
          const desired = Math.max(minAccel, Math.min(maxAccel, (override.approachSpeed - car.speed) * 1.8));
          a = leader ? Math.min(desired, acceleration({ ...car, cruise: Math.max(42, override.approachSpeed) }, leader)) : desired;
        }
        if (override?.braking) a = Math.min(a, override.brakeDecel ?? -7);
        const yieldX = override ? undefined : this.yieldToSiren(car, player);
        // 首页可长时间停留。让中车道按当前车型巡航，避免高速展车追上前车后带着碰撞接管。
        if (!player.demo && !override && yieldX === undefined) this.chooseLane(car, player, a);
        const pacing = player.demo && car.direction === 1 && car.lane === 1;
        car.braking = !pacing && !override?.ignoreLeader && a < -0.8;
        car.speed = pacing ? player.speed : Math.max(0, car.speed + a * h);
        car.s += car.direction * car.speed * h;

        const kindSpec = VEHICLE_KIND_SPECS[vehicleKind(car)];
        const wobbleFreq = kindSpec.wobbleFreq;
        const wobbleAmp = override?.wobbleAmp ?? kindSpec.wobbleAmp;
        let wobbleOffset = 0;
        if (car.direction > 0 && wobbleAmp > 0) {
          car.wobblePhase = (car.wobblePhase ?? 0) + h * (override?.wobbleFreq ?? wobbleFreq);
          wobbleOffset = Math.sin(car.wobblePhase) * wobbleAmp;
        }
        const laneCenter = car.direction === 1
          ? getForwardLaneCenterX(car.lane)
          : getOppositeLaneCenterX(car.lane === 3 ? 2 : car.lane);
        const target = (override?.targetX ?? yieldX ?? laneCenter) + wobbleOffset;
        const limit = override?.lateralSpeed ?? (yieldX !== undefined ? 2.45 : wobbleAmp > 0 ? 2.8 : 1.6);
        const gain = override?.lateralSpeed ? 4 : (wobbleAmp > 0 ? 2.5 : 2);
        const lateral = Math.max(-limit, Math.min(limit, (target - car.x) * gain));
        car.x += lateral * h;
        const driftAngle = car.boss === 'drift' ? .026 * lateral : 0;
        car.yaw = car.direction < 0 ? Math.PI : -Math.atan2(lateral, Math.max(5, car.speed)) - driftAngle;
      }

      // 在雾外回收，避开同车道车辆。高速下按车速拉远回收边界。
      const backEdge = Math.max(BACK, player.speed * 5.5, -player.speed * 9.5);
      const frontEdge = Math.max(FRONT, player.speed * 9.5);
      const relative = car.s - player.s;
      const moveVel = (car.wrongWay || car.reversing) ? -car.speed : car.direction * car.speed;
      if (!car.bounty && ((relative < -backEdge && moveVel < player.speed) ||
          (relative > frontEdge && moveVel > player.speed))) {
        const edge = relative > frontEdge ? -backEdge : frontEdge;
        this.recycleCar(car, player, edge);
      }
    }
  }

  private recycleCar(car: TrafficCar, player: RoadUser, edge: number): void {
    const laneCenter = car.direction === 1
      ? getForwardLaneCenterX(car.lane)
      : getOppositeLaneCenterX(car.lane === 3 ? 2 : car.lane);
    let s = player.s + edge;
    for (let attempt = 0; attempt < this.cars.length; attempt++) {
      if (!this.cars.some(o => o !== car && !o.smashed && Math.abs(o.x - laneCenter) < 2 && Math.abs(o.s - s) < 55)) break;
      s += Math.sign(edge) * 56;
    }
    car.boss = undefined;
    const spec = VEHICLE_KIND_SPECS[vehicleKind(car)];
    car.prevS = car.s = s;
    car.prevX = car.x = laneCenter;
    car.speed = car.cruise;
    car.bounty = car.hp = car.counterCooldown = undefined;
    car.tethered = false;
    car.slipSec = car.disabledSec = undefined;
    car.loaded = car.truck;
    car.smashed = false;
    car.wrongWay = false;
    car.reversing = false;
    car.hazardLights = false;
    car.honking = false;
    car.blockade = false;
    car.wrecked = false;
    car.rogue = spec.innateRogue;
    car.launchY = 0;
    car.launchPitch = 0;
    car.launchRoll = 0;
    car.launchAge = 0;
    car.explodeAtAge = undefined;
    car.exploded = false;
    car.knockTimer = 0;
    car.knockVx = 0;
    car.knockYaw = 0;
    car.knockRoll = 0;
    car.knockPhase = 0;
    car.yaw = car.direction === 1 ? 0 : Math.PI;
  }
}
