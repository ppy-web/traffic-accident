import * as THREE from 'three';
import { Scenery } from './Scenery';
import { biomeAt } from '../../core/world/BiomeTimeline';
import {
  CARRIAGEWAY_WIDTH,
  HIGHWAY_SPEC,
  TOTAL_ROAD_WIDTH,
} from '../../core/world/HighwayConfig';

export const HIGHWAY_FOG_END = 320;

/** 树冠共用一份带明暗变化的几何体，实例只需变换朝向、大小与色调。 */
function roadsideCanopy(): THREE.BufferGeometry {
  const crown = new THREE.IcosahedronGeometry(2.05, 1);
  const p = crown.getAttribute('position');
  const colors = new THREE.Float32BufferAttribute(new Float32Array(p.count * 3), 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 + Math.sin(4*x + 2*z) * 0.09 + Math.cos(5*z + y) * 0.11;
    p.setXYZ(i, x * k, y * k, z * k);
    const sun = THREE.MathUtils.smoothstep(y, -2, 2);
    colors.setXYZ(i, 0.38 + 1.16 * sun, 0.55 + 0.68 * sun, 0.58 + 0.33 * sun);
  }
  crown.setAttribute('color', colors);
  crown.computeVertexNormals();
  return crown;
}

/** 公路块按全局里程循环复用，已有块只在换原点或离开窗口时平移。 */
export class HighwayView {
  readonly root = new THREE.Group();
  private readonly chunks: THREE.Group[] = [];
  private readonly chunkLength = HIGHWAY_SPEC.chunkLength;
  private readonly totalChunks = HIGHWAY_SPEC.chunksAhead + HIGHWAY_SPEC.chunksBehind + 1;

  private readonly roadTexture: THREE.CanvasTexture;
  private readonly scenery = new Scenery();
  private readonly signs = {
    plain: this.createChineseGantrySignTexture('京沪高速　上海方向', '保持车距　　　　　限速 120 km/h'),
    mountain: this.createChineseGantrySignTexture('青峰岭　隧道群', '桥隧相连　　　　　保持车距'),
    suburb: this.createChineseGantrySignTexture('城北互通　出口 ↗', '上海方向　　　　　直行'),
  };
  detail = 1;

  constructor() {
    this.root.name = 'HighwayRoot';
    this.roadTexture = this.createAsphaltTexture();

    this.buildChunks();
  }

  update(playerZ: number, origin: number): void {
    const current = Math.floor((origin - playerZ) / this.chunkLength);
    for (let i = -HIGHWAY_SPEC.chunksBehind; i <= HIGHWAY_SPEC.chunksAhead; i++) {
      const index = current + i;
      const slot = ((index % this.totalChunks) + this.totalChunks) % this.totalChunks;
      const chunk = this.chunks[slot]!;
      chunk.position.z = origin - (index + 0.5) * this.chunkLength;
      // 远处已完全被雾遮挡，跳过四个相机对该块的绘制。
      chunk.visible = Math.abs(chunk.position.z - playerZ) < HIGHWAY_FOG_END + this.chunkLength / 2 + 15;
      if (!chunk.visible) continue;
      const s = (index + 0.5) * this.chunkLength;
      const data = chunk.userData;
      this.scenery.place(data.scenery, index, this.detail >= 0.6);
      data.sign.map = this.signs[biomeAt(s)];
      const n = Math.round(64 * this.detail);
      data.crowns.count = data.trunks.count = data.shade.count = n;
    }
  }

