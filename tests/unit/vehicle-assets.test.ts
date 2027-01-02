import { describe, expect, it, vi } from 'vitest';
import { vehicleAssets, vehicleDetail, type GarageModel, type VehicleDetail } from '../../src/app/Garage';
import { VehicleAssetManager, type VehicleLoadNotice } from '../../src/platform/assets/VehicleAssetManager';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('G2.1 · 车型资源清单与画质选模规则', () => {
  it('五款车型均登记缩略图、双精度模型 ID、原厂色、车漆和灯组', () => {
    const models = Object.keys(vehicleAssets) as GarageModel[];
    expect(models[0]).toBe('lumin');
    for (const id of models) {
      const entry = vehicleAssets[id];
      expect(entry.thumbnail).toMatch(/^\.\/assets\/garage\/[\w-]+\.webp$/);
      expect(entry.models.standard).toBeTruthy();
      expect(entry.models.light).toBeTruthy();
      expect(entry.original.body).toMatch(/^#[0-9a-f]{6}$/i);
      expect(entry.finishes[0]).toBe('original');
      expect(entry.paintParts.length).toBeGreaterThan(0);
      expect(Object.keys(entry.lamps).length).toBeGreaterThan(0);
    }
    expect(vehicleAssets.su7.action).toBe('wing');
    expect(vehicleAssets['sedan-v1'].action).toBe('police');
    expect(vehicleAssets.v800.lampMap).toBe('v800-koi');
  });

  it('桌面 Q0/Q1 与全部移动端选用轻量版，桌面 Q2/Q3 选用标准版', () => {
    expect(vehicleDetail(false, 'Q3')).toBe('standard');
    expect(vehicleDetail(false, 'Q2')).toBe('standard');
    expect(vehicleDetail(false, 'Q1')).toBe('light');
    expect(vehicleDetail(false, 'Q0')).toBe('light');
    for (const tier of ['Q3', 'Q2', 'Q1', 'Q0'] as const) {
      expect(vehicleDetail(true, tier)).toBe('light');
    }
  });
});

describe('G2.2 / G2.4 · 按需加载、去重、防竞态、降级重试与 LRU 释放', () => {
  function createHarness(maxCached = 3) {
    const loadedBodies = new Map<GarageModel, Set<VehicleDetail>>();
    const loadedCockpits = new Set<GarageModel>();
    const evictedVehicles: GarageModel[] = [];
    const evictedDetails: Array<[GarageModel, VehicleDetail]> = [];
    const notices: Array<VehicleLoadNotice | undefined> = [];
    const pending = new Map<string, ReturnType<typeof deferred<boolean>>>();
    const loadCalls: string[] = [];

    const manager = new VehicleAssetManager({
      maxCached,
      loadBody: async (model, detail) => {
        const key = `${model}:${detail}`;
        loadCalls.push(key);
        const gate = pending.get(key);
        const ok = gate ? await gate.promise : true;
        if (ok) {
          let set = loadedBodies.get(model);
          if (!set) loadedBodies.set(model, set = new Set());
          set.add(detail);
        }
        return ok;
      },
      loadCockpit: async model => {
        loadedCockpits.add(model);
        return true;
      },
      hasBody: (model, detail) => {
        const set = loadedBodies.get(model);
        return detail ? !!set?.has(detail) : (set?.size ?? 0) > 0;
      },
      hasCockpit: model => model === 'sedan-v1' || loadedCockpits.has(model),
      evictVehicle: model => {
        loadedBodies.delete(model);
        loadedCockpits.delete(model);
        evictedVehicles.push(model);
      },
      evictDetail: (model, detail) => {
        loadedBodies.get(model)?.delete(detail);
        evictedDetails.push([model, detail]);
      },
      onNotice: n => notices.push(n),
    });

    return { manager, loadedBodies, loadedCockpits, evictedVehicles, evictedDetails, notices, pending, loadCalls };
  }

  it('相同车型与精度的并发请求只发起一次加载', async () => {
    const h = createHarness();
    const gate = deferred<boolean>();
    h.pending.set('su7:standard', gate);

    const p1 = h.manager.select('su7', 'standard', { cockpit: true });
    const p2 = h.manager.select('su7', 'standard', { cockpit: true });
    expect(h.loadCalls).toEqual(['su7:standard']);

    gate.resolve(true);
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toBe(false); // p1 已被后发同款选择刷新序号
    expect(r2).toBe(true);
    expect(h.loadCalls).toEqual(['su7:standard']);
  });

  it('慢网下连续切换 SU7 → 轩逸 → 重卡，较早返回的请求不会覆盖最后选择', async () => {
    const h = createHarness();
    const gSu7 = deferred<boolean>();
    const gSedan = deferred<boolean>();
    const gTruck = deferred<boolean>();
    h.pending.set('su7:standard', gSu7);
    h.pending.set('sedan-v1:standard', gSedan);
    h.pending.set('heavy-truck:standard', gTruck);

    const pSu7 = h.manager.select('su7', 'standard');
    const pSedan = h.manager.select('sedan-v1', 'standard');
    const pTruck = h.manager.select('heavy-truck', 'standard');

    // 先完成重卡，再乱序完成 SU7 和轩逸
    gTruck.resolve(true);
    expect(await pTruck).toBe(true);
    expect(h.manager.activeSelection).toEqual({ model: 'heavy-truck', detail: 'standard' });

    gSu7.resolve(false);
    gSedan.resolve(true);
    expect(await pSu7).toBe(false);
    expect(await pSedan).toBe(false);

    // 最终状态仍为重卡且无错误残留
    expect(h.manager.activeSelection).toEqual({ model: 'heavy-truck', detail: 'standard' });
    expect(h.notices.at(-1)).toBeUndefined();
  });

  it('标准精度失败时自动回退轻量版；全部失败时上报错误并支持重试', async () => {
    const h = createHarness();
    const gStd = deferred<boolean>();
    const gLight = deferred<boolean>();
    h.pending.set('v800:standard', gStd);
    h.pending.set('v800:light', gLight);

    const p1 = h.manager.select('v800', 'standard');
    gStd.resolve(false);
    gLight.resolve(true);
    expect(await p1).toBe(true);
    expect(h.loadedBodies.get('v800')?.has('light')).toBe(true);
    expect(h.manager.getStatus('v800')).toBe('ready');

    // 全部失败 -> error -> retry 成功
    const gFailStd = deferred<boolean>();
    const gFailLight = deferred<boolean>();
    h.pending.set('su7:standard', gFailStd);
    h.pending.set('su7:light', gFailLight);

    const p2 = h.manager.select('su7', 'standard');
    gFailStd.resolve(false);
    gFailLight.resolve(false);
    expect(await p2).toBe(false);
    expect(h.manager.getStatus('su7')).toBe('error');
    expect(h.notices.at(-1)).toMatchObject({ vehicle: 'su7', status: 'error' });

    h.pending.delete('su7:standard');
    h.pending.delete('su7:light');
    expect(await h.manager.retryCurrent({ cockpit: true })).toBe(true);
    expect(h.manager.getStatus('su7')).toBe('ready');
    expect(h.notices.at(-1)).toBeUndefined();
  });

  it('LRU 缓存上限为 3 辆，淘汰最早且未被钉住的车型；出库释放非当前精度', async () => {
    const h = createHarness(3);
    h.manager.setPinned(['sedan-v1']);
    await h.manager.select('sedan-v1', 'standard');
    await h.manager.select('su7', 'standard');
    await h.manager.select('v800', 'standard');
    expect(h.evictedVehicles).toEqual([]);

    // 载入第 4 辆车时，sedan-v1 被钉住，应淘汰最早的未钉住车型 su7
    h.manager.setPinned(['sedan-v1', 'heavy-truck']);
    await h.manager.select('heavy-truck', 'standard');
    expect(h.evictedVehicles).toEqual(['su7']);
    expect(h.manager.cachedVehicles).toEqual(['sedan-v1', 'v800', 'heavy-truck']);

    // 切档加载轻量版后，出库释放非当前精度
    await h.manager.select('heavy-truck', 'light');
    expect(h.loadedBodies.get('heavy-truck')?.has('standard')).toBe(true);
    expect(h.loadedBodies.get('heavy-truck')?.has('light')).toBe(true);
    h.manager.releaseExtras('heavy-truck', 'light');
    expect(h.evictedDetails).toContainEqual(['heavy-truck', 'standard']);
    expect(h.loadedBodies.get('heavy-truck')?.has('light')).toBe(true);
    expect(h.loadedBodies.get('heavy-truck')?.has('standard')).toBe(false);
  });

  it('不传 evictDetail 时 releaseExtras 仍可安全收缩钉住状态', async () => {
    const spy = vi.fn();
    const manager = new VehicleAssetManager({
      maxCached: 2,
      loadBody: async () => true,
      loadCockpit: async () => true,
      hasBody: () => false,
      hasCockpit: () => true,
      evictVehicle: spy,
    });
    manager.setPinned(['sedan-v1', 'su7']);
    await manager.select('sedan-v1', 'standard');
    await manager.select('su7', 'standard');
    await manager.select('v800', 'standard');
    manager.releaseExtras('v800', 'standard');
    expect(spy).toHaveBeenCalledTimes(1);
  });
});
