import { describe, expect, it } from 'vitest';
import {
  defaultPlate, formatPlate, normalizePlateCode, randomPlate, validatePlate,
} from '../../src/core/PlateFilter';
import { SeededRandom } from '../../src/core/rng/SeededRandom';

describe('车牌格式与敏感词过滤', () => {
  it('五款车型默认车牌均合法并符合蓝牌 5 位 / 绿牌 6 位规则', () => {
    for (const id of ['lumin', 'sedan-v1', 'su7', 'v800', 'heavy-truck'] as const) {
      const p = defaultPlate(id);
      expect(validatePlate(p)).toEqual({ ok: true });
      expect(formatPlate(p)).toMatch(/^.[A-Z]·[0-9A-Z]{5,6}$/);
    }
    expect(defaultPlate('lumin').style).toBe('green');
    expect(defaultPlate('su7').style).toBe('green');
    expect(defaultPlate('heavy-truck').style).toBe('blue');
  });

  it('拦下特殊字、非法字符 I/O、敏感缩写与特殊号段', () => {
    expect(validatePlate({ province: '沪', city: 'A', code: '1234警', style: 'blue' }).ok).toBe(false);
    expect(validatePlate({ province: '沪', city: 'A', code: '1234学', style: 'blue' }).ok).toBe(false);
    expect(validatePlate({ province: '沪', city: 'A', code: 'IO123', style: 'blue' }).ok).toBe(false);
    expect(validatePlate({ province: '沪', city: 'A', code: 'SB123', style: 'blue' }).ok).toBe(false);
    expect(validatePlate({ province: '沪', city: 'A', code: 'CNM88', style: 'blue' }).ok).toBe(false);
    expect(validatePlate({ province: '沪', city: 'A', code: '89640', style: 'blue' }).ok).toBe(false);
    expect(validatePlate({ province: '沪', city: 'A', code: '11088', style: 'blue' }).ok).toBe(false);
    expect(validatePlate({ province: '沪', city: 'A', code: 'ABCDE', style: 'blue' }).ok).toBe(false);
    expect(validatePlate({ province: '沪', city: 'A', code: '1234', style: 'blue' }).ok).toBe(false);
    expect(validatePlate({ province: '沪', city: 'A', code: '12345', style: 'green' }).ok).toBe(false);
    expect(normalizePlateCode('ab-io99', 'blue')).toBe('AB109');
  });

  it('随机生成连续 1000 次蓝牌和绿牌全部通过合法性与过滤校验', () => {
    const rng = new SeededRandom(2027);
    for (let i = 0; i < 1000; i++) {
      const style = i % 2 === 0 ? 'blue' : 'green';
      const plate = randomPlate(style, () => rng.next());
      expect(validatePlate(plate)).toEqual({ ok: true });
      expect(plate.style).toBe(style);
    }
  });
});
