import * as THREE from 'three';
import { Coachwork, badge, clearcoatFinish, finish, v } from './Coachwork';

const sides = [-1, 1];
const rubber = finish(0x171c23, .16, .56);
const steel = clearcoatFinish(0xacb6ba, .78, .26, .38, .15);
const trim = finish(0x323c46, .46, .45);
const amber = finish(0xff8b18, .27, .26);
const lens = finish(0xc52d26, .28, .27);
const headlight = finish(0xe5f5ff, .16, .23);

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
export function minivan(reduced: boolean) {
  const b = new Coachwork(reduced);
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
    lettering(b, '山 道 配 送', .971, .875*side, .884, .1, side);
  }
  for (const z of [-.842,1.314]) b.box(steel, v(0,2.104,z), v(1.49,.055,.09), .019);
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
  b.box(tail, v(0,1.887,2.127), v(.484,.04,.023), .008);
  b.box(rubber, v(.14,1.291,2.13), v(.77,.025,.021), .009, new THREE.Euler(0,0,.14));
  lettering(b, '山 道 配 送', .88, 0, 1.006, 2.193);
  lettering(b, '沪A·TF210', .48, 0, .651, 2.19, 0, '#ffffff', '#164391');
  return b;
}
