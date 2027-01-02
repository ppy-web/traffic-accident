import * as THREE from 'three';
import type { SeededRandom } from '../../core/rng/SeededRandom';
import type { StaticBatch } from './StaticBatch';
import type { Theme } from './ScenicRoute';

type Point = [number,number,number];
const stone = new THREE.IcosahedronGeometry(1,0);
const drum = new THREE.CylinderGeometry(1,1,1,9);
const roof = new THREE.ConeGeometry(1,1,8);
const leaves = stone;

// 从同一组棱线逐层收束。雪线和砂岩台阶使用独立面色，远处仍保留清晰轮廓。
function crag(batch:StaticBatch,rng:SeededRandom,x:number,z:number,r:number,h:number,snow:boolean) {
  const n = snow ? 15 : 8;
  const colors = snow ? [0x344977,0x577bab,0xd3eaff,0xfffaff] : [0x9e4127,0xe77837,0xa43924,0xe2854b];
  const profile: [number,number][] = snow ? [[0,1],[.38,.7],[.54,.51],[.83,.21]] : [[0,1],[.26,.68],[.32,.45],[.94,.34]];
  const lean = rng.range(-.24,.24);
  let last:Point[] = [];
  profile.forEach(([y,w],j)=>{
    const ring = Array.from({length:n},(_,i):Point=>{
      const a = i*2*Math.PI/n+.11*j;
      const rad = r*w*rng.range(.82,1.15);
      const variation = snow ? rng.range(-.12,.09) : rng.range(-.024,.024);
      return [x+rad*Math.sin(a)+r*lean*y,j ? h*(y+variation) : -6,z+rad*Math.cos(a)];
    });
    if (j) for (let i=0;i<n;i++) {
      const k=(i+1)%n;
      batch.triangle(last[i]!,last[k]!,ring[i]!,colors[j-1]!);
      batch.triangle(last[k]!,ring[k]!,ring[i]!,colors[j-1]!);
    }
    last=ring;
  });
  for (let i=0;i<n;i++) batch.triangle(last[i]!,last[(i+1)%n]!,[x+lean*r,h,z],colors[3]!);
}

function lighthouse(b:StaticBatch,z:number) {
  const x=53;
  b.add(stone,0x675353,x,-3,z,24,8,19);
  b.add(stone,0x76914e,x,1,z,15,5,14);
  for (let i=0;i<5;i++) {
    const w=3.8-.32*i;
    b.add(drum,i%2 ? 0xd63321 : 0xfff2cc,x,7+i*4,z,w,4,w);
  }
  b.add(drum,0x26354a,x,25,z,3.6,.8,3.6);
  b.add(drum,0xffcf4a,x,27,z,2.1,3.4,2.1);
  b.add(roof,0xb22621,x,30,z,3.3,3,3.3);
  for (let i=0;i<8;i++) b.box(0x293144,x+2.1*Math.cos(i*.785),27,z+2.1*Math.sin(i*.785),.22,3.4,.22);
  for (let i=0;i<4;i++) {
    const y=17+i*2, px=29+i*7, pz=z+40-i*16;
    for (const side of [-1,1]) {
      b.beam(0xfff8ed,[px,y,pz],[px+side*1.5,y+.7,pz],.19,.45);
      b.beam(0x435065,[px+side*1.5,y+.7,pz],[px+side*3.4,y+.4,pz],.14,.3);
    }
  }
}

function terraces(b:StaticBatch,key:number,side:number) {
  // 相邻分段在同一等高线上取样。台面和田埂分开着色。
  const soil = new THREE.Color(0x6d7135);
  for (let i=0;i<9;i++) {
    const y = 1.2+i*3.65;
    const crop = new THREE.Color([0xc8c741,0x91b940,0x698e39,0xeac552][i%4]!);
    const line = (z:number,k:number)=>{
      const s=(key+.5)*200-z;
      return side*(32+k*9+5*Math.sin(s*.062+k*.34)+2*Math.cos(s*.11));
    };
    for (let j=0;j<16;j++) {
      const a = side*(100-j*12.5), c=a-side*12.5;
      const x=line(a,i), u=line(c,i);
      b.quad([x,y,a],[line(a,i+1),y,a],[line(c,i+1),y,c],[u,y,c],crop);
      // 低机位看不到完整田面，让作物色延续到田埂的外缘。
      b.quad([x,y-4,a],[x,y-1.1,a],[u,y-1.1,c],[u,y-4,c],soil,crop);
      b.quad([x,y-1.1,a],[x,y,a],[u,y,c],[u,y-1.1,c],crop);
    }
  }
  const x=side*39, z=side*51+17*Math.sin(key*1.32);
  // 让农舍朝向车道，屋檐略宽于墙体。
  b.box(0xffedbe,x,6,z,10,9,7);
  b.box(0x543c34,x-side*5.02,6.3,z,.12,4.4,2);
  for (const dir of [-1,1]) {
    b.box(0x395063,x+dir*2.6,8.1,z+3.53,1.6,1.8,.1);
    b.box(0x395063,x-side*5.03,8.1,z+dir*2.2,.14,1.7,1.2);
    b.beam(0xa14432,[x,13.5,z],[x+dir*6,10.5,z],.65,8.7);
  }
  b.box(0xc6ab88,x+2.9,12.4,z-1,1,3.1,1.2);
  for (const dir of [-1,1]) {
    b.triangle([x-dir*5,10.5,z+dir*3.5],[x+dir*5,10.5,z+dir*3.5],[x,13.5,z+dir*3.5],0xd99764);
  }
}

