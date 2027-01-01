import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

// Procedural game atlas. Use the same seed, bounds and stem pivots as Terrain.ts.
const browser = await chromium.launch({ channel: process.env.BROWSER || 'chrome' });
try {
  const page = await browser.newPage();
  const pixels = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 1536;
    canvas.height = 1024;
    const ctx = canvas.getContext('2d');
    let seed = 89317;
    const rand = () => ((seed = Math.imul(seed,1664525)+1013904223 >>> 0) / 4294967296);
    function twig(x, y, u, v, w, color = '#574732') {
      ctx.strokeStyle = color;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(x,y);
      ctx.lineTo(u,v);
      ctx.stroke();
    }
    for (const [id,x,y,w] of [[0,384,500,153],[1,1152,500,97],[2,384,1013,294],[3,1152,1013,211]]) {
      const cone = id < 2;
      for (let j=0;j<12;j++) twig(x,y-j*39,x,y-(j+1)*39, (12-j)*(cone ? 1.05 : 1.65));
      const leaves = [];
      for (let j=0;j<175;j++) {
        const t = rand();
        const h = cone ? 80+371*t : 130+285*t;
        const width = w*(cone ? Math.pow(1-t,.78) : Math.sqrt(1-(t-.5)**2*4))*(.47+.53*rand());
        const dx = width * Math.cos(2*Math.PI*rand());
        const dy = (cone ? -30+rand()*56 : 20+rand()*33);
        twig(x,y-h+dy,x+dx,y-h,(1-t)*3+.6);
        for (let k=0;k<4;k++) leaves.push([x+dx*(.5+rand()*.56),y-h+dy*rand(),t]);
      }
      const hue = [116,93,96,75][id];
      for (const [cx,cy,t] of leaves) {
        const r = (cone ? 15 : 34)*(.55+rand()*.65);
        for (let k=0;k<56;k++) {
          const a = rand()*Math.PI*2, s = Math.sqrt(rand());
          const dx = r*Math.sin(a)*s, dy = r*Math.cos(a)*s;
          const l = 17+15*t+rand()*10-dy/r*9;
          ctx.fillStyle = 'hsl('+(hue+rand()*8)+' 34% '+l+'%)';
          ctx.beginPath();
          ctx.ellipse(cx+dx,cy+dy, (cone ? 5 : 9)*(.5+rand()),2+rand()*3,rand()*2,0,Math.PI*2);
          ctx.fill();
        }
      }
    }
    for (let i=0;i<210;i++) {
      const x = 36+rand()*108;
      twig(x,490,x+rand()*41-20,481-rand()*76,1+rand()*4,'hsl(79 34% '+(23+rand()*32)+'%)');
    }
    return canvas.toDataURL('image/webp',.61).split(',')[1];
  });
  writeFileSync('public/assets/textures/roadside-trees-2.webp',Buffer.from(pixels,'base64'));
} finally {
  await browser.close();
}
