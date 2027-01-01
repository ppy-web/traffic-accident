import { creditMission, drawMission, type Mission, type MissionKind } from '../scoring/MissionSystem';
import { advanceCargo, dropCargo, type BossCargo } from './BossCargo';
import type { PitStop } from '../world/PitStopTimeline';
import type { Incident } from '../model';
import type { TrafficOverride } from '../scenarios/types';
import type { ArcadeRewards, RewardSnapshot } from '../scoring/ArcadeRewards';
import type { TrafficCar, TrafficSystem } from '../traffic/TrafficSystem';
import { ITEM_SLOT_COUNT, ItemSystem, type Inventory, type ItemKind, type ItemSlotIndex, type SupplySchedule } from './ItemSystem';
import { identifyTarget } from './JudgeLedger';
import { aimMissile, aimNet, fire, stepProjectiles, type Projectile } from './Projectiles';
import { announcePursuit, finishPursuit, pursuitOverride, type PursuitState } from './PursuitSystem';

export type { ItemKind, PursuitState, Projectile };
export { ITEM_PICKUP_COUNT, type ItemBox, type ItemSlot } from './ItemSystem';

export interface CombatState extends Inventory {
  projectiles: Projectile[];
  cargoDrops?: BossCargo[];
  shieldSec?: number;
  pit?: PitStop;
  mission?: Mission;
  lastLaunch?: { id: number; kind: ItemKind; at: number };
  lock: { targetId: number } | null;
  pursuit: PursuitState | null;
}

export interface CombatSnapshot {
  state: CombatState;
  rewards: RewardSnapshot;
  supply: SupplySchedule;
  pursuitIndex: number;
  seed?: number;
  shotId: number;
  pendingUse: boolean;
}

export interface CombatContext {
  time: number;
  distance: number;
  s: number;
  x: number;
  speed: number;
  damage: number;
  incidents: readonly Incident[];
}

export interface CombatEffects {
  nails: { s: number; x: number } | null;
  playerHit: boolean;
  policeHit: boolean;
  smash: TrafficCar | null;
  blast: { x: number; s: number; scale: number; explosive: boolean; fromItem?: boolean } | null;
  changed: boolean;
}

export function emptyCombatState(): CombatState {
  return { slots: [null, null, null], selected: 0, boxes: [], projectiles: [], lock: null, pursuit: null };
}

const emptyEffects = (): CombatEffects =>
  ({ nails: null, playerHit: false, policeHit: false, smash: null, blast: null, changed: false });

/** 战斗使用独立的里程和随机序列。只有固定步能改变弹道、车流和判官积分。 */
export class CombatSystem {
  private readonly items = new ItemSystem();
  private live = emptyCombatState();
  private effects = emptyEffects();
  private pursuitIndex = 0;
  private seed = 1;
  private shotId = 0;
  private pendingUse = false;
  private ramDamage = 0;
  private prevS = 0;

  constructor(private readonly traffic: TrafficSystem, private readonly rewards: ArcadeRewards) {}

  get state(): CombatState { return this.live; }

  reset(seed: number, daily = false): void {
    this.seed = seed;
    this.items.reset(seed, daily);
    this.live = emptyCombatState();
    this.live.mission = drawMission(seed);
    this.pursuitIndex = this.shotId = 0;
    this.pendingUse = false;
  }

  snapshot(): CombatSnapshot {
    return structuredClone({
      state: this.live, rewards: this.rewards.save(), supply: this.items.save(),
      pursuitIndex: this.pursuitIndex, seed: this.seed, shotId: this.shotId, pendingUse: this.pendingUse,
    });
  }

  restore(snapshot: CombatSnapshot): void {
    const s = structuredClone(snapshot);
    this.live = s.state;
    this.items.restore(s.supply);
    this.rewards.restore(s.rewards);
    this.seed = s.seed ?? this.seed;
    this.pursuitIndex = s.pursuitIndex;
    this.shotId = s.shotId;
    this.pendingUse = s.pendingUse;
  }

  credit(kind: MissionKind, time: number, count = 1): boolean {
    const before = this.live.mission;
    if (!before) return false;
    this.live.mission = creditMission(before, kind, time, count);
    return this.live.mission !== before;
  }

  resupply(distance: number, repaired: number): void {
    this.items.restock(this.live, distance);
    const p = this.live.pursuit;
    if (p && p.end === null) p.repaired = (p.repaired ?? 0) + repaired;
  }

  cycle(slot?: number): void {
    this.live.selected = slot === 0 || slot === 1 || slot === 2
      ? slot
      : ((this.live.selected + 1) % ITEM_SLOT_COUNT) as ItemSlotIndex;
  }

  use(): void {
    this.pendingUse = !!this.live.slots[this.live.selected];
  }

