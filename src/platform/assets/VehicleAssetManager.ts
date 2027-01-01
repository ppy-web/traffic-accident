import { vehicleAssets, type GarageModel, type VehicleDetail } from '../../app/Garage';

export type VehicleLoadStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface VehicleLoadNotice {
  vehicle: GarageModel;
  status: 'loading' | 'error';
  bodyReady?: boolean;
  cockpitReady?: boolean;
}

export interface VehicleLoaderDeps {
  /** 最大同时常驻缓存的车型数量（默认 3，对应 G2.4 的 2–3 辆车预算）。 */
  maxCached?: number;
  /** 加载车身 GLB 并在就绪后写入视图；返回是否成功。 */
  loadBody: (model: GarageModel, detail: VehicleDetail, assetId: string) => Promise<boolean>;
  /** 加载专属座舱 GLB；返回是否成功。 */
  loadCockpit: (model: GarageModel, assetId: string) => Promise<boolean>;
  /** 检查指定车型（可选指定精度）是否已在内存中就绪。 */
  hasBody: (model: GarageModel, detail?: VehicleDetail) => boolean;
  /** 检查指定车型专属座舱是否已在内存中就绪。 */
  hasCockpit: (model: GarageModel) => boolean;
  /** 淘汰整车缓存（几何、材质、专属座舱与专属贴图）。 */
  evictVehicle: (model: GarageModel) => void;
  /** 淘汰指定车型的非当前精度版本（例如出库或切档后释放多余精度）。 */
  evictDetail?: (model: GarageModel, detail: VehicleDetail) => void;
  /** 当当前选中车型的加载状态变化时通知 UI。 */
  onNotice?: (notice?: VehicleLoadNotice) => void;
}

/**
 * 玩家车型按需加载、去重、防覆盖与 LRU 缓存控制器（对应 doc/garage-plan.md G2.2–G2.4）。
 * - 相同 (model, detail) 请求复用同一 Promise，避免并发重复拉取。
 * - 使用递增选择序号保证慢网乱序返回时，较早请求不会覆盖最后一次选车结果。
 * - 标准精度失败时自动降级尝试轻量版；全部失败时上报可重试状态，并由视图保留程序化备用车。
 * - 按最近使用顺序维护 2–3 辆车缓存，钉住当前驾驶车和车库预览车防止误淘汰。
 */
export class VehicleAssetManager {
  private readonly maxCached: number;
  private readonly inFlightBody = new Map<string, Promise<boolean>>();
  private readonly inFlightCockpit = new Map<GarageModel, Promise<boolean>>();
  private readonly lru: GarageModel[] = [];
  private readonly pinned = new Set<GarageModel>();
  private readonly statusMap = new Map<GarageModel, VehicleLoadStatus>();
  private selectionSeq = 0;
  private desired?: { model: GarageModel; detail: VehicleDetail };

  constructor(private readonly deps: VehicleLoaderDeps) {
    this.maxCached = Math.max(1, deps.maxCached ?? 3);
  }

  get activeSelection(): { model: GarageModel; detail: VehicleDetail } | undefined {
    return this.desired;
  }

  get cachedVehicles(): readonly GarageModel[] {
    return this.lru;
  }

  getStatus(model: GarageModel): VehicleLoadStatus {
    return this.statusMap.get(model) ?? (this.deps.hasBody(model) ? 'ready' : 'idle');
  }

  /** 更新不可淘汰的钉住车型集合（通常包含当前驾驶车与当前车库预览车）。 */
  setPinned(models: Iterable<GarageModel>): void {
    this.pinned.clear();
    for (const model of models) this.pinned.add(model);
    this.trimCache();
  }

  private touch(model: GarageModel): void {
    const idx = this.lru.indexOf(model);
    if (idx >= 0) this.lru.splice(idx, 1);
    this.lru.push(model);
  }

  private trimCache(): void {
    while (this.lru.length > this.maxCached) {
      // 新请求可能在旧车身或座舱解码时开始。最后一个请求结束后再回收，避免迟到的座舱游离于缓存外。
      const victimIndex = this.lru.findIndex(m => !this.pinned.has(m) && this.desired?.model !== m &&
        !this.inFlightCockpit.has(m) && !this.inFlightBody.has(m + ':standard') && !this.inFlightBody.has(m + ':light'));
      if (victimIndex < 0) break;
      const [victim] = this.lru.splice(victimIndex, 1);
      if (!victim) break;
      this.deps.evictVehicle(victim);
      this.statusMap.set(victim, 'idle');
    }
  }

