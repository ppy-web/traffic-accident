import * as THREE from 'three';
import {
  CarView,
  HighwayView,
  MinimalViewer,
  daylight,
  loadLandscape,
} from '../shared/world3d.js';
import { HUD_H, HUD_W, drawBrandHeader, drawChamferBox, hitRect } from '../hud-draw.js';

const VEHICLES = [
  { id: 'sedan-v1', name: '经典轿车', speed: '180 km/h', perk: '均衡顺手 · 长按刹车倒车' },
  { id: 'police', name: '警车', speed: '260 km/h', perk: '红蓝警灯 · 专属警笛' },
  { id: 'su7', name: '小米 SU7', speed: '320 km/h', perk: '高速升尾翼 · 敏捷抓地' },
  { id: 'v800', name: '尊界 V800', speed: '220 km/h', perk: '极速摇摆 · >100 踩刹 0.5s 断' },
];

const ASSET_PATHS = {
  'day-sky': 'assets/textures/day-sky.jpg',
  'country-light': 'assets/textures/country-light.jpg',
  'asphalt': 'assets/textures/asphalt.jpg',
  'asphalt-normal': 'assets/textures/asphalt-normal.jpg',
  'embankment': 'assets/textures/embankment.jpg',
  'roadside-trees': 'assets/textures/roadside-trees.png',
  'billboard-gx-blue': 'assets/billboards/gx-blue.jpg',
  'billboard-gx-red': 'assets/billboards/gx-red.jpg',
  'billboard-tts': 'assets/billboards/tts.jpg',
  'billboard-frog-group': 'assets/billboards/frog-group.jpg',
};

/**
 * 独立 Feed 场景：实时 3D 高速公路巡航 + 真实轿车展台。
 * 严格遵循容器规范：
 * - 仅响应独立单击（点击切换展车 + 亮刹车灯回弹反馈），严禁双击/拖动/滑动/长按逻辑
 * - 无业务弹窗、无 Toast、无二级面板、无自绘「进入详情」按钮
 */