  announce(distance: number, s: number, time: number, damage: number, incidents: readonly Incident[]): PursuitState | null {
    if (this.live.pursuit) return null;
    const p = announcePursuit(this.traffic.cars, this.pursuitIndex, distance, s, time, damage, incidents, this.seed, this.items.isDaily);
    if (p) {
      this.pursuitIndex++;
      this.live.pursuit = p;
    }
    return p;
  }

  beforeStep(h: number, ctx: CombatContext, overrides: readonly TrafficOverride[] = []): readonly TrafficOverride[] {
    this.effects = emptyEffects();
    this.ramDamage = 0;
    this.prevS = ctx.s;
    const { pursuit: p, slots, selected, projectiles } = this.live;
    this.items.supply(this.live, ctx.distance, ctx.s, ctx.x, p?.end === null, !!ctx.incidents.length);
    const slot = slots[selected];
    if (this.live.shieldSec) this.live.shieldSec = Math.max(0, this.live.shieldSec - h);
    const net = this.pendingUse && slot?.kind === 'grapple-net' ? aimNet(this.traffic.cars, ctx.s, ctx.x) : null;
    if (this.pendingUse && slot && (slot.kind === 'juggernaut'
      ? !this.live.shieldSec
      : fire(projectiles, ++this.shotId, slot.kind, ctx.s, ctx.x, false, net?.targetId))) {
      if (slot.kind === 'juggernaut') {
        this.live.shieldSec = 5;
        this.shotId++;
      }
      this.live.lastLaunch = { id: this.shotId, kind: slot.kind, at: ctx.time };
      slot.count--;
      if (slot.count <= 0) {
        slots[selected] = null;
        const next = slots.findIndex(s => s !== null);
        if (next >= 0) this.live.selected = next as ItemSlotIndex;
      }
      this.effects.changed = true;
    }
    this.pendingUse = false;

    if (!ctx.incidents.length && !p) return overrides;
    const combined = [...overrides];
    // 大多数肇事者使用可撞飞的软碰撞；后方追尾货车保留实体碰撞以推动玩家。
    for (const incident of ctx.incidents) {
      for (const id of incident.targetIds ?? [incident.targetId]) {
        if (id <= 0) continue;
        const car = this.traffic.cars.find(c => c.id === id);
        if (!car || car.bounty || car.kind === 'police' || car.smashed) continue;
        const index = combined.findIndex(o => o.id === id);
        const rogue = incident.type !== 'rearTruck';
        if (index === -1) combined.push({ id, rogue });
        else combined[index] = { ...combined[index]!, rogue };
      }
    }
    if (p && p.end !== null && ctx.time - p.end >= 3) this.live.pursuit = null;
    if (p?.end === null) {
      const car = this.traffic.cars.find(c => c.id === p.targetId);
      if (car && !car.smashed && car.bounty) {
        combined.unshift(pursuitOverride(p, car, h, ctx, kind => {
          if (kind === 'cargo') this.live.cargoDrops = dropCargo(car);
          else if (kind === 'nails') this.effects.nails = { s: car.s - 4, x: car.x };
          else fire(projectiles, ++this.shotId, 'missile', car.s, car.x, true);
          this.effects.changed = true;
        }));
      }
    }
    return combined;
  }

  /** 每个合并接触事件结算一次，避免持续贴车按帧刷分。 */
  ram(car: TrafficCar, impulseRatio: number, heavy = false): void {
    const pursuit = this.live.pursuit;
    if (pursuit && car.bounty && car.id === pursuit.targetId && impulseRatio > 0) {
      // 重卡拦截也走正常的抓获、掉落和任务结算，不提前移除追击目标。
      this.ramDamage = heavy ? pursuit.hp
        : Math.max(this.ramDamage, Math.min(75, 10 + Math.round(impulseRatio * 2.4)));
    }
  }

