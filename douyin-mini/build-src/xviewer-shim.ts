import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export interface GLTFAsset {
  scene: THREE.Group;
  scenes: THREE.Group[];
  animations: THREE.AnimationClip[];
}

/**
 * 极简 Viewer 兼容壳（替代 @xviewer.js/core），直接复用 r160 原生 WebGLRenderer 与 GLTFLoader。
 */
export class MinimalViewer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly canvas: HTMLCanvasElement;
  readonly resources: { load: <T = GLTFAsset>(opts: { url: string }) => Promise<T> };
  readonly compiler = { add: async () => {} };
  private readonly gltfLoader = new GLTFLoader();

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, canvas: HTMLCanvasElement) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.canvas = canvas;
    this.resources = {
      load: async <T = GLTFAsset>(opts: { url: string }): Promise<T> => {
        const asset = await this.gltfLoader.loadAsync(opts.url);
        return asset as unknown as T;
      },
    };
  }

  createRenderTarget(width: number, height: number): THREE.WebGLRenderTarget {
    return new THREE.WebGLRenderTarget(width, height, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
      samples: 0,
    });
  }
}
