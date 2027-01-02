import * as THREE from 'three';
import { HIGHWAY_SPEC } from '../../core/world/HighwayConfig';
import {
  EXIT_METERS, EXIT_SIGNS, GORE_WIDTH, RAMP_APPROACH, RAMP_HALF_WIDTH, RAMP_LENGTH, RAMP_SLOPE,
  ROAD_EDGE, rampAt, rampCenterX, rampOuterX,
} from '../../core/world/StageTimeline';
import type { VehiclePose } from '../../core/types';
import { StaticBatch } from './StaticBatch';
import { applyRoadCurveToObject } from '../effects/RoadCurveShader';
import { barriers } from './RoadFurniture';

const { chunkLength } = HIGHWAY_SPEC;
const white = 0xf3f4e9;
const steel = 0xa6b0aa;

/** 按路牌距离缓存纹理。预告牌靠右悬臂安装，分流点门架横跨匝道。 */
function gantry(meters: number): THREE.Group {
  const group = new THREE.Group();
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 320;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#07674e';
  g.fillRect(0, 0, 1024, 320);
  g.strokeStyle = '#fafff2';
  g.lineWidth = 8;
  g.beginPath();
  g.roundRect(10, 10, 1004, 300, 18);
  g.stroke();
  g.fillStyle = '#fafff2';
  g.textAlign = 'center';
  g.font = '700 124px "Microsoft YaHei",sans-serif';
  g.fillText('出口', 207, 167);
  g.font = '700 69px Bahnschrift,sans-serif';
  g.fillText('EXIT', 205, 257);
  g.font = '700 145px Bahnschrift,"Microsoft YaHei",sans-serif';
  g.fillText(meters ? (meters >= 1000 ? meters / 1000 + ' km' : '500 m') : '结算', 563, 208, 358);
  g.fillStyle = '#ffe96b';
  g.beginPath();
  g.moveTo(770, 211);
  for (const [x, y] of [[885, 96], [841, 96], [841, 55], [961, 55], [961, 175], [920, 175], [920, 130], [804, 245]] as const) {
    g.lineTo(x, y);
  }
  g.closePath();
  g.fill();
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const width = meters ? 7.2 : 8.8;
  const face = new THREE.Mesh(new THREE.PlaneGeometry(width, width * .3125),
    new THREE.MeshBasicMaterial({ map, toneMapped: false }));
  const pole = meters ? ROAD_EDGE + .28 : rampOuterX(0) + .3;
  const center = meters ? pole - 3.1 : rampCenterX(0);
  face.position.set(center, 6.8, .18);
  const frame = new StaticBatch();
  frame.box(0x596565, center, 6.8, .08, width, width * .3125, .18);
  for (const x of meters ? [pole] : [ROAD_EDGE + .52, pole]) {
    frame.box(steel, x, 3.82, -.24, .24, 7.64, .24);
    frame.box(0x747f77, x, .48, -.24, .55, .96, .55);
  }
  for (const y of [6.08, 7.54]) frame.box(steel, center, y, -.2, width, .16, .15);
  group.add(frame.mesh(new THREE.MeshLambertMaterial({ vertexColors: true })), face);
  applyRoadCurveToObject(group);
  return group;
}

/** 以分流鼻端为原点。地面、导流标线和护栏分别合批。 */
function branch(asphalt?: THREE.Texture): THREE.Group {
  const group = new THREE.Group();
  const road = new StaticBatch(), rail = new StaticBatch(), paint = new StaticBatch();
  const color = new THREE.Color(asphalt ? 0xfbfafa : 0x545759);
  const inner = (s: number) => rampCenterX(s) - RAMP_HALF_WIDTH;
  road.quad([ROAD_EDGE, .01, RAMP_APPROACH], [ROAD_EDGE + .001, .01, RAMP_APPROACH],
    [rampOuterX(0), .01, 0], [ROAD_EDGE, .01, 0], color, color, 0, 0, 2, 20);
  road.quad([inner(0), .01, 0], [rampOuterX(0), .01, 0],
    [rampOuterX(RAMP_LENGTH), .01, -RAMP_LENGTH], [inner(RAMP_LENGTH), .01, -RAMP_LENGTH],
    color, color, 0, 0, 2, 75);
  const paving = road.mesh(new THREE.MeshLambertMaterial({ map: asphalt ?? null, vertexColors: true }));
  paving.receiveShadow = true;

  function line(batch: StaticBatch, tint: number, y: number, w: number, h: number,
    x0: number, s0: number, x1: number, s1: number) {
    batch.box(tint, (x0 + x1) / 2, y, -(s0 + s1) / 2, w, h,
      Math.hypot(x1 - x0, s1 - s0), -Math.atan2(x1 - x0, s1 - s0));
  }
  function side(xAt: (s: number) => number, from: number, to: number, dir: number) {
    const x0 = xAt(from), x1 = xAt(to);
    line(rail, steel, .69, .13, .34, x0, from, x1, to);
    line(rail, 0x657071, .54, .15, .06, x0, from, x1, to);
    line(paint, white, .023, .17, .012, x0 + .38 * dir, from, x1 + .38 * dir, to);
    for (let s = from; s < to; s += 4) {
      const x = xAt(s) - .08 * dir;
      rail.box(0x687272, x, .36, -s, .16, 1.28, .14);
      paint.box(dir < 0 ? white : 0xffcf45, x, .915, -s, .14, .13, .16);
    }
  }
  side(rampOuterX, -RAMP_APPROACH, 0, -1);
  side(rampOuterX, 0, RAMP_LENGTH, -1);
  side(inner, 0, RAMP_LENGTH, 1);
  // 白色导流三角与沿分支中心线递进的黄色出站箭头。
  line(paint, white, .026, .14, .015, ROAD_EDGE, -36, inner(0), 0);
  for (let s = -29; s <= -3; s += 2.4) {
    line(paint, white, .027, .22, .014, ROAD_EDGE, s, ROAD_EDGE + GORE_WIDTH * (1 + s / 36), s + .84);
  }
  for (const s of [-53, -25, 20, 55, 90, 130, 180, 230]) {
    const x = s < 0 ? (ROAD_EDGE + rampOuterX(s)) / 2 : rampCenterX(s);
    const slope = s < 0 ? .053 : RAMP_SLOPE;
    line(paint, 0xffdc62, .025, .35, .012, x - 4 * slope, s - 4, x + 3 * slope, s + 3);
    for (const dir of [-1, 1]) {
      line(paint, 0xffdc62, .026, .35, .012, x + dir, s, x + 3 * slope, s + 3);
    }
  }
  const barrel = new THREE.CylinderGeometry(.32, .34, 1, 10);
  for (let i = 0; i < 4; i++) {
    for (const dir of [-1, 1]) {
      const x = ROAD_EDGE + GORE_WIDTH / 2 + dir * .34, z = .76 - i * .75;
      rail.add(barrel, 0xf88017, x, .56, z, 1, 1.12, 1);
      for (const y of [.28, .72]) paint.add(barrel, white, x, y, z, 1.07, .16, 1.07);
      rail.add(barrel, 0x252e33, x, 1.14, z, 1.03, .08, 1.03);
    }
  }
  group.add(paving, rail.mesh(new THREE.MeshLambertMaterial({ vertexColors: true })),
    paint.mesh(new THREE.MeshBasicMaterial({ vertexColors: true })));
  applyRoadCurveToObject(group);
  return group;
}

