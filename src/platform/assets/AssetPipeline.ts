export interface AssetEntry {
  id: string;
  path: string;
  type: 'json' | 'gltf' | 'audio' | 'texture' | 'font' | 'js' | 'wasm' | 'icon';
  bytes: number;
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
    const manifest = (await res.json()) as AssetManifest;
    if (manifest?.version !== 1 || !Array.isArray(manifest.assets) ||
        manifest.assets.some(a => !a || typeof a.path !== 'string' || !a.path.startsWith('./') ||
          new URL(a.path,document.baseURI).origin !== location.origin)) throw Error('Invalid asset manifest');
    this.manifest = manifest;
    return this.manifest;
  }

  getEntry(id: string): AssetEntry | undefined {
    return this.manifest?.assets.find((item) => item.id === id);
  }
}
