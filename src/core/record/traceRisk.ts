import type { MergedImpact } from '../damage/ImpactAggregator';
import type { CollisionRisk } from '../model';
import type { VehicleSpec } from '../types';
import { HIGHWAY_SPEC, TOTAL_ROAD_WIDTH } from '../world/HighwayConfig';
import type { FrameRing } from './FrameRing';

/** 首次随机险情前被迫结算时，从最近连续接近碰撞对象的片段提取反应时间。 */
export function traceRisk(ring: FrameRing, spec: VehicleSpec, hit?: MergedImpact): CollisionRisk | undefined {
  const range = ring.getRange();
  if (!hit || !range) return;
  const risk: CollisionRisk = { contact: hit.firstAt, firstVisible: hit.firstAt, firstInput: null };
  const step = 1 / ring.sampleRateHz;
  let lastGap = -Infinity;
  for (let t = hit.firstAt; t >= Math.max(range.start, hit.firstAt - 4); t -= step) {
    const sample = ring.sampleAt(t,spec)!;
    const pos = sample.pose.position;
    let gap: number;
    if (hit.kind === 'guardrail') {
      gap = Math.min(pos.x - HIGHWAY_SPEC.medianWidth / 2, TOTAL_ROAD_WIDTH / 2 - pos.x);
      if (gap > 3.5) break;
    } else {
      const other = sample.traffic.find(c => c.id === hit.actorId);
      if (!other || Math.abs(other.x - pos.x) > 3.8) break;
      gap = Math.hypot(other.x - pos.x, other.s - (sample.originOffsetZ - pos.z));
      if (gap > 60) break;
    }
    if (gap < lastGap - 0.001) break;
    risk.firstVisible = t;
    lastGap = gap;
  }
  let previous = ring.sampleAt(risk.firstVisible,spec)!.input;
  for (let t = risk.firstVisible + step; t < risk.contact; t += step) {
    const input = ring.sampleAt(t,spec)!.input;
    if (input.brake > 0.05 && previous.brake <= 0.05) risk.action = 'brake';
    else if (Math.abs(input.steer) > 0.05 && (previous.steer * input.steer <= 0)) risk.action = input.steer < 0 ? 'steerLeft' : 'steerRight';
    if (risk.action) { risk.firstInput = t; break; }
    previous = input;
  }
  return risk;
}
