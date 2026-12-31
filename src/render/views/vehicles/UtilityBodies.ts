import * as THREE from 'three';
import { SeededRandom } from '../../../core/rng/SeededRandom';
import { Coachwork, badge, clearcoatFinish, finish, v } from './Coachwork';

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
  const glass = clearcoatFinish(0x182b39, .35, .1, 1, .06, 'Glass');
  glass.transparent = true;
  glass.opacity = .65;
  glass.depthWrite = false;
  glass.forceSinglePass = true;
  return glass;
}

function lettering(b: Coachwork, words: string, size: number, x: number, y: number, z: number, side = 0,
  color = '#fff3cd', bg = '') {
  const plane = new THREE.PlaneGeometry(size, size * .24);
  plane.rotateY(side * Math.PI / 2);
  b.add(badge(words, color, { background: bg, width: 640, height: 155, weight: 900, fontSize: 112 }),
    plane.translate(x,y,z));
}

/** 双色短鼻面包车。车壳腰线以下给前后轮拱留空，轮心由 Rapier 的悬挂位置驱动。 */
export function minivan(reduced: boolean, npc = false) {
  const b = new Coachwork(reduced, npc ? 0.45 : undefined);
  const mint = clearcoatFinish(0x138c88, .36, .31, .89, .09, 'Coachwork');
  const cream = clearcoatFinish(0xffedc2, .24, .32, .78, .12, 'Coachwork');
  const glass = glazing();
  const { tail, backup } = lamps();
  b.box(rubber, v(0,.38,0), v(1.21,.21,4.12), .07);
  b.box(mint, v(0,.886,0), v(1.74,.46,4.37), .144);
  b.box(mint, v(0,.519,0), v(1.716,.43,2.01), .075);
  b.box(cream, v(0,1.115,.025), v(1.727,.12,4.295), .045);
  b.box(cream, v(0,1.925,.22), v(1.626,.165,3.78), .078);
  b.box(trim, v(0,1.048,.075), v(1.57,.294,3.846), .115);
  for (const z of [-1.96,1.96]) {
    b.box(mint, v(0,.51,z), v(1.7,.445,.445), .072);
    b.box(trim, v(0,.37,Math.sign(z)*2.13), v(1.745,.18,.175), .063);
    b.box(steel, v(0,.395,Math.sign(z)*2.213), v(1.52,.05,.018), .008);
  }
  b.box(glass, v(0,1.507,-1.784), v(1.526,.793,.043), .019, new THREE.Euler(.5,0,0));
  b.box(glass, v(0,1.51,2.087), v(1.47,.68,.047), .02, new THREE.Euler(-.046,0,0));
  b.box(rubber, v(0,.86,2.186), v(.58,.103,.041), .016);
  b.box(trim, v(0,.782,-2.179), v(1.12,.282,.039), .016);
  for (let i = 0; i < 3; i++) b.box(steel, v(0,.7+.081*i,-2.2), v(.94,.028,.016));
  for (const side of sides) {
    const x = side * .814;
    b.box(cream, v(x*.976,1.507,-1.78), v(.077,.86,.116), .027, new THREE.Euler(.5,0,0));
    for (const z of [-.73,.702,1.998]) b.box(cream, v(x,1.52,z), v(.093,.789,.14), .041);
    for (const [z, width] of [[-.055,1.31],[1.35,1.16]] as const) {
      b.box(glass, v(x*1.024,1.51,z), v(.03,.669,width), .014);
    }
    b.add(glass, new THREE.ShapeGeometry(new THREE.Shape([
      new THREE.Vector2(-1.925,1.17), new THREE.Vector2(-1.544,1.852),
      new THREE.Vector2(-.774,1.852), new THREE.Vector2(-.774,1.17),
    ])).rotateY(-Math.PI/2).translate(x,0,0));
    b.box(rubber, v(.774*side,1.493,2.084), v(.038,.724,.046), .013);
    b.box(mint, v(.735*side,.94,2.139), v(.215,.44,.099), .035);
    b.box(lens, v(.736*side,.754,2.18), v(.177,.622,.045), .019);
    b.box(tail, v(.736*side,.8,2.207), v(.155,.232,.024), .01);
    b.box(amber, v(.736*side,1.001,2.204), v(.151,.087,.025), .01);
    b.box(backup, v(.736*side,.606,2.206), v(.152,.091,.024), .01);
    b.box(headlight, v(.675*side,.795,-2.146), v(.29,.225,.119), .048);
    b.box(amber, v(.787*side,.62,-2.12), v(.112,.088,.072), .02);
    b.box(trim, v(.936*side,1.319,-1.726), v(.162,.221,.154), .046);
    b.box(steel, v(.936*side,1.319,-1.649), v(.138,.19,.021), .009);
    for (const z of [-.899,-.502]) b.box(steel, v(.876*side,1.003,z), v(.043,.051,.218), .011);
    for (const z of [-.725,.705]) b.box(trim, v(.864*side,.796,z), v(.01,.555,.011));
    for (const z of [-1.36,1.36]) {
      b.line(trim, 24, .02, t => v(.853*side,.326+.372*Math.sin(t*Math.PI),z+.368*Math.cos(t*Math.PI)));
    }
    b.box(steel, v(.876*side,.445,0), v(.036,.042,1.914));
    b.box(rubber, v(.593*side,2.045,.28), v(.056,.086,2.57), .018);
    if (!npc) lettering(b, '山 道 配 送', .971, .875*side, .884, .1, side);
  }
  for (const z of [-.842,1.314]) b.box(steel, v(0,2.104,z), v(1.49,.055,.09), .019);
  if (!npc) {
    // 透过后窗能看到捆扎好的货物，留出中央后视通道。
    const carton = finish(0xc5975b, .02, .82), tape = finish(0xe4c282, .01, .78);
    for (const side of sides) {
      const count = side < 0 ? 1 : 2;
      for (let i = 0; i < count; i++) {
        const x = side * .457, y = 1.197 + i * .231;
        b.box(carton, v(x,y,1.69), v(.52,.22,.63), .015);
        b.box(tape, v(x,y,1.69), v(.105,.224,.642), .005);
        b.box(trim, v(x+.143,y,2.009), v(.115,.023,.006));
      }
    }
  }
  b.box(tail, v(0,1.887,2.127), v(.484,.04,.023), .008);
  b.box(rubber, v(.14,1.291,2.13), v(.77,.025,.021), .009, new THREE.Euler(0,0,.14));
  if (npc) {
    const plate = finish(0x164391, .15, .4);
    b.box(plate, v(0, .651, 2.195), v(.46, .125, .018));
    b.box(plate, v(0, .52, -2.205), v(.46, .125, .018));
  } else {
    lettering(b, '山 道 配 送', .88, 0, 1.006, 2.193);
    lettering(b, '沪A·TF210', .48, 0, .651, 2.19, 0, '#ffffff', '#164391');
  }
  return b;
}

