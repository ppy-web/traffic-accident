import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const copies = [
  {
    src: path.join(root, 'node_modules/three/examples/jsm/libs/draco/gltf'),
    dest: path.join(root, 'public/vendor/draco'),
    label: 'Three.js Draco glTF 解码器',
  },
  {
    src: path.join(root, 'node_modules/three/examples/jsm/libs/basis'),
    dest: path.join(root, 'public/vendor/basis'),
    label: 'Three.js Basis/KTX2 转码器',
  },
  {
    src: path.join(root, 'ui/assets/fonts'),
    dest: path.join(root, 'public/assets/fonts'),
    label: 'Chakra Petch 字体与 OFL 许可',
  },
];

for (const item of copies) {
  if (!fs.existsSync(item.src)) {
    throw new Error(`找不到源目录: ${item.src}`);
  }
  fs.mkdirSync(item.dest, { recursive: true });
  fs.cpSync(item.src, item.dest, { recursive: true, force: true });
  const files = fs.readdirSync(item.dest);
  console.log(`[sync-vendor] ${item.label} -> ${path.relative(root, item.dest)} (${files.length} 个文件)`);
}
