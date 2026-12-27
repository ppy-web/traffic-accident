import type { Result } from '../../core/model';
import { personaValues, pickArcadePersona } from '../../core/scoring/ArcadePersonas';
import type { I18n } from '../i18n/I18n';
import { vehicles } from '../i18n/VehicleNames';

const width = 1080, height = 1920;
const ink = '#081522', white = '#f4fcff', yellow = '#ffdc4a', mint = '#88ffd7', mist = '#adc5d8';
const family = '"Chakra Petch", system-ui, "PingFang SC", "Microsoft YaHei UI", sans-serif';
type Context = CanvasRenderingContext2D;

export interface PosterRun {
  day: string;
  seed: number;
  daily: boolean;
}

function label(ctx: Context, value: string, x: number, y: number, size: number, color: string, maxWidth: number,
  style = '600', align: CanvasTextAlign = 'left'): void {
  ctx.fillStyle = color;
  ctx.font = style + ' ' + size + 'px ' + family;
  ctx.textAlign = align;
  ctx.fillText(value, x, y, maxWidth);
}

function path(ctx: Context, color: string, ...points: number[]): void {
  ctx.beginPath();
  for (let i = 0; i < points.length; i += 2) ctx.lineTo(points[i]!, points[i + 1]!);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

/** 小幅倾斜的高速公路标记，与首页切角保持一致。 */
function emblem(ctx: Context): void {
  path(ctx, yellow, 74, 132, 103, 65, 131, 65, 116, 132);
  path(ctx, yellow, 136, 132, 143, 65, 170, 65, 180, 132);
  path(ctx, white, 125, 130, 127, 113, 133, 113, 131, 130);
  path(ctx, white, 133, 99, 135, 86, 139, 86, 137, 99);
}

function gradeSeal(ctx: Context, grade: string, caption: string): void {
  ctx.save();
  ctx.translate(893, 343);
  ctx.rotate(-.13);
  const frame = new Path2D('M -94 -112 H 112 V 94 L 94 112 H -112 V -94 Z');
  ctx.fillStyle = ink;
  ctx.fill(frame);
  ctx.strokeStyle = yellow;
  ctx.lineWidth = 8;
  ctx.stroke(frame);
  ctx.scale(.9, .9);
  ctx.lineWidth = 2.5;
  ctx.stroke(frame);
  label(ctx, grade, -8, 35, 175, yellow, 186, 'italic 700', 'center');
  label(ctx, caption, 0, 84, 30, yellow, 170, '600', 'center');
  ctx.restore();
}

/** 车身使用本局 3D 模型。背景在本地绘制，地平线和渐变延伸到画布边缘。 */
function road(ctx: Context): void {
  const sky = ctx.createLinearGradient(0, 320, 0, 1200);
  sky.addColorStop(0, ink);
  sky.addColorStop(.27, '#153556');
  sky.addColorStop(.44, '#4d88ac');
  sky.addColorStop(.48, '#a3f2ed');
  sky.addColorStop(.49, '#365877');
  sky.addColorStop(.76, '#152c42');
  sky.addColorStop(1, ink);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 320, width, 880);
  for (let i = 0; i < 2; i++) {
    ctx.save();
    if (i) { ctx.translate(width, 0); ctx.scale(-1, 1); }
    for (let j = 0; j < 21; j++) {
      const x = 28 * j, h = (1 - j / 21) * (75 + (j * 31 + i * 19) % 97);
      ctx.fillStyle = '#2b4c68';
      ctx.fillRect(x, 750 - h, 30, h);
      ctx.fillStyle = '#84cfff88';
      for (let k = 0; k < (h - 35) / 14; k++) ctx.fillRect(x + 5, 765 - h + k * 14, 17, 3);
    }
    path(ctx, '#1a334d', 0, 646, 540, 745, 540, 775, 0, 802);
    path(ctx, '#73e7ff', 0, 658, 540, 746, 540, 749, 0, 673);
    path(ctx, '#f6ffff', 0, 711, 523, 749, 523, 752, 0, 715);
    path(ctx, '#ffd95b', 0, 775, 540, 752, 540, 755, 0, 785);
    path(ctx, '#a6e9ff66', 0, 1008, 540, 753, 540, 757, 0, 1042);
    path(ctx, '#abecff33', 0, 906, 540, 753, 540, 755, 0, 915);
    ctx.restore();
  }
  ctx.save();
  ctx.translate(540, 958);
  ctx.scale(1, .24);
  const shadow = ctx.createRadialGradient(0, 0, 5, 0, 0, 520);
  shadow.addColorStop(0, '#000610ef');
  shadow.addColorStop(.74, '#020a12aa');
  shadow.addColorStop(1, '#020a1200');
  ctx.fillStyle = shadow;
  ctx.fillRect(-530, -530, 1060, 1060);
  ctx.restore();
}

