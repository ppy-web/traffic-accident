import * as THREE from 'three';

// 天空与远景树带共用同一组混合权重，避免切到夜间时树梢出现日光白边。
const factors = new WeakMap<THREE.Texture, THREE.Vector4>();
export function skyFactors(map: THREE.Texture): THREE.Vector4 {
  let value = factors.get(map);
  if (!value) factors.set(map, value = new THREE.Vector4(0, 0, 0, 0));
  return value;
}

/** xyz 分别是黄昏、夜间和极光的权重，w 是低速流动时钟。天空不随相机平移。 */
export function stageSky(map: THREE.Texture, panorama: boolean): THREE.Mesh {
  const sphere = new THREE.SphereGeometry(95, 48, 24);
  const uv = sphere.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, 1 - uv.getX(i), panorama ? Math.max(0, 2 * uv.getY(i) - 1) : uv.getY(i));
  }
  map.wrapS = THREE.RepeatWrapping;
  const sky = new THREE.Mesh(sphere, new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, toneMapped: false,
    uniforms: { skyMap: { value: map }, weather: { value: skyFactors(map) } },
    vertexShader: `
      varying vec2 tex; varying vec3 dir;
      void main(){
        tex = uv;
        dir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec2 tex; varying vec3 dir;
      uniform sampler2D skyMap;
      uniform vec4 weather;
      void main(){
        vec3 day = texture2D(skyMap, tex).rgb;
        vec3 rgb = day * max(0., 1. - weather.x - weather.y);
        vec3 ray = normalize(dir);
        float y = max(ray.y, 0.);
        float cloud = smoothstep(.24,.8,day.r);
        if (weather.x > 0.) {
          float d = distance(ray, normalize(vec3(.205,.094,-1.)));
          vec3 sky = mix(vec3(1.,.39,.14),vec3(.155,.135,.345),smoothstep(.01,.40,y));
          sky = mix(sky,vec3(.082,.035,.155),smoothstep(.35,.88,y));
          sky += (cloud-.48)*vec3(.31,.145,.09);
          sky += vec3(1.,.48,.11)*exp(-d*7.);
          sky += vec3(1.,.94,.71)*(1.-smoothstep(.031,.033,d));
          rgb += weather.x * sky;
        }
        if (weather.y > 0.) {
          vec3 low = mix(vec3(.048,.091,.183),vec3(.024,.15,.172),weather.z);
          vec3 night = mix(low,vec3(.002,.004,.027),smoothstep(.0,.38,y));
          night += (.1+cloud) * (1.-weather.z) * vec3(.009,.019,.045);
          rgb += weather.y * night;
        }
        if (weather.z > 0.) {
          float a = atan(ray.x,-ray.z);
          float t = weather.w * .15;
          float wave = a*4. + sin(a*7.-t)*.57 + t;
          float base = .22+.086*sin(wave)+.037*sin(10.*a+t);
          float fold = y-base;
          float veil = smoothstep(-.035,.01,fold)*exp(-max(fold,0.)*8.);
          float threads = .77+.12*sin(47.*wave+t)+.11*sin(93.*a-t);
          vec3 tint = mix(vec3(.008,.72,.43),vec3(.32,.048,.77),smoothstep(-.02,.19,fold));
          vec2 cell = ray.xz / max(y, .08)*76.;
          float star = step(.996,fract(sin(dot(floor(cell),vec2(87.2,51.7)))*1393.56));
          float glint = star * (1.-smoothstep(.05,.39,length(fract(cell)-.5))) * smoothstep(.3,.75,y);
          rgb += weather.z * (tint*veil*threads + vec3(glint));
        }
        gl_FragColor = vec4(rgb,1.);
        #include <colorspace_fragment>
      }`,
  }));
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  sky.onBeforeRender = (_renderer, _scene, camera) => sky.matrixWorld.copyPosition(camera.matrixWorld);
  return sky;
}
