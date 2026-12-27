import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SeededRandom } from '../../src/core/rng/SeededRandom';
import { TrafficSystem, type TrafficCar } from '../../src/core/traffic/TrafficSystem';
import type { PlayerVehicle } from '../../src/core/types';
import { selectDetailIds } from '../../src/render/views/TrafficModels';
import {
  buildLowCandidateGeometry,
  NPC_CANDIDATE_MODELS,
  NpcCandidateMeshes,
  resolveNpcCandidate,
} from '../../src/render/views/vehicles/NpcCandidateMeshes';
import { buildNpcCandidateCoachwork } from '../../src/render/views/vehicles/PlayerBody';

const ALL_PLAYER_VEHICLES: readonly PlayerVehicle[] = [
  'sedan-v1',
  'police',
  'su7',
  'v800',
  'minivan',
  'heavy-truck',
] as const;

describe('未选中玩家候选车型出现在车流', () => {
  it.each(ALL_PLAYER_VEHICLES)('当玩家选择 %s 时，街机与经典车流只出现其余未选中候选车型且不含当前选中车型', playerVehicle => {
    for (const arcade of [true, false]) {
      const traffic = new TrafficSystem();
      const rng = new SeededRandom(7);
      traffic.reset(rng, arcade);
      traffic.growTo(arcade ? 41 : 38, 0, rng, arcade, 'plain');

      const seen = new Set<string>();
      for (const car of traffic.cars) {
        const assigned = resolveNpcCandidate(car, playerVehicle);
        if (!assigned) continue;
        expect(assigned.model).not.toBe(playerVehicle);
        expect(assigned.scale).toBeGreaterThan(0.8);
        expect(assigned.scale).toBeLessThanOrEqual(1.0);
        seen.add(assigned.model);
      }

      const expected = NPC_CANDIDATE_MODELS.filter(m => m !== playerVehicle);
      expect([...seen].sort()).toEqual([...expected].sort());
    }
  });

  it('不替换 Boss、巡逻警车、大客车及乱入非机动车/拖拉机，且同车映射稳定可复现', () => {
    const base: Pick<TrafficCar, 'id' | 'kind' | 'truck' | 'boss'> = { id: 21, kind: 'sedan' };
    const first = resolveNpcCandidate(base, 'sedan-v1');
    expect(first).not.toBeNull();
    expect(resolveNpcCandidate(base, 'sedan-v1')).toEqual(first);
    expect(resolveNpcCandidate({ ...base, boss: 'drift' }, 'sedan-v1')).toBeNull();
    expect(resolveNpcCandidate({ id: 7, kind: 'truck', truck: true, boss: 'freight' }, 'sedan-v1')).toBeNull();

    for (const kind of ['police', 'bus', 'etrike', 'ebike', 'tractor'] as const) {
      for (let id = 1; id <= 40; id++) {
        expect(resolveNpcCandidate({ id, kind }, 'sedan-v1')).toBeNull();
      }
    }
  });
});

