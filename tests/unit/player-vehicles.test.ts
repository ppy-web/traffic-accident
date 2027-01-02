import { afterEach, describe, expect, it } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';
import {
  POLICE_ARREST_BANNER_SEC,
  POLICE_ARREST_DELAY_SEC,
  POLICE_WANTED_SEC,
  Simulation,
  type GameMode,
} from '../../src/core/Simulation';
import { RapierAdapter } from '../../src/core/physics/RapierAdapter';
import { PLAYER_VEHICLES, WRONG_WAY_LIMIT_METERS, isPlayerVehicle } from '../../src/core/PlayerVehicles';
import { DriveControls } from '../../src/core/physics/DriveControls';
import { getForwardLaneCenterX } from '../../src/core/world/HighwayConfig';
import { pickArcadePersona } from '../../src/core/scoring/ArcadePersonas';
import type { ControlInput, PlayerVehicle } from '../../src/core/types';

const gas = { throttle: 1, brake: 0, steer: 0 };
const brake = { throttle: 0, brake: 1, steer: 0 };
const coast = { throttle: 0, brake: 0, steer: 0 };
let sim: Simulation;
afterEach(() => sim?.dispose());

async function start(id: PlayerVehicle = 'sedan-v1', speed = 0, mode: GameMode = 'arcade') {
  sim = new Simulation(new RapierAdapter(), PLAYER_VEHICLES[id], { seed: 3, mode });
  await sim.init(speed);
  sim.setSlowMode('off');
}

function drive(seconds: number, input: ControlInput) {
  sim.setInput(input);
  let s = sim.getReadonlyState();
  for (let f = 0; f < Math.round(seconds * 60) && !s.result; f++) s = sim.update(1 / 60);
  return s;
}

function clearCenterLane(lane: 0 | 2 = 0) {
  for (const c of sim.getReadonlyState().traffic) {
    if (c.direction !== 1 || c.lane === 3) continue;
    c.lane = lane;
    c.x = c.prevX = getForwardLaneCenterX(lane);
    // 倒完 2 公里约需四分钟，在这段路上保持相邻车道，避免追尾影响被测距离。
    c.cooldown = 300;
  }
}

/** 用真实物理快照重现事故后的姿态，之后所有移动、碰撞和回放仍由正式驾驶流程推进。 */
function placeCar(x: number, yaw: number, z = 0) {
  const saved = sim.captureIncidentSnapshot('position');
  const world = RAPIER.World.restoreSnapshot(saved.worldBytes);
  const car = world.getRigidBody(saved.chassisHandle);
  car.setTranslation({ x, y: .75, z }, true);
  car.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
  saved.worldBytes = world.takeSnapshot();
  world.free();
  expect(sim.restoreIncidentSnapshot('position')).toBe(true);
}