/** 仅在附近创建一套可复用的出口设施，回放跳转时直接根据米标定位。 */
export class ExitRamp {
  readonly root = new THREE.Group();
  private readonly boards = new Map<number, THREE.Group>();
  private lane?: THREE.Group;
  private fill?: THREE.Group[];

  constructor(private readonly asphalt?: THREE.Texture) {}

  overlapsSign(z: number): boolean {
    return this.root.visible && EXIT_SIGNS.some(meters => Math.abs(z - this.root.position.z - meters) < 85);
  }

  update(distance: number | null, playerZ: number, visibility: number): number | null {
    this.root.visible = false;
    if (distance === null) return null;
    const exit = EXIT_METERS.find(d => d - distance <= 2000 + visibility &&
      d - distance >= -RAMP_LENGTH - visibility);
    if (exit === undefined) return null;
    const gap = exit - distance;
    this.root.visible = true;
    this.root.position.z = playerZ - gap;
    for (const child of this.root.children) child.visible = false;
    for (const meters of EXIT_SIGNS) {
      if (Math.abs(gap - meters) > visibility) continue;
      let board = this.boards.get(meters);
      if (!board) {
        board = gantry(meters);
        board.position.z = meters;
        this.boards.set(meters, board);
        this.root.add(board);
      }
      board.visible = true;
    }
    if (gap > visibility + RAMP_APPROACH) return null;
    if (!this.lane) {
      this.lane = branch(this.asphalt);
      const rails = barriers('onlyRight');
      this.fill = [rails, rails.clone()];
      this.root.add(this.lane, ...this.fill);
    }
    this.lane.visible = true;
    return this.root.position.z;
  }

  /** 仅分流口横跨的分段缺右栏，补回两端未开口的部分。 */
  bridgeGap(sectionCenterZ: number): void {
    if (!this.fill) return;
    const center = sectionCenterZ - this.root.position.z;
    const lo = center - chunkLength / 2, hi = center + chunkLength / 2;
    const place = (rail: THREE.Group, from: number, to: number) => {
      rail.visible = true;
      rail.position.z = (from + to) / 2;
      rail.scale.z = (to - from) / chunkLength;
    };
    if (hi > RAMP_APPROACH) place(this.fill[0]!, RAMP_APPROACH, hi);
    if (lo < 0) place(this.fill[1]!, lo, 0);
  }
}

/** 终局用封存帧做起点，沿匝道缓慢回正并减速，避免改动成绩、车损与录像。 */
export function exitCoast(pose: VehiclePose, distance: number, progress: number, wheelRadius: number,
  rearWheelRadius = wheelRadius): VehiclePose {
  const offset = distance - (rampAt(distance) ?? distance);
  const t = THREE.MathUtils.clamp(progress, 0, 1);
  const speed = pose.speedKmh / 3.6;
  const travel = speed * .92 * t * (1 - .5 * t);
  const blend = THREE.MathUtils.smoothstep(t, 0, .85);
  const x = THREE.MathUtils.lerp(pose.position.x, rampCenterX(offset), blend) + travel * RAMP_SLOPE;
  const yaw = -Math.atan(RAMP_SLOPE) * .5;
  const rotation = new THREE.Quaternion().copy(pose.rotation)
    .slerp(new THREE.Quaternion(0, Math.sin(yaw), 0, Math.cos(yaw)), blend);
  return { ...pose, rotation, position: { x, y: pose.position.y, z: pose.position.z - travel },
    speedKmh: (1 - t) * pose.speedKmh, forwardSpeedMs: (1 - t) * speed,
    braking: true, reversing: false, steerAngle: 0,
    wheels: pose.wheels.map((w, i) => ({ ...w, steering: 0,
      rotation: w.rotation - travel / (i < 2 ? wheelRadius : rearWheelRadius) })),
  };
}
