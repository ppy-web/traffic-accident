import * as THREE from 'three';
import { SeededRandom } from '../../../core/rng/SeededRandom';
import { Coachwork, badge, clearcoatFinish, finish, v } from './Coachwork';
import { paintLayers } from './VehicleMaterials';

const sides = [-1, 1];
const rubber = finish(0x171c23, .16, .56);
const steel = clearcoatFinish(0xacb6ba, .78, .26, .38, .15);
const trim = finish(0x323c46, .46, .45);
const amber = finish(0xff8b18, .27, .26);
const lens = finish(0xc52d26, .28, .27);
const headlight = finish(0xe5f5ff, .16, .23, 'Led');
headlight.emissive.setHex(0xe5f5ff);
headlight.emissiveIntensity = 0;

function lamps() {
  const tail = finish(0xb51520, .1, .21, 'Tail');
  const backup = finish(0xc6daef, .35, .22, 'Backup');
  tail.emissive.setHex(0xff1429);
  backup.emissive.setHex(0xe6faff);
  backup.emissiveIntensity = 0;
  tail.toneMapped = false;
  return { tail, backup };
}

function glazing() {
  const glass = finish(0x182b39, 0, .085, 'Glass');
  glass.transparent = true;
  glass.opacity = .65;
  glass.depthWrite = false;
  glass.forceSinglePass = true;
  return glass;
}

// 与长安 Lumin（糯玉米）物理挂点等比例的三门备用车身，在首帧和 GLB 加载失败时使用。
export function luminBody(reduced: boolean) {
  const b = new Coachwork(reduced);
  const paint = new THREE.MeshPhysicalMaterial({name:'Coachwork', color:0xa7d7b8, ...paintLayers.lumin});
  const whiteLid = clearcoatFinish(0xf4f7fa,.06,.24,.88,.12,'Accent');
  const glass = glazing();
  const { tail, backup } = lamps();
  // 圆润宽体下车身与同色悬浮车顶
  b.box(paint,v(0,.59,0),v(1.68,.72,3.22),.16);
  b.box(paint,v(0,1.515,.49),v(1.28,.075,1.76),.035);
  b.box(glass,v(0,1.22,-.65),v(1.36,.03,.66),.012,new THREE.Euler(.68,0,0));
  b.box(glass,v(0,1.22,1.46),v(1.26,.03,.58),.010,new THREE.Euler(-.22,0,0));
  b.box(rubber,v(0,.31,-1.615),v(.90,.14,.04),.02);
  for (const s of sides) {
    // 黑色环绕 A/B/C 柱与侧窗
    b.box(glass,v(s*.72,1.22,.46),v(.025,.54,1.62),.01,new THREE.Euler(0,0,s*.15));
    b.box(rubber,v(s*.72,1.22,-.62),v(.08,.68,.12),.02,new THREE.Euler(.68,0,0));
    b.box(rubber,v(s*.72,1.22,.58),v(.06,.54,.12),.02);
    b.box(rubber,v(s*.70,1.22,1.32),v(.10,.56,.32),.02,new THREE.Euler(-.22,0,0));
    b.box(paint,v(s*.94,1.03,-.48),v(.19,.13,.09),.045);
    // 标志性圆形前大灯、尾灯与白色上眼皮
    b.box(rubber,v(s*.555,.762,-1.61),v(.24,.24,.03),.11);
    b.box(headlight,v(s*.555,.752,-1.62),v(.18,.18,.02),.085);
    b.box(whiteLid,v(s*.555,.83,-1.625),v(.19,.075,.02),.03);
    b.box(tail,v(s*.555,.785,1.61),v(.22,.22,.03),.10);
    b.box(whiteLid,v(s*.555,.845,1.62),v(.17,.065,.02),.025);
  }
  b.box(backup,v(.495,.268,1.615),v(.082,.028,.014),.008);
  return b;
}

function lettering(b: Coachwork, words: string, size: number, x: number, y: number, z: number, side = 0,
  color = '#fff3cd', bg = '') {
  const plane = new THREE.PlaneGeometry(size, size * .24);
  plane.rotateY(side * Math.PI / 2);
  b.add(badge(words, color, { background: bg, width: 640, height: 155, weight: 900, fontSize: 112 }),
    plane.translate(x,y,z));
}

let twillMap: THREE.DataTexture | undefined;
let enamelMap: THREE.CanvasTexture | undefined;

