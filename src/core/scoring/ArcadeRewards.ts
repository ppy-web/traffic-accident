import type { ArcadeStats, RewardPopup } from '../model';
import { vehicleLength, vehicleWidth, type TrafficCar } from '../traffic/TrafficSystem';
import { captureReward, enforcementReward } from '../combat/JudgeLedger';

export interface RewardSnapshot extends ArcadeStats {
  lastMilestoneBand: number;
  nearMissed: [number, number][];
  popupSeq: number;
}

export function speedBandFor(speedKmh: number): { band: 0 | 1 | 2 | 3 | 4; mult: number; ratePerSec: number } {
  if (speedKmh >= 240) return { band: 4, mult: 2.5, ratePerSec: 115 };
  if (speedKmh >= 200) return { band: 3, mult: 2.0, ratePerSec: 65 };
  if (speedKmh >= 160) return { band: 2, mult: 1.5, ratePerSec: 36 };
  if (speedKmh >= 120) return { band: 1, mult: 1.2, ratePerSec: 16 };
  return { band: 0, mult: 1.0, ratePerSec: 0 };
}

/**
 * 判官积分与连击
 * - 高速巡航/疾驰持续累计奖励分并抬升速度带倍率（最高 2.5×）
 * - 高速近距离擦肩超车触发“擦肩超车”连击
 * - 撞飞乱入高速的电动三轮、外卖二轮、农机、逆行/倒车/加塞车辆获得“违规清理”高额正向奖励
 */
export class ArcadeRewards {
  private funScoreFloat = 0;
  private combo = 1;
  private maxCombo = 1;
  private comboTimer = 0;
  private speedBand: 0 | 1 | 2 | 3 | 4 = 0;
  private speedMult = 1.0;
  private topSpeedKmh = 0;
  private highSpeedSec = 0;
  private nearMissCount = 0;
  private driftPassCount = 0;
  private rogueClearedCount = 0;
  private validHitCount = 0;
  private captureCount = 0;
  private popupSeq = 0;
  private popup: RewardPopup | null = null;
  private readonly nearMissed = new Map<number, number>();
  private lastMilestoneBand = 0;

  reset(): void {
    this.funScoreFloat = 0;
    this.combo = 1;
    this.maxCombo = 1;
    this.comboTimer = 0;
    this.speedBand = 0;
    this.speedMult = 1.0;
    this.topSpeedKmh = 0;
    this.highSpeedSec = 0;
    this.nearMissCount = this.driftPassCount = 0;
    this.rogueClearedCount = 0;
    this.validHitCount = 0;
    this.captureCount = 0;
    this.popup = null;
    this.nearMissed.clear();
    this.lastMilestoneBand = 0;
  }

  get nearMisses(): number { return this.nearMissCount; }

  /** 每固定步推进高速计分、极速统计与擦肩超车判定 */
  step(
    h: number,
    simTime: number,
    speedKmh: number,
    playerS: number,
    prevPlayerS: number,
    playerX: number,
    traffic: readonly TrafficCar[],
    arcade: boolean,
    drifting = false,
  ): void {
    if (speedKmh > this.topSpeedKmh) this.topSpeedKmh = speedKmh;
    if (speedKmh >= 240) this.highSpeedSec += h;

    const { band, mult, ratePerSec } = speedBandFor(speedKmh);
    this.speedBand = band;
    this.speedMult = mult;

    if (!arcade) return;

    // 速度带持续给分，开得越快积分涨得越爽
    if (ratePerSec > 0) {
      this.funScoreFloat += ratePerSec * mult * h;
    }

    // 突破 200 / 240 速度带时弹出鼓励提示
    if (band >= 3 && band > this.lastMilestoneBand) {
      this.lastMilestoneBand = band;
      this.triggerPopup(
        band === 4 ? 'bonusMaxSpeed' : 'bonusHighSpeed',
        band === 4 ? 150 : 80,
        simTime,
        'speed',
        false,
      );
    } else if (band <= 1) {
      this.lastMilestoneBand = 0;
    }

    // 连击倒计时：保持 190 km/h 以上缓慢延续，低于则 4.8 秒后回落
    if (this.comboTimer > 0) {
      const decay = speedKmh >= 190 ? h * 0.35 : h;
      this.comboTimer = Math.max(0, this.comboTimer - decay);
      if (this.comboTimer === 0) this.combo = 1;
    }

    // 擦肩超车检测：时速 ≥ 110 km/h，贴近普通车辆但未碰撞地超车
    if (speedKmh >= 110) {
      for (const car of traffic) {
        if (car.smashed || car.direction < 0) continue;
        const halfL = vehicleLength(car) * 0.5 + 2.2;
        const halfW = vehicleWidth(car) * 0.5 + 0.92;
        const dx = Math.abs(car.x - playerX);
        // 纵向刚好擦肩通过且横向极近（未碰撞）
        const crossed = prevPlayerS < car.s + halfL * 0.3 && playerS >= car.s - halfL * 0.3;
        const closeBand = dx > halfW - 0.08 && dx < halfW + 1.55;
        if (crossed && closeBand) {
          const prevAt = this.nearMissed.get(car.id) ?? -99;
          if (simTime - prevAt > 2.5) {
            this.nearMissed.set(car.id, simTime);
            this.nearMissCount++;
            if (drifting) this.driftPassCount++;
            this.triggerPopup(drifting ? 'bonusDriftPass' : 'bonusNearMiss', drifting ? 225 : 90, simTime, 'nearMiss', true);
          }
        }
      }
      if (this.nearMissed.size > 48) this.nearMissed.clear();
    }
  }

