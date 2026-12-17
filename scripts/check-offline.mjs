import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * 构建产物离线外链扫描脚本（对应 plan.md §2.1、T01 及 architecture.md §8）
 * 扫描 dist/ 中所有文本产物，拦截非白名单的 http(s):// 外链请求，
 * 重点防范 xviewer.js 默认 gstatic Draco CDN 或其他三方 CDN 漏入产物。
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(root, 'dist');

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

for (const file of files) {
  const rel = path.relative(root, file).replace(/\\/g, '/');
  const content = fs.readFileSync(file, 'utf8');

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
    const isAllowed = ALLOWED_URL_PREFIXES.some((prefix) => url.startsWith(prefix));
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

console.log(`[check-offline] 通过：已扫描 ${files.length} 个构建产物文件，未发现外部运行时资源请求。`);
