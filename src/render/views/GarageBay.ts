import * as THREE from 'three';
import { canopy, diffuser, fittings } from './GarageLights';
import { GarageFloor } from './GarageFloor';

// 所有表面使用车位的局部坐标。灯带与地坪柔光烘焙在各自平面上，不随相机转动。
function texture(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d')!);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

function surface(width:number,height:number,draw:(ctx:CanvasRenderingContext2D)=>void) {
  return new THREE.MeshBasicMaterial({map:texture(width,height,draw),toneMapped:false});
}

function ground(c: CanvasRenderingContext2D) {
  const pool = c.createRadialGradient(1024,1024,90,1024,1024,1190);
  pool.addColorStop(0,'#687985');
  pool.addColorStop(.36,'#4c5e6d');
  pool.addColorStop(.72,'#2a3945');
  pool.addColorStop(1,'#131e27');
  c.fillStyle = pool;
  c.fillRect(0,0,2048,2048);
  // 低对比度的水泥纹理及伸缩缝。分缝在车轮附近提供固定参照。
  const pixels = c.getImageData(0,0,2048,2048);
  let seed = 7;
  for (let i=0;i<pixels.data.length;i+=4) {
    seed = (Math.imul(seed,1664525)+1013904223) >>> 0;
    const delta = (seed >>> 28)-8;
    for (let j=i;j<i+3;j++) pixels.data[j] = pixels.data[j]!+delta;
  }
  c.putImageData(pixels,0,0);
  c.translate(1024,1024);
  for (const s of [-1,1]) {
    // 两条排水槽留在人员操作区外侧。
    c.fillStyle='#101c23';
    c.fillRect(s*415-11,-643,22,1286);
    c.fillStyle='#425361';
    for (let i=-638;i<640;i+=8) c.fillRect(s*415-10,i,20,3);
    c.fillStyle='#99aeb859';
    c.fillRect(s*415-12,-644,2,1288);
    c.fillRect(s*415+10,-644,2,1288);
  }
  for (let side=0;side<4;side++) {
    for (let y=110;y<1024;y+=220) {
      c.fillStyle='#09192366';
      c.fillRect(-1024,y,2048,2);
      c.fillStyle='#ffffff18';
      c.fillRect(-1024,y+2,2048,1);
    }
    for (const x of [-628,628]) {
      const glow = c.createRadialGradient(x,934,0,x,934,214);
      glow.addColorStop(0,'#a0dcff50');
      glow.addColorStop(1,'#a0dcff00');
      c.fillStyle=glow;
      c.fillRect(x-214,720,428,304);
    }
    c.rotate(Math.PI/2);
  }
  for (let end=0;end<2;end++) {
    c.fillStyle = '#dae6ec85';
    c.fillRect(207,-295,4,590);
    c.fillStyle = '#f6cf55cf';
    for (const x of [-210,210]) {
      c.fillRect(x-4,300,8,65);
      c.fillRect(x-4-(x>0?62:0),357,70,8);
    }
    for(let i=0;i<7;i++) c.fillRect(220,305+i*9,12,3);
    c.rotate(Math.PI);
  }
  c.fillStyle='#eef8ff85';
  c.textAlign='center';
  c.font='italic 900 48px Arial';
  c.fillText('07',0,375);
}

function wall(c: CanvasRenderingContext2D, rear = false) {
  c.scale(1,1.6);
  c.translate(0,-210);
  const rect = (color: string | CanvasGradient, x: number, y: number, w: number, h: number) => {
    c.fillStyle = color;
    c.fillRect(x,y,w,h);
  };
  const fade = (start:number,end:number,...colors:string[]) => {
    const gradient = c.createLinearGradient(0,start,0,end);
    colors.forEach((color,i) => gradient.addColorStop(i/(colors.length-1),color));
    return gradient;
  };
  const line = (color:string, width:number, ...points:number[]) => {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.beginPath();
    for (let i=0;i<points.length;i+=2) c.lineTo(points[i]!,points[i+1]!);
    c.stroke();
  };
  const lamp = (...points:number[]) => {
    c.shadowColor = '#abedff';
    c.shadowBlur = 28;
    line('#b8ecff',10,...points);
    c.shadowBlur = 8;
    line('#ffffff',5,...points);
    c.shadowBlur = 0;
  };
  rect('#111b24',0,210,1920,12);
  rect(fade(220,530,'#243541','#526878','#364755','#192632'),0,220,1920,310);
  for (let x=0;x<=1920;x+=160) {
    rect('#101e2b77',x,222,2,308);
    rect('#dcedff20',x+2,222,2,308);
    for (const y of [250,369,481]) for (const dx of [16,144]) rect('#14222e88',x+dx,y,4,4);
  }
  rect('#152630',0,425,1920,65);
  rect('#edcf54',0,424,1920,5);
  rect('#0c1219',0,508,1920,22);
  for (const x of [340,1580]) {
    rect('#101f2a',x-55,204,110,324);
    rect('#263945',x-42,204,84,324);
    for (let i=0;i<5;i++) line('#e4c34a',12,x-34,432+17*i,x-6,411+17*i);
    lamp(x+21,255,x+21,470);
  }
  rect(fade(210,380,'#cdf7ff88','#81d4ee19','#81d4ee00'),0,210,1920,170);
  rect(fade(440,530,'#020b1000','#081117b8'),0,440,1920,90);
  if (rear) {
    rect('#14222e',495,245,930,237);
    for (let x=500;x<1420;x+=11) rect('#213745',x,246,5,235);
    rect(fade(246,473,'#b5eafa63','#24344314','#0f192399'),495,246,930,236);
    c.font = 'italic 900 176px Arial';
    c.textAlign = 'center';
    c.fillStyle = '#dfeef3';
    c.fillText('07',957,414);
    for (const x of [522,1334]) for (let i=0;i<3;i++)
      line('#e6c148',13,x+i*26,395,x+35+i*26,355);
    lamp(564,249,1356,249);
    return;
  }
  lamp(545,242,1375,242);
  rect('#161f29',584,263,752,267);
  for (let y=269;y<524;y+=12) {
    rect('#354453',594,y,732,10);
    rect('#51606d',594,y,732,1);
  }
  rect('#e2be51',595,496,730,5);
}

/** 把前墙的卷帘裁成单独的滑动门。与墙面共用贴图，门洞后显示实际公路。 */
function driveway(side: THREE.Group, wall: THREE.MeshBasicMaterial, road: THREE.Material) {
  function panel(x: number, y: number, w: number, h: number) {
    const g = new THREE.PlaneGeometry(w*18,h*5);
    const uv = g.getAttribute('uv');
    for (let i=0;i<4;i++) uv.setXY(i,x+w*uv.getX(i), y+h*uv.getY(i));
    const mesh = new THREE.Mesh(g,wall);
    mesh.position.set((x+w/2-.5)*18, (y+h/2)*5,-9);
    side.add(mesh);
    return mesh;
  }
  const edge = 594/1920, height = 261/320;
  panel(0,0,edge,1);
  panel(1-edge,0,edge,1);
  panel(edge,height,1-2*edge,1-height);
  const shutter = panel(edge,0,1-2*edge,height);
  shutter.position.z -= .015;
  const opening = new THREE.Mesh(new THREE.PlaneGeometry(7.2,4.35),road);
  opening.position.set(0,2.04,-9.03);
  const spill = new THREE.Mesh(new THREE.PlaneGeometry(10,7),surface(512,512,c => {
    const glow = c.createRadialGradient(256,0,1,256,0,256);
    glow.addColorStop(0,'#e0faffca');
    glow.addColorStop(1,'#aedfff00');
    c.scale(1,1.9);
    c.fillStyle = glow;
    c.fillRect(0,0,512,512);
  }));
  spill.material.transparent = true;
  spill.material.depthWrite = false;
  spill.rotation.x = -Math.PI/2;
  spill.position.set(0,.004,-5.5);
  side.add(opening,spill);
  return (amount: number) => {
    shutter.position.y = height*5*(.5+amount);
    opening.visible = spill.visible = amount > 0;
    spill.material.opacity = amount*.7;
  };
}

export function garageBay(road: THREE.Material) {
  const bay = new THREE.Group();
  bay.name = 'GarageBay';
  const floor = new GarageFloor(texture(2048,2048,ground));
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(18,18),surface(1536,1536,diffuser));
  ceiling.name = 'Luminous canopy';
  ceiling.rotation.x = Math.PI/2;
  ceiling.position.y = canopy.height;
  bay.add(floor.mesh,ceiling);
  const panels = new THREE.PlaneGeometry(18,5);
  const concrete = surface(1920,512,wall);
  const feature = surface(1920,512,c=>wall(c,true));
  let open!: (amount:number)=>void;
  for (let i=0;i<4;i++) {
    const side = new THREE.Group();
    side.rotation.y = i*Math.PI/2;
    if (i===0) open = driveway(side,concrete,road);
    else {
      const panel = new THREE.Mesh(panels,i===2 ? feature : concrete);
      panel.position.set(0,2.5,-9);
      side.add(panel);
    }
    bay.add(side);
  }
  fittings(bay);
  return Object.assign(bay,{open,floor});
}
