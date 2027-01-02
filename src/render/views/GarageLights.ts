import * as THREE from 'three';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import type { GarageLightPreset } from '../../app/Garage';
import { StaticBatch } from './StaticBatch';

// 尺寸以 4.4 m 展车的车位为基准，膜面、面光源和地面反光共用尺寸。
export const canopy = { width: 13.6, length: 14.4, height: 4.98 };

export interface GarageLightPalette {
  clearColor: number;
  envIntensity: number;
  panelColor: number;
  panelIntensity: number;
  keyColor: number;
  keyIntensity: number;
  keyPos: readonly [number, number, number];
  rimColor: number;
  rimIntensity: number;
  rimPos: readonly [number, number, number];
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  canopyEmissive: number;
  canopyEmissiveIntensity: number;
  wallEmissive: number;
  wallEmissiveIntensity: number;
  stripColor: number;
  stripEmissive: number;
  stripIntensity: number;
  accentColor: number;
  accentEmissive: number;
  accentIntensity: number;
  floorLightTint: readonly [number, number, number];
  floorStripTint: readonly [number, number, number];
  floorSoftbox: number;
  floorShade: number;
}

export const GARAGE_LIGHT_PALETTES: Record<GarageLightPreset, GarageLightPalette> = {
  studio: {
    clearColor: 0x10191f,
    envIntensity: 0.78,
    panelColor: 0xf5fbff,
    panelIntensity: 1.68,
    keyColor: 0xfff1dd,
    keyIntensity: 2.02,
    keyPos: [-4.2, 3.5, -2.7],
    rimColor: 0xc7e4ff,
    rimIntensity: 2.32,
    rimPos: [3.2, 2.4, 4.8],
    hemiSky: 0xf2f8ff,
    hemiGround: 0x8e8072,
    hemiIntensity: 0.84,
    canopyEmissive: 0xeaf7ff,
    canopyEmissiveIntensity: 1.05,
    wallEmissive: 0xd0f3ff,
    wallEmissiveIntensity: 1.25,
    stripColor: 0xeaf9ff,
    stripEmissive: 0xc6f0ff,
    stripIntensity: 1.35,
    accentColor: 0xffd56e,
    accentEmissive: 0xffb83c,
    accentIntensity: 1.2,
    floorLightTint: [0.68, 0.88, 1.0],
    floorStripTint: [0.72, 0.91, 1.0],
    floorSoftbox: 0.72,
    floorShade: 1.0,
  },
  dusk: {
    clearColor: 0x161219,
    envIntensity: 0.86,
    panelColor: 0xffe0b8,
    panelIntensity: 1.18,
    keyColor: 0xffa857,
    keyIntensity: 2.85,
    keyPos: [-5.4, 1.95, -3.4],
    rimColor: 0x769ef5,
    rimIntensity: 2.15,
    rimPos: [3.8, 2.6, 5.1],
    hemiSky: 0xffd4a8,
    hemiGround: 0x3b3145,
    hemiIntensity: 0.68,
    canopyEmissive: 0xffcfa0,
    canopyEmissiveIntensity: 0.86,
    wallEmissive: 0xffc178,
    wallEmissiveIntensity: 1.38,
    stripColor: 0xffe1b5,
    stripEmissive: 0xffaa4f,
    stripIntensity: 1.5,
    accentColor: 0xff9d42,
    accentEmissive: 0xff7b28,
    accentIntensity: 1.45,
    floorLightTint: [1.0, 0.74, 0.48],
    floorStripTint: [1.0, 0.65, 0.38],
    floorSoftbox: 0.56,
    floorShade: 0.82,
  },
  neon: {
    clearColor: 0x0a0d17,
    envIntensity: 0.94,
    panelColor: 0x4b74a6,
    panelIntensity: 0.72,
    keyColor: 0x5fe2ff,
    keyIntensity: 1.95,
    keyPos: [-4.4, 2.9, -3.1],
    rimColor: 0xe362ff,
    rimIntensity: 2.55,
    rimPos: [3.6, 2.1, 4.9],
    hemiSky: 0x456b96,
    hemiGround: 0x221730,
    hemiIntensity: 0.56,
    canopyEmissive: 0x39689e,
    canopyEmissiveIntensity: 0.48,
    wallEmissive: 0x42efff,
    wallEmissiveIntensity: 1.85,
    stripColor: 0x8ef7ff,
    stripEmissive: 0x32ebff,
    stripIntensity: 2.05,
    accentColor: 0xff82cf,
    accentEmissive: 0xff46ba,
    accentIntensity: 2.0,
    floorLightTint: [0.34, 0.84, 1.0],
    floorStripTint: [0.98, 0.4, 0.86],
    floorSoftbox: 0.34,
    floorShade: 0.64,
  },
};

