import * as THREE from 'three';
import { SeededRandom } from '../../core/rng/SeededRandom';
import type { RoadLight } from './Landscape';
import { palettes, sceneryBlend } from './ScenicRoute';
import { StaticBatch } from './StaticBatch';

// 三层连绵低多边形群山：每层具有独立山脊轮廓、分水岭折面与谷口透光。
// 注意绕序使面法线始终指向圆心（玩家视角），开启 FrontSide + depthWrite 消除重叠穿透。
function ridge(layer: number) {
  const rng = new SeededRandom(4132 + layer * 97);
  const vertices: number[] = [];
  const count = 96 - layer * 14;
  const rings = Array.from({ length: count }, (_, i) => {
    const a = (Math.PI * 2 * i) / count;
    const sinA = Math.sin(a);
    const cosA = Math.cos(a);
    // 顺着公路正前方留出一条渐收的峡谷豁口，让落日和远方天光涌进来。
    const forward = Math.max(0, cosA);
    const valley = THREE.MathUtils.smoothstep(Math.abs(sinA), 0.04 + layer * 0.025, 0.44 - layer * 0.07);
    const corridor = 1 - forward * (1 - valley) * (0.76 - layer * 0.14);
    // 多频复合山脉高度：错落主峰群、优雅鞍部与连绵山脊，避免孤立大三角
    const macro = 0.42 + 0.19 * Math.sin(6 * a + layer * 2.1) + 0.14 * Math.cos(11 * a - layer * 1.3);
    const peak = Math.pow(Math.max(0, 0.5 + 0.5 * Math.sin(15 * a + layer * 2.7 + rng.range(-0.22, 0.22))), 1.85) * 0.30;
    const h = Math.max(0.08, (macro + peak + rng.range(-0.07, 0.10)) * (1.04 - layer * 0.20) * corridor);
    const pt = (r: number, y: number, shift: number): [number, number, number] => [
      Math.sin(a + shift) * r,
      y,
      -Math.cos(a + shift) * r,
    ];
    return [
      pt(0.76, -0.14, 0),
      pt(0.84 + rng.range(-0.03, 0.03), h * rng.range(0.24, 0.42), rng.range(-0.028, 0.028)),
      pt(0.92 + rng.range(-0.025, 0.025), h * rng.range(0.58, 0.78), rng.range(-0.032, 0.032)),
      pt(1.0, h, rng.range(-0.018, 0.018)),
    ];
  });
  rings.forEach((left, i) => {
    const right = rings[(i + 1) % count]!;
    for (let j = 0; j < 3; j++) {
      // 交替对角线切分，且保持从原点向外观测的逆时针正面绕序（法线朝向相机）。
      if ((i + j) % 2 === 0) {
        vertices.push(...left[j]!, ...right[j]!, ...left[j + 1]!);
        vertices.push(...right[j]!, ...right[j + 1]!, ...left[j + 1]!);
      } else {
        vertices.push(...left[j]!, ...right[j + 1]!, ...left[j + 1]!);
        vertices.push(...left[j]!, ...right[j]!, ...right[j + 1]!);
      }
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  return geometry;
}

// 平底蓬松多面体团块云 + 多瓣舒展平底层云（使用精简二十面体，纯正 Low Poly 棱面且面数直降 4 倍！）。
function makeFlatBottomPuff(): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1, 0);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const ny = y < -0.16 ? -0.16 + (y + 0.16) * 0.24 : y * 0.94;
    pos.setXYZ(i, x, ny, z);
  }
  geo.computeVertexNormals();
  return geo;
}

function cloudBank() {
  const rng = new SeededRandom(919);
  const parts = new StaticBatch();
  const puff = makeFlatBottomPuff();
  // 中高空蓬松主云团（复刻 overview.webp 棱面分明的经典低多边形积云）
  for (let i = 0; i < 20; i++) {
    const a = (i * Math.PI * 2) / 20 + rng.range(-0.075, 0.075);
    const y = rng.range(0.19, 0.43);
    const baseSize = rng.range(0.034, 0.064);
    const lobes = 5;
    for (let j = 0; j < lobes; j++) {
      const t = (j / (lobes - 1)) * 2 - 1;
      const b = a + t * baseSize * 1.85;
      const arch = Math.sqrt(Math.max(0.20, 1 - t * t * 0.82));
      const r = baseSize * arch * rng.range(0.88, 1.12);
      const lift = (1 - t * t) * r * 0.38;
      const radial = 1.0 - Math.abs(t) * 0.015;
      parts.add(
        puff,
        0xffffff,
        Math.sin(b) * radial,
        y + lift,
        -Math.cos(b) * radial,
        r * 1.34,
        r * 0.72,
        r * 0.88,
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0.05, -b + j * 0.4, rng.range(-0.06, 0.06))),
      );
    }
  }
  // 靠近天际线的修长柔和多瓣层云
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI * 2) / 12 + rng.range(-0.09, 0.09);
    const y = rng.range(0.125, 0.24);
    const size = rng.range(0.022, 0.040);
    for (let j = -2; j <= 2; j++) {
      const b = a + j * size * 1.85;
      const r = size * (1 - Math.abs(j) * 0.20) * rng.range(0.88, 1.12);
      parts.add(
        puff,
        0xffffff,
        Math.sin(b) * 1.015,
        y + (j === 0 ? r * 0.22 : (1 - Math.abs(j) * 0.4) * r * 0.08),
        -Math.cos(b) * 1.015,
        r * 1.72,
        r * 0.46,
        r * 0.78,
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0.02, -b + j * 0.35, 0)),
      );
    }
  }
  puff.dispose();
  return parts.geometry();
}

