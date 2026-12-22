import type { DamageRegion } from '../model';
import type { Impact, ImpactTargetKind } from '../physics/PhysicsAdapter';

/** 合并后的单次碰撞事件（同一对物体在合并窗口内只记一条，取峰值冲量） */
export interface MergedImpact {
  position?: { x: number; y: number; s: number };
  id: string;
  targetId: number;
  kind: ImpactTargetKind;
  actorId?: number;
  region: DamageRegion;
  peakImpulse: number;
  firstAt: number;
  lastAt: number;
  /** 靠近乘员舱的系数（0.6 吸能区 / 1.0 乘员舱） */
  cabinFactor: number;
  /** 已累计到车损模型的百分比（由 DamageModel 维护） */
  appliedDamage: number;
}

export interface ImpactUpdate {
  record: MergedImpact;
  isNew: boolean;
  prevRegion: DamageRegion;
  prevPeakImpulse: number;
}

function estimateCabinFactor(impact: Impact): number {
  if (impact.region === 'left' || impact.region === 'right') {
    return impact.localZ !== undefined && Math.abs(impact.localZ) <= 1.25 ? 1.0 : 0.7;
  }
  return 0.6;
}

/**
 * 碰撞合并器（对应 architecture.md §5.5）
 * 同一碰撞体在 windowSec（默认 0.3 s）内的连续接触合并为一次，持续挤压或先轻触后重撞时
 * 以峰值冲量增量更新，既避免逐帧重复计损，又不会漏掉第一帧之后的真正重击。
 */
export class ImpactAggregator {
  private windowSec: number;
  private readonly active = new Map<number, MergedImpact>();
  private readonly history: MergedImpact[] = [];
  private seq = 0;

  constructor(windowSec = 0.3) {
    this.windowSec = windowSec;
  }

  setWindow(windowSec: number): void {
    this.windowSec = windowSec;
  }

  get records(): readonly MergedImpact[] {
    return this.history;
  }

  ingest(simTime: number, rawImpacts: readonly Impact[], originOffsetZ = 0): ImpactUpdate[] {
    // 清理已超出合并时间窗的旧接触
    for (const [targetId, rec] of this.active) {
      if (simTime - rec.lastAt > this.windowSec) {
        this.active.delete(targetId);
      }
    }

    const updates: ImpactUpdate[] = [];
    for (const raw of rawImpacts) {
      const position = raw.point && { x:raw.point.x, y:raw.point.y, s:originOffsetZ - raw.point.z };
      const existing = this.active.get(raw.id);
      if (!existing) {
        const record: MergedImpact = {
          id: `imp-${++this.seq}`,
          targetId: raw.id,
          kind: raw.kind,
          actorId: raw.actorId,
          position,
          region: raw.region,
          peakImpulse: raw.impulse,
          firstAt: simTime,
          lastAt: simTime,
          cabinFactor: estimateCabinFactor(raw),
          appliedDamage: 0,
        };
        this.active.set(raw.id, record);
        this.history.push(record);
        updates.push({
          record,
          isNew: true,
          prevRegion: record.region,
          prevPeakImpulse: 0,
        });
      } else {
        existing.lastAt = simTime;
        if (raw.impulse > existing.peakImpulse) {
          const prevRegion = existing.region;
          const prevPeakImpulse = existing.peakImpulse;
          existing.peakImpulse = raw.impulse;
          existing.region = raw.region;
          existing.position = position ?? existing.position;
          existing.cabinFactor = Math.max(existing.cabinFactor, estimateCabinFactor(raw));
          updates.push({
            record: existing,
            isNew: false,
            prevRegion,
            prevPeakImpulse,
          });
        }
      }
    }
    return updates;
  }

  clearActive(): void {
    this.active.clear();
  }

  reset(): void {
    this.active.clear();
    this.history.length = 0;
    this.seq = 0;
  }
}
