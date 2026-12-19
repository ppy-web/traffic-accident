/**
 * 可选离线步骤。原文件来源与复现方式见 README.md，运行时只需 public/ 内的 GLB。
 * 车身按材质合批，轮组和方向盘保留原枢轴。所有变换仍在原模型 +Z 向前的米制空间。
 */
import { fileURLToPath } from 'node:url';
import { statSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { compactPrimitive, dedup, draco, joinPrimitives, prune, textureCompress, weld } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const path = relative => fileURLToPath(new URL('../../' + relative,import.meta.url));
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.encoder': await draco3d.createEncoderModule(),
  'draco3d.decoder': await draco3d.createDecoderModule(),
});
await MeshoptSimplifier.ready;

const hidden = new Set(['Chassis','Spring','Damper','Bolt','Cast','Steel','Pad','Dark','Pedal']);
const cockpit = new Set(['Trim','Skin','Seat','Seat_Insert','Seat_Insert_Red','Carpet','Headliner',
  'Headliner_Dark','Wood','Screen_Edge','Screens','Speaker','Belt','Belt_Red','Mirror_Case']);
const preserve = new Set(['Plate','Screens','LED_Red','LED','Lens_Smoke','Lens_Red','Reflector','Mirror']);
const flatBlack = [0.008,0.01,0.012];
const swatches = {
  Tyre: [0.016,0.017,0.018], Tread_Sport: [0.021,0.022,0.023], Tread_Car: [0.021,0.022,0.023],
  Sidewall: [0.011,0.012,0.013], Plastic: flatBlack, Carbon: [0.018,0.02,0.026],
  Skin: [0.017,0.019,0.023], Trim: [0.022,0.026,0.031], Seat: [0.027,0.029,0.034],
  Seat_Insert_Red: [0.11,0.007,0.01], Alloy_Black: [0.09,0.106,0.129], Alloy_Dark: [0.038,0.041,0.044],
  Lamp_RedDark: [0.13,0.001,0.002], Reflector: [0.56,0.009,0.007], Mesh_Square: flatBlack,
};

// 车门接缝、灯光、轮廓与交互屏幕分别控制误差，避免硬边在低档位被过度焊接。
function reduce(prim, name, traffic) {
  const index = prim.getIndices();
  const n = index.getCount();
  if (preserve.has(name) || n < 300) return;
  const shell = /^(Paint_|Glass|Frit|Gap|Arch|Seal)/.test(name);
  const metal = name.startsWith('Paint_');
  const ratio = metal && !traffic ? 0.32 : shell ? (traffic ? 0.095 : 0.21) : (traffic ? 0.055 : 0.19);
  const error = shell ? (traffic ? 0.007 : 0.003) : (traffic ? 0.034 : 0.015);
  const flags = shell ? ['Prune'] : ['Prune','Permissive'];
  const indices = new Uint32Array(index.getArray());
  const coords = prim.getAttribute('POSITION').getArray();
  const count = Math.max(24,Math.floor(n * ratio / 3) * 3);
  // 镜面车漆需要保住曲面法线。仅按位置化简会在后保险杠和翼子板上留下三角形高光。
  const [out] = metal ? MeshoptSimplifier.simplifyWithAttributes(indices,coords,3,
    prim.getAttribute('NORMAL').getArray(),3,[0.9,0.9,0.9],null,count,error,flags)
    : MeshoptSimplifier.simplify(indices,coords,3,count,error,flags);
  if (out.length >= 12 && out.length < n) {
    prim.setIndices(index.clone().setArray(out));
    compactPrimitive(prim);
  }
}

function paintVertices(doc, prim, color) {
  const coord = prim.getAttribute('POSITION');
  const rgb = new Float32Array(coord.getCount() * 3);
  for (let i = 0; i < rgb.length; i += 3) {
    rgb[i] = color[0];
    rgb[i+1] = color[1];
    rgb[i+2] = color[2];
  }
  prim.setAttribute('COLOR_0',doc.createAccessor().setBuffer(coord.getBuffer()).setType('VEC3').setArray(rgb));
  prim.setAttribute('TEXCOORD_0',null).setAttribute('TANGENT',null);
}