  afterStep(h: number, ctx: CombatContext): CombatEffects {
    const state = this.live;
    const fx = this.effects;
    const cars = this.traffic.cars;
    if (this.items.pickUp(state, this.prevS, ctx.s, ctx.x)) fx.changed = true;
    const p = state.pursuit;
    const target = p && p.end === null ? cars.find(c => c.id === p.targetId) : undefined;
    if (target && p && this.ramDamage) this.damageTarget(p, target, this.ramDamage, ctx.time, false);

    fx.playerHit = stepProjectiles(state.projectiles, h, cars, this.prevS, ctx.s, ctx.x, (car, kind) => {
      if (kind === 'juggernaut') return;
      const identity = identifyTarget(car, ctx.incidents);
      fx.changed = true;
      if (kind === 'grapple-net') {
        car.disabledSec = 2.5;
        car.speed = 0;
        car.tethered = true;
        if (identity === 'wanted' && p) {
          p.counter = null;
          this.damageTarget(p, car, 30, ctx.time, true);
        } else this.rewards.onTargetHit(ctx.time, true);
        return;
      }
      if (kind === 'emp') car.disabledSec = 3.5;
      if (identity === 'wanted' && p) {
        if (kind === 'frog') car.slipSec = 1.5;
        if (kind === 'oil-banana') {
          car.slipSec = 2;
          car.speed *= 0.32;
        }
        if (kind !== 'missile') p.counter = null;
        const damage = { missile: 35, frog: 45, emp: 25, 'oil-banana': 30 }[kind];
        fx.blast = { x: car.x, s: car.s, scale: kind === 'frog' ? 2.4 : kind === 'emp' ? 2.2 : 1.9, explosive: true, fromItem: true };
        this.damageTarget(p, car, damage, ctx.time, true);
        return;
      }
      if (kind === 'oil-banana') {
        fx.smash = this.traffic.launchRogue(car.id, ctx.speed, ctx.x, undefined, true, 1.1);
        car.launchVz = -9;
        car.honking = false;
      } else if (kind === 'missile' || kind === 'frog') {
        const power = kind === 'frog' ? 2.1 : 1.65;
        fx.smash = this.traffic.launchRogue(car.id, Math.max(24, ctx.speed), ctx.x, 0, true, power);
        car.exploded = true;
        fx.blast = { x: car.x, s: car.s, scale: kind === 'frog' ? 2.6 : 2.2, explosive: true, fromItem: true };
      } else {
        fx.smash = this.traffic.launchRogue(car.id, Math.max(26, ctx.speed), ctx.x, 0, true, 1.55);
        car.exploded = true;
        fx.blast = { x: ctx.x, s: ctx.s, scale: 2.8, explosive: true, fromItem: true };
      }
      if (identity === 'police') fx.policeHit = true;
      if (kind === 'frog' && fx.smash && identity !== 'police') this.credit('frog', ctx.time);
      this.rewards.onRogueSmash(car, ctx.time, false, kind === 'frog');
    });

    if (state.cargoDrops?.length && advanceCargo(state.cargoDrops, h, this.prevS, ctx.s, ctx.x)) {
      fx.playerHit = true;
    }
    if (p && p.end === null) this.resolvePursuit(p, target, ctx);
    if (fx.playerHit) fx.changed = true;
    const kind = state.slots[state.selected]?.kind;
    state.lock = kind === 'grapple-net' ? aimNet(cars, ctx.s, ctx.x)
      : kind === 'missile' ? aimMissile(cars, ctx.s, ctx.x) : null;
    return fx;
  }

  private damageTarget(p: PursuitState, car: TrafficCar, damage: number, time: number, fromItem = false): void {
    if (p.hp <= 0 || p.end !== null) return;
    p.firstHit ??= time;
    p.hp = car.hp = Math.max(0, p.hp - damage);
    if (fromItem) this.credit('intercept', time);
    this.rewards.onTargetHit(time, fromItem);
    this.effects.changed = true;
  }

  private resolvePursuit(p: PursuitState, car: TrafficCar | undefined, ctx: CombatContext): void {
    if (!car || car.smashed || !car.bounty) {
      this.finish(ctx.time);
      return;
    }
    // 累加修复量，追击中先受伤再快修或先快修再受伤都不能获得无伤加成。
    const damage = ctx.damage + (p.repaired ?? 0) - p.damageAtStart;
    if (damage > 1e-6) p.damaged = true;
    if (p.hp === 0) {
      const fromItem = !!this.effects.blast?.fromItem;
      finishPursuit(p, car, ctx.time, true);
      this.traffic.launchRogue(car.id, Math.max(24, ctx.speed), ctx.x, 0, true, 2.2);
      car.exploded = true;
      this.effects.smash = car;
      this.effects.blast = { x: car.x, s: car.s, scale: 3.1, explosive: true, fromItem };
      this.effects.changed = true;
      if (p.boss === 'freight') this.items.jackpot(this.live, ctx.time, Math.max(ctx.s + 32, car.s), car.x);
      if (!p.damaged) this.credit('capture', ctx.time);
      this.rewards.onCapture(ctx.time, p.bounty, !!p.damaged, ctx.time - p.start);
    } else if (Math.abs(car.s - ctx.s) > 600 || ctx.time - p.start >= 90) {
      this.finish(ctx.time);
    }
  }

  finish(time: number): void {
    const p = this.live.pursuit;
    if (!p || p.end !== null) return;
    finishPursuit(p, this.traffic.cars.find(c => c.id === p.targetId), time, false);
    this.rewards.onNormalCollision();
    this.effects.changed = true;
  }
}
