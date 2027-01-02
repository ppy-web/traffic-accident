import * as THREE from 'three';
import type { GarageModel } from '../../../app/Garage';
import { PLAYER_VEHICLES, wheelRadiusAt } from '../../../core/PlayerVehicles';

// GLB 将底漆颜色放在顶点色或材质色里。主副色、活动尾翼和驾驶位可见的机盖共用漆层参数。
export const paintLayers = {
  'sedan-v1': { metalness:.25, roughness:.32, clearcoat:.92, clearcoatRoughness:.105, envMapIntensity:1.04 },
  macaron: { metalness:.16, roughness:.31, clearcoat:.97, clearcoatRoughness:.105, envMapIntensity:1.06 },
  su7: { metalness:.54, roughness:.31, clearcoat:1, clearcoatRoughness:.085, envMapIntensity:1.18 },
  v800: { metalness:.49, roughness:.32, clearcoat:.98, clearcoatRoughness:.095, envMapIntensity:1.16 },
  accent: { metalness:.58, roughness:.36, clearcoat:.89, clearcoatRoughness:.125, envMapIntensity:1.08 },
  'heavy-truck': { metalness:.18, roughness:.4, clearcoat:.64, clearcoatRoughness:.18, envMapIntensity:.96 },
};

export function vehiclePaint(source: THREE.MeshStandardMaterial, id: GarageModel, accent = false) {
  let paint: THREE.MeshPhysicalMaterial;
  if (source instanceof THREE.MeshPhysicalMaterial) {
    paint = source.clone();
  } else {
    // Physical.copy 只接受完整的物理材质。复制标准层后恢复物理着色器的宏定义。
    paint = new THREE.MeshPhysicalMaterial();
    const defines = paint.defines;
    THREE.MeshStandardMaterial.prototype.copy.call(paint, source);
    paint.defines = defines;
  }
  paint.setValues(paintLayers[accent ? 'accent' : id]);
  return paint;
}

// 轮辋最外唇半径（米），含原厂装饰圈，比可换轮面略大。各级 GLB 都以轮心为原点、X 为轴。
const lip: Record<GarageModel, number> = { 'sedan-v1':.222, su7:.281, macaron:.164, v800:.316, 'heavy-truck':.306 };

function wheelFinish(mat: THREE.MeshStandardMaterial, id: GarageModel, front: boolean) {
  const radius = wheelRadiusAt(PLAYER_VEHICLES[id],front ? 0 : 2);
  mat.metalness = id === 'heavy-truck' ? .62 : .69;
  mat.roughness = id === 'heavy-truck' ? .36 : .235;
  mat.envMapIntensity = 1.36;
  mat.customProgramCacheKey = () => 'factory-wheel-v1';
  mat.onBeforeCompile = shader => {
    shader.uniforms.wheelRadii = { value: new THREE.Vector2(lip[id], radius) };
    const varying = 'varying float rimDistance;\n';
    shader.vertexShader = varying + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      rimDistance = length(position.yz);
    `);
    shader.fragmentShader = varying + 'uniform vec2 wheelRadii;\n' +
      shader.fragmentShader.replace('#include <metalnessmap_fragment>', `
        #include <metalnessmap_fragment>
        // 一个网格同时包含轮辐、制动盘和轮胎。按实际截面分区，镜像和滚动不改变分界。
        float r = rimDistance;
        float rubber = smoothstep(wheelRadii.x-.002, wheelRadii.x+.003, r);
        float sidewall = (r-wheelRadii.x)/(wheelRadii.y-wheelRadii.x);
        float bead = abs(abs(sidewall-.5)-.29);
        float relief = 1.-smoothstep(.008,.032+fwidth(sidewall),bead);
        relief *= 1.-smoothstep(.04,.20,fwidth(sidewall));
        float face = smoothstep(.065,.48,max(diffuseColor.r,diffuseColor.g));
        float tread = smoothstep(.72,.97,sidewall);
        metalnessFactor *= 1.-rubber;
        roughnessFactor = mix(roughnessFactor+.165*(1.-face),.73+.13*tread-.12*relief,rubber);
        diffuseColor.rgb *= 1.+rubber*(.28*relief-.16*tread);
      `);
  };
}

/** 模板由资源缓存持有。每台车单独绑定反射、灯光和着色器，不污染下次加载。 */
export function vehicleMaterial(source: THREE.MeshStandardMaterial, id: GarageModel, node: string) {
  if (['Coachwork','Accent','Spoiler'].includes(source.name)) {
    return vehiclePaint(source,id,source.name === 'Accent');
  }
  const mat = source.clone();
  if (/^Wheel_[FRT][LR]$/.test(node)) {
    wheelFinish(mat, id, node.startsWith('Wheel_F'));
  } else if (source.name === 'Glass') {
    mat.transparent = true;
    mat.depthWrite = false;
    mat.forceSinglePass = true;
    mat.metalness = 0;
    mat.roughness = .085;
    mat.envMapIntensity = 1.28;
    if (mat instanceof THREE.MeshPhysicalMaterial) mat.transmission = 0;
  } else if (source.name === 'Chrome' || source.name === 'Metal') {
    mat.metalness = .94;
    mat.roughness = source.name === 'Chrome' ? .145 : .29;
    mat.envMapIntensity = 1.22;
  } else if (source.name === 'Rubber' || source.name === 'Intake') {
    mat.metalness = 0;
    mat.roughness = .78;
  }
  return mat;
}
