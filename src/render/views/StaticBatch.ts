import * as THREE from 'three';

const box = new THREE.BoxGeometry();
const up = new THREE.Vector3(0,1,0);
const v = new THREE.Vector3();
const rotate = new THREE.Quaternion();
const rgb = new THREE.Color();
type Point = [number,number,number];

/** 共用材质的静态路具写入一个索引缓冲，避免为每根立柱单独分配网格与材质。 */
export class StaticBatch {
  private readonly positions: number[] = [];
  private readonly colors: number[] = [];
  private readonly normals: number[] = [];
  private readonly uvs: number[] = [];
  private readonly indices: number[] = [];

  get empty(): boolean { return !this.indices.length; }

  private vertex(p: THREE.Vector3, c: THREE.Color, u: number, t: number): void {
    this.positions.push(p.x,p.y,p.z);
    this.colors.push(c.r,c.g,c.b);
    this.uvs.push(u,t);
  }

  add(shape: THREE.BufferGeometry, color: number, x: number, y: number, z: number,
    w = 1,h = 1,d = 1, rotation?: THREE.Quaternion, repeatX = 1, repeatY = 1): void {
    const start = this.positions.length/3;
    const p = shape.getAttribute('position'), n = shape.getAttribute('normal'), uv = shape.getAttribute('uv');
    rgb.setHex(color);
    for (let i=0;i<p.count;i++) {
      v.set(p.getX(i)*w,p.getY(i)*h,p.getZ(i)*d);
      if (rotation) v.applyQuaternion(rotation);
      v.x += x;
      v.y += y;
      v.z += z;
      this.vertex(v,rgb,uv.getX(i)*repeatX,uv.getY(i)*repeatY);
      v.set(n.getX(i)/w,n.getY(i)/h,n.getZ(i)/d).normalize();
      if (rotation) v.applyQuaternion(rotation);
      this.normals.push(v.x,v.y,v.z);
    }
    const index = shape.index;
    if (index) {
      for (let i=0;i<index.count;i++) this.indices.push(start+index.getX(i));
    } else {
      for (let i=0;i<p.count;i++) this.indices.push(start+i);
    }
  }

  box(color: number,x: number,y: number,z: number,w: number,h: number,d: number,yaw = 0,
    repeatX = 1,repeatY = 1): void {
    this.add(box,color,x,y,z,w,h,d,yaw ? rotate.setFromAxisAngle(up,yaw) : undefined,repeatX,repeatY);
  }

  beam(color: number, a: Point, b: Point, width: number, depth = width): void {
    const [x,y,z] = a;
    v.set(b[0]-x,b[1]-y,b[2]-z);
    const length = v.length();
    rotate.setFromUnitVectors(up,v.normalize());
    this.add(box,color,(x+b[0])/2,(y+b[1])/2,(z+b[2])/2,width,length,depth,rotate);
  }

  /** 四角按左下、右下、右上、左上的顺序给出，可选独立图集坐标及垂直色差。 */
  quad(a: Point,b: Point,c: Point,d: Point,bottom: THREE.Color,top = bottom,
    u0 = 0,v0 = 0,u1 = 1,v1 = 1): void {
    const first = this.positions.length/3;
    this.vertex(v.fromArray(a),bottom,u0,v0);
    this.vertex(v.fromArray(b),bottom,u1,v0);
    this.vertex(v.fromArray(c),top,u1,v1);
    this.vertex(v.fromArray(d),top,u0,v1);
    v.set(b[0]-a[0],b[1]-a[1],b[2]-a[2]).cross(new THREE.Vector3(c[0]-a[0],c[1]-a[1],c[2]-a[2])).normalize();
    for (let i=0;i<4;i++) this.normals.push(v.x,v.y,v.z);
    this.indices.push(first,first+1,first+2,first,first+2,first+3);
  }

  triangle(a: Point,b: Point,c: Point,color:number): void {
    const start = this.positions.length/3;
    rgb.setHex(color);
    for (const p of [a,b,c]) this.vertex(v.fromArray(p),rgb,0,0);
    v.set(b[0]-a[0],b[1]-a[1],b[2]-a[2]).cross(new THREE.Vector3(c[0]-a[0],c[1]-a[1],c[2]-a[2])).normalize();
    for (let i=0;i<3;i++) this.normals.push(v.x,v.y,v.z);
    this.indices.push(start,start+1,start+2);
  }

  geometry(): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(this.positions,3));
    geo.setAttribute('normal',new THREE.Float32BufferAttribute(this.normals,3));
    geo.setAttribute('color',new THREE.Float32BufferAttribute(this.colors,3));
    geo.setAttribute('uv',new THREE.Float32BufferAttribute(this.uvs,2));
    geo.setIndex(this.indices);
    geo.computeBoundingSphere();
    return geo;
  }

  mesh(mat: THREE.Material, layer = 0): THREE.Mesh {
    const result = new THREE.Mesh(this.geometry(),mat);
    result.layers.set(layer);
    return result;
  }
}
