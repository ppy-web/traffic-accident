import * as THREE from 'three';
import { weatherAt, type Weather } from '../../core/world/WeatherTimeline';
import { routeBackdropWeights } from '../../core/world/RouteScript';
import { applyStageGrading, DuskSunFlare, setNeutralGrading } from '../effects/ColorGrading';
import { Backdrop } from './Backdrop';
import { stageSky, skyFactors } from './StageSky';
import { makeDaylight, makeStageMaps } from './Daylight';

const CORE_TEXTURES = ['day-sky','country-light','asphalt','asphalt-normal','embankment','roadside-trees','roadside-trees-2'] as const;
const BILLBOARD_TEXTURES = ['billboard-gx-blue','billboard-gx-red','billboard-tts','billboard-frog-group'] as const;
export type Landscape = Partial<Record<typeof CORE_TEXTURES[number] | typeof BILLBOARD_TEXTURES[number], THREE.Texture>>;
export const HIGHWAY_FOG_END = 320;
export const HIGHWAY_FOG_MAX = 460;
const haze = 0xc7d8e1;

/** 单方向光下的各向同性 GGX 与 Schlick 近似，复用沥青与拉丝金属各自的粗糙度。 */
const roadSpecular = /* glsl */ `
  vec3 eyeRoad = normalize(vViewPosition);
  vec3 towardSun = mat3(viewMatrix)*roadSunDir;
  vec3 halfway = normalize(eyeRoad+towardSun);
  float nl = max(0.,dot(normal,towardSun));
  float nv = max(.001,dot(normal,eyeRoad));
  float nh = max(0.,dot(normal,halfway));
  float vh = max(0.,dot(eyeRoad,halfway));
  float alpha = roughnessFactor*roughnessFactor;
  float a2 = alpha*alpha;
  float d = nh*nh*(a2-1.)+1.;
  float visibility = .5/max(.001,mix(2.*nl*nv,nl+nv,alpha));
  vec3 baseF = mix(vec3(.04),diffuseColor.rgb,metalnessFactor);
  vec3 fresnel = mix(baseF,vec3(1.),pow(max(0.,1.-vh),5.));
  vec3 specular = a2/max(.000001,d*d)*visibility*fresnel;
  float shadow = getShadowMask();
  vec3 albedo = diffuseColor.rgb*(.96*(1.-metalnessFactor));
  reflectedLight.directDiffuse = roadSun*nl*shadow*(albedo+specular);
  #ifdef USE_ENVMAP
    vec3 env = getIBLRadiance(eyeRoad,normal,roughnessFactor);
    float glancing = pow(1.-min(nv,1.),5.);
    reflectedLight.indirectSpecular = env*mix(baseF,vec3(1.-roughnessFactor),glancing)*(1.-alpha*.53);
  #endif
  reflectedLight.indirectDiffuse = albedo*vRoadAmbient;
`;

/**
 * 静态道路采用两次硬件 2×2 PCF。斜向偏移替代逐像素旋转的五点盘，
 * 保留原来的阴影贴图、法线偏移和强度，不改变车辆或 Three 的全局过滤器。
 */
export function roadShadows(shader: { fragmentShader: string }): void {
  shader.fragmentShader = shader.fragmentShader.replace('#include <shadowmap_pars_fragment>',`
    #include <shadowmap_pars_fragment>
    #if defined(USE_SHADOWMAP) && defined(SHADOWMAP_TYPE_PCF)
      float roadPCF(sampler2DShadow depthMap,vec2 size,float strength,float bias,float radius,vec4 coord) {
        vec3 p = coord.xyz/coord.w;
        if (strength<=.001 || any(lessThan(p,vec3(0.))) || any(greaterThan(p,vec3(1.)))) return 1.;
        #ifdef USE_REVERSED_DEPTH_BUFFER
          p.z -= bias;
        #else
          p.z += bias;
        #endif
        vec3 d = vec3(vec2(.29,.16)*radius/size,0.);
        return mix(1.,.5*(texture(depthMap,p+d)+texture(depthMap,p-d)),strength);
      }
      #define getShadow roadPCF
    #endif
  `);
}

/**
 * 每局共用一组引用。场景保留白天 PMREM 的定义，材质只更换采样器的值。
 * Three r187 的 PMREM 尺寸和最大 mip 属于程序键，不能直接给 scene.environment
 * 换上另一种分辨率。每种粗糙度按两张图各自的 mip 数采样，过渡区才读第二张。
 */
