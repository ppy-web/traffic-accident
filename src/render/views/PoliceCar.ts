import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

let livery: THREE.CanvasTexture | undefined;

/** 同一张涂装图分别投射到两侧车门、车尾和引擎盖，沿用原模型的漆面和车损着色。 */
function policeLivery(): THREE.CanvasTexture {
  if (livery) return livery;
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;
  const white = '#f3f7ff', blue = '#08438c', gold = '#ffcf5c';
  ctx.fillStyle = white;
  ctx.fillRect(0, 0, 2048, 1024);
  ctx.textAlign = 'center';
  const text = (color: string, caption: string, size: number, x: number, y: number) => {
    ctx.fillStyle = color;
    ctx.font = '900 ' + size + 'px "Microsoft YaHei",sans-serif';
    ctx.fillText(caption, x, y);
  };
  const stripe = (color: string, x: number, y: number, w: number, h: number) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };
  stripe(blue, 0, 304, 2048, 208);
  stripe(blue, 0, 288, 2048, 8);
  stripe(gold, 0, 385, 2048, 6);
  for (let i = 0; i < 6; i++) {
    stripe(white, 566 + i * 78, 306, 39, 38);
    stripe(white, 605 + i * 78, 344, 39, 38);
  }
  text('#081931', '警  察', 123, 864, 242);
  text(white, 'P O L I C E', 64, 1260, 369);
  ctx.fillStyle = blue;
  ctx.beginPath();
  ctx.moveTo(1155, 125);
  ctx.lineTo(1224, 99);
  ctx.lineTo(1293, 125);
  ctx.quadraticCurveTo(1293, 225, 1224, 259);
  ctx.quadraticCurveTo(1155, 225, 1155, 125);
  ctx.fill();
  ctx.strokeStyle = gold;
  ctx.lineWidth = 9;
  ctx.stroke();
  text(gold, '★', 78, 1224, 204);
  // 下半部左侧为后保险杠，右侧为前盖。
  stripe(blue, 0, 744, 1024, 280);
  stripe(blue, 0, 727, 1024, 9);
  text(white, 'P O L I C E', 59, 512, 820);
  for (const x of [132, 759]) {
    for (let i = 0; i < 3; i++) {
      stripe(white, x + i * 44, 766, 22, 22);
      stripe(white, x + 22 + i * 44, 788, 22, 22);
    }
  }
  text(blue, '警  察', 145, 1536, 790);
  text(blue, 'P O L I C E', 50, 1536, 875);
  livery = new THREE.CanvasTexture(canvas);
  livery.colorSpace = THREE.SRGBColorSpace;
  livery.anisotropy = 4;
  return livery;
}

export function bindPolicePaint(group: THREE.Object3D, groundOffset: number) {
  const surfaces: { mesh: THREE.Mesh; original: THREE.Material; police: THREE.Material }[] = [];
  group.updateWorldMatrix(true, true);
  const toGround = new THREE.Matrix4().makeTranslation(0, groundOffset, 0)
    .multiply(group.matrixWorld.clone().invert());
  group.traverse(mesh => {
    if (!(mesh instanceof THREE.Mesh) || mesh.material.name !== 'Coachwork') return;
    const original = mesh.material as THREE.MeshStandardMaterial;
    const police = original.clone();
    police.metalness = 0.31;
    police.roughness = 0.24;
    const projection = toGround.clone().multiply(mesh.matrixWorld);
    police.customProgramCacheKey = () => 'police-' + original.customProgramCacheKey();
    police.onBeforeCompile = (shader, renderer) => {
      original.onBeforeCompile(shader, renderer);
      shader.uniforms.patrolToBody = { value: projection };
      shader.uniforms.patrolDecal = { value: policeLivery() };
      shader.vertexShader = 'uniform mat4 patrolToBody; varying vec3 patrolPoint;\n' +
        shader.vertexShader.replace('#include <begin_vertex>', `
          #include <begin_vertex>
          patrolPoint = (patrolToBody * vec4(position, 1.)).xyz;
        `);
      shader.fragmentShader = 'uniform sampler2D patrolDecal; varying vec3 patrolPoint;\n' +
        shader.fragmentShader.replace('#include <color_fragment>', `
          #include <color_fragment>
          vec3 q = patrolPoint;
          float h = clamp(q.y / 1.1, .01, .99) * .5;
          // 分别采样再拼接，避免两套 UV 在分界线突变，导致显卡取到模糊的最小 mip。
          vec2 flank = vec2(-q.z / 4.631, h);
          vec2 mirror = vec2(sign(q.x), 1.);
          vec3 sidePaint = textureGrad(patrolDecal, .5 + flank * mirror,
            dFdx(flank) * mirror, dFdy(flank) * mirror).rgb;
          float edge = smoothstep(.53, .78, abs(q.x));
          vec2 rearUV = vec2(.25 + q.x * .25, min(.49, h * (1. + .34*edge)));
          vec2 hoodUV = vec2(.75 - .25*q.x, clamp(.5 - (-q.z - 1.06) / 2.5, .01, .49));
          vec3 rearPaint = texture2D(patrolDecal, rearUV).rgb;
          vec3 hoodPaint = texture2D(patrolDecal, hoodUV).rgb;
          diffuseColor.rgb = mix(sidePaint, rearPaint, smoothstep(1.98, 2.06, q.z));
          if (q.z < -1.06 && abs(q.x) < .69 && q.y > .68) diffuseColor.rgb = hoodPaint;
        `);
    };
    surfaces.push({ mesh, original, police });
  });
  const apply = (active: boolean) => {
    for (const s of surfaces) s.mesh.material = active ? s.police : s.original;
  };
  return Object.assign(apply, { dispose() {
    apply(false);
    for (const s of surfaces) s.police.dispose();
  } });
}

