import * as THREE from 'three';
import { makeDaylight } from '../../src/render/views/Daylight';

const textures = [
  'day-sky', 'country-light', 'asphalt', 'asphalt-normal', 'embankment', 'roadside-trees',
  'billboard-gx-blue', 'billboard-gx-red', 'billboard-tts', 'billboard-frog-group',
] as const;
export type Landscape = Partial<Record<typeof textures[number], THREE.Texture>>;
export const HIGHWAY_FOG_END = 320;
export const HIGHWAY_FOG_MAX = 460;
const haze = 0xc7d8e1;

export async function loadLandscape(resolve: (id: string) => string | undefined): Promise<Landscape> {
  const loader = new THREE.TextureLoader();
  const result: Landscape = {};
  await Promise.all(textures.map(async id => {
    const url = resolve(id);
    if (!url) return;
    try {
      const map = await loader.loadAsync(url);
      if (id !== 'asphalt-normal') map.colorSpace = THREE.SRGBColorSpace;
      if (id === 'asphalt' || id === 'asphalt-normal' || id === 'embankment') {
        map.wrapS = map.wrapT = THREE.RepeatWrapping;
        map.anisotropy = id === 'asphalt' ? 4 : 2;
      }
      result[id] = map;
    } catch {
      console.warn('[Landscape] Using built-in fallback for', id);
    }
  }));
  return result;
}

export function skyHaze(material: THREE.Material, map?: THREE.Texture): void {
  if (!map) return;
  const base = material.onBeforeCompile.bind(material);
  const program = material.customProgramCacheKey();
  material.customProgramCacheKey = () => program + '-skyHaze';
  material.onBeforeCompile = (shader, renderer) => {
    base(shader, renderer);
    shader.uniforms.horizon = { value: map };
    shader.vertexShader = 'varying vec3 toHorizon;\n' + shader.vertexShader.replace('#include <fog_vertex>', `
      #include <fog_vertex>
      toHorizon = (modelMatrix * vec4(transformed, 1.)).xyz - cameraPosition;
    `);
    shader.fragmentShader = 'uniform sampler2D horizon; varying vec3 toHorizon;\n' +
      shader.fragmentShader.replace('#include <fog_fragment>', `
        #include <fog_fragment>
        #if defined(USE_FOG) && !defined(FOG_EXP2)
          if (vFogDepth > fogFar * .45 && toHorizon.y > 0.) {
            vec3 ray = normalize(toHorizon);
            vec2 uvSky = vec2(.5 + atan(ray.z, ray.x) * .15915494, asin(ray.y) * .63661977);
            vec3 sky = linearToOutputTexel(texture2D(horizon, uvSky)).rgb;
            gl_FragColor.rgb += (sky - fogColor) * fogFactor * smoothstep(.45, 1., vFogDepth / fogFar);
          }
        #endif
      `);
  };
}

function dome(map: THREE.Texture): THREE.Mesh {
  const sphere = new THREE.SphereGeometry(95, 36, 14);
  const uv = sphere.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 1 - uv.getX(i), Math.max(0, 2 * uv.getY(i) - 1));
  map.wrapS = THREE.RepeatWrapping;
  const sky = new THREE.Mesh(sphere, new THREE.MeshBasicMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false, map,
  }));
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  sky.onBeforeRender = (_renderer, _scene, camera) => sky.matrixWorld.copyPosition(camera.matrixWorld);
  return sky;
}

/**
 * r160 兼容日间光照与天空：
 * - 移除 r165+ 才有的 shadow.intensity 和 scene.environmentIntensity
 * - 统一限制阴影贴图 <= 1024，并复用 PMREM 烘焙环境贴图
 */
export function daylight(scene: THREE.Scene, renderer: THREE.WebGLRenderer, maps: Landscape) {
  const lightMap = maps['country-light'] ?? makeDaylight();
  lightMap.mapping = THREE.EquirectangularReflectionMapping;
  if (maps['day-sky']) {
    scene.background = new THREE.Color(haze);
    scene.add(dome(maps['day-sky']));
  } else {
    scene.background = lightMap;
  }
  const fog = new THREE.Fog(haze, 53, HIGHWAY_FOG_END);
  scene.fog = fog;
  if (typeof dy !== 'undefined' && typeof dy?.platform?.bakeEnvMap === 'function') {
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromEquirectangular(lightMap).texture;
    pmrem.dispose();
  } else {
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromEquirectangular(lightMap).texture;
    pmrem.dispose();
  }

  const ambient = new THREE.HemisphereLight(0xe3efff, 0xb7a898, 1.0);
  const sun = new THREE.DirectionalLight(0xfff0dc, 3.15);
  const shadow = sun.shadow;
  sun.castShadow = renderer.shadowMap.enabled;
  shadow.mapSize.set(1024, 1024);
  const size = 52;
  Object.assign(shadow.camera, { near: 15, far: 132, left: -size / 2, right: size / 2, top: size / 2, bottom: -size / 2 });
  shadow.camera.updateProjectionMatrix();
  shadow.bias = -0.00022;
  shadow.normalBias = 0.018;
  shadow.radius = 2;
  scene.add(ambient, sun, sun.target);

  const offset = new THREE.Vector3(38.2, 48, 27.8);
  const right = new THREE.Vector3(offset.z, 0, -offset.x).normalize();
  const up = new THREE.Vector3().crossVectors(offset, right).normalize();
  function update(position: THREE.Vector3, cover: number, s: number, speedKmh = 80, maxFar = HIGHWAY_FOG_MAX) {
    const center = sun.target.position.set(position.x, 0, position.z - 11);
    const unit = size / shadow.mapSize.width;
    for (const axis of [right, up]) {
      const d = center.dot(axis);
      center.addScaledVector(axis, Math.round(d / unit) * unit - d);
    }
    sun.position.copy(center).add(offset);
    sun.target.updateMatrixWorld();
    sun.intensity = 3.15 * (1 - cover * 0.86);
    ambient.intensity = 1.0 - cover * 0.56;
    const targetFar = Math.min(maxFar, HIGHWAY_FOG_END + Math.max(0, speedKmh - 140) * 0.65);
    fog.far = THREE.MathUtils.lerp(fog.far, targetFar, 0.08);
    fog.color.setHex(haze).multiplyScalar(1 - cover * 0.58);
    if (scene.background instanceof THREE.Color) {
      scene.background.setHex(haze).multiplyScalar(1 - cover * 0.58);
    }
    void s;
  }

  return { sun, ambient, fog, update };
}