export class RoadLight {
  readonly sunDir = { value:new THREE.Vector3() };
  readonly sunlight = { value:new THREE.Color() };
  readonly skylight = { value:new THREE.Color() };
  readonly ground = { value:new THREE.Color() };
  readonly posterTint = new THREE.Color();
  readonly time = { value:0 };
  readonly wind = { value:0 };
  readonly dusk = { value:0 };
  readonly night = { value:0 };
  readonly aurora = { value:0 };
  readonly rain = { value:0 };
  readonly cover = { value:0 };
  private readonly skyA = { value:null as THREE.Texture | null };
  private readonly skyB = { value:null as THREE.Texture | null };
  private readonly mix = { value:new THREE.Vector4() };
  private readonly bound = new WeakSet<THREE.Material>();

  update(maps: THREE.Texture[], weather: Weather, gain: number): void {
    const { dusk,night,rain,aurora } = weather;
    this.dusk.value = dusk;
    this.night.value = night;
    this.rain.value = rain;
    // 海报保留原图，天黑后只留印刷面上的环境反光与灯箱补光。
    this.posterTint.setRGB(1-.13*dusk-.71*night,1-.22*dusk-.68*night,1-.33*dusk-.61*night);
    this.aurora.value = aurora;
    const stage = aurora > 0 ? 2 : night > 0 ? 1 : 0;
    const amount = aurora || night || dusk;
    const a = maps[amount === 1 ? stage+1 : stage]!;
    const b = maps[stage+1]!;
    const maxMip = maps[0]!.mipmaps!.length-1;
    this.skyA.value = a;
    this.skyB.value = b;
    this.mix.value.set((a.mipmaps!.length-1)/maxMip,(b.mipmaps!.length-1)/maxMip,
      amount === 1 ? 0 : amount,gain);
  }

