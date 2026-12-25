/// <reference path="./.dy/dy.d.ts" />

import { createFeed } from './scenes/feed.js';
import { createView } from './view.js';

const ready = dy.deferFeedReady();
if (typeof dy.setPreferredFramesPerSecond === 'function') dy.setPreferredFramesPerSecond(60);

const canvas = document.getElementById('game');
const view = createView(canvas);

// Feed 与 Detail 共享的轻量跨场景状态（同时缓存已加载的模型/贴图避免重复下载）
const sharedState = {
  vehicle: 'sedan-v1',
  maps: null,
  playerGlb: null,
  locale: 'zh-CN',
  bgm: true,
  warning: true,
  distanceHint: false,
  laneAssist: false,
  slowMode: 'manual',
};

let snapshot = dy.getSafeArea();

let wanted = 'feed';
let active = null;
let activeName = '';
let detail = null;
let detailRequest = null;
let loadFailed = false;
let loadProgress = 0;
let readySent = false;
let paused = false;
let disposed = false;
let last = performance.now();
let simClock = 0;
let frameId = null;
let slowFrames = 0;
let detailPreloaded = false;

const feed = createFeed(sharedState, view);

function drawLoadingScreen() {
  const ctx = view.hudCtx;
  const s = view.safe;
  const w = 720;
  const h = 1560;
  ctx.clearRect(0, 0, w, h);
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#102030');
  grad.addColorStop(1, '#09121b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  const cx = w / 2;
  const cy = Math.max(s.top + 320, h * 0.44);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `italic 900 72px ${view.fontFamily}`;
  ctx.fillStyle = '#f6fbff';
  ctx.fillText('临界车距', cx, cy - 86);
  ctx.font = `italic 800 24px ${view.fontFamily}`;
  ctx.fillStyle = '#f5d94e';
  ctx.fillText('CRITICAL DISTANCE', cx, cy - 26);

  ctx.font = `600 28px ${view.fontFamily}`;
  ctx.fillStyle = '#dce8f2';
  const msg = loadFailed
    ? '驾驶舱加载失败 · 轻点屏幕重试'
    : `正在准备高速公路 · ${Math.round(loadProgress * 100)}%`;
  ctx.fillText(msg, cx, cy + 44);

  const bw = 420;
  const bh = 16;
  ctx.fillStyle = 'rgba(246, 251, 255, 0.16)';
  ctx.fillRect(cx - bw / 2, cy + 92, bw, bh);
  ctx.fillStyle = loadFailed ? '#ff6256' : '#f5d94e';
  ctx.fillRect(cx - bw / 2, cy + 92, bw * Math.max(0.08, Math.min(1, loadProgress)), bh);
  view.commitHud();
}

function loadDetailModule() {
  return import('./scenes/detail.js');
}

function prefetchDetailIfFeed() {
  if (detailPreloaded || paused || activeName !== 'feed' || wanted !== 'feed') return;
  detailPreloaded = true;
  loadDetailModule().catch(() => {
    detailPreloaded = false;
  });
}

function mount(scene, name) {
  if (active === scene && activeName === name) return;
  if (active) {
    active.cancel?.();
    active.unmount?.();
    if (active.group) view.scene.remove(active.group);
    if (active === detail && typeof dy !== 'undefined') {
      dy.disposePlatform?.({ sceneOnly: true });
    }
  }
  active = scene;
  activeName = name;
  if (scene.group) view.scene.add(scene.group);
  scene.layout?.();
  scene.mount?.();
}

function syncScene() {
  if (wanted === 'feed') {
    mount(feed, 'feed');
    return;
  }
  if (detail) {
    mount(detail, 'detail');
    return;
  }
  loadProgress = Math.max(loadProgress, 0.2);
  drawLoadingScreen();
  if (detailRequest || loadFailed) return;

  detailRequest = loadDetailModule()
    .then(async (mod) => {
      loadProgress = 0.55;
      drawLoadingScreen();
      return mod.createDetail(sharedState, view, (p) => {
        loadProgress = Math.max(loadProgress, 0.55 + p * 0.45);
        if (wanted === 'detail' && !detail) drawLoadingScreen();
      });
    })
    .then((scene) => {
      loadProgress = 1;
      detail = scene;
    })
    .catch((err) => {
      console.warn('[临界车距] 详情场景加载失败', err && err.message ? err.message : String(err));
      loadFailed = wanted === 'detail';
      if (loadFailed) drawLoadingScreen();
    })
    .finally(() => {
      detailRequest = null;
      if (wanted === 'detail' && detail) syncScene();
    });
}

function applyLayout() {
  view.resize(snapshot);
  active?.cancel?.();
  active?.layout?.();
  if (wanted === 'detail' && !detail) drawLoadingScreen();
}

for (const type of ['click', 'pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
  canvas.addEventListener(type, (event) => {
    const pt = view.pointerToHud(event);
    if (wanted === 'detail' && !detail && loadFailed && (type === 'click' || type === 'pointerup')) {
      loadFailed = false;
      loadProgress = 0.1;
      syncScene();
      return;
    }
    if (!active || activeName !== wanted) return;
    active.input?.(type, pt, event);
  });
}

function scheduleFrame() {
  if (!paused && !disposed && frameId === null) {
    frameId = requestAnimationFrame(frame);
  }
}

function frame(now) {
  frameId = null;
  if (paused || disposed) return;
  const rawDt = Math.max(0, (now - last) / 1000);
  last = now;
  const dt = Math.min(0.05, rawDt);
  simClock += dt;

  // 若持续明显掉帧（> 42ms 连续 45 帧），单向温和降 DPR 至最低 1.0，不震荡
  if (rawDt > 0.042 && rawDt < 0.25) {
    slowFrames++;
    if (slowFrames >= 45) {
      slowFrames = 0;
      view.lowerDprIfSlow();
    }
  } else {
    slowFrames = Math.max(0, slowFrames - 1);
  }

  try {
    active?.update?.(simClock, dt);
    view.render(active?.renderExtra ? (w, h) => active.renderExtra(w, h) : undefined);
  } catch (err) {
    console.error('[临界车距] 主循环异常（已自动兜底续帧）', err && err.message ? err.message : String(err));
  }

  if (!readySent && active && activeName === wanted) {
    readySent = true;
    ready();
    setTimeout(() => {
      prefetchDetailIfFeed();
    }, 120);
  }
  scheduleFrame();
}

function handleLifecycle(state) {
  const wasPaused = paused;
  paused = !state.visible;
  const next = state.scene === 'detail' ? 'detail' : 'feed';
  const sceneChanged = next !== wanted;
  if (sceneChanged) {
    wanted = next;
    loadFailed = false;
    loadProgress = 0;
  }
  if (paused) {
    active?.cancel?.();
    active?.pause?.();
    if (frameId !== null) {
      cancelAnimationFrame(frameId);
      frameId = null;
    }
    return;
  }
  if (wasPaused) last = performance.now();
  if (sceneChanged || activeName !== wanted) {
    applyLayout();
    syncScene();
  } else if (wasPaused) {
    active?.resume?.();
  }
  if (readySent && state.type === 'show') {
    setTimeout(prefetchDetailIfFeed, 80);
  }
  scheduleFrame();
}

dy.onLifecycleChange(handleLifecycle);
dy.onSafeAreaChange((next) => {
  snapshot = next;
  applyLayout();
});

window.addEventListener('resize', () => {
  snapshot = dy.getSafeArea();
  applyLayout();
});

// 监听 WebGL 上下文丢失与恢复，避免黑屏
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  if (frameId !== null) {
    cancelAnimationFrame(frameId);
    frameId = null;
  }
});
canvas.addEventListener('webglcontextrestored', () => {
  if (!paused && !disposed) {
    last = performance.now();
    active?.layout?.();
    scheduleFrame();
  }
});

// 后台切页只暂停不销毁；真正离开页面时（非 bfcache）才释放资源
function dispose() {
  if (disposed) return;
  disposed = true;
  if (frameId !== null) {
    cancelAnimationFrame(frameId);
    frameId = null;
  }
  paused = true;
  active?.cancel?.();
  active?.unmount?.();
  if (detail) {
    if (detail.group) view.scene.remove(detail.group);
    detail.dispose?.();
    detail = null;
  }
  if (feed.group) view.scene.remove(feed.group);
  feed.dispose?.();
  view.dispose();
  if (typeof dy !== 'undefined') dy.disposePlatform?.({ sceneOnly: false });
}

window.addEventListener('pagehide', (event) => {
  if (event && event.persisted) return;
  dispose();
});
window.addEventListener('pageshow', () => {
  if (disposed) return;
  paused = false;
  last = performance.now();
  active?.resume?.();
  scheduleFrame();
});

window.__gameApp = {
  get scene() { return activeName; },
  get vehicle() { return sharedState.vehicle; },
  get ready() { return readySent; },
  get detailState() { return detail?.getDebugState?.() ?? null; },
  dispose,
};