export class Backdrop {
  readonly root = new THREE.Group();
  private readonly height = { value: 0.28 };
  private readonly rock = { value: new THREE.Color() };
  private readonly rockFar = { value: new THREE.Color() };
  private readonly haze = { value: new THREE.Color() };
  private readonly sunDir = { value: new THREE.Vector3(0.22, 0.15, -1).normalize() };
  private readonly sunGlow = { value: new THREE.Color(0xff9248) };
  private readonly cloudLit = { value: new THREE.Color(0xffece0) };
  private readonly cloudShadow = { value: new THREE.Color(0x8b7ea8) };
  private readonly cloudRim = { value: new THREE.Color(0xff9d5c) };
  private readonly snow = { value: 0 };
  private readonly mesa = { value: 0 };
  private readonly openRight = { value: 0 };
  private readonly openLeft = { value: 0 };
  private readonly distance = { value: 0 };
  private readonly heading = { value: 0 };
  private readonly pitch = { value: 0 };
  private readonly layers: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[] = [];

  constructor(light: RoadLight) {
    this.root.name = 'HorizonBackdrop';
    for (let i = -1; i < 3; i++) {
      const cloud = i < 0;
      const material = new THREE.ShaderMaterial({
        side: THREE.FrontSide,
        depthWrite: true,
        depthTest: true,
        toneMapped: false,
        uniforms: {
          height: this.height,
          rock: this.rock,
          rockFar: this.rockFar,
          haze: this.haze,
          sunDir: this.sunDir,
          sunGlow: this.sunGlow,
          cloudLit: this.cloudLit,
          cloudShadow: this.cloudShadow,
          cloudRim: this.cloudRim,
          snow: this.snow,
          mesa: this.mesa,
          openRight: this.openRight,
          openLeft: this.openLeft,
          dusk: light.dusk,
          night: light.night,
          clock: light.time,
          travel: this.distance,
          heading: this.heading,
          pitch: this.pitch,
          layer: { value: i },
        },
        vertexShader: `
          uniform float height, clock, travel, layer, mesa, openRight, openLeft, heading, pitch;
          varying vec3 local;
          varying float vPeakRatio;
          void main() {
            local = position;
            float a = (layer < 0. ? clock * .0028 : sin(travel * .00024 + layer * 1.4) * .09) - heading;
            local.xz = mat2(cos(a), sin(a), -sin(a), cos(a)) * local.xz;
            vPeakRatio = 0.;
            if (layer >= 0.) {
              float yRaw = local.y;
              // 沙漠平顶方山削顶，呈现经典 Mesa 远景剪影
              if (yRaw > 0. && mesa > .001) {
                float flatTop = min(yRaw, .34) + max(0., yRaw - .34) * .18;
                yRaw = mix(yRaw, flatTop, mesa);
              }
              // 海岸与海湾开阔：右侧或左侧远山温柔降伏，让海平线与远岛舒展开来
              float rightMask = smoothstep(-.05, .42, local.x) * smoothstep(.2, -.85, local.z);
              float leftMask = smoothstep(.05, -.42, local.x) * smoothstep(.2, -.85, local.z);
              float scaleY = 1. - openRight * rightMask * (.76 - layer * .08) - openLeft * leftMask * .62;
              if (yRaw > 0.) {
                vPeakRatio = clamp(yRaw / .62, 0., 1.);
                local.y = yRaw * height * max(.14, scaleY);
              }
            }
            vec3 shifted = local;
            shifted.y -= pitch;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(shifted, 1.);
          }`,
        fragmentShader: `
          varying vec3 local;
          varying float vPeakRatio;
          uniform vec3 rock, rockFar, haze, sunDir, sunGlow, cloudLit, cloudShadow, cloudRim;
          uniform float dusk, night, layer, snow, height;
          void main() {
            vec3 n = normalize(cross(dFdx(local), dFdy(local)));
            // 相机在原点看外表面，确保刻面法线面向内侧/光侧保持稳定。
            vec3 sDir = normalize(sunDir);
            vec3 lightVec = normalize(vec3(sDir.x * 1.15 + .35, max(.38, sDir.y + .34), -sDir.z * .55));
            vec3 color;
            if (layer < 0.) {
              float ndl = dot(n, lightVec) * .5 + .5;
              float up = clamp(n.y * .5 + .5, 0., 1.);
              // 柔和且棱面分明的 Low Poly 云朵明暗
              float lit = clamp(ndl * .62 + up * .46, 0., 1.);
              color = mix(cloudShadow, cloudLit, smoothstep(.18, .88, lit));
              // 云底承接落日暖霞反光
              float belly = clamp(-n.y, 0., 1.) * (.45 + .55 * clamp(dot(normalize(local), sDir) * .5 + .5, 0., 1.));
              color = mix(color, cloudRim, belly * .52);
              // 靠近地平线处柔和溶入大气薄雾
              float lowFade = 1. - smoothstep(.07, .24, local.y);
              color = mix(color, haze, lowFade * .42);
              color = mix(color, vec3(.08, .12, .22), night * .88);
            } else {
              float lit = max(0., dot(n, lightVec));
              float rimSun = pow(max(0., dot(normalize(local), sDir)), 5.);
              vec3 baseRock = mix(rockFar, rock, layer * .5);
              // 雪山：根据海拔高度 + 顶面坡度清晰划分冰白雪盖与深蓝岩壁
              float ice = snow * smoothstep(.30, .56, vPeakRatio + n.y * .26);
              vec3 snowTint = mix(vec3(.76, .87, .99), vec3(1., .90, .76), clamp(lit * .75 + rimSun * .45 + dusk * .35, 0., 1.));
              vec3 face = mix(baseRock, snowTint, ice);
              // 面间明暗反差：保留阴影冷色饱和度，向阳面镀上暖阳高光（不过曝洗白）
              vec3 litFace = face * (.56 + lit * .68) + sunGlow * (lit * .20 + rimSun * .12 * (1. - layer * .25));
              // 日照金山：雪山最高峰迎光面染上温暖琥珀金边
              litFace += vec3(.28, .13, .04) * snow * smoothstep(.42, .85, vPeakRatio) * max(0., lit - .18) * (1. - night);
              litFace = min(litFace, vec3(1.04, .98, .94));
              litFace = mix(litFace, litFace * vec3(.18, .26, .42), night * .86);
              // 清晰三层空气透视 + 山谷底部薄雾
              float layerMist = (.54 - layer * .19);
              float footMist = (1. - smoothstep(-.01, .10 * max(.5, height * 2.2), local.y)) * .56;
              float mist = clamp(layerMist + footMist * (1. - layerMist * .45), 0., .88);
              vec3 skyTint = mix(haze, vec3(.72, .82, .96), snow * .24 * (1. - dusk) * (1. - night));
              color = mix(litFace, skyTint, mist);
            }
            gl_FragColor = vec4(color, 1.);
            #include <colorspace_fragment>
          }`,
      });
      const mesh = new THREE.Mesh(cloud ? cloudBank() : ridge(i), material);
      mesh.name = cloud ? 'CloudBank' : 'Ridge' + i;
      mesh.renderOrder = cloud ? 101 : 102 + i;
      mesh.frustumCulled = false;
      mesh.layers.set(i > 0 ? 3 : 0);
      mesh.onBeforeRender = (_renderer, _scene, camera) => {
        const far = (camera as THREE.PerspectiveCamera).far;
        const scale = far * (cloud ? 0.92 : 0.87 - i * 0.045);
        mesh.matrixWorld.makeScale(scale, scale, scale).copyPosition(camera.matrixWorld);
      };
      this.layers.push(mesh);
      this.root.add(mesh);
    }
  }

