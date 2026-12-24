import { strict as assert } from 'node:assert';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { zipSync, unzipSync } from 'three/addons/libs/fflate.module.js';

// 使用 Three.js 已随包提供的 fflate，在 Windows、macOS、Linux 均以正斜杠写入静态目录。
const isToy = process.argv.includes('--toy');
const dist = new URL(isToy ? '../dist-toy/' : '../dist/',import.meta.url);
const output = new URL('../output/',import.meta.url);
const files = {};
async function collect(prefix = '') {
  const entries = await readdir(new URL(prefix,dist),{withFileTypes:true});
  for (const entry of entries.sort((a,b) => a.name.localeCompare(b.name))) {
    const file = prefix + entry.name;
    if (entry.isDirectory()) await collect(file + '/');
    else if (entry.isFile()) files[file] = await readFile(new URL(file,dist));
  }
}
await collect();
assert(files['index.html'] && files['licenses/ASSETS.md'] && files['README.txt']);
await mkdir(output,{recursive:true});
const archiveName = isToy ? 'critical-distance-bilibili-toy.zip' : 'critical-distance-v1.zip';
const target = new URL(archiveName, output);
await writeFile(target,zipSync(files,{level:6,mtime:new Date(2026,11,19)}));
const archive = await readFile(target);
const check = unzipSync(archive);
assert.equal(Object.keys(check).length,Object.keys(files).length);
for (const [file,bytes] of Object.entries(files)) assert(bytes.equals(check[file]),'ZIP mismatch: ' + file);
console.log('output/' + archiveName,archive.length,'bytes',Object.keys(files).length,'files verified');
console.log('SHA-256',createHash('sha256').update(archive).digest('hex'));
