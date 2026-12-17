import { defineConfig, type Plugin } from 'vite';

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

export default defineConfig({
  base: './',
  plugins: [xviewerCompatPlugin()],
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
