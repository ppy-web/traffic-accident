import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { createServer } from 'vite';

// 与车库拍照共用相机和车漆。资源导出入口只在本脚本的 Vite 实例中注入。
const server = await createServer({
  optimizeDeps: {entries:['index.html']}, cacheDir: 'node_modules/.vite-thumbnail',
  plugins: [{
    name: 'garage-thumbnail', enforce: 'pre',
    transform(code, id) {
      if (id.replaceAll('\\','/').endsWith('/src/main.ts')) {
        return code.replace('viewer.start();', `
          window.thumbnailReady = id => {
            const bay = mirrorComponent.showroom;
            return bay.ready && !bay.motion && bay.preview && !bay.preview.job &&
              carView.spec.id === id && carView.isGlbLoaded && bay.mountedRevision === carView.modelRevision;
          };
          window.thumbnail = () => {
            const bay = mirrorComponent.showroom;
            const truck = carView.spec.id === 'heavy-truck';
            const mini = carView.spec.id === 'macaron';
            bay.elevation = truck ? .24 : mini ? .22 : .37;
            const image = bay.capture(viewer.renderer, carView, 'thumbnail');
            const canvas = document.createElement('canvas');
            canvas.width = 340;
            canvas.height = 160;
            const c = canvas.getContext('2d');
            c.imageSmoothingQuality = 'high';
            // 低一些的机位让高车头和车轮完整落在缩略图内。
            if (mini) c.drawImage(image,0,25,1080,670,41,0,258,160);
            else if (truck) c.drawImage(image,0,105,1080,540,10,0,320,160);
            else c.drawImage(image,0,110,1080,508,0,0,340,160);
            return canvas.toDataURL('image/webp',.91).split(',')[1];
          };
          viewer.start();`);
      }
    },
  }],
  server: {host:'127.0.0.1',port:5294,strictPort:false,hmr:false},
});
let browser;
try {
  await mkdir('public/assets/garage',{recursive:true});
  await server.listen();
  browser = await chromium.launch({channel:process.env.BROWSER || 'chrome'});
  const page = await browser.newPage({viewport:{width:1280,height:800},reducedMotion:'reduce'});
  page.on('pageerror',console.error);
  page.on('console',m => {if (m.type() === 'error') console.log(m.text().slice(0,500));});
  page.setDefaultTimeout(150000);
  await page.goto(server.resolvedUrls.local[0],{waitUntil:'commit'});
  await page.click('#btn-garage');
  const capture = async id => {
    await page.waitForFunction(key => window.thumbnailReady(key),id);
    const data = await page.evaluate(() => window.thumbnail());
    await writeFile('public/assets/garage/'+id+'.webp',Buffer.from(data,'base64'));
    console.log(id,data.length);
  };
  for (const button of await page.locator('#garage-cars button').all()) {
    const id = await button.getAttribute('data-car');
    if (process.argv.includes('--sedan') && id !== 'sedan-v1') continue;
    if (process.argv.includes('--su7') && id !== 'su7') continue;
    if (process.argv.includes('--macaron') && id !== 'macaron') continue;
    if (process.argv.includes('--v800') && id !== 'v800') continue;
    if (process.argv.includes('--howo') && id !== 'heavy-truck') continue;
    await button.click();
    await capture(id);
    if (id === 'sedan-v1') {
      await page.click('[data-paint="police"]');
      await capture('police');
    }
  }
} finally {
  await browser?.close();
  await server.close();
}
