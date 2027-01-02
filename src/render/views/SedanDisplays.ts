import * as THREE from 'three';
import type { PlayerVehicle } from '../../core/types';
import { PLAYER_VEHICLES } from '../../core/PlayerVehicles';
import { SylphyCluster } from './SylphyCluster';

/** GLB 原有的两块屏幕共用一张小图。左侧为组合仪表，右侧是当前道路与里程。 */
export class SedanDisplays {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly texture: THREE.CanvasTexture;
  readonly material: THREE.MeshBasicMaterial;
  private cluster?: SylphyCluster;
  private lastSpeed = -1;
  private lastTrip = -1;
  private lastStatus = '';

  constructor() {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 220;
    this.ctx = canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.flipY = false;
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;
    this.material = new THREE.MeshBasicMaterial({map:this.texture, toneMapped:false});
    this.update(80,0,false);
  }

  update(
    kmh: number,
    meters: number,
    braking: boolean,
    vehicle: PlayerVehicle = 'sedan-v1',
    reversing = false,
    brakeFailed = false,
    simTime = 0,
    tireBlowout = false,
    skidding = false,
  ): void {
    const speed = Math.round(kmh), trip = Math.round(meters / 10);
    const blink = (brakeFailed || tireBlowout || skidding) ? (Math.floor(simTime * 5) % 2) : 0;
    const status = vehicle + (reversing ? 'R' : 'D') + (brakeFailed ? '!' : braking ? 'B' : '') +
      (tireBlowout ? 'T' : '') + (skidding ? 'S' : '') + blink;
    if (speed === this.lastSpeed && trip === this.lastTrip && status === this.lastStatus) return;
    this.lastSpeed = speed;
    this.lastTrip = trip;
    this.lastStatus = status;

    const g = this.ctx;
    const white = '#f5fbff', dim = '#9fb0bd', gold = '#fbd955';
    const label = (text: string, x: number, y: number, size: number, color: string, italic = false) => {
      g.fillStyle = color;
      g.font = (italic ? 'italic 700 ' : '600 ') + size + 'px "Chakra Petch","Bahnschrift",sans-serif';
      g.fillText(text,x,y);
    };
    g.textBaseline = 'middle';
    g.textAlign = 'center';
    g.fillStyle = brakeFailed && blink ? '#2b090b' : '#090e15';
    g.fillRect(0,0,1024,220);

    const gear = 1 + [38, 76, 118, 162, 208].filter(limit => speed > limit).length;
    if (vehicle === 'sedan-v1' || vehicle === 'police') {
      this.cluster ??= new SylphyCluster();
      this.cluster.draw(g, speed, gear, PLAYER_VEHICLES[vehicle].maxSpeedKmh);
      label('' + speed, 312, 92, 76, brakeFailed && blink ? '#ff9994' : white);
      label('km/h', 312, 139, 19, dim);
      label(reversing ? 'R' : 'D' + gear, 275, 35, 25, reversing ? gold : white);
      label(vehicle === 'police' ? 'POLICE' : 'G2', 349, 35, 18, '#7accad');
    } else {
      const badge = { macaron: 'MINI EV', v800: 'V800', su7: 'SU7', 'heavy-truck': 'HGV' }[vehicle];
      const drawArc = (from: number, to: number, r: number, stroke: number, color: string) => {
        g.beginPath();
        g.arc(312,345,r,from,to);
        g.strokeStyle = color;
        g.lineWidth = stroke;
        g.stroke();
      };
      const maxScale = Math.ceil(PLAYER_VEHICLES[vehicle].maxSpeedKmh / 20) * 20;
      const angle = (v: number) => 1.5 * Math.PI + (v / maxScale - 0.5) * 1.92;
      drawArc(angle(0), angle(maxScale), 312, 10, brakeFailed ? '#571c22' : '#2b3743');
      const arcColor = brakeFailed ? (blink ? '#ff2432' : '#b81d28') : speed >= 220 ? '#ff3c46' : speed > 160 ? '#ff7c3a' : gold;
      drawArc(angle(0), angle(Math.min(maxScale, speed)), 312, 10, arcColor);
      for (let i = 0; i <= maxScale; i += 10) {
        const a = angle(i);
        const primary = i % 40 === 0;
        drawArc(a - 0.003, a + 0.003, 297, primary ? 15 : 6, i >= 200 ? '#ff5b54' : i > 140 ? '#fd9260' : dim);
        if (primary) label('' + i, 312 + Math.cos(a) * 271, 345 + Math.sin(a) * 271, 18, i >= 200 ? '#ff8b80' : dim);
      }
      label('' + speed, 312, 130, 102, brakeFailed && blink ? '#ff9994' : speed >= 240 ? '#ffe169' : white, true);
      label('km/h', 166, 158, 23, dim);
      label(reversing ? 'R' : vehicle === 'su7' || vehicle === 'macaron' ? 'D' : 'D' + gear, 86, 85, 34, reversing ? gold : speed >= 200 ? '#ff8b60' : white);
      label(badge, 535, 97, badge.length > 4 ? 21 : 28, brakeFailed ? '#ff645a' : vehicle === 'su7' ? '#66e4ff' : '#7accad');
    }

    if (brakeFailed) {
      // E 彩蛋优化：尊界 V800 断刹仪表盘高亮闪烁警示灯 + 红色告警横幅
      g.fillStyle = blink ? '#e02424' : '#7a1414';
      g.fillRect(390, 136, 210, 44);
      g.strokeStyle = blink ? '#ffd859' : '#ff6b57';
      g.lineWidth = 3;
      g.strokeRect(390, 136, 210, 44);
      label('(!) BRAKE FAIL', 495, 159, 22, '#ffffff');
    } else if (braking) {
      g.strokeStyle = '#ff5448';
      g.lineWidth = 5;
      g.beginPath();
      g.arc(464,161,19,0,Math.PI*2);
      g.stroke();
      label('!',464,163,26,'#ff5448');
    } else if (tireBlowout || skidding) {
      g.fillStyle = blink ? '#d97706' : '#78350f';
      g.fillRect(408, 140, 180, 38);
      label(tireBlowout ? '(!) TIRE FLAT' : '(!) ESP SLIP', 498, 160, 20, '#fff7cc');
    }

    // 导航屏使用独立坐标，避免把速度、距离或危险提示画在风挡上。
    g.save();
    g.beginPath();
    g.rect(624,0,400,220);
    g.clip();
    g.fillStyle = '#112329';
    g.fillRect(624,0,400,220);
    g.translate(803,126);
    g.rotate(-0.28);
    for (let i = -4; i <= 4; i++) {
      g.fillStyle = '#1c333a';
      g.fillRect(i*63,-240,5,480);
      g.fillRect(-320,i*47,640,5);
    }
    g.fillStyle = '#254454';
    g.fillRect(-31,-250,62,500);
    g.fillStyle = '#507383';
    g.fillRect(-21,-250,5,500);
    g.fillStyle = '#6de0db';
    g.fillRect(9,-250,9,500);
    g.fillStyle = white;
    g.beginPath();
    g.moveTo(13,-22);
    g.lineTo(34,20);
    g.lineTo(13,12);
    g.lineTo(-8,20);
    g.closePath();
    g.fill();
    g.restore();
    g.fillStyle = '#0d7150';
    g.fillRect(642,16,58,44);
    g.fillStyle = '#c73630';
    g.fillRect(642,16,58,9);
    label('G2',671,44,24,white);
    if (brakeFailed) {
      g.fillStyle = blink ? 'rgba(210, 28, 28, 0.94)' : 'rgba(130, 18, 20, 0.9)';
      g.fillRect(624, 72, 400, 62);
      label('BRAKE LOST · COASTING', 824, 104, 24, '#fff4b8');
    }
    g.fillStyle = '#080e14df';
    g.fillRect(830,163,179,47);
    label((trip / 100).toFixed(2)+' km',920,189,28,white);
    this.texture.needsUpdate = true;
  }
}

