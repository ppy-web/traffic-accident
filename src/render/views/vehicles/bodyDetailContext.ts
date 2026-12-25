import type * as THREE from 'three';
import type { Coachwork } from './Coachwork';

/** 外饰细节构造函数与主放样类之间的契约，保证各车型细节共用同一套曲面采样与材质。 */
export interface BodyDetailContext {
  readonly parts: Coachwork;
  readonly l: number;
  readonly paint: THREE.MeshPhysicalMaterial;
  readonly accent: THREE.MeshPhysicalMaterial;
  readonly chrome: THREE.MeshPhysicalMaterial;
  readonly brushedSilver: THREE.MeshPhysicalMaterial;
  readonly gloss: THREE.MeshPhysicalMaterial;
  readonly matteBlack: THREE.MeshStandardMaterial;
  readonly seam: THREE.MeshStandardMaterial;
  readonly alloy: THREE.MeshPhysicalMaterial;
  readonly red: THREE.MeshPhysicalMaterial;
  readonly tail: THREE.MeshStandardMaterial;
  readonly backup: THREE.MeshStandardMaterial;
  readonly led: THREE.MeshStandardMaterial;
  sideWidth(y: number, z: number): number;
  side(sign: number, y: number, z: number, out?: number): THREE.Vector3;
  top(x: number, z: number, out?: number): THREE.Vector3;
  end(sign: number, x: number, y: number, out?: number): THREE.Vector3;
  cabinSide(sign: number, z: number, t: number, out?: number): THREE.Vector3;
  cabinTop(u: number, z: number, out?: number): THREE.Vector3;
  panel(sign: number, mat: THREE.Material, y: number, height: number, lower: number, upper: number, out: number, center?: number): void;
}
