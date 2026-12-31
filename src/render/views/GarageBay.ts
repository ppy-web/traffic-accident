import * as THREE from 'three';

// 所有表面使用车位的局部坐标。灯带与地坪柔光烘焙在各自平面上，不随相机转动。
function surface(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d')!);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return new THREE.MeshBasicMaterial({map, toneMapped:false});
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

function wall(c: CanvasRenderingContext2D) {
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
  for (const x of [38,1686]) {
    rect('#111e28',x,356,196,174);
    for (let y=370;y<520;y+=18) {
      rect('#344956',x+6,y,184,14);
      rect('#748994',x+57,y,82,2);
    }
    rect('#090f16',x-10,350,216,10);
  }
  c.font = 'italic 900 94px Arial';
  c.fillStyle = '#e2f2f747';
  c.fillText('07', 1640,328);
  lamp(545,242,1375,242);
  rect('#161f29',584,263,752,267);
  for (let y=269;y<524;y+=12) {
    rect('#354453',594,y,732,10);
    rect('#51606d',594,y,732,1);
  }
  rect('#e2be51',595,496,730,5);
}

export function garageBay(): THREE.Group {
  const bay = new THREE.Group();
  bay.name = 'GarageBay';
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(18,18),surface(2048,2048,ground));
  floor.rotation.x = -Math.PI/2;
  bay.add(floor);
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(18,18),surface(512,512,c => {
    c.fillStyle='#162734';
    c.fillRect(0,0,512,512);
    c.strokeStyle='#c3ebff';
    c.lineWidth=4;
    c.shadowBlur=14;
    c.shadowColor='#90e6ff';
    c.strokeRect(172,122,168,268);
  }));
  ceiling.rotation.x = Math.PI/2;
  ceiling.position.y = 5;
  bay.add(ceiling);
  const panels = new THREE.PlaneGeometry(18,5);
  const concrete = surface(1920,512,wall);
  const pillar = new THREE.BoxGeometry(.56,5,.56);
  const steel = new THREE.MeshStandardMaterial({color:0x263845,roughness:.6});
  const strip = new THREE.BoxGeometry(.05,3.4,.03);
  const white = new THREE.MeshBasicMaterial({color:0xd5f5ff,toneMapped:false});
  for (let i=0;i<4;i++) {
    const side = new THREE.Group();
    side.rotation.y = i*Math.PI/2;
    const panel = new THREE.Mesh(panels,concrete);
    panel.position.set(0,2.5,-9);
    side.add(panel);
    for (const x of [-4.25,4.25]) {
      const column = new THREE.Mesh(pillar,steel);
      column.position.set(x,2.5,-8.55);
      const light = new THREE.Mesh(strip,white);
      light.position.set(x,2.5,-8.25);
      side.add(column,light);
    }
    bay.add(side);
  }
  return bay;
}