/** 共用纹理，不把擦痕和斜纹拆成额外几何。简模 NPC 沿用顶点色合批。 */
export function truckTwill(): THREE.DataTexture {
  if (twillMap) return twillMap;
  const size = 256, pixels = new Uint8Array(size*size*4);
  const rng = new SeededRandom(8731);
  const turn = 2*Math.PI/size;
  for (let y=0;y<size;y++) {
    const v = y*turn;
    const slack = 1.4*Math.sin(2*v)+.39*Math.cos(5*v);
    for (let x=0;x<size;x++) {
      const u = x*turn;
      const fold = Math.sin(6*u+slack)+.53*Math.sin(11*u-3*v+slack);
      const thread = (x+y)%4<2 ? (x%2)*2-1 : (y%2)*2-1;
      const grain = 191+24*fold+17*thread+13*Math.sin(32*(u+v))+rng.range(-6,6);
      const p = 4*(y*size+x);
      pixels[p] = pixels[p+1] = pixels[p+2] = Math.min(255,grain);
      pixels[p+3] = 255;
    }
  }
  const twill = new THREE.DataTexture(pixels,size,size);
  twill.wrapS = twill.wrapT = THREE.RepeatWrapping;
  twill.repeat.set(2,1);
  twill.magFilter = THREE.LinearFilter;
  twill.minFilter = THREE.LinearMipmapLinearFilter;
  twill.generateMipmaps = true;
  twill.needsUpdate = true;
  return twillMap = twill;
}

function truckEnamel(): THREE.CanvasTexture {
  if (enamelMap) return enamelMap;
  const rng = new SeededRandom(8731);
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const g = canvas.getContext('2d')!;
  const coat = g.createLinearGradient(0,0,0,256);
  coat.addColorStop(0,'#ccbfac');
  coat.addColorStop(.13,'#fffdf8');
  coat.addColorStop(.78,'#f3efe9');
  coat.addColorStop(1,'#bda787');
  g.fillStyle = coat;
  g.fillRect(0,0,512,256);
  for (let i=0;i<570;i++) {
    const x = rng.range(0,512),y = rng.next()**2*256;
    g.fillStyle = i%4 ? '#52443c38' : '#fffef2a6';
    g.fillRect(x,i%2 ? y : 256-y,rng.range(.5,9),rng.range(.3,1.6));
    if (i%6===0) {
      g.fillStyle = '#63462712';
      g.fillRect(x,y,rng.range(.4,2.2),rng.range(8,86));
    }
  }
  const enamel = new THREE.CanvasTexture(canvas);
  enamel.userData.shared = true;
  enamel.colorSpace = THREE.SRGBColorSpace;
  return enamelMap = enamel;
}

