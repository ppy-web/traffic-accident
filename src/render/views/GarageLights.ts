import * as THREE from 'three';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { StaticBatch } from './StaticBatch';

// 尺寸以 4.4 m 展车的车位为基准，膜面、面光源和地面反光共用尺寸。
export const canopy = { width:13.6, length:14.4, height:4.98 };

export function studioLights(scene:THREE.Scene) {
  RectAreaLightUniformsLib.init();
  const panel = new THREE.RectAreaLight(0xf5fbff,1.58,canopy.width,canopy.length);
  panel.name = 'Bay diffuser';
  panel.rotation.x = -Math.PI/2;
  const key = new THREE.DirectionalLight(0xfff1dd,1.94);
  key.position.set(-4.2,3.5,-2.7);
  const rim = new THREE.DirectionalLight(0xc7e4ff,2.27);
  rim.position.set(3.2,2.4,4.8);
  scene.environmentIntensity = .3;
  scene.add(panel,key,rim,new THREE.HemisphereLight(0xf2f8ff,0x958677,.89));
  return (scale:number) => {
    panel.position.y = canopy.height*scale;
    panel.width = canopy.width*scale;
    panel.height = canopy.length*scale;
  };
}

/** 半透软膜的大块亮面与外圈回光槽。顶上只留细分缝，深色边框和风口有实际厚度。 */
export function diffuser(ctx:CanvasRenderingContext2D):void {
  const {width:w,length:l} = canopy;
  const unit = ctx.canvas.width/18;
  ctx.translate(9*unit,9*unit);
  ctx.scale(unit,unit);
  ctx.fillStyle = '#172631';
  ctx.fillRect(-9,-9,18,18);
  function sheet(pad:number,fill:string|CanvasGradient) {
    const x = w/2+pad, z = l/2+pad, cut = .88+pad*.55;
    ctx.beginPath();
    ctx.moveTo(-x+cut,-z);
    for (const [u,v] of [[x-cut,-z],[x,-z+cut],[x,z-cut],[x-cut,z],[-x+cut,z],[-x,z-cut],[-x,-z+cut]] as const)
      ctx.lineTo(u,v);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }
  ctx.shadowColor = '#a8dfff';
  ctx.shadowBlur = unit*.69;
  sheet(.25,'#e2f7ff');
  ctx.shadowBlur = 0;
  sheet(.21,'#6b8897');
  sheet(.15,'#122232');
  sheet(.05,'#72919e');
  const sky = ctx.createRadialGradient(-1.5,-.6,.6,0,0,9.3);
  sky.addColorStop(0,'#fffefa');
  sky.addColorStop(.48,'#f1fbff');
  sky.addColorStop(.85,'#d2edfa');
  sky.addColorStop(1,'#aecedf');
  sheet(0,sky);
  ctx.clip();
  for (const s of [-1,1]) {
    const x = s*4.75;
    ctx.fillStyle = '#658393';
    ctx.fillRect(x-.058,-8,.116,16);
    ctx.fillStyle = '#273944';
    ctx.fillRect(x-.036,-8,.072,16);
    ctx.fillStyle = '#4991ad42';
    ctx.fillRect(-7,s*3.62,14,.038);
    ctx.fillStyle = '#ffffffcc';
    ctx.fillRect(-7,s*3.62+.038,14,.026);
  }
}

