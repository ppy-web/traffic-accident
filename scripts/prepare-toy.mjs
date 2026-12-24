import { strict as assert } from 'node:assert';
import { readFile, stat, writeFile } from 'node:fs/promises';

// Toy 使用虚构车型名称；车辆性能和玩法与原版一致。
const overrides = {
  'zh-CN': {
    vehicleSu7: '疾风 GT',
    vehicleV800: '挑战 MPV',
    challengeTip: '挑战 MPV 超过 {sway} km/h 时车身摇摆。可松油门滑行，触屏可同时操作方向和踏板。',
    personaLiftoffTitle: '起飞申请',
    personaRiceFlourTitle: '修理厂常客',
    personaRiceFlourNote: '这把疾风 GT 跑到过 {speed} km/h。车损拉满以后，修理厂给你准备了一整套零件。',
    personaThreadNeedleTitle: '高速穿针',
    personaThreadNeedleNote: '疾风 GT 贴车穿过 {near} 次。你把车流当针眼，后视镜当游标卡尺。',
    personaEcoSu7Note: '开着极速 {cap} 的疾风 GT，最高才跑了 {speed}。这期视频测续航，零百留到下期。',
  },
  en: {
    vehicleSu7: 'Gale GT',
    vehicleV800: 'Challenge MPV',
    challengeTip: 'The Challenge MPV sways above {sway} km/h. Lift off to coast. On touchscreens, steer and press a pedal together.',
    personaRiceFlourNote: 'The Gale GT hit {speed} km/h and came back in pieces. The shop has a full set of parts ready.',
    personaThreadNeedleNote: 'You squeezed the Gale GT past traffic {near} times. Those mirrors are practically precision calipers.',
    personaEcoSu7Note: 'Your Gale GT tops out at {cap}. You stopped at {speed} km/h. Today is the range test, launch control comes next week.',
  },
};

for (const [locale, changes] of Object.entries(overrides)) {
  const file = new URL(`../dist-toy/locales/${locale}.json`, import.meta.url);
  const dictionary = JSON.parse(await readFile(file, 'utf8'));
  for (const [key, value] of Object.entries(changes)) {
    assert(Object.hasOwn(dictionary, key), `Missing locale key: ${locale}.${key}`);
    dictionary[key] = value;
  }
  await writeFile(file, JSON.stringify(dictionary, null, 2) + '\n');
}

const dist = new URL('../dist-toy/', import.meta.url);
const manifestFile = new URL('assets/manifest.json', dist);
const manifest = JSON.parse(await readFile(manifestFile, 'utf8'));
for (const locale of Object.keys(overrides)) {
  const entry = manifest.assets.find(asset => asset.path === `./locales/${locale}.json`);
  assert(entry, `Missing locale manifest entry: ${locale}`);
  entry.bytes = (await stat(new URL(entry.path, dist))).size;
}
await writeFile(manifestFile, JSON.stringify(manifest, null, 2) + '\n');

// Toy 可能过滤非网页文件，因此把完整许可同时放进可访问的 HTML 页面。
const escapeHtml = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const notices = ['ASSETS.md', 'three-MIT.txt', 'xviewer-MIT.txt', 'Apache-2.0.txt', 'CC-BY-4.0.txt', '../assets/fonts/OFL.txt'];
const sections = await Promise.all(notices.map(async name => {
  const text = await readFile(new URL(name, new URL('licenses/', dist)), 'utf8');
  return `<section><h2>${escapeHtml(name)}</h2><pre>${escapeHtml(text)}</pre></section>`;
}));
await writeFile(new URL('licenses/index.html', dist), `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>素材与许可 · 高速判官</title><style>body{max-width:880px;margin:auto;padding:24px;background:#10191f;color:#eef5f8;font:16px/1.6 system-ui,sans-serif}a{color:#f5d94e}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:14px/1.6 system-ui,sans-serif}section{border-top:1px solid #ffffff44}</style></head>
<body><a href="../index.html">← 返回游戏 / Back to game</a><h1>素材与许可 / Credits and licenses</h1>${sections.join('\n')}</body></html>\n`);

const index = new URL('index.html', dist);
let html = await readFile(index, 'utf8');
const credits = `<p id="traffic-rules"></p>
            <details id="toy-credits"><summary>素材与许可 / Credits</summary>
              <p>“Sport Sedan”, “Executive Sedan”, “Flatbed Truck” by Vinish Kapoor / vinish.dev (vinish.dev/free-3d-models/), CC BY 4.0 (creativecommons.org/licenses/by/4.0/). 本作对模型进行了修改、简化和压缩 / Modified and optimized for this game.</p>
              <p><a href="./licenses/index.html">完整素材与软件许可 / Full credits and licenses</a></p>
            </details>`;
assert(html.includes('<p id="traffic-rules"></p>'), 'Missing controls section for Toy credits');
html = html.replace('<p id="traffic-rules"></p>', credits);
await writeFile(index, html);

const readme = new URL('../dist-toy/README.txt', import.meta.url);
const text = (await readFile(readme, 'utf8'))
  .replaceAll('小米 SU7', '疾风 GT')
  .replaceAll('尊界 V800', '挑战 MPV')
  .replaceAll('SU7', 'Gale GT')
  .replaceAll('V800', 'Challenge MPV')
  .replace('第一次制动后刹车断裂', '超过 100 km/h 时持续制动超过 0.5 秒会断刹')
  .replace('braking disables brakes and reverse for the run', 'braking for over 0.5 seconds above 100 km/h disables brakes and reverse for the run');
await writeFile(readme, text);
