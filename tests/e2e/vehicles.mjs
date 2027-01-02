import { strict as assert } from 'node:assert';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { createServer } from 'vite';

// 使用正式的选车、输入、物理、回放和存档流程。仅在长直道测试时将前车移到相邻车道。
const output = 'output/qa';
await mkdir(output, { recursive: true });
const server = await createServer({ server: { host: '127.0.0.1', port: 5276, strictPort: false, hmr: false } });
await server.listen();
let browser;
try {
  browser = await chromium.launch({ channel: process.env.BROWSER || 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, hasTouch: true });
  page.setDefaultTimeout(45_000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
  await page.addInitScript(() => {
    if (!localStorage.getItem('cd_assists_v1')) localStorage.setItem('cd_assists_v1', '{"slowMode":"off"}');
    // 旁路读取 Web Audio 自动化目标值，按 AudioParam 身份匹配，新增警笛等声道不影响断言。
    const schedule = AudioParam.prototype.setTargetAtTime;
    window.gainTargets = new WeakMap();
    AudioParam.prototype.setTargetAtTime = function (...args) {
      window.gainTargets.set(this, args[0]);
      return schedule.apply(this,args);
    };
  });
  const click = sel => page.locator(sel).click();
  const visible = sel => page.locator(sel).waitFor();
  const text = sel => page.locator(sel).innerText();
  const shot = async name => {
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await page.screenshot({ path: output + '/vehicle-' + name + '.jpg', quality: 93 });
  };
  const start = async id => {
    await click('[data-vehicle="' + id + '"]');
    await click('#btn-start');
    await visible('#btn-pause');
    assert.equal(await page.evaluate(() => window.__M0_DEBUG__.getSimulation().vehicle),id);
  };
  const end = async () => { await click('#btn-pause'); await click('#btn-end'); };
  const home = async () => { await click('#btn-result-home'); await visible('#btn-start'); };
  const rank = async name => {
    await visible('#result-scored');
    assert.equal(await text('#result-arcade-rank span'), name);
    if (await page.locator('#result-details').isHidden()) await click('#btn-result-details');
    await visible('#result-persona-note');
    assert.doesNotMatch(await text('#result-persona-note'), /\{|\}|undefined|persona[A-Z]/);
  };
  const straight = seconds => page.evaluate(async seconds => {
    const { getForwardLaneCenterX } = await import('/src/core/world/HighwayConfig.ts');
    const api = window.__M0_DEBUG__;
    for (let i = 0; i < seconds * 60; i++) {
      const state = api.getSimulation();
      for (const car of state.traffic) {
        if (car.direction !== 1 || car.kind === 'police') continue;
        car.x = car.prevX = getForwardLaneCenterX(2);
        car.lane = 2;
        car.cooldown = 300;
      }
      api.advanceForTest(1 / 60, { throttle:1, brake:0, steer:0 });
    }
    return api.getSimulation().pose.speedKmh;
  }, seconds);

  await page.goto(server.resolvedUrls.local[0] + '?seed=7&mode=arcade');
  await visible('#btn-start');
  assert.equal(await page.locator('[data-vehicle]').count(), 5);
  assert.equal(await text('[data-vehicle=sedan-v1] > span:first-of-type'), '轩逸经典');
  await click('[data-vehicle=sedan-v1]');
  await page.reload();
  await visible('[data-vehicle=sedan-v1][aria-pressed=true]');
  assert.match(await text('#vehicle-info'), /180/);
  assert.ok(await page.evaluate(() => window.__M0_DEBUG__.getSnapshot().glbLoaded));
  await start('sedan-v1');
  assert.ok(await straight(3) > 85);
  await shot('sedan-v1');
  for (const view of ['cockpit', 'chase']) {
    await click('#btn-view');
    await page.waitForFunction(mode => window.__M0_DEBUG__.getSnapshot().cameraMode === mode, view);
  }
  const sedanSpeed = await straight(17);
  assert.ok(sedanSpeed > 179 && sedanSpeed <= 180.01, String(sedanSpeed));
  await end();
  await visible('#result-scored');
  await shot('sedan-v1-result');
  await home();
  await start('macaron');
  await shot('macaron');
  const miniSpeed = await straight(14);
  assert.ok(miniSpeed > 179 && miniSpeed <= 180.01, String(miniSpeed));
  await end();
  await home();
  await click('[data-vehicle=su7]');
  await page.reload();
  await visible('[data-vehicle=su7][aria-pressed=true]');
  await page.evaluate(async () => {
    const { AudioEngine } = await import('/src/platform/audio/AudioEngine.ts');
    const unlock = AudioEngine.prototype.unlock;
    AudioEngine.prototype.unlock = function () {
      unlock.call(this);
      window.gains = () => ({
        bgm: window.gainTargets.get(this.bgm.master.gain),
        motor: this.motor.map(voice => window.gainTargets.get(voice.gain.gain)),
      });
    };
  });
  await shot('home-su7');
  await start('su7');
  await page.waitForFunction(() => window.gains?.().bgm === .5 && window.gains().motor[0] > 0);
  const musicVolume = () => page.evaluate(() => window.gains().bgm);
  const gains = await page.evaluate(() => window.gains());
  assert.ok(gains.motor[0] > .03 && gains.motor[0] < .05);
  assert.ok(Math.abs(gains.motor[1] * 2 - gains.motor[0]) < .00001);
  const speed = await straight(20);
  assert.ok(speed > 319.5 && speed < 320.01, String(speed));
  await shot('su7');
  await end();
  await rank('小米起飞申请');
  assert.match(await text('#result-persona-note'), /320/);
  assert.equal(await musicVolume(), .2);
  await shot('su7-result');
  await home();
  await click('#btn-bgm');
  assert.equal(await musicVolume(), 0);
  await click('#btn-bgm');
  console.log('SU7', speed, 'km/h, motor', gains.motor[0], 'BGM', gains.bgm, 'ducked 0.2 / off 0');

  await start('v800');
  await straight(4);
  await page.evaluate(() => { window.__M0_DEBUG__.advanceForTest(0.6, { throttle: 0, brake: 1, steer: 0 }); });
  await visible('#driving-alert');
  assert.match(await text('#driving-alert'), /刹车/);
  await straight(12);
  assert.ok(await page.evaluate(() => window.__M0_DEBUG__.getSimulation().pose.brakeFailed));
  await shot('v800');
  await end();
  await rank('尊贵摇摇车');
  await shot('v800-result');
  await click('#btn-restart');
  await visible('#btn-pause');
  assert.ok(!await page.evaluate(() => window.__M0_DEBUG__.getSimulation().pose.brakeFailed));
  await end();
  await home();
  console.log('V800 brake failure, sway, recovery on restart');

  await click('#btn-garage');
  await click('[data-car="sedan-v1"]');
  await click('[data-paint="police"]');
  await click('#garage-drive');
  await visible('#btn-pause');
  assert.equal(await page.evaluate(() => window.__M0_DEBUG__.getSimulation().vehicle),'police');
  await page.evaluate(() => {
    const api = window.__M0_DEBUG__;
    const s = api.getSimulation();
    const patrol = s.traffic.find(c => c.kind === 'police');
    if (patrol.lane !== 3) throw new Error('Patrol left the shoulder');
    patrol.x = patrol.prevX = s.pose.position.x;
    patrol.s = patrol.prevS = s.originOffsetZ - s.pose.position.z + 4.7;
    patrol.cruise = patrol.speed = 1;
    api.advanceForTest(.4, { throttle:1, brake:0, steer:0 });
    api.advanceForTest(4.6, { throttle:0, brake:0, steer:0 });
  });
  await rank('自己人啊');
  assert.match(await text('#result-reason'), /警车/);
  await shot('police-result');
  await home();
  console.log('Patrol launch arrested police run');

  await click('#btn-garage');
  await click('[data-paint="original"]');
  await click('#garage-apply');
  await start('sedan-v1');
  await page.keyboard.down('s');
  const backing = await page.evaluate(async () => {
    const api = window.__M0_DEBUG__;
    const { getForwardLaneCenterX } = await import('/src/core/world/HighwayConfig.ts');
    const brake = { throttle:0, brake:1, steer:0 };
    // 先等刹停挂 R，险情调度停止准备加塞车后，再让出中间车道。
    api.advanceForTest(4, brake);
    if (!api.getSimulation().pose.reversing) throw new Error('Did not enter reverse');
    for (const car of api.getSimulation().traffic) {
      if (car.direction !== 1 || car.lane === 3) continue;
      car.lane = 0;
      car.x = car.prevX = getForwardLaneCenterX(0);
      car.cooldown = 300;
    }
    api.advanceForTest(224, brake);
    const { wrongWayMeters, pose, damagePct, result } = api.getSimulation();
    return { wrongWayMeters, x: pose.position.x, reverse: pose.reversing, damagePct, reason: result?.reason };
  });
  assert.ok(backing.wrongWayMeters > 1800 && backing.wrongWayMeters < 2000, JSON.stringify(backing));
  await visible('#reverse-gear');
  await visible('#driving-alert');
  assert.match(await text('#driving-alert'), /逆行.*\d+\s*米/);
  await shot('reverse');
  await page.evaluate(() => window.__M0_DEBUG__.advanceForTest(22,{ throttle:0, brake:1, steer:0 }));
  await page.keyboard.up('s');
  await rank('倒车入狱');
  assert.equal(await text('#result-highlight'), '2.00 km');
  assert.match(await text('#result-avg-speed'), /3[01] km\/h/);
  assert.match(await text('#result-reason'), /逆行/);
  await shot('reverse-result');
  await click('#btn-replay');
  await visible('#btn-replay-exit');
  await visible('#replay-speed');
  assert.match(await text('#replay-speed'), /^R \d+ km\/h$/);
  await shot('reverse-replay');
  await click('#btn-replay-exit');
  await click('#result-overlay [data-language]');
  await rank('Reverse Record');
  await home();
  assert.equal(await text('[data-vehicle=sedan-v1] > span:first-of-type'), 'Sylphy Classic');
  await click('#home [data-panel=records]');
  const history = await text('#records-list');
  for (const name of ['Reverse Record', 'Shift Change', 'Massage Included', 'Cleared for Takeoff']) {
    assert.ok(history.includes(name), history);
  }
  await shot('history');
  assert.deepEqual(errors, []);
  console.log('Reverse HUD, 2 km arrest, replay and localized history passed');
} finally {
  await browser?.close();
  await server.close();
}
