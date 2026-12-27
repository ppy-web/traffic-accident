import { build, preview } from 'vite';
import { chromium } from 'playwright';
import { strict as assert } from 'node:assert';
import { cpus, release, platform, totalmem } from 'node:os';
import { mkdir, writeFile } from 'node:fs/promises';

const seconds = Number(process.env.BENCH_SECONDS || 60);
const warmup = Number(process.env.BENCH_WARMUP || 12);
const outDir = 'output/benchmark';
const reportDir = 'output/qa';
const configs = {
  chrome: { channel: 'chrome', width: 1920, height: 1080 },
  rain: { channel: 'chrome', width: 1920, height: 1080 },
  'rain-mobile': { channel: 'chrome', width: 390, height: 844, mobile: true },
  edge: { channel: 'msedge', width: 1920, height: 1080 },
  portrait: { channel: 'chrome', width: 390, height: 844, mobile: true },
  landscape: { channel: 'chrome', width: 844, height: 390, mobile: true },
};
const cases = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(configs);
await mkdir(reportDir, {recursive:true});
await build({mode:'benchmark', logLevel:'error', build:{ outDir }});
const server = await preview({ build:{ outDir }, preview:{ host:'127.0.0.1', port: 5272, strictPort: false } });
const url = server.resolvedUrls.local[0];
try {
  for (const name of cases) {
    const { channel, width, height, mobile = false } = configs[name];
    const uncapped = process.env.BENCH_UNCAPPED === '1';
    const browser = await chromium.launch({channel, headless:true, args:uncapped ? ['--disable-frame-rate-limit','--disable-gpu-vsync'] : []});
    try {
      const page = await browser.newPage({ viewport:{width,height}, deviceScaleFactor:mobile ? 3 : 1, isMobile:mobile, hasTouch:mobile });
      page.setDefaultTimeout(45000);
      const errors = [];
      page.on('pageerror',err => errors.push(err.message));
      page.on('console',msg => { if (msg.type()==='error') errors.push(msg.text().slice(0,300)); });
      const idleFps = await page.evaluate(() => new Promise(resolve => {
        let start, frames=0;
        function frame(t) {
          start ??= t;
          if (t-start>=5000) return resolve(+(frames*1000/(t-start)).toFixed(2));
          frames++;
          requestAnimationFrame(frame);
        }
        requestAnimationFrame(frame);
      }));
      await page.goto(url + '?seed=5');
      await page.locator('#btn-start').waitFor();
      const boot = await page.evaluate(() => {
        const gl = document.querySelector('#canvas').getContext('webgl2');
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        return { bootMs: Math.round(performance.now()), gpu: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
          initialTier: window.readDrive().tier };
      });
      await page.locator('#btn-start').click();
      const rain = name.startsWith('rain');
      await page.evaluate(rain => window.prepareDrive(rain), rain);
      console.log(name, boot);
      const result = await page.evaluate(async ([seconds,warmup]) => {
        const start = performance.now();
        const times = [], phases = [], intervals = [];
        const tierMs = {Q3:0,Q2:0,Q1:0,Q0:0};
        let initial, last, prevTime = null, sampleStart = null, lastInterval = start, intervalFrames = 0, switches = 0;
        return await new Promise((resolve,reject) => {
          const frame = now => {
            const state = window.readDrive();
            const sec = (now - start)/1000 - warmup;
            if (state.ended || !state.models) return reject(new Error('incomplete drive ' + JSON.stringify(state)));
            if (state.tier !== phases.at(-1)?.tier || state.biome !== phases.at(-1)?.biome ||
                state.camera !== phases.at(-1)?.camera) phases.push({ sec: +sec.toFixed(2), ...state });
            if (sec >= 0) {
              initial ??= state;
              if (prevTime !== null) {
                times.push(now - prevTime);
                tierMs[last.tier] += now - prevTime;
                intervalFrames++;
              } else sampleStart = lastInterval = now;
              prevTime = now;
              last = state;
              if (sec >= (switches + 1) * seconds/3 && switches < 2) {
                for (const type of ['keydown','keyup']) window.dispatchEvent(new KeyboardEvent(type,{code:'KeyC'}));
                switches++;
              }
              if (now-lastInterval >= 5000) {
                intervals.push({ sec:+sec.toFixed(2), fps:+(intervalFrames*1000/(now-lastInterval)).toFixed(1), ...state });
                lastInterval=now;
                intervalFrames=0;
              }
            }
            if (times.length && now - sampleStart >= seconds*1000) {
              times.sort((a,b) => a-b);
              const ms = times.reduce((a,b)=>a+b,0);
              resolve({ warmup, initial, last, duration: +(ms/1000).toFixed(3), frames:times.length,
                fps:+(times.length * 1000/ms).toFixed(2), p95ms:+times[Math.ceil(times.length*0.95)-1].toFixed(2),
                tierSeconds:Object.fromEntries(Object.entries(tierMs).map(([t,v])=>[t,+(v/1000).toFixed(3)])),
                maxMs:+times.at(-1).toFixed(2), phases, intervals });
              return;
            }
            requestAnimationFrame(frame);
          };
          requestAnimationFrame(frame);
        });
      }, [seconds,warmup]);
      const report = { name, browser:channel + ' ' + browser.version(), headless:true, width, height, uncapped, idleFps,
        emulatedTouch:mobile, cpu:cpus()[0]?.model, memoryGiB:Math.round(totalmem()/2**30),
        system: platform() + ' ' + release(), ...boot, ...result, errors };
      await writeFile(reportDir + '/' + name + (uncapped ? '-uncapped' : '') + '.json',JSON.stringify(report,null,2)+'\n');
      console.log(name,result.fps,'FPS, P95',result.p95ms,'ms',result.phases.map(p=>[p.sec,p.tier,p.biome,p.camera]), result.last);
      assert.deepEqual(errors,[]);
      assert.equal(result.initial.traffic, rain ? 43 : 41);
      if (rain) assert(result.initial.distance >= 20400 && result.last.distance < 30000);
      if (seconds >= 60) {
        assert(result.duration >= seconds);
        assert(result.last.events > result.initial.events);
        assert(result.phases.some(p => p.sec > 0 && p.biome !== result.initial.biome));
      }
    } finally { await browser.close(); }
  }
} finally { await server.close(); }
