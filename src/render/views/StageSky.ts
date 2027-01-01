import * as THREE from 'three';

// 可见天球与主车的环境反射分开，保持昼夜和极光的时间线。
export function stageSky(blend: THREE.Vector4): THREE.Mesh {
  const sphere = new THREE.SphereGeometry(1, 32, 16);
  const sky = new THREE.Mesh(sphere, new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, toneMapped: false,
    uniforms: { weather: { value: blend } },
    vertexShader: `
      varying vec3 dir;
      void main(){
        dir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec3 dir;
      uniform vec4 weather;
      void main(){
        vec3 ray = normalize(dir);
        float y = max(ray.y,0.);
        float d = distance(ray,normalize(vec3(.205,.131,-1.)));
        vec3 lowSky = mix(vec3(1.,.73,.49),vec3(1.,.37,.105),weather.x);
        vec3 midSky = mix(vec3(.32,.48,.74),vec3(.31,.21,.43),weather.x);
        vec3 sky = mix(lowSky,midSky,smoothstep(.005,.34,y));
        sky = mix(sky,vec3(.022,.083,.205),smoothstep(.3,.77,y));
        sky += vec3(1.,.44,.105)*exp(-d*7.);
        sky = mix(sky,vec3(1.,.93,.60),1.-smoothstep(.051,.053,d));
        vec3 rgb = sky*(1.-weather.y);
        if (weather.y > 0.) {
          vec3 low = mix(vec3(.048,.091,.183),vec3(.024,.15,.172),weather.z);
          vec3 night = mix(low,vec3(.002,.004,.027),smoothstep(.0,.38,y));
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
