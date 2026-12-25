import * as THREE from 'three';
import { HUD_H, HUD_W } from './hud-draw.js';

/**
 * 共享 WebGL 渲染视图与高清离屏 HUD 叠层（固定 720×1560，OrthographicCamera 满幅合成）。
 * 严禁对主画布调用 getContext('2d')，避免 h5.canvas-context-conflict。
 */
export function createView(canvas) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
    alpha: false,
    stencil: false,
  });

  // 移动端安全基线：DPR 封顶 1.25 降低填充率压力与发热
  const initialDpr = Math.min(window.devicePixelRatio || 1, 1.25);
  renderer.setPixelRatio(initialDpr);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.autoClear = true;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(58, 9 / 16, 0.15, 420);
  camera.layers.enable(3);

  // 独立离屏 HUD 画布（固定 720×1560 逻辑像素，避免动态改尺寸重建 CanvasTexture）
  const hudCanvas = document.createElement('canvas');
  hudCanvas.width = HUD_W;
  hudCanvas.height = HUD_H;
  const hudCtx = hudCanvas.getContext('2d');
  if (!hudCtx) throw new Error('无法创建 HUD 离屏 2D 画布上下文');

  const hudTex = new THREE.CanvasTexture(hudCanvas);
  hudTex.colorSpace = THREE.SRGBColorSpace;
  hudTex.minFilter = THREE.LinearFilter;
  hudTex.magFilter = THREE.LinearFilter;
  hudTex.generateMipmaps = false;

  const hudScene = new THREE.Scene();
  const hudCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  hudCam.position.z = 1;
  const hudMat = new THREE.MeshBasicMaterial({
    map: hudTex,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const hudQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), hudMat);
  hudScene.add(hudQuad);

  let viewW = Math.max(1, window.innerWidth || 390);
  let viewH = Math.max(1, window.innerHeight || 844);
  let currentDpr = initialDpr;
  let fontFamily = '"PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
  let safe = { left: 24, right: 24, top: 88, bottom: 260 };
  let activeLight = null;
  let lightObjects = [];
  let envMapLoadedFor = null;

  function applyDaylight(daylightFn, maps) {
    if (envMapLoadedFor === (maps || 'none') && activeLight) return activeLight;
    // 清理上一套光照与天球，避免切页或贴图补载后重复叠加光源
    for (const obj of lightObjects) {
      scene.remove(obj);
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material && obj.material.dispose) obj.material.dispose();
    }
    lightObjects = [];
    const before = new Set(scene.children);
    activeLight = daylightFn(scene, renderer, maps || {});
    for (const child of scene.children) {
      if (!before.has(child)) lightObjects.push(child);
    }
    envMapLoadedFor = maps || 'none';
    return activeLight;
  }

  function resize(snapshot) {
    viewW = Math.max(1, window.innerWidth || 390);
    viewH = Math.max(1, window.innerHeight || 844);
    renderer.setPixelRatio(currentDpr);
    renderer.setSize(viewW, viewH, false);
    camera.aspect = viewW / viewH;
    camera.updateProjectionMatrix();

    // 将宿主 safeArea / avoidAreas 换算为 720×1560 逻辑像素安全留边
    const sx = HUD_W / viewW;
    const sy = HUD_H / viewH;
    const sa = snapshot?.safeArea;
    if (sa && typeof sa.width === 'number' && sa.width > 0) {
      safe = {
        left: Math.max(20, Math.round(sa.left * sx)),
        right: Math.max(20, Math.round((viewW - (sa.left + sa.width)) * sx)),
        top: Math.max(40, Math.round(sa.top * sy)),
        bottom: Math.max(44, Math.round((viewH - (sa.top + sa.height)) * sy)),
      };
    } else {
      safe = { left: 24, right: 24, top: 84, bottom: 240 };
    }
    if (Array.isArray(snapshot?.avoidAreas)) {
      for (const area of snapshot.avoidAreas) {
        if (!area || typeof area.height !== 'number') continue;
        const aTop = area.top * sy;
        const aBottom = (area.top + area.height) * sy;
        const aLeft = area.left * sx;
        const aRight = (area.left + area.width) * sx;
        // 底部主按钮/手势避让区
        if (aTop > HUD_H * 0.65) {
          safe.bottom = Math.max(safe.bottom, Math.round(HUD_H - aTop + 16));
        } else if (aBottom < HUD_H * 0.25) {
          safe.top = Math.max(safe.top, Math.round(aBottom + 12));
        } else if (aLeft > HUD_W * 0.72) {
          safe.right = Math.max(safe.right, Math.round(HUD_W - aLeft + 10));
        } else if (aRight < HUD_W * 0.28) {
          safe.left = Math.max(safe.left, Math.round(aRight + 10));
        }
      }
    }
    // 防止极端视口把可用空间挤空
    safe.top = Math.min(safe.top, 220);
    safe.bottom = Math.min(safe.bottom, 320);
    safe.left = Math.min(safe.left, 110);
    safe.right = Math.min(safe.right, 150);
  }

  function pointerToHud(event) {
    const rect = canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : null;
    const w = rect && rect.width > 0 ? rect.width : viewW;
    const h = rect && rect.height > 0 ? rect.height : viewH;
    const ox = rect && rect.width > 0 ? rect.left : 0;
    const oy = rect && rect.height > 0 ? rect.top : 0;
    return {
      x: ((event.clientX - ox) / w) * HUD_W,
      y: ((event.clientY - oy) / h) * HUD_H,
    };
  }

  function hudRectToViewport(r) {
    return {
      x: (r.x / HUD_W) * viewW,
      y: (r.y / HUD_H) * viewH,
      w: (r.w / HUD_W) * viewW,
      h: (r.h / HUD_H) * viewH,
    };
  }

  function lowerDprIfSlow() {
    if (currentDpr > 1.0) {
      currentDpr = Math.max(1.0, currentDpr - 0.25);
      renderer.setPixelRatio(currentDpr);
      renderer.setSize(viewW, viewH, false);
    }
  }

  function clearHud() {
    hudCtx.clearRect(0, 0, HUD_W, HUD_H);
    hudTex.needsUpdate = true;
  }

  function commitHud() {
    hudTex.needsUpdate = true;
  }

  function render(extraPostPass) {
    renderer.setRenderTarget(null);
    renderer.autoClear = true;
    renderer.render(scene, camera);
    if (extraPostPass) extraPostPass(viewW, viewH);
    const prevAuto = renderer.autoClear;
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(hudScene, hudCam);
    renderer.autoClear = prevAuto;
  }

  function dispose() {
    hudQuad.geometry.dispose();
    hudMat.dispose();
    hudTex.dispose();
    renderer.dispose();
  }

  return {
    renderer,
    scene,
    camera,
    canvas,
    hudCtx,
    get fontFamily() { return fontFamily; },
    setFontFamily(f) { fontFamily = f; },
    get safe() { return safe; },
    get viewW() { return viewW; },
    get viewH() { return viewH; },
    resize,
    pointerToHud,
    hudRectToViewport,
    lowerDprIfSlow,
    applyDaylight,
    clearHud,
    commitHud,
    render,
    dispose,
  };
}