  /**
   * 只有平移的道路和路侧静态面，漫反射按几何法线逐顶点采样最宽一级 PMREM。
   * 微表面法线、阴影和金属高光仍逐像素求解，避免长达 200 m 的护栏高光随分段跳动。
   */
  staticLighting(shader: Parameters<THREE.Material['onBeforeCompile']>[0], finish: 'stone'|'steel'|'asphalt'): void {
    const matte = finish === 'stone';
    Object.assign(shader.uniforms,{
      roadSkyA:this.skyA,roadSkyB:this.skyB,roadMix:this.mix,
      roadSun:this.sunlight,roadSunDir:this.sunDir,roadSky:this.skylight,roadGround:this.ground,
    });
    const shared = `
      varying vec3 vRoadAmbient;
      uniform vec3 roadSun,roadSunDir;
      ${matte ? 'varying vec3 vRoadDirect;' : ''}
    `;
    shader.vertexShader = shared+`
      uniform vec3 roadSky,roadGround;
      uniform samplerCube roadSkyA,roadSkyB;
      uniform vec4 roadMix;
      uniform float envMapIntensity;
    `+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      vec3 nRoad = normal;
      vRoadAmbient = mix(roadGround,roadSky,nRoad.y*.5+.5)*RECIPROCAL_PI;
      vec3 skyDiffuse = textureLod(roadSkyA,nRoad,16.).rgb;
      if (roadMix.z>0.) skyDiffuse = mix(skyDiffuse,textureLod(roadSkyB,nRoad,16.).rgb,roadMix.z);
      vRoadAmbient += skyDiffuse*(roadMix.w*envMapIntensity);
      ${matte ? 'vRoadDirect = roadSun*max(0.,dot(nRoad,roadSunDir));' : ''}
    `);
    shader.fragmentShader = shared+shader.fragmentShader
      .replace('#include <shadowmap_pars_fragment>','#include <shadowmap_pars_fragment>\n#include <shadowmask_pars_fragment>')
      .replace('#include <lights_fragment_begin>','')
      .replace('#include <lights_fragment_maps>','')
      .replace('#include <lights_fragment_end>','')
      .replace('#include <lights_lambert_fragment>',`
        reflectedLight.directDiffuse = diffuseColor.rgb*(vRoadAmbient+vRoadDirect*getShadowMask());
      `)
      .replace('#include <lights_physical_fragment>',roadSpecular);
    roadShadows(shader);
  }

  /** 只安装到可反射的道路和车辆材质，不修改 Three 的全局 ShaderChunk。 */
  reflect(root: THREE.Object3D): void {
    root.traverse(node => {
      if (!(node instanceof THREE.Mesh)) return;
      const mat = node.material;
      if (!(mat instanceof THREE.MeshStandardMaterial) || mat.envMap || this.bound.has(mat)) return;
      this.bound.add(mat);
      const program = mat.customProgramCacheKey();
      const base = mat.onBeforeCompile.bind(mat);
      mat.customProgramCacheKey = () => program+'-road-ibl-v1';
      mat.onBeforeCompile = (shader,renderer) => {
        base(shader,renderer);
        shader.uniforms.roadSkyA = this.skyA;
        shader.uniforms.roadSkyB = this.skyB;
        shader.uniforms.roadMix = this.mix;
        shader.uniforms.surfaceGain = { value:mat.envMapIntensity };
        shader.fragmentShader = shader.fragmentShader.replace('#include <envmap_physical_pars_fragment>',`
          #ifdef ENVMAP_TYPE_PMREM
            uniform samplerCube roadSkyA, roadSkyB;
            uniform vec4 roadMix;
            uniform float surfaceGain;
            vec4 roadIBL(vec3 dir, float lod) {
              vec4 c = textureLod(roadSkyA,dir,lod*roadMix.x);
              if (roadMix.z>0.) c = mix(c,textureLod(roadSkyB,dir,lod*roadMix.y),roadMix.z);
              return c*(roadMix.w*surfaceGain);
            }
          #endif
          ${THREE.ShaderChunk.envmap_physical_pars_fragment.replaceAll('textureLod( envMap,','roadIBL(')}
        `);
      };
      mat.needsUpdate = true;
    });
  }
}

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
        // 骨料与混凝土共用的细粒不需要车道线的高各向异性采样。
        map.anisotropy = 2;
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
export function skyHaze(material: THREE.Material, map?: THREE.Texture, light?: RoadLight): void {
  if (!map) return;
  const base = material.onBeforeCompile.bind(material);
  const program = material.customProgramCacheKey();
  material.customProgramCacheKey = () => program+'-skyHaze-v2';
  material.onBeforeCompile = (shader, renderer) => {
    base(shader,renderer);
    shader.uniforms.horizon = {value:map};
    shader.uniforms.skyBlend = { value: skyFactors(map) };
    shader.uniforms.hazeSun = light?.sunDir ?? { value:new THREE.Vector3() };
    shader.vertexShader = 'varying vec3 toHorizon;\n' + shader.vertexShader.replace('#include <fog_vertex>',`
      #include <fog_vertex>
      toHorizon = (modelMatrix*vec4(transformed,1.)).xyz - cameraPosition;
    `);
    shader.fragmentShader = 'uniform vec4 skyBlend; uniform vec3 hazeSun; uniform sampler2D horizon; varying vec3 toHorizon;\n' +
      shader.fragmentShader.replace('#include <fog_fragment>',`
        #include <fog_fragment>
        #if defined(USE_FOG) && !defined(FOG_EXP2)
          if (vFogDepth > fogNear && toHorizon.y > 0.) {
            vec3 ray = normalize(toHorizon);
            float farMix = smoothstep(.45,1.,vFogDepth/fogFar);
            float mie = pow(max(dot(ray,hazeSun),0.),6.)*(1.-skyBlend.y)*(.10+.21*skyBlend.x);
            gl_FragColor.rgb += vec3(1.,.55,.21)*mie*fogFactor*(1.-farMix);
            float day = 1.-skyBlend.x-skyBlend.y;
            if (farMix>0. && day>0.) {
              vec2 uvSky = vec2(.5+atan(ray.z,ray.x)*.15915494,asin(ray.y)*.63661977);
              vec3 sky = linearToOutputTexel(textureLod(horizon,uvSky,1.)).rgb;
              gl_FragColor.rgb += (sky-fogColor)*day*fogFactor*farMix;
            }
          }
        #endif
      `);
  };
}

export function daylight(scene: THREE.Scene, renderer: THREE.WebGLRenderer, maps: Landscape, light = new RoadLight()) {
  const lightMap = maps['country-light'] ?? makeDaylight();
  lightMap.mapping = THREE.EquirectangularReflectionMapping;
  const skyMap = maps['day-sky'] ?? lightMap;
  const blend = skyFactors(skyMap);
  scene.background = new THREE.Color(haze);
  const sky = stageSky(skyMap, !!maps['day-sky']);
  // 放在不透明几何之后，天空只填尚未写入深度的像素，尤其避免在洞内全屏着色。
  sky.geometry.computeBoundingSphere();
  const radius = sky.geometry.boundingSphere!.radius;
  sky.renderOrder = 100;
  sky.onBeforeRender = (_renderer,_scene,camera) => {
    const scale = (camera as THREE.PerspectiveCamera).far*.99/radius;
    sky.matrixWorld.makeScale(scale,scale,scale).copyPosition(camera.matrixWorld);
  };
  const backdrop = new Backdrop(light);
  const sunFlare = new DuskSunFlare();
  scene.add(sky, backdrop.root, sunFlare.root);
  const fog = new THREE.Fog(haze, 53, HIGHWAY_FOG_END);
  scene.fog = fog;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const targets = [pmrem.fromEquirectangular(lightMap)];
  for (const map of makeStageMaps()) {
    targets.push(pmrem.fromEquirectangular(map));
    map.dispose();
  }
  const environments = targets.map(target => target.texture);
  scene.environment = environments[0]!;
  pmrem.dispose();

  const ambient = new THREE.HemisphereLight();
  const sun = new THREE.DirectionalLight();
  const shadow = sun.shadow;
  sun.castShadow = renderer.shadowMap.enabled;
  shadow.mapSize.set(1024,1024);
  const size = 42;
  Object.assign(shadow.camera,{near:15,far:132,left:-size/2,right:size/2,top:size/2,bottom:-size/2});
  shadow.camera.updateProjectionMatrix();
  shadow.bias = -0.0002;
  shadow.normalBias = 0.014;
  shadow.radius = 2;
  scene.add(ambient,sun,sun.target);

  // 从原全景最亮像素取得方位与仰角。将光源投影按阴影纹素吸附，减少前进时的锯齿闪动。
  const offset = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3();
  const colors = (day: number, dusk: number, night: number, aurora: number) =>
    [day, dusk, night, aurora].map(c => new THREE.Color(c));
  const fogColors = colors(haze, 0xffaa6c, 0x415c87, 0x326c76);
  const sunColors = colors(0xfff0d4, 0xffac63, 0x93bbff, 0x84ebff);
  const skyColors = colors(0xbad8ff, 0xffd6c4, 0x7bafff, 0x7dd6ff);
  const groundColors = colors(0x9c8e7c, 0xd09470, 0x786cb6, 0xa983c9);
  function update(position: THREE.Vector3, cover: number, s: number, speedKmh = 80, maxFar = HIGHWAY_FOG_MAX,
    weather = weatherAt(0), time = 0, reducedMotion = false, showroom = false, camera?: THREE.Camera) {
    const { dusk, night, aurora } = weather;
    light.time.value = reducedMotion ? 0 : time;
    light.wind.value = reducedMotion ? 0 : .055+.04*weather.rain;
    light.cover.value = cover;
    blend.set(dusk, night, aurora, light.time.value);
    const mix = (target: THREE.Color, palette: THREE.Color[]) => target.copy(palette[0]!)
      .lerp(palette[1]!, dusk + night).lerp(palette[2]!, night).lerp(palette[3]!, aurora);
    mix(fog.color, fogColors);
    mix(sun.color, sunColors);
    mix(ambient.color, skyColors);
    mix(ambient.groundColor, groundColors);
    offset.set(38.2 - 26*dusk,40 - 34.4*dusk,27.8 - 86.8*dusk - 57*night).setLength(67);
    light.sunDir.value.copy(offset).normalize();
    right.set(offset.z,0,-offset.x).normalize();
    up.crossVectors(offset,right).normalize();
    const center = sun.target.position.set(position.x,0,position.z-13);
    const unit = size/shadow.mapSize.width;
    for (const axis of [right,up]) {
      const d = center.dot(axis);
      center.addScaledVector(axis, Math.round(d/unit)*unit-d);
    }
    sun.position.copy(center).add(offset);
    sun.target.updateMatrixWorld();
    shadow.intensity = renderer.shadowMap.autoUpdate ? 1-cover : 0;
    sun.intensity = (3.15 - 0.44*dusk - 2.46*night) * (1-cover*0.86);
    ambient.intensity = .69 + .39*dusk + .12*night + cover*(.28+.12*Math.cos(s*Math.PI/5));
    light.sunlight.value.copy(sun.color).multiplyScalar(sun.intensity/Math.PI);
    light.skylight.value.copy(ambient.color).multiplyScalar(ambient.intensity);
    light.ground.value.copy(ambient.groundColor).multiplyScalar(ambient.intensity);
    const ambientGain = .98 - .33*dusk - .8*night;
    scene.environmentIntensity = ambientGain * (1-cover*.57);
    light.update(environments,weather,(.98-.11*dusk+.17*night)/ambientGain);
    const speedFactor = THREE.MathUtils.clamp((speedKmh - 120) / 129, 0, 1);
    const targetFar = Math.min(maxFar, HIGHWAY_FOG_END + speedFactor * (HIGHWAY_FOG_MAX - HIGHWAY_FOG_END));
    fog.far = THREE.MathUtils.lerp(fog.far, targetFar, 0.12);
    fog.near = 53 + speedFactor * 22;
    backdrop.setVisible(!showroom);
    if (!showroom) backdrop.update(s, fog.color, routeBackdropWeights(s));
    if (showroom) setNeutralGrading();
    else applyStageGrading(weather);
    if (camera) sunFlare.update(camera, light.sunDir.value, dusk, night, cover, showroom);
  }
  update(new THREE.Vector3(),0,0);
  return {
    sun, fog, backdrop, sunFlare, update,
    dispose: () => {
      targets.forEach(target => target.dispose());
      backdrop.dispose();
      sunFlare.dispose();
    },
  };
}
