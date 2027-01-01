import type { Viewer } from '@xviewer.js/core';
import type { PipelineContext } from '../../src/render/components/PipelineComponents';
import { routeBiomeAt } from '../../src/core/world/RouteScript';
import { pilot } from '../support/pilot';
import { profileScene } from '../support/scene-profile';

/** 仅存在于单独的 benchmark 构建。固定种子用真实油门、制动让场景达到最高难度。 */
export function installBenchmark(ctx: PipelineContext, viewer: Viewer): void {
  const { sim, input } = ctx;
  const sample = input.sample.bind(input);
  // Only the dedicated A/B run locks Q3. The driving benchmark keeps adaptive quality.
  if (new URLSearchParams(location.search).has('scene-profile')) ctx.quality.observe = () => false;
  Object.assign(window, {
    profileScene: (feature: Parameters<typeof profileScene>[2]) => profileScene(ctx,viewer,feature),
    seekVisual(meters: number, cockpit = false, pursuit = false) {
      sim.resetDrive(128,5);
      sim.setSlowMode('off');
      sim.captureIncidentSnapshot('visual');
      const entry = sim.snapshots.get('visual')!;
      const position = sim.getReadonlyState().pose.position;
      entry.originOffsetZ = meters + position.z;
      entry.physics.distanceMeters = meters;
      for (const car of entry.traffic) {
        car.s += entry.originOffsetZ;
        car.prevS += entry.originOffsetZ;
      }
      if (entry.combat) {
        entry.combat.supply.nextDistance = meters + 350;
        if (!pursuit) entry.combat.pursuitIndex = 100;
      }
      if (pursuit) {
        const target = entry.traffic.find(c => c.direction>0 && c.kind==='sedan')!;
        Object.assign(target,{s:meters+60,prevS:meters+60,x:position.x,prevX:position.x,lane:1,speed:18});
      }
      sim.restoreIncidentSnapshot('visual');
      if (pursuit) {
        sim.getReadonlyState().combat?.boxes.push(
          {id:-1,x:position.x,s:meters+1,kind:'missile'},
          {id:-2,x:position.x,s:meters+3,kind:'frog'});
      }
      for (let i=0;i<(pursuit ? 15 : 1);i++) sim.update(1/60);
      sim.clock.timeScale = 0;
      ctx.cameraRig.setMode(cockpit ? 'cockpit' : 'chase');
      ctx.cameraRig.snapOrientation();
      ctx.uiStore.patch({cameraMode:ctx.cameraRig.currentMode});
    },
    prepareDrive(rain = false) {
      sim.resetDrive(80,5);
      sim.setSlowMode('off');
      sim.setForcedScenario('suddenBrake');
      for (let i = 0; i < 60 * 300; i++) {
        const s = sim.getReadonlyState();
        // 街机首段最高密度为 38 辆常规车 + 3 辆乱入车，二段起再增加两辆。
        if (s.traffic.length === 41) break;
        sim.setInput(pilot(s));
        sim.update(1/60);
      }
      sim.captureIncidentSnapshot('warm');
      const entry = sim.snapshots.get('warm')!;
      const destination = rain ? 25200 : 4000;
      const delta = destination - entry.physics.distanceMeters;
      entry.originOffsetZ += delta;
      entry.physics.distanceMeters = destination;
      for (const car of entry.traffic) {
        car.s += delta;
        car.prevS += delta;
      }
      if (rain) {
        entry.completedCount = 7;
        if (entry.combat) {
          entry.combat.pursuitIndex = 4;
          entry.combat.supply.nextDistance = destination + 200;
          entry.combat.state.pursuit = null;
        }
        for (const car of entry.traffic) {
          car.bounty = car.hp = car.counterCooldown = undefined;
          car.boss = undefined;
        }
      }
      sim.restoreIncidentSnapshot('warm');
      sim.setForcedScenario('suddenBrake');
      input.sample = () => ({ ...sample(), controls: pilot(sim.getReadonlyState()) });
    },
    readDrive() {
      const s = ctx.latestSimState;
      return { tier: ctx.quality.preset.tier, biome: routeBiomeAt(s.originOffsetZ - s.pose.position.z), traffic: s.traffic.length,
        distance: Math.round(s.distanceMeters), events: s.incidents.length, ended: !!s.result,
        camera: ctx.cameraRig.currentMode, models: ctx.uiStore.snapshot.glbLoaded,
        draws: viewer.renderer.info.render.calls, triangles: viewer.renderer.info.render.triangles,
        dpr: viewer.renderer.getPixelRatio() };
    },
  });
}
