import type { Result } from '../model';
import { PLAYER_VEHICLES, WRONG_WAY_LIMIT_METERS } from '../PlayerVehicles';

const tiers = {
  nurburgringChamp: 'S', modelDriver: 'S', rookie: '★', justiceLord: 'S', justiceHero: 'A',
  hyperPilot: 'S', nearMissAce: 'A', railPolisher: 'B', oldDriverLegend: 'S', oldDriver: 'A',
  cleanMaster: 'A', speedDemon: 'B', zenCruiser: 'B', joyrider: 'C',
  selfArrest: '★', reverseBooked: '★', wrongExit: '★', rollCall: '★',
  patrolBrake: '★', expressTicket: '★', doorstep: '★', lastSecond: 'S',
  comeback: 'S', rearview: 'A', reverseHelper: 'B', stuntVan: 'S',
  endlessVan: 'S', vanWaltz: 'A', singleUse: '★', concierge: 'A',
  liftoff: 'S', riceFlour: '★', threadNeedle: 'S', ecoSu7: 'B',
  onDuty: 'S', speedTrap: 'A', quietShift: 'A', redline: 'A',
  vintageSprint: 'S', fullCombo: 'S', parcel: 'A', reverseReader: 'A',
  twoDirections: 'A', marketDay: 'A', gapKeeper: 'A',
  bulldozer: 'S', gravelRun: 'A',
  tofuRun: 'S', expressCargo: 'A',
  eagleEye: 'A', ironJudge: 'S', bountyHunter: 'A', lastRamp: 'A',
} as const;

export type PersonaId = keyof typeof tiers;
export interface ArcadePersona {
  id: PersonaId;
  tier: typeof tiers[PersonaId];
  titleKey: string;
  noteKey: string;
}

// 兼容原有的中英文本键，新增称号直接用 ID 生成两种文本键。
const originalKeys: Partial<Record<PersonaId, string>> = {
  nurburgringChamp: 'Nurburgring', nearMissAce: 'NearMiss', railPolisher: 'Rail',
  oldDriverLegend: 'OldLegend', cleanMaster: 'Clean', speedDemon: 'Speed', zenCruiser: 'Zen', joyrider: 'Joy',
};

export function persona(id: PersonaId): ArcadePersona {
  const key = 'persona' + (originalKeys[id] ?? id[0]!.toUpperCase() + id.slice(1));
  return { id, tier: tiers[id], titleKey: key + 'Title', noteKey: key + 'Note' };
}

export function isPersonaId(value: unknown): value is PersonaId {
  return typeof value === 'string' && Object.hasOwn(tiers, value);
}

type PersonaInput = Pick<Result,
  'distanceMeters' | 'damagePct' | 'avoidedCount' | 'collisionCount' | 'lastImpact' |
  'topSpeedKmh' | 'avgSpeedKmh' | 'highSpeedSec' | 'nearMissCount' | 'driftPassCount' | 'maxCombo' | 'rogueClearedCount' |
  'vehicle' | 'highlights' | 'captureCount' | 'validHitCount' | 'exitedAt'
> & Partial<Pick<Result, 'reason' | 'incidents'>>;

export function personaValues(r: PersonaInput) {
  const h = r.highlights;
  return {
    speed: Math.max(h?.peakKmh ?? 0, r.topSpeedKmh ?? 0),
    cap: PLAYER_VEHICLES[r.vehicle ?? 'sedan-v1'].maxSpeedKmh,
    limit: WRONG_WAY_LIMIT_METERS / 1000,
    wrong: Math.floor(h?.longestWrongWay ?? 0),
    reverse: Math.round(h?.reverseMeters ?? 0),
    failed: Math.round(h?.metersWithoutBrakes ?? 0),
    sway: Math.round(h?.swaySeconds ?? 0),
    swayAt: PLAYER_VEHICLES.v800.swayAboveKmh!,
    rogue: r.rogueClearedCount ?? 0,
    captures: r.captureCount ?? 0,
    hits: r.validHitCount ?? 0,
    combo: r.maxCombo ?? 1,
    near: r.nearMissCount ?? 0,
  };
}

