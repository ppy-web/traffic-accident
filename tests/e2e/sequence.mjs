import { strict as assert } from 'node:assert';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const server = await createServer({ server:{host:'127.0.0.1', port:5273,strictPort:false,hmr:false} });
await server.listen();
const reportDir = 'output/qa';
await mkdir(reportDir,{recursive:true});
let browser;
try {
  browser = await chromium.launch({channel:process.env.BROWSER || 'chrome',headless:true});
  const page = await browser.newPage({viewport:{width:1366,height:768}});
  const errors = [];
  page.on('pageerror',err => errors.push(err.message));
  page.on('console',msg => { if (msg.type()==='error') errors.push(msg.text().slice(0,350)); });
  await page.addInitScript(()=>localStorage.setItem('cd_assists_v1',JSON.stringify({slowMode:'off'})));
  await page.goto(server.resolvedUrls.local[0]+'?seed=3&mode=classic');
  await page.locator('#btn-start').click();
  // 先经过游戏原生物理步进，固定输入以便反复核对三次险情，之后仅用界面操作。
  const result = await page.evaluate(async () => {
    const {pilot} = await import('/tests/support/pilot.ts');
    const api = window.__M0_DEBUG__;
    api.reset80();
    for (let i=0; i<6000; i++) {
      const state = api.getSimulation();
      if (state.incidents.length === 3 && state.incident.outcome !== 'active') break;
      api.advanceForTest(1/60,pilot(state));
    }
    document.querySelector('#btn-pause').click();
    document.querySelector('#btn-end').click();
    return api.getSnapshot().result;
  });
  assert.deepEqual(result.incidents.map(i=>i.type),['suddenBrake','cutIn','fallingCargo']);
  assert.deepEqual(result.incidents.map(i=>i.outcome),['avoided','avoided','collision']);
  const snap = async name => {
    await page.waitForTimeout(410);
    await page.screenshot({path:reportDir+'/sequence-'+name+'.png'});
  };
  const click = id => page.locator('#'+id).click();
  await snap('report');
  await click('btn-timeline');
  assert.equal(await page.locator('.event-card').count(),3);
  await snap('timeline');
  await page.locator('.event-card').last().locator('button').first().click();
  await click('btn-replay-play');
  const state = () => page.evaluate(() => window.__M0_DEBUG__.getSimulation());
  const c = result.incident;
  for (const [seconds,tag] of [[c.start+0.5,'cargo'],[c.contact,'contact'],[c.start-0.6,'truck']]) {
    await page.evaluate(time => {
      const s = window.__M0_DEBUG__.getSnapshot();
      const range = document.getElementById('replay-seek');
      range.focus();
      range.valueAsNumber = (time - s.replayStart) / s.replayDuration;
      range.dispatchEvent(new Event('input'));
    },seconds+0.012);
    const r = await state();
    assert.equal(!!r.cargo,tag!=='truck');
    assert.equal(r.damagePct>0,tag==='contact');
    assert.equal(r.traffic.find(car=>car.id===c.targetId).loaded,tag==='truck');
    await snap(tag);
    if (tag==='cargo') {
      await page.keyboard.press('c');
      await snap('cab');
      assert.equal(await page.evaluate(()=>window.__M0_DEBUG__.getSnapshot().cameraMode),'cockpit');
      assert.equal((await state()).simTime,r.simTime);
      await page.keyboard.press('c');
    }
  }
  await click('btn-replay-exit');
  const practice = [];
  for (let i=0; i<3; i++) {
    await click('btn-timeline');
    await page.locator('.event-card').nth(i).locator('button').last().click();
    await page.keyboard.down('s');
    const active = await state();
    assert(active.practice);
    assert.equal(active.incident.targetId,result.incidents[i].targetId);
    assert.equal(active.incident.type,result.incidents[i].type);
    await page.locator('#practice-result').waitFor({timeout:18000});
    await page.keyboard.up('s');
    const end = await state();
    assert.equal(end.result.incident.outcome,'avoided');
    practice.push({id:active.incident.id,outcome:end.result.incident.outcome,damage:end.result.damagePct});
    if (i===2) await snap('comparison');
    await click('btn-practice-exit');
    assert.deepEqual((await state()).result,result);
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('cd_records_v1')).recent.length),1);
  }
  await click('btn-restart');
  const fresh = await state();
  assert.deepEqual([fresh.damagePct,fresh.incidents.length,fresh.snapshotCount,fresh.practice,fresh.pose.braking],[0,0,0,false,false]);
  assert.deepEqual(errors,[]);
  const report = {seed:3,score:result.score,grade:result.grade,components:result.components,
    incidents:result.incidents,practice,errors};
  await writeFile(reportDir+'/sequence.json',JSON.stringify(report,null,2)+'\n');
  console.log('A/B/C, cargo seeking and all three retries passed',report.score,practice);
} finally {await browser?.close();await server.close();}
