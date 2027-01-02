import type { GarageModel } from '../app/Garage';

export type PlateStyle = 'blue' | 'green';

export interface PlateConfig {
  province: string;
  city: string;
  code: string;
  style: PlateStyle;
}

export const PROVINCES = [
  '京', '津', '沪', '渝', '冀', '晋', '辽', '吉', '黑', '苏',
  '浙', '皖', '闽', '赣', '鲁', '豫', '鄂', '湘', '粤', '琼',
  '川', '贵', '云', '陕', '甘', '青', '蒙', '桂', '藏', '宁', '新',
] as const;

export const CITY_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'.split('');
export const PLATE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export const PLATE_DIGITS = '0123456789';
export const PLATE_CHARS = PLATE_DIGITS + PLATE_LETTERS;

const RESERVED_HANZI = /[警使领学挂试超港澳军武电临]/;
const ALLOWED_CODE_RE = /^[0-9A-HJ-NP-Z]+$/;

/** 本地敏感词、粗口、冒犯缩写与特殊号段拦截表（纯本地校验，不联网）。 */
const BLOCKED_SUBSTRINGS = [
  'SB', 'CNM', 'TMD', 'NMSL', 'NMB', 'MLGB', 'WCNM', 'RNM', 'QNM', 'FW', 'NC',
  'FK', 'FUK', 'FCK', 'FUCK', 'SHIT', 'SHT', 'ASS', 'SEX', 'XXX', 'BCH', 'BITCH',
  'DICK', 'CUNT', 'PISS', 'SLUT', 'WHORE', 'PORN', 'CUM', 'TIT', 'GAY', 'FAG',
  'NAZI', 'KKK', 'ISIS', 'CCP', 'PLA', 'GOV', 'POL', 'COP', 'FBI', 'CIA',
  '8964', '6489', '1989', '1488', '0110', '0119', '0120', '911', '110', '119', '120',
  '250', '5418', '741', '3838', '4444', '0000', '9999',
] as const;

export const DEFAULT_PLATES: Record<GarageModel, PlateConfig> = {
  'sedan-v1': { province: '沪', city: 'A', code: 'CD080', style: 'blue' },
  su7: { province: '京', city: 'A', code: 'D00726', style: 'green' },
  macaron: { province: '桂', city: 'B', code: 'D00808', style: 'green' },
  v800: { province: '沪', city: 'A', code: 'V8008', style: 'blue' },
  'heavy-truck': { province: '鲁', city: 'B', code: 'H7371', style: 'blue' },
};

export function defaultPlate(model: GarageModel): PlateConfig {
  return { ...DEFAULT_PLATES[model] };
}

export function plateCodeLength(style: PlateStyle): number {
  return style === 'green' ? 6 : 5;
}

export function normalizePlateCode(raw: string, style: PlateStyle): string {
  return raw
    .toUpperCase()
    .replace(/[\s·\-_.]/g, '')
    .replace(/[IO]/g, ch => (ch === 'I' ? '1' : '0'))
    .slice(0, plateCodeLength(style));
}

export function formatPlate(plate: PlateConfig): string {
  return `${plate.province}${plate.city}·${plate.code}`;
}

export type PlateRejectReason = 'province' | 'city' | 'length' | 'chars' | 'reserved' | 'blocked';

export function validatePlate(plate: PlateConfig): { ok: true } | { ok: false; reason: PlateRejectReason } {
  if (!(PROVINCES as readonly string[]).includes(plate.province)) {
    return { ok: false, reason: 'province' };
  }
  if (!/^[A-HJ-NP-Z]$/.test(plate.city)) {
    return { ok: false, reason: 'city' };
  }
  const raw = plate.code.trim();
  if (RESERVED_HANZI.test(raw) || RESERVED_HANZI.test(plate.province + plate.city)) {
    return { ok: false, reason: 'reserved' };
  }
  const expected = plateCodeLength(plate.style);
  const code = raw.toUpperCase();
  if (code.length !== expected) {
    return { ok: false, reason: 'length' };
  }
  if (!ALLOWED_CODE_RE.test(code)) {
    return { ok: false, reason: 'chars' };
  }
  // 禁止全字母（避免随意拼英文单词），至少含 2 位数字。
  const digitCount = (code.match(/\d/g) ?? []).length;
  if (digitCount < 2) {
    return { ok: false, reason: 'blocked' };
  }
  const combined = plate.city + code;
  for (const word of BLOCKED_SUBSTRINGS) {
    if (code.includes(word) || combined.includes(word)) {
      return { ok: false, reason: 'blocked' };
    }
  }
  return { ok: true };
}

export function randomPlate(style: PlateStyle, rng: () => number = Math.random): PlateConfig {
  const pick = <T,>(arr: readonly T[] | string): T => arr[Math.floor(rng() * arr.length)] as T;
  for (let attempt = 0; attempt < 200; attempt++) {
    const province = pick(PROVINCES);
    const city = pick(CITY_LETTERS);
    let code = '';
    if (style === 'green') {
      // 新能源小型车以 D 或 F 开头，后接 5 位数字/字母。
      code += rng() < 0.5 ? 'D' : 'F';
      for (let i = 0; i < 5; i++) {
        code += rng() < 0.78 ? pick(PLATE_DIGITS) : pick(PLATE_LETTERS);
      }
    } else {
      for (let i = 0; i < 5; i++) {
        code += rng() < 0.72 ? pick(PLATE_DIGITS) : pick(PLATE_LETTERS);
      }
    }
    const candidate: PlateConfig = { province, city, code, style };
    if (validatePlate(candidate).ok) return candidate;
  }
  return style === 'green'
    ? { province: '京', city: 'A', code: 'D26835', style: 'green' }
    : { province: '沪', city: 'A', code: 'C2856', style: 'blue' };
}
