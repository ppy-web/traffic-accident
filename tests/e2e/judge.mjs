import { strict as assert } from 'node:assert';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { createServer } from 'vite';

// 仅此开发服务器提供可控的模拟时钟。渲染、输入采样、物理、计分和重试走正式代码。
const fixture = {
  name: 'judge-test-clock',
  enforce: 'pre',
  transform(code, id) {
    if (!id.replaceAll('\\', '/').endsWith('/src/main.ts')) return;
    return code.replace('viewer.start();', `
      window.judgeSession = session;
      const update = session.update.bind(session);
      session.update = (_dt, throttle) => update(0, throttle);
      viewer.start();
    `);
  },
};
const output = 'output/qa';
await mkdir(output, { recursive: true });
const server = await createServer({
  plugins: [fixture], cacheDir: 'node_modules/.vite-judge',
  server: { host: '127.0.0.1', port: 5279, strictPort: false, hmr: false },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ channel: process.env.BROWSER || 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, hasTouch: true });
  page.setDefaultTimeout(60_000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
  await page.addInitScript(() => localStorage.setItem('cd_assists_v1', JSON.stringify({ slowMode: 'off', bgm: false })));
  await page.goto(server.resolvedUrls.local[0] + '?seed=42&scenario=D');
  const click = sel => page.locator(sel).click();
  const visible = sel => page.locator(sel).waitFor();
  const shot = async name => {
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await page.screenshot({ path: output + '/judge-' + name + '.jpg', quality: 94 });
  };
  const state = () => page.evaluate(() => window.__M0_DEBUG__.getSimulation());
  const step = frames => page.evaluate(n => {
    window.__M0_DEBUG__.advanceForTest(n / 60, { throttle: 1, brake: 0, steer: 0 });
  }, frames);
  const shoot = async (touch = false) => {
    if (touch) await page.locator('#touch-item').tap();
    else await page.keyboard.press('f');
    await page.waitForFunction(() => window.judgeSession.current.combat.pendingUse);
    await step(2);
  };

  await click('#btn-start');
  await visible('#btn-pause');
  await page.evaluate(async () => {
    const { getForwardLaneCenterX } = await import('/src/core/world/HighwayConfig.ts');
    const sim = window.judgeSession.current;
    sim.resetDrive(180, 42);
    sim.distanceMeters = 1895;
    // 跳过已经驶过的补给里程，避免测试瞬移将前两只箱子挤在车尾。
    sim.combat.items.restore({ ...sim.combat.items.save(), nextDistance: 2500 });
    const s = sim.getReadonlyState();
    const x = s.pose.position.x;
    const suspect = s.traffic.find(c => c.direction > 0 && c.kind === 'sedan');
    for (const car of s.traffic) {
      if (car.direction < 0 || car === suspect || car.kind === 'police' || car.rogue) continue;
      if (car.s > 0) car.s = car.prevS = 380 + car.id * 12;
    }
    Object.assign(suspect, { lane: 1, s: 78, prevS: 78, x, prevX: x, speed: 18 });
    // 两次拾取发生在通缉之前。第三个箱子留在旁车道，方便目测道具渲染。
    s.combat.boxes.push(
      { id: -1, x, s: 1, kind: 'missile' }, { id: -2, x, s: 5, kind: 'frog' },
      { id: -3, x: getForwardLaneCenterX(0), s: 25, kind: 'emp' },
    );
  });
  await step(9);
  const start = await state();
  assert.deepEqual(start.combat.slots, [{ kind: 'missile', count: 10 }, { kind: 'frog', count: 10 }, null]);
  assert.equal(start.combat.pursuit.hp, 100);
  assert.deepEqual(start.combat.lock, { targetId: start.combat.pursuit.targetId });
  await visible('#pursuit-notice');
  assert.match(await page.locator('#pursuit-notice').innerText(), /通缉/);
  await page.keyboard.press('q');
  await visible('#item-slot-1[aria-pressed=true]');
  await page.keyboard.press('q');
  await visible('#item-slot-2[aria-pressed=true]');
  await page.locator('#item-slot-0').tap();
  await visible('#item-slot-0[aria-pressed=true]');
  await shot('pursuit');
  await shoot();
  assert.equal((await state()).combat.slots[0].count, 9);
  await page.keyboard.press('q');
  await visible('#item-slot-1[aria-pressed=true]');
  await page.setViewportSize({ width: 844, height: 390 });
  assert.match(await page.locator('#touch-item').innerText(), /奶蛙/);
  await shoot(true);
  const fired = await state();
  assert.deepEqual(fired.combat.slots, [{ kind: 'missile', count: 9 }, { kind: 'frog', count: 9 }, null]);
  assert.deepEqual(fired.combat.projectiles.map(p => p.kind), ['missile', 'frog']);
  await shot('frog');
  await step(52);
  assert.equal((await state()).combat.pursuit.hp, 20);
  await step(140);
  await visible('#capture-banner');
  assert.match(await page.locator('#capture-banner').innerText(), /逮捕成功/);
  const caught = await state();
  const pursuit = caught.combat.pursuit;
  assert.equal(pursuit.status, 'capture');
  assert.ok(caught.lastExplosion?.explosive);
  assert.equal(caught.arcade.captureCount, 1);
  await shot('capture');
  await click('#capture-banner');
  await page.setViewportSize({ width: 1366, height: 768 });
  await click('#btn-pause');
  await click('#btn-end');
  const result = (await state()).result;
  if (result.severeImpact) await click('#btn-skip');
  await visible('#result-scored');
  assert.equal(result.captureCount, 1);
  assert.ok(result.judgeScore > 2000);
  await click('#btn-replay');
  await click('#btn-replay-play');
  await page.locator('#replay-markers button').first().waitFor();
  assert.equal(await page.locator('#replay-markers button').count(), 3);
  const seek = time => page.evaluate(t => {
    const s = window.__M0_DEBUG__.getSnapshot();
    const range = document.getElementById('replay-seek');
    range.valueAsNumber = (t - s.replayStart) / s.replayDuration;
    range.dispatchEvent(new Event('input'));
  }, time);
  await seek(fired.simTime);
  assert.deepEqual((await state()).combat.projectiles.map(p => p.kind), ['missile', 'frog']);
  await seek(pursuit.firstHit + 0.04);
  assert.equal((await state()).combat.pursuit.hp, 65);
  await click('#btn-replay-exit');
  await click('#btn-timeline');
  await page.locator('.event-card').first().locator('button').last().click();
  const retry = await state();
  assert.ok(retry.practice);
  assert.deepEqual(retry.combat.slots, [{ kind: 'missile', count: 10 }, { kind: 'frog', count: 10 }, null]);
  assert.equal(retry.combat.pursuit.hp, 100);
  await step(Math.round((start.simTime - retry.simTime) * 60));
  await shoot();
  await page.keyboard.press('q');
  await shoot();
  await step(192);
  await visible('#practice-result');
  assert.deepEqual((await state()).combat.pursuit, pursuit);
  await click('#btn-practice-exit');
  assert.deepEqual((await state()).result, result);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('cd_records_v1')).recent.length), 1);
  assert.deepEqual(errors, []);
  console.log('Judge: pickups, keyboard, touch, missile + frog + ram, capture, replay and retry passed', result.judgeScore);
} finally {
  await browser?.close();
  await server.close();
}
