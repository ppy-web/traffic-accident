import type { Mesh } from 'three';
import type { VehiclePose } from '../../../core/types';
import { label, panel } from './InstrumentPanel';

const cream = '#fff1ba';
const amber = '#ffaf35';
const angle = (t: number) => Math.PI * (.76 + 1.48*t);

function needle(g: CanvasRenderingContext2D, x: number, y: number, radius: number, t: number) {
  g.save();
  g.translate(x, y);
  g.rotate(angle(Math.min(1,t)));
  g.fillStyle = '#ff492f';
  g.beginPath();
  g.moveTo(-radius*.19,-radius*.065);
  g.lineTo(radius,0);
  g.lineTo(-radius*.19,radius*.065);
  g.fill();
  g.fillStyle = '#889499';
  g.beginPath();
  g.arc(0,0,radius*.093,0,2*Math.PI);
  g.fill();
  g.restore();
}

function scale(g: CanvasRenderingContext2D, x: number, y: number, r: number, cap: number, unit: string) {
  const steps = cap === 180 ? 9 : 6;
  g.fillStyle = '#10171b';
  g.beginPath();
  g.arc(x,y,r,0,2*Math.PI);
  g.fill();
  g.strokeStyle = '#697275';
  g.lineWidth = 3;
  g.stroke();
  for (let i = 0; i <= steps*4; i++) {
    const t = i/(steps*4);
    const a = angle(t), c = Math.cos(a), s = Math.sin(a);
    const major = i%4 === 0;
    g.strokeStyle = t > .83 ? '#ff5e2c' : cream;
    g.lineWidth = major ? 3 : 1.5;
    g.beginPath();
    g.moveTo(x+r*c*.94, y+r*s*.94);
    g.lineTo(x+r*c*(major ? .8 : .9), y+r*s*(major ? .8 : .9));
    g.stroke();
    if (major && r > 50) label(g, String(Math.round(t*cap)), x+r*c*.65, y+r*s*.65, 16, cream, 600);
  }
  label(g, unit, x, y+r*.42, r > 50 ? 14 : 11, cream, 600);
}

/** 固定表盘只画一次，量程覆盖游戏极速。转速按模拟挡位估算，不修改动力学。 */
function dialFace() {
  const face = document.createElement('canvas');
  face.width = 640;
  face.height = 240;
  const g = face.getContext('2d')!;
  g.fillStyle = '#090e13';
  g.fillRect(0,0,640,240);
  scale(g,116,103,95,30,'×100 r/min');
  scale(g,524,103,95,180,'km/h');
  for (const [i, unit] of ['°C','bar','F','V'].entries()) {
    const x = [38,194,446,602][i]!;
    scale(g,x,202,31,1,unit);
    needle(g,x,202,23,[.49,.63,.81,.54][i]!);
  }
  g.fillStyle = '#1b3633';
  g.fillRect(224,52,192,137);
  label(g, 'H O W O', 320, 211, 17, '#abb5b9', 700);
  return face;
}

export class HowoDisplays {
  private readonly instruments;
  private readonly face = dialFace();
  private last = '';

  constructor(cluster: Mesh, media: Mesh) {
    this.instruments = panel(cluster,640,240);
    const {g, map} = panel(media,228,156);
    g.fillStyle = '#bbca8f';
    g.fillRect(0,0,228,156);
    label(g,'AUTO   A/C',114,31,24,'#2a3929',600);
    label(g,'22°C',114,87,62,'#1f2b23',600);
    for (let i = 0; i < 6; i++) g.fillRect(48+i*23,130-i*3,16,7+i*3);
    map.needsUpdate = true;
  }

  update(pose: VehiclePose, meters: number): void {
    const speed = Math.round(Math.abs(pose.speedKmh));
    const gear = pose.reversing ? 'R' : 'D';
    const trip = (Math.max(0, meters)/1000).toFixed(1);
    const warning = pose.tireBlowout ? 'TIRE' : pose.skidding ? 'ESC' : pose.brakeFailed ? 'BRAKE' : '';
    const key = [speed,gear,trip,warning,pose.braking].join('.');
    if (key === this.last) return;
    this.last = key;
    const {g, map} = this.instruments;
    g.drawImage(this.face,0,0);
    const range = 1 + Math.min(9,Math.floor(speed/15));
    const rpm = 650 + speed*104/range;
    needle(g,116,103,84,rpm/3000);
    needle(g,524,103,84,speed/180);
    label(g,String(speed),299,102,69,'#efffcf',700);
    label(g,gear,385,104,36,'#a0eeae',700);
    label(g,warning || trip+' km',320,161,26,warning ? '#ff7240' : '#ceefbd',600);
    for (let i=0;i<7;i++) {
      g.fillStyle = i===3 && pose.braking ? '#ff4532' : i===0 ? '#79e19a' :
        i===6 && warning ? amber : '#273232';
      g.fillRect(226+28*i,22,20,12);
    }
    map.needsUpdate = true;
  }
}