/** HOWO 的车流和加载降级版，保留三层格栅、橙色加强筋翻斗和尾门警示牌。 */
export function dumpTruck(reduced: boolean, npc = false) {
  const b = new Coachwork(reduced, npc ? 0.45 : undefined);
  const orange = new THREE.MeshPhysicalMaterial({
    name:'Coachwork', color:0xf46721, side:THREE.DoubleSide, ...paintLayers['heavy-truck'],
  });
  const bed = orange.clone();
  const yellow = finish(0xffb922, .12, .29);
  const canvas = finish(0x21655a, .02, .91);
  if (!npc) {
    canvas.map = canvas.bumpMap = truckTwill();
    canvas.bumpScale = .0016;
    bed.map = truckEnamel();
  }
  const glass = glazing();
  const { tail, backup } = lamps();
  b.box(trim, v(0,.845,0), v(1.428,.57,7.33), .067);
  b.box(orange, v(0,1.469,-2.611), v(2.341,.81,2.432), .145);
  b.box(orange, v(0,2.043,-1.533), v(2.228,1.92,.217), .064);
  b.box(orange, v(0,3.066,-2.542), v(2.338,.312,2.34), .098);
  b.box(glass, v(0,2.386,-3.73), v(2.144,1.083,.067), .026, new THREE.Euler(.115,0,0));
  b.box(rubber, v(0,2.956,-3.76), v(2.329,.114,.243), .032);
  b.box(trim, v(0,1.714,-2.69), v(2.107,.464,1.99), .081);
  b.box(orange, v(0,.71,-3.59), v(2.325,.675,.5), .083);
  b.box(rubber, v(0,1.265,-3.802), v(1.632,.75,.079), .037);
  for (let i = 0; i < 3; i++) b.box(orange, v(0,1.02+.22*i,-3.847), v(1.46+.16*i,.112,.042));
  b.box(steel, v(0,1.296,-3.873), v(.212,.212,.02), 0, new THREE.Euler(0,0,Math.PI/4));
  b.box(rubber, v(0,.65,-3.831), v(1,.219,.036));
  b.box(trim, v(0,1.234,1.22), v(2.35,.272,5.221), .04);
  b.box(bed, v(0,2.039,1.257), v(2.215,1.457,4.98), .054);
  b.box(yellow, v(0,2.36,3.748), v(1.9,.402,.014));
  b.box(canvas, v(0,2.774,1.22), v(2.296,.44,5.093), .202);
  for (let i = 0; i < 4; i++) b.box(rubber, v(0,2.997,-.672 + i*1.286), v(2.142,.027,.07), .01);
  b.box(orange, v(0,2.97,-1.31), v(2.32,.698,.086), .025);
  b.box(orange, v(0,3.311,-1.62), v(2.33,.104,1.04), .018);
  b.box(trim, v(0,.505,3.791), v(2.321,.187,.15), .031);
  b.box(steel, v(0,.503,3.869), v(2.219,.105,.012));
  for (let i = -5; i <= 5; i++) b.box(lens, v(i*.201,.503,3.882), v(.113,.108,.019));
  for (const side of sides) {
    const x = side * 1.108;
    b.box(glass, v(x,2.377,-2.664), v(.037,1.08,1.926), .018);
    b.box(orange, v(x,2.354,-3.713), v(.136,1.256,.138), .044, new THREE.Euler(.115,0,0));
    b.box(orange, v(x,2.387,-1.795), v(.126,1.162,.361), .048);
    b.box(orange, v(side*1.01,.914,-1.707), v(.322,.346,.35), .05);
    b.box(amber, v(x*.971,.81,-3.841), v(.089,.188,.08), .024);
    b.box(headlight, v(x*.783,.81,-3.842), v(.328,.188,.073), .028);
    b.box(headlight, v(x*.846,.553,-3.842), v(.177,.07,.073), .017);
    b.box(amber, v(x*.69,3.247,-3.109), v(.154,.084,.128), .034);
    b.box(trim, v(side*1.309,2.338,-3.576), v(.193,.531,.177), .063);
    b.box(steel, v(side*1.309,2.338,-3.491), v(.151,.503,.02), .009);
    b.tube(trim, [v(x,2.84,-3.577), v(side*1.308,2.701,-3.577), v(side*1.31,2.46,-3.577)], .03);
    b.box(steel, v(x*.917,.802,-.471), v(.316,.553,1.328), .107);
    for (const h of [.53,.864]) b.box(lens, v(x,h,.155), v(.075,.089,2.39));
    b.box(trim, v(x*.911,1.072,2.675), v(.432,.072,2.23));
    b.box(rubber, v(x*.89,.69,3.734), v(.39,.89,.039));
    for (let i = 0; i < 8; i++) {
      const z = -1.189 + i * .692;
      b.box(orange, v(1.15*side,2.049,z), v(.088,1.349,.089), .021);
      b.box(i%2 ? steel : lens, v(1.18*side,1.414,z), v(.033,.106,.684));
    }
    for (const y of [1.414,2.041,2.689]) b.box(orange, v(x, y, 1.251), v(.134,.124,5.122), .026);
    b.box(trim, v(x*.779,.914,3.765), v(.577,.254,.117), .036);
    b.box(tail, v(x*.785,.927,3.834), v(.293,.172,.04), .013);
    b.box(amber, v(x*.976,.927,3.834), v(.121,.172,.04), .013);
    b.box(backup, v(x*.592,.927,3.834), v(.111,.172,.04), .013);
    b.box(orange, v(x*.979,2.011,3.776), v(.112,1.378,.118), .02);
    b.box(steel, v(x*.786,1.357,3.823), v(.132,.392,.057), .013);
    for (let i = 0; i < 3; i++) {
      b.box(trim, v(side*(.412+i*.273),1.704,3.787), v(.115,.422,.033), .005, new THREE.Euler(0,0,side*.66));
    }
  }
  for (const y of [1.364,2.052,2.681]) b.box(orange, v(0,y,3.773), v(2.316,.123,.13), .019);
  if (npc) {
    const plate = finish(0xffba27, .15, .4);
    b.box(plate, v(0, .874, 3.782), v(.52, .14, .018));
    b.box(plate, v(0, .66, -3.845), v(.52, .14, .018));
  } else {
    lettering(b, '保 持 车 距', 1.728, 0, 2.361, 3.762, 0, '#291a12');
    lettering(b, '沪B·H165', .524, 0, .874, 3.78, 0, '#15171a', '#ffba27');
  }
  b.box(trim, v(0,.874,3.754), v(.618,.192,.044), .02);
  return b;
}