export function createFeed(sharedState, view) {
  const group = new THREE.Group();
  const carView = new CarView();
  let roadView = new HighwayView({});
  let lightCtrl = view.applyDaylight(daylight, sharedState.maps || null);
  let mounted = false;
  let vehicleIndex = Math.max(0, VEHICLES.findIndex((v) => v.id === sharedState.vehicle));
  carView.setVehicle(sharedState.vehicle);
  group.add(carView.root, roadView.root);

  let cruiseZ = 0;
  let flashBrakeTimer = 0;
  let bounceTimer = 0;
  let wheelRoll = 0;
  let press = null;
  let lastPointerTapAt = -Infinity;
  const TAP_SLOP = 24;
  const TAP_TIME = 750;
  let hudDirty = true;
  let tapRect = { x: 40, y: 420, w: 640, h: 780 };
  let cardRect = { x: 44, y: 560, w: 632, h: 170 };
  let bgReady = false;
  let glbReady = false;

  // 立即摆放首帧姿态（置于第二车道正中央 x=6.875，避免靠左贴近中央隔离带护栏）
  function makePose(z, brakeOn, bounceY = 0) {
    const yaw = Math.sin(z * 0.015) * 0.015;
    return {
      position: { x: 6.875 + Math.sin(z * 0.012) * 0.25, y: 0.72 + bounceY, z },
      rotation: { x: 0, y: Math.sin(yaw * 0.5), z: 0, w: Math.cos(yaw * 0.5) },
      linearVelocity: { x: 0, y: 0, z: -22.2 },
      angularVelocity: { x: 0, y: 0, z: 0 },
      forwardSpeedMs: 22.2,
      speedKmh: 80,
      reversing: false,
      steerAngle: 0,
      braking: brakeOn,
      wheels: [
        { localPosition: { x: -0.84, y: -0.35, z: -1.35 }, steering: 0, rotation: wheelRoll, suspensionLength: 0.35, inContact: true },
        { localPosition: { x: 0.84, y: -0.35, z: -1.35 }, steering: 0, rotation: wheelRoll, suspensionLength: 0.35, inContact: true },
        { localPosition: { x: -0.84, y: -0.35, z: 1.35 }, steering: 0, rotation: wheelRoll, suspensionLength: 0.35, inContact: true },
        { localPosition: { x: 0.84, y: -0.35, z: 1.35 }, steering: 0, rotation: wheelRoll, suspensionLength: 0.35, inContact: true },
      ],
    };
  }

  function applyBackgroundAndEnv() {
    lightCtrl = view.applyDaylight(daylight, sharedState.maps || null);
  }

  // 异步补载真实高速公路贴图与写实轿车 GLB（不阻塞首屏 Ready！）
  async function loadRealAssets() {
    try {
      if (!sharedState.maps) {
        const maps = await loadLandscape((id) => ASSET_PATHS[id]);
        sharedState.maps = maps;
        if (mounted) {
          group.remove(roadView.root);
          roadView = new HighwayView(maps);
          group.add(roadView.root);
          roadView.update(carView.root.position.z, 0, 80);
          applyBackgroundAndEnv();
        }
      } else if (!bgReady) {
        group.remove(roadView.root);
        roadView = new HighwayView(sharedState.maps);
        group.add(roadView.root);
        applyBackgroundAndEnv();
      }
      bgReady = true;
    } catch {
      // 保留内置程序化高速公路兜底
    }

    try {
      if (!glbReady) {
        const viewer = new MinimalViewer(view.renderer, view.scene, view.camera, view.canvas);
        const ok = await carView.loadGlbModel(viewer, 'assets/models/player-sedan-mobile/player-sedan-mobile.gltf');
        if (ok) {
          sharedState.playerGlb = true;
          glbReady = true;
          carView.setVehicle(sharedState.vehicle);
          carView.setDetail(true);
        }
      }
    } catch {
      // 加载失败保留程序化轿车
    }
  }

  function layout() {
    const s = view.safe;
    const w = HUD_W - s.left - s.right;
    const cardH = 152;
    const cardY = Math.min(HUD_H - s.bottom - 180, s.top + 300);
    cardRect = { x: s.left + 8, y: cardY, w: w - 16, h: cardH };
    tapRect = { x: s.left, y: s.top + 220, w, h: Math.max(480, HUD_H - s.bottom - s.top - 260) };
    hudDirty = true;
  }

  function drawHud() {
    const ctx = view.hudCtx;
    const s = view.safe;
    const info = VEHICLES[vehicleIndex] || VEHICLES[0];
    ctx.clearRect(0, 0, HUD_W, HUD_H);

    // 柔和顶部渐暗保障标题清晰
    const topGrad = ctx.createLinearGradient(0, 0, 0, s.top + 340);
    topGrad.addColorStop(0, 'rgba(9, 18, 28, 0.62)');
    topGrad.addColorStop(1, 'rgba(9, 18, 28, 0)');
    ctx.fillStyle = topGrad;
    ctx.fillRect(0, 0, HUD_W, s.top + 340);

    // 品牌双斜杠 + 大标题 + 副标题
    drawBrandHeader(ctx, HUD_W / 2, s.top + 28, view.fontFamily);

    // 车型展示卡片（斜切角黄白工业风）
    drawChamferBox(ctx, cardRect.x, cardRect.y, cardRect.w, cardRect.h, {
      cut: 16,
      fill: 'rgba(13, 25, 38, 0.84)',
      stroke: 'rgba(245, 217, 78, 0.62)',
      lineWidth: 2,
      accent: '#f5d94e',
    });

    // 4 辆车型指示条
    const tabW = (cardRect.w - 32) / VEHICLES.length;
    for (let i = 0; i < VEHICLES.length; i++) {
      const tx = cardRect.x + 16 + i * tabW;
      const ty = cardRect.y + 16;
      const active = i === vehicleIndex;
      if (active) {
        ctx.fillStyle = '#f5d94e';
        ctx.fillRect(tx + 2, ty, tabW - 4, 52);
      } else {
        ctx.fillStyle = 'rgba(255,255,255,0.06)';
        ctx.fillRect(tx + 2, ty, tabW - 4, 52);
      }
      ctx.font = `700 24px ${view.fontFamily}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = active ? '#0d1926' : '#d8e6f2';
      ctx.fillText(VEHICLES[i].name, tx + tabW / 2, ty + 27);
    }

    // 车型极速与特点
    ctx.font = `600 22px ${view.fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f4f9fc';
    ctx.fillText(`极速 ${info.speed}  ·  ${info.perk}`, cardRect.x + cardRect.w / 2, cardRect.y + 108);

    // 轻点提示胶囊（底部，避开平台主按钮）
    const tipY = Math.min(HUD_H - s.bottom - 52, cardRect.y + 680);
    const tipW = 396;
    drawChamferBox(ctx, (HUD_W - tipW) / 2, tipY - 30, tipW, 60, {
      cut: 12,
      fill: 'rgba(13, 25, 38, 0.72)',
      stroke: 'rgba(218, 236, 250, 0.35)',
    });
    ctx.font = `600 24px ${view.fontFamily}`;
    ctx.fillStyle = '#f5d94e';
    ctx.fillText('轻点屏幕切换展车 · 点下方开始驾驶', HUD_W / 2, tipY + 1);

    view.commitHud();
    hudDirty = false;
  }

  function triggerSwitchVehicle() {
    vehicleIndex = (vehicleIndex + 1) % VEHICLES.length;
    const next = VEHICLES[vehicleIndex];
    sharedState.vehicle = next.id;
    carView.setVehicle(next.id);
    flashBrakeTimer = 0.55;
    bounceTimer = 0.35;
    hudDirty = true;
  }

  function mount() {
    mounted = true;
    vehicleIndex = Math.max(0, VEHICLES.findIndex((v) => v.id === sharedState.vehicle));
    carView.setVehicle(sharedState.vehicle);
    carView.setCameraPerspective(false);
    applyBackgroundAndEnv();
    roadView.update(cruiseZ, 0, 80);
    const pose = makePose(cruiseZ, false);
    carView.syncPose(pose, pose, 1);
    updateCamera(0);
    hudDirty = true;
    drawHud();
    void loadRealAssets();
  }

  function unmount() {
    mounted = false;
    press = null;
  }

  function updateCamera(time) {
    const cam = view.camera;
    const swayX = Math.sin(time * 0.45) * 0.32;
    const cx = carView.root.position.x;
    const cz = carView.root.position.z;
    const isVan = sharedState.vehicle === 'v800';
    cam.position.set(cx + 1.45 + swayX, isVan ? 2.45 : 2.15, cz + (isVan ? 10.6 : 9.2));
    cam.lookAt(cx - 0.1, isVan ? 1.55 : 1.15, cz - 1.5);
    if (Math.abs(cam.fov - 52) > 0.1) {
      cam.fov = 52;
      cam.updateProjectionMatrix();
    }
  }

  function update(time, dt) {
    cruiseZ -= 22.2 * dt;
    wheelRoll += (22.2 / 0.35) * dt;
    if (flashBrakeTimer > 0) flashBrakeTimer = Math.max(0, flashBrakeTimer - dt);
    if (bounceTimer > 0) bounceTimer = Math.max(0, bounceTimer - dt);
    const bounceY = bounceTimer > 0 ? Math.sin((bounceTimer / 0.35) * Math.PI) * 0.04 : 0;

    // 防止 cruiseZ 数值无限增大（无感循环）
    if (cruiseZ < -1200) cruiseZ += 1200;

    const pose = makePose(cruiseZ, flashBrakeTimer > 0, bounceY);
    carView.syncPose(pose, pose, 1, 0, time, false, sharedState.vehicle === 'police');
    roadView.update(cruiseZ, 0, 80);
    lightCtrl.update(carView.root.position, 0, -cruiseZ, 80);
    updateCamera(time);

    if (hudDirty) drawHud();
  }

  function input(type, pt, event) {
    if (type === 'pointerdown') {
      const hit = hitRect(pt.x, pt.y, tapRect) || hitRect(pt.x, pt.y, cardRect);
      if (hit && (!press || event.timeStamp - press.time > TAP_TIME)) {
        press = { id: event.pointerId, x: pt.x, y: pt.y, time: event.timeStamp, moved: false };
      }
      return;
    }
    if (type === 'pointermove' || type === 'pointerup' || type === 'pointercancel') {
      if (!press || event.pointerId !== press.id) return;
      if (!press.moved && Math.hypot(pt.x - press.x, pt.y - press.y) > TAP_SLOP) {
        press.moved = true;
      }
      if (type === 'pointerup' && !press.moved && event.timeStamp - press.time <= TAP_TIME) {
        lastPointerTapAt = event.timeStamp;
        triggerSwitchVehicle();
      }
      if (type === 'pointerup' || type === 'pointercancel') press = null;
      return;
    }
    if (type === 'click' && event.timeStamp - lastPointerTapAt > 150) {
      if (hitRect(pt.x, pt.y, tapRect) || hitRect(pt.x, pt.y, cardRect)) {
        triggerSwitchVehicle();
      }
    }
  }

  function cancel() {
    press = null;
  }

  function dispose() {
    press = null;
  }

  return {
    group,
    layout,
    mount,
    unmount,
    update,
    input,
    cancel,
    dispose,
    pause: cancel,
    resume() { hudDirty = true; },
  };
}
