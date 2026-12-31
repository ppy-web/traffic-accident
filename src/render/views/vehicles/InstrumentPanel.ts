import * as THREE from 'three';

export function panel(mesh: THREE.Mesh, width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const map = new THREE.CanvasTexture(canvas);
  map.flipY = false; // GLTFLoader 已将屏幕 UV 的原点转到左上角。
  map.colorSpace = THREE.SRGBColorSpace;
  map.generateMipmaps = false;
  map.minFilter = THREE.LinearFilter;
  mesh.material = new THREE.MeshBasicMaterial({ map, toneMapped: false, fog: false });
  return { g: canvas.getContext('2d')!, map };
}

export function label(g: CanvasRenderingContext2D, value: string, x: number, y: number, size: number,
  color = '#fff', weight = 500) {
  g.font = weight + ' ' + size + 'px Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = color;
  g.fillText(value, x, y);
}
