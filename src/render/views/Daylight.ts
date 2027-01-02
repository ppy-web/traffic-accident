import * as THREE from 'three';
import { SeededRandom } from '../../core/rng/SeededRandom';

/**
 * 一遍写出三张小全景图，仰角、太阳和极光带与 StageSky 一致。
 * 共用每列的方位与光幕相位，避免在内层逐像素计算三角函数。
 */
export function makeStageMaps(): THREE.DataTexture[] {
  const w = 256, h = 128;
  const { smoothstep } = THREE.MathUtils;
  const dusk = new Uint8ClampedArray(w*h*4);
  const night = new Uint8ClampedArray(dusk.length);
  const aurora = new Uint8ClampedArray(dusk.length);
  const sun = new Float32Array(w), ribbon = new Float32Array(w), folds = new Float32Array(w);
  for (let x=0;x<w;x++) {
    const a = ((x+.5)/w-.25)*Math.PI*2;
    const wave = a*4+Math.sin(7*a)*.57;
    sun[x] = Math.cos(a-.202);
    ribbon[x] = .22+.086*Math.sin(wave)+.037*Math.sin(10*a);
    folds[x] = .82+.1*Math.cos(47*wave)+.08*Math.sin(93*a);
  }
  for (let y=0;y<h;y++) {
    const angle = ((y+.5)/h-.5)*Math.PI;
    const altitude = Math.sin(angle), radius = Math.cos(angle);
    const ground = 1-smoothstep(altitude,-.055,.012);
    const low = (1-ground)*(1-smoothstep(altitude,.015,.46));
    const high = 1-low-ground;
    for (let x=0;x<w;x++) {
      const p = (y*w+x)*4;
      const disk = Math.max(0,1-(1-sun[x]!)*5-(altitude-.093)**2*7);
      const glow = disk*disk*radius*(1-ground);
      dusk[p] = 112*ground+252*low+128*high+80*glow;
      dusk[p+1] = 102*ground+186*low+126*high+78*glow;
      dusk[p+2] = 118*ground+152*low+188*high+66*glow;
      night[p] = 25*ground+67*low+17*high;
      night[p+1] = 31*ground+89*low+31*high;
      night[p+2] = 44*ground+126*low+58*high;
      const band = altitude-ribbon[x]!;
      const curtain = folds[x]!*smoothstep(band,-.05,.02)*(1-smoothstep(band,.02,.31));
      const violet = smoothstep(band,0,.21);
      aurora[p] = 24*ground+45*low+16*high+curtain*(12+123*violet);
      aurora[p+1] = 39*ground+104*low+32*high+curtain*(147-148*violet);
      aurora[p+2] = 47*ground+113*low+65*high+curtain*(77+78*violet);
      dusk[p+3] = night[p+3] = aurora[p+3] = 255;
    }
  }
  return [dusk,night,aurora].map(pixels => {
    const map = new THREE.DataTexture(new Uint8Array(pixels.buffer),w,h);
    map.mapping = THREE.EquirectangularReflectionMapping;
    map.colorSpace = THREE.SRGBColorSpace;
    map.minFilter = map.magFilter = THREE.LinearFilter;
    map.wrapS = THREE.RepeatWrapping;
    map.needsUpdate = true;
    return map;
  });
}

/** 生成一张经纬图供主镜、后视镜和车漆反射共用。只在启动时生成一次。 */
export function makeDaylight(): THREE.DataTexture {
  const width = 1024, height = 512;
  const pixels = new Uint8Array(width * height * 4);
  const rng = new SeededRandom(681);
  const lattice = Float32Array.from({ length: 256 * 256 }, () => rng.range(0, 1));
  const at = (x: number, y: number) => lattice[((y & 255) << 8) + (x & 255)]!;
  const { lerp, smoothstep } = THREE.MathUtils;
  const noise = (x: number, y: number) => {
    const i = Math.floor(x), j = Math.floor(y);
    const u = smoothstep(x - i, 0, 1), v = smoothstep(y - j, 0, 1);
    return lerp(lerp(at(i,j), at(i+1,j), u), lerp(at(i,j+1), at(i+1,j+1), u), v);
  };
  const dx = new Float32Array(width), dz = new Float32Array(width);
  for (let x = 0; x < width; x++) {
    const phi = (x + 0.5) * 2 * Math.PI / width - Math.PI;
    dx[x] = Math.cos(phi);
    dz[x] = Math.sin(phi);
  }
  for (let y = 0; y < height; y++) {
    const angle = ((y + 0.5) / height - 0.5) * Math.PI;
    const h = Math.sin(angle), r = Math.cos(angle);
    const sky = Math.pow(Math.max(0, h), 0.62);
    const haze = smoothstep(h, -0.1, -0.008);
    const cloudBand = smoothstep(h, 0.07, 0.26) * (1 - smoothstep(h, 0.48, 0.94));
    for (let x = 0; x < width; x++) {
      const nx = dx[x]! * r, nz = dz[x]! * r;
      const p = (y * width + x) * 4;
      let red = lerp(78,188,haze) - 133 * sky;
      let green = lerp(84,209,haze) - 90 * sky;
      let blue = lerp(91,220,haze) - 40 * sky;
      if (cloudBand > 0) {
        // 将多尺度噪声投影到水平云层，远处的云自然向地平线压缩。
        const u = 1.7 * nx / h, v = 2.4 * nz / h;
        const c = 0.52 * noise(u,v) + 0.27 * noise(2*u,2*v) +
          0.14 * noise(4*u,4*v) + 0.07 * noise(8*u,8*v);
        const cloud = cloudBand * smoothstep(c, 0.45, 0.77) * 0.67;
        red = lerp(red, 242, cloud);
        green = lerp(green, 247, cloud);
        blue = lerp(blue, 250, cloud);
      }
      pixels[p] = red;
      pixels[p+1] = green;
      pixels[p+2] = blue;
      pixels[p+3] = 255;
    }
  }
  const map = new THREE.DataTexture(pixels, width, height);
  map.mapping = THREE.EquirectangularReflectionMapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}
