import * as THREE from 'three';

/** GLB 的折射玻璃会为每台相机额外绘制一次全景。改用带高光的透明夹层玻璃。 */
export function vehicleGlass(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0x273d4a, transparent: true, opacity: 0.57, depthWrite: false,
    metalness: 0.32, roughness: 0.22, side: THREE.FrontSide,
  });
}
