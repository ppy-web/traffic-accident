import * as THREE from 'three';
import { SeededRandom } from '../../core/rng/SeededRandom';
import type { Damage } from '../../core/model';

/** 按车身坐标投影漆面磨痕，玻璃裂纹与浅凹陷。原始顶点及碰撞体保持不变。 */
export class BodyDamage {
  private readonly wear = new THREE.Vector4(0,0,0,0);
  private readonly marks = damageTexture(false);
  private readonly cracks = damageTexture(true);
  private readonly windshield = new THREE.Mesh(new THREE.PlaneGeometry(0.66,0.43),
    new THREE.MeshBasicMaterial({ transparent: true, map: this.cracks, depthWrite: false }));

  constructor(cockpit: THREE.Group) {
    this.windshield.position.set(-0.11,0.82,-0.83);
    this.windshield.rotation.x = 0.32;
    this.windshield.visible = false;
    cockpit.add(this.windshield);
  }

  bind(group: THREE.Group, root: THREE.Group): void {
    root.updateWorldMatrix(true,true);
    const inv = root.matrixWorld.clone().invert();
    group.traverse(node => {
      if (!(node instanceof THREE.Mesh) || !(node.material instanceof THREE.MeshStandardMaterial) ||
          /wheel|interior|rim|tire|brakepad|brakedisc/i.test(node.name)) return;
      // 车身密封条、灯壳等也必须同步变形，否则黑色内衬会穿出受损的漆面。
      if (!node.name && node.material.emissive.getHex() !== 0) return;
      const glass = node.name === 'BodyWindshield';
      const mat = node.material.clone();
      node.material = mat;
      const toCar = new THREE.Matrix4().multiplyMatrices(inv,node.matrixWorld);
      const fromCar = new THREE.Matrix3().setFromMatrix4(toCar).invert();
      mat.onBeforeCompile = shader => {
        shader.uniforms.wear = { value: this.wear };
        shader.uniforms.toCar = { value: toCar };
        shader.uniforms.fromCar = { value: fromCar };
        shader.uniforms.scars = { value: glass ? this.cracks : this.marks };
        shader.uniforms.isWindow = { value: Number(glass) };
        shader.vertexShader = `
          uniform vec4 wear;
          uniform mat4 toCar;
          uniform mat3 fromCar;
          varying vec3 bodyPoint;
        ` + shader.vertexShader.replace('#include <begin_vertex>', `
          #include <begin_vertex>
          bodyPoint = (toCar * vec4(position,1.)).xyz;
          vec3 p = bodyPoint;
          float endWear = p.z < 0. ? wear.x : wear.y;
          float sideWear = p.x < 0. ? wear.z : wear.w;
          float fold = 0.8 + 0.15 * sin(p.x * 24.) + 0.12 * cos(19. * p.z + 14. * p.y);
          vec3 dent = vec3(-sign(p.x) * sideWear * smoothstep(.52,.93,abs(p.x)) *
            (1. - smoothstep(.65,1.8,abs(p.z))) * .115, 0.,
            -sign(p.z) * endWear * smoothstep(1.32,2.25,abs(p.z)) * .22) * fold;
          transformed += fromCar * dent;
        `);
        shader.fragmentShader = `
          uniform vec4 wear;
          uniform sampler2D scars;
          uniform float isWindow;
          varying vec3 bodyPoint;
        ` + shader.fragmentShader.replace('#include <color_fragment>', `
          #include <color_fragment>
          vec3 p = bodyPoint;
          float endWear = p.z < 0. ? wear.x : wear.y;
          float sideWear = p.x < 0. ? wear.z : wear.w;
          float onEnd = smoothstep(1.18 - isWindow * .94,1.88 - isWindow * 1.1,abs(p.z)) * endWear;
          float onSide = smoothstep(.5,.86,abs(p.x)) * (1. - smoothstep(.9,1.7,abs(p.z))) * sideWear;
          float amount = max(onEnd,onSide);
          vec2 uvMark = vec2((onEnd > onSide ? p.x : p.z) * .46 + .46,p.y * 1.15 + .63);
          uvMark.y += isWindow * (.22 * abs(p.z) - .33);
          vec4 mark = texture2D(scars,uvMark);
          diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.032,.035,.04),amount * .34);
          diffuseColor.rgb = mix(diffuseColor.rgb,mark.rgb,mark.a * min(1.,amount * 2.));
          diffuseColor.a = max(diffuseColor.a, isWindow * mark.a * amount);
        `);
      };
    });
  }

  sync(damage: Damage): void {
    const scale = (v: number) => Math.min(1,Math.sqrt(v / 75));
    this.wear.set(scale(damage.front),scale(damage.rear),scale(damage.left),scale(damage.right));
    this.windshield.visible = damage.front >= 22;
    this.windshield.material.opacity = Math.min(0.8, damage.front / 90);
  }
}

function damageTexture(glass: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 384;
  const ctx = canvas.getContext('2d')!;
  const rng = new SeededRandom(31);
  for (let i = 0; !glass && i < 78; i++) {
    const x = rng.range(110,570);
    const y = rng.range(110,323);
    ctx.strokeStyle = i % 3 === 0 ? '#9eacae' : '#101618';
    ctx.lineWidth = rng.range(0.7,7);
    ctx.beginPath();
    ctx.moveTo(x,y);
    ctx.lineTo(x + rng.range(14,130),y + rng.range(-8,3));
    ctx.stroke();
  }
  for (let i = 0; glass && i < 26; i++) {
    const a = i / 26 * Math.PI * 2;
    ctx.strokeStyle = i % 3 ? '#eaf7fbbb' : '#0a1621aa';
    ctx.lineWidth = rng.range(0.8,2.6);
    ctx.beginPath();
    ctx.moveTo(335,130);
    const r = rng.range(56,145);
    for (let j = 1; j <= 6; j++) {
      const angle = a + rng.range(-0.11,0.11);
      ctx.lineTo(335 + Math.cos(angle) * r * j / 4,130 + Math.sin(angle) * r * j / 7);
    }
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
