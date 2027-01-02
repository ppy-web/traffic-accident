import { strict as assert } from 'node:assert';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { preview } from 'vite';

const directory = 'output/qa';
const portrait = {width:390,height:844};
const landscape = {width:844,height:390};
const channel = process.env.BROWSER || 'chrome';
const tasks = process.argv.slice(2);
const reports = [];
await mkdir(directory,{recursive:true});
const server = await preview({base:'/highway-judge/',preview:{host:'127.0.0.1',port:5271,strictPort:false}});
const origin = server.resolvedUrls.local[0];
const url = origin + '?seed=1&scenario=A&mode=classic';
let browser;
try {
  browser = await chromium.launch({channel, headless:true});
  for (const name of tasks.length ? tasks : ['desktop','portrait','landscape','recovery']) {
    const mobile = ['portrait','landscape'].includes(name);
    const viewport = mobile ? (name === 'portrait' ? portrait : landscape) : {width:1366,height:768};
    const context = await browser.newContext({ viewport, isMobile:mobile,hasTouch:mobile,deviceScaleFactor:mobile ? 2 : 1,
      serviceWorkers:'block' });
    const page = await context.newPage();
    page.setDefaultTimeout(45000);
    // 旁路分析实际 Web Audio 输出，测试不改动主声道、音量或播放时间。
    await page.addInitScript(() => {
      const createCompressor = AudioContext.prototype.createDynamicsCompressor;
      const createOsc = AudioContext.prototype.createOscillator;
      const createNoise = AudioContext.prototype.createBufferSource;
      const audio = window.audioCheck = { oscillators:0, uiPulses:0, buffers:0, peak:0, musicLoops:0, loopSeconds:0 };
      AudioContext.prototype.createOscillator = function() {
        audio.oscillators++;
        // 回放界面的正常点击、返回短音仍会响。按 AudioEngine.feedback 的扫频曲线
        // 单独计数，保留对碰撞等驾驶声音重复触发的检查。
        const osc = createOsc.call(this);
        const freq = osc.frequency;
        const set = freq.setValueAtTime.bind(freq);
        const ramp = freq.exponentialRampToValueAtTime.bind(freq);
        let startHz, startTime, counted = false;
        freq.setValueAtTime = (hz, t) => {
          startHz = hz;
          startTime = t;
          return set(hz,t);
        };
        freq.exponentialRampToValueAtTime = (hz, t) => {
          if (!counted && (startHz===490 || startHz===880) && hz===260 && Math.abs(t-startTime-.058)<.0001) {
            audio.uiPulses++;
            counted = true;
          }
          return ramp(hz,t);
        };
        return osc;
      };
      AudioContext.prototype.createBufferSource = function() {
        audio.buffers++;
        const node = createNoise.call(this);
        const start = node.start;
        node.start = function(...args) {
          if (node.loop && node.buffer?.duration > 30) {
            audio.musicLoops++;
            audio.loopSeconds = node.buffer.duration;
          }
          return start.apply(this, args);
        };
        return node;
      };
      AudioContext.prototype.createDynamicsCompressor = function() {
        const c = createCompressor.call(this);
        const analyzer = this.createAnalyser();
        c.connect(analyzer);
        const samples = new Float32Array(analyzer.fftSize);
        setInterval(() => {
          analyzer.getFloatTimeDomainData(samples);
          for (const s of samples) audio.peak = Math.max(audio.peak,Math.abs(s));
        },100);
        return c;
      };
    });
    const offsite = [], errors = [], resources = new Set();
    let localeResponse = name === 'recovery' ? 'missing' : 'normal';
    await context.route('**/*',route => {
      const u = new URL(route.request().url());
      if (!['https:','http:'].includes(u.protocol)) return route.continue();
      if (u.origin !== new URL(origin).origin) {
        offsite.push(u.href);
        return route.abort();
      }
      if (!u.pathname.startsWith(new URL(origin).pathname)) errors.push('Wrong base path: '+u.pathname);
      resources.add('/'+u.pathname.slice(new URL(origin).pathname.length));
      if (u.pathname.endsWith('/en.json')) {
        if (localeResponse === 'missing') return route.abort();
        if (localeResponse === 'incomplete') return route.fulfill({ status:200, json:{} });
      }
      if (name === 'recovery' && (u.pathname.endsWith('.glb') || u.pathname.endsWith('.webp'))) {
        return route.abort();
      }
      return route.continue();
    });
    page.on('pageerror',e => errors.push(e.message));
    page.on('console',m => {
      if (m.type() === 'error' && (name !== 'recovery' || /WebGL|shader/i.test(m.text()))) {
        errors.push(m.text().slice(0,300));
      }
    });
    const el = selector => page.locator(selector);
    const click = selector => mobile ? el(selector).tap() : el(selector).click();
    const value = selector => el(selector).innerText();
    const see = selector => el(selector).waitFor({state:'visible'});
    const hidden = selector => el(selector).waitFor({state:'hidden'});
    const screenshot = async key => {
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      await page.screenshot({path:directory + '/' + name + '-' + key + '.png'});
    };
    const records = () => page.evaluate(() => JSON.parse(localStorage.getItem('cd_records_v1') || '{"recent":[]}'));
    const assertLayout = async selectors => {
      const bounds = await page.evaluate(list => list.map(s => {
        const box = document.querySelector(s).getBoundingClientRect();
        return {s,x:box.x,y:box.y,w:box.width,h:box.height,r:box.right,b:box.bottom,vw:innerWidth,vh:innerHeight};
      }),selectors);
      for (const b of bounds) {
        assert(b.x >= -1 && b.y >= -1 && b.r <= b.vw+1 && b.b <= b.vh+1 && b.h>1 && b.w>1,JSON.stringify(b));
        for (const c of bounds) {
          if (b!==c) assert(Math.min(b.r,c.r)-Math.max(b.x,c.x)<1 || Math.min(b.b,c.b)-Math.max(b.y,c.y)<1,
            'overlap: '+JSON.stringify([b,c]));
        }
      }
    };
    const input = await context.newCDPSession(page);
    const touch = async (type,...ids) => {
      const touchPoints = await Promise.all(ids.map(async (s,id) => {
        const b = await el(s).boundingBox();
        assert(b,s);
        return {x:b.x+b.width/2,y:b.y+b.height/2,id:id+1};
      }));
      await input.send('Input.dispatchTouchEvent',{type,touchPoints});
    };
    const controls = ['#touch-left','#touch-right','#touch-gas','#touch-brake'];
    const mirrors = ['#mirror-left','#mirror-right','#mirror-center'];
    const report = { name, channel, version:browser.version(), viewport, emulatedTouch:mobile };
    const started = Date.now();
    try {
      console.log('Opening',name);
      if (name === 'recovery') await page.addInitScript(() => {
        if (localStorage.getItem('cd_locale_v1') !== 'en') localStorage.setItem('cd_locale_v1','en');
      });
      await page.goto(name === 'recovery' ? url + '&perf=1' : url);
      if (name === 'recovery') {
        await see('#btn-retry-load');
        assert.match(await value('#error-body'),/language files/);
        await screenshot('error');
        localeResponse='incomplete';
        await Promise.all([
          page.waitForResponse(r => r.url().endsWith('/en.json') && r.status() === 200),
          click('#btn-retry-load'),
        ]);
        await see('#btn-retry-load');
        assert.match(await value('#error-body'),/language files/);
        assert.equal(await value('#btn-retry-load'),'Retry');
        localeResponse='normal';
        await page.addInitScript(() => {
          Object.defineProperty(Storage.prototype,'setItem',{value:() => { throw Error('quota exceeded'); }});
        });
        await click('#btn-retry-load');
        await see('#btn-start');
        await see('#perf-overlay');
        assert.match(await value('#perf-overlay button'), /Measure 60 s/);
        await click('#perf-overlay button');
        await page.waitForFunction(() => document.querySelector('#perf-overlay button').textContent.includes('Stop'));
        await page.waitForTimeout(350);
        await click('#perf-overlay button');
        assert.match(await value('#perf-overlay button'), /Copy report/);
        assert.match(await value('#perf-overlay'), /s · [\d.]+ FPS · P95 [\d.]+ ms/);
        await click('#btn-lang');
        assert.match(await value('#perf-overlay button'), /复制/);
        await click('#btn-lang');
        report.perfSample = await value('#perf-overlay > div');
        await click('#home [data-panel=records]');
        await see('#records-warn');
        await click('#btn-close');
        await click('#btn-start');
        await see('#fallback-banner.visible');
        await page.keyboard.down('w');
        await see('#hazard-warning');
        await page.keyboard.up('w');
        await page.keyboard.press('Space');
        await see('#slowmo-state');
        await click('#btn-pause');
        await click('#btn-end');
        await see('#result-scored');
        await click('#btn-result-home');
        await click('#home [data-panel=records]');
        await see('#records-warn');
        await see('#records-content');
        assert.equal(await el('#records-list > *').count(),1);
        report.recovery = 'missing and incomplete locale retry, failed GLBs and textures, denied writes, auto slow motion, interrupted drive, in-memory record';
      } else {
        await see('#btn-start');
        report.loadMs=await page.evaluate(()=>Math.round(performance.now()));
        assert.deepEqual(await page.evaluate(()=>[typeof window.__M0_DEBUG__,typeof window.prepareDrive]),['undefined','undefined']);
        assert.match((await el('#home h1').textContent()),/高速判官\s+Highway Judge/);
        await click('#btn-lang');
        assert.match(await value('#btn-start'),/Start driving/i);
        await screenshot('home');
        await click('#home [data-panel=settings]');
        assert.equal(await el('#setting-warning').isChecked(),true);
        assert.equal(await el('#setting-distance').isChecked(),false);
        assert.equal(await el('#setting-lane').isChecked(),false);
        assert.equal(await el('#setting-slowmo').inputValue(),'manual');
        for (const s of ['#setting-warning','#setting-distance','#setting-lane']) await click(s);
        await el('#setting-slowmo').selectOption('manual');
        await click('#btn-close');
        await click('#btn-start');
        await see('#hud-speed-box');
        assert.equal(await value('#hud-damage-val'),'0%');
        report.takeoverKmh=Number(await value('#hud-speed-val'));
        assert(report.takeoverKmh>70 && report.takeoverKmh<=80);
        await see('#distance-hint');
        if (mobile) {
          await assertLayout([...controls,...mirrors,'#hud-speed-box','#btn-view','#btn-pause']);
          await click('#touch-slowmo');
          await see('#slowmo-state');
          await touch('touchStart','#touch-left','#touch-brake');
          await see('#touch-left.is-pressed');
          await see('#touch-brake.is-pressed');
          await touch('touchMove','#touch-right','#touch-brake');
          await see('#touch-right.is-pressed');
          await see('#touch-brake.is-pressed');
          await hidden('#touch-left.is-pressed');
          await touch('touchEnd');
          await hidden('#touch-brake.is-pressed');
          await click('#btn-view');
          await see('#hud-speed-box.is-hidden');
          const before = parseFloat(await value('#hud-dist-val'));
          await page.setViewportSize(name==='portrait' ? landscape : portrait);
          await assertLayout([...controls,...mirrors,'#btn-view','#btn-pause']);
          assert(parseFloat(await value('#hud-dist-val'))>=before);
          await screenshot('rotated');
          await page.setViewportSize(viewport);
          await click('#btn-pause');
          await click('#pause-overlay [data-panel=settings]');
        } else {
          await page.keyboard.press('Space');
          await see('#slowmo-state');
          await page.keyboard.press('c');
          await see('#hud-speed-box.is-hidden');
          await assertLayout(mirrors);
          await page.keyboard.press('Escape');
        }
        await see('#pause-overlay');
        const distance=await value('#trip-km');
        await click('#settings [data-language]');
        assert.equal(await el('html').getAttribute('lang'),'zh-CN');
        assert.equal(await value('#trip-km'),distance);
        assert.equal(await el('#setting-warning').isChecked(),false);
        for (const s of ['#setting-warning','#setting-distance','#setting-lane']) await click(s);
        await el('#setting-slowmo').selectOption('off');
        if (mobile) await click('#btn-close');
        await screenshot('pause');
        await click('#btn-end');
        await see('#result-unscored');
        await see('#showroom');
        for (const s of ['#result-scored','#result-details','#btn-replay','#btn-timeline']) await hidden(s);
        await click('#btn-result-details');
        await see('#result-unscored-note');
        await page.keyboard.press('Escape');
        await hidden('#result-details');
        assert.equal((await records()).recent.length,0);
        await click('#btn-restart');
        await see('#hud-speed-box');
        if (mobile) await touch('touchStart','#touch-gas');
        else await page.keyboard.down('w');
        await see('#hazard-warning');
        assert.match(await value('#hazard-warning'),/紧急制动/);
        await hidden('#slowmo-state');
        await screenshot('hazard');
        await see('#highlight');
        if (mobile) {
          await touch('touchEnd');
          // 横屏下“跳过”与先前的油门位置重合。松开油门不应合成一次点击。
          await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
          assert(await el('#btn-skip').isVisible(), 'releasing throttle skipped the crash highlight');
        } else await page.keyboard.up('w');
        const highlightStart = Date.now();
        await screenshot('highlight');
        if (mobile) await click('#btn-skip');
        await see('#result-scored');
        report.highlightMs = Date.now() - highlightStart;
        report.skipped = mobile;
        const original = await records();
        report.audio=await page.evaluate(()=>window.audioCheck);
        assert(report.audio.peak>0.001 && report.audio.buffers>=8 && report.audio.oscillators>=7);
        assert.equal(report.audio.musicLoops,1);
        // 当前 redline.mp3 的时长见 public/licenses/ASSETS.md，解码器会裁掉 MP3 填充。
        assert(Math.abs(report.audio.loopSeconds - 132.74) < 0.08, String(report.audio.loopSeconds));
        assert(resources.has('/assets/audio/redline.mp3'));
        assert(resources.has('/assets/audio/crash.mp3'));
        assert.equal(original.recent.length,1);
        assert.equal(original.recent[0].damagePct,100);
        assert.equal(await el('#result-components > *').count(),5);
        await assertLayout(['#result-scored','#btn-result-details','#btn-result-home','#btn-restart','#btn-replay','#btn-timeline']);
        await hidden('#result-details');
        await click('#btn-result-details');
        await see('#result-components');
        await click('#btn-result-details');
        await hidden('#result-components');
        await screenshot('result');
        const score = await value('#result-score');
        await click('#result-overlay [data-language]');
        assert.equal(await value('#result-score'),score);
        await click('#btn-timeline');
        await el('#timeline-events button').first().waitFor();
        await screenshot('timeline');
        await click('#btn-close-timeline');
        await click('#btn-replay');
        await click('#btn-replay-play');
        await el('#replay-rate').selectOption('0.25');
        assert((await el('#replay-markers button').count())>=2);
        await el('#replay-markers button').first().click();
        await page.waitForFunction(()=>document.querySelector('#replay-damage').textContent==='0%');
        const replayTime = await value('#replay-time');
        await click('#btn-replay-view');
        await click('#replay-bar [data-language]');
        await page.waitForTimeout(420); // 等待两机位 0.3 s 插值完成
        assert.equal(await value('#replay-time'),replayTime);
        await assertLayout(['#btn-replay-exit','#replay-seek','#btn-replay-play','#replay-rate','#btn-replay-view',...mirrors]);
        await screenshot('replay');
        const seeks = [];
        for (const fraction of [1,0.15,0.65,0,1]) {
          const box = await el('#replay-seek').boundingBox();
          const x = box.x + 1 + fraction * (box.width-2);
          const from = Date.now();
          await page.mouse.click(x,box.y+box.height/2);
          await page.waitForFunction(p => Math.abs(document.querySelector('#replay-seek').valueAsNumber-p)<0.04,fraction);
          await page.waitForFunction(d => document.querySelector('#replay-damage').textContent===d,fraction===1 ? '100%' : '0%');
          seeks.push(Date.now()-from);
        }
        report.seekMs=seeks;
        await click('#btn-replay-exit');
        const replayAudio = await page.evaluate(()=>window.audioCheck);
        assert.equal(replayAudio.oscillators-replayAudio.uiPulses, report.audio.oscillators-report.audio.uiPulses);
        assert.equal(await value('#result-score'),score);
        await click('#btn-timeline');
        await el('#timeline-events button').last().click();
        await see('#practice-badge');
        if (mobile) await touch('touchStart','#touch-brake');
        else await page.keyboard.down('s');
        await see('#practice-result');
        if (mobile) await touch('touchEnd');
        else await page.keyboard.up('s');
        const comparison = await value('#practice-comparison');
        assert.match(comparison,/100%/);
        assert.match(comparison,/(?:^|[^\d])0%/);
        await screenshot('retry');
        await click('#btn-practice-exit');
        assert.equal(await value('#result-score'),score);
        assert.deepEqual(await records(),original);
        await click('#btn-result-home');
        if (!mobile) await page.reload();
        await see('#btn-start');
        await click('#btn-lang');
        await click('#home [data-panel=records]');
        await see('#records-content');
        assert.equal(await el('#records-list > *').count(),1);
        assert.match(await value('#records-list'),/Sudden braking/i);
        await screenshot('history');
        await click('#btn-close');
        assert.deepEqual(await records(),original);
        assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('cd_assists_v1')).slowMode),'off');
        const model = mobile ? 'player-sedan-mobile' : 'player-sedan-draco';
        assert(resources.has('/assets/models/'+model+'.glb'));
        assert(!resources.has('/assets/models/traffic-sedan.glb'));
        assert([...resources].some(path=>path.endsWith('.wasm')));
        assert(resources.has('/locales/zh-CN.json') && resources.has('/locales/en.json'));
      }
      for (const texture of ['day-sky','embankment','roadside-trees-2']) {
        assert(!resources.has('/assets/textures/'+texture+'.webp'),texture);
      }
      for (const texture of ['country-light','roadside-trees','asphalt','asphalt-normal']) {
        assert(resources.has('/assets/textures/'+texture+'.webp'),texture);
      }
      assert.deepEqual(offsite,[]);
      assert.deepEqual(errors,[]);
      Object.assign(report,{ elapsedMs:Date.now()-started, offsite, errors, resourceCount:resources.size });
      reports.push(report);
      console.log('Passed',report);
      await writeFile(directory+'/acceptance-'+channel+'.json',JSON.stringify(reports,null,2)+'\n');
    } catch (err) {
      console.error('Last state',await page.locator('body').innerText().then(s=>s.slice(-600)),errors.slice(0,3));
      await page.screenshot({path:directory+'/'+name+'-failure.png'}).catch(()=>{});
      throw err;
    } finally { await context.close(); }
  }
} finally { await browser?.close(); await server.close(); }
