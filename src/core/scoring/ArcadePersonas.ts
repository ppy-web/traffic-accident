import type { Result } from '../model';

export interface ArcadePersona {
  id:
    | 'nurburgringChamp'
    | 'modelDriver'
    | 'rookie'
    | 'justiceLord'
    | 'justiceHero'
    | 'hyperPilot'
    | 'nearMissAce'
    | 'railPolisher'
    | 'oldDriverLegend'
    | 'oldDriver'
    | 'cleanMaster'
    | 'speedDemon'
    | 'zenCruiser'
    | 'joyrider';
  /** 角标字母或图标标签（纯视觉点缀） */
  tier: 'S' | 'A' | 'B' | 'C' | '★';
  /** 称号文案键（如「模范司机」「纽北冠军」「菜鸟」「老司机」「高速判官」） */
  titleKey: string;
  /** 会心一笑的一句话正向点评文案键 */
  noteKey: string;
}

/**
 * 统一驾驶风格正向玩梗评价系统：
 * 不再区分模式，全凭玩家自己的脚法与驾驶习惯开出专属称号，
 * 无论规范长途、极速刷圈、疯狂正义执行还是出门就报废，都有令人会心一笑的正向锐评。
 */
export function pickArcadePersona(result: Pick<
  Result,
  | 'distanceMeters'
  | 'damagePct'
  | 'avoidedCount'
  | 'collisionCount'
  | 'lastImpact'
  | 'topSpeedKmh'
  | 'avgSpeedKmh'
  | 'highSpeedSec'
  | 'nearMissCount'
  | 'maxCombo'
  | 'rogueClearedCount'
>): ArcadePersona {
  const distanceKm = result.distanceMeters / 1000;
  const rogue = result.rogueClearedCount ?? 0;
  const topSpeed = result.topSpeedKmh ?? 0;
  const avgSpeed = result.avgSpeedKmh ?? 0;
  const highSpeedSec = result.highSpeedSec ?? 0;
  const nearMiss = result.nearMissCount ?? 0;
  const maxCombo = result.maxCombo ?? 1;

  // 1. 平均速度 ≥ 150 km/h 且总距离 ≥ 8 km →【纽北冠军】
  if (avgSpeed >= 150 && distanceKm >= 8) {
    return { id: 'nurburgringChamp', tier: 'S', titleKey: 'personaNurburgringTitle', noteKey: 'personaNurburgringNote' };
  }

  // 2. 全程规范驾驶超过 10 km（零碰撞、不撞飞、极低/零车损）→【模范司机】
  if (distanceKm >= 10 && result.damagePct <= 5 && result.collisionCount === 0 && rogue === 0) {
    return { id: 'modelDriver', tier: 'S', titleKey: 'personaModelDriverTitle', noteKey: 'personaModelDriverNote' };
  }

  // 3. 短距离就撞报废 / 刚出发就重损 → 俏皮鼓励版【菜鸟】
  if ((result.damagePct >= 95 && distanceKm < 1.5) || (distanceKm < 0.7 && result.damagePct >= 40)) {
    return { id: 'rookie', tier: '★', titleKey: 'personaRookieTitle', noteKey: 'personaRookieNote' };
  }

  // 4. 正义执行大师（撞飞 ≥ 6 台违章/乱入车）→【高速判官】
  if (rogue >= 6) {
    return { id: 'justiceLord', tier: 'S', titleKey: 'personaJusticeLordTitle', noteKey: 'personaJusticeLordNote' };
  }

  // 5. 贴地飞行员（245+ km/h 狂飙 ≥ 8 秒）→【贴地飞行员】
  if (topSpeed >= 245 && highSpeedSec >= 8) {
    return { id: 'hyperPilot', tier: 'S', titleKey: 'personaHyperPilotTitle', noteKey: 'personaHyperPilotNote' };
  }

  // 6. 超级长途（≥ 8 km）→【传奇老司机】
  if (distanceKm >= 8) {
    return { id: 'oldDriverLegend', tier: 'S', titleKey: 'personaOldLegendTitle', noteKey: 'personaOldLegendNote' };
  }

  // 7. 正义执行达人（撞飞 3–5 台违章车）→【正义执行官】
  if (rogue >= 3) {
    return { id: 'justiceHero', tier: 'A', titleKey: 'personaJusticeHeroTitle', noteKey: 'personaJusticeHeroNote' };
  }

  // 8. 疯狂擦肩超车（≥ 8 次或最高连击 ≥ 4×）→【秋名山刀锋】
  if (nearMiss >= 8 || maxCombo >= 4) {
    return { id: 'nearMissAce', tier: 'A', titleKey: 'personaNearMissTitle', noteKey: 'personaNearMissNote' };
  }

  // 9. 开了较长距离（≥ 4 km）→【老司机】
  if (distanceKm >= 4) {
    return { id: 'oldDriver', tier: 'A', titleKey: 'personaOldDriverTitle', noteKey: 'personaOldDriverNote' };
  }

  // 10. 几乎无伤还成功避险 →【无伤大师】
  if (result.damagePct <= 5 && result.avoidedCount >= 1 && distanceKm >= 1.0) {
    return { id: 'cleanMaster', tier: 'A', titleKey: 'personaCleanTitle', noteKey: 'personaCleanNote' };
  }

  // 11. 一路刮护栏火花带闪电 →【护栏抛光王】
  if (result.lastImpact === 'guardrail' && result.collisionCount >= 2 && distanceKm >= 1.2) {
    return { id: 'railPolisher', tier: 'B', titleKey: 'personaRailTitle', noteKey: 'personaRailNote' };
  }

  // 12. 冲上 210+ km/h →【风火轮】
  if (topSpeed >= 210) {
    return { id: 'speedDemon', tier: 'B', titleKey: 'personaSpeedTitle', noteKey: 'personaSpeedNote' };
  }

  // 13. 低速安稳赏景 →【佛系兜风王】
  if (topSpeed < 130 && result.damagePct < 40) {
    return { id: 'zenCruiser', tier: 'B', titleKey: 'personaZenTitle', noteKey: 'personaZenNote' };
  }

  // 14. 兜底正向夸奖 →【快乐车手】
  return { id: 'joyrider', tier: 'C', titleKey: 'personaJoyTitle', noteKey: 'personaJoyNote' };
}