describe('倒车、调头与逆行执法', () => {
  it('从 80 km/h 急刹不会立即倒退，停车后重踩可快速挂 R，油门切回前进并清零逆行距离', async () => {
    await start('sedan-v1',80);
    const stopped = drive(2.5, brake);
    expect(stopped.pose.braking).toBe(true);
    expect(stopped.pose.speedKmh).toBeLessThan(1);
    expect(stopped.pose.reversing).toBe(false);
    drive(.1, coast);
    const backing = drive(2, brake);
    expect(backing.pose.reversing).toBe(true);
    expect(backing.pose.braking).toBe(false);
    expect(backing.pose.forwardSpeedMs).toBeLessThan(-3);
    expect(backing.pose.speedKmh).toBeCloseTo(-backing.pose.forwardSpeedMs * 3.6);
    expect(backing.wrongWayMeters).toBeGreaterThan(3);
    expect(backing.distanceMeters).toBeCloseTo(stopped.distanceMeters, 1);
    expect(drive(.1, gas).pose.braking).toBe(true);
    const forward = drive(2, gas);
    expect(forward.pose.forwardSpeedMs).toBeGreaterThan(1);
    expect(forward.pose.reversing).toBe(false);
    expect(forward.wrongWayMeters).toBe(0);
  });

  it('车头顶住中央护栏时可边倒车边反打方向，重新驶回正向车道', async () => {
    await start();
    clearCenterLane(2);
    placeCar(3.44, Math.PI / 2);
    expect(drive(.5, gas).pose.speedKmh).toBeLessThan(1);
    const free = drive(2.2, { ...brake, steer: -1 });
    expect(free.pose.reversing).toBe(true);
    expect(free.pose.position.x).toBeGreaterThan(5.5);
    drive(1.35, { ...gas, steer: 1 });
    const recovered = drive(1.2, gas);
    expect(recovered.result).toBeNull();
    expect(recovered.wrongWayMeters).toBe(0);
    expect(recovered.pose.linearVelocity.z).toBeLessThan(-5);
    expect(Math.abs(recovered.pose.rotation.y)).toBeLessThan(.3);
    const report = sim.endDrive();
    expect(report.highlights?.recovery).toBe('recovered');
    expect(pickArcadePersona(report).id).toBe('comeback');
  });

  it('车头朝后挂 R 顺行不计逆行，逆行跨过浮动原点也要到 2 公里才逮捕', async () => {
    await start('su7');
    clearCenterLane();
    placeCar(getForwardLaneCenterX(1), Math.PI, 100);
    const correct = drive(4, brake);
    expect(correct.pose.reversing).toBe(true);
    expect(correct.distanceMeters).toBeGreaterThan(15);
    expect(correct.wrongWayMeters).toBe(0);
    const near = drive(30, gas);
    expect(near.result).toBeNull();
    expect(near.originOffsetZ).toBeLessThanOrEqual(-2000);
    expect(near.wrongWayMeters).toBeGreaterThan(1900);
    expect(near.wrongWayMeters).toBeLessThan(2000);
    const caught = drive(2, gas);
    expect(caught.pose.reversing).toBe(false);
    expect(caught.result?.reason).toBe('arrested');
    expect(caught.wrongWayMeters).toBeGreaterThanOrEqual(2000);
    expect(caught.wrongWayMeters).toBeLessThan(2002);
    expect(pickArcadePersona(caught.result!).id).toBe('wrongExit');
  });

  it.each(['classic', 'arcade'] as const)('%s 持续按住刹车倒行，快照与终局回放都保留挡位和逆行距离', async mode => {
    await start('sedan-v1', 80, mode);
    const early = drive(7, brake);
    expect(early.wrongWayMeters).toBeGreaterThan(5);
    clearCenterLane();
    sim.captureIncidentSnapshot('reverse');
    drive(1, gas);
    sim.restoreIncidentSnapshot('reverse');
    const restored = sim.getReadonlyState();
    expect(restored.pose.reversing).toBe(true);
    expect(restored.wrongWayMeters).toBeCloseTo(early.wrongWayMeters);
    const caught = drive(250, brake);
    expect(caught.result?.reason).toBe('arrested');
    expect(caught.wrongWayMeters).toBeGreaterThanOrEqual(WRONG_WAY_LIMIT_METERS);
    expect(caught.pose.speedKmh).toBeLessThanOrEqual(32.01);
    expect(caught.result?.replayAvailable).toBe(true);
    expect(caught.result?.highlights?.reverseMeters).toBeGreaterThan(1999);
    expect(caught.result?.avgSpeedKmh).toBeGreaterThan(28);
    expect(caught.result?.distanceMeters).toBeLessThan(35);
    expect(pickArcadePersona(caught.result!).id).toBe('reverseBooked');
    expect(sim.seekReplay(sim.getReplayRange()!.end)).toBe(true);
    const replay = sim.getReadonlyState();
    expect(replay.pose.reversing).toBe(true);
    expect(replay.pose.forwardSpeedMs).toBeLessThan(0);
    expect(replay.pose.linearVelocity.z).toBeGreaterThan(0);
    expect(replay.wrongWayMeters).toBeCloseTo(caught.wrongWayMeters);
    sim.resetDrive();
    expect(sim.getReadonlyState().wrongWayMeters).toBe(0);
    expect(sim.getReadonlyState().pose.reversing).toBe(false);
  }, 20_000);
});