  private notifyCurrent(): void {
    if (!this.deps.onNotice) return;
    if (!this.desired) {
      this.deps.onNotice(undefined);
      return;
    }
    const status = this.getStatus(this.desired.model);
    if (status === 'loading' || status === 'error') {
      const vehicle = this.desired.model;
      this.deps.onNotice({ vehicle, status, bodyReady:this.deps.hasBody(vehicle),
        cockpitReady:this.deps.hasCockpit(vehicle) });
    } else {
      this.deps.onNotice(undefined);
    }
  }

  private loadBodyOnce(model: GarageModel, detail: VehicleDetail): Promise<boolean> {
    if (this.deps.hasBody(model, detail)) return Promise.resolve(true);
    const key = `${model}:${detail}`;
    const existing = this.inFlightBody.get(key);
    if (existing) return existing;
    const assetId = vehicleAssets[model].models[detail];
    const task = this.deps.loadBody(model, detail, assetId)
      .catch(() => false)
      .finally(() => {
        this.inFlightBody.delete(key);
        this.trimCache();
      });
    this.inFlightBody.set(key, task);
    return task;
  }

  private loadCockpitOnce(model: GarageModel): Promise<boolean> {
    const assetId = vehicleAssets[model].cockpit;
    if (!assetId || this.deps.hasCockpit(model)) return Promise.resolve(true);
    const existing = this.inFlightCockpit.get(model);
    if (existing) return existing;
    const task = this.deps.loadCockpit(model, assetId)
      .catch(() => false)
      .finally(() => {
        this.inFlightCockpit.delete(model);
        this.trimCache();
      });
    this.inFlightCockpit.set(model, task);
    return task;
  }

  /**
   * 选中目标车型与精度并触发按需加载。
   * 返回值表示本次选中在完成时是否仍为最新目标且车身加载成功。
   */
  async select(
    model: GarageModel,
    detail: VehicleDetail,
    options: { cockpit?: boolean } = {},
  ): Promise<boolean> {
    const seq = ++this.selectionSeq;
    this.desired = { model, detail };

    // LRU 按玩家选择的顺序排序，不受网络完成顺序或保护集合的影响。
    this.touch(model);
    const hasBody = this.deps.hasBody(model, detail);
    const needsCab = !!options.cockpit && !!vehicleAssets[model].cockpit && !this.deps.hasCockpit(model);
    this.statusMap.set(model, hasBody && !needsCab ? 'ready' : 'loading');
    this.notifyCurrent();
    let ok = await this.loadBodyOnce(model, detail);
    if (seq === this.selectionSeq && !ok && detail === 'standard') {
      ok = await this.loadBodyOnce(model, 'light');
    }
    const ready = ok || this.deps.hasBody(model);
    // 不为已经离开的车型补拉低模或座舱。已有座舱和精度切换仍复用同一份资源。
    const cabReady = !needsCab || !ready || seq !== this.selectionSeq || await this.loadCockpitOnce(model);
    if (seq !== this.selectionSeq) {
      if (this.desired.model !== model && this.lru.includes(model)) {
        this.statusMap.set(model, this.deps.hasBody(model) ? 'ready' : 'idle');
      }
      return false;
    }
    this.statusMap.set(model, ready && cabReady ? 'ready' : 'error');
    this.notifyCurrent();
    this.trimCache();
    return ready;
  }

  /** 仅确保座舱就绪（例如车库确认选用或进入驾驶舱时）。 */
  ensureCockpit(model: GarageModel): Promise<boolean> {
    return this.loadCockpitOnce(model);
  }

  /** 对当前选中的失败车型重新发起加载。 */
  retryCurrent(options: { cockpit?: boolean } = {}): Promise<boolean> {
    if (!this.desired) return Promise.resolve(false);
    return this.select(this.desired.model, this.desired.detail, options);
  }

  /** 出库或画质稳定后释放非当前精度的冗余模型，并按当前驾驶车收缩缓存。 */
  releaseExtras(activeModel: GarageModel, activeDetail: VehicleDetail): void {
    this.setPinned([activeModel]);
    const otherDetail: VehicleDetail = activeDetail === 'standard' ? 'light' : 'standard';
    if (this.deps.evictDetail) {
      for (const cached of [...this.lru]) {
        if (this.deps.hasBody(cached, activeDetail) && this.deps.hasBody(cached, otherDetail)) {
          this.deps.evictDetail(cached, otherDetail);
        }
      }
    }
    this.trimCache();
  }
}
