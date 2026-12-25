import { nextExit, EXIT_CONFIRM_METERS } from '../shared/core.js';
import {
  HUD_H,
  HUD_W,
  drawBrandHeader,
  drawButton,
  drawChamferBox,
  fitText,
  traceRoundRect,
} from '../hud-draw.js';

const ITEM_NAMES = {
  'zh-CN': { missile: '导弹', emp: 'EMP', frog: '奶蛙' },
  en: { missile: 'Missile', emp: 'EMP', frog: 'Frog' },
};

const TARGET_NAMES = {
  'zh-CN': { truck: '货车', sedan: '轿车', van: '面包车', suv: 'SUV', police: '警车', etrike: '三轮', ebike: '电瓶车', rogue: '恶车' },
  en: { truck: 'Truck', sedan: 'Sedan', van: 'Van', suv: 'SUV', police: 'Patrol', etrike: 'E-trike', ebike: 'E-bike', rogue: 'Rogue' },
};

export const VEHICLE_ORDER = ['sedan-v1', 'police', 'su7', 'v800'];

const VEHICLE_LABELS = {
  'zh-CN': {
    'sedan-v1': { name: '经典轿车', tip: '极速 180 km/h · 停稳后长按刹车可倒车' },
    police: { name: '警车', tip: '极速 260 km/h · 带红蓝警灯与专属警笛' },
    su7: { name: '小米 SU7', tip: '极速 320 km/h · 敏捷抓地、高速升尾翼' },
    v800: { name: '尊界 V800', tip: '极速 220 km/h · >150 摇摆，>100 刹 0.5s 断' },
  },
  en: {
    'sedan-v1': { name: 'Sedan', tip: 'Top 180 km/h · Hold brake to reverse' },
    police: { name: 'Police', tip: 'Top 260 km/h · Lightbar & toggleable siren' },
    su7: { name: 'Xiaomi SU7', tip: 'Top 320 km/h · Sharp grip & active wing' },
    v800: { name: 'Maextro V800', tip: 'Top 220 km/h · Sway >150, brake >0.5s @>100 snaps' },
  },
};

const INCIDENT_COPY = {
  'zh-CN': {
    suddenBrake: '前方急刹！注意减速或变道',
    cutIn: '旁车强行加塞！',
    fallingCargo: '前方货车掉落货物！',
    nailBlowout: '注意路面钉子！小心爆胎',
    slowBlockade: '慢车并排堵路！寻机绕行',
    tunnelAccident: '隧道前方事故！减速避让',
    rearTruck: '后方失控大货车逼近！',
    slipperySkid: '路面湿滑！小心侧滑',
    etrikeSwerve: '三轮车突然变道！',
    ebikeWeave: '电瓶车蛇形穿行！',
    wrongWay: '警惕逆行车辆迎面驶来！',
    reversingCar: '前方车辆倒车！',
  },
  en: {
    suddenBrake: 'Sudden braking ahead!',
    cutIn: 'Vehicle cutting in!',
    fallingCargo: 'Cargo falling from truck!',
    nailBlowout: 'Nails ahead! Watch tires',
    slowBlockade: 'Slow blockade ahead!',
    tunnelAccident: 'Tunnel crash ahead!',
    rearTruck: 'Runaway truck behind!',
    slipperySkid: 'Slippery road surface!',
    etrikeSwerve: 'E-trike swerving!',
    ebikeWeave: 'E-bike weaving!',
    wrongWay: 'Wrong-way car incoming!',
    reversingCar: 'Car reversing ahead!',
  },
};

const END_REASON_COPY = {
  'zh-CN': {
    normal: '安全完成驾驶',
    severe: '严重碰撞结束',
    scrap: '车辆报废',
    arrested: '连续逆行 / 执法逮捕',
    policeCrash: '撞击巡逻警车',
    exit: '驶离高速 · 结算',
  },
  en: {
    normal: 'Drive completed',
    severe: 'Severe collision',
    scrap: 'Vehicle totaled',
    arrested: 'Arrested on highway',
    policeCrash: 'Hit patrol police car',
    exit: 'Exited highway',
  },
};

