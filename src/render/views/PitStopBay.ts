import * as THREE from 'three';
import { HIGHWAY_SPEC } from '../../core/world/HighwayConfig';
import { nearestPit, PIT_CENTER_X as x, PIT_HALF as end, PIT_SERVICE_HALF as inner, PIT_WIDTH as width } from '../../core/world/PitStopTimeline';
import { ROAD_EDGE as edge } from '../../core/world/StageTimeline';
import { StaticBatch } from './StaticBatch';
import { applyRoadCurveToObject } from '../effects/RoadCurveShader';
import { barriers } from './RoadFurniture';

function sign(label: string, z: number) {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 192;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#075747';
  g.fillRect(0, 0, 768, 192);
  g.strokeStyle = g.fillStyle = '#fffff0';
  g.lineWidth = 6;
  g.strokeRect(8, 8, 752, 176);
  g.font = 'bold 78px sans-serif';
  g.textAlign = 'center';
  g.fillText(label, 384, 122, 712);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 1.6),
    new THREE.MeshBasicMaterial({ map, toneMapped: false }));
  panel.position.set(z > end ? edge - 2.5 : x, 5.8, z);
  return panel;
}

/** 公路分段只让出右护栏；入口、出口的斜边与物理墙共用尺寸。 */
export class PitStopBay {
  readonly root = new THREE.Group();
  private readonly fill = [barriers('onlyRight'), barriers('onlyRight')];
  private built = false;

  private build(): void {
    this.built = true;
    const body = new StaticBatch(), lights = new StaticBatch();
    body.box(0x465459, x, -0.038, 0, width + 0.14, 0.105, end * 2);
    body.box(0x206660, x, 0.026, 0, width - 0.3, 0.008, inner * 2);
    const outer = edge + width;
    body.beam(0xafbcbc, [outer, 0.68, inner], [outer, 0.68, -inner], 0.22);
    for (const side of [-1, 1]) {
      body.beam(0xafbcbc, [edge, 0.68, side * end], [outer, 0.68, side * inner], 0.22);
      lights.beam(0xffdd57, [edge, 0.83, side * end], [outer, 0.83, side * inner], 0.055);
      lights.box(0x53ffc8, x + side * 2.2, 0.042, 0, 0.12, 0.016, inner * 2);
      body.box(0x173f43, edge + 0.65, 3, 1000 + side * 0.1, 0.16, 6, 0.16);
      for (const z of [-inner, -14, 14, inner]) {
        body.box(0x163132, x + side * 2.55, 2.65, z, 0.24, 5.3, 0.38);
        lights.box(0x69ffae, x + side * 2.55, 2.8, z + 0.21, 0.14, 4.8, 0.05);
        lights.box(0xffda36, x + side * 2.55, 0.65, z + 0.26, 0.26, 1.3, 0.04);
      }
      for (let z = -inner; z <= inner; z += 8) {
        lights.beam(0xbdffbd, [x + side * 1.18, 0.055, z + 1], [x, 0.055, z - 0.45], 0.17);
      }
    }
    body.box(0x1b4244, x, 5.52, 0, width + 0.5, 0.66, 80);
    for (let z = -inner; z <= inner; z += 8) lights.box(0xd1fff2, x, 5.16, z, 4.92, 0.066, 0.21);
    this.root.add(...this.fill, body.mesh(new THREE.MeshLambertMaterial({ vertexColors: true })),
      lights.mesh(new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false })),
      sign('PIT +   1 km   ↗', 1000), sign('PIT +   ≤ 120', inner + 0.5));
    applyRoadCurveToObject(this.root);
  }

  update(distance: number | null, playerZ: number, visibility: number): number | null {
    this.root.visible = false;
    if (distance === null) return null;
    const gap = nearestPit(distance) - distance;
    const close = Math.abs(gap) < visibility + end;
    if (!close && Math.abs(gap - 1000) > visibility) return null;
    if (!this.built) this.build();
    this.root.visible = true;
    this.root.position.z = playerZ - gap;
    for (const rail of this.fill) rail.visible = false;
    return close ? this.root.position.z : null;
  }

  bridgeGap(near: number, far: number): void {
    const local = this.root.position.z;
    const place = (rail: THREE.Group, a: number, b: number) => {
      rail.visible = true;
      rail.position.z = (a + b) / 2;
      rail.scale.z = (b - a) / HIGHWAY_SPEC.chunkLength;
    };
    if (near - local > end) place(this.fill[0]!, end, near - local);
    if (far - local < -end) place(this.fill[1]!, far - local, -end);
  }
}
