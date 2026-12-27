import { describe, expect, it } from 'vitest';
import { PLAYER_VEHICLES } from '../../src/core/PlayerVehicles';
import { RapierAdapter } from '../../src/core/physics/RapierAdapter';
import { ArcadeRewards } from '../../src/core/scoring/ArcadeRewards';
import type { PlayerVehicle } from '../../src/core/types';
import type { TrafficCar } from '../../src/core/traffic/TrafficSystem';

const h = 1 / 60;

async function vehicle(id: PlayerVehicle, speed: number) {
  const physics = new RapierAdapter();
  await physics.init();
  physics.createRoadGround(60, 5000);
  physics.spawnPlayerVehicle(PLAYER_VEHICLES[id], { x: 6.825, y: 0, z: 0 }, speed);
  return physics;
}

function drive(car: RapierAdapter, frames: number, steer = 0, braking = false) {
  for (let i = 0; i < frames; i++) {
    car.setVehicleControls({ throttle: braking ? 0 : 1, brake: braking ? 1 : 0, steer }, h);
    car.step(h);
  }
  return car.getVehiclePose();
}

describe('特色车型', () => {
  it('面包车能稳定达到 210 km/h，并保留可控的高速偏航和更短的侧滑期', async () => {
    const van = await vehicle('minivan', 130);
    try {
      const straight = drive(van, 520);
      expect(straight.speedKmh).toBeGreaterThan(205);
      expect(straight.speedKmh).toBeLessThanOrEqual(210.1);
      const corner = drive(van, 16, .85);
      expect(Math.abs(corner.angularVelocity.y)).toBeGreaterThan(.1);
      van.triggerSkid('banana', 1);
      expect(drive(van, 1).skidding).toBeTruthy();
      expect(drive(van, 100).skidding).toBeFalsy();
    } finally { van.dispose(); }
  });

  it('重卡能达到 165 km/h，换道偏慢，同速制动距离明显长于轿车', async () => {
    const measure = async (id: PlayerVehicle) => {
      const p = await vehicle(id, 120);
      try {
        const turn = drive(p, 10, 1);
        const yaw = Math.abs(turn.angularVelocity.y);
        p.spawnPlayerVehicle(PLAYER_VEHICLES[id], { x: 6.825, y: 0, z: 0 }, 120);
        let stop = p.getVehiclePose();
        for (let i = 0; i < 540 && stop.speedKmh > 1; i++) stop = drive(p, 1, 0, true);
        expect(stop.speedKmh).toBeLessThanOrEqual(1);
        p.spawnPlayerVehicle(PLAYER_VEHICLES[id], { x: 6.825, y: 0, z: 0 }, 110);
        const max = drive(p, 840);
        return { yaw, meters: -stop.position.z, speed: max.speedKmh };
      } finally { p.dispose(); }
    };
    const truck = await measure('heavy-truck'), sedan = await measure('sedan-v1');
    expect(truck.speed).toBeGreaterThan(161);
    expect(truck.speed).toBeLessThanOrEqual(165.1);
    expect(truck.yaw).toBeLessThan(sedan.yaw);
    expect(truck.meters).toBeGreaterThan(sedan.meters * 1.34);
  });

  it('漂移超车沿用高速擦肩的去重窗口，叠加奖励可随快照恢复', () => {
    const car: TrafficCar = { id: 3, kind: 'sedan', x: 3, prevX: 3, s: 50, prevS: 49,
      speed: 25, cruise: 25, yaw: 0, direction: 1, lane: 0, braking: false, cooldown: 0 };
    const rewards = new ArcadeRewards();
    const pass = (at: number) => rewards.step(h, at, 112, 50.5, 49, 5.4, [car], true, true);
    pass(1);
    pass(1.1);
    const saved = rewards.save();
    expect(saved).toMatchObject({ nearMissCount: 1, driftPassCount: 1, popup: { key: 'bonusDriftPass', points: 225 } });
    rewards.reset();
    rewards.restore(saved);
    expect(rewards.snapshot().driftPassCount).toBe(1);
  });
});
