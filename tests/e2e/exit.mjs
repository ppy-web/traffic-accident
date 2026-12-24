import { strict as assert } from 'node:assert';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { createServer } from 'vite';

// 只在出发前用开发快照定位至指定里程。变道、分流、驶出和高光均走实际操作流程。
const output = 'output/qa';
await mkdir(output, { recursive: true });
const server = await createServer({ server: { host: '127.0.0.1', port: 5261, strictPort: false, hmr: false } });
await server.listen();
let browser;
try {
  browser = await chromium.launch({ channel: process.env.BROWSER || 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.setDefaultTimeout(45000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
  const shot = name => page.screenshot({ path: output + '/exit-' + name + '.jpg', quality: 90 });
  const startAt = d => page.evaluate(meters => {
    const api = window.__M0_DEBUG__;
    api.reset80();
    api.captureSnapshot('before-exit').distanceMeters = meters;
    if (!api.restoreSnapshot('before-exit')) throw new Error('Cannot restore exit approach');
    // 驶过定位瞬间补发的道具，截图时保持驾驶视野。
    api.advanceForTest(1.2, { throttle: .47, brake: 0, steer: 0 });
  }, d);
  const driveTo = d => page.evaluate(async meters => {
    const api = window.__M0_DEBUG__;
    const { getForwardLaneCenterX } = await import('/src/core/world/HighwayConfig.ts');
    const { rampCenterX, RAMP_APPROACH, RAMP_SLOPE } = await import('/src/core/world/StageTimeline.ts');
    const shoulder = getForwardLaneCenterX(3);
    const approachSlope = (rampCenterX(0) - shoulder) / RAMP_APPROACH;
    for (let i = 0; i < 850; i++) {
      const { pose, distanceMeters, result } = api.getSimulation();
      if (distanceMeters >= meters || result) return { distanceMeters, reason: result?.reason };
      const offset = distanceMeters - 10000;
      const goal = offset < 0 ? shoulder + approachSlope * Math.max(0, offset + RAMP_APPROACH) : rampCenterX(offset);
      const slope = offset < -RAMP_APPROACH ? 0 : offset < 0 ? approachSlope : RAMP_SLOPE;
      const steer = .24 * (goal - pose.position.x) - .29 * (pose.linearVelocity.x - slope * pose.forwardSpeedMs);
      api.advanceForTest(1 / 60, { throttle: .47, brake: 0, steer: Math.max(-1, Math.min(1, steer)) });
    }
    throw new Error('Failed to reach exit');
  }, d);

  await page.goto(server.resolvedUrls.local[0] + '?seed=21');
  await page.locator('#btn-start').click();
  await startAt(29999);
  const notice = page.locator('#ramp-notice');
  await notice.filter({ hasText: '进入无尽' }).waitFor();
  assert.equal(await page.evaluate(() => window.__M0_DEBUG__.getSimulation().result), null);
  await shot('endless');
  await startAt(9420);
  await notice.filter({ hasText: '右侧出口' }).waitFor();
  await shot('500m');
  await startAt(9810);
  const approach = await driveTo(9952);
  assert.equal(approach.reason, undefined);
  await page.waitForFunction(() => window.__M0_DEBUG__.getSnapshot().distanceKm >= 9.95);
  await shot('approach');
  const finish = await driveTo(10100);
  assert.equal(finish.reason, 'exit');
  assert.ok(finish.distanceMeters >= 10080 && finish.distanceMeters < 10082);
  await page.locator('.crash-badge').filter({ hasText: '驶出匝道' }).waitFor();
  await shot('highlight');
  await page.locator('#btn-skip').click();
  await page.locator('#result-scored').waitFor();
  assert.match(await page.locator('#result-reason').innerText(), /10 km/);
  const result = await page.evaluate(() => window.__M0_DEBUG__.getSnapshot().result);
  assert.equal(result.stageReached, 1);
  assert.equal(result.exitedAt, 10);
  assert.equal(result.stageMultiplier, 1);
  await shot('result');
  assert.deepEqual(errors, []);
  console.log('Exit and endless passed', finish);
} finally {
  await browser?.close();
  await server.close();
}
