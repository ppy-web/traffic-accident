import { describe, expect, it } from 'vitest';
import { nearestPit, PIT_CENTER_X, serviceStep, type PitStop } from '../../src/core/world/PitStopTimeline';
import { Simulation } from '../../src/core/Simulation';
import { RapierAdapter } from '../../src/core/physics/RapierAdapter';
import { PLAYER_VEHICLES } from '../../src/core/PlayerVehicles';

describe('快修通道', () => {
  it('超速、停车、越线会重置进度，每站只能领一次', () => {
    const pit: PitStop = { center: nearestPit(34996), elapsed: 0 };
    const drive = (speed = 120, x = PIT_CENTER_X, delta = 1) => serviceStep(pit, 35000, x, speed, delta, 0.5, 14);
    expect(drive()).toBe(false);
    expect(drive(121)).toBe(false);
    expect(drive()).toBe(false);
    expect(drive(0, PIT_CENTER_X, 0)).toBe(false);
    expect(drive()).toBe(false);
    expect(drive(80, 10)).toBe(false);
    expect(drive()).toBe(false);
    expect(drive()).toBe(true);
    expect(drive()).toBe(false);
  });

  it.each([5000, 15000, 25000])('%i 米维修 V800，重试与录像都保留进度', async center => {
    const physics = new RapierAdapter();
    const sim = new Simulation(physics, PLAYER_VEHICLES.v800, { mode: 'arcade', seed: 21 });
    try {
      await sim.init(95);
      physics.recoverVehicle({ x: PIT_CENTER_X, y: 0, z: -1300 }, 26);
      sim.captureIncidentSnapshot('pit');
      const start = sim.snapshots.get('pit')!;
      start.physics.distanceMeters = center - 36;
      start.damage = { front: 40, rear: 20, left: 0, right: 0 };
      start.physics.controls!.brakeFailed = true;
      start.physics.controls!.blowoutTimer = 3;
      sim.restoreIncidentSnapshot('pit');
      const drive = () => {
        const pose = sim.getReadonlyState().pose;
        sim.setInput({ throttle: 0, brake: 0, steer: 0.18 * (PIT_CENTER_X - pose.position.x) - 0.26 * pose.linearVelocity.x });
        sim.update(1 / 60);
      };
      for (let i = 0; i < 28; i++) drive();
      sim.captureIncidentSnapshot('half');
      for (let i = 0; i < 2; i++) {
        if (i) sim.restoreIncidentSnapshot('half');
        for (let k = 0; k < 39; k++) drive();
        const s = sim.getReadonlyState();
        expect(s.damagePct).toBeCloseTo(25);
        expect(s.pose.brakeFailed || s.pose.tireBlowout).toBe(false);
        expect(s.combat?.slots[0]?.count).toBe(5);
        expect(s.combat?.pit?.servicedAt).toBeDefined();
        expect(sim.frameRing.sampleAt(s.simTime, sim.spec)?.combat?.pit?.servicedAt).toBeDefined();
      }
    } finally { sim.dispose(); }
  });
});
