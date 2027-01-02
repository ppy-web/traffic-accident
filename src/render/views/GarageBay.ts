import * as THREE from 'three';
import type { GarageLightPreset } from '../../app/Garage';
import { canopy, diffuser, diffuserEmissive, fittings, GARAGE_LIGHT_PALETTES } from './GarageLights';
import { GarageFloor } from './GarageFloor';

// 所有表面使用车位的局部坐标。墙面改用受光 PBR 材质，灯带走独立自发光通道以响应灯光预设。
function texture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
  srgb = true,
) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d')!);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  map.anisotropy = 4;
  return map;
}

function ground(c: CanvasRenderingContext2D) {
  const pool = c.createRadialGradient(1024, 1024, 90, 1024, 1024, 1190);
  pool.addColorStop(0, '#687985');
  pool.addColorStop(0.36, '#4c5e6d');
  pool.addColorStop(0.72, '#2a3945');
  pool.addColorStop(1, '#131e27');
  c.fillStyle = pool;
  c.fillRect(0, 0, 2048, 2048);
  // 低对比度的环氧水泥纹理及伸缩缝。分缝在车轮附近提供固定参照。
  const pixels = c.getImageData(0, 0, 2048, 2048);
  let seed = 7;
  for (let i = 0; i < pixels.data.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const delta = (seed >>> 28) - 8;
    for (let j = i; j < i + 3; j++) pixels.data[j] = pixels.data[j]! + delta;
  }
  c.putImageData(pixels, 0, 0);
  c.translate(1024, 1024);
  for (const s of [-1, 1]) {
    // 两条排水槽留在人员操作区外侧。
    c.fillStyle = '#101c23';
    c.fillRect(s * 415 - 11, -643, 22, 1286);
    c.fillStyle = '#425361';
    for (let i = -638; i < 640; i += 8) c.fillRect(s * 415 - 10, i, 20, 3);
    c.fillStyle = '#99aeb859';
    c.fillRect(s * 415 - 12, -644, 2, 1288);
    c.fillRect(s * 415 + 10, -644, 2, 1288);
  }
  for (let side = 0; side < 4; side++) {
    for (let y = 110; y < 1024; y += 220) {
      c.fillStyle = '#09192366';
      c.fillRect(-1024, y, 2048, 2);
      c.fillStyle = '#ffffff18';
      c.fillRect(-1024, y + 2, 2048, 1);
    }
    for (const x of [-628, 628]) {
      const glow = c.createRadialGradient(x, 934, 0, x, 934, 214);
      glow.addColorStop(0, '#a0dcff40');
      glow.addColorStop(1, '#a0dcff00');
      c.fillStyle = glow;
      c.fillRect(x - 214, 720, 428, 304);
    }
    c.rotate(Math.PI / 2);
  }
  for (let end = 0; end < 2; end++) {
    c.fillStyle = '#dae6ec85';
    c.fillRect(207, -295, 4, 590);
    c.fillStyle = '#f6cf55cf';
    for (const x of [-210, 210]) {
      c.fillRect(x - 4, 300, 8, 65);
      c.fillRect(x - 4 - (x > 0 ? 62 : 0), 357, 70, 8);
    }
    for (let i = 0; i < 7; i++) c.fillRect(220, 305 + i * 9, 12, 3);
    c.rotate(Math.PI);
  }
  c.fillStyle = '#eef8ff85';
  c.textAlign = 'center';
  c.font = 'italic 900 48px Arial';
  c.fillText('07', 0, 375);
}

