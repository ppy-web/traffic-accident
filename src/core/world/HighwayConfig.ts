/**
 * 中国双向六车道高速公路几何规范（对应 doc/plan.md §3.5 & architecture.md §5.2）
 * 车辆沿 −Z 方向行驶（正向车道位于 +X 侧，对向车道位于 −X 侧）。
 */
export const HIGHWAY_SPEC = {
  /** 单车道标准宽度（米） */
  laneWidth: 3.75,
  /** 每向行车道数量 */
  lanesPerDirection: 3,
  /** 应急车道宽度（米） */
  emergencyLaneWidth: 3.0,
  /** 中央隔离带总宽度（米） */
  medianWidth: 2.4,
  /** 单个流式道路分段长度（米） */
  chunkLength: 200,
  /** 前方预保留分段数（约 1.4 km） */
  chunksAhead: 7,
  /** 逆向驾驶时也要覆盖极速雾距（460 m）和后视镜范围。 */
  chunksBehind: 3,
  /** 浮动原点触发距离（米） */
  floatingOriginThreshold: 2000,
} as const;

export const CARRIAGEWAY_WIDTH =
  HIGHWAY_SPEC.lanesPerDirection * HIGHWAY_SPEC.laneWidth + HIGHWAY_SPEC.emergencyLaneWidth;

export const TOTAL_ROAD_WIDTH = HIGHWAY_SPEC.medianWidth + CARRIAGEWAY_WIDTH * 2;

/**
 * 返回正向第 laneIndex 条车道的横向中心 X 坐标（0=最内侧快车道, 1=中车道, 2=慢车道, 3=应急车道）
 */
export function getForwardLaneCenterX(laneIndex: 0 | 1 | 2 | 3): number {
  const innerEdge = HIGHWAY_SPEC.medianWidth / 2;
  if (laneIndex === 3) {
    return innerEdge + HIGHWAY_SPEC.lanesPerDirection * HIGHWAY_SPEC.laneWidth + HIGHWAY_SPEC.emergencyLaneWidth / 2;
  }
  return innerEdge + (laneIndex + 0.5) * HIGHWAY_SPEC.laneWidth;
}

/**
 * 返回对向第 laneIndex 条车道的横向中心 X 坐标（位于 −X 侧）
 */
export function getOppositeLaneCenterX(laneIndex: 0 | 1 | 2): number {
  return -getForwardLaneCenterX(laneIndex);
}
