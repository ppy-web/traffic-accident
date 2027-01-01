import { build, preview } from 'vite';
import { chromium } from 'playwright';
import { reviewVisual } from '../support/visual-review.mjs';
import { strict as assert } from 'node:assert';
import { mkdir, writeFile } from 'node:fs/promises';

const outDir = 'output/qa/visual-build';
const output = 'output/qa/visual';
const errors = [], shots = [];
await mkdir(output, {recursive:true});
await build({mode:'benchmark', logLevel:'error', build:{ outDir }});
const server = await preview({ build:{outDir},preview:{host:'127.0.0.1',port:5278} });
let browser;
try {
  browser = await chromium.launch({ channel:process.env.BROWSER || 'chrome' });
  const page = await browser.newPage({viewport:{width:1440,height:900}});
  page.setDefaultTimeout(90000);
  page.on('pageerror',e=>{ errors.push(e.message); console.error(e); });
  page.on('console',m=>{ if (m.type()==='error') {errors.push(m.text()); console.error(m.text());} });
  await page.goto(server.resolvedUrls.local[0]+'?seed=5');
  await page.locator('#btn-start').waitFor();
  const shot = async (name,wait=450) => {
    await page.waitForTimeout(wait);
    const state = await page.evaluate(()=>window.readDrive());
    console.log(name,state.distance,state.biome,state.camera,state.draws);
    shots.push({name,...state});
    return page.screenshot({path:output+'/'+name+'.jpg',quality:90});
  };
  await shot('10-home',900);
  await page.locator('#home [data-panel=settings]').click();
  const options = page.locator('#setting-mirrors');
  assert.equal(await options.inputValue(),'smart');
  await options.selectOption('center');
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('cd_assists_v1')).mirrorMode),'center');
  await page.locator('#btn-close').click();
  await page.locator('#btn-start').click();
  await page.locator('#btn-pause').waitFor();
  const visibleSides = () => page.locator('.mirror-side:not(.is-stowed)').count();
  assert.equal(await visibleSides(),0);
  await page.locator('#btn-pause').click();
  const inline = await page.locator('#inline-settings #setting-mirrors').isVisible();
  if (!inline) await page.locator('#pause-overlay [data-panel=settings]').click();
  await options.selectOption('always');
  await page.waitForFunction(()=>document.querySelectorAll('.mirror-side:not(.is-stowed)').length===2);
  await options.selectOption('smart');
  if (!inline) await page.locator('#btn-close').click();
  await page.locator('#btn-resume').click();
  const seek = async (meters,cockpit=false,combat=false)=>{
    await page.evaluate(args=>window.seekVisual(...args),[meters,cockpit,combat]);
    await page.waitForFunction(m=>Math.abs(window.readDrive().distance-m)<20,meters);
  };
  // 14 km 与 15 km 有快修站预告与服务区，选择实际出洞前 15 米。
  const marks = [2000,5000,8000,12000,13785,18000,22000,26000,32000];
  for (const [i,m] of marks.entries()) {
    await seek(m,i===7);
    await shot('0'+(i+1)+'-'+m,950);
  }
  if (process.argv.includes('--route')) {
    let last;
    for (let m=0;m<=30000;m+=500) {
      await seek(m);
      const pixels = await shot('route-'+String(m).padStart(5,'0'),200);
      assert(!last || !last.equals(pixels),'identical screen at '+m);
      last = pixels;
    }
  }
  await seek(1895,false,true);
  await page.locator('#pursuit-notice').waitFor();
  await shot('11-hud',850);
  await page.locator('#btn-pause').click();
  await page.locator('#btn-end').click();
  await page.locator('#result-overlay').waitFor();
  await shot('12-results',1400);
  assert.deepEqual(errors,[]);
  await page.close();
  await reviewVisual(browser,output,shots);
} finally {
  await writeFile(output+'/index.json',JSON.stringify({shots,errors},null,2));
  await browser?.close();
  await server.close();
}
