import type { Viewer } from '@xviewer.js/core';
import type { PipelineContext } from '../../src/render/components/PipelineComponents';
import { BIOME_LENGTH } from '../../src/core/world/BiomeTimeline';
import { pilot } from '../support/pilot';

/** 仅存在于单独的 benchmark 构建。固定种子用真实油门、制动让场景达到最高难度。 */
export function installBenchmark(ctx: PipelineContext, viewer: Viewer): void {
  const { sim, input } = ctx;
  const sample = input.sample.bind(input);
  Object.assign(window, {
    prepareDrive() {
      sim.resetDrive(80,5);
      sim.setSlowMode('off');
      sim.setForcedScenario('suddenBrake');
      for (let i = 0; i < 60 * 300; i++) {
        const s = sim.getReadonlyState();
        if (s.traffic.length === 38 && s.distanceMeters % BIOME_LENGTH > 490) break;
        sim.setInput(pilot(s));
        sim.update(1/60);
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
