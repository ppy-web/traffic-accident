// 视口检查只依赖页面 DOM，浏览器自动化和交互调试共用同一组断言。
export const sizes = [[320,568],[360,640],[375,667],[390,844],[568,320],[667,375],[844,390],[768,1024],[1024,768]];
const mirrors = ['#mirror-left','#mirror-center','#mirror-right'];
const items = ['#item-slot-0','#item-slot-1','#item-slot-2','#touch-item'];
const screens = {
  home: ['#btn-bgm','#btn-item-sfx','#btn-lang','#home h1','#btn-start','#btn-daily','#home [data-panel=settings]','#home [data-panel=controls]','#home [data-panel=records]'],
  settings: ['#menu-title','#settings [data-language]','#setting-warning','#setting-distance','#setting-lane','#setting-bgm','#setting-item-sfx','#setting-slowmo','#btn-close'],
  controls: ['#menu-title','.menu-heading [data-language]','#controls','#btn-close'],
  drive: [...mirrors,...items,'#btn-view','#btn-horn','#btn-pause','#btn-recover','#hud-speed-box','.hud-dist-box','.hud-damage-box',
    '#touch-left','#touch-right','#touch-gas','#touch-brake'],
  assists: [...mirrors,...items,'#btn-view','#btn-horn','#btn-pause','#btn-recover','#hud-speed-box','.hud-dist-box','.hud-damage-box',
    '#touch-left','#touch-right','#touch-gas','#touch-brake','#hazard-warning','#touch-slowmo','#slowmo-state','#distance-hint'],
  pause: ['#btn-resume','#btn-end','#btn-home','#pause-overlay [data-panel=controls]'],
  result: ['.result-header','#result-panel','.result-car','#btn-restart','#btn-result-home','#btn-timeline','#btn-replay'],
  timeline: ['#timeline-title','#btn-close-timeline','#timeline [data-language]','#timeline-events'],
  replay: [...mirrors,...items.slice(0,3),'.replay-stats','#btn-replay-exit','#replay-seek','#btn-replay-play',
    '#replay-time','#replay-rate','#btn-replay-view','#replay-bar [data-language]'],
  comparison: ['#practice-comparison','#btn-practice-exit','#btn-practice-again','#practice-result [data-language]'],
  records: ['#menu-title','.menu-heading [data-language]','#records','#btn-close'],
};

// 右侧加塞的英文预警最长。用实际调度与手动慢动作，同时显示三条提示。
export function showAssists() {
  const api = window.__M0_DEBUG__;
  const s = api.getSimulation();
  if (s.incident?.type !== 'cutIn' || s.incident.outcome !== 'active' || s.simTime - s.incident.start > 0.8) {
    api.setForcedScenario('cutIn');
    api.reset80();
    api.advanceForTest(22, { throttle:0.5, brake:0, steer:0 }, true);
  }
  document.getElementById('touch-slowmo').click();
}

export async function checkLayout(screen) {
  if (screen === 'assists') showAssists();
  await document.fonts.ready;
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const issues = [];
  const lang = document.documentElement.lang;
  const bounds = screens[screen].map(s => [s,document.querySelector(s).getBoundingClientRect()]);
  for (const [index,[name, a]] of bounds.entries()) {
    if (a.width < 1 || a.height < 1 || a.left < -1 || a.top < -1 ||
      a.right > innerWidth + 1 || a.bottom > innerHeight + 1) issues.push(name+' out of bounds');
    for (const [other,b] of bounds.slice(index+1)) {
      if (Math.min(a.right,b.right) - Math.max(a.left,b.left) > 1 &&
        Math.min(a.bottom,b.bottom) - Math.max(a.top,b.top) > 1) issues.push(name+' overlaps '+other);
    }
  }
  const elements = 'button, .score-row, #result-sheet, .result-header, .result-footer, .report-header, .result-stats, .player-controls, ' +
    '#timeline-events, .event-card, .comparison, .menu-card, #menu section, .setting-row, .hud-bottom-row, .touch-controls, #result-overlay';
  for (const el of document.querySelectorAll(elements)) {
    if (el.getBoundingClientRect().width > 0 && el.scrollWidth > el.clientWidth + 2)
      issues.push((el.id || el.className)+' overflows by '+(el.scrollWidth-el.clientWidth));
  }
  let scroll = 0;
  if (screen === 'result') {
    // 展车铺满视口，只有明细正文可以滚动。底部操作和收起按钮须始终可点。
    const overlay = document.getElementById('result-overlay');
    const slot = document.getElementById('showroom').getBoundingClientRect();
    if (slot.x || slot.y || slot.width !== innerWidth || slot.height !== innerHeight) issues.push('garage is not full screen');
    if (overlay.scrollHeight > innerHeight + 1) issues.push('result needs page scrolling');
    const expanded = !document.getElementById('result-details').hidden;
    const sheet = document.getElementById('result-sheet');
    const button = document.getElementById('btn-result-details');
    if (button.getAttribute('aria-expanded') !== String(expanded)) issues.push('details state');
    if (expanded) scroll = sheet.scrollHeight - sheet.clientHeight;
    const metrics = document.querySelector('.result-metrics').getBoundingClientRect();
    const toggle = button.getBoundingClientRect();
    if (!expanded && metrics.bottom > toggle.top + 1 && metrics.right > toggle.left + 1) issues.push('details overlaps metrics');
    for (const el of overlay.querySelectorAll('button:not([hidden])')) {
      const b = el.getBoundingClientRect();
      if (!b.width || b.x < -1 || b.y < -1 || b.right > innerWidth+1 || b.bottom > innerHeight+1 ||
          !el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))) issues.push(el.id+' not reachable');
    }
  }
  if (screen === 'controls' || screen === 'settings') {
    const section = document.getElementById(screen);
    if (section.scrollHeight > section.clientHeight + 1) issues.push(screen + ' needs scrolling');
  }
  for (const label of document.querySelectorAll('[data-language] [data-i18n="langSwitch"]')) {
    const range = document.createRange();
    range.selectNodeContents(label);
    if (new Set([...range.getClientRects()].map(rect => Math.round(rect.top))).size > 1)
      issues.push('language button wraps');
  }
  return { screen, width:innerWidth, height:innerHeight, lang, issues, scroll };
}