/** 近处可见警灯支架和分段灯组，远处用两个小光晕保留识别度。 */
export class PoliceLights {
  readonly root = new THREE.Group();
  private readonly lamps: { lens: THREE.MeshBasicMaterial; glow: THREE.Sprite }[] = [];

  constructor() {
    this.root.name = 'PoliceLights';
    const base = new THREE.MeshStandardMaterial({ color: 0x19202b, metalness: 0.5, roughness: 0.35 });
    const beam = new THREE.Mesh(new RoundedBoxGeometry(1.16, .052, .255, 2, .024), base);
    this.root.add(beam);
    const halo = document.createElement('canvas');
    halo.width = halo.height = 96;
    const ctx = halo.getContext('2d')!;
    const gradient = ctx.createRadialGradient(48, 48, 0, 48, 48, 48);
    gradient.addColorStop(0, '#fff');
    gradient.addColorStop(.26, '#ffffff88');
    gradient.addColorStop(1, '#ffffff00');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 96, 96);
    const map = new THREE.CanvasTexture(halo);
    for (const side of [-1, 1]) {
      const foot = new THREE.Mesh(new THREE.BoxGeometry(.117, .11, .22), base);
      foot.position.set(side * .455, -.059, 0);
      const lens = new THREE.MeshBasicMaterial({ color: side < 0 ? 0xff1030 : 0x1362ff, toneMapped: false });
      const lamp = new THREE.Mesh(new RoundedBoxGeometry(.48, .098, .235, 3, .043), lens);
      lamp.position.set(side * .322, .063, 0);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map, color: lens.color, depthWrite: false,
        blending: THREE.AdditiveBlending, toneMapped: false }));
      glow.position.copy(lamp.position);
      glow.position.y += .055;
      this.lamps.push({ lens, glow });
      this.root.add(foot, lamp, glow);
    }
    const center = new THREE.Mesh(new THREE.BoxGeometry(.155, .077, .218),
      new THREE.MeshStandardMaterial({ color: 0xc3d3df, metalness: .35 }));
    center.position.y = .059;
    this.root.add(center);
  }

  update(time: number, reduced: boolean, distance = 0, active = true, fast = false): void {
    const size = Math.min(3.6, .95 + Math.max(0, distance - 12) * .02);
    const rate = fast ? 6.5 : 4;
    this.lamps.forEach(({ lens, glow }, i) => {
      if (!active) {
        lens.color.copy(glow.material.color).multiplyScalar(.38);
        glow.scale.set(size * .5, size * .36, 1);
        glow.material.opacity = .02;
        return;
      }
      const lit = reduced || Math.floor(time * rate) % 2 === i;
      lens.color.copy(glow.material.color).multiplyScalar(lit ? 2 : .35);
      glow.scale.set(size, size * .72, 1);
      glow.material.opacity = reduced ? .28 : lit ? .91 : .035;
    });
  }
}