export interface StudioLightRig {
  scale(factor: number): void;
  apply(preset: GarageLightPreset): void;
}

export function studioLights(scene: THREE.Scene): StudioLightRig {
  RectAreaLightUniformsLib.init();
  const panel = new THREE.RectAreaLight(0xf5fbff, 1.68, canopy.width, canopy.length);
  panel.name = 'Bay diffuser';
  panel.rotation.x = -Math.PI / 2;
  const key = new THREE.DirectionalLight(0xfff1dd, 2.02);
  key.position.set(-4.2, 3.5, -2.7);
  const rim = new THREE.DirectionalLight(0xc7e4ff, 2.32);
  rim.position.set(3.2, 2.4, 4.8);
  const hemi = new THREE.HemisphereLight(0xf2f8ff, 0x8e8072, 0.84);
  scene.environmentIntensity = GARAGE_LIGHT_PALETTES.studio.envIntensity;
  scene.add(panel, key, rim, hemi);

  let currentScale = 1;
  let currentPreset: GarageLightPreset = 'studio';

  const syncPositions = () => {
    const p = GARAGE_LIGHT_PALETTES[currentPreset];
    panel.position.y = canopy.height * currentScale;
    panel.width = canopy.width * currentScale;
    panel.height = canopy.length * currentScale;
    key.position.set(p.keyPos[0] * currentScale, p.keyPos[1] * currentScale, p.keyPos[2] * currentScale);
    rim.position.set(p.rimPos[0] * currentScale, p.rimPos[1] * currentScale, p.rimPos[2] * currentScale);
  };

  return {
    scale(factor: number) {
      currentScale = factor;
      syncPositions();
    },
    apply(preset: GarageLightPreset) {
      currentPreset = preset;
      const p = GARAGE_LIGHT_PALETTES[preset];
      panel.color.setHex(p.panelColor);
      panel.intensity = p.panelIntensity;
      key.color.setHex(p.keyColor);
      key.intensity = p.keyIntensity;
      rim.color.setHex(p.rimColor);
      rim.intensity = p.rimIntensity;
      hemi.color.setHex(p.hemiSky);
      hemi.groundColor.setHex(p.hemiGround);
      hemi.intensity = p.hemiIntensity;
      scene.environmentIntensity = p.envIntensity;
      syncPositions();
    },
  };
}

/** 半透软膜的大块亮面与外圈回光槽。顶上只留细分缝，深色边框和风口有实际厚度。 */
export function diffuser(ctx: CanvasRenderingContext2D): void {
  const { width: w, length: l } = canopy;
  const unit = ctx.canvas.width / 18;
  ctx.translate(9 * unit, 9 * unit);
  ctx.scale(unit, unit);
  ctx.fillStyle = '#172631';
  ctx.fillRect(-9, -9, 18, 18);
  function sheet(pad: number, fill: string | CanvasGradient) {
    const x = w / 2 + pad, z = l / 2 + pad, cut = 0.88 + pad * 0.55;
    ctx.beginPath();
    ctx.moveTo(-x + cut, -z);
    for (const [u, v] of [[x - cut, -z], [x, -z + cut], [x, z - cut], [x - cut, z], [-x + cut, z], [-x, z - cut], [-x, -z + cut]] as const)
      ctx.lineTo(u, v);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }
  ctx.shadowColor = '#a8dfff';
  ctx.shadowBlur = unit * 0.69;
  sheet(0.25, '#e2f7ff');
  ctx.shadowBlur = 0;
  sheet(0.21, '#6b8897');
  sheet(0.15, '#122232');
  sheet(0.05, '#72919e');
  const sky = ctx.createRadialGradient(-1.5, -0.6, 0.6, 0, 0, 9.3);
  sky.addColorStop(0, '#fffefa');
  sky.addColorStop(0.48, '#f1fbff');
  sky.addColorStop(0.85, '#d2edfa');
  sky.addColorStop(1, '#aecedf');
  sheet(0, sky);
  ctx.clip();
  for (const s of [-1, 1]) {
    const x = s * 4.75;
    ctx.fillStyle = '#658393';
    ctx.fillRect(x - 0.058, -8, 0.116, 16);
    ctx.fillStyle = '#273944';
    ctx.fillRect(x - 0.036, -8, 0.072, 16);
    ctx.fillStyle = '#4991ad42';
    ctx.fillRect(-7, s * 3.62, 14, 0.038);
    ctx.fillStyle = '#ffffffcc';
    ctx.fillRect(-7, s * 3.62 + 0.038, 14, 0.026);
  }
}

