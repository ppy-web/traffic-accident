import { strict as assert } from 'node:assert';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { createServer } from 'vite';

// 仅固定模拟步进，允许浏览器时钟、渲染、实际点击和本机存储正常运转。
const fixture = {
  name: 'daily-test-clock',
  enforce: 'pre',
  transform(code, id) {
    if (!id.replaceAll('\\', '/').endsWith('/src/main.ts')) return;
    return code.replace('viewer.start();', `
      const update = session.update.bind(session);
      session.update = (_dt, throttle, horn) => update(0, throttle, horn);
      viewer.start();
    `);
  },
};
const out = 'output/qa';
await mkdir(out, { recursive: true });
const server = await createServer({
  plugins: [fixture], cacheDir: 'node_modules/.vite-daily',
  server: { host: '127.0.0.1', port: 5291, strictPort: false, hmr: false },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ channel: process.env.BROWSER || 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, timezoneId: 'Asia/Shanghai', hasTouch: true });
  page.setDefaultTimeout(45_000);
  const errors = [];
  page.on('pageerror', e => { errors.push(e.message); console.error(e.message); });
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
  const click = selector => page.locator(selector).click();
  const visible = selector => page.locator(selector).waitFor();
  const shot = name => page.screenshot({ path: out + '/v21-daily-' + name + '.jpg', quality: 93 });
  const get = key => page.evaluate(k => localStorage.getItem(k), key);
  const today = () => page.evaluate(() => window.__M0_DEBUG__.getSnapshot().daily);
  const begin = async id => {
    await click(id);
    await visible('#btn-pause');
    return page.evaluate(() => {
      const api = window.__M0_DEBUG__;
      const s = api.getSimulation();
      return { seed: api.getSeed(), traffic: s.traffic, distance: s.distanceMeters, speed: s.pose.speedKmh,
        vehicle: s.vehicle, time: s.simTime, mission: s.combat?.mission };
    });
  };
  const end = async () => {
    await click('#btn-pause');
    await click('#btn-end');
    // 此测试停住模拟时钟，发生重撞时通过正常入口跳过慢镜头。
    if (await page.locator('#btn-skip').isVisible()) await click('#btn-skip');
    await visible('#btn-restart');
  };
  const check = async screen => {
    const result = await page.evaluate(async screen => (await import('/tests/support/layout.mjs')).checkLayout(screen), screen);
    assert.deepEqual(result.issues, [], JSON.stringify(result));
  };
  await page.clock.setFixedTime(new Date('2026-12-27T23:59:45+08:00'));
  await page.addInitScript(() => {
    localStorage.setItem('cd_assists_v1', JSON.stringify({ bgm: false, slowMode: 'off' }));
  });
  await page.goto(server.resolvedUrls.local[0] + '?seed=17&scenario=L&mode=arcade', { waitUntil: 'commit' });
  await page.locator('#btn-start').waitFor({ timeout: 120_000 });
  const records = await get('cd_records_v1');
  await click('[data-vehicle=su7]');
  await click('#btn-daily');
  assert.equal(await page.locator('[data-vehicle]:disabled').count(), 6);
  assert.equal((await today()).attempts, 0);
  assert.equal(await get('cd_daily_v1'), null);
  await click('#btn-item-sfx');
  assert.equal(JSON.parse(await get('cd_assists_v1')).vehicle, 'su7');
  await check('home');
  await shot('home');
  await click('#btn-lang');
  for (const [width, height] of [[320, 568], [568, 320]]) {
    await page.setViewportSize({ width, height });
    await check('home');
    await shot('home-' + width);
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  await click('#btn-lang');
  const first = await begin('#btn-start');
  assert.equal(first.seed, 20261227);
  assert.equal(first.vehicle, 'sedan-v1');
  assert.equal(first.time, 0);
  assert.equal(first.distance, 0);
  assert.ok(Math.abs(first.speed - 80) < .1);
  assert.equal((await today()).attempts, 1);
  await page.evaluate(() => {
    const api = window.__M0_DEBUG__;
    api.advanceForTest(22, { throttle: .55, brake: 0, steer: 0 }, true);
    if (!api.getSimulation().incident) throw Error('Daily scenario did not start');
    api.advanceForTest(6, { throttle: 1, brake: 0, steer: 0 });
  });
  await end();
  await visible('#daily-result');
  await shot('result');
  await check('result');
  const score = await page.evaluate(() => window.__M0_DEBUG__.getSnapshot().result.judgeScore);
  assert.ok(score > 0);
  assert.equal((await today()).bestScore, score);
  await click('#btn-replay');
  await click('#btn-replay-exit');
  await click('#btn-timeline');
  await click('.event-card button:last-child');
  await click('#btn-pause');
  await click('#btn-end');
  await click('#btn-practice-exit');
  assert.equal((await today()).attempts, 1);
  assert.equal((await today()).bestScore, score);
  assert.deepEqual(await begin('#btn-restart'), first);
  assert.equal((await today()).attempts, 2);
  await page.clock.setFixedTime(new Date('2026-12-28T00:00:01+08:00'));
  await end();
  assert.equal((await today()).bestScore, score);
  assert.equal((await today()).day, '20261227');
  const next = await begin('#btn-restart');
  assert.equal(next.seed, 20261228);
  assert.equal(next.vehicle, 'minivan');
  assert.equal((await today()).attempts, 1);
  await end();
  await click('#btn-result-home');
  await visible('#btn-start');
  const days = JSON.parse(await get('cd_daily_v1')).days;
  assert.deepEqual(days, [
    { day: '20261228', attempts: 1, bestScore: 0 },
    { day: '20261227', attempts: 2, bestScore: score },
  ]);
  assert.equal(await get('cd_records_v1'), records);
  await page.clock.setFixedTime(new Date('2026-12-29T00:00:01+08:00'));
  await visible('[data-vehicle=police][aria-pressed=true]');
  assert.equal((await today()).attempts, 0);
  await click('#btn-daily');
  await visible('[data-vehicle=su7][aria-pressed=true]');
  assert.equal(await page.locator('[data-vehicle]:disabled').count(), 0);
  assert.equal((await begin('#btn-start')).seed, 17);
  assert.deepEqual(errors, []);
  console.log('Daily challenge passed', days);
} finally {
  await browser?.close();
  await server.close();
}
