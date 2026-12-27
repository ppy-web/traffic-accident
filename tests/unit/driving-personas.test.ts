import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isPersonaId, persona, personaValues, pickArcadePersona, type PersonaId } from '../../src/core/scoring/ArcadePersonas';
import { emptyHighlights, type DrivingHighlights } from '../../src/core/scoring/DrivingHighlights';
import type { Incident, ScenarioType } from '../../src/core/model';

type Input = Parameters<typeof pickArcadePersona>[0];
const base: Input = {
  distanceMeters: 1800, damagePct: 0, avoidedCount: 0, collisionCount: 0, lastImpact: null,
  topSpeedKmh: 120, reason: 'normal', highlights: emptyHighlights(),
};
const stats = (extra: Partial<DrivingHighlights>) => ({ ...emptyHighlights(), ...extra });
const avoided = (...types: ScenarioType[]): Incident[] => types.map((type, i) => ({
  type, id: String(i), targetId: i, start: i, end: i + 1, firstVisible: i, firstInput: i + .2,
  contact: null, outcome: 'avoided', damageAtStart: 0, damageDelta: 0,
}));
const cases: [PersonaId, Partial<Input>][] = [
  ['bulldozer', { vehicle: 'heavy-truck', rogueClearedCount: 4 }],
  ['gravelRun', { vehicle: 'heavy-truck', distanceMeters: 2150 }],
  ['tofuRun', { vehicle: 'minivan', driftPassCount: 1 }],
  ['expressCargo', { vehicle: 'minivan', nearMissCount: 2 }],
  ['eagleEye', { validHitCount: 3 }],
  ['ironJudge', { captureCount: 2 }],
  ['bountyHunter', { captureCount: 1, validHitCount: 5 }],
  ['lastRamp', { reason: 'exit', exitedAt: 30 }],
  ['selfArrest', { reason: 'arrested', vehicle: 'police', rogueClearedCount: 7 }],
  ['reverseBooked', { reason: 'arrested', highlights: stats({ reversing: true, reverseWrongWayMeters: 2000 }) }],
  ['wrongExit', { reason: 'arrested', highlights: stats({ reversing: true, reverseMeters: 10 }) }],
  ['rollCall', { reason: 'policeCrash', vehicle: 'police', damagePct: 100 }],
  ['patrolBrake', { reason: 'policeCrash', vehicle: 'v800', highlights: stats({ brakeFailed: true }) }],
  ['expressTicket', { reason: 'policeCrash', vehicle: 'su7', topSpeedKmh: 320 }],
  ['doorstep', { reason: 'policeCrash' }],
  ['lastSecond', { highlights: stats({ longestWrongWay: 1999.8, returnedToLane: true, reverseMeters: 1800 }) }],
  ['comeback', { highlights: stats({ recovery: 'recovered', reverseMeters: 35 }) }],
  ['rearview', { highlights: stats({ reverseMeters: 201 }) }],
  ['reverseHelper', { highlights: stats({ reverseMeters: 15 }) }],
  ['stuntVan', { vehicle: 'v800', highlights: stats({ brakeFailed: true, swaySeconds: 4, metersWithoutBrakes: 270 }) }],
  ['endlessVan', { vehicle: 'v800', highlights: stats({ brakeFailed: true, metersWithoutBrakes: 1000 }) }],
  ['vanWaltz', { vehicle: 'v800', highlights: stats({ swaySeconds: 4.6 }) }],
  ['singleUse', { vehicle: 'v800', highlights: stats({ brakeFailed: true }) }],
  ['concierge', { vehicle: 'v800' }],
  ['liftoff', { vehicle: 'su7', highlights: stats({ peakKmh: 320 }), topSpeedKmh: undefined }],
  ['riceFlour', { vehicle: 'su7', topSpeedKmh: 300, reason: 'scrap', damagePct: 100 }],
  ['threadNeedle', { vehicle: 'su7', nearMissCount: 6 }],
  ['ecoSu7', { vehicle: 'su7' }],
  ['onDuty', { vehicle: 'police', rogueClearedCount: 3 }],
  ['speedTrap', { vehicle: 'police', topSpeedKmh: 260 }],
  ['quietShift', { vehicle: 'police' }],
  ['redline', { vehicle: 'sedan-v1', topSpeedKmh: 180 }],
  ['vintageSprint', { vehicle: 'sedan-v1', nearMissCount: 5 }],
  ['fullCombo', { maxCombo: 5 }],
  ['parcel', { incidents: avoided('fallingCargo') }],
  ['reverseReader', { incidents: avoided('reversingCar') }],
  ['twoDirections', { incidents: avoided('wrongWay') }],
  ['marketDay', { incidents: avoided('etrikeSwerve', 'ebikeWeave') }],
  ['gapKeeper', { incidents: avoided('cutIn', 'suddenBrake') }],
];

describe('驾驶经历与双语结算称号', () => {
  it.each(cases)('%s 触发准确且同一局反复查看结果一致', (id, change) => {
    const input = { ...base, ...change };
    expect(pickArcadePersona(input).id).toBe(id);
    expect(pickArcadePersona(input)).toEqual(persona(id));
  });

  it('险情中断、未回正、没有实际倒车和接近极速都不会冒领奖励', () => {
    const incident = avoided('wrongWay')[0]!;
    incident.outcome = 'interrupted';
    expect(pickArcadePersona({ ...base, incidents: [incident] }).id).not.toBe('twoDirections');
    const highlights = stats({ longestWrongWay: 1920, recovery: 'backingOut', reversing: true });
    expect(pickArcadePersona({ ...base, highlights }).id).toBe('zenCruiser');
    expect(pickArcadePersona({ ...base, vehicle: 'su7', topSpeedKmh: 319 }).id).not.toBe('liftoff');
    expect(isPersonaId('toString')).toBe(false);
  });

  it('所有新称号的中英文标题、短评及其动态数据齐全', () => {
    for (const lang of ['zh-CN', 'en']) {
      const locale = JSON.parse(readFileSync('public/locales/' + lang + '.json', 'utf8'));
      for (const [id, change] of cases) {
        const { titleKey, noteKey } = persona(id);
        expect(locale[titleKey]).toBeTruthy();
        const note: string = locale[noteKey];
        expect(note).toBeTruthy();
        const values = personaValues({ ...base, ...change });
        for (const [, token] of note.matchAll(/\{(\w+)\}/g)) {
          expect(values).toHaveProperty(token!, expect.any(Number));
        }
      }
    }
  });
});
