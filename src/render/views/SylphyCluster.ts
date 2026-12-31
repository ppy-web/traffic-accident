/** 轩逸仪表占共用屏幕贴图的左侧 624 × 220。两只表盘避开方向盘上缘和轮心。 */
const tach = 162;
const speedo = 462;
const axisY = 105;
const angle = (fraction: number) => Math.PI * (.75 + 1.5 * Math.min(1, Math.max(0, fraction)));

function dial(g: CanvasRenderingContext2D, x: number, limit: number, step: number, unit: string) {
  g.save();
  g.translate(x, axisY);
  const rim = g.createLinearGradient(0, -87, 0, 87);
  rim.addColorStop(0, '#cbd7dc');
  rim.addColorStop(.5, '#343a41');
  rim.addColorStop(1, '#87979f');
  g.strokeStyle = rim;
  g.lineWidth = 5;
  g.beginPath();
  g.arc(0, 0, 86, 0, 2 * Math.PI);
  g.stroke();

  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = 'italic 700 14px Bahnschrift, sans-serif';
  for (let i = 0; i <= limit; i += step / 4) {
    const a = angle(i / limit);
    const major = i % step === 0;
    const inner = major ? 69 : 76;
    const dx = Math.cos(a), dy = Math.sin(a);
    g.strokeStyle = x === tach && i >= 6.5 ? '#ff3d2f' : major ? '#ffffff' : '#a5b2bf';
    g.lineWidth = major ? 3 : 1.5;
    g.beginPath();
    g.moveTo(82 * dx, 82 * dy);
    g.lineTo(inner * dx, inner * dy);
    g.stroke();
    if (major) {
      g.fillStyle = '#eef7ff';
      g.fillText(String(i), 56 * dx, 56 * dy);
    }
  }
  g.fillStyle = '#b8c4ce';
  g.font = 'italic 600 11px Bahnschrift, sans-serif';
  g.fillText(unit, 0, -28);
  g.restore();
}

function needle(g: CanvasRenderingContext2D, x: number, fraction: number) {
  g.save();
  g.translate(x, axisY);
  g.rotate(angle(fraction));
  g.fillStyle = '#fcffff';
  g.beginPath();
  g.moveTo(-9, -3.2);
  g.lineTo(76, -1);
  g.lineTo(76, 1);
  g.lineTo(-9, 3.2);
  g.fill();
  g.fillStyle = '#45535e';
  g.beginPath();
  g.arc(0, 0, 8, 0, 2 * Math.PI);
  g.fill();
  g.restore();
}

/** 刻度仅在切换量程时重新绘制。转速随模拟挡位估算，不参与车辆物理。 */
export class SylphyCluster {
  private readonly face = document.createElement('canvas');
  private limit = 0;

  constructor() {
    this.face.width = 624;
    this.face.height = 220;
  }

  draw(g: CanvasRenderingContext2D, speed: number, gear: number, maxSpeed: number) {
    const limit = Math.max(240, maxSpeed);
    if (this.limit !== limit) {
      this.limit = limit;
      const ctx = this.face.getContext('2d')!;
      ctx.clearRect(0, 0, this.face.width, this.face.height);
      dial(ctx, tach, 8, 1, '×1000 r/min');
      dial(ctx, speedo, limit, 20, 'km/h');
    }
    g.drawImage(this.face, 0, 0);
    const rpm = 780 + 87 * speed / (.65 + gear * .58);
    needle(g, tach, rpm / 8000);
    needle(g, speedo, speed / limit);
  }
}
