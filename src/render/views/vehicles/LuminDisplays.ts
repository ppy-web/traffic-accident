import type { Mesh } from 'three';
import type { VehiclePose } from '../../../core/types';
import { PLAYER_VEHICLES } from '../../../core/PlayerVehicles';
import { label, panel } from './InstrumentPanel';

const cyan = '#4ec7ff';
const ice = '#a8e6ff';
const emerald = '#5ee88b';

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** 长安 Lumin 7 英寸全液晶仪表 + 10.25 英寸悬浮中控屏。 */
export class LuminDisplays {
  private readonly instruments;
  private last = '';

  constructor(cluster: Mesh, media: Mesh) {
    this.instruments = panel(cluster, 600, 360);
    const { g, map } = panel(media, 640, 320);

    // 10.25" Lumin infotainment home desktop matching production UI.
    const bg = g.createLinearGradient(0, 0, 0, 320);
    bg.addColorStop(0, '#0a1219');
    bg.addColorStop(1, '#121c24');
    g.fillStyle = bg;
    g.fillRect(0, 0, 640, 320);

    // Top status bar
    label(g, '4G  BT  12:21', 555, 22, 16, '#c5d6e2', 600);

    // Four rounded frosted-glass feature tiles: Music, Radio, Navigation, Phone + Smart Link
    const tiles: readonly [number, number, number, number, string, string, string, string][] = [
      [28, 46, 136, 206, '音乐', '♫', '#2bb8f5', '播放中'],
      [176, 46, 136, 206, '电台', 'FM', '#f26a5a', '云听'],
      [324, 46, 136, 206, '导航', '➤', '#47a6ff', '互联导航'],
      [472, 46, 140, 96, '电话', '☎', '#f0829c', ''],
      [472, 156, 140, 96, '智慧互联', 'A', '#f5b83d', ''],
    ];
    for (const [x, y, w, h, title, icon, accent, sub] of tiles) {
      roundRect(g, x, y, w, h, 14);
      g.fillStyle = 'rgba(255,255,255,0.065)';
      g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.12)';
      g.lineWidth = 1.5;
      g.stroke();

      g.textAlign = 'left';
      g.fillStyle = '#dce8f0';
      g.font = '600 17px "Segoe UI","PingFang SC",sans-serif';
      g.fillText(title, x + 14, y + 24);

      const cx = x + w * .5;
      const cy = h > 140 ? y + 102 : y + 58;
      g.beginPath();
      g.arc(cx, cy, h > 140 ? 30 : 20, 0, Math.PI * 2);
      g.fillStyle = accent + '30';
      g.fill();
      label(g, icon, cx, cy + 2, h > 140 ? 30 : 22, accent, 700);
      if (sub) label(g, sub, cx, y + 170, 15, '#9cb6c7', 500);
    }

    // Bottom-left chamfered 'lumin' home badge matching real console
    g.beginPath();
    g.moveTo(28, 304);
    g.lineTo(28, 270);
    g.lineTo(132, 270);
    g.lineTo(152, 304);
    g.closePath();
    g.fillStyle = '#273540';
    g.fill();
    label(g, 'lumin', 84, 288, 22, '#f2f7fa', 700);
    // Page indicator pills
    g.fillStyle = '#ffffff';
    g.fillRect(298, 286, 20, 4);
    g.fillStyle = '#536878';
    g.fillRect(326, 286, 14, 4);
    map.needsUpdate = true;
  }

  update(pose: VehiclePose, meters: number) {
    const speed = Math.round(pose.speedKmh);
    const maxKmh = PLAYER_VEHICLES.lumin.maxSpeedKmh;
    const pwr = Math.min(100, Math.round((speed / maxKmh) * 100));
    const trip = (Math.max(0, meters) / 1000).toFixed(1);
    const range = Math.max(12, Math.round(210 - Math.max(0, meters) / 600));
    const soc = Math.max(15, Math.min(99, Math.round(range / 2.1)));
    const warning = pose.tireBlowout ? 'TIRE' : pose.skidding ? 'ESC' : pose.braking ? 'BRAKE' : 'READY';
    const gear = pose.reversing ? 'R' : 'D';
    const key = [speed, trip, gear, warning].join('/');
    if (key === this.last) return;
    this.last = key;

    const { g, map } = this.instruments;
    g.fillStyle = '#040a12';
    g.fillRect(0, 0, 600, 360);

    // Iconic Lumin glowing cyan left & right curved bracket rails
    g.strokeStyle = cyan;
    g.lineWidth = 6;
    g.shadowColor = cyan;
    g.shadowBlur = 12;
    g.beginPath();
    g.moveTo(115, 42);
    g.lineTo(66, 42);
    g.quadraticCurveTo(38, 42, 38, 72);
    g.lineTo(38, 288);
    g.quadraticCurveTo(38, 318, 66, 318);
    g.lineTo(115, 318);
    g.stroke();

    g.beginPath();
    g.moveTo(485, 42);
    g.lineTo(534, 42);
    g.quadraticCurveTo(562, 42, 562, 72);
    g.lineTo(562, 288);
    g.quadraticCurveTo(562, 318, 534, 318);
    g.lineTo(485, 318);
    g.stroke();
    g.shadowBlur = 0;

    // Signature top white winged motif from real 7" Lumin cluster
    g.strokeStyle = '#d4ecff';
    g.lineWidth = 2.4;
    for (const dy of [0, 6]) {
      g.beginPath();
      g.moveTo(192 + dy * 2, 56 + dy);
      g.lineTo(246, 56 + dy);
      g.lineTo(266, 68 + dy);
      g.lineTo(334, 68 + dy);
      g.lineTo(354, 56 + dy);
      g.lineTo(408 - dy * 2, 56 + dy);
      g.stroke();
    }

    // Left block: large glowing blue digital speed readout + km/h + gear
    label(g, String(speed), 178, 174, 114, speed >= 150 ? '#ffd26b' : cyan, 700);
    label(g, 'km/h', 252, 206, 22, '#cce4f5', 600);
    g.fillStyle = cyan;
    g.fillRect(108, 232, 134, 3);
    label(g, gear, 94, 174, 42, gear === 'R' ? '#ff9f43' : emerald, 700);
    label(g, warning, 175, 266, 20, warning === 'READY' ? emerald : '#ff6f59', 700);

    // Right block: remaining range km, %PWR meter, battery % + segmented green bar & trip
    label(g, range + ' km', 352, 152, 27, '#f2f9ff', 700);
    label(g, pwr + '% PWR', 488, 154, 20, ice, 600);
    label(g, soc + '%', 352, 208, 34, '#f2f9ff', 700);

    // Battery frame with 8 glowing green cells
    g.strokeStyle = '#d4e8f7';
    g.lineWidth = 2.5;
    roundRect(g, 408, 190, 110, 34, 6);
    g.stroke();
    g.fillStyle = '#d4e8f7';
    g.fillRect(518, 200, 7, 14);
    const lit = Math.round((soc / 100) * 8);
    for (let i = 0; i < 8; i++) {
      g.fillStyle = i < lit ? emerald : '#1e3342';
      g.fillRect(414 + i * 12.5, 196, 9, 22);
    }
    label(g, 'TRIP ' + trip + ' km', 432, 264, 20, '#a8cbe0', 600);

    // Bottom centre cute top-down white car status icon
    roundRect(g, 286, 284, 28, 44, 8);
    g.fillStyle = '#eaf6ff';
    g.fill();
    g.fillStyle = '#091826';
    g.fillRect(291, 294, 18, 12);
    g.fillRect(292, 312, 16, 8);

    map.needsUpdate = true;
  }
}
