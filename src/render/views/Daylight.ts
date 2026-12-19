import * as THREE from 'three';
import { SeededRandom } from '../../core/rng/SeededRandom';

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