/** 中文按字、英文按词换行。极长评语在三行内自适应，保留下方里程栏。 */
function comment(ctx: Context, value: string, english: boolean): void {
  const words = english ? value.split(/\s+/) : Array.from(value);
  const lines: string[] = [];
  let size = 38;
  do {
    ctx.font = '600 ' + size + 'px ' + family;
    lines.length = 0;
    let line = '';
    for (const word of words) {
      const next = line + (english && line ? ' ' : '') + word;
      if (ctx.measureText(next).width > 924 && !/^[，。！？、]/.test(word)) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    lines.push(line);
    if (lines.length <= 3) break;
    size -= 2;
  } while (size >= 26);
  lines.forEach((line, index) => label(ctx, line, 76, 1382 + index * 50, size, '#dbe9f5', 928));
}

function draw(ctx: Context, car: HTMLCanvasElement, r: Result, run: PosterRun, lang: I18n): void {
  const english = lang.current === 'en';
  const t = (key: string) => lang.t(key);
  const hero = pickArcadePersona(r), values = personaValues(r);
  const arcade = r.gameMode === 'arcade';
  const score = arcade ? r.judgeScore ?? r.funScore : r.score;
  ctx.fillStyle = ink;
  ctx.fillRect(0, 0, width, height);
  road(ctx);
  emblem(ctx);
  label(ctx, t('posterBrand'), 205, 122, 57, white, 555, 'italic 700');
  path(ctx, run.daily ? mint : white, 817, 64, 1004, 64, 1004, 132, 789, 132);
  label(ctx, t(run.daily ? 'dailyChallenge' : arcade ? 'modeArcade' : 'modeClassic'), 906, 111, 34,
    ink, 166, '700', 'center');
  ctx.fillStyle = '#8cb9dd66';
  ctx.fillRect(76, 178, 928, 2);
  label(ctx, t(arcade ? 'funScoreTitle' : 'totalScore'), 76, 270, 42, mist, 610);
  label(ctx, (score ?? 0).toLocaleString(lang.current), 65, 455, 216, yellow, 660, 'italic 700');
  gradeSeal(ctx, r.grade!, t('posterGrade'));
  ctx.drawImage(car, 0, 450, width, 720);
  label(ctx, t(vehicles[r.vehicle ?? 'sedan-v1']), 76, 1142, 43, white, 610, 'italic 700');
  label(ctx, t('damage') + '  ' + Math.round(r.damagePct) + '%', 1004, 1141, 35, mist, 290, '600', 'right');
  ctx.fillStyle = '#8cb9dd66';
  ctx.fillRect(76, 1184, 928, 2);
  for (let i = 0; i < 3; i++) {
    const x = 76 + i * 25;
    path(ctx, yellow, x, 1304, x + 24, 1233, x + 40, 1233, x + 16, 1304);
  }
  label(ctx, t(hero.titleKey), 191, 1304, 86, white, 805, 'italic 700');
  comment(ctx, lang.t(hero.noteKey, values), english);
  const data = [
    [t('distance'), (r.distanceMeters / 1000).toFixed(2), 'KM'],
    [t('topSpeedTitle'), String(Math.round(values.speed)), 'KM/H'],
    [t(arcade ? 'judgeCaptures' : 'avoided'), String(arcade ? r.captureCount ?? 0 : r.avoidedCount), ''],
  ] as const;
  for (const [index, [title, value, unit]] of data.entries()) {
    const x = 76 + 322 * index;
    ctx.fillStyle = '#8cb9dd66';
    ctx.fillRect(x, 1548, 284, 3);
    ctx.fillStyle = yellow;
    ctx.fillRect(x, 1548, 56, 4);
    label(ctx, title, x, 1614, 34, mist, 280);
    label(ctx, value, x - 3, 1710, 79, white, 282, 'italic 700');
    label(ctx, unit, x, 1762, 30, mist, 282);
  }
  const day = run.day;
  label(ctx, day.slice(0, 4) + '.' + day.slice(4, 6) + '.' + day.slice(6), 76, 1860, 35, mist, 250);
  label(ctx, t('posterSeed') + '  ' + run.seed, 1004, 1860, 35, mint, 415, '600', 'right');
  ctx.fillStyle = '#8cb9dd66';
  ctx.fillRect(349, 1847, 205, 2);
}

export async function saveResultPoster(car: HTMLCanvasElement, result: Result, run: PosterRun, i18n: I18n): Promise<void> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw Error('Canvas unavailable');
  draw(ctx, car, result, run, i18n);
  const png = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!png) throw Error('PNG unavailable');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(png);
  a.download = 'highway-judge-' + run.day + '-' + (result.vehicle ?? 'sedan-v1') + '.png';
  a.target = '_blank';
  a.rel = 'noopener';
  document.body.append(a);
  try { a.click(); }
  finally {
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
  }
}