export function computeDetailLayout(safe) {
  const w = HUD_W - safe.left - safe.right;
  const x0 = safe.left;
  const top = safe.top;
  const bot = HUD_H - safe.bottom;

  // --- Home 选车页面（给品牌标题与黄色 CRITICAL DISTANCE 副标题留足空间）---
  const topBgm = { x: x0, y: top + 12, w: 170, h: 82 };
  const topLang = { x: HUD_W - safe.right - 196, y: top + 12, w: 196, h: 82 };
  const vY = top + 340;
  const vW = (w - 18) / 4;
  const vehicleBtns = VEHICLE_ORDER.map((id, i) => ({
    id,
    x: x0 + i * (vW + 6),
    y: vY,
    w: vW,
    h: 88,
  }));
  const startBtn = { x: x0 + 36, y: vY + 186, w: w - 72, h: 102 };
  const navW = (w - 24) / 3;
  const navY = Math.min(bot - 148, HUD_H - safe.bottom - 148);
  const homeNav = {
    settings: { x: x0, y: navY, w: navW, h: 88 },
    controls: { x: x0 + navW + 12, y: navY, w: navW, h: 88 },
    records: { x: x0 + (navW + 12) * 2, y: navY, w: navW, h: 88 },
  };

  // --- Driving 驾驶界面 ---
  const btnPause = { x: x0, y: top + 10, w: 120, h: 88 };
  const btnRecover = { x: x0 + 132, y: top + 10, w: 120, h: 88 };
  const btnView = { x: HUD_W - safe.right - 166, y: top + 10, w: 166, h: 88 };
  const btnSiren = { x: HUD_W - safe.right - 300, y: top + 10, w: 122, h: 88 };

  // 三面实时后视镜（位于顶部按钮下方，与 CanvasMirrorSystem 共享同一组矩形）
  const mirrorY = top + 114;
  const sideMW = Math.round((w - 24) * 0.25);
  const centerMW = w - 24 - sideMW * 2;
  const mirrors = {
    left: { x: x0, y: mirrorY, w: sideMW, h: 104 },
    center: { x: x0 + sideMW + 12, y: mirrorY, w: centerMW, h: 104 },
    right: { x: x0 + sideMW + centerMW + 24, y: mirrorY, w: sideMW, h: 104 },
  };

  // 底部触屏操控键（按可用宽度自适应，确保在任何 safeArea / avoidAreas 下零重叠且均 ≥ 88×88）
  const padY = bot - 144;
  const sideGap = 12;
  const midGap = w >= 600 ? 44 : 18;
  const btnUnit = Math.floor(Math.max(88, (w - sideGap * 2 - midGap) / 4));
  const steerW = Math.min(140, btnUnit);
  const brakeW = Math.min(134, btnUnit);
  const gasW = Math.min(144, btnUnit);
  const touchLeft = { x: x0, y: padY + 12, w: steerW, h: 124 };
  const touchRight = { x: x0 + steerW + sideGap, y: padY + 12, w: steerW, h: 124 };
  const touchGas = { x: HUD_W - safe.right - gasW, y: padY - 10, w: gasW, h: 146 };
  const touchBrake = { x: touchGas.x - sideGap - brakeW, y: padY + 12, w: brakeW, h: 124 };
  const touchSlowmo = { x: HUD_W - safe.right - Math.min(148, w), y: padY - 122, w: Math.min(148, w), h: 88 };

  // 高速判官 V2：3 格道具栏 + 发射道具大按钮（≥ 88×88，自适应避开窄视口右侧安全区）
  const itemRowY = padY - 230;
  const fireW = Math.min(156, Math.max(120, w - 288));
  const slotW = Math.min(92, Math.max(88, Math.floor((w - fireW - 24) / 3)));
  const slotGap = Math.max(4, Math.min(8, Math.floor((w - fireW - 12 - slotW * 3) / 2)));
  const itemSlots = [0, 1, 2].map((i) => ({
    x: x0 + i * (slotW + slotGap),
    y: itemRowY,
    w: slotW,
    h: 88,
  }));
  const touchItem = { x: HUD_W - safe.right - fireW, y: itemRowY, w: fireW, h: 88 };

  // --- 弹层面板通用矩形 ---
  const panel = { x: x0 + 18, y: top + 120, w: w - 36, h: Math.max(760, bot - top - 160) };
  const px = panel.x + 28;
  const pw = panel.w - 56;
  const py = panel.y;

  const pauseBtns = {
    resume: { x: px, y: py + 140, w: pw, h: 92 },
    restart: { x: px, y: py + 250, w: pw, h: 88 },
    settings: { x: px, y: py + 356, w: (pw - 14) / 2, h: 88 },
    lang: { x: px + (pw - 14) / 2 + 14, y: py + 356, w: (pw - 14) / 2, h: 88 },
    bgm: { x: px, y: py + 462, w: (pw - 14) / 2, h: 88 },
    warning: { x: px + (pw - 14) / 2 + 14, y: py + 462, w: (pw - 14) / 2, h: 88 },
    home: { x: px, y: py + 568, w: pw, h: 88 },
  };

  const settingBtns = {
    warning: { x: px, y: py + 140, w: pw, h: 88 },
    distanceHint: { x: px, y: py + 244, w: pw, h: 88 },
    laneAssist: { x: px, y: py + 348, w: pw, h: 88 },
    bgm: { x: px, y: py + 452, w: pw, h: 88 },
    slowMode: { x: px, y: py + 556, w: pw, h: 88 },
    back: { x: px, y: panel.y + panel.h - 112, w: pw, h: 88 },
  };

  const modalBack = { x: px, y: panel.y + panel.h - 112, w: pw, h: 88 };

  const resultBtns = {
    retryIncident: { x: px, y: panel.y + panel.h - 320, w: pw, h: 88 },
    restart: { x: px, y: panel.y + panel.h - 216, w: pw, h: 92 },
    home: { x: px, y: panel.y + panel.h - 108, w: pw, h: 88 },
  };

  return {
    home: { vehicleBtns, startBtn, homeNav, topBgm, topLang, infoBox: { x: x0, y: vY + 98, w, h: 58 } },
    driving: { btnPause, btnRecover, btnView, btnSiren, mirrors, touchLeft, touchRight, touchBrake, touchGas, touchSlowmo, itemSlots, touchItem },
    panel,
    pauseBtns,
    settingBtns,
    modalBack,
    resultBtns,
  };
}

