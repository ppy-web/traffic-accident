import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { doorDuration } from './GarageDoor';

const ease = THREE.MathUtils.smoothstep;
export const arrivalTime = 1.55;
export const departureTime = 3.35;

/** 秒。路面混合阶段始终使用全屏视口，镜头到位后才缩回展台。 */
export function garageMotion(time: number, leaving: boolean) {
  const travel = leaving ? THREE.MathUtils.clamp((time-1.63)/(departureTime-1.63),0,1)
    : 1 - THREE.MathUtils.clamp(time/arrivalTime,0,1);
  return {
    road: leaving ? ease(time,2.68,departureTime) : 1-ease(time,0,.59),
    chase: leaving ? ease(time,1.15,2.68) : 1-ease(time,.59,arrivalTime),
    expand: leaving ? ease(time,0,.55) : 1-ease(time,.72,arrivalTime),
    shutter: leaving ? ease(time,.46,1.95) : 1-ease(time,.15,1.32),
    z: -5.85*travel*travel,
    seated: leaving ? time >= doorDuration : time < arrivalTime,
    finished: time >= (leaving ? departureTime : arrivalTime),
  };
}

/** 卷帘开启和画面渐变共用当前公路帧，不回读像素，也不需要第二个 WebGL 上下文。 */
export class GarageBlend {
  private texture?: THREE.FramebufferTexture;
  private readonly size = new THREE.Vector2();
  private readonly material = new THREE.ShaderMaterial({
    depthTest:false, depthWrite:false, transparent:true,
    uniforms: { road:{value:null}, amount:{value:0} },
    vertexShader: `varying vec2 vUv;
      void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }`,
    fragmentShader: `uniform sampler2D road;
      uniform float amount;
      varying vec2 vUv;
      void main(){ gl_FragColor=vec4(texture2D(road,vUv).rgb,amount); }`,
  });
  private readonly quad = new FullScreenQuad(this.material);
  readonly opening = new THREE.ShaderMaterial({
    uniforms:{ road:this.material.uniforms.road!, resolution:{value:this.size}, chase:{value:0} },
    vertexShader: `varying vec2 vUv;
      void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `uniform sampler2D road;
      uniform vec2 resolution;
      uniform float chase;
      varying vec2 vUv;
      void main(){
        vec2 frame = gl_FragCoord.xy/resolution;
        vec2 windowUv = vec2(.5,.65)+(vUv-.5)*vec2(.36,.38);
        vec2 source = mix(windowUv,frame,smoothstep(.7,1.,chase));
        gl_FragColor = vec4(texture2D(road,source).rgb,1.);
      }`,
  });

  saveRoad(renderer: THREE.WebGLRenderer, chase: number): void {
    const { x, y } = renderer.getDrawingBufferSize(this.size);
    if (this.texture?.image.width !== x || this.texture.image.height !== y) {
      this.release();
      this.texture = new THREE.FramebufferTexture(x,y);
      this.material.uniforms.road!.value = this.texture;
    }
    this.opening.uniforms.chase!.value = chase;
    renderer.copyFramebufferToTexture(this.texture);
  }

  mix(renderer: THREE.WebGLRenderer, amount: number): void {
    const clear = renderer.autoClear;
    renderer.autoClear = false;
    try {
      this.material.uniforms.amount!.value = amount;
      this.quad.render(renderer);
    } finally {
      renderer.autoClear = clear;
    }
  }

  release(): void {
    this.texture?.dispose();
    this.texture = undefined;
    this.material.uniforms.road!.value = null;
  }
}
