import type { Viewer } from '@xviewer.js/core';
import type { PipelineContext } from '../../src/render/components/PipelineComponents';
import { BIOME_LENGTH } from '../../src/core/world/BiomeTimeline';
import { pilot } from '../support/pilot';

/** 仅存在于单独的 benchmark 构建。固定种子用真实油门、制动让场景达到最高难度。 */
export function installBenchmark(ctx: PipelineContext, viewer: Viewer): void {
  const { sim, input } = ctx;
  const sample = input.sample.bind(input);
  Object.assign(window, {
    prepareDrive(rain = false) {
      sim.resetDrive(80,5);
      sim.setSlowMode('off');
      sim.setForcedScenario('suddenBrake');
      for (let i = 0; i < 60 * 300; i++) {
        const s = sim.getReadonlyState();
        // 街机首段最高密度为 38 辆常规车 + 3 辆乱入车，二段起再增加两辆。
        if (s.traffic.length === 41 && s.distanceMeters % BIOME_LENGTH > 490) break;
        sim.setInput(pilot(s));
        sim.update(1/60);
      }
      if (rain) {
        // 只在 benchmark 构建平移里程，保留本次实车热身的车流、路段与驾驶姿态。
        sim.captureIncidentSnapshot('rain');
        const entry = sim.snapshots.get('rain')!;
        entry.physics.distanceMeters = 21000;
        entry.completedCount = 7;
        if (entry.combat) {
          entry.combat.pursuitIndex = 4;
          entry.combat.supply.nextDistance = 21200;
          entry.combat.state.pursuit = null;
        }
        for (const car of entry.traffic) {
          car.bounty = car.hp = car.counterCooldown = undefined;
          car.boss = undefined;
        }
        sim.restoreIncidentSnapshot('rain');
        sim.setForcedScenario('suddenBrake');
      }
      input.sample = () => ({ ...sample(), controls: pilot(sim.getReadonlyState()) });
    },
    readDrive() {
      const s = ctx.latestSimState;
      return { tier: ctx.quality.preset.tier, biome: s.biome, traffic: s.traffic.length,
        distance: Math.round(s.distanceMeters), events: s.incidents.length, ended: !!s.result,
        camera: ctx.cameraRig.currentMode, models: ctx.uiStore.snapshot.glbLoaded,
        draws: viewer.renderer.info.render.calls, triangles: viewer.renderer.info.render.triangles,
        dpr: viewer.renderer.getPixelRatio() };
    },
  });
}
