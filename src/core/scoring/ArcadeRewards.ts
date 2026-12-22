import type { ArcadeStats, RewardPopup } from '../model';
import { vehicleKind, vehicleLength, vehicleWidth, type TrafficCar } from '../traffic/TrafficSystem';
import { VEHICLE_KIND_SPECS } from '../traffic/VehicleKinds';

export function speedBandFor(speedKmh: number): { band: 0 | 1 | 2 | 3 | 4; mult: number; ratePerSec: number } {
  if (speedKmh >= 240) return { band: 4, mult: 2.5, ratePerSec: 115 };
  if (speedKmh >= 200) return { band: 3, mult: 2.0, ratePerSec: 65 };
  if (speedKmh >= 160) return { band: 2, mult: 1.5, ratePerSec: 36 };
  if (speedKmh >= 120) return { band: 1, mult: 1.2, ratePerSec: 16 };
  return { band: 0, mult: 1.0, ratePerSec: 0 };
}

/**
 * 极速狂飙（Arcade）正向激励引擎（类《极限竞速：地平线》特技链风格）：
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
  private rogueClearedCount = 0;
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
    this.nearMissCount = 0;
    this.rogueClearedCount = 0;
    this.popup = null;
    this.nearMissed.clear();
    this.lastMilestoneBand = 0;
  }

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
            this.triggerPopup('bonusNearMiss', 90, simTime, 'nearMiss', true);
          }
        }
      }
      if (this.nearMissed.size > 48) this.nearMissed.clear();
    }
  }

  /** 撞飞不守规矩 / 乱入高速目标的正向奖励 */
  onRogueSmash(car: TrafficCar, simTime: number): RewardPopup {
    this.rogueClearedCount++;
    const spec = VEHICLE_KIND_SPECS[vehicleKind(car)];
    let base = spec.smashBonus;
    let key = spec.smashKey;
    if (car.wrongWay) {
      base = 500;
      key = 'bonusWrongWay';
    } else if (car.reversing) {
      base = 400;
      key = 'bonusReversing';
    } else if (car.blockade) {
      base = 380;
      key = 'bonusBlockade';
    }
    return this.triggerPopup(key, base, simTime, 'smash', true);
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
  onNormalCollision(): void {
    this.combo = 1;
    this.comboTimer = 0;
  }

  private triggerPopup(
    key: string,
    basePoints: number,
    simTime: number,
    tone: RewardPopup['tone'],
    incCombo: boolean,
  ): RewardPopup {
    if (incCombo) {
      this.combo = Math.min(5, this.comboTimer > 0 ? this.combo + 1 : 1);
      this.maxCombo = Math.max(this.maxCombo, this.combo);
      this.comboTimer = 4.8;
    }
    const points = Math.round(basePoints * this.speedMult * this.combo);
    this.funScoreFloat += points;
    const event: RewardPopup = {
      id: ++this.popupSeq,
      key,
      points,
      combo: this.combo,
      mult: this.speedMult,
      at: simTime,
      tone,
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
      rogueClearedCount: this.rogueClearedCount,
      popup: this.popup,
    };
  }
}
