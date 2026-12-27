import { SeededRandom } from '../rng/SeededRandom';
import { getForwardLaneCenterX } from '../world/HighwayConfig';

export const ITEM_KINDS = ['missile', 'emp', 'frog', 'oil-banana', 'grapple-net', 'juggernaut'] as const;
export type ItemKind = typeof ITEM_KINDS[number];
/** 开局优先给进攻道具，后续按投放里程逐步加入战术道具。 */
export function availableItems(distance: number): readonly ItemKind[] {
  const count = distance < 1800 ? 3 : distance < 4000 ? 4 : distance < 6500 ? 5 : 6;
  return ITEM_KINDS.slice(0, count);
}

export const ITEM_SLOT_COUNT = 3;
export type ItemSlotIndex = 0 | 1 | 2;

export interface ItemBox {
  reward?: { at: number; x: number };
  id: number;
  s: number;
  x: number;
  kind: ItemKind;
}

export const ITEM_PICKUP_COUNT = 10;
export const MAX_ITEM_STACK = 99;

export interface ItemSlot {
  kind: ItemKind;
  count: number;
}

export interface Inventory {
  slots: [ItemSlot | null, ItemSlot | null, ItemSlot | null];
  selected: ItemSlotIndex;
  boxes: ItemBox[];
}

export interface SupplySchedule {
  dailySeed?: number;
  seed: number;
  nextDistance: number;
  nextId: number;
}

const lanes = [0, 1, 2] as const;

/** 独立随机序列。前进里程只决定何时生成，投放后固定世界坐标，不随倒车、浮动原点移动。 */
export class ItemSystem {
  private readonly rng = new SeededRandom();
  private nextDistance = 0;
  private nextId = 1;
  private dailySeed?: number;

  get isDaily(): boolean { return this.dailySeed !== undefined; }

  reset(seed: number, daily = false): void {
    this.dailySeed = daily ? seed : undefined;
    this.rng.setState(seed ^ 0x2fa5b61);
    this.nextDistance = this.rng.range(600, 800);
    this.nextId = 1;
  }

  save(): SupplySchedule {
    return { dailySeed: this.dailySeed, seed: this.rng.getState(), nextDistance: this.nextDistance, nextId: this.nextId };
  }

  restore(s: SupplySchedule): void {
    this.dailySeed = s.dailySeed;
    this.rng.setState(s.seed);
    this.nextDistance = s.nextDistance;
    this.nextId = s.nextId;
  }

  supply(inv: Inventory, distance: number, s: number, x: number, pursuing: boolean, hazard: boolean): void {
    // 日赛的普通补给按里程独立采样，不因追击、快修或其他随机奖励提前投放或换道。
    if (this.isDaily) pursuing = hazard = false;
    if (pursuing && this.nextDistance > distance + 360 && !inv.boxes.some(b => b.s > s + 140)) {
      this.nextDistance = distance + 360;
    }
    if (this.nextDistance > distance + 360 || inv.boxes.length >= 4) return;
    const rng = this.dailySeed === undefined ? this.rng
      : new SeededRandom(this.dailySeed ^ Math.round(this.nextDistance * 100));
    const nearest = lanes.reduce((a, b) =>
      Math.abs(getForwardLaneCenterX(b) - x) < Math.abs(getForwardLaneCenterX(a) - x) ? b : a);
    const lane = pursuing && rng.next() < 0.55 ? nearest : rng.pick(lanes)!;
    inv.boxes.push({
      id: this.nextId++,
      s: s + Math.max(0, this.nextDistance - distance),
      x: getForwardLaneCenterX(lane),
      kind: rng.pick(availableItems(this.nextDistance))!,
    });
    const stage = Math.min(3, Math.floor(this.nextDistance / 10000));
    const spacing = this.nextDistance < 2000 ? rng.range(600, 800)
      : pursuing ? rng.range(145, 220) : rng.range(410, 570) - stage * 45;
    this.nextDistance += (hazard && distance >= 2000 ? 1.35 : 1) * spacing;
  }

  jackpot(inv: Inventory, time: number, s: number, x: number): void {
    // 三条车道各有补给，优先补充已携带的道具，满格也能吃到。
    const held = inv.slots.filter((slot): slot is ItemSlot => !!slot && slot.count < MAX_ITEM_STACK);
    for (const lane of lanes) {
      const kind = held.length ? held[lane % held.length]!.kind : this.rng.pick(ITEM_KINDS)!;
      inv.boxes.push({ id: this.nextId++, kind, x: getForwardLaneCenterX(lane), s: s + 12 * lane,
        reward: { at: time, x } });
    }
  }

  restock(inv: Inventory, distance: number): void {
    const slot = inv.slots.indexOf(null);
    if (slot >= 0) {
      // 快修与路面补给共用解锁里程。优先填入还没有的道具，避免同类占两格。
      const pool = availableItems(distance).filter(kind => !inv.slots.some(item => item?.kind === kind));
      inv.slots[slot] = { kind: this.rng.pick(pool)!, count: 5 };
      if (!inv.slots[inv.selected]) inv.selected = slot as ItemSlotIndex;
    } else {
      const target = this.rng.pick(inv.slots.filter(s => s && s.count < MAX_ITEM_STACK));
      if (target) target.count = Math.min(MAX_ITEM_STACK, target.count + 5);
    }
  }

  pickUp(inv: Inventory, prevS: number, s: number, x: number): boolean {
    let picked = false;
    for (let i = inv.boxes.length - 1; i >= 0; i--) {
      const box = inv.boxes[i]!;
      if (box.s < s - 35 || box.s > s + 800) {
        inv.boxes.splice(i, 1);
        continue;
      }
      if (box.s < Math.min(prevS, s) - 2 || box.s > Math.max(prevS, s) + 2 || Math.abs(box.x - x) > 1.48) continue;
      const count = box.kind === 'juggernaut' ? 1 : box.kind === 'oil-banana' || box.kind === 'grapple-net' ? 3 : ITEM_PICKUP_COUNT;
      const existing = inv.slots.find(s => s?.kind === box.kind && s.count < MAX_ITEM_STACK);
      if (existing) {
        existing.count = Math.min(MAX_ITEM_STACK, existing.count + count);
        inv.boxes.splice(i, 1);
        picked = true;
        continue;
      }
      const slot = inv.slots.indexOf(null);
      if (slot < 0) continue;
      inv.slots[slot] = { kind: box.kind, count };
      if (!inv.slots[inv.selected]) inv.selected = slot as ItemSlotIndex;
      inv.boxes.splice(i, 1);
      picked = true;
    }
    return picked;
  }
}
