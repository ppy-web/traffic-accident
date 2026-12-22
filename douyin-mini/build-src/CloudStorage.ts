import type { PlayerVehicle } from '../../src/core/types';
import type { Records } from '../../src/platform/storage/RecordsStore';

export interface CloudArchiveData {
  version: 1;
  locale: 'zh-CN' | 'en';
  vehicle: PlayerVehicle;
  bgm: boolean;
  warning: boolean;
  distanceHint: boolean;
  laneAssist: boolean;
  slowMode: 'manual' | 'auto' | 'off';
  records: Records;
}

const DEFAULT_ARCHIVE = (): CloudArchiveData => ({
  version: 1,
  locale: 'zh-CN',
  vehicle: 'sedan-v1',
  bgm: true,
  warning: true,
  distanceHint: false,
  laneAssist: false,
  slowMode: 'manual',
  records: {
    version: 1,
    best: { score: null, distanceMeters: 0, avoided: 0 },
    recent: [],
  },
});

/**
 * 抖音小站云存档封装：统一走 dy.loadArchive / dy.saveArchive，失败或模拟器未实现时平滑降级内存状态。
 */
export class CloudStorage {
  private data: CloudArchiveData = DEFAULT_ARCHIVE();
  private loaded = false;
  private dirty = false;

  get snapshot(): CloudArchiveData {
    return this.data;
  }

  async load(): Promise<CloudArchiveData> {
    if (this.loaded) return this.data;
    this.loaded = true;
    try {
      const d = (globalThis as {
        dy?: { loadArchive?: () => Promise<{ ok?: boolean; exist?: boolean; archive?: string | null }> };
      }).dy;
      if (d && typeof d.loadArchive === 'function') {
        const res = await d.loadArchive();
        if (res && res.ok && res.exist && typeof res.archive === 'string' && !this.dirty) {
          const obj = JSON.parse(res.archive) as Partial<CloudArchiveData>;
          this.data = {
            ...DEFAULT_ARCHIVE(),
            ...obj,
            records: obj.records && Array.isArray(obj.records.recent)
              ? obj.records
              : this.data.records,
          };
        }
      }
    } catch {
      // 读档失败照常继续游玩
    }
    return this.data;
  }

  patch(next: Partial<CloudArchiveData>): void {
    this.dirty = true;
    this.data = { ...this.data, ...next };
    void this.save();
  }

  async save(): Promise<void> {
    try {
      const d = (globalThis as { dy?: { saveArchive?: (payload: string) => Promise<unknown> } }).dy;
      if (d && typeof d.saveArchive === 'function') {
        await d.saveArchive(JSON.stringify(this.data));
      }
    } catch {
      // 云存档失败不影响正常游玩
    }
  }
}