  /** 撞飞不守规矩 / 乱入高速目标的正向奖励 */
  onRogueSmash(car: TrafficCar, simTime: number, collision = true, frog = false): RewardPopup {
    this.validHitCount++;
    if (car.smashed) this.rogueClearedCount++;
    const reward = enforcementReward(car, collision, frog);
    return this.triggerPopup(reward.key, reward.points, simTime, 'smash', true, !collision);
  }

  onTargetHit(simTime: number, fromItem = false): RewardPopup {
    this.validHitCount++;
    return this.triggerPopup('bonusTargetHit', 60, simTime, 'smash', true, fromItem);
  }

  onCapture(simTime: number, bounty: number, damaged: boolean, elapsed: number): RewardPopup {
    this.captureCount++;
    // 最后一击已计入连击，抓获本身不再叠加一次。
    return this.triggerPopup('bonusCapture', captureReward(bounty, damaged, elapsed), simTime, 'smash', false);
  }

  /** 撞碎掉落木箱的正向奖励 */
  onDebrisSmash(simTime: number): RewardPopup {
    this.rogueClearedCount++;
    return this.triggerPopup('bonusDebris', 220, simTime, 'smash', true);
  }

  /** 成功避险奖励 */
  onAvoided(simTime: number): RewardPopup {
    return this.triggerPopup('bonusAvoided', 200, simTime, 'evade', true);
  }

  /** 撞到守规矩普通车时中断连击 */
  onNormalCollision(): void { this.clearCombo(); }

  clearCombo(): void {
    this.combo = 1;
    this.comboTimer = 0;
  }

  private triggerPopup(
    key: string,
    basePoints: number,
    simTime: number,
    tone: RewardPopup['tone'],
    incCombo: boolean,
    fromItem = false,
  ): RewardPopup {
    if (incCombo) {
      this.combo = Math.min(5, this.comboTimer > 0 ? this.combo + 1 : 1);
      this.maxCombo = Math.max(this.maxCombo, this.combo);
      this.comboTimer = 4.8;
    }
    const mult = this.speedMult;
    const points = Math.round(basePoints * mult * this.combo);
    this.funScoreFloat += points;
    const event: RewardPopup = {
      id: ++this.popupSeq,
      key,
      points,
      combo: this.combo,
      mult,
      at: simTime,
      tone,
      ...(fromItem ? { fromItem: true } : {}),
    };
    this.popup = event;
    return event;
  }

  snapshot(): ArcadeStats {
    return {
      funScore: Math.round(this.funScoreFloat),
      combo: this.combo,
      maxCombo: this.maxCombo,
      comboTimer: this.comboTimer,
      speedBand: this.speedBand,
      speedMult: this.speedMult,
      topSpeedKmh: Math.round(this.topSpeedKmh),
      highSpeedSec: Number(this.highSpeedSec.toFixed(1)),
      nearMissCount: this.nearMissCount,
      driftPassCount: this.driftPassCount,
      rogueClearedCount: this.rogueClearedCount,
      validHitCount: this.validHitCount,
      captureCount: this.captureCount,
      popup: this.popup,
    };
  }

  /** 重试沿用未取整的积分和计时，避免快照切断连击，或让刚刚擦肩的车辆重复计分。 */
  save(): RewardSnapshot {
    return {
      ...this.snapshot(), funScore: this.funScoreFloat, topSpeedKmh: this.topSpeedKmh,
      highSpeedSec: this.highSpeedSec, nearMissed: [...this.nearMissed],
      lastMilestoneBand: this.lastMilestoneBand, popupSeq: this.popupSeq,
    };
  }

  restore(s: RewardSnapshot): void {
    this.funScoreFloat = s.funScore;
    this.combo = s.combo;
    this.maxCombo = s.maxCombo;
    this.comboTimer = s.comboTimer;
    this.speedBand = s.speedBand;
    this.speedMult = s.speedMult;
    this.topSpeedKmh = s.topSpeedKmh;
    this.highSpeedSec = s.highSpeedSec;
    this.nearMissCount = s.nearMissCount;
    this.driftPassCount = s.driftPassCount ?? 0;
    this.rogueClearedCount = s.rogueClearedCount;
    this.validHitCount = s.validHitCount ?? 0;
    this.captureCount = s.captureCount ?? 0;
    this.popup = s.popup;
    this.popupSeq = s.popupSeq;
    this.lastMilestoneBand = s.lastMilestoneBand;
    this.nearMissed.clear();
    for (const [id, at] of s.nearMissed) this.nearMissed.set(id, at);
  }
}