/** 天幕自发光遮罩：亮膜和外圈柔光槽发光，金属隔栅与四周天花压暗。 */
export function diffuserEmissive(ctx: CanvasRenderingContext2D): void {
  const { width: w, length: l } = canopy;
  const unit = ctx.canvas.width / 18;
  ctx.translate(9 * unit, 9 * unit);
  ctx.scale(unit, unit);
  ctx.fillStyle = '#000000';
  ctx.fillRect(-9, -9, 18, 18);
  function sheet(pad: number, fill: string | CanvasGradient) {
    const x = w / 2 + pad, z = l / 2 + pad, cut = 0.88 + pad * 0.55;
    ctx.beginPath();
    ctx.moveTo(-x + cut, -z);
    for (const [u, v] of [[x - cut, -z], [x, -z + cut], [x, z - cut], [x - cut, z], [-x + cut, z], [-x, z - cut], [-x, -z + cut]] as const)
      ctx.lineTo(u, v);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }
  ctx.shadowColor = '#b4e7ff';
  ctx.shadowBlur = unit * 0.55;
  sheet(0.24, '#cceeff');
  ctx.shadowBlur = 0;
  sheet(0.16, '#000000');
  const sky = ctx.createRadialGradient(-1.2, -0.5, 0.6, 0, 0, 9.2);
  sky.addColorStop(0, '#ffffff');
  sky.addColorStop(0.55, '#e8f5fc');
  sky.addColorStop(1, '#a9c7d8');
  sheet(0, sky);
  ctx.clip();
  for (const s of [-1, 1]) {
    ctx.fillStyle = '#18222a';
    ctx.fillRect(s * 4.75 - 0.056, -8, 0.112, 16);
    ctx.fillStyle = '#1e2c36';
    ctx.fillRect(-7, s * 3.62, 14, 0.042);
  }
}