let truckMaps: { twill: THREE.DataTexture; enamel: THREE.CanvasTexture } | undefined;

/** 共用纹理，不把擦痕和斜纹拆成额外几何。简模 NPC 沿用顶点色合批。 */
function truckFinishes() {
  if (truckMaps) return truckMaps;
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
  enamel.colorSpace = THREE.SRGBColorSpace;
  return truckMaps = { twill,enamel };
}

/** 工程自卸车，独立驾驶室、带加强筋的翻斗和收紧的防尘篷布。 */
export function dumpTruck(reduced: boolean, npc = false) {
  const b = new Coachwork(reduced, npc ? 0.45 : undefined);
  const orange = clearcoatFinish(0xe85f18, .48, .3, .72, .16, 'Coachwork');
  const yellow = clearcoatFinish(0xffb11c, .41, .34, .61, .14, 'Coachwork');
  const canvas = finish(0x21655a, .02, .91);
  if (!npc) {
    const maps = truckFinishes();
    canvas.map = canvas.bumpMap = maps.twill;
    canvas.bumpScale = .0016;
    yellow.map = maps.enamel;
    yellow.clearcoat = .39;
    yellow.clearcoatRoughness = .24;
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
  b.box(trim, v(0,.71,-3.59), v(2.325,.675,.5), .083);
  b.box(rubber, v(0,1.123,-3.802), v(1.494,.913,.079), .037);
  for (let i = 0; i < 7; i++) b.box(steel, v(0,.776+.129*i,-3.847), v(1.4,.037,.042));
  b.box(trim, v(0,1.234,1.22), v(2.35,.272,5.221), .04);
  b.box(yellow, v(0,2.039,1.257), v(2.215,1.457,4.98), .054);
  b.box(canvas, v(0,2.774,1.22), v(2.296,.44,5.093), .202);
  for (let i = 0; i < 4; i++) b.box(rubber, v(0,2.997,-.672 + i*1.286), v(2.142,.027,.07), .01);
  b.box(orange, v(0,2.97,-1.31), v(2.32,.604,.086), .025);
  b.box(trim, v(0,.505,3.791), v(2.321,.187,.15), .031);
  b.box(steel, v(0,.503,3.869), v(2.219,.105,.012));
  for (let i = -5; i <= 5; i++) b.box(lens, v(i*.201,.503,3.882), v(.113,.108,.019));
  for (const side of sides) {
    const x = side * 1.108;
    b.box(glass, v(x,2.377,-2.664), v(.037,1.08,1.926), .018);
    b.box(orange, v(x,2.354,-3.713), v(.136,1.256,.138), .044, new THREE.Euler(.115,0,0));
    b.box(orange, v(x,2.387,-1.795), v(.126,1.162,.361), .048);
    b.box(orange, v(side*1.01,.914,-1.707), v(.322,.346,.35), .05);
    b.box(amber, v(x*.854,1.282,-3.798), v(.336,.155,.08), .039);
    b.box(headlight, v(x*.839,.854,-3.842), v(.356,.267,.073), .028);
    b.box(amber, v(x*.69,3.247,-3.109), v(.154,.084,.128), .034);
    b.box(trim, v(side*1.309,2.338,-3.576), v(.193,.531,.177), .063);
    b.box(steel, v(side*1.309,2.338,-3.491), v(.151,.503,.02), .009);
    b.tube(trim, [v(x,2.84,-3.577), v(side*1.308,2.701,-3.577), v(side*1.31,2.46,-3.577)], .03);
    b.box(steel, v(x*.917,.802,-.471), v(.316,.553,1.328), .107);
    b.box(steel, v(x,1.056,.601), v(.125,.071,1.591));
    b.box(trim, v(x*.911,1.072,2.675), v(.432,.072,2.23));
    b.box(rubber, v(x*.89,.69,3.734), v(.39,.89,.039));
    for (let i = 0; i < 8; i++) {
      const z = -1.189 + i * .692;
      b.box(orange, v(1.15*side,2.049,z), v(.088,1.349,.089), .021);
      b.box(i%2 ? steel : lens, v(1.18*side,1.414,z), v(.033,.106,.684));
    }
    for (const y of [1.414,2.689]) b.box(orange, v(x, y, 1.251), v(.134,.124,5.122), .026);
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
