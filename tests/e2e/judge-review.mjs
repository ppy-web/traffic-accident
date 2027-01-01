import { strict as assert } from 'node:assert';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { sizes } from '../support/layout.mjs';

// 使用真实结算组件和中英词表，直接注入 30 km 的终局输入，避免每个视口都跑完一局。
const server = await createServer({ server: { host: '127.0.0.1', port: 5280, strictPort: false, hmr: false } });
await server.listen();
let browser;
try {
  browser = await chromium.launch({ channel: process.env.BROWSER || 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/src/main.ts', route => route.fulfill({
    contentType: 'text/javascript',
    body: ['tokens', 'screens', 'hud', 'review'].map(name => 'import "./ui/styles/' + name + '.css"').join('\n'),
  }));
  await page.goto(server.resolvedUrls.local[0]);
  const animation = await page.evaluate(async () => {
    const { UIStore } = await import('/src/app/UIStore.ts');
    const { I18n } = await import('/src/platform/i18n/I18n.ts');
    const { RecordsStore } = await import('/src/platform/storage/RecordsStore.ts');
    const { ReviewScreens } = await import('/src/ui/ReviewScreens.ts');
    const { scoreSession } = await import('/src/core/scoring/ScoringEngine.ts');
    const { checkLayout } = await import('/tests/support/layout.mjs');
    const { iconMarkup } = await import('/src/ui/icons.ts');
    const i18n = new I18n();
    await i18n.loadAll();
    i18n.applyToDom();
    document.querySelectorAll('#result-overlay [data-icon], #timeline [data-icon]').forEach(el => {
      el.innerHTML = iconMarkup(el.dataset.icon);
    });
    const summary = new ReviewScreens(i18n, { retryIncident: id => { window.retried = id; } });
    const store = new UIStore();
    const db = new RecordsStore();
    const result = scoreSession({
      vehicle: 'su7', distanceMeters: 30080, reason: 'exit', damage: { front: 0, left: 0, rear: 0, right: 0 },
      damagePct: 0, impacts: [], gameMode: 'arcade', replayAvailable: true,
      arcadeStats: {
        funScore: 654321, validHitCount: 24, captureCount: 3, rogueClearedCount: 12,
        highSpeedSec: 90, nearMissCount: 15, maxCombo: 5, topSpeedKmh: 320,
      },
      incidents: [{
        type: 'pursuit', id: 'wanted', bounty: 2, targetId: 12, start: 50, end: 78, firstVisible: 50,
        firstInput: 53.5, contact: null, outcome: 'avoided', pursuitOutcome: 'capture', speedKmh: 270,
        damageAtStart: 0, damageDelta: 0,
      }],
    });
    db.finish('judge', result, 'official');
    document.querySelectorAll('.overlay-screen').forEach(el => { el.hidden = true; });
    store.patch({ loading: false, home: false, records: db.snapshot, result });
    store.subscribe(s => summary.render(s));
    window.reviewLayout = async lang => {
      i18n.setLocale(lang);
      store.patch({});
      return checkLayout('result');
    };
    const active = document.querySelector('#result-confetti').childElementCount;
    document.querySelector('#btn-skip-celebration').click();
    const value = document.querySelector('#result-fun-score').textContent;
    store.patch({ reducedMotion: true, result: { ...result } });
    const reduced = document.querySelector('#result-confetti').childElementCount;
    return { active, value, reduced };
  });
  assert.ok(animation.active > 0);
  assert.equal(animation.value, '1,308,642');
  assert.equal(animation.reduced, 0);
  assert.equal(await page.locator('#result-arcade-rank b').textContent(), 'S');
  assert.match(await page.locator('#result-badges').textContent(), /新纪录.*积分.*阶段.*逮捕/);
  assert.match(await page.locator('#records-list').textContent(), /30 km.*第 3 阶段.*逮捕 3/);
  await page.locator('#btn-timeline').click();
  assert.match(await page.locator('.event-track').textContent(), /通缉发布.*首次命中.*爆炸.*逮捕成功/);
  await page.locator('.event-card footer button:last-child').click();
  assert.equal(await page.evaluate(() => window.retried), 'wanted');
  for (const details of [false, true]) {
    if (details) await page.locator('#btn-result-details').click();
    assert.equal(await page.locator('#btn-result-details').getAttribute('aria-expanded'), String(details));
    assert.equal(await page.locator('#result-details').isVisible(),details);
    assert.equal(await page.locator('#driving-components .score-row:visible').count(), details ? 5 : 0);
    for (const [width,height] of [[480,320],...sizes]) {
      await page.setViewportSize({ width,height });
      for (const lang of ['zh-CN', 'en']) {
        const layout = await page.evaluate(language => window.reviewLayout(language), lang);
        assert.deepEqual(layout.issues, [], JSON.stringify(layout));
      }
    }
  }
  await page.locator('#result-sheet').evaluate(el => { el.scrollTop = el.scrollHeight; });
  await page.locator('#btn-result-details').click();
  assert.ok(await page.locator('#result-details').isHidden());
  assert.equal(await page.locator('#result-fun-score').textContent(),'1,308,642');
  const pad = await page.evaluate(async () => {
    const { GamepadUiNavigator } = await import('/src/platform/input/GamepadUiNavigator.ts');
    const { emptyNav } = await import('/src/platform/input/GamepadSupport.ts');
    let homes = 0;
    const navigator = new GamepadUiNavigator({ backHome: () => { homes++; }, suppressHeld: () => {}, feedback: () => {} });
    const send = event => navigator.update({ ...emptyNav(), anyActivity: true, ...event }, true, .06);
    const sheet = document.getElementById('result-sheet');
    const details = document.getElementById('result-details');
    send({ nextTab: true });
    send({ rightStickY: 1 });
    const opened = !details.hidden && sheet.scrollTop > 0;
    send({ back: true });
    const closed = details.hidden && !homes && sheet.scrollTop === 0;
    send({ back: true });
    return { opened, closed, homes };
  });
  assert.deepEqual(pad, { opened: true, closed: true, homes: 1 });
  assert.deepEqual(errors, []);
  console.log('Judge report, gamepad, record badges, pursuit timeline, reduced motion and 40 layouts passed');
} finally {
  await browser?.close();
  await server.close();
}
