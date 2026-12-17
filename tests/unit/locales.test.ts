import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '../..');

describe('站内双语词条与资源清单完整性（T01 / T03）', () => {
  it('zh-CN.json 与 en.json 键集完全对齐且无空值', () => {
    const zh = JSON.parse(
      fs.readFileSync(path.join(root, 'public/locales/zh-CN.json'), 'utf8'),
    ) as Record<string, string>;
    const en = JSON.parse(
      fs.readFileSync(path.join(root, 'public/locales/en.json'), 'utf8'),
    ) as Record<string, string>;

    const zhKeys = Object.keys(zh).sort();
    const enKeys = Object.keys(en).sort();
    expect(enKeys).toEqual(zhKeys);

    for (const key of zhKeys) {
      expect(zh[key]?.trim().length, `zh-CN.${key} 不能为空`).toBeGreaterThan(0);
      expect(en[key]?.trim().length, `en.${key} 不能为空`).toBeGreaterThan(0);
    }

    // plan §7.2: 速度单位统一 km/h
    expect(zh.speedUnit).toBe('km/h');
    expect(en.speedUnit).toBe('km/h');
  });

  it('首页、菜单和 HUD 的所有词条在两种语言下均可解析', () => {
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    const keys = [...html.matchAll(/data-(?:i18n|panel)="([^"]+)"/g)].map(match => match[1]!);
    expect(keys.length).toBeGreaterThan(20);
    for (const lang of ['zh-CN', 'en']) {
      const dict = JSON.parse(fs.readFileSync(path.join(root, 'public/locales', lang + '.json'), 'utf8'));
      for (const key of keys) expect(dict[key], lang + '.' + key).toBeTruthy();
    }
  });

  it('manifest.json 中声明的每个站内资源均真实存在于 public/', () => {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(root, 'public/assets/manifest.json'), 'utf8'),
    ) as { assets: Array<{ id: string; path: string }> };

    expect(manifest.assets.length).toBeGreaterThanOrEqual(3);
    for (const entry of manifest.assets) {
      const cleanRel = entry.path.replace(/^\.\//, '');
      const fullPath = path.join(root, 'public', cleanRel);
      expect(fs.existsSync(fullPath), `缺少站内资源文件: ${entry.id} -> ${fullPath}`).toBe(true);
    }
  });
});