export function drawDetailHud(ctx, fontFamily, layout, ui) {
  const { screen, locale, t, sim, opts, pressed, mirrorsVisible, records, personaText, retryAvailable } = ui;
  const isZh = locale !== 'en';
  ctx.clearRect(0, 0, HUD_W, HUD_H);

  // 1. 警车通缉 / 逮捕红蓝边缘闪烁
  if (sim && sim.policeAlert && sim.policeAlert.status !== 'none' && screen === 'driving') {
    const pulse = 0.22 + 0.16 * Math.sin(sim.realTime * 14);
    const isArrest = sim.policeAlert.status === 'arresting' || sim.policeAlert.status === 'arrested';
    ctx.save();
    ctx.strokeStyle = `rgba(255, 42, 42, ${isArrest ? 0.85 : pulse})`;
    ctx.lineWidth = isArrest ? 26 : 16;
    ctx.strokeRect(0, 0, HUD_W, HUD_H);
    const bannerY = layout.driving.mirrors.center.y + layout.driving.mirrors.center.h + 26;
    drawChamferBox(ctx, 140, bannerY, 440, 74, {
      fill: isArrest ? 'rgba(180, 20, 20, 0.92)' : 'rgba(120, 24, 30, 0.88)',
      stroke: '#ff8a80',
      accent: '#ff4242',
    });
    ctx.font = `900 32px ${fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(
      isArrest ? (isZh ? '您已被逮捕！' : 'BUSTED!') : (isZh ? '您已被通缉！' : 'WANTED!'),
      HUD_W / 2,
      bannerY + 37,
    );
    ctx.restore();
  }

  // 2. 首页选车整备界面
  if (screen === 'home') {
    const topGrad = ctx.createLinearGradient(0, 0, 0, layout.home.startBtn.y + 80);
    topGrad.addColorStop(0, 'rgba(9, 18, 28, 0.62)');
    topGrad.addColorStop(1, 'rgba(9, 18, 28, 0)');
    ctx.fillStyle = topGrad;
    ctx.fillRect(0, 0, HUD_W, layout.home.startBtn.y + 80);

    drawButton(ctx, layout.home.topBgm, opts.bgm ? (isZh ? '♪ 音乐开' : '♪ BGM On') : (isZh ? '♪ 音乐关' : '♪ BGM Off'), {
      font: `700 24px ${fontFamily}`,
      accent: opts.bgm ? '#f5d94e' : null,
    });
    drawButton(ctx, layout.home.topLang, isZh ? '中文 / EN' : 'EN / 中文', {
      font: `700 24px ${fontFamily}`,
    });

    drawBrandHeader(ctx, HUD_W / 2, layout.home.topBgm.y + 92, fontFamily);

    const vDict = VEHICLE_LABELS[isZh ? 'zh-CN' : 'en'];
    for (const btn of layout.home.vehicleBtns) {
      const selected = opts.vehicle === btn.id;
      drawButton(ctx, btn, vDict[btn.id].name, {
        font: `700 24px ${fontFamily}`,
        fill: selected ? '#f5d94e' : 'rgba(18, 32, 46, 0.88)',
        stroke: selected ? '#f5d94e' : 'rgba(218, 236, 250, 0.3)',
        color: selected ? '#0d1926' : '#f4f9fc',
        cut: 10,
      });
    }
    const info = layout.home.infoBox;
    drawChamferBox(ctx, info.x, info.y, info.w, info.h, {
      cut: 8,
      fill: 'rgba(12, 24, 36, 0.84)',
      stroke: 'rgba(218, 236, 250, 0.2)',
    });
    ctx.font = `600 23px ${fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#e7f2fa';
    ctx.fillText(vDict[opts.vehicle].tip, info.x + info.w / 2, info.y + info.h / 2 + 1);

    drawButton(ctx, layout.home.startBtn, isZh ? '▶  开始驾驶' : '▶  Start Driving', {
      font: `800 36px ${fontFamily}`,
      fill: '#f4f8fb',
      stroke: '#f5d94e',
      color: '#102030',
      accent: '#f5d94e',
      cut: 16,
    });

    drawButton(ctx, layout.home.homeNav.settings, isZh ? '设置' : 'Settings', { font: `700 26px ${fontFamily}` });
    drawButton(ctx, layout.home.homeNav.controls, isZh ? '操作说明' : 'Controls', { font: `700 26px ${fontFamily}` });
    drawButton(ctx, layout.home.homeNav.records, isZh ? '云端成绩' : 'Records', { font: `700 26px ${fontFamily}` });
    return;
  }

  // 3. 正式驾驶界面
  if (screen === 'driving' && sim) {
    const d = layout.driving;
    drawButton(ctx, d.btnPause, isZh ? '⏸ 暂停' : '⏸ Pause', { font: `700 24px ${fontFamily}` });
    drawButton(ctx, d.btnRecover, isZh ? '↻ 复位' : '↻ Reset', { font: `700 24px ${fontFamily}` });
    if (opts.vehicle === 'police') {
      drawButton(ctx, d.btnSiren, ui.policeSiren ? (isZh ? '警笛开' : 'Siren On') : (isZh ? '警笛关' : 'Siren Off'), {
        font: `700 22px ${fontFamily}`,
        fill: ui.policeSiren ? 'rgba(186, 36, 42, 0.88)' : 'rgba(18, 32, 46, 0.82)',
        stroke: ui.policeSiren ? '#ff9d96' : 'rgba(218, 236, 250, 0.3)',
      });
    }
    drawButton(ctx, d.btnView, ui.cameraMode === 'cockpit' ? (isZh ? '跟车视角' : 'Chase') : (isZh ? '驾驶舱' : 'Cockpit'), {
      font: `700 24px ${fontFamily}`,
    });

    // 三面实时后视镜外框（镜面内容由 WebGL scissor 在 renderExtra 中实时绘制！）
    if (mirrorsVisible) {
      const mList = [
        { rect: d.mirrors.left, tag: isZh ? '左后视镜' : 'Left' },
        { rect: d.mirrors.center, tag: isZh ? '中央后视镜' : 'Rearview' },
        { rect: d.mirrors.right, tag: isZh ? '右后视镜' : 'Right' },
      ];
      for (const m of mList) {
        ctx.save();
        ctx.beginPath();
        traceRoundRect(ctx, m.rect.x, m.rect.y, m.rect.w, m.rect.h, 8);
        ctx.strokeStyle = 'rgba(220, 236, 248, 0.65)';
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.fillStyle = 'rgba(8, 16, 24, 0.62)';
        ctx.fillRect(m.rect.x + 6, m.rect.y + m.rect.h - 26, Math.min(m.rect.w - 12, 108), 22);
        ctx.font = `600 16px ${fontFamily}`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#e7f2fa';
        ctx.fillText(m.tag, m.rect.x + 12, m.rect.y + m.rect.h - 15);
        ctx.restore();
      }
    }

    // 突发险情警示条
    const incDict = INCIDENT_COPY[isZh ? 'zh-CN' : 'en'];
    const activeIncs = sim.activeIncidents?.length ? sim.activeIncidents : (sim.incident?.outcome === 'active' ? [sim.incident] : []);
    if (opts.warning && activeIncs.length > 0 && sim.policeAlert.status === 'none') {
      const topInc = activeIncs[0];
      const msg = incDict[topInc.type] || (isZh ? '注意前方险情！' : 'Hazard ahead!');
      const wy = d.mirrors.center.y + d.mirrors.center.h + 18;
      drawChamferBox(ctx, 90, wy, HUD_W - 180, 62, {
        cut: 10,
        fill: 'rgba(26, 22, 8, 0.88)',
        stroke: '#f5d94e',
        accent: '#f5d94e',
      });
      ctx.font = `800 26px ${fontFamily}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#f5d94e';
      ctx.fillText(fitText(ctx, msg, HUD_W - 220), HUD_W / 2, wy + 31);
    }

    // 奖励加分飘字
    if (sim.arcade?.popup) {
      const pop = sim.arcade.popup;
      const py = d.mirrors.center.y + d.mirrors.center.h + 98;
      ctx.save();
      ctx.textAlign = 'center';
      ctx.font = `italic 900 32px ${fontFamily}`;
      ctx.fillStyle = '#f5d94e';
      const label = pop.tone === 'smash' ? (isZh ? '正义执行' : 'SMASH') : (isZh ? '擦肩超车' : 'NEAR MISS');
      ctx.fillText(`${label} +${pop.points}  ×${pop.combo}`, HUD_W / 2, py);
      ctx.restore();
    }

    // 车距辅助提示
    if (opts.distanceHint && ui.gapMeters !== null) {
      const gy = d.touchLeft.y - 122;
      drawChamferBox(ctx, 240, gy, 240, 48, { fill: 'rgba(12, 24, 36, 0.82)', stroke: ui.gapMeters < 18 ? '#ff6256' : '#70d7ff' });
      ctx.font = `700 22px ${fontFamily}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = ui.gapMeters < 18 ? '#ff6256' : '#d6f2ff';
      ctx.fillText(`${isZh ? '车距' : 'Gap'} ${ui.gapMeters.toFixed(1)} m`, HUD_W / 2, gy + 24);
    }

    // 底部仪表：速度 / 里程 / 车损
    const gaugeY = d.touchLeft.y - 120;
    drawChamferBox(ctx, d.touchLeft.x, gaugeY, 212, 108, {
      cut: 12,
      fill: 'rgba(12, 24, 36, 0.84)',
      stroke: 'rgba(218, 236, 250, 0.28)',
      accent: sim.pose.brakeFailed ? '#ff5252' : '#f5d94e',
    });
    ctx.save();
    ctx.textAlign = 'left';
    ctx.font = `700 20px ${fontFamily}`;
    ctx.fillStyle = '#f5d94e';
    ctx.fillText(`${sim.timeScale.toFixed(1)}×`, d.touchLeft.x + 14, gaugeY + 24);
    ctx.textAlign = 'right';
    ctx.fillStyle = sim.pose.reversing ? '#ff9f40' : '#7fe3ff';
    ctx.fillText(sim.pose.reversing ? 'R' : 'D', d.touchLeft.x + 196, gaugeY + 24);
    ctx.textAlign = 'left';
    ctx.font = `italic 900 54px ${fontFamily}`;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(`${Math.round(sim.pose.speedKmh)}`, d.touchLeft.x + 14, gaugeY + 78);
    ctx.font = `700 20px ${fontFamily}`;
    ctx.fillStyle = '#c9dce8';
    ctx.fillText('km/h', d.touchLeft.x + 132, gaugeY + 78);
    ctx.restore();

    const distBox = { x: d.touchLeft.x + 224, y: gaugeY + 22, w: 152, h: 86 };
    drawChamferBox(ctx, distBox.x, distBox.y, distBox.w, distBox.h, { cut: 10, fill: 'rgba(12, 24, 36, 0.82)' });
    ctx.textAlign = 'left';
    ctx.font = `600 18px ${fontFamily}`;
    ctx.fillStyle = '#adc2d4';
    ctx.fillText(isZh ? '里程' : 'DIST', distBox.x + 12, distBox.y + 28);
    ctx.font = `800 24px ${fontFamily}`;
    ctx.fillStyle = '#f6fbff';
    ctx.fillText(`${(sim.distanceMeters / 1000).toFixed(2)} km`, distBox.x + 12, distBox.y + 62);

    const dmgBox = { x: distBox.x + 162, y: gaugeY + 22, w: 120, h: 86 };
    const dmg = Math.round(sim.damagePct);
    drawChamferBox(ctx, dmgBox.x, dmgBox.y, dmgBox.w, dmgBox.h, { cut: 10, fill: 'rgba(12, 24, 36, 0.82)' });
    ctx.textAlign = 'left';
    ctx.font = `600 18px ${fontFamily}`;
    ctx.fillStyle = '#adc2d4';
    ctx.fillText(isZh ? '车损' : 'DMG', dmgBox.x + 12, dmgBox.y + 28);
    ctx.font = `800 26px ${fontFamily}`;
    ctx.fillStyle = dmg > 50 ? '#ff6256' : '#65e0b8';
    ctx.fillText(`${dmg}%`, dmgBox.x + 12, dmgBox.y + 62);

    // 故障状态条（断刹 / 爆胎 / 侧滑）
    if (sim.pose.brakeFailed || sim.pose.tireBlowout || sim.pose.skidding) {
      const tip = sim.pose.brakeFailed
        ? (isZh ? '⚠ 刹车已断裂！只能滑行加速' : '⚠ BRAKES FAILED!')
        : sim.pose.tireBlowout
          ? (isZh ? '⚠ 爆胎跑偏！反向轻打修正' : '⚠ BLOWOUT! Counter-steer')
          : (isZh ? '⚠ 路面侧滑！稳住方向' : '⚠ SKIDDING!');
      ctx.save();
      ctx.textAlign = 'center';
      ctx.font = `800 24px ${fontFamily}`;
      ctx.fillStyle = '#ff6256';
      ctx.fillText(tip, HUD_W / 2, gaugeY - 22);
      ctx.restore();
    }

    if (opts.slowMode === 'manual') {
      drawButton(ctx, d.touchSlowmo, isZh ? '慢动作' : 'Slow-Mo', {
        font: `700 24px ${fontFamily}`,
        fill: sim.timeScale < 0.9 ? 'rgba(245, 217, 78, 0.9)' : 'rgba(18, 32, 46, 0.82)',
        color: sim.timeScale < 0.9 ? '#102030' : '#f4f9fc',
      });
    }

    // 高速判官 V2：3 格道具栏 + 发射按钮 + 悬赏通缉 / 出口匝道提示
    const combat = sim.combat;
    if (combat && sim.mode === 'arcade') {
      const iDict = ITEM_NAMES[isZh ? 'zh-CN' : 'en'];
      for (let i = 0; i < d.itemSlots.length; i++) {
        const slot = combat.slots?.[i];
        const sel = combat.selected === i;
        drawButton(ctx, d.itemSlots[i], slot ? iDict[slot.kind] || slot.kind : String(i + 1), {
          subLabel: slot ? `×${slot.count}` : (isZh ? '空' : '—'),
          font: `800 22px ${fontFamily}`,
          subFont: `700 20px ${fontFamily}`,
          fill: sel ? 'rgba(245, 217, 78, 0.9)' : 'rgba(14, 26, 38, 0.84)',
          stroke: sel ? '#fff6bf' : 'rgba(218, 236, 250, 0.3)',
          color: sel ? '#0d1926' : '#f4f9fc',
          subColor: sel ? '#0d1926' : '#f5d94e',
          cut: 10,
        });
      }
      const curItem = combat.slots?.[combat.selected];
      drawButton(ctx, d.touchItem, curItem ? (isZh ? `发射${iDict[curItem.kind]}` : `Fire ${iDict[curItem.kind]}`) : (isZh ? '无道具' : 'Empty'), {
        font: `800 24px ${fontFamily}`,
        fill: curItem ? 'rgba(245, 118, 42, 0.92)' : 'rgba(18, 32, 46, 0.56)',
        stroke: curItem ? '#ffe58f' : 'rgba(218, 236, 250, 0.2)',
        color: '#ffffff',
        cut: 12,
      });

      const noticeY = d.mirrors.center.y + d.mirrors.center.h + 150;
      const p = combat.pursuit;
      if (p && p.status === 'capture' && sim.simTime - (p.end ?? 0) < 1.85) {
        drawChamferBox(ctx, 130, noticeY, HUD_W - 260, 74, {
          cut: 12,
          fill: 'rgba(16, 118, 72, 0.92)',
          stroke: '#8effc8',
          accent: '#f5d94e',
        });
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `italic 900 34px ${fontFamily}`;
        ctx.fillStyle = '#fff9d6';
        ctx.fillText(isZh ? `成功捕获！+${p.bounty}` : `CAPTURED! +${p.bounty}`, HUD_W / 2, noticeY + 37);
        ctx.restore();
      } else if (p && p.end === null) {
        const tName = TARGET_NAMES[isZh ? 'zh-CN' : 'en'][p.kind] || p.kind;
        drawChamferBox(ctx, 56, noticeY, HUD_W - 112, 64, {
          cut: 10,
          fill: 'rgba(68, 16, 20, 0.88)',
          stroke: '#ff6e64',
          accent: '#ff4242',
        });
        const hpRatio = Math.max(0, Math.min(1, p.hp / Math.max(1, p.maxHp)));
        ctx.fillStyle = 'rgba(255, 70, 70, 0.35)';
        ctx.fillRect(68, noticeY + 50, (HUD_W - 136) * hpRatio, 8);
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `800 22px ${fontFamily}`;
        ctx.fillStyle = '#fff5f2';
        ctx.fillText(
          fitText(ctx, isZh ? `悬赏${tName} +${p.bounty} · 剩余 ${Math.ceil(p.hp)} HP` : `WANTED ${tName} +${p.bounty} · ${Math.ceil(p.hp)} HP`, HUD_W - 140),
          HUD_W / 2,
          noticeY + 26,
        );
        ctx.restore();
      }

      const upcoming = nextExit(sim.distanceMeters);
      const rem = upcoming === null ? Infinity : upcoming - sim.distanceMeters;
      const rampY = noticeY + 74;
      if (sim.rampMeters > 0) {
        drawChamferBox(ctx, 110, rampY, HUD_W - 220, 48, {
          cut: 8,
          fill: 'rgba(7, 103, 78, 0.9)',
          stroke: '#ffe96b',
        });
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `800 22px ${fontFamily}`;
        ctx.fillStyle = '#fff9d6';
        ctx.fillText(
          isZh ? `驶离高速中 · 还需 ${Math.ceil(EXIT_CONFIRM_METERS - sim.rampMeters)} m` : `Exiting · ${Math.ceil(EXIT_CONFIRM_METERS - sim.rampMeters)} m`,
          HUD_W / 2,
          rampY + 24,
        );
        ctx.restore();
      } else if (rem <= 2000) {
        drawChamferBox(ctx, 130, rampY, HUD_W - 260, 48, {
          cut: 8,
          fill: 'rgba(7, 103, 78, 0.86)',
          stroke: '#ffe96b',
        });
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `700 22px ${fontFamily}`;
        ctx.fillStyle = '#ffe96b';
        ctx.fillText(
          isZh ? `↗ 前方 ${Math.ceil(rem)} m 出口结算` : `↗ Exit in ${Math.ceil(rem)} m`,
          HUD_W / 2,
          rampY + 24,
        );
        ctx.restore();
      }
    }

    // 多点触控方向键与踏板
    drawButton(ctx, d.touchLeft, '<', {
      subLabel: isZh ? '左转' : 'LEFT',
      font: `800 40px ${fontFamily}`,
      pressed: pressed.left,
    });
    drawButton(ctx, d.touchRight, '>', {
      subLabel: isZh ? '右转' : 'RIGHT',
      font: `800 40px ${fontFamily}`,
      pressed: pressed.right,
    });
    drawButton(ctx, d.touchBrake, sim.pose.brakeFailed ? (isZh ? '失灵' : 'OUT') : (isZh ? '刹车' : 'BRAKE'), {
      font: `800 28px ${fontFamily}`,
      stroke: sim.pose.brakeFailed ? '#ff5252' : 'rgba(255, 130, 110, 0.65)',
      color: sim.pose.brakeFailed ? '#ff6256' : '#ffe1dc',
      pressed: pressed.brake,
    });
    drawButton(ctx, d.touchGas, isZh ? '油门' : 'GAS', {
      font: `800 32px ${fontFamily}`,
      fill: pressed.throttle ? 'rgba(245, 217, 78, 0.85)' : 'rgba(32, 48, 62, 0.9)',
      stroke: '#f5d94e',
      color: pressed.throttle ? '#0d1926' : '#fff8d4',
      pressed: pressed.throttle,
    });
    return;
  }

  // 4. 弹层遮罩背景
  ctx.fillStyle = 'rgba(7, 14, 22, 0.68)';
  ctx.fillRect(0, 0, HUD_W, HUD_H);
  const p = layout.panel;
  drawChamferBox(ctx, p.x, p.y, p.w, p.h, {
    cut: 18,
    fill: 'rgba(14, 26, 38, 0.95)',
    stroke: 'rgba(245, 217, 78, 0.55)',
    accent: '#f5d94e',
    accentSide: 'top',
  });

  if (screen === 'paused') {
    ctx.textAlign = 'center';
    ctx.font = `900 46px ${fontFamily}`;
    ctx.fillStyle = '#f6fbff';
    ctx.fillText(isZh ? '已暂停' : 'Paused', HUD_W / 2, p.y + 78);
    const b = layout.pauseBtns;
    drawButton(ctx, b.resume, isZh ? '▶ 继续驾驶' : '▶ Resume', { font: `800 30px ${fontFamily}`, fill: '#f5d94e', color: '#0d1926' });
    drawButton(ctx, b.restart, isZh ? '↻ 重新开始' : '↻ Restart', { font: `700 28px ${fontFamily}` });
    drawButton(ctx, b.settings, isZh ? '设置' : 'Settings', { font: `700 26px ${fontFamily}` });
    drawButton(ctx, b.lang, isZh ? '中文 / EN' : 'EN / 中文', { font: `700 26px ${fontFamily}` });
    drawButton(ctx, b.bgm, opts.bgm ? (isZh ? '音乐：开' : 'BGM: On') : (isZh ? '音乐：关' : 'BGM: Off'), { font: `700 26px ${fontFamily}` });
    drawButton(ctx, b.warning, opts.warning ? (isZh ? '预警：开' : 'Warn: On') : (isZh ? '预警：关' : 'Warn: Off'), { font: `700 26px ${fontFamily}` });
    drawButton(ctx, b.home, isZh ? '返回选车首页' : 'Back to Garage', { font: `700 26px ${fontFamily}` });
    return;
  }

  if (screen === 'settings') {
    ctx.textAlign = 'center';
    ctx.font = `900 42px ${fontFamily}`;
    ctx.fillStyle = '#f6fbff';
    ctx.fillText(isZh ? '驾驶设置' : 'Settings', HUD_W / 2, p.y + 78);
    const s = layout.settingBtns;
    const onOff = (v) => (v ? (isZh ? '开' : 'ON') : (isZh ? '关' : 'OFF'));
    const slowTxt = { manual: isZh ? '手动' : 'Manual', auto: isZh ? '自动' : 'Auto', off: isZh ? '关' : 'Off' }[opts.slowMode];
    drawButton(ctx, s.warning, `${isZh ? '险情预警' : 'Hazard Warning'}：${onOff(opts.warning)}`, { font: `700 28px ${fontFamily}` });
    drawButton(ctx, s.distanceHint, `${isZh ? '车距提示' : 'Distance Hint'}：${onOff(opts.distanceHint)}`, { font: `700 28px ${fontFamily}` });
    drawButton(ctx, s.laneAssist, `${isZh ? '车道辅助线' : 'Lane Guides'}：${onOff(opts.laneAssist)}`, { font: `700 28px ${fontFamily}` });
    drawButton(ctx, s.bgm, `${isZh ? '背景音乐' : 'BGM'}：${onOff(opts.bgm)}`, { font: `700 28px ${fontFamily}` });
    drawButton(ctx, s.slowMode, `${isZh ? '慢动作模式' : 'Slow-Mo'}：${slowTxt}`, { font: `700 28px ${fontFamily}` });
    drawButton(ctx, s.back, isZh ? '返回' : 'Back', { font: `800 30px ${fontFamily}`, fill: '#f5d94e', color: '#0d1926' });
    return;
  }

  if (screen === 'controls') {
    ctx.textAlign = 'center';
    ctx.font = `900 42px ${fontFamily}`;
    ctx.fillStyle = '#f6fbff';
    ctx.fillText(isZh ? '操作说明' : 'Controls', HUD_W / 2, p.y + 78);
    const lines = isZh ? [
      '• 左下【左转 / 右转】：支持单指滑动切换',
      '• 右下【刹车 / 油门】：可与转向多点同时按住',
      '• 倒车：停稳后长按刹车挂 R 挡，踩油门回 D 挡',
      '• 警车：自带红蓝警灯和【警笛】开关',
      '• 小米 SU7：极速 320 km/h，高速自动升尾翼',
      '• 尊界 V800：超 150 摇摆，>100 刹 0.5s 即断',
      '• 逆行规则：连续逆行 2 km 会被逮捕',
      '• 碰撞巡逻警车会立即结束本局',
    ] : [
      '• Left / Right: slide thumb between arrows',
      '• Brake / Gas: multi-touch with steering',
      '• Reverse: stop and hold Brake for R gear',
      '• Police: lightbar & toggleable siren',
      '• Xiaomi SU7: 320 km/h & active rear wing',
      '• Maextro V800: sways >150, >100 0.5s brake snaps',
      '• Wrong-way 2 km leads to arrest',
      '• Hitting the patrol car ends the run',
    ];
    ctx.textAlign = 'left';
    ctx.font = `600 25px ${fontFamily}`;
    ctx.fillStyle = '#dce8f2';
    lines.forEach((line, i) => ctx.fillText(line, p.x + 34, p.y + 165 + i * 68));
    drawButton(ctx, layout.modalBack, isZh ? '返回' : 'Back', { font: `800 30px ${fontFamily}`, fill: '#f5d94e', color: '#0d1926' });
    return;
  }

  if (screen === 'records') {
    ctx.textAlign = 'center';
    ctx.font = `900 42px ${fontFamily}`;
    ctx.fillStyle = '#f6fbff';
    ctx.fillText(isZh ? '云端驾驶纪录' : 'Cloud Records', HUD_W / 2, p.y + 78);
    const best = records?.best || { score: null, distanceMeters: 0, avoided: 0 };
    ctx.font = `700 26px ${fontFamily}`;
    ctx.fillStyle = '#f5d94e';
    ctx.fillText(
      isZh
        ? `最佳分：${best.score ?? '—'}  ·  最远：${(best.distanceMeters / 1000).toFixed(2)} km  ·  避险：${best.avoided}`
        : `Best: ${best.score ?? '—'}  ·  Dist: ${(best.distanceMeters / 1000).toFixed(2)} km  ·  Avoid: ${best.avoided}`,
      HUD_W / 2,
      p.y + 150,
    );
    const recent = records?.recent || [];
    ctx.textAlign = 'left';
    ctx.font = `600 23px ${fontFamily}`;
    ctx.fillStyle = '#dce8f2';
    if (!recent.length) {
      ctx.textAlign = 'center';
      ctx.fillText(isZh ? '暂无对局记录，快去跑一局吧！' : 'No drives yet. Start driving!', HUD_W / 2, p.y + 280);
    } else {
      recent.slice(0, 8).forEach((r, i) => {
        ctx.fillText(
          `${i + 1}. [${r.grade}] ${r.score}分 · ${(r.distanceMeters / 1000).toFixed(2)}km · 车损${r.damagePct}%`,
          p.x + 36,
          p.y + 225 + i * 52,
        );
      });
    }
    drawButton(ctx, layout.modalBack, isZh ? '返回' : 'Back', { font: `800 30px ${fontFamily}`, fill: '#f5d94e', color: '#0d1926' });
    return;
  }

  if (screen === 'result' && sim?.result) {
    const res = sim.result;
    const reasonDict = END_REASON_COPY[isZh ? 'zh-CN' : 'en'];
    ctx.textAlign = 'center';
    ctx.font = `900 42px ${fontFamily}`;
    ctx.fillStyle = '#f6fbff';
    ctx.fillText(reasonDict[res.reason] || (isZh ? '对局结束' : 'Drive Ended'), HUD_W / 2, p.y + 78);

    // 大号评级徽章
    ctx.font = `italic 900 96px ${fontFamily}`;
    ctx.fillStyle = '#f5d94e';
    ctx.fillText(res.grade || 'B', HUD_W / 2, p.y + 190);
    ctx.font = `800 32px ${fontFamily}`;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(personaText || (isZh ? '高速老司机' : 'Highway Driver'), HUD_W / 2, p.y + 268);

    const stats = isZh ? [
      `综合评分：${res.score ?? 0} 分`,
      `行驶里程：${(res.distanceMeters / 1000).toFixed(2)} km`,
      `车辆损伤：${res.damagePct}%`,
      `成功避险：${res.avoidedCount} 次`,
      `最高时速：${Math.round(res.topSpeedKmh ?? 0)} km/h`,
    ] : [
      `Score: ${res.score ?? 0}`,
      `Distance: ${(res.distanceMeters / 1000).toFixed(2)} km`,
      `Damage: ${res.damagePct}%`,
      `Avoided: ${res.avoidedCount}`,
      `Top Speed: ${Math.round(res.topSpeedKmh ?? 0)} km/h`,
    ];
    ctx.font = `600 26px ${fontFamily}`;
    ctx.fillStyle = '#dce8f2';
    stats.forEach((line, i) => ctx.fillText(line, HUD_W / 2, p.y + 332 + i * 44));

    const b = layout.resultBtns;
    if (retryAvailable) {
      drawButton(ctx, b.retryIncident, isZh ? '↺ 重试最后险情' : '↺ Retry Last Hazard', { font: `700 26px ${fontFamily}`, stroke: '#70d7ff' });
    }
    drawButton(ctx, b.restart, isZh ? '▶ 再来一局' : '▶ Drive Again', { font: `800 32px ${fontFamily}`, fill: '#f5d94e', color: '#0d1926' });
    drawButton(ctx, b.home, isZh ? '返回选车首页' : 'Back to Garage', { font: `700 26px ${fontFamily}` });
  }
  void t;
}