function drawWallAlbedo(c: CanvasRenderingContext2D, rear = false) {
  c.scale(1, 1.6);
  c.translate(0, -210);
  const rect = (color: string | CanvasGradient, x: number, y: number, w: number, h: number) => {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  };
  const fade = (start: number, end: number, ...colors: string[]) => {
    const gradient = c.createLinearGradient(0, start, 0, end);
    colors.forEach((color, i) => gradient.addColorStop(i / (colors.length - 1), color));
    return gradient;
  };
  const line = (color: string, width: number, ...points: number[]) => {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.beginPath();
    for (let i = 0; i < points.length; i += 2) c.lineTo(points[i]!, points[i + 1]!);
    c.stroke();
  };
  rect('#18242e', 0, 210, 1920, 12);
  rect(fade(220, 530, '#364957', '#5a7080', '#3f5261', '#22313e'), 0, 220, 1920, 310);
  for (let x = 0; x <= 1920; x += 160) {
    rect('#101e2b88', x, 222, 3, 308);
    rect('#dcedff24', x + 3, 222, 2, 308);
    for (const y of [250, 369, 481]) {
      for (const dx of [16, 144]) rect('#14222e99', x + dx, y, 4, 4);
    }
  }
  rect('#1a2d38', 0, 425, 1920, 65);
  rect('#edcf54', 0, 424, 1920, 5);
  rect('#0e161f', 0, 508, 1920, 22);
  for (const x of [340, 1580]) {
    rect('#13232f', x - 55, 204, 110, 324);
    rect('#2b404e', x - 42, 204, 84, 324);
    for (let i = 0; i < 5; i++) line('#e4c34a', 12, x - 34, 432 + 17 * i, x - 6, 411 + 17 * i);
    rect('#dceeff', x + 17, 255, 8, 215);
  }
  // 顶部柔光反照与底部接触暗角（AO）。
  rect(fade(210, 340, '#ffffff1f', '#81d4ee08', '#00000000'), 0, 210, 1920, 130);
  rect(fade(445, 530, '#020b1000', '#060d14cc'), 0, 445, 1920, 85);
  if (rear) {
    rect('#172633', 495, 245, 930, 237);
    for (let x = 500; x < 1420; x += 11) rect('#284152', x, 246, 5, 235);
    rect(fade(246, 473, '#b5eafa38', '#24344314', '#0d1720a8'), 495, 246, 930, 236);
    c.font = 'italic 900 176px Arial';
    c.textAlign = 'center';
    c.fillStyle = '#e5f1f6';
    c.fillText('07', 957, 414);
    for (const x of [522, 1334]) {
      for (let i = 0; i < 3; i++) line('#e6c148', 13, x + i * 26, 395, x + 35 + i * 26, 355);
    }
    return;
  }
  rect('#1a2530', 584, 263, 752, 267);
  for (let y = 269; y < 524; y += 12) {
    rect('#3d4e5e', 594, y, 732, 10);
    rect('#5d6e7d', 594, y, 732, 1);
  }
  rect('#e2be51', 595, 496, 730, 5);
}

/** 墙面粗糙度贴图：光滑漆面、半哑混凝板、拉丝卷帘与深色接缝各有反光区分。 */
function drawWallRoughness(c: CanvasRenderingContext2D, rear = false) {
  c.scale(1, 1.6);
  c.translate(0, -210);
  c.fillStyle = '#b4b4b4'; // 默认 0.71 哑光混凝土墙板
  c.fillRect(0, 210, 1920, 320);
  c.fillStyle = '#ececec'; // 墙缝和地脚线更粗糙
  for (let x = 0; x <= 1920; x += 160) c.fillRect(x, 222, 4, 308);
  c.fillRect(0, 508, 1920, 22);
  c.fillStyle = '#747474'; // 黄色警示漆面较光滑
  c.fillRect(0, 424, 1920, 6);
  for (const x of [340, 1580]) {
    c.fillStyle = '#848484'; // 金属立柱半亮
    c.fillRect(x - 42, 204, 84, 324);
  }
  if (rear) {
    c.fillStyle = '#6b6b6b'; // 声学格栅反光更脆
    for (let x = 500; x < 1420; x += 11) c.fillRect(x, 246, 5, 235);
    return;
  }
  // 金属卷帘门呈水平半光金属质感。
  for (let y = 269; y < 524; y += 12) {
    c.fillStyle = '#7d7d7d';
    c.fillRect(594, y, 732, 10);
    c.fillStyle = '#d8d8d8';
    c.fillRect(594, y + 10, 732, 2);
  }
}

/** 墙面灯槽自发光贴图：独立控制光色，供不同展厅灯光预设与后处理辉光使用。 */
function drawWallEmissive(c: CanvasRenderingContext2D, rear = false) {
  c.scale(1, 1.6);
  c.translate(0, -210);
  c.fillStyle = '#000000';
  c.fillRect(0, 210, 1920, 320);
  const lamp = (x1: number, y1: number, x2: number, y2: number) => {
    c.lineCap = 'round';
    c.shadowColor = '#b0ecff';
    c.shadowBlur = 24;
    c.strokeStyle = '#9fe5ff';
    c.lineWidth = 10;
    c.beginPath();
    c.moveTo(x1, y1);
    c.lineTo(x2, y2);
    c.stroke();
    c.shadowBlur = 6;
    c.strokeStyle = '#ffffff';
    c.lineWidth = 5;
    c.beginPath();
    c.moveTo(x1, y1);
    c.lineTo(x2, y2);
    c.stroke();
    c.shadowBlur = 0;
  };
  for (const x of [340, 1580]) lamp(x + 21, 255, x + 21, 470);
  if (rear) lamp(564, 249, 1356, 249);
  else lamp(545, 242, 1375, 242);
}

