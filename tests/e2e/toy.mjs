import { strict as assert } from 'node:assert';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { preview } from 'vite';

const server = await preview({
  mode: 'toy', base: '/toy/critical-distance/',
  preview: { host: '127.0.0.1', port: 5272, strictPort: false },
});
const origin = server.resolvedUrls.local[0];
const sdkUrl = 'https://s1.hdslb.com/bfs/seed/toy/app/sdk/toy-sdk.js';
let browser;
try {
  browser = await chromium.launch({ channel: process.env.BROWSER || 'chrome', headless: true });
  for (const mobile of [false, true]) {
    const context = await browser.newContext({
      viewport: mobile ? { width: 390, height: 844 } : { width: 1200, height: 900 },
      isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1, serviceWorkers: 'block',
    });
    const page = await context.newPage();
    page.setDefaultTimeout(60000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => {
      if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`);
    });
    await context.route('**/*', route => {
      const url = route.request().url();
      if (url === sdkUrl) return route.fulfill({ status: 200, contentType: 'application/javascript', body: `
        window.toy = {
          isSupport: async () => ${mobile},
          onContainerChange(cb) {
            window.__testToyChange = cb;
            cb({ safeArea: { top: 64, right: 12, bottom: 20, left: 8 } });
            return () => {};
          }
        };
      ` });
      if (url.startsWith(origin)) return route.continue();
      errors.push(`Unexpected request: ${url}`);
      return route.abort();
    });
    await page.goto(origin, { waitUntil: 'domcontentloaded' });
    await page.locator('#btn-start').waitFor({ state: 'visible' });
    assert.equal(await page.locator('[data-vehicle="su7"]').innerText(), '疾风 GT');
    assert.equal(await page.locator('[data-vehicle="v800"]').innerText(), '挑战 MPV');
    if (mobile) {
      assert.equal(await page.evaluate(() => document.documentElement.style.getPropertyValue('--toy-safe-top')), '64px');
      const language = await page.locator('#btn-lang').boundingBox();
      assert(language && language.y >= 64, 'language control must avoid the Toy top safe area');
      await page.evaluate(() => window.__testToyChange({ safeArea: { top: 24, right: 18, bottom: 12, left: 6 } }));
      assert.equal(await page.evaluate(() => document.documentElement.style.getPropertyValue('--toy-safe-top')), '24px');
      await page.locator('#btn-start').tap();
      await page.locator('#touch-gas').waitFor({ state: 'visible' });
      await page.setViewportSize({ width: 844, height: 390 });
      await page.evaluate(() => window.__testToyChange({ safeArea: { top: 16, right: 24, bottom: 8, left: 24 } }));
      await page.locator('#touch-left').waitFor({ state: 'visible' });
    } else {
      await mkdir('output', { recursive: true });
      await page.screenshot({ path: 'output/critical-distance-toy-poster.jpg', type: 'jpeg', quality: 85 });
      await page.locator('#home [data-panel="controls"]').click();
      await page.locator('#toy-credits summary').click();
      assert.match(await page.locator('#toy-credits').innerText(), /Vinish Kapoor/);
      assert.equal(await page.locator('#toy-credits a').getAttribute('href'), './licenses/index.html');
      await page.locator('#btn-close').click();
      await page.locator('#btn-start').click();
      await page.locator('#btn-pause').waitFor({ state: 'visible' });
    }
    assert.deepEqual(errors, []);
    console.log(`Toy ${mobile ? 'mobile' : 'desktop'}: loaded under ${new URL(origin).pathname}, started and checked`);
    await context.close();
  }
} finally {
  await browser?.close();
  await new Promise(resolve => server.httpServer.close(resolve));
}
