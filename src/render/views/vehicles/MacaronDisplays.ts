import type { Mesh } from 'three';
import type { VehiclePose } from '../../../core/types';
import { PLAYER_VEHICLES } from '../../../core/PlayerVehicles';
import { label, panel } from './InstrumentPanel';

const mint = '#96ffd1';

export class MacaronDisplays {
  private readonly instruments;
  private last = '';

  constructor(cluster: Mesh, media: Mesh) {
    this.instruments = panel(cluster, 600, 256);
    const {g, map} = panel(media, 384, 152);
    g.fillStyle = '#142a2e';
    g.fillRect(0, 0, 384, 152);
    label(g, 'W U L I N G', 192, 39, 28, mint, 700);
    label(g, 'MINI EV', 192, 99, 58, '#fff5db', 700);
    map.needsUpdate = true;
  }

  update(pose: VehiclePose, meters: number) {
    const speed = Math.round(pose.speedKmh);
    const trip = (Math.max(0, meters) / 1000).toFixed(1);
    const warning = pose.tireBlowout ? 'TIRE' : pose.skidding ? 'ESC' : pose.braking ? 'BRAKE' : 'READY';
    const gear = pose.reversing ? 'R' : 'D';
    const key = [speed, trip, gear, warning].join('/');
    if (key === this.last) return;
    this.last = key;
    const {g, map} = this.instruments;
    g.fillStyle = '#081a21';
    g.fillRect(0, 0, 600, 256);
    for (let i = 0; i < 24; i++) {
      g.fillStyle = i < 24 * speed / PLAYER_VEHICLES.macaron.maxSpeedKmh
        ? i < 20 ? mint : '#ffcf74' : '#203d47';
      g.fillRect(39 + 22*i, 22, 17, 14);
    }
    label(g, gear, 99, 120, 70, mint, 700);
    label(g, String(speed), 300, 111, 128, '#ffffff', 700);
    label(g, 'km/h', 489, 118, 31, '#cae1e2');
    label(g, warning, 101, 178, 22, warning === 'READY' ? mint : '#ff885a', 700);
    label(g, trip + ' km', 493, 178, 23, '#d6eef4');
    map.needsUpdate = true;
  }
}