function litWallMaterial(rear = false): THREE.MeshStandardMaterial {
  const palette = GARAGE_LIGHT_PALETTES.studio;
  return new THREE.MeshStandardMaterial({
    map: texture(1920, 512, c => drawWallAlbedo(c, rear), true),
    roughnessMap: texture(1920, 512, c => drawWallRoughness(c, rear), false),
    emissiveMap: texture(1920, 512, c => drawWallEmissive(c, rear), true),
    emissive: new THREE.Color(palette.wallEmissive),
    emissiveIntensity: palette.wallEmissiveIntensity,
    roughness: 1.0,
    metalness: 0.14,
  });
}

/** 把前墙的卷帘裁成单独的滑动门。与墙面共用受光 PBR 材质，门洞后显示实际公路。 */
function driveway(side: THREE.Group, wall: THREE.Material, road: THREE.Material) {
  function panel(x: number, y: number, w: number, h: number) {
    const g = new THREE.PlaneGeometry(w * 18, h * 5);
    const uv = g.getAttribute('uv');
    for (let i = 0; i < 4; i++) uv.setXY(i, x + w * uv.getX(i), y + h * uv.getY(i));
    const mesh = new THREE.Mesh(g, wall);
    mesh.position.set((x + w / 2 - 0.5) * 18, (y + h / 2) * 5, -9);
    side.add(mesh);
    return mesh;
  }
  const edge = 594 / 1920, height = 261 / 320;
  panel(0, 0, edge, 1);
  panel(1 - edge, 0, edge, 1);
  panel(edge, height, 1 - 2 * edge, 1 - height);
  const shutter = panel(edge, 0, 1 - 2 * edge, height);
  shutter.position.z -= 0.015;
  const opening = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 4.35), road);
  opening.position.set(0, 2.04, -9.03);
  const spillMat = new THREE.MeshBasicMaterial({
    map: texture(512, 512, c => {
      const glow = c.createRadialGradient(256, 0, 1, 256, 0, 256);
      glow.addColorStop(0, '#e0faffca');
      glow.addColorStop(1, '#aedfff00');
      c.scale(1, 1.9);
      c.fillStyle = glow;
      c.fillRect(0, 0, 512, 512);
    }),
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
  const spill = new THREE.Mesh(new THREE.PlaneGeometry(10, 7), spillMat);
  spill.rotation.x = -Math.PI / 2;
  spill.position.set(0, 0.004, -5.5);
  side.add(opening, spill);
  return (amount: number) => {
    shutter.position.y = height * 5 * (0.5 + amount);
    opening.visible = spill.visible = amount > 0;
    spillMat.opacity = amount * 0.7;
  };
}

export interface MemoryWallInfo {
  carName: string;
  trips: number;
  km: string;
  peakKmh: number;
  bestJudge: number;
  cleanKm: string;
  hasClip: boolean;
}

function drawMemoryWall(canvas: HTMLCanvasElement, info: MemoryWallInfo): void {
  const ctx = canvas.getContext('2d')!;
  const w = canvas.width, h = canvas.height;
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#101d28');
  bg.addColorStop(1, '#091119');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // 外框与顶栏标签
  ctx.strokeStyle = '#5bd3f566';
  ctx.lineWidth = 4;
  ctx.strokeRect(10, 10, w - 20, h - 20);
  ctx.fillStyle = '#f6cf55';
  ctx.fillRect(24, 24, 8, 30);
  ctx.fillStyle = '#eef8ff';
  ctx.font = '700 28px "Microsoft YaHei",sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(info.carName, 44, 39);
  ctx.fillStyle = '#7bd9f7';
  ctx.font = '600 15px "Microsoft YaHei",sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('MEMORY WALL // 07', w - 26, 39);

  // 拍立得风格战绩卡片
  const cards = [
    ['最高判官分', String(info.bestJudge)],
    ['历史极速', `${info.peakKmh} km/h`],
    ['累计里程', `${info.km} km`],
    ['无碰撞里程', `${info.cleanKm} km`],
  ] as const;
  cards.forEach(([label, val], idx) => {
    const col = idx % 2, row = Math.floor(idx / 2);
    const x = 24 + col * 238, y = 78 + row * 102;
    ctx.fillStyle = '#182b3a';
    ctx.fillRect(x, y, 224, 88);
    ctx.strokeStyle = '#87cbe833';
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, 224, 88);
    ctx.fillStyle = '#9ec0d4';
    ctx.textAlign = 'left';
    ctx.font = '500 16px "Microsoft YaHei",sans-serif';
    ctx.fillText(label, x + 16, y + 28);
    ctx.fillStyle = idx === 0 ? '#ffda54' : '#f2faff';
    ctx.font = '700 30px "Bahnschrift","Microsoft YaHei",sans-serif';
    ctx.fillText(val, x + 16, y + 62);
  });

  // 底部珍藏回放入口条
  ctx.fillStyle = info.hasClip ? '#1a4a52' : '#13222e';
  ctx.fillRect(24, 294, w - 48, 64);
  ctx.strokeStyle = info.hasClip ? '#76e8d4' : '#6c8a9e55';
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 294, w - 48, 64);
  ctx.fillStyle = info.hasClip ? '#98fff0' : '#a8c3d4';
  ctx.textAlign = 'center';
  ctx.font = '700 20px "Microsoft YaHei",sans-serif';
  ctx.fillText(
    info.hasClip ? '▶ 点击查看车辆档案与珍藏回放' : `累计 ${info.trips} 趟已计分行程 · 点击打开档案`,
    w / 2,
    326,
  );
}