  private buildChunks(): void {
    const roadMat = new THREE.MeshStandardMaterial({
      map: this.roadTexture,
      roughness: 0.86,
      metalness: 0.04,
    });
    const groundMat = new THREE.MeshStandardMaterial({
      color: 0x526b47,
      roughness: 0.96,
    });
    const railMat = new THREE.MeshStandardMaterial({
      color: 0xb6bec6,
      metalness: 0.55,
      roughness: 0.42,
    });
    const medianMat = new THREE.MeshStandardMaterial({
      color: 0x3b483d,
      roughness: 0.9,
    });
    const bladeMat = new THREE.MeshStandardMaterial({
      color: 0x1b7a48,
      roughness: 0.6,
    });
    const gantrySteelMat = new THREE.MeshStandardMaterial({
      color: 0x9aa4ae,
      metalness: 0.65,
      roughness: 0.35,
    });
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5d4b3a, roughness: 0.9 });
    const foliageMat = new THREE.MeshStandardMaterial({ color: 0x527339, vertexColors: true, roughness: 0.88 });
    const hillMat = new THREE.MeshStandardMaterial({ color: 0x576f6a, roughness: 0.95 });

    const roadGeo = new THREE.PlaneGeometry(TOTAL_ROAD_WIDTH, this.chunkLength);
    roadGeo.rotateX(-Math.PI / 2);

    const groundGeo = new THREE.PlaneGeometry(420, this.chunkLength);
    groundGeo.rotateX(-Math.PI / 2);

    // 沿护栏截面压出两道波纹，掠射光下仍能看清路缘。
    const railGeo = new THREE.BoxGeometry(0.055, 0.32, this.chunkLength, 1, 8, 1);
    const railVertices = railGeo.getAttribute('position');
    for (let j = 0; j < railVertices.count; j++) {
      const y = railVertices.getY(j);
      railVertices.setX(j, railVertices.getX(j) + 0.036 * Math.cos(y * Math.PI / 0.08));
    }
    railGeo.computeVertexNormals();
    const medianGeo = new THREE.BoxGeometry(HIGHWAY_SPEC.medianWidth, 0.72, this.chunkLength);
    const bladeGeo = new THREE.BoxGeometry(0.12, 0.65, 0.28);
    const treeTrunkGeo = new THREE.CylinderGeometry(0.16, 0.22, 2.8, 6);
    const treeCrownGeo = roadsideCanopy();
    const shadeMask = document.createElement('canvas');
    shadeMask.width = shadeMask.height = 64;
    const ctx = shadeMask.getContext('2d')!;
    const fade = ctx.createRadialGradient(32,32,0,32,32,32);
    fade.addColorStop(0, '#0b1716ad');
    fade.addColorStop(0.6, '#0b171654');
    fade.addColorStop(1, '#0b171600');
    ctx.fillStyle = fade;
    ctx.fillRect(0,0,64,64);
    const shadeGeo = new THREE.PlaneGeometry(7.7,6.4).rotateX(-Math.PI/2);
    const shadeMat = new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(shadeMask),transparent:true,depthWrite:false});
    const hillGeo = new THREE.IcosahedronGeometry(45, 1);

    const halfRoad = TOTAL_ROAD_WIDTH / 2;

    for (let i = 0; i < this.totalChunks; i++) {
      const chunk = new THREE.Group();
      const scenery = new THREE.Group();
      chunk.add(scenery);
      const signMat = new THREE.MeshStandardMaterial({ map: this.signs.plain, roughness: 0.45, metalness: 0.1 });

      // 路面
      const road = new THREE.Mesh(roadGeo, roadMat);
      road.position.y = 0.01;
      road.receiveShadow = true;
      chunk.add(road);

      // 两侧平原地表
      const ground = new THREE.Mesh(groundGeo, groundMat);
      ground.position.y = -0.06;
      ground.receiveShadow = true;
      chunk.add(ground);

      // 中央隔离带 + 防眩板（InstancedMesh 降低 draw call）
      const median = new THREE.Mesh(medianGeo, medianMat);
      median.position.set(0, 0.36, 0);
      median.receiveShadow = true;
      chunk.add(median);

      const bladeCount = 112;
      const blades = new THREE.InstancedMesh(bladeGeo, bladeMat, bladeCount);
      const dummy = new THREE.Object3D();
      for (let b = 0; b < bladeCount; b++) {
        const z = -this.chunkLength / 2 + (b + 0.5) * (this.chunkLength / bladeCount);
        dummy.position.set(0, 0.96, z);
        dummy.rotation.set(0, 0.18, 0);
        dummy.updateMatrix();
        blades.setMatrixAt(b, dummy.matrix);
      }
      blades.instanceMatrix.needsUpdate = true;
      chunk.add(blades);

      // 两侧波形护栏
      const leftRail = new THREE.Mesh(railGeo, railMat);
      leftRail.position.set(-halfRoad - 0.12, 0.63, 0);
      const rightRail = new THREE.Mesh(railGeo, railMat);
      rightRail.position.set(halfRoad + 0.12, 0.63, 0);
      rightRail.rotation.y = Math.PI;
      chunk.add(leftRail, rightRail);
      const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 0.81, 0.15), railMat, 100);
      for (let n = 0; n < 100; n++) {
        dummy.rotation.set(0, 0, 0);
        dummy.position.set((n % 2 ? 1 : -1) * (halfRoad + 0.21), 0.37,
          (Math.floor(n / 2) + 0.5) * 4 - this.chunkLength / 2);
        dummy.updateMatrix();
        posts.setMatrixAt(n, dummy.matrix);
      }
      chunk.add(posts);

      // 两侧路旁防护林（InstancedMesh）
      const treesPerSide = 32;
      const totalTrees = treesPerSide * 2;
      const trunks = new THREE.InstancedMesh(treeTrunkGeo, trunkMat, totalTrees);
      const crowns = new THREE.InstancedMesh(treeCrownGeo, foliageMat, totalTrees);
      const shade = new THREE.InstancedMesh(shadeGeo, shadeMat, totalTrees);
      let tIdx = 0;
      for (let j = 0; j < treesPerSide; j++) {
        const t = (j * 13) % treesPerSide;
        for (const side of [-1, 1]) {
          const z = -this.chunkLength / 2 + (t + 0.4) * (this.chunkLength / treesPerSide);
          const x = side * (halfRoad + 7 + ((t * 37 + i * 13) % 14));
          const s = 0.85 + ((t * 17 + i * 7) % 5) * 0.12;
          dummy.position.set(x, 1.4 * s, z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.setScalar(s);
          dummy.updateMatrix();
          trunks.setMatrixAt(tIdx, dummy.matrix);

          dummy.position.set(x, 3.8 * s, z);
          dummy.rotation.y = (t * 2.4 + i) * side;
          dummy.scale.set(s, s * (1.06 + (t % 5) * 0.1), s);
          crowns.setColorAt(tIdx, new THREE.Color().setScalar(0.65 + (t * 31 % 11) * 0.08));
          dummy.updateMatrix();
          crowns.setMatrixAt(tIdx, dummy.matrix);
          dummy.position.set(x - s, 0.025, z - s * 0.6);
          dummy.rotation.y = -0.65;
          dummy.scale.setScalar(s);
          dummy.updateMatrix();
          shade.setMatrixAt(tIdx, dummy.matrix);
          tIdx++;
        }
      }
      trunks.instanceMatrix.needsUpdate = true;
      crowns.instanceMatrix.needsUpdate = true;
      chunk.add(trunks, crowns, shade);
      chunk.userData = { scenery, sign: signMat, trunks, crowns, shade };

      // 远山剪影
      for (const side of [-1, 1]) {
        const hill = new THREE.Mesh(hillGeo, hillMat);
        hill.position.set(side * (151 + ((i * 23) % 35)), -4, ((i % 2) - 0.5) * 60);
        hill.scale.set(1.5, 0.42 + (i % 3) * 0.18, 2.5);
        hill.layers.set(3);
        chunk.add(hill);
      }

      // 每隔 2 块（400m）放一座中国高速公路绿色中文龙门架指路牌
      if (i % 2 === 0) {
        const gantry = new THREE.Group();
        const forwardCenterX = HIGHWAY_SPEC.medianWidth / 2 + CARRIAGEWAY_WIDTH / 2;

        const leftLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 7.6, 8), gantrySteelMat);
        leftLeg.position.set(HIGHWAY_SPEC.medianWidth / 2 - 0.2, 3.8, 0);
        const rightLeg = leftLeg.clone();
        rightLeg.position.x = halfRoad + 0.8;

        const beam = new THREE.Mesh(new THREE.BoxGeometry(CARRIAGEWAY_WIDTH + 1.8, 0.42, 0.42), gantrySteelMat);
        beam.position.set(forwardCenterX + 0.2, 7.2, 0);

        const board = new THREE.Mesh(new THREE.BoxGeometry(9.6, 2.7, 0.14), signMat);
        board.position.set(forwardCenterX, 6.9, 0.26);

        gantry.add(leftLeg, rightLeg, beam, board);
        gantry.traverse(n => n.layers.set(3));
        chunk.add(gantry);
      }

      this.chunks.push(chunk);
      // 低画质后视镜保留路面、护栏、路缘与近景，省去远处的装饰几何。
      for (const decoration of [trunks,crowns,shade,blades,posts]) decoration.layers.set(3);
      this.root.add(chunk);
    }
  }

  private createAsphaltTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 1024;
    const ctx = canvas.getContext('2d')!;

    const asphalt = ctx.createImageData(canvas.width, canvas.height);
    let seed = 27;
    for (let k = 0; k < asphalt.data.length; k += 4) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const shade = 48 + (seed >>> 28);
      asphalt.data[k] = shade;
      asphalt.data[k + 1] = shade + 4;
      asphalt.data[k + 2] = shade + 8;
      asphalt.data[k + 3] = 255;
    }
    ctx.putImageData(asphalt, 0, 0);

    const pxPerMeter = 1024 / TOTAL_ROAD_WIDTH;
    const toX = (metersFromCenter: number) => 512 + metersFromCenter * pxPerMeter;

    // 双向绘制标线：内侧实黄线、3 条车道间白色虚线、行车道与应急车道间白色实线
    for (const sign of [-1, 1]) {
      const innerEdge = HIGHWAY_SPEC.medianWidth / 2;

      // 隔离带与护栏下沿的接触暗部随路面烘焙，低画质下也保留。
      for (const [edge, dir] of [[innerEdge, 1], [TOTAL_ROAD_WIDTH / 2, -1]] as const) {
        const x = toX(sign * edge);
        const width = sign * dir * 24;
        const shade = ctx.createLinearGradient(x, 0, x + width, 0);
        shade.addColorStop(0, '#0a14197d');
        shade.addColorStop(1, '#0a141900');
        ctx.fillStyle = shade;
        ctx.fillRect(x, 0, width, 1024);
      }

      for (let lane = 0; lane < HIGHWAY_SPEC.lanesPerDirection; lane++) {
        for (const wheel of [-0.86, 0.86]) {
          const x = toX(sign * (innerEdge + (lane + 0.5) * HIGHWAY_SPEC.laneWidth + wheel));
          const rut = ctx.createLinearGradient(x - 17, 0, x + 17, 0);
          rut.addColorStop(0, '#0000');
          rut.addColorStop(0.5, '#111a262a');
          rut.addColorStop(1, '#0000');
          ctx.fillStyle = rut;
          ctx.fillRect(x - 17, 0, 34, 1024);
        }
      }

      // 内侧边缘黄实线
      ctx.fillStyle = '#EAB839';
      ctx.fillRect(toX(sign * (innerEdge + 0.15)) - 3, 0, 6, 1024);

      // 车道虚线（6m 实 + 9m 空，在 200m 贴图重复中约 13 段）
      ctx.fillStyle = '#F2F6FA';
      for (const laneDivider of [1, 2]) {
        const x = toX(sign * (innerEdge + laneDivider * HIGHWAY_SPEC.laneWidth));
        for (let y = 0; y < 1024; y += 1024 / 13) {
          ctx.fillRect(x - 3, y + 16, 6, 31);
        }
      }

      // 应急车道分界白实线
      const emergencyLineX = toX(sign * (innerEdge + HIGHWAY_SPEC.lanesPerDirection * HIGHWAY_SPEC.laneWidth));
      ctx.fillRect(emergencyLineX - 4, 0, 8, 1024);

      // 最外侧白实线
      const outerLineX = toX(sign * (innerEdge + CARRIAGEWAY_WIDTH - 0.15));
      ctx.fillRect(outerLineX - 3, 0, 6, 1024);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1, 1);
    tex.anisotropy = 8;
    return tex;
  }

  private createChineseGantrySignTexture(title: string, subtitle: string): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 288;
    const ctx = canvas.getContext('2d')!;

    // 中国国家高速公路标志绿
    ctx.fillStyle = '#0D784B';
    ctx.fillRect(0, 0, 1024, 288);

    // 白色反光边框
    ctx.strokeStyle = '#F4F8FA';
    ctx.lineWidth = 10;
    ctx.strokeRect(12, 12, 1000, 264);

    // G2 国家高速编号红顶绿牌
    ctx.fillStyle = '#C82333';
    ctx.fillRect(46, 36, 132, 34);
    ctx.fillStyle = '#0B663F';
    ctx.fillRect(46, 70, 132, 74);
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 4;
    ctx.strokeRect(46, 36, 132, 108);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 20px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('国家高速', 112, 60);
    ctx.font = '700 48px "Bahnschrift", sans-serif';
    ctx.fillText('G2', 112, 124);

    // 中文高速路名与车道指示（按 plan §7.2 实体路牌始终保留中文）
    ctx.textAlign = 'left';
    ctx.font = '700 58px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.fillText(title, 216, 114);

    ctx.font = '600 32px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.fillStyle = '#E8F4EE';
    ctx.fillText(subtitle, 216, 176);

    // 下方车道箭头
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 44px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('↓', 260, 244);
    ctx.fillText('↓', 512, 244);
    ctx.fillText('↓', 764, 244);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }
}
