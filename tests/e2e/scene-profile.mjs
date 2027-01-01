import { build, preview } from 'vite';
import { chromium } from 'playwright';
import { strict as assert } from 'node:assert';
import { mkdir, writeFile } from 'node:fs/promises';

const outDir = 'output/qa/scene-profile-build';
const out = 'output/qa/scene-profile';
await mkdir(out,{recursive:true});
await build({mode:'benchmark', logLevel:'error', build:{outDir}});
const server = await preview({ build:{outDir},preview:{host:'127.0.0.1',port:5279} });
let browser;
try {
  browser = await chromium.launch({channel:process.env.BROWSER || 'chrome'});
  const page = await browser.newPage({viewport:{width:1920,height:1080}});
  const errors = [], results = [];
  page.setDefaultTimeout(90000);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{ if (m.type()==='error') errors.push(m.text()); });
  await page.goto(server.resolvedUrls.local[0]+'?seed=5&scene-profile');
  await page.locator('#btn-start').click();
  await page.locator('#btn-pause').waitFor();
  for (const [distance,features] of [
    [400,['S1','S4','S6','U4']], [7900,['S6','S7']], [25200,['S1','S4','S6','U4']],
  ]) {
    await page.evaluate(m=>window.seekVisual(m),distance);
    await page.waitForFunction(m=>Math.abs(window.readDrive().distance-m)<20,distance);
    await page.waitForTimeout(1100);
    for (const feature of features) {
      const row = await page.evaluate(f=>window.profileScene(f),feature);
      results.push({distance,...row});
      const {samples,...metrics} = row;
      console.log(distance,JSON.stringify(metrics));
      assert.equal(samples.length,64);
    }
  }
  await writeFile(out+'/results.json',JSON.stringify({results,errors},null,2)+'\n');
  assert.deepEqual(errors,[]);
  for (const row of results) {
    if (row.feature==='U4') assert(row.draws<0);
    else assert(row.triangles>0,'no visible geometry for '+row.feature+' at '+row.distance);
  }
} finally {
  await browser?.close();
  await server.close();
}
