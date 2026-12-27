import { SeededRandom } from '../rng/SeededRandom';
import type { Incident } from '../model';
import type { TrafficOverride } from '../scenarios/types';
import { vehicleKind, type BossKind, type TrafficCar } from '../traffic/TrafficSystem';
import type { VehicleKind } from '../traffic/VehicleKinds';
import { getForwardLaneCenterX } from '../world/HighwayConfig';
import { stageAt } from '../world/StageTimeline';
import { identifyTarget } from './JudgeLedger';

type Counter = 'ram' | 'brake' | 'nails' | 'weave' | 'shot' | 'cargo' | 'smoke';
export interface PursuitState {
  id: string;
  targetId: number;
  kind: VehicleKind;
  boss?: BossKind;
  bounty: 2000 | 4000 | 8000;
  hp: number;
  maxHp: number;
  status: 'wanted' | 'chasing' | 'capture' | 'escaped';
  start: number;
  firstHit: number | null;
  end: number | null;
  damageAtStart: number;
  damaged?: boolean;
  repaired?: number;
  counter: Counter | null;
  counterUntil: number;
  counterX: number;
}

/** 每段两次通缉，首段只出普通车，二段起有高级车，三段起提升反击频率。 */
export function pursuitMilestone(index: number): number {
  return 10000 * Math.floor(index / 2) + (index % 2 ? 6650 : 1900);
}

/** 仅替代高级通缉，按局种子和序号抽取，不扰动车流或补给的随机序列。 */
export function bossAt(seed: number, index: number): BossKind | undefined {
  const roll = new SeededRandom(seed ^ Math.imul(index + 1, 0x9e3779b1)).next();
  return roll < .2 ? 'freight' : roll < .4 ? 'drift' : undefined;
}

export function announcePursuit(
  cars: readonly TrafficCar[], index: number, distance: number, playerS: number, time: number,
  damage: number, incidents: readonly Incident[], seed = 1, daily = false,
): PursuitState | null {
  if (incidents.length || distance < pursuitMilestone(index)) return null;
  // 日赛预定每次通缉的车型与强度；只在现有车流中找符合条件的车，避免当面换车。
  const stage = stageAt(daily ? pursuitMilestone(index) : distance);
  const advanced = stage >= 3 || (stage === 2 && index % 2 === 0);
  const boss = advanced ? bossAt(seed, index) : undefined;
  const kind = daily && !boss
    ? new SeededRandom(seed ^ Math.imul(index + 1, 0x13a42d)).pick(['sedan', 'sedan', 'truck'])
    : undefined;
  const candidates = cars.filter(c => (!kind || vehicleKind(c) === kind) && c.direction > 0 && c.lane !== 3 && !c.smashed && !c.wrecked &&
    !c.knockTimer && !c.disabledSec && !c.slipSec && identifyTarget(c) === 'civilian');
  // 优先就地标记视野内已有车辆，不空降新车，也不侵占警车和违规车的槽位。
  let car = candidates.filter(c => c.s - playerS >= 70 && c.s - playerS <= 375)
    .sort((a, b) => Math.abs(a.s - playerS - 175) - Math.abs(b.s - playerS - 175))[0];
  if (!car) {
    car = candidates.find(c => Math.abs(c.s - playerS) > 300);
    if (!car) return null;
    const laneX = getForwardLaneCenterX(car.lane);
    let s = playerS + 330;
    while (cars.some(c => c !== car && !c.smashed && Math.abs(c.x - laneX) < 2 && Math.abs(c.s - s) < 28)) s += 30;
    if (s > playerS + 520) return null;
    car.s = car.prevS = s;
    car.x = car.prevX = laneX;
  }
  car.boss = boss;
  car.bounty = boss ? 8000 : advanced ? 4000 : 2000;
  car.hp = boss === 'freight' ? 240 : boss === 'drift' ? 180 : advanced ? 160 : 100;
  car.counterCooldown = 2;
  return {
    id: `pursuit-${index + 1}`, targetId: car.id, kind: vehicleKind(car), boss,
    bounty: car.bounty, hp: car.hp, maxHp: car.hp, status: 'wanted',
    start: time, firstHit: null, end: null, damageAtStart: damage, counter: null,
    counterUntil: 0, counterX: car.x,
  };
}

