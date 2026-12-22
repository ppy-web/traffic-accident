import path from 'node:path';
import fs from 'node:fs';
import { rolldown } from 'rolldown';

const root = path.resolve(import.meta.dirname);
const landscapeShim = path.join(root, 'build-src', 'LandscapeR160.ts');
const xviewerShim = path.join(root, 'build-src', 'xviewer-shim.ts');

function r160AliasPlugin() {
  return {
    name: 'douyin-r160-aliases',
    resolveId(source, importer) {
      if (source === 'three') {
        return { id: '../vendor/three/build/three.module.js', external: true };
      }
      if (source === 'three/addons/utils/BufferGeometryUtils.js') {
        return { id: '../vendor/three/examples/jsm/utils/BufferGeometryUtils.js', external: true };
      }
      if (source === 'three/addons/geometries/RoundedBoxGeometry.js') {
        return { id: '../vendor/three/examples/jsm/geometries/RoundedBoxGeometry.js', external: true };
      }
      if (source === 'three/examples/jsm/loaders/GLTFLoader.js') {
        return { id: '../vendor/three/examples/jsm/loaders/GLTFLoader.js', external: true };
      }
      if (source === '@xviewer.js/core') {
        return xviewerShim;
      }
      // Redirect any import of src/render/views/Landscape(.ts) to LandscapeR160.ts
      if (source.endsWith('/Landscape') || source === './Landscape') {
        if (importer && importer.replace(/\\/g, '/').includes('/src/render/')) {
          return landscapeShim;
        }
      }
      return null;
    },
  };
}

async function bundle(inputFile, outFile) {
  const build = await rolldown({
    input: inputFile,
    plugins: [r160AliasPlugin()],
    treeshake: true,
    onwarn(w, defaultHandler) {
      if (w.code === 'CIRCULAR_DEPENDENCY') return;
      defaultHandler(w);
    },
  });
  await build.write({
    file: outFile,
    format: 'es',
    sourcemap: false,
  });
  await build.close();
  // 兼容抖音小游戏宿主缺少 CanvasRenderingContext2D.roundRect / clip / ellipse / createImageData 且禁止访问 prototype
  if (outFile.endsWith('world3d.js')) {
    let code = fs.readFileSync(outFile, 'utf8');
    const helpers = [
      `function __roundRect(c,x,y,w,h,r){if(typeof c.roundRect==="function"){c.roundRect(x,y,w,h,r);return;}var a=Array.isArray(r)?r:[r||0,r||0,r||0,r||0];var k=function(v){return Math.max(0,Math.min(v||0,Math.abs(w)/2,Math.abs(h)/2));};var tl=k(a[0]),tr=k(a[1]),br=k(a[2]),bl=k(a[3]);c.moveTo(x+tl,y);c.lineTo(x+w-tr,y);c.quadraticCurveTo(x+w,y,x+w,y+tr);c.lineTo(x+w,y+h-br);c.quadraticCurveTo(x+w,y+h,x+w-br,y+h);c.lineTo(x+bl,y+h);c.quadraticCurveTo(x,y+h,x,y+h-bl);c.lineTo(x,y+tl);c.quadraticCurveTo(x,y,x+tl,y);c.closePath();}`,
      `function __clip(c){if(typeof c.clip==="function"){c.clip();}}`,
      `function __ellipse(c,x,y,rx,ry,rot,sa,ea){if(typeof c.ellipse==="function"){c.ellipse(x,y,rx,ry,rot,sa,ea);return;}c.save();c.translate(x,y);if(rot)c.rotate(rot);c.scale(Math.max(rx,1e-3),Math.max(ry,1e-3));c.arc(0,0,1,sa,ea);c.restore();}`,
      `function __shadowPatch(pen,w,h){if(typeof pen.createImageData==="function"&&typeof pen.putImageData==="function"){var image=pen.createImageData(w,h);for(var y=0;y<h;y++){for(var x=0;x<w;x++){var dx=Math.abs(x/64-1.5),dz=Math.abs(y/64-3);var distance=Math.hypot(Math.max(0,dx-0.53),Math.max(0,dz-1.69));var shade=1-THREE.MathUtils.smoothstep(distance,0.13,0.86);var wheel=Math.hypot((dx-0.79)*1.45,dz-1.32);var tire=1-THREE.MathUtils.smoothstep(wheel,0.1,0.42);image.data[(y*w+x)*4+3]=Math.min(247,shade*190+tire*100);}}pen.putImageData(image,0,0);return;}var grad=pen.createRadialGradient(w/2,h/2,w*0.1,w/2,h/2,h*0.48);grad.addColorStop(0,"rgba(0,0,0,0.85)");grad.addColorStop(0.55,"rgba(0,0,0,0.45)");grad.addColorStop(1,"rgba(0,0,0,0)");pen.fillStyle=grad;pen.fillRect(0,0,w,h);}`,
    ].join('\n');
    code = code
      .replace(/\b([a-zA-Z_$][\w$]*)\.roundRect\(/g, '__roundRect($1,')
      .replace(/\b([a-zA-Z_$][\w$]*)\.clip\(\)/g, '__clip($1)')
      .replace(/\b([a-zA-Z_$][\w$]*)\.ellipse\(/g, '__ellipse($1,')
      .replace(
        /const image = pen\.createImageData\(mask\.width, mask\.height\);[\s\S]*?pen\.putImageData\(image, 0, 0\);/,
        '__shadowPatch(pen, mask.width, mask.height);',
      )
      .replace(/pen\.filter\s*=\s*["']blur\([^)]*\)["'];?/g, '/* no ctx.filter on mobile */');
    fs.writeFileSync(outFile, code + '\n' + helpers + '\n', 'utf8');
  }
  const kb = (fs.statSync(outFile).size / 1024).toFixed(1);
  console.log(`Built ${path.relative(root, outFile)} (${kb} KB)`);
}

fs.mkdirSync(path.join(root, 'shared'), { recursive: true });
await bundle(path.join(root, 'build-src', 'core-entry.ts'), path.join(root, 'shared', 'core.js'));
await bundle(path.join(root, 'build-src', 'world3d-entry.ts'), path.join(root, 'shared', 'world3d.js'));