export function garageBay(road: THREE.Material) {
  const bay = new THREE.Group();
  bay.name = 'GarageBay';
  const floor = new GarageFloor(texture(2048, 2048, ground));
  const palette = GARAGE_LIGHT_PALETTES.studio;
  const ceilingMat = new THREE.MeshStandardMaterial({
    map: texture(1536, 1536, diffuser, true),
    emissiveMap: texture(1536, 1536, diffuserEmissive, true),
    emissive: new THREE.Color(palette.canopyEmissive),
    emissiveIntensity: palette.canopyEmissiveIntensity,
    roughness: 0.72,
    metalness: 0.12,
  });
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(18, 18), ceilingMat);
  ceiling.name = 'Luminous canopy';
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = canopy.height;
  bay.add(floor.mesh, ceiling);

  const panels = new THREE.PlaneGeometry(18, 5);
  const concrete = litWallMaterial(false);
  const feature = litWallMaterial(true);
  let open!: (amount: number) => void;
  for (let i = 0; i < 4; i++) {
    const side = new THREE.Group();
    side.rotation.y = i * Math.PI / 2;
    if (i === 0) open = driveway(side, concrete, road);
    else {
      const panel = new THREE.Mesh(panels, i === 2 ? feature : concrete);
      panel.position.set(0, 2.5, -9);
      side.add(panel);
    }
    bay.add(side);
  }
  const rig = fittings(bay);

  // 展厅左侧墙面电子回忆墙：挂载在立柱间空位，点击可直接打开车辆档案与珍藏回放。
  const wallCanvas = document.createElement('canvas');
  wallCanvas.width = 512;
  wallCanvas.height = 384;
  const wallTex = new THREE.CanvasTexture(wallCanvas);
  wallTex.colorSpace = THREE.SRGBColorSpace;
  wallTex.anisotropy = 4;
  const wallGroup = new THREE.Group();
  wallGroup.name = 'GarageMemoryWall';
  wallGroup.position.set(-8.76, 2.52, -5.85);
  wallGroup.rotation.y = Math.PI / 2;
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x182530, metalness: 0.72, roughness: 0.34 });
  const frameMesh = new THREE.Mesh(new THREE.BoxGeometry(2.58, 1.98, 0.08), frameMat);
  const screenMat = new THREE.MeshStandardMaterial({
    map: wallTex,
    emissiveMap: wallTex,
    emissive: 0xffffff,
    emissiveIntensity: 0.82,
    roughness: 0.22,
    metalness: 0.08,
  });
  const memoryWallMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.42, 1.82), screenMat);
  memoryWallMesh.name = 'MemoryWallScreen';
  memoryWallMesh.position.z = 0.045;
  wallGroup.add(frameMesh, memoryWallMesh);
  bay.add(wallGroup);

  let lastWallKey = '';
  const updateMemoryWall = (info: MemoryWallInfo) => {
    const key = `${info.carName}|${info.trips}|${info.km}|${info.peakKmh}|${info.bestJudge}|${info.cleanKm}|${info.hasClip}`;
    if (key === lastWallKey) return;
    lastWallKey = key;
    drawMemoryWall(wallCanvas, info);
    wallTex.needsUpdate = true;
  };

  const setLighting = (preset: GarageLightPreset) => {
    const p = GARAGE_LIGHT_PALETTES[preset];
    ceilingMat.emissive.setHex(p.canopyEmissive);
    ceilingMat.emissiveIntensity = p.canopyEmissiveIntensity;
    concrete.emissive.setHex(p.wallEmissive);
    concrete.emissiveIntensity = p.wallEmissiveIntensity;
    feature.emissive.setHex(p.wallEmissive);
    feature.emissiveIntensity = p.wallEmissiveIntensity;
    screenMat.emissiveIntensity = preset === 'neon' ? 1.05 : preset === 'dusk' ? 0.92 : 0.76;
    rig.setLighting(preset);
    floor.setLighting(preset);
  };

  return Object.assign(bay, { open, floor, setLighting, updateMemoryWall, memoryWallMesh });
}
