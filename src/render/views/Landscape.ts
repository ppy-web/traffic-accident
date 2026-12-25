import * as THREE from 'three';
import { makeDaylight } from './Daylight';

const CORE_TEXTURES = ['day-sky','country-light','asphalt','asphalt-normal','embankment','roadside-trees'] as const;
const BILLBOARD_TEXTURES = ['billboard-gx-blue','billboard-gx-red','billboard-tts','billboard-frog-group'] as const;
export type Landscape = Partial<Record<typeof CORE_TEXTURES[number] | typeof BILLBOARD_TEXTURES[number], THREE.Texture>>;
export const HIGHWAY_FOG_END = 320;
export const HIGHWAY_FOG_MAX = 460;
const haze = 0xc7d8e1;

/** 各张首屏核心贴图独立降级，不含大尺寸跨路海报以免阻塞进入首页。 */
export async function loadLandscape(resolve: (id: string) => string | undefined): Promise<Landscape> {
  const loader = new THREE.TextureLoader();
  const result: Landscape = {};
  await Promise.all(CORE_TEXTURES.map(async id => {
    const url = resolve(id);
    if (!url) return;
    try {
      const map = await loader.loadAsync(url);
      if (id !== 'asphalt-normal') map.colorSpace = THREE.SRGBColorSpace;
      if (id === 'asphalt' || id === 'asphalt-normal' || id === 'embankment') {
        map.wrapS = map.wrapT = THREE.RepeatWrapping;
        map.anisotropy = id === 'asphalt' ? 8 : 2;
      }
      result[id] = map;
    } catch {
      console.warn('[Landscape] Using built-in fallback for',id);
    }
  }));
  return result;
}

/** 后台懒加载跨路广告牌贴图，单张失败静默跳过。 */
export async function loadBillboards(resolve: (id: string) => string | undefined): Promise<THREE.Texture[]> {
  const loader = new THREE.TextureLoader();
  const loaded = await Promise.all(BILLBOARD_TEXTURES.map(async id => {
    const url = resolve(id);
    if (!url) return null;
    try {
      const map = await loader.loadAsync(url);
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 4;
      return map;
    } catch {
      console.warn('[Landscape] Skipping billboard texture', id);
      return null;
    }
  }));
  return loaded.filter((map): map is NonNullable<typeof map> => !!map);
}

/**
 * 山脊、远林和高楼的轮廓高于地平线。远端雾色在相同仰角过渡到天球颜色，
 * 避免使用单色雾时，已经到达雾尽头的树梢仍在云层前留下浅色剪影。
 */
export function skyHaze(material: THREE.Material, map?: THREE.Texture): void {
  if (!map) return;
  const base = material.onBeforeCompile.bind(material);
  const program = material.customProgramCacheKey();
  material.customProgramCacheKey = () => program+'-skyHaze';
  material.onBeforeCompile = (shader, renderer) => {
    base(shader,renderer);
    shader.uniforms.horizon = {value:map};
    shader.vertexShader = 'varying vec3 toHorizon;\n' + shader.vertexShader.replace('#include <fog_vertex>',`
      #include <fog_vertex>
      toHorizon = (modelMatrix*vec4(transformed,1.)).xyz - cameraPosition;
    `);
    shader.fragmentShader = 'uniform sampler2D horizon; varying vec3 toHorizon;\n' +
      shader.fragmentShader.replace('#include <fog_fragment>',`
        #include <fog_fragment>
        #if defined(USE_FOG) && !defined(FOG_EXP2)
          if (vFogDepth > fogFar*.45 && toHorizon.y > 0.) {
            vec3 ray = normalize(toHorizon);
            vec2 uvSky = vec2(.5+atan(ray.z,ray.x)*.15915494,asin(ray.y)*.63661977);
            vec3 sky = linearToOutputTexel(textureLod(horizon,uvSky,1.)).rgb;
            gl_FragColor.rgb += (sky-fogColor)*fogFactor*smoothstep(.45,1.,vFogDepth/fogFar);
          }
        #endif
      `);
  };
}

/** 大图仅绘制天空，用小图做 PMREM，避免为每个相机生成高分辨率立方贴图。 */
function dome(map: THREE.Texture): THREE.Mesh {
  const sphere = new THREE.SphereGeometry(95,48,16);
  const uv = sphere.getAttribute('uv');
  for (let i=0;i<uv.count;i++) uv.setXY(i,1-uv.getX(i),Math.max(0,2*uv.getY(i)-1));
  map.wrapS = THREE.RepeatWrapping;
  const sky = new THREE.Mesh(sphere,new THREE.MeshBasicMaterial({
    side: THREE.BackSide, depthWrite:false, fog:false, toneMapped:false, map,
  }));
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  sky.onBeforeRender = (_renderer,_scene,camera) => sky.matrixWorld.copyPosition(camera.matrixWorld);
  return sky;
}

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
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromEquirectangular(lightMap).texture;
  pmrem.dispose();

  const ambient = new THREE.HemisphereLight(0xe3efff,0xb7a898);
  const sun = new THREE.DirectionalLight(0xfff0dc);
  const shadow = sun.shadow;
  sun.castShadow = renderer.shadowMap.enabled;
  shadow.mapSize.set(1024,1024);
  const size = 52;
  Object.assign(shadow.camera,{near:15,far:132,left:-size/2,right:size/2,top:size/2,bottom:-size/2});
  shadow.camera.updateProjectionMatrix();
  shadow.bias = -0.00022;
  shadow.normalBias = 0.018;
  shadow.radius = 2;
  scene.add(ambient,sun,sun.target);

  // 从原全景最亮像素取得方位与仰角。将光源投影按阴影纹素吸附，减少前进时的锯齿闪动。
  const offset = new THREE.Vector3(38.2,48,27.8);
  const right = new THREE.Vector3(offset.z,0,-offset.x).normalize();
  const up = new THREE.Vector3().crossVectors(offset,right).normalize();
  function update(position: THREE.Vector3, cover: number, s: number, speedKmh = 80, maxFar = HIGHWAY_FOG_MAX) {
    const center = sun.target.position.set(position.x,0,position.z-11);
    const unit = size/shadow.mapSize.width;
    for (const axis of [right,up]) {
      const d = center.dot(axis);
      center.addScaledVector(axis, Math.round(d/unit)*unit-d);
    }
    sun.position.copy(center).add(offset);
    sun.target.updateMatrixWorld();
    shadow.intensity = renderer.shadowMap.autoUpdate ? 1-cover : 0;
    sun.intensity = 3.15 * (1-cover*0.86);
    ambient.intensity = 0.91 + cover*(0.11+0.12*Math.cos(s*Math.PI/5));
    scene.environmentIntensity = 1.12 * (1-cover*0.57);
    const speedFactor = THREE.MathUtils.clamp((speedKmh - 120) / 129, 0, 1);
    const targetFar = Math.min(maxFar, HIGHWAY_FOG_END + speedFactor * (HIGHWAY_FOG_MAX - HIGHWAY_FOG_END));
    fog.far = THREE.MathUtils.lerp(fog.far, targetFar, 0.12);
    fog.near = 53 + speedFactor * 22;
  }
  update(new THREE.Vector3(),0,0);
  return {sun,fog,update};
}
