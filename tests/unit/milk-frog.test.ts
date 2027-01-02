import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { jobFrames } from '../../src/app/VehicleCare';
import { MilkFrogDriver } from '../../src/render/views/MilkFrogDriver';
import { CockpitDriverHands } from '../../src/render/views/CockpitDriverHands';

const bytes = readFileSync('public/assets/models/milk-frog.glb');
const gltf = JSON.parse(bytes.toString('utf8',20,20 + bytes.readUInt32LE(12))) as {
  nodes: {name:string; children?:number[]; translation?:number[]; rotation?:number[]}[];
  meshes: {primitives:{attributes:Record<string,number>}[]}[];
  skins: {joints:number[]}[];
  scenes: {nodes:number[]}[];
  animations: {name:string; samplers:{input:number}[]}[];
  accessors: {max:number[]}[];
};

// 从实际出货骨骼的父子关系、局部变换测试 IK，不依赖 WebGL 或 Draco 解码器。
function skeleton(index: number): THREE.Group {
  const data = gltf.nodes[index]!;
  const bone = new THREE.Group();
  bone.name = data.name;
  if (data.translation) bone.position.fromArray(data.translation);
  if (data.rotation) bone.quaternion.fromArray(data.rotation);
  for (const child of data.children ?? []) bone.add(skeleton(child));
  return bone;
}

describe('奶蛙骨骼与动作', () => {
  it('身体和眼睛都有权重，剪辑长度与车库时间轴吻合', () => {
    const bones = gltf.skins[0]!.joints.map(index => gltf.nodes[index]!.name);
    expect(bones).toHaveLength(21);
    expect(bones).toEqual(expect.arrayContaining(['Smile','Jaw']));
    expect(gltf.meshes).toHaveLength(2);
    for (const mesh of gltf.meshes) {
      const attrs = mesh.primitives[0]!.attributes;
      for (const key of ['POSITION','JOINTS_0','WEIGHTS_0','COLOR_0']) expect(attrs).toHaveProperty(key);
    }
    for (const [name,frames] of Object.entries({
      Idle:96,Step:21,Exit:36,Board:36,Laugh:24,
      Spray:jobFrames.paint,Wrench:jobFrames.repair,Wash:jobFrames.wash,
    })) {
      const clip = gltf.animations.find(c=>c.name===name)!;
      const seconds = Math.max(...clip.samplers.map(s=>gltf.accessors[s.input]!.max[0]!));
      expect(seconds * 24).toBeCloseTo(frames,3);
    }
  });

  it.each(['sedan-v1','police','su7','v800','heavy-truck','macaron'] as const)('%s 转向、短按和长按，右掌回到当前轮缘', id => {
    const template = skeleton(gltf.scenes[0]!.nodes[0]!);
    const driver = new MilkFrogDriver(template);
    const hands = new CockpitDriverHands({rimRadius:.178,tubeRadius:.019});
    const wrist = (side: string) => driver.root.getObjectByName('Palm_'+side)!.getWorldPosition(new THREE.Vector3());
    driver.pose(id,0,0,false,hands);
    const left = wrist('L'), right = wrist('R');
    expect(left.x).toBeGreaterThan(.3);
    expect(right.x).toBeCloseTo(-left.x,4);
    driver.pose(id,.045,0,false,hands);
    expect(wrist('L').y).toBeLessThan(left.y);
    expect(wrist('R').y).toBeGreaterThan(right.y);
    const turnLeft = wrist('L'), turnRight = wrist('R');
    for (const hold of [1,40]) {
      for (let frame=0;frame<Math.max(12,hold);frame++) {
        hands.updateHorn(frame < hold,1/60);
        driver.pose(id,.045,0,false,hands);
      }
      expect(wrist('L').distanceTo(turnLeft)).toBeLessThan(.001);
      expect(Math.abs(wrist('R').x)).toBeLessThan(.1);
      for (let i=0;i<32;i++) hands.updateHorn(false,1/60);
      driver.pose(id,.045,0,false,hands);
      expect(wrist('R').distanceTo(turnRight)).toBeLessThan(.001);
    }
    for (const steer of [-.49,.49]) {
      driver.pose(id,steer,1,true,hands);
      expect(wrist('R').x).toBeLessThan(0);
      expect(wrist('L').x).toBeGreaterThan(0);
    }
    expect(template.getObjectByName('Arm_L')!.quaternion.w).toBe(1);
  });
});