  setLowDetail(low: boolean): void {
    for (let i = 0; i < this.layers.length; i++) this.layers[i]!.visible = !low || i === 1;
  }

  setVisible(visible: boolean): void { this.root.visible = visible; }

  update(s: number, fog: THREE.Color, sunDirection: THREE.Vector3, sunGlowColor: THREE.Color, heading = 0, pitch = 0): void {
    const { from, to, t } = sceneryBlend(s);
    const a = palettes[from], b = palettes[to];
    this.height.value = THREE.MathUtils.lerp(a.height, b.height, t);
    this.rock.value.setHex(a.ridge).lerp(tmpColor.setHex(b.ridge), t);
    this.rockFar.value.setHex(a.ridgeFar).lerp(tmpColor.setHex(b.ridgeFar), t);
    this.cloudLit.value.setHex(a.cloudLit).lerp(tmpColor.setHex(b.cloudLit), t);
    this.cloudShadow.value.setHex(a.cloudShadow).lerp(tmpColor.setHex(b.cloudShadow), t);
    this.cloudRim.value.setHex(a.cloudRim).lerp(tmpColor.setHex(b.cloudRim), t);
    this.snow.value = THREE.MathUtils.lerp(a.snow, b.snow, t);
    this.mesa.value = THREE.MathUtils.lerp(a.mesa, b.mesa, t);
    this.openRight.value = THREE.MathUtils.lerp(a.openRight, b.openRight, t);
    this.openLeft.value = THREE.MathUtils.lerp(a.openLeft, b.openLeft, t);
    this.haze.value.copy(fog);
    this.sunDir.value.copy(sunDirection).normalize();
    this.sunGlow.value.copy(sunGlowColor);
    this.distance.value = s;
    this.heading.value = heading;
    this.pitch.value = pitch;
  }

  dispose(): void {
    for (const layer of this.layers) {
      layer.geometry.dispose();
      layer.material.dispose();
    }
  }
}
const tmpColor = new THREE.Color();