// 原模型的长窄号牌靠在斜面上。从正后方观察时应保持约 3.14 : 1 的宽高比。
function plate(prim, traffic) {
  const p = prim.getAttribute('POSITION');
  const uv = prim.getAttribute('TEXCOORD_0');
  for (let i = 0; i < p.getCount(); i++) {
    const [x,y,z] = p.getElement(i,[]);
    const rear = z < 0;
    const centerY = (traffic ? 0.02 : 0) + (rear ? 0.746 : 0.385);
    const v = y > (rear ? 0.767 : 0.384) + (traffic ? 0.02 : 0) ? 0 : 1;
    const base = traffic ? 2.632 : 2.479;
    p.setElement(i,[Math.sign(x) * 0.236,centerY + (0.5 - v) * 0.15,
      rear ? -base + 0.007 * v : z]);
    uv.setElement(i,[Number(rear ? x < 0 : x > 0),v]);
  }
  prim.getMaterial().setBaseColorTexture(null);
}

// 本模型的前灯支架与座舱镀铬件共用一组索引。按完整三角形拆出独立的零件。
function isolate(prim, keep) {
  const positions = prim.getAttribute('POSITION');
  const index = prim.getIndices();
  const src = index.getArray(), dst = [];
  const p = [];
  for (let i = 0; i < src.length; i+=3) {
    positions.getElement(src[i],p);
    if (keep(p)) dst.push(src[i],src[i+1],src[i+2]);
  }
  if (!dst.length) throw new Error('Empty part: ' + prim.getMaterial().getName());
  const part = prim.clone().setIndices(index.clone().setArray(new Uint32Array(dst)));
  compactPrimitive(part);
  return part;
}

// 卡钳原本焊在车身上。提取左右共用的前后两份几何，以对应轮心为局部原点。
function calipers(doc, prim, low) {
  const nodes = doc.getRoot().listNodes();
  const body = nodes.find(node => node.getName() === 'Body');
  const hub = id => nodes.find(node => node.getName() === 'Wheel_'+id).getTranslation();
  for (const axle of ['F','R']) {
    const [cx,cy,cz] = hub(axle+'L');
    const part = isolate(prim,([x,,z])=>x>0 && z*cz>0);
    const position = part.getAttribute('POSITION');
    for (let i=0; i<position.getCount(); i++) {
      const [x,y,z] = position.getElement(i,[]);
      position.setElement(i,[x-cx,y-cy,z-cz]);
    }
    if (low) reduce(part,'Caliper_Red',false);
    const mesh = doc.createMesh('BrakePad_'+axle).addPrimitive(part);
    for (const side of ['L','R']) {
      const id = axle+side;
      body.addChild(doc.createNode('BrakePad_'+id).setMesh(mesh).setTranslation(hub(id))
        .setScale([side==='R' ? -1 : 1,1,1]));
    }
  }
}