/** 两种模式共享。优先评价真正结束本局的事件，其次是脱困、车型挑战与驾驶习惯。 */
export function pickArcadePersona(r: PersonaInput): ArcadePersona {
  const { vehicle, highlights: h, distanceMeters: distance, damagePct, collisionCount } = r;
  const { speed, cap, rogue, combo, near, captures, hits } = personaValues(r);
  const clean = collisionCount === 0 && damagePct <= 5 && rogue === 0;
  if (r.reason === 'arrested') {
    if (vehicle === 'police') return persona('selfArrest');
    if (h?.reversing && h.reverseWrongWayMeters >= WRONG_WAY_LIMIT_METERS - 1) return persona('reverseBooked');
    return persona('wrongExit');
  }
  if (r.reason === 'policeCrash') {
    if (vehicle === 'police') return persona('rollCall');
    if (vehicle === 'v800' && h?.brakeFailed) return persona('patrolBrake');
    return persona(speed >= 250 ? 'expressTicket' : 'doorstep');
  }
  if (vehicle === 'heavy-truck' && rogue >= 4) return persona('bulldozer');
  if (vehicle === 'heavy-truck' && distance >= 2000 && clean) return persona('gravelRun');
  if (vehicle === 'minivan' && (r.driftPassCount ?? 0) > 0) return persona('tofuRun');
  if (vehicle === 'minivan' && (near >= 2 || distance >= 2000)) return persona('expressCargo');
  if (captures >= 2) return persona('ironJudge');
  if (captures) return persona('bountyHunter');
  if (hits >= 3) return persona('eagleEye');
  if (r.exitedAt === 30) return persona('lastRamp');
  if (h?.recovery === 'recovered') return persona('comeback');
  if (h?.returnedToLane && h.longestWrongWay >= WRONG_WAY_LIMIT_METERS * .75) return persona('lastSecond');
  if (h && h.reverseMeters >= 200) return persona('rearview');

  if (vehicle === 'su7') {
    if (r.reason === 'scrap' && speed >= 260) return persona('riceFlour');
    if (speed >= cap) return persona('liftoff');
    if (near >= 5) return persona('threadNeedle');
  }
  if (vehicle === 'v800' && h) {
    if (h.brakeFailed && h.swaySeconds >= 3 && h.metersWithoutBrakes >= 150) return persona('stuntVan');
    if (h.metersWithoutBrakes >= 1000) return persona('endlessVan');
    if (h.swaySeconds >= 1) return persona('vanWaltz');
    if (h.brakeFailed) return persona('singleUse');
  }
  if (vehicle === 'police' && rogue >= 3) return persona('onDuty');
  if (combo >= 5) return persona('fullCombo');
  if (vehicle === 'sedan-v1' && near >= 5) return persona('vintageSprint');

  if ((r.avgSpeedKmh ?? 0) >= 150 && distance >= 8000) return persona('nurburgringChamp');
  if (distance >= 10000 && clean) return persona('modelDriver');
  if ((damagePct >= 95 && distance < 1500) || (distance < 700 && damagePct >= 40)) return persona('rookie');
  if (rogue >= 6) return persona('justiceLord');
  if (vehicle === 'police' && speed >= 230) return persona('speedTrap');
  if (speed >= 245 && (r.highSpeedSec ?? 0) >= 8) return persona('hyperPilot');
  if (distance >= 8000) return persona('oldDriverLegend');
  if (rogue >= 3) return persona('justiceHero');
  if (near >= 8 || combo >= 4) return persona('nearMissAce');

  const avoided = new Set(r.incidents?.filter(i => i.outcome === 'avoided').map(i => i.type));
  if (avoided.has('etrikeSwerve') && avoided.has('ebikeWeave')) return persona('marketDay');
  if (avoided.has('wrongWay')) return persona('twoDirections');
  if (avoided.has('reversingCar')) return persona('reverseReader');
  if (avoided.has('fallingCargo')) return persona('parcel');
  if (avoided.has('cutIn') && avoided.has('suddenBrake')) return persona('gapKeeper');

  if (h && h.reverseMeters >= 15) return persona('reverseHelper');
  if (vehicle === 'sedan-v1' && speed >= cap) return persona('redline');
  if (clean && distance >= 1500) {
    if (vehicle === 'police') return persona('quietShift');
    if (vehicle === 'su7' && speed < 130) return persona('ecoSu7');
    if (vehicle === 'v800' && h && h.swaySeconds === 0) return persona('concierge');
  }
  if (distance >= 4000) return persona('oldDriver');
  if (damagePct <= 5 && r.avoidedCount >= 1 && distance >= 1000) return persona('cleanMaster');
  if (r.lastImpact === 'guardrail' && collisionCount >= 2 && distance >= 1200) return persona('railPolisher');
  if (speed >= 210) return persona('speedDemon');
  if (speed < 130 && damagePct < 40) return persona('zenCruiser');
  return persona('joyrider');
}
