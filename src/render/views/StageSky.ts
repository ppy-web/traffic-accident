import * as THREE from 'three';

export interface SkyUniforms {
  weather: { value: THREE.Vector4 };
  skyLow: { value: THREE.Color };
  skyMid: { value: THREE.Color };
  skyHigh: { value: THREE.Color };
  sunDir: { value: THREE.Vector3 };
  sunColor: { value: THREE.Color };
  sunGlow: { value: THREE.Color };
  sunSize: { value: number };
  heading: { value: number };
  pitch: { value: number };
}

// 可见天球与主车的环境反射分开，随地貌呈现专属大天光并跟随道路航向与纵坡自然转动。
export function stageSky(uniforms: SkyUniforms): THREE.Mesh {
  const sphere = new THREE.SphereGeometry(1, 40, 20);
  const sky = new THREE.Mesh(sphere, new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, toneMapped: false,
    uniforms: uniforms as unknown as Record<string, THREE.IUniform>,
    vertexShader: `
      varying vec3 dir;
      void main(){
        dir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec3 dir;
      uniform vec4 weather;
      uniform vec3 skyLow, skyMid, skyHigh, sunDir, sunColor, sunGlow;
      uniform float sunSize, heading, pitch;
      void main(){
        vec3 ray = normalize(dir);
        // 随道路过弯航向水平转动天空太阳（与远景云山同向转动），并随上下坡微调地平线仰角。
        float ch = cos(heading), sh = sin(heading);
        ray.xz = mat2(ch, sh, -sh, ch) * ray.xz;
        ray.y = clamp(ray.y + pitch, -1., 1.);
        ray = normalize(ray);
        float y = max(ray.y, 0.);
        vec3 sDir = normalize(sunDir);
        float d = distance(ray, sDir);
        // 太阳一侧的地平线霞光更炽烈，另一侧过渡为清透冷暮蓝，形成电影级冷暖撞色。
        float sunAz = clamp(dot(normalize(vec2(ray.x, ray.z) + 1e-5), normalize(vec2(sDir.x, sDir.z) + 1e-5)) * .5 + .5, 0., 1.);
        vec3 lowTint = mix(mix(skyLow, skyMid, .28), skyLow + sunGlow * .16, smoothstep(.2, .95, sunAz));
        vec3 sky = mix(lowTint, skyMid, smoothstep(.005, .30, y));
        sky = mix(sky, skyHigh, smoothstep(.24, .76, y));
        // 地平线下方承接雾色，避免海平面与山脚出现深黑断层。
        sky = mix(skyLow, sky, smoothstep(-.08, .01, ray.y));
        // 宽阔柔美的双层大气散射辉光 + 醇厚金黄不泛白的太阳圆盘。
        float wideGlow = exp(-d * 3.2) * (.28 + .18 * smoothstep(.04, .10, sunSize));
        float tightGlow = exp(-d * 11.5) * .36;
        sky += sunGlow * wideGlow + sunColor * tightGlow * .42;
        float diskEdge = max(.0024, sunSize * .05);
        float disk = 1. - smoothstep(sunSize - diskEdge, sunSize + diskEdge, d);
        vec3 diskCol = mix(sunGlow * .98, sunColor, smoothstep(.0, .14, ray.y));
        sky = mix(sky, diskCol, disk * smoothstep(-.015, .018, ray.y));

        vec3 rgb = sky * (1. - weather.y);
        if (weather.y > 0.) {
          vec3 low = mix(vec3(.058, .105, .205), vec3(.028, .165, .19), weather.z);
          vec3 night = mix(low, vec3(.006, .014, .042), smoothstep(.0, .42, y));
          rgb += weather.y * night;
        }
        if (weather.z > 0.) {
          float a = atan(ray.x, -ray.z);
          float t = weather.w * .15;
          float wave = a*4. + sin(a*7.-t)*.57 + t;
          float base = .22+.086*sin(wave)+.037*sin(10.*a+t);
          float fold = y-base;
          float veil = smoothstep(-.035,.01,fold)*exp(-max(fold,0.)*8.);
          float threads = .77+.12*sin(47.*wave+t)+.11*sin(93.*a-t);
          vec3 tint = mix(vec3(.008,.76,.46),vec3(.36,.075,.82),smoothstep(-.02,.19,fold));
          vec2 cell = ray.xz / max(y, .08)*76.;
          float star = step(.996,fract(sin(dot(floor(cell),vec2(87.2,51.7)))*1393.56));
          float glint = star * (1.-smoothstep(.05,.39,length(fract(cell)-.5))) * smoothstep(.28,.75,y);
          rgb += weather.z * (tint*veil*threads + vec3(glint));
        }
        gl_FragColor = vec4(rgb, 1.);
        #include <colorspace_fragment>
      }`,
  }));
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  sky.onBeforeRender = (_renderer, _scene, camera) => sky.matrixWorld.copyPosition(camera.matrixWorld);
  return sky;
}

