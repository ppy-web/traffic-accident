import * as THREE from 'three';
import { SeededRandom } from '../../core/rng/SeededRandom';
import { nextTunnelBounds, TUNNEL_HALF_LENGTH } from '../../core/world/BiomeTimeline';
import { palettes, sceneryBlend, themeAt, type Theme } from './ScenicRoute';
import { HIGHWAY_SPEC, TOTAL_ROAD_WIDTH } from '../../core/world/HighwayConfig';
import { billboardOffset, bridgeAt, tunnelAt } from './Scenery';
import { StaticBatch } from './StaticBatch';
import { landmarks } from './Landmarks';

const {chunkLength} = HIGHWAY_SPEC;
const {sin,cos,abs,PI} = Math;
const {smoothstep,lerp} = THREE.MathUtils;
const edge = TOTAL_ROAD_WIDTH/2;
const distances = [edge,18,22,28,36,48,64,82,104,136,176,240,310];

function elevation(theme: Theme,x:number,s:number): number {
  const d = abs(x), a = smoothstep(d,18,78);
  const noise = sin(s*.034+x*.061)*.25+cos(s*.081-x*.04)*.13+.68;
  const bank = smoothstep(d,17,24)*(.8+.5*sin(x*.17+s*.064))-.24;
  if (theme==='city' || (theme==='coast' && x>0)) {
    return lerp(-.2,-2.7+.18*sin(s*.22+x)*cos(x*.8),smoothstep(d,16,21));
  }
  if (theme==='terraces') return bank+a*noise*4;
  if (theme==='alpine') return bank+a*noise*22;
  if (theme==='coast') return bank+a*noise*41;
  if (theme==='desert') return bank+a*noise*13;
  return bank+a*noise*10;
}

export function terrainHeight(x:number,s:number): number {
  const {from,to,t} = sceneryBlend(s);
  const y = elevation(from,x,s);
  return from===to ? y : lerp(y,elevation(to,x,s),t);
}

/** 洞口以上的山体衔接侧坡，顶点落在拱顶之外，避免穿进隧道内壁。 */
function rockHeight(x: number,s: number): number {
  const inside = TUNNEL_HALF_LENGTH - abs(s - nextTunnelBounds(s).centerS);
  const crest = 10.52+smoothstep(inside,0,47)*
    (16+4*sin(0.09*x+0.07*s)+1.45*cos(x*0.35+s*0.17));
  const outer = 18+28*smoothstep(inside,0,23);
  return crest*(1-smoothstep(abs(x),16,outer))-smoothstep(abs(x),16,outer);
}

function tunnelHill(key: number): THREE.BufferGeometry {
  const hill = new THREE.PlaneGeometry(92,chunkLength,24,20).rotateX(-PI/2);
  const pos = hill.getAttribute('position');
  const colors = new THREE.BufferAttribute(new Float32Array(3*pos.count),3);
  for (let i=0;i<pos.count;i++) {
    const x = pos.getX(i), z = pos.getZ(i), s = (key+0.5)*chunkLength-z;
    pos.setY(i,rockHeight(x,s));
    colors.setXYZ(i,0.21,0.28,0.33);
  }
  hill.setAttribute('color',colors);
  hill.computeVertexNormals();
  return hill;
}

function surfaceColor(theme:Theme,x:number,noise:number) {
  if ((theme==='coast' && x>0 || theme==='city') && abs(x)>18) {
    const blue = new THREE.Color(0x32bdd0).lerp(new THREE.Color(0x194784),smoothstep(abs(x),20,170));
    return blue.multiplyScalar(.76+noise*.65);
  }
  return new THREE.Color(palettes[theme].ground).multiplyScalar(.75+noise*.44);
}

// 左右两岸使用同一个绝对坐标采样器，水位、颜色与地表跨段连续。
function landscape(batch:StaticBatch,key:number,interchange:boolean) {
  for (const side of [-1,1]) {
    const grid = Array.from({length:21},(_,j)=>{
      const s = key*chunkLength+j*10;
      return distances.map((d,i)=>{
        const x = side*d;
        const z = 100-j*10+(j===0 || j===20 || i===0 ? 0 : 3*sin(x*4+s));
        const m = (key+.5)*chunkLength-z;
        const y = terrainHeight(x,m);
        const cut = interchange && side>0 ? (1-smoothstep(d,45,72))*smoothstep(100-abs(z),0,36) : 0;
        const ground = lerp(y,Math.min(-.32,y),cut);
        return [x,ground,z] as [number,number,number];
      });
    });
    for (let j=0;j<20;j++) {
      const {from,to,t} = sceneryBlend(key*chunkLength+j*10+5);
      for (let i=1;i<distances.length;i++) {
        const x = side*distances[i]!, noise = .5+.5*sin(key*117+i*31+j*47);
        const color = surfaceColor(from,x,noise).lerp(surfaceColor(to,x,noise),t);
        const l = side>0 ? i-1 : i, r = side>0 ? i : i-1;
        batch.quad(grid[j]![l]!,grid[j]![r]!,grid[j+1]![r]!,grid[j+1]![l]!,color);
      }
    }
  }
}

