import { readFileSync, statSync, writeFileSync } from 'node:fs';

const base = new URL('../public/', import.meta.url);
const file = new URL('assets/manifest.json',base);
const manifest = JSON.parse(readFileSync(file,'utf8'));
for (const entry of manifest.assets) {
  entry.bytes = statSync(new URL(entry.path,base)).size;
}
writeFileSync(file, JSON.stringify(manifest,null,2) + '\n');