export function chooseCounter(ds: number, dx: number, advanced: boolean): Counter | null {
  if (Math.abs(ds) < 8 && dx > 1.3 && dx < 5.7) return 'ram';
  if (ds > 0 && ds < 20 && dx <= 1.3) return 'brake';
  if (ds >= 20 && ds <= 60 && dx <= 2.1) return 'nails';
  if (ds > 0 && ds <= 40 && dx > 1.3 && dx <= 5.7) return 'weave';
  if (advanced && ds < -4 && ds >= -90 && dx <= 1.3) return 'shot';
  return null;
}

/** 反击开始时才触发一次发射。车道控制复用跟车系统，失控时可被道具打断。 */
export function pursuitOverride(
  p: PursuitState, car: TrafficCar, h: number,
  ctx: { s: number; x: number; time: number; distance: number; speed: number },
  fire: (kind: 'nails' | 'shot' | 'cargo') => void,
): TrafficOverride {
  const ds = car.s - ctx.s;
  const dx = Math.abs(car.x - ctx.x);
  const advanced = p.bounty >= 4000;
  const hard = stageAt(ctx.distance) >= 3;
  if (p.status === 'wanted' && Math.abs(ds) <= 300) p.status = 'chasing';
  car.counterCooldown = Math.max(0, (car.counterCooldown ?? 0) - h);
  const impaired = car.disabledSec || car.slipSec;
  if (ctx.time >= p.counterUntil || impaired) p.counter = null;
  if (!impaired && !p.counter && !car.counterCooldown && p.status === 'chasing') {
    p.counter = p.boss === 'freight' && ds >= 34 && ds <= 120 ? 'cargo'
      : p.boss === 'drift' && ds >= 20 && ds <= 88 ? 'smoke'
      : chooseCounter(ds, dx, advanced);
    if (p.counter) {
      p.counterUntil = ctx.time + (p.counter === 'smoke' ? 1.8 : p.counter === 'weave' ? 2.2 : p.counter === 'brake' ? 1.35 : 0.85);
      p.counterX = ctx.x;
      car.counterCooldown = p.counter === 'cargo' ? 4.2 : hard ? 3.6 : advanced ? 4.8 : 6.4;
      if (p.counter === 'smoke') fire('nails');
      else if (p.counter === 'nails' || p.counter === 'shot' || p.counter === 'cargo') fire(p.counter);
    }
  }

  // 远处略慢于玩家，贴近后提速。玩家停车时目标仍有最低车速，可自然逃脱。
  const speed = Math.min(p.boss === 'freight' ? 47 : advanced ? 70 : 56, Math.max(14, ctx.speed + (ds > 65 ? -10 : ds > 15 ? -1 : 7)));
  const override: TrafficOverride = { id: car.id, approachSpeed: speed, rogue: false, hazardLights: false };
  if (p.boss === 'drift' && !impaired) {
    // 远处等待追近，进入交战距离才全速蛇行，低速车型仍有出手机会。
    const phase = (ctx.time - p.start) * 2.65;
    override.approachSpeed = Math.min(220 / 3.6, ds > 85 ? Math.max(14, ctx.speed - 11) : ctx.speed + 8);
    override.targetX = getForwardLaneCenterX(1) + Math.sin(phase) * 3.55;
    override.lateralSpeed = 8.7;
  }
  if (p.counter === 'brake') {
    override.braking = true;
    override.brakeDecel = hard ? -16 : -12;
  } else if (p.counter === 'ram' || p.counter === 'weave') {
    const target = p.counter === 'ram' ? p.counterX : p.counterX + 2.3 * Math.sin((p.counterUntil - ctx.time) * 4.2);
    override.targetX = Math.min(getForwardLaneCenterX(2), Math.max(getForwardLaneCenterX(0), target));
    override.lateralSpeed = hard ? 7.5 : 5.8;
  }
  return override;
}

export function finishPursuit(p: PursuitState, car: TrafficCar | undefined, time: number, capture: boolean): void {
  p.status = capture ? 'capture' : 'escaped';
  p.counter = null;
  p.end = time;
  if (car) {
    if (!capture) car.boss = undefined;
    car.bounty = undefined;
    car.hp = undefined;
    car.counterCooldown = undefined;
  }
}
