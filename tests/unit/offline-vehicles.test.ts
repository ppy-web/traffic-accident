import { readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { vehicleAssets } from '../../src/app/Garage';

const root = new URL('../../public/', import.meta.url);
const {assets} = JSON.parse(readFileSync(new URL('assets/manifest.json',root),'utf8')) as {
  assets: {id:string;path:string;bytes:number;type:string;licenseId:string}[];
};
const byId = new Map(assets.map(asset=>[asset.id,asset]));

describe('离线资源交付', () => {
  it.each(Object.entries(vehicleAssets))('%s 仅引用现有缩略图、车身和专用资源', (model,entry) => {
    expect(byId.get('garage-'+model)?.path).toBe(entry.thumbnail);
    for (const id of [entry.models.standard,entry.models.light,entry.cockpit,entry.lampMap]) {
      if (!id) continue;
      const item = byId.get(id)!;
      expect(item,id).toBeDefined();
      expect(statSync(new URL(item.path,root)).size).toBe(item.bytes);
    }
    expect(byId.get(entry.models.standard)!.type).toBe('gltf');
    expect(byId.get(entry.models.light)!.bytes).toBeLessThan(byId.get(entry.models.standard)!.bytes);
  });

  it('树种图集、中文字体和轮廓字标总计不超过 400 KB', () => {
    let bytes = 0;
    for (const id of ['font-sc-body','font-sc-display','roadside-trees-2','wordmark']) {
      const entry = byId.get(id)!;
      expect(entry.licenseId).toBe(id.startsWith('roadside')?'project-internal':'ofl-1.1');
      expect(statSync(new URL(entry.path,root)).size).toBe(entry.bytes);
      bytes += entry.bytes;
    }
    expect(bytes).toBeLessThanOrEqual(400_000);
    const svg = readFileSync(new URL(byId.get('wordmark')!.path,root),'utf8');
    expect(svg).toContain('<path');
    expect(svg).not.toContain('<text');
  });
});
