import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { vehicleAssetUrl, vehicleModelRequest } from '../../src/platform/assets/AssetPipeline';
import { I18n } from '../../src/platform/i18n/I18n';

const root = path.resolve(import.meta.dirname, '../..');

describe('站内双语词条与资源清单完整性（T01 / T03）', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('返回 200 的空文件、残缺词条或错误类型都保留内置重试文案，修复后可继续加载', async () => {
    vi.stubGlobal('localStorage', { getItem: () => 'en' });
    const i18n = new I18n();
    const zh = JSON.parse(fs.readFileSync(path.join(root, 'public/locales/zh-CN.json'), 'utf8'));
    const en = JSON.parse(fs.readFileSync(path.join(root, 'public/locales/en.json'), 'utf8'));
    const fetchLocale = vi.fn();
    vi.stubGlobal('fetch', fetchLocale);
    const load = (english: unknown) => {
      fetchLocale.mockResolvedValueOnce(Response.json(zh)).mockResolvedValueOnce(Response.json(english));
      return i18n.loadAll();
    };
    const missing = { ...en };
    delete missing.speedUnit;
    for (const invalid of [{}, missing, { ...en, errRetry: '  ' }, { ...en, startDriving: 42 }]) {
      await expect(load(invalid)).rejects.toThrow('Invalid locale data');
      expect(i18n.t('errRetry')).toBe('Retry');
      expect(i18n.t('errBody')).toContain('language files');
      expect(i18n.t('loadingSub')).toContain('local');
    }
    await load(en);
    expect(i18n.t('startDriving')).toBe(en.startDriving);
    expect(i18n.t('errBody')).toBe(en.errBody);
  });

  it('无法读取本机设置且找不到语言包时保留中文错误提示', async () => {
    vi.stubGlobal('localStorage', { getItem() { throw new Error('disabled'); } });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 404 })));
    const i18n = new I18n();
    await expect(i18n.loadAll()).rejects.toThrow('404');
    expect(i18n.current).toBe('zh-CN');
    expect(i18n.t('errRetry')).toBe('重新加载资源');
  });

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
      const params = (value: string) => [...value.matchAll(/{(\w+)}/g)].map(m => m[1]).sort();
      expect(params(en[key]!),key).toEqual(params(zh[key]!));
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

  it('车模与缩略图的缓存版本和当前文件一致，模型加载器能识别带版本号的 GLB', () => {
    for (const dir of ['models', 'garage']) {
      const folder = path.join(root, 'public/assets', dir);
      for (const name of fs.readdirSync(folder).filter(file => /\.(glb|webp)$/.test(file))) {
        const asset = './assets/' + dir + '/' + name;
        const hash = createHash('sha256').update(fs.readFileSync(path.join(folder, name))).digest('hex');
        const url = asset + '?v=' + hash.slice(0, 12);
        expect(vehicleAssetUrl(asset)).toBe(url);
        if (name.endsWith('.glb')) expect(vehicleModelRequest(asset)).toEqual({ url, ext: 'glb' });
      }
    }
    expect(vehicleAssetUrl('./other.webp')).toBe('./other.webp');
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
