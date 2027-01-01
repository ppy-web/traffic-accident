import { strict as assert } from 'node:assert';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { build, preview } from 'vite';

const outDir = 'output/qa/low-poly-build';
const out = 'output/qa/low-poly';
const views = [
  ['terraces',2540], ['forest',5680], ['snow',8280],
  ['desert',11530], ['dusk',14340], ['coast',15945],
  ['bridge',18320], ['braking',15750], ['rain',22500], ['aurora',32000],
];
await mkdir(out,{recursive:true});
await build({mode:'benchmark',logLevel:'error',build:{outDir}});
const server = await preview({build:{outDir},preview:{host:'127.0.0.1',port:5301}});
let browser;
try {
  browser = await chromium.launch({channel:process.env.BROWSER || 'chrome'});
  const page = await browser.newPage({viewport:{width:1600,height:960}});
  const errors = [], shots = [];
  page.setDefaultTimeout(90000);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{ if (m.type()==='error') errors.push(m.text()); });
  await page.goto(server.resolvedUrls.local[0]+'?seed=5&scene-profile');
  await page.locator('[data-vehicle=su7]').click();
  await page.locator('[data-vehicle=su7][aria-pressed=true]').waitFor();
  const capture = name=>page.screenshot({path:out+'/'+name+'.jpg',quality:94});
  await page.waitForTimeout(1500);
  await capture('home');
  await page.locator('#btn-start').click();
  await page.locator('#btn-pause').waitFor();
  for (const [name,distance] of views) {
    await page.evaluate(([m,braking])=>window.seekVisual(m,false,false,braking),[distance,name==='braking']);
    await page.waitForFunction(m=>Math.abs(window.readDrive().distance-m)<20,distance);
    await page.waitForTimeout(950);
    const state = await page.evaluate(()=>window.readDrive());
    assert(state.models && !state.ended && state.draws>0);
    await capture(name);
    shots.push({name,...state});
    console.log(name,state.distance,state.tier,state.draws,state.triangles);
  }
  await writeFile(out+'/index.json',JSON.stringify({shots,errors},null,2)+'\n');
  assert.deepEqual(errors,[]);
} finally {
  await browser?.close();
  await server.close();
}
