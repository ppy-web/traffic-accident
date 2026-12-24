import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * 构建产物离线外链扫描脚本（对应 plan.md §2.1、T01 及 architecture.md §8）
 * 扫描 dist/ 中所有文本产物，拦截非白名单的 http(s):// 外链请求，
 * 重点防范 xviewer.js 默认 gstatic Draco CDN 或其他三方 CDN 漏入产物。
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isToy = process.argv.includes('--toy');
const distDir = path.join(root, isToy ? 'dist-toy' : 'dist');
const toySdkUrl = 'https://s1.hdslb.com/bfs/seed/toy/app/sdk/toy-sdk.js';

if (!fs.existsSync(distDir)) {
  console.error('[check-offline] 错误：dist/ 不存在，请先运行 npm run build。');
  process.exit(1);
}

// 明确禁止的运行时外部资源域名（即便在字符串常量中也不允许残留）
const FORBIDDEN_PATTERNS = [
  /https?:\/\/www\.gstatic\.com\/draco/gi,
  /https?:\/\/cdn\.jsdelivr\.net/gi,
  /https?:\/\/unpkg\.com/gi,
  /https?:\/\/fonts\.googleapis\.com/gi,
  /https?:\/\/fonts\.gstatic\.com/gi,
  /https?:\/\/cdnjs\.cloudflare\.com/gi,
  /https?:\/\/raw\.githubusercontent\.com/gi,
];

// 允许的纯 XML 命名空间与开源许可/注释文档 URL（不触发浏览器网络请求）
const ALLOWED_URL_PREFIXES = [
  'http://www.w3.org/',
  'https://www.w3.org/',
  'http://ns.adobe.com/',
  'https://creativecommons.org/',
  'https://opensource.org/',
  'https://spdx.org/',
  'http://www.terathon.com/',
  'https://github.com/lancedikson/bowser',
  'https://github.com/libgdx/libgdx',
  'https://mrl.cs.nyu.edu/',
  'https://stackoverflow.com/',
  'https://threejs.org',
  'https://github.com/mrdoob/three.js',
  'https://github.com/KhronosGroup/',
  'https://github.com/google/draco',
  'https://scripts.sil.org/',
  'https://registry.khronos.org/',
  'https://dimforge.com',
  'https://rapier.rs',
  'http://localhost',
  'http://127.0.0.1',
];

const TEXT_EXTENSIONS = new Set(['.html', '.js', '.mjs', '.cjs', '.css', '.json', '.svg']);
const URL_REGEX = /https?:\/\/[^\s"'`<>()\\,;]+/g;

function walk(dir, list = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      // 跳过 licenses/ 说明文本目录（授权文件本身允许包含来源网页链接）
      if (path.relative(distDir, full).replace(/\\/g, '/').startsWith('licenses')) continue;
      walk(full, list);
    } else if (TEXT_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
      list.push(full);
    }
  }
  return list;
}

const files = walk(distDir);
const violations = [];

// 清单同时约束资源路径、文件体积、授权声明及模型内嵌引用。
const manifestPath = path.join(distDir, 'assets/manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const notices = {
  'polyhaven-cc0': 'licenses/ASSETS.md',
  'vinish-sport-sedan-cc-by-4': 'licenses/CC-BY-4.0.txt',
  'vinish-executive-sedan-cc-by-4': 'licenses/CC-BY-4.0.txt',
  'vinish-flatbed-truck-cc-by-4': 'licenses/CC-BY-4.0.txt',
  'ofl-1.1': 'assets/fonts/OFL.txt',
  'apache-2.0': 'licenses/Apache-2.0.txt',
  'project-internal': 'licenses/ASSETS.md',
};
const required = ['licenses/three-MIT.txt','licenses/xviewer-MIT.txt',...Object.values(notices)];
for (const file of new Set(required)) {
  if (!fs.statSync(path.join(distDir,file),{throwIfNoEntry:false})?.size) throw Error('Missing notice: ' + file);
}
const entries = new Set();
for (const entry of manifest.assets) {
  if (entries.has(entry.id) || !Object.hasOwn(notices,entry.licenseId) ||
      !/^\.\/[\w./-]+$/.test(entry.path) || entry.path.includes('..')) throw Error('Invalid entry: ' + entry.id);
  entries.add(entry.id);
  const file = path.resolve(distDir,entry.path);
  if (fs.statSync(file).size !== entry.bytes) throw Error('Wrong asset size: ' + entry.path + '. Run npm run sync:manifest.');
  if (entry.type !== 'gltf') continue;
  const bytes = fs.readFileSync(file);
  if (bytes.toString('utf8',0,4) !== 'glTF' || bytes.readUInt32LE(8) !== entry.bytes) throw Error('Bad GLB: ' + entry.path);
  const gltf = JSON.parse(bytes.toString('utf8',20,20 + bytes.readUInt32LE(12)));
  for (const part of [...gltf.buffers, ...(gltf.images ?? [])]) {
    if (part.uri && !part.uri.startsWith('data:')) throw Error('External GLB dependency in ' + entry.path);
  }
}

for (const file of files) {
  const rel = path.relative(root, file).replace(/\\/g, '/');
  const content = fs.readFileSync(file, 'utf8');
  if (content.includes('__M0_DEBUG__') || content.includes('prepareDrive') || content.includes('readDrive(')) {
    throw Error('Test driver found in production: ' + rel);
  }

  for (const forbidden of FORBIDDEN_PATTERNS) {
    const matches = content.match(forbidden);
    if (matches) {
      violations.push({
        file: rel,
        url: matches[0],
        reason: '命中禁用三方 CDN / 运行时外链黑名单',
      });
    }
  }

  const urls = content.match(URL_REGEX) ?? [];
  for (const url of new Set(urls)) {
    const isAllowed = (isToy && url === toySdkUrl) || ALLOWED_URL_PREFIXES.some((prefix) => url.startsWith(prefix));
    if (!isAllowed) {
      violations.push({
        file: rel,
        url,
        reason: '未在白名单内的外部 URL（请核查是否为运行时请求）',
      });
    }
  }
}

if (violations.length > 0) {
  console.error(`[check-offline] 失败：在 dist/ 中发现 ${violations.length} 处可疑外链：`);
  for (const v of violations) {
    console.error(`  - ${v.file}: ${v.url} (${v.reason})`);
  }
  process.exit(1);
}

console.log(`[check-offline] 已检查 ${entries.size} 项资产、授权声明与 ${files.length} 个文本产物，${isToy ? '仅允许官方 Toy SDK 外链' : '未发现外部运行时资源请求'}。`);