export function fittings(bay: THREE.Group): { setLighting(preset: GarageLightPreset): void } {
  const brushed = new StaticBatch();
  const painted = new StaticBatch();
  const rubber = new StaticBatch();
  const strips = new StaticBatch();
  const accents = new StaticBatch();

  const dark = 0x1b2b38, steel = 0x4d6475, bright = 0xeaf9ff;
  const tire = 0x161c22, amber = 0xf3b931;
  const wheel = new THREE.TorusGeometry(0.278, 0.093, 8, 28);
  const axis = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
  const stack = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
  const rail = new THREE.TorusGeometry(0.181, 0.025, 6, 20);

  for (const s of [-1, 1]) {
    // 天幕外沿的拉丝格栅、墙顶线灯及立柱。所有模型均在最大环视半径之外。
    for (const [x, z] of [[s * 7.91, 0], [0, s * 8.16]] as const) {
      const bar = (target: StaticBatch, color: number, y: number, a: number, b: number) =>
        target.box(color, x, y, z, x ? a : b, 0.076, x ? b : a);
      bar(painted, dark, 4.945, 0.52, 12.5);
      for (let i = 0; i < 4; i++) {
        brushed.box(steel, x ? x - 0.18 + i * 0.12 : 0, 4.89,
          z ? z - 0.18 + i * 0.12 : 0, x ? 0.038 : 12.45, 0.04, x ? 12.45 : 0.038);
      }
    }
    for (const k of [-1, 1]) {
      for (const [x, z] of [[s * 4.25, k * 8.63], [s * 8.63, k * 4.25]] as const) {
        brushed.box(steel, x, 2.5, z, 0.51, 5, 0.51);
        const along = Math.abs(x) > 8;
        strips.box(bright, along ? x - s * 0.26 : x, 2.67, along ? z : z - k * 0.26,
          along ? 0.024 : 0.057, 3.24, along ? 0.057 : 0.024);
        painted.box(dark, x, 0.37, z, 0.57, 0.74, 0.57);
        painted.box(amber, x, 0.72, z, 0.576, 0.07, 0.576);
      }
    }
    brushed.box(steel, 0, 4.56, s * 8.72, 8.18, 0.24, 0.28);
    strips.box(bright, 0, 4.54, s * 8.56, 7.74, 0.069, 0.04);
    strips.box(bright, s * 8.65, 4.41, 0, 0.04, 0.087, 7.54);

    // 两侧工作区：烤漆吊柜与抽屉 + 不锈钢台面与金属拉手 + 暖色工作灯。
    const center = s * 1.68;
    painted.box(dark, s * 8.65, 1.34, center, 0.52, 2.68, 3.94);
    painted.box(0x314959, s * 8.45, 0.55, center, 0.74, 1.09, 3.85);
    brushed.box(0xaab8be, s * 8.44, 1.12, center, 0.8, 0.068, 4.05);
    for (let i = -1; i <= 1; i++) {
      const z = center + i * 1.28;
      painted.box(steel, s * 8.34, 2.48, z, 0.35, 0.55, 1.25);
      brushed.box(0x9cb3c0, s * 8.15, 2.28, z, 0.041, 0.04, 0.67);
      for (let n = 0; n < 5; n++) {
        painted.box(n === 4 && i === 0 ? amber : dark, s * 8.06, 0.18 + n * 0.19, z, 0.047, 0.17, 1.25);
        brushed.box(0x9cb1bc, s * 8.025, 0.23 + n * 0.19, z, 0.025, 0.027, 0.73);
      }
    }
    accents.box(0xfff1da, s * 8.28, 2.18, center, 0.19, 0.04, 3.78);
    for (let i = 0; i < 8; i++) {
      const z = center - 0.64 + i * 0.18;
      brushed.box(0x9ab0bc, s * 8.35, 1.79, z, 0.04, 0.44 - 0.026 * i, 0.05);
      painted.box(i % 3 ? 0xc7cdd2 : amber, s * 8.34, 1.99 - 0.013 * i, z, 0.04, 0.109, 0.109);
    }

    // 金属备胎架、哑光橡胶备胎堆与气动卷盘。
    const rack = -s * 2.29;
    for (const z of [rack - 0.96, rack + 0.96]) brushed.box(steel, s * 8.49, 1.12, z, 0.69, 2.24, 0.066);
    for (const y of [0.18, 1.12, 2.07]) {
      painted.box(dark, s * 8.48, y, rack, 0.78, 0.09, 2.02);
      painted.box(amber, s * 8.08, y, rack, 0.025, 0.05, 1.97);
    }
    for (const y of [0.59, 1.53]) {
      for (let i = -3; i <= 3; i++) rubber.add(wheel, tire, s * 8.49, y, rack + i * 0.258, 1, 1, 1.32);
    }
    for (let j = 0; j < 4; j++) rubber.add(wheel, tire, s * 5.26, 0.127 + j * 0.24, s * 8.37, 1, 1, 1.29, stack);
    painted.add(rail, amber, s * 8.31, 1.73, center + 1.27, 1.35, 1.35, 1.8, axis);
    painted.box(0xd89121, s * 8.29, 1.53, center + 1.49, 0.039, 0.5, 0.039);

    // 门框靠外，保留卷帘完全开启时的净空。
    painted.box(dark, 3.53 * s, 2.07, -8.84, 0.162, 4.14, 0.24);
    accents.box(0xffcf60, 3.53 * s, 2.77, -8.705, 0.054, 2.21, 0.028);
  }
  wheel.dispose();
  rail.dispose();

  const brushedMat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.78, roughness: 0.3 });
  const paintedMat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.32, roughness: 0.44 });
  const rubberMat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.04, roughness: 0.88 });
  const stripMat = new THREE.MeshStandardMaterial({
    color: 0xeaf9ff,
    emissive: 0xc6f0ff,
    emissiveIntensity: 1.35,
    roughness: 0.2,
    metalness: 0,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: 0xffd56e,
    emissive: 0xffb83c,
    emissiveIntensity: 1.2,
    roughness: 0.25,
    metalness: 0,
  });

  bay.add(
    brushed.mesh(brushedMat),
    painted.mesh(paintedMat),
    rubber.mesh(rubberMat),
    strips.mesh(stripMat),
    accents.mesh(accentMat),
  );

  return {
    setLighting(preset: GarageLightPreset) {
      const p = GARAGE_LIGHT_PALETTES[preset];
      stripMat.color.setHex(p.stripColor);
      stripMat.emissive.setHex(p.stripEmissive);
      stripMat.emissiveIntensity = p.stripIntensity;
      accentMat.color.setHex(p.accentColor);
      accentMat.emissive.setHex(p.accentEmissive);
      accentMat.emissiveIntensity = p.accentIntensity;
    },
  };
}