describe('巡逻警车', () => {
  it.each(['classic', 'arcade'] as const)('%s 轻微剐蹭巡逻警车会触发通缉警报但可继续行驶，警车随后回正应急车道', async mode => {
    await start('police', 0, mode);
    const traffic = drive(1, coast).traffic;
    const patrols = traffic.filter(c => c.kind === 'police');
    expect(patrols).toHaveLength(1);
    const patrol = patrols[0]!;
    expect(patrol.lane).toBe(3);
    expect(patrol.s).toBeGreaterThan(72);
    expect(patrol.x).toBeCloseTo(getForwardLaneCenterX(3));
    expect(patrol.rogue).toBeFalsy();
    // 两车最初间隔 15 cm，低速轻碰仅触发轻微剐蹭通缉，不会立刻结束本局。
    patrol.s = patrol.prevS = 4.55;
    patrol.speed = patrol.cruise = .3;
    placeCar(patrol.x, 0);
    expect(drive(.1, gas).result).toBeNull();
    const grazed = drive(0.5, gas);
    expect(grazed.result).toBeNull();
    expect(grazed.policeAlert.status).toBe('wanted');
    expect(grazed.policeAlert.remaining).toBeGreaterThan(0);
    expect(grazed.traffic.find(c => c.kind === 'police')?.smashed).toBeFalsy();
    // 移开车道继续正常行驶，通缉闪烁结束后警报归零且可继续游玩。
    placeCar(getForwardLaneCenterX(1), 0, grazed.pose.position.z);
    const cleared = drive(POLICE_WANTED_SEC + 0.4, gas);
    expect(cleared.result).toBeNull();
    expect(cleared.policeAlert.status).toBe('none');
    expect(cleared.traffic.find(c => c.kind === 'police')?.lane).toBe(3);
  });

  it('高速重撞可撞飞巡逻警车，先红光警笛闪烁，数秒后进入逮捕提示并最终以 policeCrash 结算', async () => {
    await start('police', 165);
    const patrol = sim.getReadonlyState().traffic.find(c => c.kind === 'police')!;
    patrol.s = patrol.prevS = 15;
    placeCar(patrol.x, 0);
    const launched = drive(0.5, gas);
    expect(launched.result).toBeNull();
    expect(launched.arcade.rogueClearedCount).toBe(0);
    expect(launched.lastSmash).not.toBeNull();
    expect(launched.traffic.find(c => c.kind === 'police')?.smashed).toBe(true);
    expect(launched.policeAlert.status).toBe('arresting');

    // 几秒后切换到「您已被逮捕」居中提示态（此时仍在画面停留，尚未切结算页）
    const banner = drive(POLICE_ARREST_DELAY_SEC + 0.1, coast);
    expect(banner.result).toBeNull();
    expect(banner.policeAlert.status).toBe('arrested');

    // 居中提示停留完毕后自动进入结算，保留警车专属称号与回放
    const stopped = drive(POLICE_ARREST_BANNER_SEC + 0.3, coast);
    expect(stopped.result?.reason).toBe('policeCrash');
    expect(pickArcadePersona(stopped.result!).id).toBe('rollCall');
    expect(sim.seekReplay(sim.getReplayRange()!.end)).toBe(true);
    expect(sim.endDrive().reason).toBe('policeCrash');
  });

  it('新会话慢动作辅助默认为手动模式', async () => {
    sim = new Simulation(new RapierAdapter(), PLAYER_VEHICLES['sedan-v1'], { seed: 3, mode: 'arcade' });
    await sim.init(80);
    expect(sim.slowMode).toBe('manual');
  });
});