export function fittings(bay:THREE.Group):void {
  const metal = new StaticBatch(), lamps = new StaticBatch();
  const dark = 0x172531, steel = 0x405463, bright = 0xe6f9ff;
  const rubber = 0x161d22, amber = 0xf3b931;
  const wheel = new THREE.TorusGeometry(.278,.093,8,28);
  const axis = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),Math.PI/2);
  const stack = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1,0,0),Math.PI/2);
  const rail = new THREE.TorusGeometry(.181,.025,6,20);
  for (const s of [-1,1]) {
    // 天幕外沿的格栅，墙顶的线灯及立柱。所有模型均在最大环视半径之外。
    for (const [x,z] of [[s*7.91,0],[0,s*8.16]] as const) {
      const bar = (color:number,y:number,a:number,b:number) =>
        metal.box(color,x,y,z,x ? a : b,.076,x ? b : a);
      bar(dark,4.945,.52,12.5);
      for (let i=0;i<4;i++) metal.box(steel,x ? x-.18+i*.12 : 0,4.89,
        z ? z-.18+i*.12 : 0,x ? .038 : 12.45,.04,x ? 12.45 : .038);
    }
    for (const k of [-1,1]) {
      for (const [x,z] of [[s*4.25,k*8.63],[s*8.63,k*4.25]] as const) {
        metal.box(steel,x,2.5,z,.51,5,.51);
        const along = Math.abs(x)>8;
        lamps.box(bright,along ? x-s*.26 : x,2.67,along ? z : z-k*.26,
          along ? .024 : .057,3.24,along ? .057 : .024);
        metal.box(dark,x,.37,z,.57,.74,.57);
        metal.box(amber,x,.72,z,.576,.07,.576);
      }
    }
    metal.box(steel,0,4.56,s*8.72,8.18,.24,.28);
    lamps.box(bright,0,4.54,s*8.56,7.74,.069,.04);
    lamps.box(bright,s*8.65,4.41,0,.04,.087,7.54);
    // 两侧工作区有工具墙、吊柜、灯下工作台和拉手。抽屉朝向车位。
    const center = s*1.68;
    metal.box(dark,s*8.65,1.34,center,.52,2.68,3.94);
    metal.box(0x304552,s*8.45,.55,center,.74,1.09,3.85);
    metal.box(0x9aa9ab,s*8.44,1.12,center,.8,.068,4.05);
    for (let i=-1;i<=1;i++) {
      const z = center+i*1.28;
      metal.box(steel,s*8.34,2.48,z,.35,.55,1.25);
      metal.box(0x859ba8,s*8.15,2.28,z,.041,.04,.67);
      for (let n=0;n<5;n++) {
        metal.box(n===4 && i===0 ? amber : dark,s*8.06,.18+n*.19,z,.047,.17,1.25);
        metal.box(0x7b9099,s*8.025,.23+n*.19,z,.025,.027,.73);
      }
    }
    lamps.box(0xfff1da,s*8.28,2.18,center,.19,.04,3.78);
    for (let i=0;i<8;i++) {
      const z = center-.64+i*.18;
      metal.box(0x84939a,s*8.35,1.79,z,.04,.44-.026*i,.05);
      metal.box(i%3 ? 0xc7cdd2 : amber,s*8.34,1.99-.013*i,z,.04,.109,.109);
    }
    // 安全支架、立放备胎与气动工具卷盘。
    const rack = -s*2.29;
    for (const z of [rack-.96,rack+.96]) metal.box(steel,s*8.49,1.12,z,.69,2.24,.066);
    for (const y of [.18,1.12,2.07]) {
      metal.box(dark,s*8.48,y,rack,.78,.09,2.02);
      metal.box(amber,s*8.08,y,rack,.025,.05,1.97);
    }
    for (const y of [.59,1.53]) for (let i=-3;i<=3;i++)
      metal.add(wheel,rubber,s*8.49,y,rack+i*.258,1,1,1.32);
    for (let j=0;j<4;j++) metal.add(wheel,rubber,s*5.26,.127+j*.24,s*8.37,1,1,1.29,stack);
    metal.add(rail,amber,s*8.31,1.73,center+1.27,1.35,1.35,1.8,axis);
    metal.box(0xd89121,s*8.29,1.53,center+1.49,.039,.5,.039);
    // 门框靠外，保留卷帘完全开启时的净空。
    metal.box(dark,3.53*s,2.07,-8.84,.162,4.14,.24);
    lamps.box(0xffcf60,3.53*s,2.77,-8.705,.054,2.21,.028);
  }
  wheel.dispose();
  rail.dispose();
  bay.add(metal.mesh(new THREE.MeshStandardMaterial({vertexColors:true,metalness:.27,roughness:.52})),
    lamps.mesh(new THREE.MeshBasicMaterial({vertexColors:true,toneMapped:false})));
}
