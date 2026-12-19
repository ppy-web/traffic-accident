import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SeededRandom } from '../../core/rng/SeededRandom';
import { BIOME_LENGTH, BIOMES, biomeAt, biomeWeight } from '../../core/world/BiomeTimeline';
import { HIGHWAY_SPEC } from '../../core/world/HighwayConfig';

const length = HIGHWAY_SPEC.chunkLength;
const period = BIOMES.length * BIOME_LENGTH / length;

/** 隧道口按绝对坐标淡入淡出，回放和重试不依赖上一帧光照。 */
export function tunnelCover(s: number): number {
  const cycle = period * length;
  const phase = ((s % cycle) + cycle) % cycle;
  return THREE.MathUtils.smoothstep(66 - Math.abs(phase - 5.5 * length),-7,12);
}

/** 每个分块至多四批静态几何，近景、远景、楼窗、灯光共用同一组 GPU 资源。 */
export class Scenery {
  private readonly templates = new Map<number, THREE.Group>();
  private readonly surface = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, flatShading: true });
  private readonly windows = new THREE.MeshStandardMaterial({ map: facadeTexture(), vertexColors: true });
  private readonly marker = new THREE.MeshBasicMaterial({ vertexColors: true });

  place(root: THREE.Group, index: number, detail: boolean): void {
    const key = (index % period + period) % period;
    if (root.userData.phase !== key) {
      let template = this.templates.get(key);
      if (!template) {
        template = this.build(key);
        this.templates.set(key, template);
      }
      root.clear();
      root.add(template.clone());
      root.userData.phase = key;
    }
    const far = root.children[0]?.getObjectByName('far');
    if (far) far.visible = detail;
  }

  private build(key: number): THREE.Group {
    const group = new THREE.Group();
    const s = (key + 0.5) * length;
    const mountain = biomeWeight(s, 'mountain');
    const city = biomeWeight(s, 'suburb');
    const rng = new SeededRandom(719 + key * 97);
    const rand = (a: number, b: number) => rng.range(a,b);
    const near: THREE.BufferGeometry[] = [];
    const far: THREE.BufferGeometry[] = [];
    const glass: THREE.BufferGeometry[] = [];
    const lights: THREE.BufferGeometry[] = [];
    const part = (list: THREE.BufferGeometry[], geo: THREE.BufferGeometry, color: number, x: number, y: number, z: number) => {
      const g = geo.index ? geo.toNonIndexed() : geo;
      const c = new THREE.Color(color);
      const count = g.getAttribute('position').count;
      const attr = new THREE.Float32BufferAttribute(new Float32Array(3 * count), 3);
      for (let i = 0; i < count; i++) attr.setXYZ(i,c.r,c.g,c.b);
      g.setAttribute('color', attr);
      list.push(g.translate(x,y,z));
    };
    const box = (list: THREE.BufferGeometry[], color: number, x: number, y: number, z: number,
      w: number, h: number, d: number, yaw = 0) => part(list,new THREE.BoxGeometry(w,h,d).rotateY(yaw), color,x,y,z);

    for (const side of [-1,1]) {
      if (mountain > 0) {
        for (let j = 0; j < 8; j++) {
          const height = rand(27,78) * mountain;
          const x = side * (rand(73,99) - 17 * mountain);
          const z = rand(-122,122);
          const ridge = new THREE.IcosahedronGeometry(1,1).scale(Math.abs(x) - 20, height,rand(29,83));
          part(near, ridge, rng.pick([0x526754,0x41574b,0x656d5e,0x727768])!, x,-4,z);
          for (let p = 0; p < 7; p++) {
            const tree = new THREE.ConeGeometry(rand(1.4,3),rand(5,12),6);
            part(far,tree,0x224d3f,x * 0.6,rand(0.21,0.55) * height,z + rand(-15,15));
          }
        }
      }
      if (city > 0) {
        for (let j = 0; j < Math.ceil(14 * city); j++) {
          const h = rand(20,84) * city;
          const x = side * rand(52,149);
          const z = rand(-95,95);
          const w = rand(13,23);
          const building = new THREE.BoxGeometry(w,h,16);
          const uv = building.getAttribute('uv');
          for (let i = 0; i < uv.count; i++) uv.setXY(i,uv.getX(i) * w / 13,uv.getY(i) * h / 21);
          part(glass,building,rng.pick([0xe3d8c7,0xbed0d4,0xc3bdae,0x94a7ac])!,x,h / 2,z);
          box(far,0xb2b7b8,x,h + 1,z,w * 0.45,2,8);
        }
      }
      if (biomeAt(s) === 'plain') {
        for (let i = 0; i < 9; i++) {
          box(near,rng.pick([0x84934e,0xac9f63,0x6e9048,0xb6a366])!,side * 71,-0.035,-88 + i * 22,94,0.07,21);
        }
        // 砂石机耕道与灌渠
        box(far,0xb9ad8b,side * 38,0.02,0,3,0.045,length);
        box(far,0x698f9d,side * 42,0.02,0,3.5,0.045,length);
        box(far,0xd4c8aa,side * 65,2.1,34,11,4.2,20);
        box(far,0x8a5543,side * 65,4.3,34,12,0.38,21);
        for (let i = 0; i < 16; i++) {
          part(far,new THREE.IcosahedronGeometry(rand(2.8,4.5),0),0x406847,side * rand(89,96),3,-92 + i * 12);
        }
      }
      if (biomeAt(s) === 'suburb') {
        // 半透明板的上下金属横梁及立柱
        box(near,0x72979c,side * 16.1,2.1,0,0.12,3.4,length);
        for (const y of [0.45,1.15,1.85,2.55,3.25,3.85]) box(near,0xb5c8c6,side * 16.1,y,0,0.17,0.08,length);
        for (let j = 0; j < 20; j++) box(near,0x5e7074,side * 16.1,2,5 + j * 10 - length / 2,0.24,3.8,0.22);
      }
    }

    if (key === 5) {
      // 分离式双洞，两端留出露天引道。洞内警示带使用不受光照影响的材质。
      for (const side of [-1,1]) {
        const x = side * 8.1;
        box(near,0x858d90,side * 16.3,3.6,0,1.1,7.2,132);
        box(near,0x4e585d,x,7.45,0,16.8,0.68,132);
        box(near,0x9da4a5,x,8.55,0,17,1.8,132);
        for (const off of [-6.7,6.7]) {
          part(near,new THREE.BoxGeometry(3.1,0.49,132).rotateZ(-Math.sign(off) * 0.72),
            0x7b8587,x + off,6.25,0);
          for (let i = -60; i <= 60; i += 10) box(lights,0xffefca,x + off * 0.74,6.82,i,0.24,0.12,3);
        }
        for (const edge of [1.14,15.7]) {
          const inside = edge < 2 ? 1 : -1;
          const wall = side * edge;
          box(near,0x435159,wall,0.58,0,0.075,1.16,132);
          box(lights,0xd5a94c,wall,1.25,0,0.085,0.17,132);
          box(near,0x38515b,wall,3.98,0,0.09,0.075,132);
          for (let i=-60;i<=60;i+=6) {
            box(near,0x48525a,wall,2.67,i,0.064,2.56,0.047);
            box(lights,0xf3efd6,wall+side*inside*0.04,1.23,i,0.06,0.1,0.42);
          }
          for (const i of [-44,14,56]) {
            box(near,0x313f46,wall,2.09,i,0.17,1.38,1.16);
            box(lights,0xb13d2c,wall+side*inside*0.09,2.09,i,0.035,1.18,0.96);
            box(lights,0xf3efd6,wall+side*inside*0.12,2.25,i,0.04,0.16,0.64);
          }
        }
        for (let i=-64;i<66;i+=8) box(near,0x364047,x,7.02,i,12.6,0.19,0.38);
        for (const off of [-5,5]) box(near,0x40484a,x+off,6.98,0,0.44,0.18,132);
        for (const z of [-66,66]) {
          box(lights,0xf6d067,x,7.24,z,16,0.24,0.22);
          for (let i = 0; i < 6; i++) box(lights,0xe7aa4e,side * 16.3,0.6 + i * 1.1,z,1.12,0.53,0.23);
        }
      }
      box(near,0x687378,0,3.6,0,2.2,7.2,132);
    } else if (key === 4 || key === 8 || key === 10) {
      // 跨线桥，所有支柱在护栏外。
      for (const side of [-1,1]) {
        box(near,0x8a9291,side * 18.6,3.45,0,1.8,7,5);
        box(near,0x9e9f98,side * 18.6,6.6,0,3,1,13);
      }
      box(near,0x9da09a,0,7.65,0,170,1.25,14);
      for (const z of [-6.8,6.8]) {
        box(near,0xb4b5b1,0,8.8,z,170,1.1,0.28);
        box(far,0x878e8e,0,9.7,z,170,0.12,0.17);
      }
      if (key === 10) box(near,0x919997,56,7.65,-21,115,1.24,12,0.56);
    }
    for (const [list, material, name] of [[near,this.surface,'near'],[far,this.surface,'far'],
      [glass,this.windows,'buildings'],[lights,this.marker,'lights']] as const) {
      if (!list.length) continue;
      const mesh = new THREE.Mesh(mergeGeometries(list),material);
      mesh.name = name;
      if (name === 'far') mesh.layers.set(3);
      group.add(mesh);
    }
    return group;
  }
}

function facadeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#e7e8e2';
  ctx.fillRect(0,0,128,256);
  for (let y = 0; y < 8; y++) {
    ctx.fillStyle = '#adafa9';
    ctx.fillRect(0,y * 32,128,2);
    for (let x = 0; x < 5; x++) {
      ctx.fillStyle = (x * 13 + y * 7) % 5 ? '#617685' : '#92a2a5';
      ctx.fillRect(5 + x * 25, y * 32 + 6, 18, 18);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