describe('车型差异', () => {
  it('提供五款车身和轩逸的警用驾驶配置', () => {
    expect(Object.keys(PLAYER_VEHICLES).sort()).toEqual(['heavy-truck', 'macaron', 'police', 'sedan-v1', 'su7', 'v800']);
    expect(isPlayerVehicle('retired')).toBe(false);
  });

  it('马卡龙比轩逸轻窄，起步和变道响应更快，极速保持在 180 km/h', async () => {
    const mini = PLAYER_VEHICLES.macaron;
    const sedan = PLAYER_VEHICLES['sedan-v1'];
    expect(mini.chassisSize.width).toBeLessThan(sedan.chassisSize.width);
    expect(mini.massKg).toBe(750);
    expect(mini.startSpeedKmh).toBe(80);
    await start();
    const launch = drive(1.5, gas).pose.speedKmh;
    sim.resetDrive(0, 3, mini);
    expect(drive(1.5, gas).pose.speedKmh).toBeGreaterThan(launch);
    const steer = { ...gas, steer: .72 };
    sim.resetDrive(80, 3, sedan);
    const response = Math.abs(drive(.15, steer).pose.steerAngle);
    sim.resetDrive(80, 3, mini);
    expect(Math.abs(drive(.15, steer).pose.steerAngle)).toBeGreaterThan(response);
    sim.resetDrive(80, 3, mini);
    clearCenterLane(2);
    const top = drive(14, gas);
    expect(top.pose.speedKmh).toBeGreaterThan(179.5);
    expect(top.pose.speedKmh).toBeLessThanOrEqual(180.01);
  });

  it('轩逸经典直道实际极速 180，SU7 在同车速下转向响应更快，换车重置物理状态', async () => {
    await start('sedan-v1', 80);
    clearCenterLane(2);
    const top = drive(18, gas);
    expect(top.pose.speedKmh).toBeGreaterThan(179.5);
    expect(top.pose.speedKmh).toBeLessThanOrEqual(180.01);
    expect(sim.endDrive().highlights?.peakKmh).toBe(180);
    const steer = { ...gas, steer: .72 };
    sim.resetDrive(90);
    const sedan = drive(.15, steer);
    sim.startDemo(3, PLAYER_VEHICLES.su7);
    sim.takeOver();
    sim.resetDrive(90);
    const su7 = drive(.15, steer);
    expect(su7.vehicle).toBe('su7');
    expect(Math.abs(su7.pose.steerAngle)).toBeGreaterThan(Math.abs(sedan.pose.steerAngle) * 1.3);
    expect(isPlayerVehicle('police')).toBe(true);
    expect(isPlayerVehicle('constructor')).toBe(false);
  });

  it('V800 在 150 km/h 以内保持直线，超过阈值后车身向两侧交替偏移', async () => {
    await start('v800', 150);
    const steady = drive(1, coast);
    const x = getForwardLaneCenterX(1);
    expect(steady.pose.position.x).toBeCloseTo(x, 2);
    expect(steady.pose.steerAngle).toBe(0);
    sim.resetDrive(180);
    clearCenterLane();
    const samples = Array.from({ length: 36 }, () => drive(.1, gas).pose);
    expect(Math.min(...samples.map(p => p.position.x))).toBeLessThan(x - .3);
    expect(Math.max(...samples.map(p => p.position.x))).toBeGreaterThan(x + .3);
    expect(samples.filter((p, i) => i && p.steerAngle * samples[i - 1]!.steerAngle < 0).length).toBeGreaterThan(3);
    expect(pickArcadePersona(sim.endDrive()).id).toBe('vanWaltz');
  });

  it('V800 断刹需满足 >100 km/h 且单次按住 >0.5s，满足条件立即必断', () => {
    const controls = new DriveControls();
    const spec = PLAYER_VEHICLES.v800;
    const dt = 1 / 60;
    const press = (seconds: number, speedKmh: number) => {
      const steps = Math.round(seconds / dt);
      for (let i = 0; i < steps; i++) controls.step(brake, speedKmh / 3.6, spec, dt);
    };
    const release = () => { controls.step(coast, 120 / 3.6, spec, dt); };

    // 速度刚好 100 km/h 或低于 100 km/h，长按 2s 也不会断刹
    press(2, 100);
    release();
    press(2, 80);
    release();
    expect(controls.brakeFailed).toBe(false);

    // 超过 100 km/h 但按住不满/刚好 0.5s，不断刹
    press(0.5, 120);
    release();
    expect(controls.brakeFailed).toBe(false);

    // 踩下瞬间 >100 km/h，随后速度降到 90 km/h 仍累计超过 0.5s 后断刹
    controls.step(brake, 105 / 3.6, spec, dt);
    for (let i = 0; i < 31; i++) controls.step(brake, 90 / 3.6, spec, dt);
    expect(controls.brakeFailed).toBe(true);
  });

  it('V800 高速长刹超过 0.5s 触发断裂后不能制动或进入倒挡，快照和回放保留故障，重新开局后恢复', async () => {
    await start('v800', 80);
    // 80 km/h 下踩刹车 1.5s 不会断刹，且可以正常减速
    const lowSpeed = drive(1.5, brake);
    expect(lowSpeed.pose.brakeFailed).toBe(false);
    expect(lowSpeed.pose.speedKmh).toBeLessThan(70);

    // 重置到 130 km/h，按住 0.45s 不断，松开重踩 0.6s 必断
    sim.resetDrive(130, 3, PLAYER_VEHICLES.v800);
    clearCenterLane();
    expect(drive(0.45, brake).pose.brakeFailed).toBe(false);
    drive(0.1, coast);
    const failed = drive(0.6, brake);
    expect(failed.pose.brakeFailed).toBe(true);
    expect(failed.pose.braking).toBe(false);
    const speedAtFail = failed.pose.speedKmh;
    sim.captureIncidentSnapshot('failure');
    expect(drive(1, { ...gas, brake: 1 }).pose.speedKmh).toBeGreaterThan(speedAtFail);
    sim.restoreIncidentSnapshot('failure');
    expect(sim.getReadonlyState().pose.brakeFailed).toBe(true);
    drive(.5, coast);
    const last = sim.frameRing.sampleAt(sim.frameRing.getRange()!.end, sim.spec)!;
    expect(last.pose.brakeFailed).toBe(true);
    const report = sim.endDrive();
    expect(report.highlights?.metersWithoutBrakes).toBeGreaterThan(0);
    expect(pickArcadePersona(report).id).toBe('singleUse');
    sim.resetDrive(0);
    expect(sim.getReadonlyState().pose.brakeFailed).toBe(false);
    // 未断刹时低速停稳长按刹车可以正常倒车
    const still = drive(1, brake);
    expect(still.pose.brakeFailed).toBe(false);
    expect(still.pose.reversing).toBe(true);
    sim.resetDrive(0, 3, PLAYER_VEHICLES.police);
    expect(drive(1, brake).pose.reversing).toBe(true);
  });
});

