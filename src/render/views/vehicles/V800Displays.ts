import type { Mesh } from 'three';
import type { VehiclePose } from '../../../core/types';
import { label, panel } from './InstrumentPanel';

const ivory = '#ffedd1';
const gold = '#efbd77';

/** 连屏共用一张贴图。远山、霞光和控制栏只在初始化时绘制。 */
function panorama() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 288;
  const g = canvas.getContext('2d')!;
  const sky = g.createLinearGradient(0, 0, 0, 288);
  sky.addColorStop(0, '#4f3940');
  sky.addColorStop(.38, '#df9261');
  sky.addColorStop(.55, '#ffdd9d');
  sky.addColorStop(1, '#693f30');
  g.fillStyle = sky;
  g.fillRect(0, 0, 1024, 288);
  const sun = g.createRadialGradient(850, 114, 18, 850, 114, 158);
  sun.addColorStop(0, '#fff9ce');
  sun.addColorStop(.035, '#ffd89c9c');
  sun.addColorStop(1, '#ffb16300');
  g.fillStyle = sun;
  g.fillRect(545, 0, 479, 288);
  for (let layer = 0; layer < 5; layer++) {
    g.beginPath();
    g.moveTo(0, 288);
    for (let x = 0; x <= 1024; x += 4) {
      const u = x + 443 * layer;
      const y = 138 + 22 * layer + 20 * Math.cos(u * .015) + 11 * Math.sin(u * .036) +
        4 * Math.sin(u * .11) + 1.4 * Math.sin(u * .36);
      g.lineTo(x, y);
    }
    g.lineTo(1024, 288);
    g.fillStyle = ['#cc8455', '#a45a3f', '#784338', '#4f3031', '#301e22'][layer]!;
    g.fill();
  }
  g.fillStyle = '#130f14';
  g.fillRect(505, 0, 14, 288);
  label(g, 'M A E X T R O', 773, 53, 24, ivory);
  label(g, 'V 8 0 0', 773, 240, 24, ivory);
  g.fillStyle = '#140f17d8';
  g.fillRect(0, 235, 505, 53);
  label(g, '22°', 55, 263, 23);
  label(g, '22°', 452, 263, 23);
  for (let i = 0; i < 4; i++) {
    g.fillStyle = ['#587d97','#a9664d','#7f7a69','#42525a'][i]!;
    g.beginPath();
    g.roundRect(159 + 53*i, 245, 32, 32, 8);
    g.fill();
    label(g, ['➤','◉','✦','⚙'][i]!, 175 + 53*i, 261, 21);
  }
  return canvas;
}

export class V800Displays {
  private readonly instruments;
  private readonly cinema;
  private readonly landscape = panorama();
  private lastGauge = '';
  private lastTrip = '';

  constructor(cluster: Mesh, media: Mesh) {
    this.instruments = panel(cluster, 600, 248);
    this.cinema = panel(media, 1024, 288);
  }

  update(pose: VehiclePose, meters: number): void {
    const speed = Math.round(Math.abs(pose.speedKmh));
    const gear = pose.reversing ? 'R' : 'D';
    const warning = pose.brakeFailed ? 'BRAKE !' : pose.tireBlowout ? 'TIRE !' : pose.skidding ? 'ESC' : '';
    const status = warning || (pose.braking ? 'BRK' : 'V800');
    const key = speed + gear + status;
    if (key !== this.lastGauge) {
      this.lastGauge = key;
      const {g, map} = this.instruments;
      g.fillStyle = '#0d0c12';
      g.fillRect(0, 0, 600, 248);
      for (const side of [-1,1]) {
        const x = 300 + 202 * side;
        for (let i = 0; i < 3; i++) {
          g.strokeStyle = ['#593e30', '#90684d', gold][i]!;
          g.lineWidth = i === 2 ? 4 : 2;
          g.beginPath();
          g.arc(x, 130, 77 + i * 6, Math.PI*.8, Math.PI*(i === 2 ? .8+1.4*speed/220 : 2.2));
          g.stroke();
        }
      }
      label(g, String(speed), 300, 115, 123, '#fff', 600);
      label(g, 'km/h', 300, 196, 27, ivory);
      label(g, gear, 98, 132, 59, gold, 600);
      label(g, status, 502, 132, warning ? 31 : 34, warning ? '#ff6640' : ivory, 600);
      map.needsUpdate = true;
    }
    const distance = (Math.max(0, meters)/1000).toFixed(2);
    if (this.lastTrip === distance + gear + warning) return;
    this.lastTrip = distance + gear + warning;
    const {g, map} = this.cinema;
    g.drawImage(this.landscape, 0, 0);
    label(g, 'MAEXTRO   |   V800', 251, 42, 26, ivory, 600);
    g.fillStyle = '#211920b5';
    g.beginPath();
    g.roundRect(47, 77, 408, 124, 20);
    g.fill();
    label(g, warning || distance + ' km', 269, 140, 42, warning ? '#ff957d' : '#fff', 600);
    label(g, gear, 411, 140, 44, gold);
    map.needsUpdate = true;
  }
}
