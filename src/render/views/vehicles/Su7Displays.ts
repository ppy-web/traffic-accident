import * as THREE from 'three';
import type { VehiclePose } from '../../../core/types';

function panel(mesh: THREE.Mesh, width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const map = new THREE.CanvasTexture(canvas);
  map.flipY = false; // GLTFLoader 已将屏幕 UV 的原点转到左上角。
  map.colorSpace = THREE.SRGBColorSpace;
  map.generateMipmaps = false;
  map.minFilter = THREE.LinearFilter;
  mesh.material = new THREE.MeshBasicMaterial({ map, toneMapped: false, fog: false });
  return { g: canvas.getContext('2d')!, map };
}

function label(g: CanvasRenderingContext2D, value: string, x: number, y: number, size: number,
  color = '#fff', weight = 500) {
  g.font = weight + ' ' + size + 'px Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = color;
  g.fillText(value, x, y);
}

/** 两块独立的自发光屏幕。仪表按整数车速刷新，中控只在行程或档位变化时更新。 */
export class Su7Displays {
  private readonly cluster;
  private readonly media;
  private readonly vehicle = new Image();
  private readonly preview = document.createElement('canvas');
  private paint = '';
  private previewPaint?: string;
  private lastCluster = '';
  private lastMedia = '';

  constructor(cluster: THREE.Mesh, media: THREE.Mesh, thumbnail: string) {
    this.cluster = panel(cluster, 512, 180);
    this.media = panel(media, 544, 352);
    this.vehicle.onload = () => { this.lastMedia = ''; };
    this.vehicle.src = thumbnail;
  }

  setPaint(hex: string): void {
    if (this.paint === hex) return;
    this.paint = hex;
    this.lastMedia = '';
  }

  /** 只在进入驾驶舱后换色一次。按原车蓝漆的色差保留车窗、轮毂和高光。 */
  private vehiclePreview(): CanvasImageSource {
    if (!this.paint) return this.vehicle;
    if (this.previewPaint === this.paint) return this.preview;
    const width = this.preview.width = this.vehicle.naturalWidth;
    const height = this.preview.height = this.vehicle.naturalHeight;
    const g = this.preview.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(this.vehicle, 0, 0);
    const pixels = g.getImageData(0, 0, width, height);
    const data = pixels.data;
    const color = new THREE.Color(this.paint).convertLinearToSRGB();
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i]!, green = data[i + 1]!, b = data[i + 2]!;
      const chroma = b - r;
      if (chroma <= 36 || b - green < 12 || green <= r) continue;
      const mask = THREE.MathUtils.smoothstep(chroma, 36, 76);
      data[i] = r + color.r * chroma * mask;
      data[i + 1] = THREE.MathUtils.lerp(green, r + color.g * chroma, mask);
      data[i + 2] = THREE.MathUtils.lerp(b, r + color.b * chroma, mask);
    }
    g.putImageData(pixels, 0, 0);
    this.previewPaint = this.paint;
    return this.preview;
  }

  update(pose: VehiclePose, meters: number): void {
    const speed = Math.round(Math.abs(pose.speedKmh));
    const gear = pose.reversing ? 'R' : 'D';
    const warning = pose.brakeFailed ? 'BRAKE' : pose.tireBlowout ? 'TIRE' : pose.skidding ? 'ESC' : '';
    const state = [speed, gear, warning, pose.braking].join('.');
    if (state !== this.lastCluster) {
      this.lastCluster = state;
      const {g, map} = this.cluster;
      const backdrop = g.createLinearGradient(0, 0, 0, 180);
      backdrop.addColorStop(0, '#070b14');
      backdrop.addColorStop(1, '#142438');
      g.fillStyle = backdrop;
      g.fillRect(0, 0, 512, 180);
      label(g, gear, 62, 74, 52, '#69e6ff', 700);
      label(g, String(speed), 256, 68, 104, '#fff', 600);
      label(g, 'km/h', 256, 132, 25, '#aec4d8');
      label(g, warning || (pose.braking ? 'BRK' : 'MAX'), 440, 74, 30,
        warning || pose.braking ? '#ff714e' : '#b8d3f4', 600);
      g.fillStyle = '#394e62';
      g.fillRect(28, 155, 456, 8);
      g.fillStyle = pose.braking ? '#ff714e' : '#42cfff';
      g.fillRect(28, 155, 456 * Math.min(1, speed / 320), 8);
      map.needsUpdate = true;
    }
    const trip = (Math.max(0, meters) / 1000).toFixed(1);
    if (this.lastMedia !== trip + gear) {
      this.lastMedia = trip + gear;
      this.drawMedia(trip, gear);
    }
  }

  private drawMedia(trip: string, gear: string): void {
    const {g, map} = this.media;
    const sky = g.createLinearGradient(0, 0, 0, 300);
    sky.addColorStop(0, '#4373a7');
    sky.addColorStop(.49, '#e3f3ff');
    sky.addColorStop(.54, '#accee5');
    sky.addColorStop(1, '#e0e8f0');
    g.fillStyle = sky;
    g.fillRect(0, 0, 544, 300);
    for (const [i, ridge] of [
      [116, 127, 94, 122, 113, 139, 114, 106, 83, 101, 65, 90],
      [97, 117, 133, 114, 139, 125, 148, 133, 122, 102, 119, 98],
      [119, 141, 145, 139, 151, 142, 145, 154, 144, 126, 132, 121],
    ].entries()) {
      g.fillStyle = ['#a2c1da', '#789fc2', '#537ea5'][i]!;
      g.beginPath();
      g.moveTo(0, 160);
      ridge.forEach((y, n) => g.lineTo(50 * n, y));
      g.lineTo(550, 160);
      g.fill();
    }
    label(g, 'SU7 Max', 88, 39, 31, '#fff', 600);
    label(g, trip + ' km', 444, 39, 27);
    if (this.vehicle.naturalWidth) {
      g.fillStyle = '#23476850';
      g.beginPath();
      g.ellipse(276, 231, 146, 20, -.08, 0, Math.PI * 2);
      g.fill();
      g.drawImage(this.vehiclePreview(), 66, 92, 412, 189);
    }
    g.fillStyle = '#102037';
    g.fillRect(0, 290, 544, 62);
    label(g, gear, 39, 322, 31, '#65ebff', 700);
    label(g, '22°', 118, 322, 26);
    label(g, '22°', 472, 322, 26);
    for (const [i, color] of ['#5185ef', '#24b8ab', '#ed754c', '#75879d'].entries()) {
      const x = 195 + i * 53;
      g.fillStyle = color;
      g.beginPath();
      g.roundRect(x - 17, 304, 35, 35, 10);
      g.fill();
      label(g, ['➤', '◉', '♫', '⚙'][i]!, x, 322, 21);
    }
    map.needsUpdate = true;
  }
}