describe('翻车检测与一键复位', () => {
  /** 用真实物理快照把车辆翻成四轮朝天或侧翻，验证检测与一键复位行为。 */
  function flipCar(x: number, rollRad = Math.PI, z = 0) {
    const saved = sim.captureIncidentSnapshot('flip');
    const world = RAPIER.World.restoreSnapshot(saved.worldBytes);
    const car = world.getRigidBody(saved.chassisHandle);
    car.setTranslation({ x, y: 0.72, z }, true);
    car.setRotation({ x: 0, y: 0, z: Math.sin(rollRad / 2), w: Math.cos(rollRad / 2) }, true);
    car.setLinvel({ x: 0, y: 0, z: 0 }, true);
    car.setAngvel({ x: 0, y: 0, z: 0 }, true);
    saved.worldBytes = world.takeSnapshot();
    world.free();
    expect(sim.restoreIncidentSnapshot('flip')).toBe(true);
  }

  it('车辆四轮朝天后触发翻车标志，一键复位可摆正到空旷正向车道并继续行驶', async () => {
    await start('sedan-v1', 80);
    clearCenterLane(2);
    const beforeFlip = drive(1, gas);
    const distBefore = beforeFlip.distanceMeters;
    const midX = getForwardLaneCenterX(1);
    flipCar(midX, Math.PI, beforeFlip.pose.position.z);

    // 翻车后踩油门无法正常加速，且持续翻覆超过 0.35 秒后上报 flipped
    const stuck = drive(0.5, gas);
    expect(stuck.flipped).toBe(true);
    expect(stuck.pose.speedKmh).toBeLessThan(5);

    // 故意把一辆普通车放到当前中车道同纵向位置，验证复位会自动挑选旁边空旷正向车道
    const blocker = stuck.traffic.find(c => c.direction === 1 && c.kind !== 'police')!;
    const playerS = stuck.originOffsetZ - stuck.pose.position.z;
    blocker.lane = 1;
    blocker.x = blocker.prevX = midX;
    blocker.s = blocker.prevS = playerS;

    expect(sim.recoverVehicle()).toBe(true);
    const recovered = sim.getReadonlyState();
    expect(recovered.flipped).toBe(false);
    expect(recovered.result).toBeNull();
    expect(recovered.distanceMeters).toBeCloseTo(distBefore, 1);
    expect(recovered.pose.rotation.w).toBeCloseTo(1, 3);
    // 避开了被堵住的中车道，也避开了最右侧应急车道（巡逻警车车道）
    expect(Math.abs(recovered.pose.position.x - midX)).toBeGreaterThan(2);
    expect(Math.abs(recovered.pose.position.x - getForwardLaneCenterX(3))).toBeGreaterThan(2);

    // 复位后可以正常踩油门继续行驶
    const resumed = drive(2, gas);
    expect(resumed.flipped).toBe(false);
    expect(resumed.pose.forwardSpeedMs).toBeGreaterThan(8);
    expect(resumed.distanceMeters).toBeGreaterThan(distBefore + 8);
  });

  it('V800 断刹后翻车复位会保留断刹状态，且首页演示和已结算时不能复位', async () => {
    await start('v800', 130);
    clearCenterLane(2);
    const broken = drive(0.6, brake);
    expect(broken.pose.brakeFailed).toBe(true);
    flipCar(getForwardLaneCenterX(1), Math.PI, broken.pose.position.z);
    expect(drive(0.5, coast).flipped).toBe(true);

    expect(sim.recoverVehicle()).toBe(true);
    expect(sim.getReadonlyState().pose.brakeFailed).toBe(true);
    expect(sim.getReadonlyState().flipped).toBe(false);
    expect(drive(1.5, gas).pose.forwardSpeedMs).toBeGreaterThan(5);

    sim.endDrive();
    expect(sim.recoverVehicle()).toBe(false);
    sim.startDemo(3);
    expect(sim.recoverVehicle()).toBe(false);
  });
});
