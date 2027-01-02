import * as THREE from 'three';
import { roadGradeAt, roadHeadingAt, tunnelThemeAt } from '../../core/world/RoadCurve';
import { weatherAt, type Weather } from '../../core/world/WeatherTimeline';
import { applyStageGrading, DuskSunFlare, setNeutralGrading } from '../effects/ColorGrading';
import { Backdrop } from './Backdrop';
import { palettes, sceneryBlend } from './ScenicRoute';
import { stageSky, type SkyUniforms } from './StageSky';
import { makeDaylight, makeStageMaps } from './Daylight';

const CORE_TEXTURES = ['country-light','asphalt','asphalt-normal','roadside-trees'] as const;
const BILLBOARD_TEXTURES = ['billboard-gx-blue','billboard-gx-red','billboard-tts','billboard-frog-group'] as const;
export type Landscape = Partial<Record<typeof CORE_TEXTURES[number] | typeof BILLBOARD_TEXTURES[number], THREE.Texture>>;
export const HIGHWAY_FOG_END = 320;
export const HIGHWAY_FOG_MAX = 460;
const haze = 0xffdeba;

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
  readonly tunnelStyle = { value:0 };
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
      if (id === 'asphalt' || id === 'asphalt-normal') {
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

export function daylight(scene: THREE.Scene, renderer: THREE.WebGLRenderer, maps: Landscape, light = new RoadLight()) {
  const lightMap = maps['country-light'] ?? makeDaylight();
  lightMap.mapping = THREE.EquirectangularReflectionMapping;
  const blend = new THREE.Vector4();
  const skyUniforms: SkyUniforms = {
    weather: { value: blend },
    skyLow: { value: new THREE.Color(palettes.foothills.skyLow) },
    skyMid: { value: new THREE.Color(palettes.foothills.skyMid) },
    skyHigh: { value: new THREE.Color(palettes.foothills.skyHigh) },
    sunDir: { value: new THREE.Vector3(...palettes.foothills.sunDir).normalize() },
    sunColor: { value: new THREE.Color(palettes.foothills.sunColor) },
    sunGlow: { value: new THREE.Color(palettes.foothills.sunGlow) },
    sunSize: { value: palettes.foothills.sunSize },
    heading: { value: 0 },
    pitch: { value: 0 },
  };
  scene.background = new THREE.Color(haze);
  const sky = stageSky(skyUniforms);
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
  const fog = new THREE.Fog(haze, 72, HIGHWAY_FOG_END);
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

  // 从地貌与天气平滑混合天色、雾色与斜侧主光，兼顾刻面立体感与主车透亮反射。
  const offset = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3();
  const lightDirA = new THREE.Vector3(), lightDirB = new THREE.Vector3();
  const sunDirA = new THREE.Vector3(), sunDirB = new THREE.Vector3(), rotatedSunDir = new THREE.Vector3();
  const cTmp = new THREE.Color();
  const nightFog = new THREE.Color(0x36517c), auroraFog = new THREE.Color(0x28626f);
  const nightSun = new THREE.Color(0x8cb8ff), auroraSun = new THREE.Color(0x7ee8ff);
  const nightSky = new THREE.Color(0x73a8ff), auroraSky = new THREE.Color(0x78d8ff);
  const nightGround = new THREE.Color(0x5c5b9e), auroraGround = new THREE.Color(0x7e6bb5);
  const duskLowAccent = new THREE.Color(0xff844d), duskMidAccent = new THREE.Color(0x5b4a85);
  const duskFogAccent = new THREE.Color(0xd9927a);
  const lerpHex = (out: THREE.Color, a: number, b: number, t: number) =>
    out.setHex(a).lerp(cTmp.setHex(b), t);

  function update(position: THREE.Vector3, cover: number, s: number, speedKmh = 80, maxFar = HIGHWAY_FOG_MAX,
    weather = weatherAt(0), time = 0, reducedMotion = false, showroom = false, camera?: THREE.Camera, seed = 0) {
    const { dusk, night, aurora } = weather;
    const { from, to, t } = sceneryBlend(s);
    const pa = palettes[from], pb = palettes[to];
    const tunnelTheme = tunnelThemeAt(s, seed);
    light.time.value = reducedMotion ? 0 : time;
    light.wind.value = reducedMotion ? 0 : .055+.04*weather.rain;
    light.cover.value = cover;
    light.tunnelStyle.value = tunnelTheme;
    blend.set(dusk, night, aurora, light.time.value);
    const roadHead = showroom ? 0 : roadHeadingAt(s);
    const roadPitch = showroom ? 0 : THREE.MathUtils.clamp(roadGradeAt(s) * 0.65, -0.07, 0.07);
    skyUniforms.heading.value = roadHead;
    skyUniforms.pitch.value = roadPitch;

    // 地貌专属天空与太阳位置、大小（黄昏时段对非黄昏地貌适度叠加暖霞，不压暗发紫）
    lerpHex(skyUniforms.skyLow.value, pa.skyLow, pb.skyLow, t);
    lerpHex(skyUniforms.skyMid.value, pa.skyMid, pb.skyMid, t);
    lerpHex(skyUniforms.skyHigh.value, pa.skyHigh, pb.skyHigh, t);
    lerpHex(skyUniforms.sunColor.value, pa.sunColor, pb.sunColor, t);
    lerpHex(skyUniforms.sunGlow.value, pa.sunGlow, pb.sunGlow, t);
    skyUniforms.sunSize.value = THREE.MathUtils.lerp(pa.sunSize, pb.sunSize, t);
    sunDirA.set(pa.sunDir[0], pa.sunDir[1], pa.sunDir[2]).normalize();
    sunDirB.set(pb.sunDir[0], pb.sunDir[1], pb.sunDir[2]).normalize();
    skyUniforms.sunDir.value.copy(sunDirA).lerp(sunDirB, t).normalize();

    const duskAlpineBoost = dusk * (1 - night) * THREE.MathUtils.lerp(pa.snow, pb.snow, t);
    if (duskAlpineBoost > 0.001) {
      skyUniforms.skyLow.value.lerp(duskLowAccent, duskAlpineBoost * 0.58);
      skyUniforms.skyMid.value.lerp(duskMidAccent, duskAlpineBoost * 0.62);
      skyUniforms.sunGlow.value.lerp(duskLowAccent, duskAlpineBoost * 0.38);
    }

    lerpHex(fog.color, pa.fog, pb.fog, t);
    if (duskAlpineBoost > 0.001) fog.color.lerp(duskFogAccent, duskAlpineBoost * 0.58);
    fog.color.lerp(nightFog, night).lerp(auroraFog, aurora);

    lerpHex(sun.color, pa.sunLight, pb.sunLight, t);
    lerpHex(ambient.color, pa.skyLight, pb.skyLight, t);
    lerpHex(ambient.groundColor, pa.groundLight, pb.groundLight, t);
    if (duskAlpineBoost > 0.001) {
      sun.color.lerp(cTmp.setHex(0xffb873), duskAlpineBoost * 0.55);
      ambient.color.lerp(cTmp.setHex(0xdcb8e8), duskAlpineBoost * 0.4);
      ambient.groundColor.lerp(cTmp.setHex(0x8a6d85), duskAlpineBoost * 0.35);
    }
    sun.color.lerp(nightSun, night).lerp(auroraSun, aurora);
    ambient.color.lerp(nightSky, night).lerp(auroraSky, aurora);
    ambient.groundColor.lerp(nightGround, night).lerp(auroraGround, aurora);
    // 隧道内按随机主题微调主车环境漫反射色（时空星蓝 / 赛博品红青蓝 / 极光翠紫），让车漆也映出炫酷流光！
    if (cover > 0.02 && tunnelTheme > 0) {
      if (tunnelTheme === 1) {
        ambient.color.lerp(cTmp.setHex(0x6be0ff), cover * 0.72);
        ambient.groundColor.lerp(cTmp.setHex(0x3a52a8), cover * 0.68);
      } else if (tunnelTheme === 2) {
        ambient.color.lerp(cTmp.setHex(0xff52b8), cover * 0.68);
        ambient.groundColor.lerp(cTmp.setHex(0x28d6f0), cover * 0.72);
      } else {
        ambient.color.lerp(cTmp.setHex(0x46f0b2), cover * 0.68);
        ambient.groundColor.lerp(cTmp.setHex(0x6448c8), cover * 0.65);
      }
    }

    // 始终保持清晰的斜侧主光角度，让低多边形山体/岩壁/树冠刻面分明，同时主车清晰不背光死黑。
    lightDirA.set(pa.lightDir[0], pa.lightDir[1], pa.lightDir[2]);
    lightDirB.set(pb.lightDir[0], pb.lightDir[1], pb.lightDir[2]);
    offset.copy(lightDirA).lerp(lightDirB, t);
    if (night > 0.001) offset.lerp(lightDirA.set(22, 24, -46), night);
    offset.setLength(67);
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
    sun.intensity = (3.18 - 0.16*dusk - 2.38*night) * (1-cover*0.86);
    ambient.intensity = .82 + .24*dusk + .16*night + cover*(.28+.12*Math.cos(s*Math.PI/5));
    light.sunlight.value.copy(sun.color).multiplyScalar(sun.intensity/Math.PI);
    light.skylight.value.copy(ambient.color).multiplyScalar(ambient.intensity);
    light.ground.value.copy(ambient.groundColor).multiplyScalar(ambient.intensity);
    const ambientGain = 1.04 - .16*dusk - .76*night;
    scene.environmentIntensity = ambientGain * (1-cover*.55);
    const envDusk = Math.max(dusk, THREE.MathUtils.lerp(pa.duskWarmth, pb.duskWarmth, t) * 0.45 * (1 - night));
    const envWeather: Weather = { ...weather, dusk: Math.min(1, envDusk) };
    light.update(environments, envWeather, (1.02 - .05*dusk + .16*night)/ambientGain);
    const speedFactor = THREE.MathUtils.clamp((speedKmh - 120) / 129, 0, 1);
    const targetFar = Math.min(maxFar, HIGHWAY_FOG_END + 24 + speedFactor * (HIGHWAY_FOG_MAX - HIGHWAY_FOG_END));
    fog.far = THREE.MathUtils.lerp(fog.far, targetFar, 0.12);
    fog.near = 74 + speedFactor * 24;
    backdrop.setVisible(!showroom);
    const ch = Math.cos(roadHead), sh = Math.sin(roadHead);
    const baseSun = skyUniforms.sunDir.value;
    rotatedSunDir.set(
      ch * baseSun.x + sh * baseSun.z,
      baseSun.y - roadPitch,
      -sh * baseSun.x + ch * baseSun.z,
    ).normalize();
    if (!showroom) backdrop.update(s, fog.color, rotatedSunDir, skyUniforms.sunGlow.value, roadHead, roadPitch);
    if (showroom) setNeutralGrading();
    else applyStageGrading(weather);
    const flareStrength = Math.max(dusk, THREE.MathUtils.lerp(pa.duskWarmth, pb.duskWarmth, t) * 0.52) * (1 - night);
    if (camera) sunFlare.update(camera, rotatedSunDir, flareStrength, night, cover, showroom);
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
