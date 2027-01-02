import { strict as assert } from 'node:assert';
import { writeFile } from 'node:fs/promises';

// 桌面和触屏分开验证。只控制请求的交付顺序和质量档位，车库、座舱及缓存都走正式流程。
export async function verifyGarageAssets(browser, url) {
  const page = await browser.newPage({ viewport:{width:1024,height:640}, reducedMotion:'reduce' });
  page.setDefaultTimeout(90000);
  const errors = [], requests = [];
  page.on('pageerror', e => { errors.push(e.message); console.error(e); });
  page.on('console', m => { if (m.type()==='error') errors.push(m.text().slice(0,400)); });
  await page.addInitScript(() => {
    localStorage.setItem('cd_assists_v1',JSON.stringify({bgm:false,itemSfx:false,reducedMotion:true,mirrorMode:'always'}));
    localStorage.setItem('hj_vehicle_care_v1',JSON.stringify({su7:{damage:{front:35,rear:0,left:0,right:0},dirt:10}}));
  });
  let release;
  const stall = new Promise(resolve => { release = resolve; });
  let fail = true;
  await page.route(/\/assets\/.*(player-.*\.glb|v800-koi\.webp)/,async route => {
    const name = new URL(route.request().url()).pathname.split('/').at(-1);
    requests.push(name);
    if (name === 'player-su7.glb') await stall;
    // 状态码 200 的损坏 GLB 也必须降级，不能只处理断网。
    if (fail && name.startsWith('player-v800')) return route.fulfill({status:200,body:'corrupt glb'});
    return route.continue();
  });
  const click = selector => page.locator(selector).click();
  const view = () => page.evaluate(() => window.garageView());
  const frame = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  const choose = model => click('[data-car="'+model+'"]');
  const quality = tier => page.evaluate(tier => window.setGarageQuality(tier), tier);
  const ready = async (model,detail='standard') => {
    await page.waitForFunction(([id,lod]) => {
      const v = window.garageView();
      return v.car===id && v.detail===lod && v.loaded && v.hasCab;
    },[model,detail]);
    await frame();
  };
  await page.goto(url+'?seed=7',{waitUntil:'commit'});
  await page.locator('#btn-start').waitFor();
  await quality('Q3');
  assert.deepEqual(requests,['player-sedan-draco.glb']);
  await click('#btn-garage');
  await choose('su7');
  await choose('sedan-v1');
  await choose('su7');
  await choose('sedan-v1');
  await choose('heavy-truck');
  await ready('heavy-truck');
  release();
  await page.waitForFunction(() => !window.garageView().pending);
  assert.equal(requests.filter(x => x==='player-su7.glb').length,1);
  assert.ok(!requests.includes('player-su7-cockpit.glb'));
  assert.equal((await view()).car,'heavy-truck');
  assert.equal((await view()).tandem,3.25);
  await choose('v800');
  await page.locator('#garage-retry').waitFor();
  assert.equal((await view()).detail,'fallback');
  assert.ok((await view()).displayed && (await view()).outside);
  assert.ok(requests.includes('player-v800-mobile.glb'));
  fail = false;
  await click('#garage-retry');
  await ready('v800');
  await choose('su7');
  await ready('su7');
  await click('[data-paint="su7_lavender_purple"]');
  await click('#garage-special');
  await click('#garage-lamps');
  await frame();
  const high = await view();
  assert.ok(high.damage > 0 && high.stage === 3);
  await quality('Q0');
  await ready('su7','light');
  const low = await view();
  for (const key of ['damage','paint','stage','wing','zoom','angle']) assert.equal(low[key],high[key],key);
  assert.notEqual(low.wingId,high.wingId);
  assert.equal(low.wheels.length,4);
  for (let i=0;i<4;i++) for (let j=0;j<3;j++) assert.ok(Math.abs(high.wheels[i][j]-low.wheels[i][j])<.001);
  await click('#garage-drive');
  await page.locator('#btn-pause').waitFor();
  for (const [tier,detail,center] of [['Q3','standard',320],['Q0','light',160],['Q3','standard',320]]) {
    await quality(tier);
    await ready('su7',detail);
    const v = await view();
    assert.ok(v.mirrors.length===3 && v.mirrors.some(([w]) => w===center));
    assert.ok(v.wheels.every(p=>p.every(Number.isFinite)) && v.tail>0 && v.damage>0);
    assert.equal(v.paint,high.paint);
    assert.ok(v.outside);
  }
  await page.evaluate(() => window.finishGarageRun('exit'));
  await click('#btn-result-home');
  console.log('Cold boot, delayed requests, retry, SU7 Q3/Q0 and mirrors passed.');
  const samples = [];
  for (let round=0;round<=10;round++) {
    await click('#btn-garage');
    for (const model of ['sedan-v1','su7','v800','heavy-truck','macaron']) {
      await choose(model);
      await ready(model);
      const v = await view();
      assert.ok(v.cached.length<=3 && v.cached.includes('su7') && v.cached.includes(model));
    }
    await click('#garage-back');
    await ready('su7');
    const v = await view();
    assert.ok(!v.borrowed);
    samples.push(v.memory);
    console.log('round',round,v.memory);
  }
  await writeFile('output/qa/garage-assets.json', JSON.stringify({requests,samples},null,2)+'\n');
  // 首页演示道路还会向前流式预建，允许少量道路缓冲波动，检测逐轮泄漏。
  for (const [key,tolerance] of Object.entries({geometries:24,textures:5,programs:4})) {
    const values = samples.slice(1).map(m=>m[key]);
    assert.ok(values.at(-1)<=values[0]+tolerance,key+' grew: '+values.join(','));
  }
  assert.deepEqual(errors,[]);
  await page.close();
}