describe('NPC 候选车型轻量烘焙与实例化批量隐藏', () => {
  it('四款候选车均可烘焙为紧凑顶点色车身 + 独立刹车尾灯几何，底盘贴地且无 NaN', () => {
    for (const model of NPC_CANDIDATE_MODELS) {
      const { body, tail } = buildNpcCandidateCoachwork(model).buildBaked();
      const pos = body.getAttribute('position');
      const norm = body.getAttribute('normal');
      const col = body.getAttribute('color');
      expect(pos.count).toBeGreaterThan(100);
      expect(norm.count).toBe(pos.count);
      expect(col.count).toBe(pos.count);

      const bodyTris = (body.index ? body.index.count : pos.count) / 3;
      const tailTris = (tail.index ? tail.index.count : tail.getAttribute('position').count) / 3;
      expect(bodyTris).toBeGreaterThan(200);
      expect(bodyTris).toBeLessThan(9500);
      expect(tailTris).toBeGreaterThan(0);

      let allFinite = true;
      for (let i = 0; i < pos.count; i++) {
        if (!Number.isFinite(pos.getX(i)) || !Number.isFinite(pos.getY(i)) || !Number.isFinite(pos.getZ(i))) {
          allFinite = false;
          break;
        }
      }
      expect(allFinite).toBe(true);

      const box = new THREE.Box3().setFromBufferAttribute(pos as THREE.BufferAttribute);
      expect(box.min.y).toBeGreaterThanOrEqual(-0.03);
      expect(box.min.y).toBeLessThanOrEqual(0.03);
      expect(box.max.y).toBeLessThan(4.0);

      body.dispose();
      tail.dispose();

      // 远景与后视镜极简剪影保持极低面数并贴地
      const low = buildLowCandidateGeometry(model);
      const lowPos = low.getAttribute('position');
      const lowTris = (low.index ? low.index.count : lowPos.count) / 3;
      expect(lowTris).toBeGreaterThan(40);
      expect(lowTris).toBeLessThan(600);
      const lowBox = new THREE.Box3().setFromBufferAttribute(lowPos as THREE.BufferAttribute);
      expect(lowBox.min.y).toBeGreaterThanOrEqual(-0.03);
      expect(lowBox.min.y).toBeLessThanOrEqual(0.03);
      low.dispose();
    }
  });

  it('NpcCandidateMeshes 按距离分层（主镜头 Layer3 / 远景 Layer0 / 后视镜 Layer4），空批次隐藏零开销', () => {
    const meshes = new NpcCandidateMeshes();
    meshes.warm();
    expect(meshes.root.children).toHaveLength(NPC_CANDIDATE_MODELS.length * 4);
    for (const child of meshes.root.children) {
      expect(child.visible).toBe(false);
      expect(child.castShadow).toBe(false);
    }

    const m = new THREE.Matrix4().makeTranslation(3, 0, -25);
    meshes.begin();
    // 前方近中距：仅主镜头高模可见（不入后视镜）
    meshes.add('su7', m, true, 35, 120);
    // 旁侧刚超车：主镜头高模 + 后视镜极简剪影（避免镜中重绘高模）
    meshes.add('v800', m, false, -6, 120);
    // 远距：仅远景极简剪影可见
    meshes.add('heavy-truck', m, false, 210, 120);
    meshes.commit();

    const visibleNames = meshes.root.children.filter(c => c.visible).map(c => c.name).sort();
    expect(visibleNames).toEqual([
      'NpcCandidateBody_su7',
      'NpcCandidateBody_v800',
      'NpcCandidateFar_heavy-truck',
      'NpcCandidateMirror_v800',
      'NpcCandidateTail_su7',
      'NpcCandidateTail_v800',
    ]);

    expect(meshes.root.getObjectByName('NpcCandidateBody_su7')?.layers.mask).toBe(1 << 3);
    expect(meshes.root.getObjectByName('NpcCandidateFar_heavy-truck')?.layers.mask).toBe(1 << 0);
    expect(meshes.root.getObjectByName('NpcCandidateMirror_v800')?.layers.mask).toBe(1 << 4);

    meshes.begin();
    meshes.commit();
    expect(meshes.root.children.every(c => !c.visible)).toBe(true);
  });
});

describe('NPC 近景高模距离优先分配与防闪烁滞回', () => {
  it('按距离优先把高模槽位给最近的车，不受数组原始顺序干扰', () => {
    const candidates = [
      { id: 1, ds: 58 },
      { id: 2, ds: 55 },
      { id: 3, ds: 52 },
      { id: 4, ds: 12 },
      { id: 5, ds: 5 },
      { id: 6, ds: -4 },
    ];
    const picked = selectDetailIds(candidates, new Set(), 3, 62);
    expect(picked).toEqual([6, 5, 4]);
  });

  it('已持有高模的车辆在滞回区间内不反复闪切，驶出滞回上限后平滑退回简模', () => {
    // 未持有高模的车在 63m（超过 enterRange=62）不会被分配
    expect(selectDetailIds([{ id: 10, ds: 63 }], new Set(), 1, 62)).toEqual([]);
    // 已持有高模的车在 65m（仍在 62+6=68 滞回区内）继续保持高模
    expect(selectDetailIds([{ id: 10, ds: 65 }], new Set([10]), 1, 62)).toEqual([10]);
    // 超过滞回上限 68m 后退回简模
    expect(selectDetailIds([{ id: 10, ds: 69 }], new Set([10]), 1, 62)).toEqual([]);
    // 相等距离竞争时，当前持有高模的车享有轻微粘性优先，防止逐帧互换
    expect(
      selectDetailIds([{ id: 1, ds: 20 }, { id: 2, ds: 19 }], new Set([1]), 1, 62),
    ).toEqual([1]);
    // 新车明显更近（超过粘性阈值 3m）时平滑接管高模槽位
    expect(
      selectDetailIds([{ id: 1, ds: 25 }, { id: 2, ds: 18 }], new Set([1]), 1, 62),
    ).toEqual([2]);
  });
});
