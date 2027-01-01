import { strict as assert } from 'node:assert';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { sizes } from '../support/layout.mjs';

// 在同一个对局里旋转和缩放视口，分别核对两种语言下的可操作区。
const out = 'output/qa';
const rows = [];
const problems = [];
const server = await createServer({server:{host:'127.0.0.1',port:5274,strictPort:false,hmr:false}});
await server.listen();
await mkdir(out,{recursive:true});
let browser;
try {
  browser = await chromium.launch({channel:process.env.BROWSER || 'chrome',headless:true});
  const page = await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true});
  page.setDefaultTimeout(45000);
  page.on('pageerror',e=>problems.push(e.message));
  const scan = async screen => {
    for (const [width,height] of sizes) {
      await page.setViewportSize({width,height});
      for (let i=0; i<2; i++) {
        const result = await page.evaluate(async screen => {
          const { checkLayout } = await import('/tests/support/layout.mjs');
          return checkLayout(screen);
        },screen);
        assert.deepEqual([result.width,result.height,result.lang],[width,height,i ? 'en' : 'zh-CN']);
        const name = [screen,width,result.lang].join('-');
        if (result.issues.length || (width===320 || width===568) && result.lang==='en') {
          await page.screenshot({path:out+'/layout-'+name+'.jpg',quality:88});
        }
        rows.push(result);
        if (result.issues.length) problems.push([name,...result.issues]);
        await page.evaluate(()=>window.__M0_DEBUG__.toggleLanguage());
      }
    }
  };
  const tap = selector => page.locator(selector).tap();
  await page.goto(server.resolvedUrls.local[0]+'?seed=1&scenario=A');
  await page.locator('#btn-start').waitFor();
  await scan('home');
  for (const panel of ['settings','controls']) {
    await tap('#home [data-panel=' + panel + ']');
    await scan(panel);
    await tap('#btn-close');
  }
  await tap('#btn-start');
  await page.locator('#home').waitFor({state:'hidden'});
  await scan('drive');
  await tap('#btn-pause');
  await scan('pause');
  await page.locator('#setting-slowmo').selectOption('manual');
  await page.locator('#setting-distance').check();
  await tap('#btn-resume');
  await scan('assists');
  await page.evaluate(()=>{
    const api = window.__M0_DEBUG__;
    api.setForcedScenario('suddenBrake');
    api.reset80();
    api.advanceForTest(20,{throttle:1,steer:0,brake:0},true);
    document.querySelector('#btn-pause').click();
    document.querySelector('#btn-end').click();
  });
  await page.locator('#result-scored').waitFor();
  await scan('result');
  await tap('#btn-result-details');
  await scan('result');
  await tap('#btn-result-details');
  await tap('#btn-timeline');
  await scan('timeline');
  await tap('#btn-close-timeline');
  await tap('#btn-replay');
  await tap('#btn-replay-play');
  await scan('replay');
  await tap('#btn-replay-exit');
  await tap('#btn-timeline');
  await tap('.event-card button:last-child');
  await tap('#btn-pause');
  await tap('#btn-end');
  await scan('comparison');
  await tap('#btn-practice-exit');
  await tap('#btn-result-home');
  await tap('#home [data-panel=records]');
  await scan('records');
  const report = {browser:browser.version(),cases:rows.length,problems,
    scrolling:rows.filter(r=>r.scroll).map(r=>[r.screen,r.width,r.lang,r.scroll])};
  await writeFile(out+'/layout.json',JSON.stringify(report,null,2)+'\n');
  console.log(rows.length,'screen, size and language combinations;',problems.length,'issues');
  assert.deepEqual(problems,[]);
} finally { await browser?.close(); await server.close(); }