// 日落在波峰上形成的断续反光。用细长三角形代替长方体，复用海面批次。
function shoreline(b:StaticBatch,key:number,rng:SeededRandom) {
  for (let j=0;j<58;j++) {
    const x=rng.range(24,145), z=rng.range(-96,96), w=rng.range(1,6);
    const y=-2.49+rng.range(-.08,.06);
    b.triangle([x-w,y,z],[x+w,y,z+.3],[x+w*.3,y+.13,z-1.4],j%4 ? 0x9ce1e6 : 0xffda95);
  }
  for (let j=0;j<6;j++) {
    const x=rng.range(28,48),z=rng.range(-88,88),r=rng.range(1.3,4.6);
    b.add(stone,0x466079,x,-3,z,r,r*.92,r*1.45);
    b.add(stone,0xc0ecdd,x,-2.78,z,r*1.28,.56,r*1.66);
  }
  if (key%3!==1) return;
  const x=104,z=-42;
  b.add(stone,0x263c50,x,-2.38,z,2.8,1.7,8);
  b.box(0x655043,x,5,z,.16,13,.16);
  for (const side of [-1,1]) {
    const tip:Point = [x,side>0 ? 11 : 8,z];
    const base:Point = [x,-.65,z];
    const clew:Point = [x+side*1.5,.6,z+side*6];
    const color = side>0 ? 0xffefce : 0xf07142;
    b.triangle(base,clew,tip,color);
    b.triangle(base,tip,clew,color);
  }
}

function skyline(b:StaticBatch,rng:SeededRandom,side:number) {
  for (let j=0;j<13;j++) {
    const z=-94+j*15, x=side*rng.range(71,143);
    const h=rng.range(16,78);
    b.box(j%2 ? 0x344567 : 0x526886,x,h/2-3,z,14,h,13);
    b.box(0x2e3b56,x,h-3,z,9,6,9);
    b.box(0xffac5e,x-side*4.52,h-1,z,.2,.52,9);
    if (h>55) b.box(0xf69961,x,h+5,z,.4,11,.4);
    for (let k=4;k<h-5;k+=5) {
      if (rng.next()<.33) continue;
      b.box(k%3 ? 0xffb560 : 0x90d6e3,x,k,z+6.52,11,.66,.1);
      b.box(0xffce87,x-side*7.02,k,z,.1,.56,9);
    }
  }
}

export function landmarks(b:StaticBatch,key:number,theme:Theme,interchange:boolean,rng:SeededRandom) {
  for (const side of [-1,1]) {
    const gap = interchange && side>0;
    if (theme==='city') {
      skyline(b,rng,side);
      continue;
    }
    if (theme==='coast' && side>0) {
      if (!gap && key%3===2) lighthouse(b,-22);
      if (!gap) shoreline(b,key,rng);
      continue;
    }
    if (theme==='alpine') {
      // 近岸有匝道时将山脚移至匝道外，避免山石侵入可行驶区域。
      crag(b,rng,side*(gap ? 156 : 109),rng.range(-60,60),75,rng.range(51,104),true);
      if (!gap) crag(b,rng,side*69,rng.range(-80,80),43,rng.range(19,40),true);
    }
    if (theme==='desert') {
      for (let j=0;j<4;j++) crag(b,rng,side*(rng.range(82,114)+(gap ? 42 : 0)),rng.range(-90,90),
        j===0 ? 54 : rng.range(12,26),rng.range(28,76),false);
    }
    if (gap) continue;
    if (theme==='terraces') terraces(b,key,side);
    if (theme==='forest') {
      for (let i=0;i<14;i++) {
        const z=i*14-93+ rng.range(-3,3), h=rng.range(17,25);
        const foot = side*rng.range(20,24);
        b.beam(0x523935,[foot,-2,z],[side*10,h,z+4],1.3);
        b.beam(0x483631,[foot*.73,h*.56,z+2],[side*4,h,z+1],.68);
        b.add(leaves,i%2 ? 0x37693c : 0x699a3c,side*8,h,z+3,rng.range(7,13),5,9);
      }
    }
    for (let i=0;i<19;i++) {
      const x=side*rng.range(19,37), z=rng.range(-100,100);
      const r=theme==='coast' ? rng.range(4,13) : rng.range(.8,3);
      const color=theme==='desert' || theme==='coast' ? 0xb25734 : theme==='alpine' ? 0x566583 : 0x677154;
      b.add(stone,color,x+side*r,0,z,r,r*rng.range(.9,1.85),1.34*r);
    }
  }
}