const cone = new THREE.ConeGeometry(1,1,6);
const crown = new THREE.IcosahedronGeometry(1,0);
const trunk = new THREE.CylinderGeometry(.035,.062,1,5);
function plant(theme:Theme) {
  const tree = new StaticBatch();
  if (theme==='desert') {
    tree.box(0x508155,0,.47,0,.16,.94,.16);
    for (const side of [-1,1]) {
      const y = side>0 ? .35 : .58;
      tree.box(0x44734a,side*.14,y,0,.24,.1,.11);
      tree.box(0x619150,side*.23,y+.14,0,.11,.36,.11);
    }
  } else {
    tree.add(trunk,0x694637,0,.32,0,1,.78,1);
    if (theme==='forest' || theme==='terraces') {
      tree.add(crown,0x236348,0,.73,0,.35,.26,.34);
      tree.add(crown,0x609637,.09,.87,.02,.26,.23,.27);
      tree.add(crown,0x89af47,-.18,.79,-.09,.21,.19,.23);
    } else {
      const colors = theme==='alpine' ? [0x13364a,0x21556a,0x44707b] : [0x125142,0x25704a,0x59943e];
      colors.forEach((color,i)=>{
        const r = .255-i*.052;
        tree.add(cone,color,0,.46+i*.157,0,r,.47,r);
      });
    }
  }
  return tree.geometry();
}

export class Terrain {
  private readonly material = new THREE.MeshLambertMaterial({vertexColors:true,flatShading:true});
  private readonly plants = new Map<Theme,THREE.BufferGeometry>();

  build(key:number,interchange=false) {
    const group = new THREE.Group(), ground = new StaticBatch();
    const middle = (key+.5)*chunkLength;
    const theme = themeAt(middle);
    const covered = !interchange && tunnelAt(key);
    const rng = new SeededRandom(2314+key*911);
    const rand = (a:number,b:number)=>rng.range(a,b);
    landscape(ground,key,interchange);
    if (covered) {
      const cap = new THREE.Mesh(tunnelHill(key),this.material);
      cap.receiveShadow = true;
      group.add(cap);
    }
    if (!covered) landmarks(ground,key,theme,interchange,rng);
    const earth = ground.mesh(this.material,3);
    // 只让林冠在路面投影。高山和楼群不参与近车的阴影遍历。
    earth.castShadow = theme==='forest' && !covered;
    // 三面镜子共用低面数轮廓，避免重复提交整片林冠、楼群和山体。
    const mirror = new StaticBatch();
    for (const side of [-1,1]) {
      const water = theme==='city' || theme==='coast' && side>0;
      const color = new THREE.Color(water ? 0x377ba6 : palettes[theme].ground);
      mirror.quad([side*160,-.45,side*100],[side*160,-.45,-side*100],
        [side*edge,-.45,-side*100],[side*edge,-.45,side*100],color);
    }
    earth.receiveShadow = true;
    group.add(earth);

    let geometry = this.plants.get(theme);
    if (!geometry) {
      geometry = plant(theme);
      this.plants.set(theme,geometry);
    }
    const dense = theme==='forest';
    const count = dense ? 39 : theme==='city' ? 0 : theme==='desert' ? 10 : 28;
    const forest = new THREE.InstancedMesh(geometry,this.material,2*count);
    forest.layers.set(3);
    forest.count = 0;
    forest.name = 'forest';
    forest.castShadow = true;
    const transform = new THREE.Object3D();
    const poster = billboardOffset(key);
    for (const side of [-1,1]) {
      if ((interchange || theme==='coast') && side>0 || covered) continue;
      for (let i=0;i<count;i++) {
        const z = 100-(i+rand(.13,.87))*chunkLength/count;
        if (bridgeAt(key) && abs(z)<12 || poster!==null && abs(z-poster)<9) continue;
        const d = dense ? rand(18.8,33) : theme==='terraces' ? rand(19,25) : rand(19.5,51);
        const x = side*d;
        const h = dense ? rand(15,25) : theme==='desert' ? rand(1.6,4.8) :
          theme==='terraces' ? rand(3,6) : rand(5,14);
        transform.position.set(x,terrainHeight(x,middle-z)-.65,z);
        transform.rotation.set(0,rand(0,2*PI),dense ? side*rand(.02,.26) : 0);
        transform.scale.set(h*rand(.84,1.16),h,h);
        if (i%3===0) {
          const w = h*.29;
          mirror.triangle([x+w,0,z],[x-w,0,z],[x,h,z],theme==='desert' ? 0x708045 : 0x286047);
        }
        transform.updateMatrix();
        forest.setMatrixAt(forest.count,transform.matrix);
        forest.setColorAt(forest.count++,new THREE.Color().setRGB(rand(.72,1.35),rand(.76,1.1),rand(.78,1.17)));
      }
    }
    group.add(mirror.mesh(this.material,4));
    if (forest.count) group.add(forest);
    return {group,forest};
  }
}
