// 安全圆角矩形路径（不触碰 CanvasRenderingContext2D.prototype，兼容抖音小游戏宿主）
export function traceRoundRect(ctx, x, y, w, h, r) {
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, r);
    return;
  }
  const rad = Array.isArray(r) ? r : [r || 0, r || 0, r || 0, r || 0];
  const clamp = (v) => Math.max(0, Math.min(v || 0, Math.abs(w) / 2, Math.abs(h) / 2));
  const [tl, tr, br, bl] = [clamp(rad[0]), clamp(rad[1]), clamp(rad[2]), clamp(rad[3])];
  ctx.moveTo(x + tl, y);
  ctx.lineTo(x + w - tr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + tr);
  ctx.lineTo(x + w, y + h - br);
  ctx.quadraticCurveTo(x + w, y + h, x + w - br, y + h);
  ctx.lineTo(x + bl, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - bl);
  ctx.lineTo(x, y + tl);
  ctx.quadraticCurveTo(x, y, x + tl, y);
  ctx.closePath();
}

export const HUD_W = 720;
export const HUD_H = 1560;

export function drawChamferRect(ctx, x, y, w, h, cut = 14) {
  const c = Math.max(0, Math.min(cut, w * 0.4, h * 0.4));
  ctx.beginPath();
  ctx.moveTo(x + c, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + h - c);
  ctx.lineTo(x + w - c, y + h);
  ctx.lineTo(x, y + h);
  ctx.lineTo(x, y + c);
  ctx.closePath();
}

export function drawChamferBox(ctx, x, y, w, h, opts = {}) {
  const {
    cut = 14,
    fill = 'rgba(18, 32, 46, 0.84)',
    stroke = 'rgba(218, 236, 250, 0.34)',
    lineWidth = 2,
    accent = null,
    accentSide = 'bottom',
  } = opts;
  ctx.save();
  drawChamferRect(ctx, x, y, w, h, cut);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke && lineWidth > 0) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
  if (accent) {
    ctx.fillStyle = accent;
    if (accentSide === 'left') ctx.fillRect(x, y + cut, 5, Math.max(0, h - cut));
    else if (accentSide === 'top') ctx.fillRect(x + cut, y, Math.max(0, w - cut), 5);
    else ctx.fillRect(x, y + h - 5, Math.max(0, w - cut), 5);
  }
  ctx.restore();
}

export function drawButton(ctx, rect, label, opts = {}) {
  const {
    font = '700 30px sans-serif',
    fill = 'rgba(18, 32, 46, 0.86)',
    stroke = 'rgba(218, 236, 250, 0.36)',
    color = '#f4f9fc',
    accent = null,
    cut = 14,
    subLabel = null,
    subColor = '#dce8f2',
    subFont = '600 20px sans-serif',
    pressed = false,
    lineWidth = 2,
  } = opts;
  const x = rect.x + (pressed ? 1 : 0);
  const y = rect.y + (pressed ? 2 : 0);
  drawChamferBox(ctx, x, y, rect.w, rect.h, {
    cut,
    fill: pressed ? 'rgba(245, 217, 78, 0.35)' : fill,
    stroke: pressed ? '#f5d94e' : stroke,
    lineWidth,
    accent,
  });
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (subLabel) {
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.fillText(label, x + rect.w / 2, y + rect.h * 0.40);
    ctx.font = subFont;
    ctx.fillStyle = subColor;
    ctx.fillText(subLabel, x + rect.w / 2, y + rect.h * 0.72);
  } else {
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.fillText(label, x + rect.w / 2, y + rect.h / 2 + 1);
  }
  ctx.restore();
}

export function drawBrandHeader(ctx, cx, topY, fontFamily, subtitle = 'CRITICAL DISTANCE') {
  ctx.save();
  // 双黄斜杠品牌徽标
  ctx.fillStyle = '#f5d94e';
  const sx = cx - 34;
  const sy = topY;
  ctx.beginPath();
  ctx.moveTo(sx + 12, sy); ctx.lineTo(sx + 32, sy); ctx.lineTo(sx + 20, sy + 42); ctx.lineTo(sx, sy + 42);
  ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(sx + 44, sy); ctx.lineTo(sx + 64, sy); ctx.lineTo(sx + 52, sy + 42); ctx.lineTo(sx + 32, sy + 42);
  ctx.closePath(); ctx.fill();

  // 主标题（带深色立体投影）
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.font = `italic 900 84px ${fontFamily}`;
  ctx.fillStyle = 'rgba(8, 16, 24, 0.72)';
  ctx.fillText('临界车距', cx + 4, topY + 62);
  ctx.fillStyle = '#f6fbff';
  ctx.fillText('临界车距', cx, topY + 58);

  // 副标题
  ctx.font = `italic 800 26px ${fontFamily}`;
  ctx.fillStyle = 'rgba(8, 16, 24, 0.65)';
  ctx.fillText(subtitle, cx + 2, topY + 158);
  ctx.fillStyle = '#f5d94e';
  ctx.fillText(subtitle, cx, topY + 156);
  ctx.restore();
}

export function hitRect(px, py, rect) {
  return !!rect && px >= rect.x && px <= rect.x + rect.w && py >= rect.y && py <= rect.y + rect.h;
}

export function fitText(ctx, text, maxWidth) {
  if (!text) return '';
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(out + '…').width > maxWidth) {
    out = out.slice(0, -1);
  }
  return out + '…';
}
