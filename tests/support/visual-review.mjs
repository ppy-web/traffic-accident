import { strict as assert } from 'node:assert';
import { readFile, writeFile } from 'node:fs/promises';

/** Compare the road and horizon only. Changes to HUD text alone must not pass. */
export async function reviewVisual(browser, output, shots) {
  const page = await browser.newPage();
  const jpg = async file => 'data:image/jpeg;base64,'+(await readFile(file)).toString('base64');
  const road = shots.filter(s => s.name.startsWith('route-'));
  const differences = [];
  for (const entry of road) {
    const change = await page.evaluate(async source => {
      const img = new Image();
      img.src = source;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = 160;
      canvas.height = 48;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img,226,252,988,270,0,0,160,48);
      const pixels = ctx.getImageData(0,0,160,48).data;
      let delta = 0;
      const prev = window.lastLandscape;
      if (prev) for (let i=0;i<pixels.length;i++) delta += Math.abs(prev[i]-pixels[i]);
      window.lastLandscape = pixels;
      return prev ? delta/(160*48*3) : null;
    },await jpg(output+'/'+entry.name+'.jpg'));
    if (change !== null) {
      differences.push({end:entry.name,meanPixelChange:+change.toFixed(2)});
      assert(change>1,'landscape did not change at '+entry.name);
    }
  }
  if (road.length) {
    assert.equal(differences.length,60);
    await writeFile(output+'/landscape.json',JSON.stringify(differences,null,2)+'\n');
  }
  const makeSheet = async (files, cols, width, name) => {
    const height = Math.round(width*.625);
    await page.setViewportSize({width:width*cols,height:Math.ceil(files.length/cols)*(height+30)});
    const source = await Promise.all(files.map(async ([path,caption]) =>
      '<figure><figcaption>'+caption+'</figcaption><img src="'+await jpg(path+'.jpg')+'"></figure>'));
    await page.setContent('<style>body{margin:0;background:#101b25;color:white;display:grid;grid-template-columns:repeat('+cols+',1fr)}'+
      'figure{margin:0}figcaption{font:600 14px/30px system-ui;padding-left:13px}img{display:block;object-fit:cover;width:'+width+'px;height:'+height+'px}</style>'+source.join(''));
    await page.screenshot({path:output+'/'+name+'.jpg',quality:91});
  };
  const current = shots.filter(s=>!s.name.startsWith('route-')).map(s=>[output+'/'+s.name,s.name+'  ·  '+s.biome+'  ·  '+s.camera]);
  await makeSheet(current.slice(1,10),3,480,'overview');
  const pairs = [['home',0,'Home'],['farm',1,'Day'],['v21/dusk',6,'Dusk'],['v21/rain',7,'Rain'],['v21/aurora',9,'Aurora']];
  await makeSheet(pairs.flatMap(([file,i,label])=>[['doc/visual/'+file,'Previous  /  '+label],[current[i][0],'Current  /  '+label]]),2,640,'compare');
  await page.close();
}
