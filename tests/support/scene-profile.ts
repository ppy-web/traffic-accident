import type { Viewer } from '@xviewer.js/core';
import type { BufferGeometry, Mesh, Object3D } from 'three';
import type { PipelineContext } from '../../src/render/components/PipelineComponents';

type Feature = 'S1' | 'S4' | 'S6' | 'S7' | 'U4';
const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
const median = (a: number[]) => a.length ? a.sort((x,y)=>x-y)[Math.floor(a.length/2)]! : null;
const names: Record<Feature,string[]> = {
  S1:['HorizonBackdrop'],
  S4:['EtcGantry','VmsGantry','SpeedPole','Solar','DistanceConfirmationBars'],
  S6:['DynamicLife'], S7:['forest'], U4:[],
};

/** Grass shares the forest draw. Remove just the grass atlas cell from a temporary index buffer. */
function withoutGrass(source: BufferGeometry): BufferGeometry {
  const uv = source.getAttribute('uv'), indices = source.index!;
  const keep: number[] = [];
  for (let i=0;i<indices.count;i+=3) {
    const index = indices.getX(i), u = uv.getX(index)*3072, v = uv.getY(index);
    if (u>=1536 && u<=1710 && v>.5) continue;
    keep.push(index,indices.getX(i+1),indices.getX(i+2));
  }
  const geometry = source.clone();
  geometry.setIndex(keep);
  return geometry;
}

/** Compare adjacent frozen draws in alternating order. Only the benchmark bundle imports this file. */
export async function profileScene(ctx: PipelineContext, viewer: Viewer, feature: Feature) {
  const { renderer,scene,camera } = viewer;
  if (ctx.quality.preset.tier!=='Q3') throw Error('The budget profile requires Q3');
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const pending: {query: WebGLQuery; index: number}[] = [];
  const samples: {enabled:boolean; draws:number; triangles:number; cpu:number; gpu:number|null}[] = [];
  const nodes: Object3D[] = [];
  scene.traverseVisible(o=>{ if (names[feature].includes(o.name)) nodes.push(o); });
  const forests = feature==='S7' ? (nodes as Mesh[]).map(mesh=>({
    mesh, original:mesh.geometry, reduced:withoutGrass(mesh.geometry),
  })) : [];
  const read = () => {
    if (!pending.length) return;
    const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT);
    while (pending.length && (disjoint || gl.getQueryParameter(pending[0]!.query,gl.QUERY_RESULT_AVAILABLE))) {
      const {query,index} = pending.shift()!;
      if (!disjoint) samples[index]!.gpu = gl.getQueryParameter(query,gl.QUERY_RESULT)/1e6;
      gl.deleteQuery(query);
    }
  };
  const next = (enabled: boolean, record: boolean) => {
    const original = ctx.uiStore.snapshot.sideMirrors;
    const reset = renderer.info.autoReset;
    const query = record && ext ? gl.createQuery() : null;
    try {
      if (feature==='U4') ctx.mirrors.setChannelVisibility(enabled,enabled);
      else if (feature==='S7') {
        for (const f of forests) f.mesh.geometry = enabled ? f.original : f.reduced;
      } else for (const node of nodes) node.visible = enabled;
      renderer.info.autoReset = false;
      renderer.info.reset();
      if (query) gl.beginQuery(ext.TIME_ELAPSED_EXT,query);
      const start = performance.now();
      if (feature==='U4') ctx.mirrors.renderMirrors(ctx.carView.root);
      else renderer.render(scene,camera);
      const cpu = performance.now()-start;
      if (query) {
        gl.endQuery(ext.TIME_ELAPSED_EXT);
        pending.push({query,index:samples.length});
      }
      const {calls,triangles} = renderer.info.render;
      if (record) samples.push({enabled,draws:calls,triangles,cpu,gpu:null});
    } finally {
      renderer.info.autoReset = reset;
      for (const node of nodes) node.visible = true;
      for (const f of forests) f.mesh.geometry = f.original;
      if (feature==='U4') ctx.mirrors.setChannelVisibility(original.left,original.right);
    }
  };
  try {
    for (let i=-6;i<32;i++) {
      await frame();
      read();
      next(i%2===0,i>=0);
      next(i%2!==0,i>=0);
    }
    for (let i=0;pending.length && i<60;i++) { await frame(); read(); }
    const changes: number[] = [],cpu: number[] = [],draws: number[] = [],triangles: number[] = [];
    for (let i=0;i<samples.length;i+=2) {
      const a = samples[i]!, b = samples[i+1]!;
      // U4 is the saving when both sides are hidden. Other rows are additions.
      const sign = a.enabled !== (feature==='U4') ? 1 : -1;
      if (a.gpu!==null && b.gpu!==null) changes.push((a.gpu-b.gpu)*sign);
      cpu.push((a.cpu-b.cpu)*sign);
      draws.push((a.draws-b.draws)*sign);
      triangles.push((a.triangles-b.triangles)*sign);
    }
    return {feature, nodes:nodes.length, draws:median(draws), triangles:median(triangles),
      cpuMs:median(cpu), gpuMs:median(changes), pairs:changes.length, samples};
  } finally {
    for (const {query} of pending) gl.deleteQuery(query);
    for (const f of forests) f.reduced.dispose();
  }
}
