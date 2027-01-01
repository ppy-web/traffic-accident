import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { vehicleAssets } from '../../src/app/Garage';

const frame = () => new Promise(resolve=>requestAnimationFrame(resolve));
const median = times => times.length ? +times.sort((a,b)=>a-b)[Math.floor(times.length/2)].toFixed(3) : null;

/** Isolated raw GLB draw cost. Excludes the game, road, HUD, shadows and loading. */
export async function createProfile() {
  const renderer = new THREE.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
  renderer.setSize(1280,720);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  document.body.append(renderer.domElement);
  const gl = renderer.getContext();
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x596978);
  const sun = new THREE.DirectionalLight(0xffefd2,2.2);
  sun.position.set(-4,7,3);
  scene.add(sun,new THREE.HemisphereLight(0xebf5ff,0xa3a7ad,2));
  const camera = new THREE.PerspectiveCamera(39,16/9,.1,80);
  const assets = (await (await fetch('/assets/manifest.json')).json()).assets;
  const cache = new Map();
  const loader = new GLTFLoader().setDRACOLoader(new DRACOLoader().setDecoderPath('/vendor/draco/'));
  async function sample(car,view,detail) {
    const id = vehicleAssets[car].models[detail];
    const entry = assets.find(a=>a.id===id);
    if (!cache.has(id)) cache.set(id,(await loader.loadAsync(entry.path)).scene);
    const model = cache.get(id);
    const box = new THREE.Box3().setFromObject(model);
    const center = box.getCenter(new THREE.Vector3());
    const size = car==='heavy-truck' ? 1.48 : car==='v800' ? 1.08 : 1;
    camera.position.set(...(view==='chase' ? [0,2.25,8.5] : [4,1.64,-4.55])).multiplyScalar(size).add(center);
    camera.lookAt(center);
    scene.add(model);
    await renderer.compileAsync(scene,camera);
    const cpu = [],gpu = [],pending = [];
    const read = () => {
      while (pending.length && gl.getQueryParameter(pending[0],gl.QUERY_RESULT_AVAILABLE)) {
        const query = pending.shift();
        if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) gpu.push(gl.getQueryParameter(query,gl.QUERY_RESULT)/1e6);
        gl.deleteQuery(query);
      }
    };
    for (let i=-8;i<32;i++) {
      await frame();
      read();
      if (ext && i>=0) {
        const query = gl.createQuery();
        gl.beginQuery(ext.TIME_ELAPSED_EXT,query);
        pending.push(query);
      }
      const start = performance.now();
      renderer.render(scene,camera);
      if (i>=0) cpu.push(performance.now()-start);
      if (ext && i>=0) gl.endQuery(ext.TIME_ELAPSED_EXT);
    }
    for (let i=0;pending.length && i<30;i++) { await frame(); read(); }
    for (const query of pending) gl.deleteQuery(query);
    scene.remove(model);
    const {calls,triangles} = renderer.info.render;
    return {id,bytes:entry.bytes,draws:calls,triangles,cpuMs:median(cpu),gpuMs:median(gpu),gpuSamples:gpu.length};
  }
  return {sample,timerAvailable:!!ext,gpu:debug && gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)};
}
