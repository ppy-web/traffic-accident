import * as THREE from 'three';
import { HIGHWAY_SPEC, getForwardLaneCenterX } from '../../core/world/HighwayConfig';
import { StaticBatch } from './StaticBatch';

/** 预制箱梁、支座、检修栏杆和上方的隔离网。 */
export function overpass(structure: StaticBatch, fittings: StaticBatch): void {
  const pier = new THREE.CylinderGeometry(0.89,0.84,7.4,12);
  for (const side of [-1,1]) {
    const x = 18.8*side;
    for (const z of [-4,4]) {
      structure.add(pier,0xb7b4a7,x,3,z);
      structure.box(0x848681,x,6.8,z,2.52,0.37,2.07);
      structure.box(0x444946,x,7.05,z,1.8,0.24,1.68);
    }
    structure.box(0xb4b2a9,x,6.22,0,2.73,1.12,13.3);
    for (const y of [6.52,6.63]) structure.box(0x777976,x,y,0,2.76,0.042,13.36);
  }
  for (let z=-6;z<=6;z+=2) {
    structure.box(0x95958f,0,7.67,z,155,1,1.86);
    structure.box(0x757773,0,7.25,z,155,0.12,1.92);
  }
  structure.box(0xafa99e,0,8.32,0,155,0.4,14.7);
  for (const side of [-1,1]) {
    const z = side*7.19;
    structure.box(0xbdb9b0,0,8.97,z,155,0.95,0.32);
    structure.box(0x77796f,0,8.64,z,155,0.072,0.337);
    for (const y of [9.51,9.97,10.45]) fittings.box(0x4b6661,0,y,z,155,0.076,0.083);
    for (let x=-64;x<=64;x+=2) fittings.box(0x566662,x,9.96,z,0.078,1.05,0.09);
    for (let x=-70;x<=70;x+=5) fittings.box(0x787978,x,8.95,z,0.036,1.0,0.36);
  }
}

/** 双孔隧道的内壁、拱顶与端墙使用同一截面。洞内的灯光、轮廓标和消防箱按里程布置。 */
export function tunnel(shell: StaticBatch, interior: StaticBatch, lights: StaticBatch, entrance: boolean, exit: boolean): void {
  const span = HIGHWAY_SPEC.chunkLength;
  const half = span / 2;
  // 沿行车方向，入口位于正 Z 端，出口位于负 Z 端；中间分段不生成端墙。
  const portals = [entrance ? 1 : 0, exit ? -1 : 0].filter(end => end !== 0);
  const wall = 0xb5b4aa;
  const masonry = new THREE.Color(wall);
  const soffit = new THREE.Color(0x252c31);
  const edge = new THREE.Color(0x444b4e);
  shell.box(wall,0,5.3,0,2.26,10.6,span);
  for (const side of [-1,1]) {
    const axis = 8.4*side;
    shell.box(wall,16.7*side,5.3,0,2.06,10.6,span);
    shell.box(0x787f73,axis,9.85,0,18.6,1.5,span);
    for (const end of portals) {
      shell.box(0x777c78,axis,10.46,(half+0.08)*end,18.6,0.26,0.52);
      shell.box(0x949791,axis,9.17,(half+0.014)*end,18.6,0.12,0.13);
    }
    const crossSection = (i: number) => {
      const angle = i*Math.PI/24;
      return { x:axis-7.27*Math.cos(angle), y:4.25+3.35*Math.sin(angle) };
    };
    for (let j=0;j<24;j++) {
      const a = crossSection(j), b = crossSection(j+1);
      interior.quad([a.x,a.y,half],[b.x,b.y,half],[b.x,b.y,-half],[a.x,a.y,-half],
        j<4 || j>=20 ? edge : soffit);
      for (const z of portals.map(end => half*end)) {
        shell.quad([a.x,a.y,z],[b.x,b.y,z],[b.x,10.6,z],[a.x,10.6,z],masonry);
        const lineZ = z+Math.sign(z)*0.012;
        const band = new THREE.Color(0x575e5a);
        shell.quad([a.x,a.y,lineZ],[b.x,b.y,lineZ],[b.x,b.y+0.21,lineZ],[a.x,a.y+0.21,lineZ],band);
      }
    }
    for (const offset of [-1,1]) {
      const x = axis+offset*7.25;
      interior.box(0x3e4340,x,2.11,0,0.071,4.23,span);
      interior.box(0x808684,x-0.043*offset,2.19,0,0.048,2.25,span);
      interior.box(0x1a6661,x-0.06*offset,3.44,0,0.06,0.23,span);
      lights.box(0xe8bd59,x-0.06*offset,1.13,0,0.06,0.117,span);
      for (let i=-half+2.5;i<half;i+=5) {
        interior.box(0x606864,x-0.081*offset,2.21,i,0.03,2.02,0.044);
        lights.box(0xfff3c5,x-0.071*offset,1.13,i,0.052,0.16,0.43);
      }
      for (const i of [-75,-25,25,75]) {
        interior.box(0x30393d,x-0.093*offset,2.03,i,0.17,1.49,1.16);
        lights.box(0xb33a2c,x-0.19*offset,2.03,i,0.035,1.24,1);
        lights.box(0xf3efd6,x-0.216*offset,2.25,i,0.04,0.16,0.64);
      }
      const rail = axis+offset*4.7;
      interior.box(0x303538,rail,6.72,0,0.53,0.31,span);
      for (let i=-half+5;i<half;i+=10) {
        lights.box(0xfff1c6,rail,6.536,i,0.35,0.078,3.2);
        lights.box(0xb7b4a5,rail+offset*0.19,6.512,i,0.071,0.083,3.31);
      }
      for (let i=-half+2.5;i<half;i+=5) interior.box(0x181f21,axis+offset*2.42,7.13,i,3.35,0.097,0.17);
    }
    for (const end of portals) {
      const z = (half+0.08)*end;
      for (const lane of [0,1,2] as const) {
        const x = side*getForwardLaneCenterX(lane);
        shell.box(0x182624,x,8.36,z,1.1,0.72,0.12);
        const front = z+end*0.1;
        // +X 半幅驶向 -Z，反向洞口面向驾驶员的一端显示红叉。
        if (end === side) {
          lights.box(0x52ffac,x,8.39,front,0.084,0.41,0.048);
          for (const dir of [-1,1]) {
            lights.beam(0x52ffac,[x,8.15,front],[x+dir*0.23,8.37,front],0.083);
          }
        } else {
          for (const dir of [-1,1]) {
            lights.beam(0xff4336,[x-dir*0.206,8.154,front],[x+dir*0.206,8.566,front],0.095);
          }
        }
      }
      shell.box(0x444849,side*16.48,2.12,z,1.44,4.24,0.22);
      for (let i=0;i<6;i++) lights.box(0xf6c049,side*16.48,0.3+i*0.71,z+end*0.125,1.46,0.34,0.042);
    }
  }
}