/** 仅为游戏设计的虚构牌号。支持就地重绘蓝牌与新能源绿牌渐变，避免反复新建显存纹理。 */
export function drawPlateCanvas(canvas: HTMLCanvasElement, text: string, nev = false): void {
  const g = canvas.getContext('2d')!;
  if (nev) {
    // 中国小型新能源汽车号牌：上白下绿渐变，深色边框与深炭黑 8 位字样
    const grad = g.createLinearGradient(0, 0, 0, 162);
    grad.addColorStop(0, '#f2f7f3');
    grad.addColorStop(0.28, '#e3f3e8');
    grad.addColorStop(1, '#46c86e');
    g.fillStyle = grad;
    g.fillRect(0, 0, 512, 162);
    g.strokeStyle = '#1b3022';
    g.lineWidth = 5;
    g.beginPath();
    g.roundRect(8, 8, 496, 146, 8);
    g.stroke();
    g.fillStyle = '#141c18';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = 'bold 90px "Bahnschrift","Microsoft YaHei",sans-serif';
    g.fillText(text, 256, 88, 456);
    for (const x of [52, 460]) {
      g.fillStyle = '#5e7366';
      g.beginPath();
      g.arc(x, 21, 6, 0, Math.PI * 2);
      g.fill();
    }
  } else {
    g.fillStyle = '#114ea8';
    g.fillRect(0, 0, 512, 162);
    g.strokeStyle = '#e2ecf6';
    g.lineWidth = 5;
    g.beginPath();
    g.roundRect(8, 8, 496, 146, 8);
    g.stroke();
    g.fillStyle = '#f9fcff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = 'bold 98px "Bahnschrift","Microsoft YaHei",sans-serif';
    g.fillText(text, 256, 88, 450);
    for (const x of [52, 460]) {
      g.fillStyle = '#b6c3cb';
      g.beginPath();
      g.arc(x, 21, 6, 0, Math.PI * 2);
      g.fill();
    }
  }
}

/** 仅为游戏设计的虚构牌号。UV 沿用 glTF 左上角原点。支持标准蓝牌与新能源绿牌渐变。 */
export function plateTexture(text: string, nev = false): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 162;
  drawPlateCanvas(canvas, text, nev);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = false;
  texture.anisotropy = 4;
  return texture;
}
