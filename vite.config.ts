/// <reference types="vitest/config" />
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';

// public 目录下的车模和缩略图保持原文件名，按文件内容区分离线缓存版本。
function vehicleRevisions() {
  const revisions: Record<string, string> = {};
  for (const folder of ['models', 'garage']) {
    const dir = new URL('./public/assets/' + folder + '/', import.meta.url);
    for (const name of readdirSync(dir)) {
      if (!/\.(glb|webp)$/.test(name)) continue;
      const bytes = readFileSync(new URL(name, dir));
      revisions['./assets/' + folder + '/' + name] = createHash('sha256').update(bytes).digest('hex').slice(0, 12);
    }
  }
  return revisions;
}

/**
 * @xviewer.js/core 1.0.7 打包兼容修正插件（M0 技术验证实测沉淀）：
 * 1. 将源码中内置的 Google CDN Draco 默认路径替换为站内 './vendor/draco/'，彻底消除外部 CDN 残留（T01）。
 * 2. 修复 Vite 8 (Rolldown) 在树摇时误删类外部语句 PropertyManager._classMap / _propertyMap 的问题，
 *    将其内联为 class PropertyManager 内部 ES2022 static 字段。
 */
function xviewerCompatPlugin(): Plugin {
  return {
    name: 'xviewer-compat-plugin',
    enforce: 'pre',
    transform(code, id) {
      if (!id.includes('@xviewer.js')) return null;

      let patched = code;
      if (patched.includes('https://www.gstatic.com/draco/v1/decoders/')) {
        patched = patched.replaceAll('https://www.gstatic.com/draco/v1/decoders/', './vendor/draco/');
      }
      if (patched.includes('class PropertyManager {')) {
        patched = patched
          .replace(
            'class PropertyManager {',
            'class PropertyManager {\n  static _classMap = new Map();\n  static _propertyMap = new Map();',
          )
          .replace('PropertyManager._classMap = new Map();', '')
          .replace('PropertyManager._propertyMap = new Map();', '');
      }

      return patched === code ? null : { code: patched, map: null };
    },
  };
}

/**
 * 去重 three@0.187.0 内置解码器资源：
 * DRACOLoader / KTX2Loader 源码使用 `new URL('../libs/...', import.meta.url)`，
 * 会让 Vite 把 7 份约 1.9 MB 的 Draco/Basis 文件重复打进 dist/assets/；
 * 本项目已在 public/vendor/ 下统一托管并在 Viewer 中显式指定 dracoPath / basisPath，
 * 因此改写为指向 './vendor/...'，避免重复打包同时保留合法默认值。
 */
function dedupeThreeDecodersPlugin(): Plugin {
  const replacements: Array<[string, string]> = [
    ["new URL( '../libs/draco/draco_decoder.wasm', import.meta.url ).toString()", "'./vendor/draco/draco_decoder.wasm'"],
    ["new URL( '../libs/draco/draco_wasm_wrapper.js', import.meta.url ).toString()", "'./vendor/draco/draco_wasm_wrapper.js'"],
    ["new URL( '../libs/draco/draco_decoder.js', import.meta.url ).toString()", "'./vendor/draco/draco_decoder.js'"],
    ["new URL( '../libs/draco/gltf/draco_wasm_wrapper.js', import.meta.url ).toString()", "'./vendor/draco/draco_wasm_wrapper.js'"],
    ["new URL( '../libs/draco/gltf/draco_decoder.wasm', import.meta.url ).toString()", "'./vendor/draco/draco_decoder.wasm'"],
    ["new URL( '../libs/basis/basis_transcoder.wasm', import.meta.url ).toString()", "'./vendor/basis/basis_transcoder.wasm'"],
    ["new URL( '../libs/basis/basis_transcoder.js', import.meta.url ).toString()", "'./vendor/basis/basis_transcoder.js'"],
  ];

  return {
    name: 'dedupe-three-decoders',
    enforce: 'pre',
    transform(code, id) {
      const normalized = id.replace(/\\/g, '/');
      if (
        !normalized.endsWith('three/examples/jsm/loaders/DRACOLoader.js') &&
        !normalized.endsWith('three/examples/jsm/loaders/KTX2Loader.js')
      ) {
        return null;
      }
      let patched = code;
      for (const [from, to] of replacements) {
        patched = patched.replaceAll(from, to);
      }
      return patched === code ? null : { code: patched, map: null };
    },
  };
}

export default defineConfig({
  base: './',
  define: { __VEHICLE_REVISIONS__: JSON.stringify(vehicleRevisions()) },
  // 仅扫描游戏入口，避免把 output/ 下内嵌大图的建模对照页当作启动依赖。
  // 动态加载器也在首轮预构建，避免冷启动时 Vite 发现依赖后强制重载。
  optimizeDeps: {
    entries: ['index.html'],
    include: ['three/addons/loaders/GLTFLoader.js', 'three/addons/loaders/DRACOLoader.js', 'three/addons/postprocessing/Pass.js', 'three/addons/utils/SkeletonUtils.js'],
  },
  plugins: [xviewerCompatPlugin(), dedupeThreeDecodersPlugin()],
  // 各进程独立初始化 Rapier、车流和回放缓冲，避免按逻辑核数启动大量物理世界。
  test: { maxWorkers: 2 },
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 1800,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three')) return 'vendor-three';
          if (id.includes('node_modules/@xviewer.js')) return 'vendor-xviewer';
          if (id.includes('node_modules/@dimforge/rapier3d-compat')) return 'vendor-rapier';
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5173,
    strictPort: false,
  },
  preview: {
    port: 4173,
    strictPort: false,
  },
});
