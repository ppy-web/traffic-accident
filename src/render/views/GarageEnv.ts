import * as THREE from 'three';
import type { GarageLightPreset } from '../../app/Garage';

/**
 * 车库室内环境贴图生成器。
 * 进库、换车比例变化或切换展厅灯光时，对隐藏了展车与奶蛙的车库内部拍一次 128² 立方体贴图，
 * 经 PMREM 烘焙为 scene.environment，使车漆、玻璃与镀铬件真正倒映车库天幕与灯槽。
 */
export class GarageEnv {
  private pmrem?: THREE.PMREMGenerator;
  private target?: THREE.WebGLRenderTarget;
  private key = '';

  update(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    preset: GarageLightPreset,
    scale: number,
    hide: readonly (THREE.Object3D | undefined)[],
  ): THREE.Texture | null {
    const nextKey = `${preset}:${Math.round(scale * 20)}`;
    if (this.target && this.key === nextKey) return this.target.texture;

    const states = hide.map(obj => (obj ? obj.visible : false));
    const prevEnv = scene.environment;
    const prevBg = scene.background;
    const prevTarget = renderer.getRenderTarget();
    const prevClear = renderer.getClearColor(new THREE.Color());
    const prevAlpha = renderer.getClearAlpha();

    const cubeTarget = new THREE.WebGLCubeRenderTarget(128, {
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      type: THREE.HalfFloatType,
    });
    const cubeCamera = new THREE.CubeCamera(0.1, 36 * Math.max(1, scale), cubeTarget);
    cubeCamera.position.set(0, 1.38 * scale, 0);

    try {
      for (const obj of hide) if (obj) obj.visible = false;
      scene.environment = null;
      scene.background = null;
      renderer.setClearColor(0x0c141c, 1);
      cubeCamera.update(renderer, scene);
      const pmrem = this.pmrem ??= new THREE.PMREMGenerator(renderer);
      const next = pmrem.fromCubemap(cubeTarget.texture);
      this.target?.dispose();
      this.target = next;
      this.key = nextKey;
      return next.texture;
    } finally {
      cubeTarget.dispose();
      hide.forEach((obj, i) => {
        if (obj) obj.visible = states[i]!;
      });
      scene.environment = prevEnv;
      scene.background = prevBg;
      renderer.setRenderTarget(prevTarget);
      renderer.setClearColor(prevClear, prevAlpha);
    }
  }

  invalidate(): void {
    this.key = '';
  }

  release(): void {
    this.target?.dispose();
    this.target = undefined;
    this.pmrem?.dispose();
    this.pmrem = undefined;
    this.key = '';
  }
}
