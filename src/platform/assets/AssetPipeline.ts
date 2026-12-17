export interface AssetEntry {
  id: string;
  path: string;
  type: 'json' | 'gltf' | 'audio' | 'texture';
  group: 'critical' | 'firstDrive' | 'deferred';
  critical: boolean;
  fallback?: string;
  licenseId: string;
}

export interface AssetManifest {
  version: number;
  assets: AssetEntry[];
}

/**
 * 站内资源清单加载器（对应 doc/plan.md §8.2 & doc/architecture.md §5.16）
 */
export class AssetPipeline {
  private manifest: AssetManifest | null = null;

  async loadManifest(url = './assets/manifest.json'): Promise<AssetManifest> {
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`无法加载站内资源清单 manifest.json (${res.status})`);
    }
    this.manifest = (await res.json()) as AssetManifest;
    return this.manifest;
  }

  getEntry(id: string): AssetEntry | undefined {
    return this.manifest?.assets.find((item) => item.id === id);
  }
}