// 插入前灯透镜、高位制动灯、尾部饰件和方向盘快捷键。动态发光件保留独立材质。
function fittings(doc, mesh, low) {
  const groups = new Map();
  const buffer = doc.getRoot().listBuffers()[0];
  function add(geo, mat) {
    const prim = doc.createPrimitive().setMaterial(mat);
    const toAccessor = a => doc.createAccessor().setType('VEC3').setBuffer(buffer).setArray(a.array);
    prim.setAttribute('POSITION',toAccessor(geo.getAttribute('position')));
    prim.setAttribute('NORMAL',toAccessor(geo.getAttribute('normal')));
    const idx = geo.index?.array ?? Uint16Array.from({length:geo.getAttribute('position').count},(_,i)=>i);
    prim.setIndices(doc.createAccessor().setType('SCALAR').setBuffer(buffer).setArray(idx));
    if (!groups.has(mat)) groups.set(mat,[]);
    groups.get(mat).push(prim);
  }
  const material = (name,color,metal,rough) => doc.createMaterial(name)
    .setBaseColorFactor([...color,1]).setMetallicFactor(metal).setRoughnessFactor(rough);
  const black = material('Satin',flatBlack,0.25,0.34);
  const steel = material('Polished',[0.64,0.68,0.71],0.9,0.21);
  const box = (mat,w,h,d,x,y,z,angle=0) => add(new THREE.BoxGeometry(w,h,d).rotateZ(angle).translate(x,y,z),mat);
  if (mesh.getName() === 'Body') {
    const lens = material('Projector',[0.093,0.163,0.216],0.68,0.085)
      .setEmissiveFactor([0.021,0.056,0.115]);
    const stop = material('Stop_lamp',[0.28,0.001,0.001],0.1,0.23).setEmissiveFactor([1,0.005,0.001]);
    box(black,0.371,0.038,0.072,0,1.094,-1.569);
    box(stop,0.328,0.021,0.012,0,1.105,-1.607);
    add(new RoundedBoxGeometry(0.494,0.168,0.06,1,0.009).rotateX(-0.047).translate(0,0.746,-2.444),black);
    add(new RoundedBoxGeometry(0.494,0.164,0.023,1,0.006).rotateX(0.04).translate(0,0.385,2.316),black);
    // 双斜杠标识与首页图形对应
    for (const side of [-1,1]) {
      // 双透镜。反射碗和压圈分别并入黑色饰板与抛光钢，外侧沿灯壳弧度后退。
      for (const [center,y,z] of [[0.575,0.651,2.133],[0.66,0.658,2.086]]) {
        const ring = low ? 12 : 24;
        const at = g => g.rotateY(side*0.15).translate(side*center,y,z);
        add(at(new THREE.CylinderGeometry(0.031,0.025,0.041,ring).rotateX(Math.PI/2)
          .translate(0,0,-0.018)),black);
        add(at(new THREE.TorusGeometry(0.026,0.003,low ? 3 : 6,ring).translate(0,0,0.004)),steel);
        add(at(new THREE.SphereGeometry(0.022,ring,low ? 4 : 8,0,Math.PI)
          .scale(1,1,0.52).translate(0,0,0.003)),lens);
      }
      const x = side * 0.017;
      box(steel,0.022,0.05,0.012,x,0.929,-2.414,-0.38);
      box(steel,0.022,0.05,0.016,x,0.557,2.29,-0.38);
      if (!low) {
        for (const n of [0.4,0.515]) {
          add(new THREE.TorusGeometry(0.04,0.003,6,24).translate(side*n,0.365,-2.42),steel);
        }
      }
    }
    for (const x of [-0.691,-0.321,0.321,0.691]) {
      const z = Math.abs(x) > 0.5 ? -2.335 : -2.408;
      add(new THREE.CylinderGeometry(0.012,0.012,0.007,12).rotateX(Math.PI/2)
        .rotateY(-x*0.4).translate(x,0.57,z),black);
    }
  } else {
    for (const side of [-1,1]) {
      add(new RoundedBoxGeometry(0.071,0.045,0.018,1,0.006).translate(0.109*side,0,-0.015),black);
      for (const y of [-0.01,0.01]) box(steel,0.026,0.002,0.002,0.11*side,y,-0.025);
      box(black,0.018,0.084,0.01,0.136*side,0.041,0.047);
      box(black,0.006,0.014,0.003,0.005*side,0,-0.025,-0.38);
    }
  }
  for (const prims of groups.values()) mesh.addPrimitive(joinPrimitives(prims));
}

async function build(source,output,low,traffic=false) {
  const doc = await io.read(path('assets-src/sedan/' + source + '.glb'));
  const root = doc.getRoot();
  const asset = root.getAsset();
  asset.copyright += ' — modified for Critical Distance (trim, lighting, instrumentation, materials, LOD, WebP and Draco)';
  await doc.transform(weld());
  for (const mesh of root.listMeshes()) {
    const groups = new Map();
    const body = mesh.getName() === 'Body';
    const steering = mesh.getName() === 'Steering_Wheel';
    const wheel = !body && !steering;
    for (let prim of mesh.listPrimitives()) {
      const mat = prim.getMaterial();
      const name = mat.getName();
      if (!traffic && body && name === 'Caliper_Red') {
        calipers(doc,prim,low);
        mesh.removePrimitive(prim);
        continue;
      }
      if (!traffic && body && name === 'Chrome') {
        mesh.removePrimitive(prim);
        prim = isolate(prim,([,,z])=>z<2);
        mesh.addPrimitive(prim);
      }
      if (body && (hidden.has(name) || (!traffic && name === 'Projector') || name === 'Plate_Back' || name === 'Mirror_Case' ||
        (low && ['Speaker','Belt','Belt_Red','Exhaust','Carpet'].includes(name)) ||
        (traffic && (cockpit.has(name) || ['Frit','Wiper','Pad','Caliper_Grey','Lens'].includes(name)))) ||
        (wheel && low && ['Bolt','Dark','Disc_Hat'].includes(name)) || (traffic && steering)) {
        mesh.removePrimitive(prim);
        continue;
      }
      if (low) reduce(prim,name,traffic);
      if (name === 'Plate') plate(prim,traffic);
      if (name === 'Screens') {
        mat.setBaseColorTexture(null).setEmissiveTexture(null);
        const uv = prim.getAttribute('TEXCOORD_0');
        for (let i = 0; i < uv.getCount(); i++) {
          const [u,v] = uv.getElement(i,[]);
          const dash = u < 0.5;
          const left = dash ? 1 : 625, right = dash ? 623 : 1023;
          uv.setElement(i,[(u % 0.5 > 0.25 ? right : left)/1024,v % 0.5 > 0.125 ? 1 : 0]);
        }
      }
      if (/^Paint_/.test(name)) {
        mat.setName('Coachwork').setBaseColorFactor([0.33,0.435,0.54,1]).setMetallicFactor(0.67).setRoughnessFactor(0.275);
        mat.getExtension('KHR_materials_clearcoat')?.setClearcoatFactor(0.76).setClearcoatRoughnessFactor(0.105);
        continue;
      }
      if (['Glass','Plate','Screens','LED','LED_Red','Lens_Smoke','Lens_Red','Lens','Mirror'].includes(name)) continue;
      if (!traffic && (['Trim','Skin','Mesh_Hex','Carbon'].includes(name) ||
        (!low && ['Tread_Sport','Sidewall','Seat','Seat_Insert_Red'].includes(name)))) continue;
      const metal = mat.getMetallicFactor() > 0.45 || name === 'Alloy_Black';
      const key = (wheel || traffic) ? 'Details' : cockpit.has(name) ? 'Upholstery' : metal ? 'Alloy' : 'Moulding';
      if (!groups.has(key)) {
        const material = doc.createMaterial(key).setMetallicFactor(metal ? 0.79 : 0.09)
          .setRoughnessFactor(metal ? 0.29 : 0.64);
        if (key === 'Details') material.setRoughnessFactor(0.47).setMetallicFactor(0.27);
        if (key === 'Upholstery') material.setRoughnessFactor(0.82);
        groups.set(key,{material,parts:[]});
      }
      const {material,parts} = groups.get(key);
      paintVertices(doc,prim,swatches[name] ?? mat.getBaseColorFactor());
      prim.setMaterial(material);
      mesh.removePrimitive(prim);
      parts.push(prim);
    }
    for (const {parts} of groups.values()) mesh.addPrimitive(joinPrimitives(parts));
    if (!traffic && (body || steering)) fittings(doc,mesh,low);
    if (!mesh.listPrimitives().length) mesh.dispose();
  }
  const size = low ? 512 : 1024;
  // 车牌与仪表盘由运行时 Canvas 接管，清理时仍须保留它们的 UV。
  await doc.transform(prune({keepAttributes:true}),dedup(),weld(),
    textureCompress({encoder:sharp,targetFormat:'webp',resize:[size,size],quality:low ? 76 : 84}),
    draco({method:'edgebreaker',quantizePosition:low ? 13 : 15,quantizeNormal:low ? 9 : 11}));
  const target = path('public/assets/models/'+output+'.glb');
  await io.write(target,doc);
  const parts = root.listNodes().flatMap(node => node.getMesh()?.listPrimitives() ?? []);
  console.log(output,statSync(target).size,'bytes,',parts.length,'parts,',
    parts.reduce((n,p) => n + p.getIndices().getCount()/3,0),'triangles');
}
await build('sport-sedan','player-sedan-draco',false);
await build('sport-sedan','player-sedan-mobile',true);
await build('executive-sedan','traffic-sedan',true,true);
