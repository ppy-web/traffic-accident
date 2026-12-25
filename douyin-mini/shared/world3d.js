import * as THREE from "../vendor/three/build/three.module.js";
import { RoundedBoxGeometry } from "../vendor/three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "../vendor/three/examples/jsm/utils/BufferGeometryUtils.js";
import { GLTFLoader } from "../vendor/three/examples/jsm/loaders/GLTFLoader.js";
// src/core/types.ts
const CARGO_EDGE = 1.25;
/**
* 首版默认小轿车参数（沿用 doc/plan.md §2.3 原型初值并适配 Rapier）
* 前进方向约定为 −Z。
*/
const DEFAULT_SEDAN_SPEC = {
	id: "sedan-v1",
	massKg: 1200,
	chassisSize: {
		width: 1.8,
		height: .7,
		length: 4.4
	},
	wheelTrackHalf: .86,
	wheelBaseHalf: 1.45,
	wheelRadius: .34,
	suspensionRestLength: .32,
	suspensionStiffness: 30,
	suspensionCompression: 4.4,
	suspensionRelaxation: 4.8,
	maxSuspensionTravel: .22,
	maxSuspensionForce: 28e3,
	frictionSlip: 1.8,
	sideFrictionStiffness: 1.5,
	maxEngineForce: 5400,
	maxBrakeForce: 110,
	maxSteerRad: .42,
	maxSpeedKmh: 180,
	modelUrl: "./assets/models/player-sedan-draco.glb",
	cockpitCameraOffset: {
		x: -.38,
		y: .69,
		z: .15
	},
	chaseCameraOffset: {
		x: 0,
		y: 2.22,
		z: 7.15
	}
};
// src/render/views/SedanRig.ts
const wheelNames = [
	"Wheel_FL",
	"Wheel_FR",
	"Wheel_RL",
	"Wheel_RR"
];
const groundOffset = .731;
const { wheelRadius, chassisSize } = DEFAULT_SEDAN_SPEC;
function sedanWheels(model) {
	return wheelNames.map((name) => {
		const wheel = model.getObjectByName(name);
		if (!wheel) throw new Error("Missing sedan hub " + name);
		return wheel;
	});
}
function rollWheel(wheel, index, roll, steer, caliper) {
	const right = index % 2 === 1;
	wheel.rotation.set(right ? roll : -roll, (right ? Math.PI : 0) + steer, 0, "YXZ");
	if (caliper) {
		caliper.position.y = wheel.position.y;
		caliper.rotation.y = steer;
	}
}
/** 使用模型包围盒校准轴距中心和地面，保留车内零件及每个轮毂的真实挂点。 */
function fitSedan(model, length) {
	const box = new THREE.Box3().setFromObject(model, true);
	const scale = length / (box.max.z - box.min.z);
	model.rotation.y = Math.PI;
	model.scale.setScalar(scale);
	model.position.set((box.min.x + box.max.x) * scale / 2, -box.min.y * scale, (box.min.z + box.max.z) * scale / 2);
	return scale;
}
var SedanRig = class {
	root = new THREE.Group();
	eye = new THREE.Vector3();
	wheels;
	calipers;
	steeringWheel;
	lamps = [];
	windows = [];
	scale;
	mirror;
	exteriorMirror;
	illuminated;
	screens;
	dimmed;
	restingHub;
	constructor(template, car, damage, displays, plate) {
		const model = template.clone();
		this.wheels = sedanWheels(model);
		this.calipers = wheelNames.map((id) => model.getObjectByName(id.replace("Wheel_", "BrakePad_")));
		this.steeringWheel = model.getObjectByName("Steering_Wheel");
		if (!this.steeringWheel) throw new Error("Missing steering wheel");
		this.scale = fitSedan(model, chassisSize.length);
		this.restingHub = this.wheels[0].position.y;
		this.root.add(model);
		this.root.position.y = -.731;
		this.eye.set(.36, 1.195, -.274).applyQuaternion(model.quaternion).multiplyScalar(this.scale).add(model.position).add(this.root.position);
		let mirror;
		let screens;
		model.traverse((node) => {
			if (!(node instanceof THREE.Mesh) || !(node.material instanceof THREE.MeshStandardMaterial)) return;
			const name = node.material.name;
			const mat = node.material.clone();
			node.material = mat;
			node.receiveShadow = true;
			node.castShadow = [
				"Coachwork",
				"Moulding",
				"Carbon",
				"Details"
			].includes(name);
			switch (name) {
				case "Coachwork":
					mat.color.setRGB(.185, .267, .352);
					mat.roughness = .205;
					mat.metalness = .785;
					mat.envMapIntensity = 1.3;
					if (mat instanceof THREE.MeshPhysicalMaterial) {
						mat.clearcoat = .96;
						mat.clearcoatRoughness = .075;
					}
					break;
				case "Glass":
					mat.opacity = .48;
					mat.depthWrite = false;
					mat.roughness = .105;
					mat.metalness = .18;
					mat.color.setHex(1584696);
					mat.envMapIntensity = 1.35;
					if (mat instanceof THREE.MeshPhysicalMaterial) mat.transmission = 0;
					mat.side = THREE.FrontSide;
					this.windows.push(node);
					break;
				case "Lens_Smoke":
					mat.opacity = .33;
					mat.depthWrite = false;
					mat.color.setHex(9569809);
					mat.roughness = .13;
					break;
				case "Lens":
					mat.opacity = .13;
					mat.depthWrite = false;
					break;
				case "LED_Red":
				case "Stop_lamp":
					mat.color.setHex(name === "LED_Red" ? 0xb6070c : 3539971);
					mat.emissive.setHex(0xff0905);
					mat.toneMapped = false;
					break;
				case "Plate":
					mat.map = plate;
					mat.color.setHex(0xffffff);
					mat.roughness = .34;
					break;
				case "Screens":
					screens = node;
					break;
				case "Mirror": mirror = node;
			}
		});
		if (!screens) throw new Error("Missing sedan instruments");
		this.screens = screens;
		this.illuminated = displays.material;
		this.dimmed = new THREE.MeshBasicMaterial({
			map: displays.material.map,
			color: 4410704,
			toneMapped: false
		});
		this.screens.material = this.dimmed;
		this.mirror = mirror;
		car.add(this.root);
		damage.bind(this.root, car);
		this.exteriorMirror = mirror?.material;
		this.root.traverse((node) => {
			if (node instanceof THREE.Mesh && node.material instanceof THREE.MeshStandardMaterial && [
				"LED_Red",
				"Stop_lamp",
				"Lens_Smoke"
			].includes(node.material.name)) this.lamps.push(node.material);
		});
	}
	setInside(inside, mirrorFeed) {
		for (const mesh of this.windows) mesh.visible = !inside;
		this.screens.material = inside ? this.illuminated : this.dimmed;
		if (this.mirror && this.exteriorMirror) this.mirror.material = inside && mirrorFeed ? mirrorFeed : this.exteriorMirror;
	}
	update(prev, curr, alpha) {
		const lerp = THREE.MathUtils.lerp;
		for (let i = 0; i < this.wheels.length; i++) {
			const to = curr.wheels[i];
			if (!to) continue;
			const from = prev.wheels[i] ?? to;
			const wheel = this.wheels[i];
			const height = lerp(from.localPosition.y, to.localPosition.y, alpha);
			wheel.position.y = this.restingHub + (height + groundOffset + .01 - wheelRadius) / this.scale;
			rollWheel(wheel, i, lerp(from.rotation, to.rotation, alpha), lerp(from.steering, to.steering, alpha), this.calipers[i]);
		}
		this.steeringWheel.rotation.z = -lerp(prev.steerAngle, curr.steerAngle, alpha) * 9;
		for (const mat of this.lamps) switch (mat.name) {
			case "Stop_lamp":
				mat.emissiveIntensity = curr.braking ? 8 : 0;
				break;
			case "Lens_Smoke":
				mat.emissive.setHex(0xf20900);
				mat.emissiveIntensity = curr.braking ? 1.22 : .035;
				break;
			default: mat.emissiveIntensity = curr.braking ? 5.2 : .41;
		}
	}
};
// src/render/views/PoliceCar.ts
let livery;
/** 同一张涂装图分别投射到两侧车门、车尾和引擎盖，沿用原模型的漆面和车损着色。 */
function policeLivery() {
	if (livery) return livery;
	const canvas = document.createElement("canvas");
	canvas.width = 2048;
	canvas.height = 1024;
	const ctx = canvas.getContext("2d");
	const white = "#f3f7ff", blue = "#08438c", gold = "#ffcf5c";
	ctx.fillStyle = white;
	ctx.fillRect(0, 0, 2048, 1024);
	ctx.textAlign = "center";
	const text = (color, caption, size, x, y) => {
		ctx.fillStyle = color;
		ctx.font = "900 " + size + "px \"Microsoft YaHei\",sans-serif";
		ctx.fillText(caption, x, y);
	};
	const stripe = (color, x, y, w, h) => {
		ctx.fillStyle = color;
		ctx.fillRect(x, y, w, h);
	};
	stripe(blue, 0, 304, 2048, 208);
	stripe(blue, 0, 288, 2048, 8);
	stripe(gold, 0, 385, 2048, 6);
	for (let i = 0; i < 6; i++) {
		stripe(white, 566 + i * 78, 306, 39, 38);
		stripe(white, 605 + i * 78, 344, 39, 38);
	}
	text("#081931", "警  察", 123, 864, 242);
	text(white, "P O L I C E", 64, 1260, 369);
	ctx.fillStyle = blue;
	ctx.beginPath();
	ctx.moveTo(1155, 125);
	ctx.lineTo(1224, 99);
	ctx.lineTo(1293, 125);
	ctx.quadraticCurveTo(1293, 225, 1224, 259);
	ctx.quadraticCurveTo(1155, 225, 1155, 125);
	ctx.fill();
	ctx.strokeStyle = gold;
	ctx.lineWidth = 9;
	ctx.stroke();
	text(gold, "★", 78, 1224, 204);
	stripe(blue, 0, 744, 1024, 280);
	stripe(blue, 0, 727, 1024, 9);
	text(white, "P O L I C E", 59, 512, 820);
	for (const x of [132, 759]) for (let i = 0; i < 3; i++) {
		stripe(white, x + i * 44, 766, 22, 22);
		stripe(white, x + 22 + i * 44, 788, 22, 22);
	}
	text(blue, "警  察", 145, 1536, 790);
	text(blue, "P O L I C E", 50, 1536, 875);
	livery = new THREE.CanvasTexture(canvas);
	livery.colorSpace = THREE.SRGBColorSpace;
	livery.anisotropy = 4;
	return livery;
}
function bindPolicePaint(group, groundOffset) {
	const surfaces = [];
	group.updateWorldMatrix(true, true);
	const toGround = new THREE.Matrix4().makeTranslation(0, groundOffset, 0).multiply(group.matrixWorld.clone().invert());
	group.traverse((mesh) => {
		if (!(mesh instanceof THREE.Mesh) || mesh.material.name !== "Coachwork") return;
		const original = mesh.material;
		const police = original.clone();
		police.metalness = .31;
		police.roughness = .24;
		const projection = toGround.clone().multiply(mesh.matrixWorld);
		police.customProgramCacheKey = () => "police-" + original.customProgramCacheKey();
		police.onBeforeCompile = (shader, renderer) => {
			original.onBeforeCompile(shader, renderer);
			shader.uniforms.patrolToBody = { value: projection };
			shader.uniforms.patrolDecal = { value: policeLivery() };
			shader.vertexShader = "uniform mat4 patrolToBody; varying vec3 patrolPoint;\n" + shader.vertexShader.replace("#include <begin_vertex>", `
          #include <begin_vertex>
          patrolPoint = (patrolToBody * vec4(position, 1.)).xyz;
        `);
			shader.fragmentShader = "uniform sampler2D patrolDecal; varying vec3 patrolPoint;\n" + shader.fragmentShader.replace("#include <color_fragment>", `
          #include <color_fragment>
          vec3 q = patrolPoint;
          float h = clamp(q.y / 1.1, .01, .99) * .5;
          vec2 decalUV = vec2(.5 - sign(q.x) * q.z / 4.55, .5 + h);
          if (q.z > 1.93) decalUV = vec2(.25 + q.x * .25, h);
          if (q.z < -1.0 && abs(q.x) < .71 && q.y > .53)
            decalUV = vec2(.75 - .25*q.x, clamp((-q.z - 1.) / 2.5, .01, .49));
          diffuseColor.rgb = texture2D(patrolDecal, decalUV).rgb;
        `);
		};
		surfaces.push({
			mesh,
			original,
			police
		});
	});
	return (active) => {
		for (const s of surfaces) s.mesh.material = active ? s.police : s.original;
	};
}
/** 近处可见警灯支架和分段灯组，远处用两个小光晕保留识别度。 */
var PoliceLights = class {
	root = new THREE.Group();
	lamps = [];
	constructor() {
		this.root.name = "PoliceLights";
		const base = new THREE.MeshStandardMaterial({
			color: 1646635,
			metalness: .5,
			roughness: .35
		});
		const beam = new THREE.Mesh(new RoundedBoxGeometry(1.16, .052, .255, 2, .024), base);
		this.root.add(beam);
		const halo = document.createElement("canvas");
		halo.width = halo.height = 96;
		const ctx = halo.getContext("2d");
		const gradient = ctx.createRadialGradient(48, 48, 0, 48, 48, 48);
		gradient.addColorStop(0, "#fff");
		gradient.addColorStop(.26, "#ffffff88");
		gradient.addColorStop(1, "#ffffff00");
		ctx.fillStyle = gradient;
		ctx.fillRect(0, 0, 96, 96);
		const map = new THREE.CanvasTexture(halo);
		for (const side of [-1, 1]) {
			const foot = new THREE.Mesh(new THREE.BoxGeometry(.117, .11, .22), base);
			foot.position.set(side * .455, -.059, 0);
			const lens = new THREE.MeshBasicMaterial({
				color: side < 0 ? 0xff1030 : 1270527,
				toneMapped: false
			});
			const lamp = new THREE.Mesh(new RoundedBoxGeometry(.48, .098, .235, 3, .043), lens);
			lamp.position.set(side * .322, .063, 0);
			const glow = new THREE.Sprite(new THREE.SpriteMaterial({
				map,
				color: lens.color,
				depthWrite: false,
				blending: THREE.AdditiveBlending,
				toneMapped: false
			}));
			glow.position.copy(lamp.position);
			glow.position.y += .055;
			this.lamps.push({
				lens,
				glow
			});
			this.root.add(foot, lamp, glow);
		}
		const center = new THREE.Mesh(new THREE.BoxGeometry(.155, .077, .218), new THREE.MeshStandardMaterial({
			color: 0xc3d3df,
			metalness: .35
		}));
		center.position.y = .059;
		this.root.add(center);
	}
	update(time, reduced, distance = 0, active = true, fast = false) {
		const size = Math.min(3.6, .95 + Math.max(0, distance - 12) * .02);
		const rate = fast ? 6.5 : 4;
		this.lamps.forEach(({ lens, glow }, i) => {
			if (!active) {
				lens.color.copy(glow.material.color).multiplyScalar(.38);
				glow.scale.set(size * .5, size * .36, 1);
				glow.material.opacity = .02;
				return;
			}
			const lit = reduced || Math.floor(time * rate) % 2 === i;
			lens.color.copy(glow.material.color).multiplyScalar(lit ? 2 : .35);
			glow.scale.set(size, size * .72, 1);
			glow.material.opacity = reduced ? .28 : lit ? .91 : .035;
		});
	}
};
// src/render/views/MilkFrogMesh.ts
const YELLOW_HEX = 0xf6c43e;
const BROWN_HEX = 5979677;
/** 懒加载并缓存躯干贴图，把暖蛋黄与圆润淡奶油椭圆肚皮无缝画在梨形 UV 上（零穿模硬边）。 */
let cachedTorsoMat;
function getTorsoMaterial() {
	if (cachedTorsoMat) return cachedTorsoMat;
	if (typeof document !== "undefined") {
		const size = 512;
		const canvas = document.createElement("canvas");
		canvas.width = canvas.height = size;
		const ctx = canvas.getContext("2d");
		if (ctx) {
			ctx.fillStyle = "#f6c43e";
			ctx.fillRect(0, 0, size, size);
			ctx.save();
			ctx.translate(size * .5, size * .59);
			const rx = size * .145;
			const ry = size * .215;
			const grad = ctx.createRadialGradient(0, 0, rx * .86, 0, 0, rx * 1.06);
			grad.addColorStop(0, "#ecd3a2");
			grad.addColorStop(.76, "#ecd3a2");
			grad.addColorStop(1, "#f6c43e");
			ctx.scale(1, ry / rx);
			ctx.fillStyle = grad;
			ctx.beginPath();
			ctx.arc(0, 0, rx * 1.06, 0, Math.PI * 2);
			ctx.fill();
			ctx.restore();
			const map = new THREE.CanvasTexture(canvas);
			map.colorSpace = THREE.SRGBColorSpace;
			map.anisotropy = 4;
			cachedTorsoMat = new THREE.MeshStandardMaterial({
				map,
				roughness: .78,
				metalness: .02
			});
			return cachedTorsoMat;
		}
	}
	cachedTorsoMat = new THREE.MeshStandardMaterial({
		color: YELLOW_HEX,
		roughness: .78,
		metalness: .02
	});
	return cachedTorsoMat;
}
const limbMat = new THREE.MeshStandardMaterial({
	vertexColors: true,
	roughness: .78,
	metalness: .02,
	side: THREE.DoubleSide
});
const brownMat = new THREE.MeshStandardMaterial({
	color: BROWN_HEX,
	roughness: .76,
	metalness: .02
});
const eyeGreenMat = new THREE.MeshStandardMaterial({
	color: 7186521,
	roughness: .45,
	metalness: .02
});
const pupilMat = new THREE.MeshStandardMaterial({
	color: 1053200,
	roughness: .12,
	metalness: .08
});
const glintMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
const mouthMat = new THREE.MeshStandardMaterial({
	color: 3876369,
	roughness: .7
});
/** 构造平滑变半径弯曲手臂，清晰绕过圆滚肚皮外侧，并赋予暖黄→巧克力棕顶点色渐变。 */
function buildTaperedArm(sign) {
	const curve = new THREE.CatmullRomCurve3([
		new THREE.Vector3(.24 * sign, 1.66, -.02),
		new THREE.Vector3(.51 * sign, 1.5, .11),
		new THREE.Vector3(.64 * sign, 1.33, .35),
		new THREE.Vector3(.54 * sign, 1.24, .56),
		new THREE.Vector3(.35 * sign, 1.21, .66)
	]);
	const segs = 18;
	const radial = 14;
	const frames = curve.computeFrenetFrames(segs, false);
	const positions = [];
	const colors = [];
	const indices = [];
	const cYellow = new THREE.Color(YELLOW_HEX);
	const cBrown = new THREE.Color(BROWN_HEX);
	const cTmp = new THREE.Color();
	const pt = new THREE.Vector3();
	const vPos = new THREE.Vector3();
	for (let i = 0; i <= segs; i++) {
		const t = i / segs;
		curve.getPointAt(t, pt);
		const radius = THREE.MathUtils.lerp(.145, .09, Math.pow(t, .85)) + .018 * Math.sin(t * Math.PI);
		const blend = THREE.MathUtils.smoothstep(t, .66, .96);
		cTmp.copy(cYellow).lerp(cBrown, blend);
		const N = frames.normals[i];
		const B = frames.binormals[i];
		for (let j = 0; j <= radial; j++) {
			const theta = j / radial * Math.PI * 2;
			const cos = Math.cos(theta);
			const sin = Math.sin(theta);
			vPos.copy(pt).addScaledVector(N, cos * radius).addScaledVector(B, sin * radius);
			positions.push(vPos.x, vPos.y, vPos.z);
			colors.push(cTmp.r, cTmp.g, cTmp.b);
			if (i < segs && j < radial) {
				const a = i * 15 + j;
				const b = (i + 1) * 15 + j;
				indices.push(a, a + 1, b, b, a + 1, b + 1);
			}
		}
	}
	const geo = new THREE.BufferGeometry();
	geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
	geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
	geo.setIndex(indices);
	geo.computeVertexNormals();
	return geo;
}
/** 构造平滑梨形躯干（36 边旋转体，正面朝 +Z，u=0.5 精确对准 +Z 肚皮中心）。 */
function buildTorsoGeometry() {
	const geo = new THREE.LatheGeometry([
		[0, .54],
		[.18, .55],
		[.34, .61],
		[.47, .72],
		[.57, .87],
		[.62, 1.04],
		[.625, 1.2],
		[.59, 1.37],
		[.52, 1.53],
		[.43, 1.68],
		[.34, 1.82],
		[.275, 1.96],
		[.235, 2.09],
		[.215, 2.2],
		[.188, 2.3],
		[.15, 2.36],
		[.098, 2.392],
		[.045, 2.404],
		[0, 2.408]
	].map(([r, y]) => new THREE.Vector2(r, y)), 36, -Math.PI, Math.PI * 2);
	const pos = geo.getAttribute("position");
	const uv = geo.getAttribute("uv");
	for (let i = 0; i < pos.count; i++) {
		const x = pos.getX(i);
		const y = pos.getY(i);
		const z = pos.getZ(i);
		const headForward = Math.max(0, y - 1.65) * .16;
		const bellyPush = .08 * Math.exp(-(((y - 1.08) / .42) ** 2)) * (z > 0 ? 1 : .45);
		const snout = z > .05 ? .052 * Math.exp(-(((y - 2.13) / .065) ** 2)) * Math.exp(-((x / .14) ** 2)) : 0;
		const newZ = z + headForward + bellyPush + snout;
		pos.setXYZ(i, x * 1.01, y, newZ * .96);
		const u = .5 + Math.atan2(x, newZ) / (Math.PI * 2);
		const v = THREE.MathUtils.clamp((y - .54) / (2.408 - .54), 0, 1);
		uv.setXY(i, u, v);
	}
	geo.computeVertexNormals();
	return geo;
}
/** 构造粗短渐变小腿（脚踝处平滑过渡到巧克力棕）。 */
function buildLegGeometry() {
	const geo = new THREE.LatheGeometry([
		new THREE.Vector2(.085, .06),
		new THREE.Vector2(.082, .16),
		new THREE.Vector2(.115, .34),
		new THREE.Vector2(.168, .54),
		new THREE.Vector2(.215, .78)
	], 20);
	const pos = geo.getAttribute("position");
	const colors = new Float32Array(pos.count * 3);
	const cYellow = new THREE.Color(YELLOW_HEX);
	const cBrown = new THREE.Color(BROWN_HEX);
	const cTmp = new THREE.Color();
	for (let i = 0; i < pos.count; i++) {
		const y = pos.getY(i);
		const blend = 1 - THREE.MathUtils.smoothstep(y, .12, .42);
		cTmp.copy(cYellow).lerp(cBrown, blend);
		colors[i * 3] = cTmp.r;
		colors[i * 3 + 1] = cTmp.g;
		colors[i * 3 + 2] = cTmp.b;
	}
	geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
	geo.computeVertexNormals();
	return geo;
}
const torsoGeo = buildTorsoGeometry();
const legGeo = buildLegGeometry();
const armLeftGeo = buildTaperedArm(-1);
const armRightGeo = buildTaperedArm(1);
const eyeGeo = new THREE.SphereGeometry(1, 20, 14);
const pupilGeo = new THREE.SphereGeometry(1, 16, 12);
const glintGeo = new THREE.SphereGeometry(1, 8, 6);
const palmGeo = new THREE.SphereGeometry(1, 14, 10);
const fingerGeo = new THREE.CapsuleGeometry(.032, .105, 6, 10);
const thumbGeo = new THREE.CapsuleGeometry(.03, .068, 6, 10);
const footBaseGeo = new THREE.SphereGeometry(1, 16, 10);
const toeGeo = new THREE.CapsuleGeometry(.056, .115, 6, 10);
const mouthGeo = new THREE.CapsuleGeometry(.009, .118, 4, 8).rotateZ(Math.PI / 2);
/**
* 黄色梨形生物（奶蛙）程序化 3D 模型。
* 对照四视图比例：正面朝 +Z，足底严格贴 y = 0，总高 2.4 m。
*/
var MilkFrogMesh = class extends THREE.Group {
	constructor() {
		super();
		const body = new THREE.Mesh(torsoGeo, getTorsoMaterial());
		body.name = "MilkFrogBody";
		this.add(body);
		const mouth = new THREE.Mesh(mouthGeo, mouthMat);
		mouth.position.set(0, 2.112, .326);
		this.add(mouth);
		for (const sign of [-1, 1]) {
			const eyeGroup = new THREE.Group();
			eyeGroup.position.set(sign * .128, 2.248, .256);
			eyeGroup.rotation.y = sign * .24;
			const eye = new THREE.Mesh(eyeGeo, eyeGreenMat);
			eye.scale.set(.07, .074, .054);
			eyeGroup.add(eye);
			const pupil = new THREE.Mesh(pupilGeo, pupilMat);
			pupil.scale.set(.038, .044, .025);
			pupil.position.set(0, -.002, .04);
			eyeGroup.add(pupil);
			const glint = new THREE.Mesh(glintGeo, glintMat);
			glint.scale.setScalar(.01);
			glint.position.set(-sign * .012, .016, .06);
			eyeGroup.add(glint);
			this.add(eyeGroup);
			const arm = new THREE.Mesh(sign < 0 ? armLeftGeo : armRightGeo, limbMat);
			this.add(arm);
			const hand = new THREE.Group();
			hand.position.set(sign * .34, 1.21, .656);
			hand.rotation.y = sign * .26;
			const palm = new THREE.Mesh(palmGeo, brownMat);
			palm.scale.set(.106, .095, .078);
			hand.add(palm);
			const thumb = new THREE.Mesh(thumbGeo, brownMat);
			thumb.position.set(-sign * .052, .088, .012);
			thumb.rotation.z = sign * .62;
			hand.add(thumb);
			for (let i = 0; i < 3; i++) {
				const finger = new THREE.Mesh(fingerGeo, brownMat);
				const yOff = (1 - i) * .052 - .012;
				finger.position.set(-sign * (.098 - i * .008), yOff, .018 + (i === 1 ? .01 : 0));
				finger.rotation.z = Math.PI / 2 + sign * (.06 - i * .14);
				hand.add(finger);
			}
			this.add(hand);
			const leg = new THREE.Mesh(legGeo, limbMat);
			leg.position.set(sign * .255, 0, -.02);
			this.add(leg);
			const foot = new THREE.Group();
			foot.position.set(sign * .275, 0, .03);
			const heel = new THREE.Mesh(footBaseGeo, brownMat);
			heel.scale.set(.145, .082, .175);
			heel.position.set(0, .062, -.01);
			foot.add(heel);
			for (const toeIdx of [
				-1,
				0,
				1
			]) {
				const toe = new THREE.Mesh(toeGeo, brownMat);
				const splay = toeIdx * .3 + sign * .06;
				toe.rotation.x = Math.PI / 2;
				toe.rotation.z = -splay;
				toe.position.set(Math.sin(splay) * .135, .056, .145 - Math.abs(toeIdx) * .018);
				foot.add(toe);
			}
			this.add(foot);
		}
		const box = new THREE.Box3().setFromObject(this);
		if (box.min.y !== 0) for (const child of this.children) child.position.y -= box.min.y;
	}
	bounce(age, reduced) {
		const t = age * 3.15 % 1;
		const lift = 4 * t * (1 - t);
		const stretch = reduced ? 0 : .38 * lift - .26 * Math.pow(1 - lift, 3);
		const base = 1.9;
		this.scale.set(base * (1 - stretch * .46), base * (1 + stretch), base * (1 - stretch * .46));
		this.position.y = .05 + lift * (reduced ? 1.1 : 4.2);
		this.rotation.x = reduced ? 0 : -.24 * Math.sin(t * 2 * Math.PI);
	}
};
// src/render/views/vehicles/Coachwork.ts
const v$1 = (x, y, z) => new THREE.Vector3(x, y, z);
const { lerp, smoothstep: smoothstep$2 } = THREE.MathUtils;
/** 不等距型线的三次 Hermite 插值。转折处使用零斜率，车身轮廓不会越过设计宽度。 */
function profile(rows, column) {
	const slope = (i) => (rows[i + 1][column] - rows[i][column]) / (rows[i + 1][0] - rows[i][0]);
	const last = rows.length - 1;
	const tangents = rows.map((_, i) => {
		if (i === 0 || i === last) return slope(i === 0 ? 0 : i - 1);
		const a = slope(i - 1), b = slope(i);
		return a * b <= 0 ? 0 : 2 * a * b / (a + b);
	});
	return (z) => {
		let i = 0;
		while (i < last - 1 && rows[i + 1][0] < z) i++;
		const a = rows[i], b = rows[i + 1];
		const span = b[0] - a[0];
		const t = THREE.MathUtils.clamp((z - a[0]) / span, 0, 1);
		return lerp(a[column], b[column], t * t * (3 - 2 * t)) + t * (1 - t) * span * ((1 - t) * tangents[i] - t * tangents[i + 1]);
	};
}
function finish(color, metalness = .4, roughness = .3, name = "") {
	return new THREE.MeshStandardMaterial({
		color,
		metalness,
		roughness,
		name,
		side: THREE.DoubleSide
	});
}
/** 带汽车清漆层的物理材质（继承自 MeshStandardMaterial，与 BodyDamage 着色器完全兼容）。 */
function clearcoatFinish(color, metalness, roughness, clearcoat, clearcoatRoughness, name = "") {
	return new THREE.MeshPhysicalMaterial({
		color,
		metalness,
		roughness,
		clearcoat,
		clearcoatRoughness,
		name,
		side: THREE.DoubleSide
	});
}
/** 把折线顶点做小半径圆角细分，既保留锐利转折又不产生尖刺。 */
function roundedLoop(pts, cornerRatio = .16, arcSteps = 3) {
	const n = pts.length;
	const out = [];
	for (let i = 0; i < n; i++) {
		const prev = pts[(i - 1 + n) % n];
		const curr = pts[i];
		const next = pts[(i + 1) % n];
		const v1x = prev[0] - curr[0], v1y = prev[1] - curr[1];
		const v2x = next[0] - curr[0], v2y = next[1] - curr[1];
		const d1 = Math.hypot(v1x, v1y), d2 = Math.hypot(v2x, v2y);
		const r = Math.min(d1, d2) * cornerRatio;
		if (r < 1e-4) {
			out.push(new THREE.Vector2(curr[0], curr[1]));
			continue;
		}
		const p1x = curr[0] + v1x / d1 * r, p1y = curr[1] + v1y / d1 * r;
		const p2x = curr[0] + v2x / d2 * r, p2y = curr[1] + v2y / d2 * r;
		for (let s = 0; s <= arcSteps; s++) {
			const t = s / arcSteps;
			const omt = 1 - t;
			out.push(new THREE.Vector2(omt * omt * p1x + 2 * omt * t * curr[0] + t * t * p2x, omt * omt * p1y + 2 * omt * t * curr[1] + t * t * p2y));
		}
	}
	return out;
}
/** 按材质合批，同一套轮辋几何可以在四个轮心复用。只在第一次选择车型时生成。 */
var Coachwork = class {
	reduced;
	groups = /* @__PURE__ */ new Map();
	constructor(reduced = false) {
		this.reduced = reduced;
	}
	add(mat, geo) {
		const batch = this.groups.get(mat) ?? [];
		if (!geo.index) geo.setIndex(Array.from({ length: geo.getAttribute("position").count }, (_, i) => i));
		batch.push(geo);
		this.groups.set(mat, batch);
	}
	box(mat, center, size, corner = 0, rotation) {
		const geo = corner > 0 ? new RoundedBoxGeometry(size.x, size.y, size.z, this.reduced ? 1 : 2, corner) : new THREE.BoxGeometry(size.x, size.y, size.z);
		if (rotation) geo.applyQuaternion(new THREE.Quaternion().setFromEuler(rotation));
		this.add(mat, geo.translate(center.x, center.y, center.z));
	}
	tube(mat, points, radius, closed = false, segments = Math.max(3, points.length * 2)) {
		const count = this.reduced ? Math.max(3, Math.round(segments * .55)) : segments;
		this.add(mat, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, closed), count, radius, this.reduced ? 4 : 6, closed));
	}
	line(mat, n, radius, point) {
		this.tube(mat, Array.from({ length: n + 1 }, (_, i) => point(i / n)), radius, false, n);
	}
	/** 用折线直接生成平滑圆管（避免 CatmullRom 在急转弯处过冲鼓包）。 */
	polyline(mat, points, radius, closed = false) {
		const path = new THREE.CurvePath();
		const end = closed ? points.length : points.length - 1;
		for (let i = 0; i < end; i++) {
			const a = points[i];
			const b = points[(i + 1) % points.length];
			if (a.distanceToSquared(b) > 1e-8) path.add(new THREE.LineCurve3(a, b));
		}
		if (!path.curves.length) return;
		const radial = this.reduced ? 4 : 6;
		const segs = this.reduced ? Math.max(4, Math.round(path.curves.length * .7)) : Math.max(4, path.curves.length);
		this.add(mat, new THREE.TubeGeometry(path, segs, radius, radial, closed));
	}
	skin(mat, nx, ny, point) {
		if (this.reduced) {
			if (nx > 2) nx = Math.ceil(nx * .5);
			if (ny > 2) ny = Math.ceil(ny * .5);
		}
		const positions = [], uvs = [], indices = [];
		for (let y = 0; y <= ny; y++) for (let x = 0; x <= nx; x++) {
			const u = x / nx, t = y / ny;
			const p = point(u, t);
			positions.push(p.x, p.y, p.z);
			uvs.push(u, t);
			if (x && y) {
				const i = y * (nx + 1) + x;
				indices.push(i - nx - 2, i - nx - 1, i, i - nx - 2, i, i - 1);
			}
		}
		const geo = new THREE.BufferGeometry();
		geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
		geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
		geo.setIndex(indices);
		geo.computeVertexNormals();
		this.add(mat, geo);
	}
	/** 将带圆角的 2D 闭合多边形投影到车身曲面上，支持精确尖角与无畸变外缘框线。 */
	polygon(mat, pts, project, options) {
		const raw = roundedLoop(pts, options?.corner ?? .16, this.reduced ? 1 : options?.ringSteps ?? 3);
		const loop = [];
		for (const p of raw) {
			const prev = loop[loop.length - 1];
			if (!prev || prev.distanceToSquared(p) > 1e-6) loop.push(p);
		}
		if (loop.length > 2 && loop[0].distanceToSquared(loop[loop.length - 1]) < 1e-6) loop.pop();
		const center = loop.reduce((s, p) => s.add(p), new THREE.Vector2()).multiplyScalar(1 / loop.length);
		const n = loop.length;
		const ny = options?.radialSteps ?? 4;
		this.skin(mat, n, ny, (u, t) => {
			const idx = Math.round(u * n) % n;
			const edge = loop[idx];
			const k = 1 - (1 - t) ** 1.35;
			return project(lerp(center.x, edge.x, k), lerp(center.y, edge.y, k), 1 - k);
		});
		if (options?.border) {
			const r = options.radius ?? .006;
			const borderPts = loop.map((p) => project(p.x, p.y, 0));
			const innerPts = loop.map((p) => project(lerp(p.x, center.x, .08), lerp(p.y, center.y, .08), 0));
			const sides = this.reduced ? 4 : 6;
			this.skin(options.border, n, sides, (u, t) => {
				const i = Math.round(u * n) % n;
				const p = borderPts[i];
				const prev = borderPts[(i - 1 + n) % n];
				const tangent = borderPts[(i + 1) % n].clone().sub(prev);
				if (tangent.lengthSq() < 1e-10) tangent.set(1, 0, 0);
				else tangent.normalize();
				const inward = innerPts[i].clone().sub(p);
				const radial = inward.addScaledVector(tangent, -inward.dot(tangent));
				if (radial.lengthSq() < 1e-10) radial.set(0, 1, 0);
				else radial.normalize();
				const normal = new THREE.Vector3().crossVectors(tangent, radial).normalize();
				const ang = t * Math.PI * 2;
				return p.clone().addScaledVector(radial, Math.cos(ang) * r).addScaledVector(normal, Math.sin(ang) * r);
			});
		}
	}
	build(parent) {
		for (const [material, geometries] of this.groups) {
			const mesh = new THREE.Mesh(geometries.length > 1 ? mergeGeometries(geometries) : geometries[0], material);
			mesh.name = material.name || "BodyDetail";
			mesh.castShadow = material.name === "Coachwork" || material.name === "Glass" || material.name === "Tire";
			mesh.receiveShadow = true;
			parent.add(mesh);
		}
		this.groups.clear();
	}
};
/** 字标在本地绘制，投射到相应的曲面而不悬空。 */
function badge(text, color, backgroundOrOpts = "", width = 768) {
	const opts = typeof backgroundOrOpts === "string" ? {
		background: backgroundOrOpts,
		width
	} : backgroundOrOpts;
	const w = opts.width ?? 768;
	const h = opts.height ?? 160;
	const bg = opts.background ?? "";
	const canvas = document.createElement("canvas");
	canvas.width = w;
	canvas.height = h;
	const ctx = canvas.getContext("2d");
	if (bg) {
		const r = opts.radius ?? (w < 260 ? 44 : 12);
		ctx.fillStyle = bg;
		ctx.beginPath();
		__roundRect(ctx,0, 0, w, h, r);
		ctx.fill();
		if (opts.border !== "none" && w > 260) {
			ctx.strokeStyle = opts.border ?? "#cfd8de88";
			ctx.lineWidth = 5;
			ctx.beginPath();
			__roundRect(ctx,7, 7, w - 14, h - 14, Math.max(4, r - 4));
			ctx.stroke();
		}
	}
	ctx.textAlign = "center";
	ctx.textBaseline = "middle";
	const fontSize = opts.fontSize ?? Math.round(h * .62);
	ctx.font = `${opts.weight ?? 600} ${fontSize}px "Bahnschrift","Segoe UI",Arial,sans-serif`;
	ctx.fillStyle = color;
	if (opts.letterSpacing && opts.letterSpacing > 0) {
		const chars = [...text];
		const widths = chars.map((ch) => ctx.measureText(ch).width);
		let x = (w - (widths.reduce((a, b) => a + b, 0) + opts.letterSpacing * (chars.length - 1))) / 2;
		for (let i = 0; i < chars.length; i++) {
			ctx.fillText(chars[i], x + widths[i] / 2, h * .53);
			x += widths[i] + opts.letterSpacing;
		}
	} else ctx.fillText(text, w / 2, h * .53, w * (bg ? .84 : .96));
	const map = new THREE.CanvasTexture(canvas);
	map.colorSpace = THREE.SRGBColorSpace;
	map.anisotropy = 4;
	return new THREE.MeshStandardMaterial({
		map,
		side: THREE.DoubleSide,
		alphaTest: .24,
		metalness: opts.metalness ?? .32,
		roughness: opts.roughness ?? .24
	});
}
/** 绘制小米 SU7 标志性的圆角方形白底 mi 徽标。 */
function miBadge() {
	const s = 256;
	const canvas = document.createElement("canvas");
	canvas.width = canvas.height = s;
	const ctx = canvas.getContext("2d");
	ctx.fillStyle = "#eff5f7";
	ctx.beginPath();
	__roundRect(ctx,10, 10, 236, 236, 62);
	ctx.fill();
	ctx.strokeStyle = "#c5d4d9";
	ctx.lineWidth = 6;
	ctx.stroke();
	ctx.fillStyle = "#18212a";
	const yTop = 84, sw = 20;
	ctx.beginPath();
	__roundRect(ctx,54, yTop, sw, 92, 5);
	ctx.fill();
	ctx.beginPath();
	__roundRect(ctx,54, yTop, 94, sw, 6);
	ctx.fill();
	ctx.beginPath();
	__roundRect(ctx,128, yTop, sw, 92, [
		0,
		18,
		5,
		5
	]);
	ctx.fill();
	ctx.beginPath();
	__roundRect(ctx,91, 118, sw, 58, 4);
	ctx.fill();
	ctx.beginPath();
	__roundRect(ctx,172, yTop, sw, 92, 5);
	ctx.fill();
	const map = new THREE.CanvasTexture(canvas);
	map.colorSpace = THREE.SRGBColorSpace;
	map.anisotropy = 4;
	return new THREE.MeshStandardMaterial({
		map,
		side: THREE.DoubleSide,
		alphaTest: .3,
		metalness: .28,
		roughness: .22
	});
}
// src/render/views/vehicles/AlloyWheel.ts
/** 胎面绕 X 轴旋转，制动钳只随悬挂和转向移动。局部 +X 为轮辋外侧。 */
function rim(spec, reduced) {
	const r = spec.wheelRadius;
	const mpv = spec.id === "v800";
	const rubber = finish(1447964, .04, .78, "Tire");
	const sidewall = finish(1908773, .06, .68, "Tire");
	const disk = finish(0x9aa0a8, .82, .28);
	const diskHat = finish(2896443, .62, .42);
	const darkCavity = finish(1316636, .42, .46);
	const graphite = finish(2830650, .72, .26);
	const brushed = clearcoatFinish(mpv ? 0xd9d6d0 : 0xd0d8e0, .86, .18, .55, .12);
	const mirrorAlloy = clearcoatFinish(mpv ? 0xe5e3dd : 0xe2eaf2, .9, .14, .72, .09);
	const satinChampagne = clearcoatFinish(0xc8c1b5, .82, .24, .42, .16);
	const blackGloss = clearcoatFinish(1185308, .38, .24, .88, .08);
	brushed.envMapIntensity = 1.28;
	mirrorAlloy.envMapIntensity = mpv ? 1.26 : 1.38;
	satinChampagne.envMapIntensity = 1.18;
	const wheel = new THREE.Group();
	const parts = new Coachwork(reduced);
	const latheSegs = reduced ? 20 : 32;
	const section = (material, points) => {
		const ring = points.map(([x, radius]) => new THREE.Vector2(radius, x));
		parts.add(material, new THREE.LatheGeometry(ring, latheSegs).rotateZ(-Math.PI / 2));
	};
	const outer = mpv ? .308 : .294;
	const halfW = mpv ? .136 : .134;
	section(rubber, [
		[-halfW + .004, outer - .028],
		[-halfW - .002, r - .036],
		[-halfW + .008, r - .014],
		[-halfW + .03, r],
		...(reduced ? [] : [
			-.056,
			-.018,
			.018,
			.056
		]).flatMap((x) => [
			[x - .006, r],
			[x - .004, r - .008],
			[x + .004, r - .008],
			[x + .006, r]
		]),
		[halfW - .03, r],
		[halfW - .008, r - .014],
		[halfW + .002, r - .036],
		[halfW - .004, outer + .004]
	]);
	section(sidewall, [
		[halfW + .001, r - .034],
		[halfW + .006, lerp(outer, r, .45)],
		[halfW + .003, outer + .008],
		[halfW - .008, outer - .002]
	]);
	section(mirrorAlloy, [
		[halfW - .026, outer - .016],
		[halfW - .005, outer - .01],
		[halfW + .005, outer - .003],
		[halfW + .007, outer + .003],
		[halfW - .002, outer + .008],
		[halfW - .026, outer + .004]
	]);
	section(darkCavity, [
		[halfW - .022, outer - .015],
		[.025, outer - .015],
		[-halfW + .02, outer - .015],
		[-halfW + .02, .025]
	]);
	section(disk, [
		[.044, .062],
		[.044, outer * .78],
		[.064, outer * .78],
		[.064, .062]
	]);
	section(diskHat, [
		[.058, .02],
		[.058, .092],
		[.076, .092],
		[.076, .052]
	]);
	const polar = (depth, rad, angle) => v$1(depth, rad * Math.cos(angle), rad * Math.sin(angle));
	if (mpv) {
		section(darkCavity, [
			[.088, .02],
			[.088, outer - .016],
			[.114, outer - .012]
		]);
		section(mirrorAlloy, [
			[.139, .002],
			[.139, .062],
			[.137, .078],
			[.131, .118],
			[.133, .158],
			[.137, .178],
			[.135, .188]
		]);
		section(satinChampagne, [
			[.135, .186],
			[.13, .191],
			[.132, .197]
		]);
		section(mirrorAlloy, [
			[.131, outer - .024],
			[.134, outer - .018],
			[.134, outer - .004],
			[.128, outer + .004]
		]);
		const spokes = 20;
		for (let i = 0; i < spokes; i++) {
			const a = i * 2 * Math.PI / spokes;
			const spokeFace = (u, t, depthOff, widthScale) => {
				const rad = lerp(.185, outer - .02, t);
				const halfAng = lerp(.104, .092, t) * widthScale;
				const depth = lerp(.134, .131, t) + Math.sin(t * Math.PI) * .0035 + depthOff;
				return polar(depth, rad, a + (u - .5) * 2 * halfAng);
			};
			parts.skin(mirrorAlloy, 2, 2, (u, t) => spokeFace(u, t, 0, 1));
			if (!reduced) for (const edge of [0, 1]) parts.skin(satinChampagne, 1, 2, (u, t) => spokeFace(edge, t, 0, 1).lerp(spokeFace(edge, t, -.02, 1.12), u));
		}
		section(blackGloss, [
			[.147, 0],
			[.147, .048],
			[.139, .054]
		]);
		section(mirrorAlloy, [
			[.148, .046],
			[.149, .056],
			[.142, .064]
		]);
		const crest = (radY, radZ, radTube) => {
			parts.polyline(mirrorAlloy, [
				v$1(.151, radY, 0),
				v$1(.151, radY * .45, radZ),
				v$1(.151, -radY * .45, radZ),
				v$1(.151, -radY, 0),
				v$1(.151, -radY * .45, -radZ),
				v$1(.151, radY * .45, -radZ)
			], radTube, true);
		};
		crest(.034, .016, .0026);
		if (!reduced) {
			parts.polyline(mirrorAlloy, [v$1(.152, .031, 0), v$1(.152, -.031, 0)], .002);
			parts.polyline(mirrorAlloy, [v$1(.152, .014, -.014), v$1(.152, -.014, .014)], .0018);
			parts.polyline(mirrorAlloy, [v$1(.152, .014, .014), v$1(.152, -.014, -.014)], .0018);
		}
	} else {
		section(graphite, [
			[.102, outer - .019],
			[.122, outer - .014],
			[.122, outer - .007]
		]);
		section(graphite, [
			[.096, .04],
			[.118, .072],
			[.118, .086]
		]);
		for (let i = 0; i < 5; i++) {
			const a = 2 * Math.PI * i / 5;
			const silverFace = (u, t) => {
				const rad = lerp(.078, outer - .01, t);
				const halfSpan = lerp(.175, .245, t);
				const crown = .006 * Math.sin(t * 2.3) - .009 * (u - .5) ** 2;
				return polar(.129 + crown, rad, a + (u - .5) * 2 * halfSpan);
			};
			parts.skin(brushed, 4, 3, silverFace);
			for (const sideDir of [-1, 1]) {
				const edgeU = sideDir < 0 ? 0 : 1;
				const insertFace = (u, t) => {
					const rad = lerp(.076, outer - .011, t);
					const innerAng = a + sideDir * lerp(.175, .245, t);
					const outerAng = a + sideDir * lerp(.285, .395, t);
					const ang = lerp(innerAng, outerAng, u);
					const depth = lerp(.116, .109, u) + .004 * Math.sin(t * 2.2);
					return polar(depth, rad, ang);
				};
				parts.skin(graphite, 2, 3, insertFace);
				parts.skin(graphite, 1, 3, (u, t) => silverFace(edgeU, t).lerp(insertFace(0, t), u));
				parts.line(mirrorAlloy, 4, .0022, (t) => silverFace(edgeU, t));
			}
			const bolt = polar(.124, .062, a + Math.PI / 5);
			parts.add(darkCavity, new THREE.CylinderGeometry(.008, .008, .012, 8).rotateZ(Math.PI / 2).translate(bolt.x, bolt.y, bolt.z));
		}
		section(blackGloss, [
			[.134, 0],
			[.134, .066],
			[.12, .078]
		]);
		section(mirrorAlloy, [
			[.135, .064],
			[.136, .073],
			[.126, .079]
		]);
		const logoMat = miBadge();
		const capGeo = new THREE.PlaneGeometry(.056, .056).rotateY(Math.PI / 2);
		parts.add(logoMat, capGeo.translate(.138, 0, 0));
	}
	parts.build(wheel);
	return wheel;
}
var AlloyWheels = class {
	hubs = [];
	constructor(group, spec, reduced) {
		const template = rim(spec, reduced);
		const caliper = new Coachwork(reduced);
		const calMat = clearcoatFinish(spec.id === "su7" ? 0xe11f18 : 3883597, .42, .25, .82, .12);
		if (spec.id === "su7") caliper.box(calMat, v$1(.056, .02, .175), v$1(.048, .205, .074), .02);
		else caliper.box(calMat, v$1(.056, .015, .175), v$1(.038, .185, .062), .018);
		const brake = new THREE.Group();
		caliper.build(brake);
		for (let i = 0; i < 4; i++) {
			const side = i % 2 ? 1 : -1;
			const hub = new THREE.Group();
			hub.name = "Wheel" + i;
			hub.position.set(side * spec.wheelTrackHalf, -.4, (spec.axleCenterZ ?? 0) + (i < 2 ? -1 : 1) * spec.wheelBaseHalf);
			hub.scale.x = side;
			hub.add(template.clone(), brake.clone());
			group.add(hub);
			this.hubs.push(hub);
		}
	}
	update(prev, curr, alpha) {
		for (let i = 0; i < this.hubs.length; i++) {
			const b = curr[i];
			if (!b) continue;
			const a = prev[i] ?? b, hub = this.hubs[i];
			hub.position.y = lerp(a.localPosition.y, b.localPosition.y, alpha);
			hub.rotation.y = lerp(a.steering, b.steering, alpha);
			hub.children[0].rotation.x = lerp(a.rotation, b.rotation, alpha);
		}
	}
};
// src/render/views/vehicles/vehicleProfiles.ts
const su7 = [
	[
		-2.71,
		.812,
		.468,
		.534
	],
	[
		-2.58,
		.886,
		.602,
		.652
	],
	[
		-2.34,
		.944,
		.728,
		.77
	],
	[
		-2.02,
		.976,
		.834,
		.856
	],
	[
		-1.62,
		.99,
		.92,
		.93
	],
	[
		-1.26,
		.984,
		.966,
		.978
	],
	[
		-.86,
		.954,
		.98,
		1.012
	],
	[
		-.34,
		.936,
		.984,
		1.018
	],
	[
		.42,
		.942,
		1.016,
		1.052
	],
	[
		1.08,
		.982,
		1.054,
		1.09
	],
	[
		1.56,
		1,
		1.088,
		1.116
	],
	[
		1.88,
		.994,
		1.088,
		1.114
	],
	[
		2.24,
		.966,
		1.052,
		1.082
	],
	[
		2.52,
		.918,
		.998,
		1.05
	],
	[
		2.71,
		.848,
		.968,
		1.032
	]
];
const v800 = [
	[
		-2.75,
		.922,
		1.055,
		1.102
	],
	[
		-2.63,
		.972,
		1.115,
		1.158
	],
	[
		-2.38,
		.992,
		1.152,
		1.216
	],
	[
		-1.95,
		1,
		1.178,
		1.272
	],
	[
		-1.62,
		.994,
		1.202,
		1.288
	],
	[
		-1.2,
		.984,
		1.232,
		1.3
	],
	[
		.56,
		.984,
		1.246,
		1.306
	],
	[
		1.72,
		.998,
		1.264,
		1.312
	],
	[
		2.42,
		.99,
		1.262,
		1.302
	],
	[
		2.75,
		.938,
		1.238,
		1.262
	]
];
const fastback = [
	[-.98, .996],
	[-.72, 1.148],
	[-.32, 1.35],
	[.04, 1.442],
	[.38, 1.466],
	[.7, 1.454],
	[1.06, 1.408],
	[1.44, 1.326],
	[1.82, 1.206],
	[2.18, 1.092],
	[2.34, 1.064]
];
const vanRoof = [
	[-1.85, 1.255],
	[-1.6, 1.465],
	[-1.18, 1.77],
	[-.92, 1.888],
	[-.62, 1.936],
	[.2, 1.948],
	[1.85, 1.942],
	[2.4, 1.926],
	[2.55, 1.878],
	[2.7, 1.248]
];
const bayBlue = 4901062;
const champagne = 0xc8baa2;
const graphite = 4014666;
const dark = 1053980;
const sides$1 = [-1, 1];
// src/render/views/vehicles/su7Details.ts
/** 小米 SU7 车型专属外观细节：进气大嘴、矩阵大灯、土星光环尾灯与后包围扩散器。 */
function buildSportDetails(ctx) {
	const { parts: b } = ctx;
	const front = (x, y, d = .012) => ctx.end(-1, x, y, d);
	const rear = (x, y, d = .012) => ctx.end(1, x, y, d);
	b.polygon(ctx.matteBlack, [
		[-.695, .172],
		[-.635, .282],
		[-.495, .348],
		[.495, .348],
		[.635, .282],
		[.695, .172]
	], (x, y, ins = 0) => front(x, y, .014 - ins * .004), {
		corner: .14,
		border: ctx.gloss,
		radius: .007,
		radialSteps: 4
	});
	for (const y of [
		.212,
		.258,
		.302
	]) {
		const half = lerp(.56, .44, (y - .2) / .14);
		b.line(ctx.gloss, 20, .0042, (u) => front(half * (2 * u - 1), y, .017));
	}
	b.line(ctx.gloss, 44, .011, (t) => front(lerp(-.78, .78, t), .166, .013));
	for (const s of sides$1) {
		b.polygon(ctx.paint, [
			[.395, .195],
			[.435, .288],
			[.565, .29],
			[.645, .206],
			[.615, .185]
		], (x, y, ins = 0) => front(s * x, y, .019 - ins * .002), {
			corner: .18,
			border: ctx.gloss,
			radius: .004,
			radialSteps: 3
		});
		b.polygon(ctx.matteBlack, [
			[.438, .212],
			[.458, .268],
			[.55, .27],
			[.596, .216]
		], (x, y, ins = 0) => front(s * x, y, .022 - ins * .002), {
			corner: .18,
			radialSteps: 2
		});
		b.polygon(ctx.matteBlack, [
			[.756, .456],
			[.818, .472],
			[.824, .348],
			[.804, .248],
			[.784, .256],
			[.762, .372]
		], (x, y, ins = 0) => front(s * x, y, .013 - ins * .003), {
			corner: .14,
			border: ctx.gloss,
			radius: .0045,
			radialSteps: 3
		});
		const project = (x, z, d = .008) => ctx.top(s * x, z, d);
		b.polygon(ctx.gloss, [
			[.472, -2.578],
			[.576, -2.476],
			[.714, -2.332],
			[.852, -2.192],
			[.904, -2.288],
			[.882, -2.462],
			[.808, -2.586],
			[.668, -2.634],
			[.528, -2.628]
		], (x, z, ins = 0) => project(x, z, .011 - ins * .003), {
			corner: .22,
			border: ctx.alloy,
			radius: .0045,
			ringSteps: 3,
			radialSteps: 4
		});
		b.tube(ctx.led, [
			[.506, -2.592],
			[.628, -2.548],
			[.758, -2.482],
			[.868, -2.388]
		].map(([x, z]) => project(x, z, .017)), .0076);
		for (const [px, pz, pw] of [
			[
				.682,
				-2.426,
				.058
			],
			[
				.782,
				-2.338,
				.054
			],
			[
				.682,
				-2.566,
				.056
			],
			[
				.778,
				-2.5,
				.052
			]
		]) {
			b.skin(ctx.alloy, 4, 2, (u, t) => project(px + pw * (u - .5), pz + .034 * (t - .5), .015));
			b.line(ctx.led, 4, .0068, (u) => project(px + pw * .72 * (u - .5), pz, .02));
		}
		b.line(ctx.seam, 34, .0022, (u) => project(lerp(.42, .77, Math.sqrt(u)), lerp(-2.51, -.93, u), .003));
		b.line(ctx.seam, 12, .0022, (u) => project(.42 * u, -2.51 + .006 * (1 - u), .003));
		b.polygon(ctx.matteBlack, [
			[.832, .678],
			[.854, .646],
			[.842, .498],
			[.826, .488],
			[.818, .608]
		], (x, y, ins = 0) => rear(s * x, y, .012 - ins * .003), {
			corner: .14,
			border: ctx.gloss,
			radius: .0038,
			radialSteps: 2
		});
		b.line(ctx.seam, 12, .002, (t) => rear(s * (.565 + .032 * t), lerp(.65, .82, t), .002));
		b.line(ctx.seam, 8, .002, (t) => rear(s * (.605 + .025 * t), lerp(.92, 1, t), .002));
		b.line(ctx.seam, 18, .002, (u) => rear(s * .565 * u, .635 + .018 * u ** 8, .002));
		b.line(ctx.seam, 22, .002, (u) => ctx.top(s * lerp(.63, .56, u), lerp(2.71, 2.24, u), .002));
	}
	const tailWrap = (a, yOff, out = .008) => {
		const absA = Math.abs(a);
		const s = a < 0 ? -1 : 1;
		const yBase = .868 + .02 * smoothstep$2(absA, .5, .74) + yOff;
		if (absA <= .88) return rear(a * .96, yBase, out);
		const k = (absA - .88) / .12;
		const z = lerp(ctx.l, ctx.l - .11, k);
		return ctx.side(s, yBase, z, out * .62);
	};
	b.skin(ctx.gloss, 68, 6, (u, t) => {
		const a = 2 * u - 1;
		const wing = smoothstep$2(Math.abs(a), .48, .72);
		const falloff = Math.sqrt(Math.max(0, 1 - Math.abs(a) ** 10));
		const halfH = (.026 + .02 * wing) * falloff;
		return tailWrap(a, (t * 2 - 1) * halfH, .008);
	});
	const haloLoop = (scaleX, scaleY, depth) => Array.from({ length: 96 }, (_, i) => {
		const ang = i * 2 * Math.PI / 96;
		const k = Math.sin(ang), cx = Math.cos(ang);
		const a = cx * scaleX;
		const halfH = (.012 + .022 * smoothstep$2(Math.abs(cx), .48, .72)) * scaleY * Math.sign(k) * Math.abs(k) ** .65;
		return tailWrap(a, halfH, depth);
	});
	b.tube(ctx.red, haloLoop(.9, 1.04, .012), .01, true, 96);
	b.tube(ctx.tail, haloLoop(.895, .96, .017), .0062, true, 96);
	b.line(ctx.tail, 44, .0054, (u) => tailWrap(.74 * (2 * u - 1), -.008, .021));
	const diffuserTop = (x) => {
		const f = Math.min(1, Math.abs(x) / .83);
		return lerp(.526, .162, Math.pow(f, 3.6));
	};
	b.skin(ctx.gloss, 40, 10, (u, t) => {
		const x = (u * 2 - 1) * .83;
		return rear(x, lerp(.16, diffuserTop(x), t), .016 + .004 * Math.sin(t * Math.PI));
	});
	b.line(ctx.seam, 40, .0055, (u) => {
		const x = (u * 2 - 1) * .825;
		return rear(x, diffuserTop(x), .017);
	});
	b.line(ctx.gloss, 36, .01, (t) => rear(lerp(-.76, .76, t), .168, .024));
	for (const fx of [
		-.42,
		-.16,
		.16,
		.42
	]) b.line(ctx.gloss, 5, .009, (t) => rear(fx, lerp(.166, .225, t), .028 + .005 * (1 - t)));
	for (const s of sides$1) {
		b.line(ctx.matteBlack, 14, .012, (u) => rear(s * lerp(.445, .715, u), .282 - .007 * u ** 2, .024));
		b.line(ctx.red, 14, .0072, (u) => rear(s * lerp(.455, .705, u), .284 - .007 * u ** 2, .031));
		b.line(ctx.tail, 12, .0036, (u) => rear(s * lerp(.465, .695, u), .284 - .007 * u ** 2, .034));
		ctx.panel(1, ctx.backup, .254, .014, .072, .07, .029, .575 * s);
	}
}
// src/render/views/vehicles/v800Details.ts
/** 尊界 V800 MPV 专属外观细节：封闭前脸、星河大灯与尾灯、拉丝银饰板及扰流唇。 */
function buildVanDetails(ctx) {
	const { parts: b } = ctx;
	const front = (x, y, out = .016) => ctx.end(-1, x, y, out);
	const rear = (x, y, out = .016) => ctx.end(1, x, y, out);
	ctx.panel(-1, ctx.matteBlack, .315, .074, .84, .85, .01);
	ctx.panel(-1, ctx.chrome, 1.064, .022, .886, .892, .014);
	b.line(ctx.gloss, 36, .0045, (u) => front(.885 * (2 * u - 1), 1.046, .015));
	b.skin(ctx.chrome, 40, 3, (u, t) => front(.885 * (2 * u - 1), lerp(.268, .295, t), .017 + .004 * Math.sin(Math.PI * t)));
	b.line(ctx.gloss, 36, .0055, (u) => front(.84 * (2 * u - 1), .35, .014));
	b.polygon(ctx.gloss, [
		[0, .962],
		[.062, .876],
		[.062, .718],
		[0, .632],
		[-.062, .718],
		[-.062, .876]
	], (x, y) => front(x, y, .01), {
		corner: .05,
		border: ctx.chrome,
		radius: .0056,
		ringSteps: 1
	});
	for (let i = 0; i < 3; i++) {
		const mid = .716 + i * .081;
		for (const dx of sides$1) for (const dy of sides$1) b.line(ctx.chrome, 2, .0036, (t) => front(dx * .055 * t, mid + dy * .065 * (1 - t), .017));
	}
	b.line(ctx.chrome, 6, .0038, (t) => front(0, lerp(.64, .954, t), .018));
	for (const s of sides$1) {
		const topWrap = (u, t, out = .011) => {
			const y = lerp(.964, 1.048, t);
			if (u <= .8) {
				const k = u / .8;
				return front(s * lerp(.555, .908, k), y, out);
			}
			const k = (u - .8) / .2;
			return ctx.side(s, y, lerp(-ctx.l, -ctx.l + .045, k), out * .85);
		};
		b.skin(ctx.gloss, 16, 4, (u, t) => topWrap(u, t, .01));
		b.skin(ctx.gloss, 6, 14, (u, t) => {
			const y = lerp(.332, 1.046, t);
			return front(s * lerp(.822, .904, u), y, .011);
		});
		b.line(ctx.led, 16, .0092, (t) => topWrap(lerp(.06, .95, t), .78, .021));
		b.polyline(ctx.led, [
			topWrap(.06, .34, .022),
			topWrap(.7, .38, .022),
			front(s * .862, .978, .022),
			front(s * .848, .34, .024)
		], .0102);
		b.line(ctx.chrome, 16, .0052, (t) => front(s * lerp(.826, .836, t), lerp(.35, .945, t), .02));
		if (!b.reduced) for (let k = 0; k < 10; k++) {
			const ly = lerp(.37, .91, k / 9);
			b.box(ctx.led, front(s * lerp(.828, .837, k / 9), ly, .025), v$1(.01, .015, .007), .002);
		}
		b.line(ctx.seam, 18, .0022, (t) => ctx.top(s * lerp(.58, .74, t), lerp(-2.66, -1.73, t), .002));
		const tailWrap = (u, t, out = .008) => {
			const y = lerp(.775, 1.258, t);
			const sw = ctx.sideWidth(y, ctx.l);
			if (u <= .76) return rear(s * lerp(.768, sw - .008, u / .76), y, out);
			const k = (u - .76) / .24;
			return ctx.side(s, y, lerp(ctx.l, ctx.l - .065, k), out * .85);
		};
		b.skin(ctx.gloss, 14, 12, (u, t) => tailWrap(u, t, .006));
		b.skin(ctx.red, 14, 12, (u, t) => tailWrap(lerp(.04, .95, u), lerp(.022, .978, t), .012));
		for (const uu of [.22, .56]) b.line(ctx.tail, 18, .0082, (t) => tailWrap(uu, lerp(.045, .955, t), .018));
		for (const tt of [
			.28,
			.5,
			.735
		]) b.line(ctx.tail, 10, tt > .7 ? .0072 : .0048, (u) => tailWrap(lerp(.07, .75, u), tt, .019));
		b.line(ctx.seam, 18, .0022, (u) => rear(s * .76, lerp(.555, 1.23, u), .0025));
		b.line(ctx.seam, 14, .0022, (u) => rear(s * .76 * u, .535 + .022 * u ** 10, .0025));
		b.skin(ctx.chrome, 18, 2, (u, t) => ctx.side(s, lerp(.272, .302, t), lerp(2.16, 2.742, u), .006 + .007 * Math.sin(Math.PI * t)));
		b.skin(ctx.chrome, 16, 2, (u, t) => ctx.side(s, lerp(.272, .302, t), lerp(-2.735, -2.33, u), .006 + .007 * Math.sin(Math.PI * t)));
		ctx.panel(1, ctx.backup, .348, .015, .068, .068, .017, .65 * s);
		ctx.panel(1, ctx.red, .324, .022, .152, .14, .019, .645 * s);
		ctx.panel(1, ctx.tail, .326, .006, .132, .126, .023, .645 * s);
	}
	ctx.panel(1, ctx.accent, 1.215, .072, .765, .762, .012);
	ctx.panel(1, ctx.brushedSilver, 1.135, .098, .762, .764, .018);
	b.line(ctx.chrome, 32, .005, (t) => rear(.76 * (2 * t - 1), 1.186, .023));
	b.line(ctx.seam, 32, .003, (t) => rear(.758 * (2 * t - 1), 1.084, .019));
	b.skin(ctx.chrome, 40, 2, (u, t) => rear(.912 * (2 * u - 1), lerp(.274, .302, t), .014 + .004 * Math.sin(Math.PI * t)));
	b.skin(ctx.accent, 26, 6, (u, t) => {
		const f = u * 2 - 1;
		const z = lerp(2.38, 2.605, t) - .026 * f * f;
		const x = f * (ctx.cabinSide(1, Math.min(2.55, z), 1).x - .004);
		const baseTop = ctx.cabinTop(f, Math.min(2.55, z)).y;
		return v$1(x, baseTop - .02 * t * t, z);
	});
	b.skin(ctx.gloss, 22, 2, (u, t) => {
		const f = u * 2 - 1;
		const z = lerp(2.51, 2.6, t) - .026 * f * f;
		const x = f * (ctx.cabinSide(1, 2.52, 1).x - .008);
		return v$1(x, ctx.cabinTop(f, 2.52).y - .038 + .016 * t, z);
	});
	for (const s of sides$1) b.skin(ctx.accent, 5, 2, (u, t) => {
		const z = lerp(2.44, 2.58, u);
		const e = ctx.cabinSide(1, Math.min(2.55, z), 1);
		const topY = ctx.cabinTop(s, Math.min(2.55, z)).y - .018 * u * u;
		return v$1(s * (e.x - .004), lerp(topY - .03, topY, t), z);
	});
	b.line(ctx.tail, 20, .0062, (u) => {
		const f = (u * 2 - 1) * .46;
		const z = 2.6 - .026 * f * f;
		return v$1(f * .76, ctx.cabinTop(f, 2.52).y - .028, z + .004);
	});
}
// src/render/views/vehicles/PlayerBody.ts
/** 由连续截面放样出整车，外饰、灯带和玻璃共用车身曲面坐标。 */
var Body = class {
	spec;
	parts;
	w;
	belt;
	deck;
	roof;
	l;
	mpv;
	paint;
	accent;
	chrome = clearcoatFinish(0xd6dce4, .9, .14, .65, .09);
	brushedSilver = clearcoatFinish(0xd4d9df, .78, .24, .38, .15);
	gloss = clearcoatFinish(dark, .45, .18, .9, .08);
	matteBlack = finish(1316894, .14, .68);
	seam = finish(724758, .1, .58);
	glass = clearcoatFinish(1384491, .28, .08, 1, .04, "Glass");
	privacyGlass = clearcoatFinish(857116, .32, .07, 1, .04, "Glass");
	alloy = clearcoatFinish(0xc6ced5, .82, .22, .4, .14);
	red = clearcoatFinish(8128016, .38, .18, .9, .08);
	tail = finish(0xc40614, .1, .18, "Tail");
	backup = finish(0xa8bccb, .58, .2, "Backup");
	led = finish(0xf0fbff, .1, .16, "Led");
	constructor(spec, reduced) {
		this.spec = spec;
		this.parts = new Coachwork(reduced);
		this.mpv = spec.id === "v800";
		const rows = this.mpv ? v800 : su7;
		this.l = spec.chassisSize.length / 2;
		this.w = profile(rows, 1);
		this.belt = profile(rows, 2);
		this.deck = profile(rows, 3);
		this.roof = profile(this.mpv ? vanRoof : fastback, 1);
		this.paint = this.mpv ? clearcoatFinish(graphite, .52, .26, 1, .055, "Coachwork") : clearcoatFinish(bayBlue, .44, .24, 1, .045, "Coachwork");
		this.accent = this.mpv ? clearcoatFinish(champagne, .46, .27, .74, .09, "Coachwork") : this.paint;
		this.paint.envMapIntensity = this.mpv ? 1.32 : 1.42;
		this.accent.envMapIntensity = this.mpv ? .94 : 1.42;
		this.chrome.envMapIntensity = 1.24;
		this.brushedSilver.envMapIntensity = 1.28;
		this.glass.transparent = true;
		this.glass.opacity = this.mpv ? .48 : .5;
		this.glass.depthWrite = false;
		this.glass.forceSinglePass = true;
		this.glass.envMapIntensity = 1.12;
		this.privacyGlass.transparent = true;
		this.privacyGlass.opacity = .66;
		this.privacyGlass.depthWrite = false;
		this.privacyGlass.forceSinglePass = true;
		this.privacyGlass.envMapIntensity = 1.18;
		this.led.emissive.setHex(0xe2f9ff);
		this.led.emissiveIntensity = 1.28;
		this.tail.emissive.setHex(0xff141c);
		this.backup.emissive.setHex(0xd8f8ff);
		this.backup.emissiveIntensity = 0;
		this.tail.toneMapped = this.led.toneMapped = false;
		this.shell();
		this.cabin();
		this.doors();
		if (this.mpv) buildVanDetails(this);
		else buildSportDetails(this);
		this.badges();
	}
	sideWidth(y, z) {
		const h = y / this.belt(z);
		const door = 1 - smoothstep$2(Math.abs(z), .68, 1.56);
		const lower = (this.mpv ? .048 : .066) * (1 - smoothstep$2(h, .16, .39));
		const sculptCenter = this.mpv ? .48 : lerp(.4, .56, smoothstep$2(z, -1.1, 1.25));
		const sculpt = (this.mpv ? .018 : .058) * door * Math.exp(-(((h - sculptCenter) * (this.mpv ? 5.2 : 7)) ** 2));
		const shoulder = (this.mpv ? .028 : .052 + .028 * (1 - door)) * smoothstep$2(h, .79, 1.015);
		const arc = Math.hypot(Math.abs(z - (this.spec.axleCenterZ ?? 0)) - this.spec.wheelBaseHalf, y - this.spec.wheelRadius);
		const rearHaunch = this.mpv ? 0 : .022 * smoothstep$2(z, .55, 1.55) * (1 - smoothstep$2(z, 2.05, 2.65)) * smoothstep$2(h, .45, .9);
		const flare = (this.mpv ? .012 : .018) * (1 - smoothstep$2(arc, this.spec.wheelRadius + .046, this.spec.wheelRadius + .12));
		return this.w(z) + flare + rearHaunch - lower - sculpt - shoulder;
	}
	arch(z) {
		const d = Math.abs(Math.abs(z - (this.spec.axleCenterZ ?? 0)) - this.spec.wheelBaseHalf);
		const r = this.spec.wheelRadius + (this.mpv ? .044 : .042);
		if (d > r) return lerp(this.spec.wheelRadius, this.mpv ? .228 : .162, smoothstep$2(d, r, r + .024));
		return this.spec.wheelRadius + Math.sqrt(r * r - d * d);
	}
	point(x, y, z) {
		const a = Math.abs(z);
		const wrap = Math.pow(Math.abs(x / this.w(z)), this.mpv ? 3.5 : 3.1) * (this.mpv ? .195 : .315);
		const lip = (this.mpv ? .058 : .072) * (1 - smoothstep$2(y, .165, .34)) + (this.mpv ? .052 : .062) * smoothstep$2(y, this.belt(z) - .14, this.belt(z));
		const recess = z > 0 ? this.mpv ? .015 * (1 - smoothstep$2(Math.abs(x), .34, .68)) * smoothstep$2(y, .72, .85) * (1 - smoothstep$2(y, 1.02, 1.12)) : .048 * Math.exp(-(((y - .865) / .085) ** 2)) + .04 * (1 - smoothstep$2(y, .42, .58)) : (this.mpv ? .024 : .044) * (1 - smoothstep$2(y, .35, .52));
		return v$1(x, y, z - Math.sign(z) * (wrap + lip + recess) * smoothstep$2(a, this.l - .68, this.l));
	}
	side(sign, y, z, out = 0) {
		return this.point(sign * (this.sideWidth(y, z) + out), y, z);
	}
	top(x, z, out = 0) {
		const y = this.belt(z);
		const f = Math.abs(x) / this.sideWidth(y, z);
		const fenderMuscle = this.mpv ? .016 * Math.exp(-(((f - .7) * 6.5) ** 2)) * smoothstep$2(-z, 1.72, 2.2) * (1 - smoothstep$2(-z, 2.48, 2.72)) - .006 * (1 - smoothstep$2(f, 0, .52)) * smoothstep$2(-z, 1.76, 2.2) * (1 - smoothstep$2(-z, 2.5, 2.72)) : .072 * Math.exp(-(((f - .73) * 6.2) ** 2)) * smoothstep$2(-z, .95, 1.55) * (1 - smoothstep$2(-z, 2.35, 2.69)) * (1 - f ** 6) - .022 * (1 - smoothstep$2(f, 0, .58)) * smoothstep$2(-z, 1.02, 1.65) * (1 - smoothstep$2(-z, 2.38, 2.69));
		const ducktail = !this.mpv ? .026 * smoothstep$2(z, 2.28, 2.68) * (1 - smoothstep$2(f, .72, 1)) : 0;
		const p = this.point(x, lerp(this.deck(z), y, f ** 2.65) + fenderMuscle + ducktail, z);
		p.y += out;
		return p;
	}
	end(sign, x, y, out = 0) {
		const p = this.point(x, y, sign * this.l);
		p.z += sign * out;
		return p;
	}
	shell() {
		const { parts: b, l, mpv } = this;
		const zOf = (u) => lerp(-l, l, u);
		const splitY = (z) => mpv ? this.belt(z) - (.074 + .014 * smoothstep$2(z, -1.8, 1.2)) : this.belt(z);
		for (const sign of sides$1) {
			b.skin(this.paint, 92, 16, (u, t) => {
				const z = zOf(u);
				return this.side(sign, lerp(this.arch(z), splitY(z), t), z);
			});
			if (mpv) b.skin(this.accent, 68, 4, (u, t) => {
				const z = zOf(u);
				return this.side(sign, lerp(splitY(z), this.belt(z), t), z);
			});
			const z = sign * l;
			const bottom = mpv ? .228 : .162;
			b.skin(this.paint, 34, 22, (u, t) => {
				const y = lerp(bottom, splitY(z), t);
				return this.end(sign, (2 * u - 1) * this.sideWidth(y, z), y);
			});
			b.skin(this.accent, 34, 5, (u, t) => {
				const x = (2 * u - 1) * this.sideWidth(this.belt(z), z);
				const y = lerp(splitY(z), this.top(x, z).y, t);
				return this.end(sign, (2 * u - 1) * this.sideWidth(Math.min(y, this.belt(z)), z), y);
			});
			for (const axle of sides$1) {
				const center = (this.spec.axleCenterZ ?? 0) + axle * this.spec.wheelBaseHalf;
				const cut = (u) => center + (u * 2 - 1) * (this.spec.wheelRadius + .072);
				b.skin(this.seam, 44, 2, (u, t) => {
					const p = cut(u);
					return this.side(sign, this.arch(p) + .002, p, -.246 * t - .004);
				});
				b.line(this.paint, 40, .011, (u) => this.side(sign, this.arch(cut(u)) + .005, cut(u), .003));
				const radius = this.spec.wheelRadius;
				b.skin(this.seam, 28, 2, (u, t) => {
					const a = u * Math.PI, r = radius + .032;
					return v$1(sign * (.657 + .292 * t), radius + r * Math.sin(a), center + r * Math.cos(a));
				});
				b.skin(this.seam, 28, 1, (u, t) => {
					const a = Math.PI * u, r = radius + .076;
					return v$1(sign * .657, lerp(mpv ? .235 : .172, radius + r * Math.sin(a), t), center + r * Math.cos(a));
				});
			}
		}
		for (const [from, to] of [[-l, this.windshield], [this.hatch, l]]) b.skin(this.accent, 40, 20, (u, t) => {
			const z = lerp(from, to, t) + this.glassCurve(2 * u - 1, from < 0) * (from < 0 ? t : 1 - t);
			return this.top((u * 2 - 1) * this.sideWidth(this.belt(z), z), z);
		});
		b.box(this.seam, v$1(0, mpv ? .265 : .208, mpv ? 0 : .12), v$1(mpv ? 1.46 : 1.32, .082, 2 * l - (mpv ? .56 : 1.12)), .032);
	}
	get windshield() {
		return this.mpv ? -1.845 : -.965;
	}
	get hatch() {
		return this.mpv ? 2.695 : 2.3;
	}
	glassCurve(u, front) {
		return (front ? this.mpv ? -.148 : -.135 : this.mpv ? .012 : .095) * Math.max(0, 1 - Math.abs(u / .97) ** 2.6);
	}
	cabinSide(sign, z, t, out = 0) {
		const rearTaper = this.mpv ? 0 : .148 * smoothstep$2(z, .22, 2.18);
		const edge = this.sideWidth(this.belt(z), z) - .018 - rearTaper;
		const sill = this.top(edge, z).y;
		const h = Math.max(.001, this.roof(z) - sill);
		const rise = smoothstep$2(h, 0, .24);
		const crown = .052 * rise;
		const width = edge - h * (this.mpv ? .175 : .425) * t + Math.sin(Math.PI * t) * rise * .02;
		return this.point(sign * (width + out), lerp(sill, this.roof(z) - crown, t), z);
	}
	cabinTop(u, z, out = 0) {
		const e = this.cabinSide(1, z, 1);
		const height = (s, y) => lerp(this.roof(s), y, Math.abs(u) ** 2.75);
		const p = this.point(u * e.x, height(z, e.y) + out, z);
		const front = z < 0, edge = front ? this.windshield : this.hatch;
		const w = 1 - smoothstep$2(Math.abs(z - edge), 0, front ? .74 : this.mpv ? .12 : .46);
		if (w > 0) {
			const end = this.cabinSide(1, edge, 1);
			const joint = this.top(u * end.x, edge + this.glassCurve(u, front));
			const old = this.point(u * end.x, height(edge, end.y), edge);
			p.addScaledVector(joint.sub(old), w);
		}
		return p;
	}
	cabin() {
		const { parts: b, mpv } = this;
		const a = this.windshield, d = this.hatch;
		const zOf = (t) => lerp(a, d, t);
		const front = mpv ? -.98 : -.04, rear = mpv ? 2.52 : 1.54;
		const roofPanel = (from, to, mat, inset = 1, out = 0) => b.skin(mat, 22, 20, (u, t) => this.cabinTop(inset * (2 * u - 1), lerp(from, to, t), out));
		roofPanel(a, front, this.glass);
		if (mpv) {
			roofPanel(rear, d, this.privacyGlass);
			roofPanel(front, rear, this.accent);
		} else {
			const rearHalfU = (t) => lerp(.915, .74, t * t);
			b.skin(this.glass, 20, 14, (u, t) => {
				const z = lerp(rear, d, t);
				return this.cabinTop(rearHalfU(t) * (2 * u - 1), z, 0);
			});
			for (const sign of sides$1) b.skin(this.paint, 6, 14, (u, t) => {
				const z = lerp(rear, d, t);
				return this.cabinTop(sign * lerp(rearHalfU(t), 1, u), z, 0);
			});
			roofPanel(front, rear, this.glass);
		}
		if (mpv) {
			for (const sign of sides$1) b.line(this.seam, 30, .0022, (t) => this.cabinTop(sign * .7, lerp(-.68, 2.08, t), .002));
			for (const z of [
				-.68,
				1.46,
				2.08
			]) b.line(this.seam, 20, .0022, (u) => this.cabinTop((2 * u - 1) * .7, z, .002));
			const lidarBaseZ = -1.07;
			const lidarLen = .295;
			const lidarHalfW = .128;
			const lidarH = .062;
			b.skin(this.accent, 18, 12, (u, t) => {
				const ang = u * Math.PI;
				const z = lidarBaseZ + t * lidarLen;
				const taperW = lerp(1, .44, t ** 1.4) * (.4 + .6 * Math.sin(Math.min(1, t * 4.5) * Math.PI * .5));
				const taperH = Math.sin(Math.pow(t, .52) * Math.PI) * (1 - .16 * t);
				const x = Math.cos(ang) * lidarHalfW * taperW;
				const roofP = this.cabinTop(x / Math.max(.4, this.cabinSide(1, z, 1).x), z, .001);
				return v$1(x, roofP.y + Math.sin(ang) * (lidarH * .88) * Math.max(0, taperH), z);
			});
			b.skin(this.gloss, 18, 10, (u, t) => {
				const ang = u * Math.PI;
				const z = -1.074 + t * (lidarLen * .74);
				const taperW = lerp(.92, .52, t ** 1.2) * (.48 + .52 * Math.sin(Math.min(1, t * 5) * Math.PI * .5));
				const taperH = Math.sin(Math.pow(t, .44) * Math.PI);
				const x = Math.cos(ang) * (lidarHalfW * .9) * taperW;
				const roofP = this.cabinTop(x / Math.max(.4, this.cabinSide(1, z, 1).x), z, .006);
				return v$1(x, roofP.y + Math.sin(ang) * (lidarH * 1.05) * Math.max(0, taperH), z);
			});
			b.skin(this.gloss, 14, 6, (u, t) => {
				const s = u * 2 - 1;
				const x = s * (.102 * (1 - .1 * t));
				const z = -1.078 + t * .022 + s * s * .02;
				const roofP = this.cabinTop(x / Math.max(.4, this.cabinSide(1, z, 1).x), z, .005);
				const h = .052 * Math.sqrt(Math.max(0, 1 - s * s * .45));
				return v$1(x, roofP.y + .004 + t * h, z);
			});
		} else if (!b.reduced) for (let i = 0; i < 6; i++) b.line(this.seam, 14, 8e-4, (u) => this.cabinTop((2 * u - 1) * .68, 1.66 + .064 * i, -.002));
		for (const z of [front, rear]) b.line(this.gloss, 24, .0032, (u) => this.cabinTop(.93 * (2 * u - 1), z, -.002));
		for (const z of [a, d]) b.line(this.gloss, 34, .008, (u) => this.cabinTop((mpv ? 1 : .92) * (2 * u - 1), z, -.001));
		for (const sign of sides$1) {
			const window = (z, t, out = 0) => this.cabinSide(sign, z, t, out);
			b.skin(this.accent, 64, 2, (u, t) => {
				const z = zOf(u);
				const outerX = this.sideWidth(this.belt(z), z);
				const innerX = this.cabinSide(1, z, 0).x;
				return this.top(sign * lerp(outerX, innerX, t), z);
			});
			if (mpv) {
				const bSplit = -.18;
				b.skin(this.glass, 32, 8, (u, t) => window(lerp(a, bSplit, u), t));
				b.skin(this.privacyGlass, 48, 8, (u, t) => window(lerp(bSplit, d, u), t));
			} else b.skin(this.glass, 72, 8, (u, t) => window(zOf(u), t));
			const frame = mpv ? this.chrome : this.gloss;
			if (mpv) {
				b.skin(this.accent, 60, 4, (u, t) => this.cabinTop(sign * lerp(.908, 1, t), zOf(u), .004));
				b.skin(this.accent, 60, 3, (u, t) => window(zOf(u), lerp(.912, 1, t), .006));
				b.line(this.accent, 60, .013, (u) => window(zOf(u), 1, .004));
			} else {
				const roofSpan = (u) => lerp(a, rear, u);
				b.skin(this.seam, 36, 3, (u, t) => this.cabinTop(sign * lerp(.925, 1, t), roofSpan(u), .001));
				b.skin(this.seam, 36, 2, (u, t) => window(roofSpan(u), lerp(.945, 1, t), .002));
				b.line(this.seam, 42, .006, (u) => window(zOf(u), 1, .001));
			}
			const pillar = (bottom, top, width) => {
				b.skin(this.gloss, 4, 10, (u, t) => window(lerp(bottom, top, t) + (u - .5) * width, t, .005));
			};
			pillar(mpv ? -.18 : .39, mpv ? -.14 : .51, mpv ? .18 : .125);
			pillar(mpv ? 1.18 : 1.32, mpv ? 1.15 : 1.24, mpv ? .13 : .076);
			if (mpv) pillar(-1.26, -1.07, .036);
			const back = (t) => mpv ? 2.28 - .11 * t - .055 * (2 * t - 1) ** 8 : 1.72 - .22 * t - .18 * (2 * t - 1) ** 2;
			b.skin(this.accent, 24, 14, (u, t) => window(lerp(back(t), d, u), t, .01));
			if (mpv) {
				b.skin(this.accent, 14, 4, (u, t) => window(lerp(2.14, d + .02, u), lerp(.88, 1, t), .01));
				b.skin(this.chrome, 52, 2, (u, t) => window(lerp(a + .04, back(.04), u), .004 + t * .042, .009));
				b.skin(this.chrome, 48, 2, (u, t) => window(lerp(a + .09, back(.91), u), .882 + t * .042, .01));
				b.skin(this.chrome, 6, 18, (u, t) => {
					const tt = lerp(.004, .928, t);
					const bandW = .062 + .038 * Math.sin(t * Math.PI);
					return window(back(tt) - (1 - u) * bandW, tt, .012);
				});
			} else {
				b.line(frame, 48, .008, (u) => window(lerp(a, back(0), u), .005, .008));
				b.line(frame, 42, .008, (u) => window(lerp(a + .06, back(.92), u), .92, .009));
				b.line(frame, 20, .009, (t) => window(back(t * .92), t * .92, .009));
			}
			b.line(this.gloss, 26, .008, (u) => this.cabinTop(.92 * sign, lerp(a, front, u), .004));
			b.line(this.gloss, 22, .007, (u) => this.cabinTop(.92 * sign, lerp(rear, d, u), .003));
		}
		this.interior(a, d);
	}
	interior(a, d) {
		const b = this.parts;
		const liner = finish(1251101, .05, .84, "Interior");
		const fabric = finish(this.mpv ? 0x9b9488 : 2765112, .05, .64, "Seat");
		const buckle = finish(0xc42828, .2, .45);
		const base = this.mpv ? 1.315 : 1.045;
		b.skin(liner, 24, 34, (u, t) => {
			const f = 2 * u - 1, z = lerp(a + this.glassCurve(f, true), d + this.glassCurve(f, false), t);
			const p = this.top(f * (this.sideWidth(this.belt(z), z) - .023), z);
			const opening = smoothstep$2(z, a + .08, a + .45) * (1 - smoothstep$2(z, d - .67, d - .2));
			p.y -= .48 * opening * (1 - smoothstep$2(Math.abs(f), .765, 1));
			return p;
		});
		const frontSeat = this.mpv ? -.44 : .19;
		const seatRows = this.mpv ? [
			frontSeat,
			.72,
			1.78
		] : [frontSeat, 1.18];
		for (const side of sides$1) {
			const x = (this.mpv ? .405 : .365) * side;
			for (const z of seatRows) {
				const tilt = new THREE.Euler(.19, 0, 0);
				b.box(fabric, v$1(x, base - .15, z), v$1(.44, .54, .16), .07, tilt);
				b.box(fabric, v$1(x, base + (this.mpv ? .235 : .185), z + .045), v$1(.225, .165, .12), .044);
				b.box(fabric, v$1(x, base - .38, z - .24), v$1(.44, .11, .45), .046);
				if (!b.reduced) {
					for (const edge of sides$1) b.box(fabric, v$1(x + edge * .17, base - .128, z - .08), v$1(.094, .4, .086), .038, tilt);
					b.box(liner, v$1(x, base + .12, z + .035), v$1(.1, .12, .046), .018);
				}
			}
			if (!this.mpv && !b.reduced) b.box(buckle, v$1(side * .135, base - .29, 1.04), v$1(.042, .036, .048), .008);
		}
		if (this.mpv) {
			b.box(fabric, v$1(0, base + .2, 1.82), v$1(.21, .14, .115), .04);
			b.box(fabric, v$1(0, base - .15, 1.78), v$1(.36, .52, .15), .06, new THREE.Euler(.19, 0, 0));
		}
		const z = this.mpv ? -1.13 : -.44;
		b.box(liner, v$1(0, base - .055, z - .1), v$1(1.42, .178, .4), .075);
		b.box(liner, v$1(0, base - .265, z + .54), v$1(.24, .205, .88), .035);
		b.box(this.gloss, v$1(0, base + .03, z + .085), v$1(.32, .155, .02), .01, new THREE.Euler(-.26, 0, 0));
		b.add(this.gloss, new THREE.TorusGeometry(.135, .015, 6, 20).rotateX(-.28).translate(this.mpv ? -.405 : -.365, base + .035, z + .16));
		const mirrorZ = z + .205, mirrorY = this.roof(mirrorZ) - .12;
		b.box(this.gloss, v$1(0, mirrorY, mirrorZ), v$1(.23, .062, .034), .015);
		b.box(this.gloss, v$1(0, mirrorY + .065, mirrorZ - .008), v$1(.028, .1, .032), .008);
		b.box(this.alloy, v$1(0, mirrorY, mirrorZ + .016), v$1(.21, .052, .003), .001);
	}
	doors() {
		const { parts: b, mpv } = this;
		const breaks = mpv ? [
			-1.45,
			-.18,
			1.18
		] : [
			-.78,
			.4,
			1.45
		];
		const base = mpv ? .305 : .268;
		const sill = this.spec.wheelBaseHalf - this.spec.wheelRadius - .042;
		const offset = this.spec.axleCenterZ ?? 0;
		for (const sign of sides$1) {
			for (const seam of breaks) b.line(this.seam, 24, .0022, (t) => {
				const z = mpv ? seam + (seam < -1 ? .06 : .008) * (1 - t) ** 2 : seam > 1 ? seam - .4 * (1 - smoothstep$2(t, 0, .89)) + .065 * Math.sin(t * Math.PI) : seam - .01 * Math.sin(t * Math.PI) + .02 * (1 - t);
				const bottom = Math.max(this.arch(z), base);
				return this.side(sign, lerp(bottom, this.belt(z), t), z, .0015);
			});
			b.line(this.seam, 30, .0028, (t) => this.side(sign, base, offset + lerp(-sill, sill, t), .004));
			if (mpv) b.skin(this.chrome, 28, 3, (u, t) => {
				const z = offset + lerp(-sill, sill, u);
				const y = lerp(.272, .302, t);
				return this.side(sign, y, z, .008 + .012 * Math.sin(Math.PI * t));
			});
			else {
				b.skin(this.gloss, 28, 3, (u, t) => {
					const z = offset + lerp(-sill, sill, u);
					const y = lerp(.164, lerp(.222, .244, u), t);
					return this.side(sign, y, z, .008 + .016 * Math.sin(Math.PI * t));
				});
				b.skin(this.gloss, 14, 2, (u, t) => {
					const z = lerp(2.14, 2.66, u);
					return this.side(sign, lerp(.164, .218, t), z, .006 + .008 * Math.sin(Math.PI * t));
				});
			}
			for (const z of mpv ? [-.39, .02] : [.16, 1.18]) {
				const y = this.belt(z) - (mpv ? .162 : .125);
				const angle = new THREE.Euler(0, sign * (z > 1 ? .05 : 0), -.03 * sign);
				if (mpv) {
					b.box(this.gloss, this.side(sign, y, z, .003), v$1(.014, .042, .255), .007, angle);
					b.box(this.chrome, this.side(sign, y + .01, z, .009), v$1(.016, .016, .248), .006, angle);
					b.box(this.paint, this.side(sign, y - .006, z, .008), v$1(.015, .016, .242), .005, angle);
				} else {
					b.box(this.seam, this.side(sign, y - .002, z, .001), v$1(.006, .022, .182), .005, angle);
					b.box(this.paint, this.side(sign, y + .005, z, .004), v$1(.01, .015, .184), .006, angle);
				}
			}
			if (sign === 1 || mpv) {
				const width = mpv ? .14 : .112, height = mpv ? .082 : .072;
				b.line(this.seam, 30, .0024, (t) => {
					const a = Math.PI * 2 * t;
					const rounded = (x) => Math.sign(x) * Math.abs(x) ** .4;
					return this.side(sign, (mpv ? 1.05 : .95) + height * rounded(Math.sin(a)), (mpv ? 2.01 : 2.12) + width * rounded(Math.cos(a)), .0018);
				});
			}
			if (!mpv) b.polygon(this.gloss, [
				[-1.06, .808],
				[-.788, .812],
				[-.788, .754],
				[-.96, .76]
			], (zPos, yPos) => this.side(sign, yPos, zPos, .008), {
				corner: .14,
				border: this.seam,
				radius: .003
			});
			else {
				b.box(this.gloss, this.side(sign, 1.045, -1.42, .01), v$1(.024, .036, .118), .012);
				b.box(this.chrome, this.side(sign, 1.045, -1.46, .018), v$1(.01, .014, .022), .004);
			}
			const z = mpv ? -1.22 : -.64;
			const y = this.belt(z) + (mpv ? .058 : .052);
			const housing = (mat, w, h, d, dy, dz) => {
				const geo = new THREE.SphereGeometry(1, 18, 10).scale(w, h, d).rotateY(.2 * sign);
				b.add(mat, geo.translate(sign * 1.015, y + dy, z + dz));
			};
			b.tube(this.gloss, [
				this.side(sign, y - .1, z - .06, -.03),
				v$1(sign * .955, y - .055, z - .01),
				v$1(sign * 1.008, y - .006, z)
			], .028);
			housing(this.gloss, .125, .052, .074, -.004, .002);
			housing(this.accent, .124, .046, .072, .014, -.005);
			housing(this.alloy, .102, .04, .013, .003, .064);
			b.line(this.led, 10, .0028, (u) => v$1(sign * (.985 + .115 * u), y - .005, z - .07 + .022 * u ** 2));
		}
	}
	panel(sign, mat, y, height, lower, upper, out, center = 0) {
		const nx = Math.max(4, Math.ceil(32 * Math.max(lower, upper)));
		const ny = height > .14 ? 8 : 3;
		const at = (u, t, depth = out) => {
			const width = lerp(lower, upper, t) - .008 * (2 * t - 1) ** 6;
			return this.end(sign, center + width * (2 * u - 1), y + (t - .5) * height, depth);
		};
		this.parts.skin(mat, nx, ny, at);
		if (height > .09 && out > .008 && !("map" in mat && mat.map)) for (const edge of [0, 1]) {
			this.parts.skin(mat, nx, 1, (u, t) => at(u, edge, out * t));
			this.parts.skin(mat, ny, 1, (u, t) => at(edge, u, out * t));
		}
	}
	badges() {
		const { mpv } = this;
		const mark = mpv ? badge("MAEXTRO", "#1e242c", {
			width: 820,
			height: 140,
			fontSize: 78,
			weight: 700,
			letterSpacing: 32,
			metalness: .35,
			roughness: .24
		}) : badge("xiaomi", "#f5f8fa", {
			width: 768,
			height: 140,
			fontSize: 70,
			weight: 500,
			letterSpacing: 48,
			metalness: .35,
			roughness: .22
		});
		this.panel(1, mark, mpv ? 1.135 : .968, mpv ? .078 : .07, mpv ? .44 : .34, mpv ? .44 : .34, mpv ? .024 : .007);
		if (mpv) {
			this.panel(1, badge("尊界", "#eef3f7", {
				width: 400,
				height: 140,
				fontSize: 80,
				weight: 600,
				letterSpacing: 16
			}), .655, .072, .135, .135, .008, -.605);
			this.panel(1, badge("V800", "#eef3f7", {
				width: 400,
				height: 140,
				fontSize: 76,
				weight: 600,
				letterSpacing: 8
			}), .655, .072, .138, .138, .008, .605);
		}
		for (const sign of sides$1) {
			const y = mpv ? sign === 1 ? .912 : .445 : sign === 1 ? .362 : .422;
			const out = mpv ? .018 : sign > 0 ? .034 : .018;
			const plate = mpv ? badge(sign === 1 ? "V800" : "MAEXTRO V800", "#f4f7fa", {
				background: "#111419",
				border: "#c4cdd688",
				width: 768,
				height: 168,
				fontSize: sign === 1 ? 82 : 68,
				weight: 500,
				letterSpacing: sign === 1 ? 8 : 3,
				radius: 10
			}) : badge("xiaomi SU7", "#131921", {
				background: "#e9ecee",
				border: "#8a959e88",
				width: 768,
				height: 168,
				fontSize: 78,
				weight: 600,
				letterSpacing: 2,
				radius: 10
			});
			const halfW = mpv ? sign === 1 ? .245 : .268 : .258;
			const halfH = .074;
			const depth = this.end(sign, 0, y, out).z;
			const mount = (u, t, f) => {
				const p = this.end(sign, (2 * u - 1) * (halfW + .012), y + .16599999999999998 * (t - .5));
				p.z = lerp(p.z, depth, f);
				return p;
			};
			for (const edge of [0, 1]) {
				this.parts.skin(this.seam, 10, 1, (u, t) => mount(u, edge, t));
				this.parts.skin(this.seam, 6, 1, (u, t) => mount(edge, u, t));
			}
			this.parts.skin(this.seam, 1, 1, (u, t) => mount(u, t, 1));
			this.parts.skin(plate, 1, 1, (u, t) => v$1(sign * (2 * u - 1) * halfW, y + halfH * 2 * (t - .5), depth + sign * .003));
		}
		if (!mpv) {
			const logo = miBadge();
			this.parts.skin(logo, 5, 5, (u, t) => this.top((.5 - u) * .078, -2.478 + .076 * t, .006));
		}
	}
};
/** 平路上的底盘高度，展台与驾驶共用。射线悬架的静态压缩量约 7.3 cm。 */
const rideHeight = (spec) => spec.wheelRadius + spec.chassisSize.height * .22 + spec.suspensionRestLength - .073;
/** 轮心在底盘坐标系中运动，车身按静态悬挂高度安装。 */
var PlayerBody = class {
	reduced;
	root = new THREE.Group();
	wheels;
	tail;
	backup;
	spoiler;
	constructor(spec, damage, reduced) {
		this.reduced = reduced;
		const shell = new THREE.Group();
		shell.position.y = .006 - rideHeight(spec);
		new Body(spec, reduced).parts.build(shell);
		this.root.add(shell);
		damage.bind(shell, this.root);
		shell.traverse((mesh) => {
			if (!(mesh instanceof THREE.Mesh)) return;
			if (mesh.name === "Tail") this.tail = mesh.material;
			if (mesh.name === "Backup") this.backup = mesh.material;
		});
		this.wheels = new AlloyWheels(this.root, spec, reduced);
		if (spec.id === "su7") {
			const spoiler = this.spoiler = new THREE.Group();
			const blade = new Coachwork(reduced);
			const wingPaint = clearcoatFinish(bayBlue, .44, .24, 1, .045);
			wingPaint.envMapIntensity = 1.42;
			const wingTrim = clearcoatFinish(1119774, .55, .2, .9, .08);
			const wingPoint = (u, t, upper) => {
				const s = u * 2 - 1;
				const x = s * .725;
				const sweep = .048 * s * s;
				const droop = -.016 * s * s;
				const chord = lerp(.188, .132, Math.abs(s) ** 1.55);
				const z = (t - .48) * chord + sweep;
				const thickness = Math.sin(Math.pow(t, .6) * Math.PI) * .023 * (1 - .22 * Math.abs(s));
				const y = droop + (.012 * Math.sin(t * Math.PI) + .008 * t * t) + (upper ? thickness : -thickness * .82);
				return v$1(x, y, z);
			};
			blade.skin(wingPaint, 24, 6, (u, t) => wingPoint(u, t, true));
			blade.skin(wingTrim, 24, 5, (u, t) => wingPoint(u, t, false));
			blade.line(wingTrim, 24, .0045, (u) => wingPoint(u, 1, true).add(v$1(0, -.002, .002)));
			for (const side of sides$1) blade.box(wingTrim, v$1(side * .41, -.112, -.008), v$1(.028, .215, .062), .009, new THREE.Euler(.16, 0, -side * .07));
			blade.build(spoiler);
			shell.add(spoiler);
		}
	}
	update(prev, curr, alpha) {
		this.wheels.update(prev.wheels, curr.wheels, alpha);
		this.tail.emissiveIntensity = curr.braking ? 3.4 : .65;
		this.backup.emissiveIntensity = curr.reversing ? 2.6 : 0;
		if (this.spoiler) {
			const lift = smoothstep$2(lerp(prev.speedKmh, curr.speedKmh, alpha), 85, 125);
			this.spoiler.visible = lift > .035;
			this.spoiler.position.set(0, 1.032 + lift * .185, 2.51);
			const airBrake = curr.braking && lift > .35 ? .11 * lift : 0;
			this.spoiler.rotation.x = .08 - lift * .24 - airBrake;
		}
	}
};
// src/core/PlayerVehicles.ts
const PLAYER_VEHICLES = {
	"sedan-v1": DEFAULT_SEDAN_SPEC,
	police: {
		...DEFAULT_SEDAN_SPEC,
		id: "police",
		maxEngineForce: 6100,
		maxBrakeForce: 125,
		maxSpeedKmh: 260
	},
	su7: {
		...DEFAULT_SEDAN_SPEC,
		id: "su7",
		chassisSize: {
			width: 1.96,
			height: .7,
			length: 5.42
		},
		wheelBaseHalf: 1.535,
		axleCenterZ: .16,
		wheelTrackHalf: .827,
		wheelRadius: .382,
		massKg: 1550,
		maxEngineForce: 10600,
		maxBrakeForce: 185,
		maxSpeedKmh: 320,
		maxSteerRad: .49,
		steeringResponse: 1.5,
		highSpeedSteerScale: 1.22,
		frictionSlip: 2.25,
		sideFrictionStiffness: 1.8,
		chaseCameraOffset: {
			x: 0,
			y: 2.34,
			z: 7.75
		}
	},
	v800: {
		...DEFAULT_SEDAN_SPEC,
		id: "v800",
		chassisSize: {
			width: 2,
			height: .92,
			length: 5.5
		},
		wheelBaseHalf: 1.78,
		axleCenterZ: -.08,
		wheelTrackHalf: .84,
		wheelRadius: .409,
		massKg: 1950,
		maxEngineForce: 9400,
		maxSpeedKmh: 220,
		swayAboveKmh: 150,
		fragileBrakes: true,
		chaseCameraOffset: {
			x: 0,
			y: 2.82,
			z: 8.32
		}
	}
};
// src/render/views/SedanDisplays.ts
/** GLB 原有的两块屏幕共用一张小图。左侧为组合仪表，右侧是当前道路与里程。 */
var SedanDisplays = class {
	ctx;
	texture;
	material;
	lastSpeed = -1;
	lastTrip = -1;
	lastStatus = "";
	constructor() {
		const canvas = document.createElement("canvas");
		canvas.width = 1024;
		canvas.height = 220;
		this.ctx = canvas.getContext("2d");
		this.texture = new THREE.CanvasTexture(canvas);
		this.texture.flipY = false;
		this.texture.colorSpace = THREE.SRGBColorSpace;
		this.texture.anisotropy = 4;
		this.material = new THREE.MeshBasicMaterial({
			map: this.texture,
			toneMapped: false
		});
		this.update(80, 0, false);
	}
	update(kmh, meters, braking, vehicle = "sedan-v1", reversing = false, brakeFailed = false, simTime = 0, tireBlowout = false, skidding = false) {
		const speed = Math.round(kmh), trip = Math.round(meters / 10);
		const blink = brakeFailed || tireBlowout || skidding ? Math.floor(simTime * 5) % 2 : 0;
		const status = vehicle + (reversing ? "R" : "D") + (brakeFailed ? "!" : braking ? "B" : "") + (tireBlowout ? "T" : "") + (skidding ? "S" : "") + blink;
		if (speed === this.lastSpeed && trip === this.lastTrip && status === this.lastStatus) return;
		this.lastSpeed = speed;
		this.lastTrip = trip;
		this.lastStatus = status;
		const g = this.ctx;
		const white = "#f5fbff", dim = "#9fb0bd", gold = "#fbd955";
		const label = (text, x, y, size, color, italic = false) => {
			g.fillStyle = color;
			g.font = (italic ? "italic 700 " : "600 ") + size + "px \"Chakra Petch\",\"Bahnschrift\",sans-serif";
			g.fillText(text, x, y);
		};
		g.textBaseline = "middle";
		g.textAlign = "center";
		g.fillStyle = brakeFailed && blink ? "#2b090b" : "#090e15";
		g.fillRect(0, 0, 1024, 220);
		const drawArc = (from, to, r, stroke, color) => {
			g.beginPath();
			g.arc(312, 345, r, from, to);
			g.strokeStyle = color;
			g.lineWidth = stroke;
			g.stroke();
		};
		const maxScale = Math.ceil(PLAYER_VEHICLES[vehicle].maxSpeedKmh / 20) * 20;
		const angle = (v) => 1.5 * Math.PI + (v / maxScale - .5) * 1.92;
		drawArc(angle(0), angle(maxScale), 312, 10, brakeFailed ? "#571c22" : "#2b3743");
		const arcColor = brakeFailed ? blink ? "#ff2432" : "#b81d28" : speed >= 220 ? "#ff3c46" : speed > 160 ? "#ff7c3a" : gold;
		drawArc(angle(0), angle(Math.min(maxScale, speed)), 312, 10, arcColor);
		for (let i = 0; i <= maxScale; i += 10) {
			const a = angle(i);
			const primary = i % 40 === 0;
			drawArc(a - .003, a + .003, 297, primary ? 15 : 6, i >= 200 ? "#ff5b54" : i > 140 ? "#fd9260" : dim);
			if (primary) label("" + i, 312 + Math.cos(a) * 271, 345 + Math.sin(a) * 271, 18, i >= 200 ? "#ff8b80" : dim);
		}
		label("" + speed, 312, 130, 102, brakeFailed && blink ? "#ff9994" : speed >= 240 ? "#ffe169" : white, true);
		label("km/h", 166, 158, 23, dim);
		const gear = 1 + [
			38,
			76,
			118,
			162,
			208
		].filter((limit) => speed > limit).length;
		label(reversing ? "R" : vehicle === "su7" ? "D" : "D" + gear, 86, 85, 34, reversing ? gold : speed >= 200 ? "#ff8b60" : white);
		const badge = {
			"sedan-v1": "G2",
			police: "POLICE",
			v800: "V800",
			su7: "SU7"
		}[vehicle];
		label(badge, 535, 97, badge.length > 4 ? 21 : 28, brakeFailed ? "#ff645a" : vehicle === "su7" ? "#66e4ff" : "#7accad");
		if (brakeFailed) {
			g.fillStyle = blink ? "#e02424" : "#7a1414";
			g.fillRect(390, 136, 210, 44);
			g.strokeStyle = blink ? "#ffd859" : "#ff6b57";
			g.lineWidth = 3;
			g.strokeRect(390, 136, 210, 44);
			label("(!) BRAKE FAIL", 495, 159, 22, "#ffffff");
		} else if (braking) {
			g.strokeStyle = "#ff5448";
			g.lineWidth = 5;
			g.beginPath();
			g.arc(464, 161, 19, 0, Math.PI * 2);
			g.stroke();
			label("!", 464, 163, 26, "#ff5448");
		} else if (tireBlowout || skidding) {
			g.fillStyle = blink ? "#d97706" : "#78350f";
			g.fillRect(408, 140, 180, 38);
			label(tireBlowout ? "(!) TIRE FLAT" : "(!) ESP SLIP", 498, 160, 20, "#fff7cc");
		}
		g.save();
		g.beginPath();
		g.rect(624, 0, 400, 220);
		__clip(g);
		g.fillStyle = "#112329";
		g.fillRect(624, 0, 400, 220);
		g.translate(803, 126);
		g.rotate(-.28);
		for (let i = -4; i <= 4; i++) {
			g.fillStyle = "#1c333a";
			g.fillRect(i * 63, -240, 5, 480);
			g.fillRect(-320, i * 47, 640, 5);
		}
		g.fillStyle = "#254454";
		g.fillRect(-31, -250, 62, 500);
		g.fillStyle = "#507383";
		g.fillRect(-21, -250, 5, 500);
		g.fillStyle = "#6de0db";
		g.fillRect(9, -250, 9, 500);
		g.fillStyle = white;
		g.beginPath();
		g.moveTo(13, -22);
		g.lineTo(34, 20);
		g.lineTo(13, 12);
		g.lineTo(-8, 20);
		g.closePath();
		g.fill();
		g.restore();
		g.fillStyle = "#0d7150";
		g.fillRect(642, 16, 58, 44);
		g.fillStyle = "#c73630";
		g.fillRect(642, 16, 58, 9);
		label("G2", 671, 44, 24, white);
		if (brakeFailed) {
			g.fillStyle = blink ? "rgba(210, 28, 28, 0.94)" : "rgba(130, 18, 20, 0.9)";
			g.fillRect(624, 72, 400, 62);
			label("BRAKE LOST · COASTING", 824, 104, 24, "#fff4b8");
		}
		g.fillStyle = "#080e14df";
		g.fillRect(830, 163, 179, 47);
		label((trip / 100).toFixed(2) + " km", 920, 189, 28, white);
		this.texture.needsUpdate = true;
	}
};
/** 仅为游戏设计的虚构牌号。UV 沿用 glTF 左上角原点。 */
function plateTexture(text) {
	const canvas = document.createElement("canvas");
	canvas.width = 512;
	canvas.height = 162;
	const g = canvas.getContext("2d");
	g.fillStyle = "#114ea8";
	g.fillRect(0, 0, 512, 162);
	g.strokeStyle = "#e2ecf6";
	g.lineWidth = 5;
	g.beginPath();
	__roundRect(g,8, 8, 496, 146, 8);
	g.stroke();
	g.fillStyle = "#f9fcff";
	g.textAlign = "center";
	g.textBaseline = "middle";
	g.font = "bold 98px \"Bahnschrift\",\"Microsoft YaHei\",sans-serif";
	g.fillText(text, 256, 88, 450);
	for (const x of [52, 460]) {
		g.fillStyle = "#b6c3cb";
		g.beginPath();
		g.arc(x, 21, 6, 0, Math.PI * 2);
		g.fill();
	}
	const texture = new THREE.CanvasTexture(canvas);
	texture.colorSpace = THREE.SRGBColorSpace;
	texture.flipY = false;
	texture.anisotropy = 4;
	return texture;
}
// src/render/effects/PaintReflections.ts
/**
* PMREM 提供天空和间接光，车漆与玻璃再按反射方向投影近处的路缘、树带和洞内灯带。
* 使用沿路的世界坐标，以 50 m 为共同周期修正浮动原点偏移。无需每帧额外渲染六个立方体面。
*/
const paintReflections = `
  vec3 eyeToPanel = -normalize(vViewPosition);
  vec3 reflection = inverseTransformDirection(reflect(eyeToPanel,normal),viewMatrix);
  vec3 panel = cameraPosition - (vec4(vViewPosition,0.)*viewMatrix).xyz;
  panel.z -= originZ;
  float grazing = 1.-clamp(dot(-eyeToPanel,normal),0.,1.);
  float gloss = (.31+grazing*.43)*(1.-.65*amount);

  // 道路两侧的反光物。随观察角变化，窗玻璃和曲面的反射强度自然不同。
  float across = max(.018,abs(reflection.x));
  float side = sign(reflection.x);
  float treeDist = (21.5-side*panel.x)/across;
  vec2 trees = panel.zy + reflection.zy*treeDist;
  vec2 coord = vec2(fract((trees.x+6.25)/12.5),clamp(trees.y/10.,0.,1.));
  vec4 canopy = texture2D(treeStrip,vec2(.053+.464*coord.x,.505+.48*coord.y),1.45);
  float verge = canopy.a*smoothstep(.03,.25,across)*
    smoothstep(-1.,1.,trees.y)*(1.-smoothstep(8.9,10.,trees.y));
  float railDist = (side<0. ? panel.x-1.2 : 15.45-panel.x)/across;
  float height = panel.y+railDist*reflection.y;
  float guard = 1.-smoothstep(.14,.26,abs(height-.64));
  float rail = smoothstep(.09,.41,across)*guard;
  vec3 coat = mix(outgoingLight,outgoingLight*.37+canopy.rgb*.18,verge*gloss);
  coat += vec3(.14,.146,.15)*rail*gloss;

  // 反射光斑使用洞内灯具实际间隔与安装高度。
  vec2 ceiling = panel.xz+reflection.xz*(6.54-panel.y)/max(.001,reflection.y);
  float fixture = 1.-smoothstep(.15,.81,abs(abs(ceiling.x-8.4)-4.7));
  float strip = 1.-smoothstep(1.2,2.,abs(mod(ceiling.y+5.,10.)-5.));
  float light = fixture*strip*smoothstep(.18,.58,reflection.y);
  vec3 tunnelPaint = outgoingLight*vec3(.78,.76,.7)+vec3(.94,.8,.61)*light*gloss;
  outgoingLight = mix(coat,tunnelPaint,cover);
`;
// src/core/rng/SeededRandom.ts
/**
* 可复现的伪随机数（mulberry32）。
* 同一种子 + 同一输入序列 → 同一局面，便于复现 bug、写确定性测试和险情重试（architecture.md §9）。
*/
var SeededRandom = class {
	state;
	constructor(seed = 1) {
		this.state = seed >>> 0;
	}
	/** [0, 1) 均匀分布 */
	next() {
		let t = this.state = this.state + 0x6d2b79f5 >>> 0;
		t = Math.imul(t ^ t >>> 15, t | 1);
		t ^= t + Math.imul(t ^ t >>> 7, t | 61);
		return ((t ^ t >>> 14) >>> 0) / 4294967296;
	}
	/** [min, max) 均匀分布 */
	range(min, max) {
		return min + (max - min) * this.next();
	}
	/** 从数组中等概率取一个元素 */
	pick(items) {
		return items.length ? items[Math.floor(this.next() * items.length)] : void 0;
	}
	getState() {
		return this.state;
	}
	setState(state) {
		this.state = state >>> 0;
	}
};
// src/render/effects/BodyDamage.ts
/** 按车身坐标投影漆面磨痕，玻璃裂纹与浅凹陷。原始顶点及碰撞体保持不变。 */
var BodyDamage = class {
	trees;
	cover = { value: 0 };
	origin = { value: 0 };
	wear = new THREE.Vector4(0, 0, 0, 0);
	marks = damageTexture(false);
	cracks = damageTexture(true);
	windshield = new THREE.Mesh(new THREE.PlaneGeometry(.66, .43), new THREE.MeshBasicMaterial({
		transparent: true,
		map: this.cracks,
		depthWrite: false
	}));
	cracked = false;
	constructor(root, trees) {
		this.trees = trees;
		this.windshield.visible = false;
		root.add(this.windshield);
	}
	setView(inside, sedan) {
		this.windshield.visible = inside && this.cracked;
		if (!this.windshield.visible) return;
		if (sedan) {
			this.windshield.position.set(-.17, .35, -.5);
			this.windshield.rotation.x = .86;
		} else {
			this.windshield.position.set(-.11, .82, -.83);
			this.windshield.rotation.x = .32;
		}
	}
	bind(group, root) {
		root.updateWorldMatrix(true, true);
		const inv = root.matrixWorld.clone().invert();
		group.traverse((node) => {
			if (!(node instanceof THREE.Mesh) || !(node.material instanceof THREE.MeshStandardMaterial) || /wheel|interior|rim|tire|brakepad|brakedisc/i.test(node.name) || /wheel/i.test(node.parent?.name ?? "") || [
				"Trim",
				"Skin",
				"Seat",
				"Seat_Insert_Red",
				"Upholstery",
				"Mirror"
			].includes(node.material.name)) return;
			if (!node.name && node.material.emissive.getHex() !== 0) return;
			const glass = node.material.name === "Glass" || node.name === "BodyWindshield";
			const mat = node.material.clone();
			node.material = mat;
			const toCar = new THREE.Matrix4().multiplyMatrices(inv, node.matrixWorld);
			const fromCar = new THREE.Matrix3().setFromMatrix4(toCar).invert();
			const shiny = !!this.trees && (glass || mat.name === "Coachwork");
			mat.customProgramCacheKey = () => shiny ? "gloss-wear" : "wear";
			mat.onBeforeCompile = (shader) => {
				shader.uniforms.wear = { value: this.wear };
				shader.uniforms.toCar = { value: toCar };
				shader.uniforms.fromCar = { value: fromCar };
				shader.uniforms.scars = { value: glass ? this.cracks : this.marks };
				shader.uniforms.isWindow = { value: Number(glass) };
				shader.vertexShader = `
          uniform vec4 wear;
          uniform mat4 toCar;
          uniform mat3 fromCar;
          varying vec3 bodyPoint;
        ` + shader.vertexShader.replace("#include <begin_vertex>", `
          #include <begin_vertex>
          bodyPoint = (toCar * vec4(position,1.)).xyz;
          vec3 p = bodyPoint;
          float endWear = p.z < 0. ? wear.x : wear.y;
          float sideWear = p.x < 0. ? wear.z : wear.w;
          float fold = .86+.11*sin(p.x*18.)+.1*cos(19.*p.z+14.*p.y);
          float crown = smoothstep(1.23,2.12,abs(p.z))*(1.-smoothstep(.53,.89,abs(p.x)));
          vec3 dent = vec3(-sign(p.x) * sideWear * smoothstep(.52,.93,abs(p.x)) *
            (1. - smoothstep(.65,1.8,abs(p.z))) * .115,
            .062*crown*endWear*smoothstep(.08,.31,p.y),
            -sign(p.z) * endWear * smoothstep(1.32,2.25,abs(p.z)) * .22) * fold;
          transformed += fromCar * dent;
        `);
				shader.fragmentShader = `
          uniform vec4 wear;
          uniform sampler2D scars;
          uniform float isWindow;
          varying vec3 bodyPoint;
        ` + shader.fragmentShader.replace("#include <color_fragment>", `
          #include <color_fragment>
          vec3 p = bodyPoint;
          float endWear = p.z < 0. ? wear.x : wear.y;
          float sideWear = p.x < 0. ? wear.z : wear.w;
          float onEnd = smoothstep(1.18 - isWindow * .94,1.88 - isWindow * 1.1,abs(p.z)) * endWear;
          float onSide = smoothstep(.5,.86,abs(p.x)) * (1. - smoothstep(.9,1.7,abs(p.z))) * sideWear;
          float amount = max(onEnd,onSide);
          float horizontal = onEnd > onSide ? p.x : p.z;
          vec2 uvMark = vec2(horizontal*.44+.50,p.y*.98+.61);
          uvMark.y = mix(uvMark.y,p.y*.92+.12*abs(p.z)+.21,isWindow);
          vec4 mark = texture2D(scars,uvMark);
          float scar = mark.a * smoothstep(0.,.62,amount);
          diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.032,.035,.04),amount*.29);
          diffuseColor.rgb = mix(diffuseColor.rgb,mark.rgb,scar);
          diffuseColor.a = max(diffuseColor.a,isWindow*scar);
        `).replace("#include <roughnessmap_fragment>", `
          #include <roughnessmap_fragment>
          roughnessFactor = mix(roughnessFactor,.82,scar*.87);
        `);
				if (shiny) {
					shader.uniforms.treeStrip = { value: this.trees };
					shader.uniforms.cover = this.cover;
					shader.uniforms.originZ = this.origin;
					shader.fragmentShader = "uniform sampler2D treeStrip; uniform float cover; uniform float originZ;\n" + shader.fragmentShader.replace("#include <opaque_fragment>", paintReflections + "\n#include <opaque_fragment>");
				}
			};
		});
	}
	sync(damage) {
		const scale = (v) => Math.min(1, Math.sqrt(v / 75));
		this.wear.set(scale(damage.front), scale(damage.rear), scale(damage.left), scale(damage.right));
		this.cracked = damage.front >= 22;
		this.windshield.material.opacity = Math.min(.8, damage.front / 90);
	}
};
function damageTexture(glass) {
	const canvas = document.createElement("canvas");
	canvas.width = 768;
	canvas.height = 384;
	const ctx = canvas.getContext("2d");
	const rng = new SeededRandom(31);
	if (glass) {
		const cx = 308, cy = 154;
		const spokes = Array.from({ length: 19 }, (_, i) => (i + rng.range(-.3, .3)) * Math.PI * 2 / 19);
		ctx.lineCap = "round";
		for (const a of spokes) {
			let x = cx, y = cy;
			const steps = rng.range(7, 19);
			const bend = rng.range(-.019, .019);
			for (let j = 0; j < steps; j++) {
				const angle = a + rng.range(-.24, .24) + bend * j;
				const nx = x + Math.cos(angle) * rng.range(9, 23);
				const ny = y + Math.sin(angle) * rng.range(7, 15);
				ctx.beginPath();
				ctx.moveTo(x, y);
				ctx.lineTo(nx, ny);
				ctx.strokeStyle = j % 3 ? "#eaf7fbc2" : "#74909da6";
				ctx.lineWidth = 2.33 - j / 10;
				ctx.stroke();
				if (j > 1 && rng.next() < .3) {
					ctx.beginPath();
					ctx.moveTo(nx, ny);
					ctx.lineTo(nx + Math.cos(angle + .61) * 23, ny + Math.sin(angle + .61) * 19);
					ctx.lineWidth = .9;
					ctx.stroke();
				}
				x = nx;
				y = ny;
			}
		}
		for (let i = 0; i < 7; i++) {
			const radius = (i + 1) * 10;
			ctx.lineWidth = rng.range(.6, 1.6);
			ctx.strokeStyle = "#e5f4f9b0";
			for (const a of spokes) {
				if (rng.next() > 1 - i / 9) continue;
				ctx.beginPath();
				ctx.moveTo(cx + Math.cos(a) * radius, cy + Math.sin(a) * radius * .74);
				ctx.lineTo(cx + Math.cos(a + .39) * (radius + 3), cy + Math.sin(a + .39) * radius * .75);
				ctx.stroke();
			}
		}
	} else for (let i = 0; i < 14; i++) {
		const x = rng.range(72, 610), y = rng.range(90, 306);
		const slope = rng.range(-.22, .12);
		for (let j = 0; j < 19; j++) {
			const u = x + rng.range(-28, 30), v = y + rng.range(-12, 14);
			const length = rng.range(4, 83);
			ctx.strokeStyle = rng.pick([
				"#a5adb196",
				"#1d2325ba",
				"#5559588e",
				"#24272bef"
			]);
			ctx.lineWidth = rng.range(.45, 2.2);
			ctx.beginPath();
			ctx.moveTo(u, v);
			ctx.lineTo(u + length * .41, v + length * slope * .46 + rng.range(-1, 1));
			ctx.lineTo(u + length, v + length * slope);
			ctx.stroke();
		}
		for (let j = 0; j < 102; j++) {
			ctx.fillStyle = j % 3 ? "#282c30b9" : "#99a0a485";
			ctx.fillRect(x + rng.range(-16, 56), y + rng.range(-13, 13), rng.range(.7, 5), rng.range(.5, 2));
		}
	}
	const tex = new THREE.CanvasTexture(canvas);
	tex.colorSpace = THREE.SRGBColorSpace;
	return tex;
}
// src/render/views/CarView.ts
/** 计算奶蛙司机在车辆局部坐标系（CarView.root）下的端坐位置与缩放。 */
function driverSeatTransform(vehicle, mode, eye) {
	const spec = PLAYER_VEHICLES[vehicle];
	if (vehicle === "su7") return {
		position: [
			-.365,
			.4450400000000001 - rideHeight(spec),
			-.09
		],
		scale: .37
	};
	if (vehicle === "v800") return {
		position: [
			-.405,
			.67832 - rideHeight(spec),
			-.73
		],
		scale: .46
	};
	if (mode === "glb" && eye) {
		const scale = .38;
		return {
			position: [
				eye.x,
				eye.y - 2.18 * scale,
				eye.z - .06
			],
			scale
		};
	}
	return {
		position: [
			-.36,
			-.34,
			.08
		],
		scale: .36
	};
}
/**
* 玩家车辆视图（对应 doc/architecture.md §5.1 & §5.12）
* - 支持通过 xviewer ResourceManager + 站内 Draco 解码器加载写实 GLB 车模
* - 内置本地程序化简化蓝灰轿车，作为加载失败降级或一键切换对照（plan.md §8.2）
* - 座舱数字仪表读取与 HUD 完全同一份 speedKmh（plan.md T05）
*/
var CarView = class {
	root = new THREE.Group();
	contact = new THREE.Group();
	glbWrapper = new THREE.Group();
	fallbackGroup = new THREE.Group();
	cockpitRig = new THREE.Group();
	driverRig = new THREE.Group();
	driverFrog = new MilkFrogMesh();
	fallbackWheels = [];
	bodyDamage;
	displays = new SedanDisplays();
	plate = plateTexture("沪A·CD080");
	policePlate = plateTexture("沪A·0118警");
	patrolLights = new PoliceLights();
	reverseLamps = new THREE.Group();
	policePaint = [];
	vehicle = "sedan-v1";
	bodies = /* @__PURE__ */ new Map();
	body;
	reduced = false;
	rigs = [];
	inside = false;
	mirrorFeed;
	brakeMaterials = [];
	steeringWheelMesh = null;
	gaugeCanvas;
	gaugeCtx;
	gaugeTexture;
	lastGauge = "";
	glbReady = false;
	mode = "fallback";
	tmpPrevPos = new THREE.Vector3();
	tmpNextPos = new THREE.Vector3();
	tmpPrevQuat = new THREE.Quaternion();
	tmpNextQuat = new THREE.Quaternion();
	constructor(trees) {
		this.bodyDamage = new BodyDamage(this.root, trees);
		this.root.name = "PlayerCarRoot";
		this.root.add(this.glbWrapper);
		this.root.add(this.fallbackGroup);
		this.root.add(this.cockpitRig);
		this.driverRig.name = "MilkFrogDriverRig";
		this.driverRig.rotation.y = Math.PI;
		this.driverFrog.name = "MilkFrogDriver";
		this.driverRig.add(this.driverFrog);
		this.root.add(this.driverRig);
		this.root.add(this.patrolLights.root, this.reverseLamps);
		this.reverseLamps.visible = false;
		const reverse = new THREE.MeshBasicMaterial({
			color: 0xe1f6ff,
			toneMapped: false
		});
		for (const side of [-1, 1]) {
			const light = new THREE.Mesh(new RoundedBoxGeometry(.15, .036, .024, 2, .009), reverse);
			light.position.set(side * .46, -.025, 2.17);
			light.rotation.y = side * .14;
			this.reverseLamps.add(light);
		}
		this.gaugeCanvas = document.createElement("canvas");
		this.gaugeCanvas.width = 256;
		this.gaugeCanvas.height = 128;
		const ctx = this.gaugeCanvas.getContext("2d");
		if (!ctx) throw new Error("无法创建驾驶舱仪表 2D 画布上下文");
		this.gaugeCtx = ctx;
		this.gaugeTexture = new THREE.CanvasTexture(this.gaugeCanvas);
		this.gaugeTexture.colorSpace = THREE.SRGBColorSpace;
		this.redrawGauge(80);
		const mask = document.createElement("canvas");
		mask.width = 192;
		mask.height = 384;
		const pen = mask.getContext("2d");
		__shadowPatch(pen, mask.width, mask.height);
		const shadow = new THREE.Mesh(new THREE.PlaneGeometry(3, 6), new THREE.MeshBasicMaterial({
			map: new THREE.CanvasTexture(mask),
			transparent: true,
			depthWrite: false
		}));
		shadow.rotation.x = -Math.PI / 2;
		shadow.name = "ContactShadow";
		this.contact.add(shadow);
		this.root.add(this.contact);
		this.buildFallbackSedan();
		this.bodyDamage.bind(this.fallbackGroup, this.root);
		this.policePaint.push(bindPolicePaint(this.fallbackGroup, .731));
		this.buildCockpitInterior();
		this.positionDriver();
		this.setMode("fallback");
	}
	positionDriver() {
		const { position, scale } = driverSeatTransform(this.vehicle, this.mode, this.rigs[0]?.eye);
		this.driverRig.position.set(position[0], position[1], position[2]);
		this.driverRig.scale.setScalar(scale);
	}
	get isGlbLoaded() {
		return this.glbReady;
	}
	get currentMode() {
		return this.mode;
	}
	async loadGlbModel(viewer, url) {
		viewer.compiler.add(this.cockpitRig).catch((error) => console.warn("[Cockpit precompile]", error));
		try {
			const asset = await viewer.resources.load({ url });
			const holder = this.addModel(asset.scene);
			await viewer.compiler.add(holder);
			this.glbReady = true;
			this.positionDriver();
			this.setMode("glb");
			return true;
		} catch (err) {
			console.warn("[CarView] 写实 GLB 车模加载失败，已自动切换为本地简化车辆模型：", err);
			this.glbReady = false;
			this.setMode("fallback");
			return false;
		}
	}
	addModel(template) {
		const rig = new SedanRig(template, this.glbWrapper, this.bodyDamage, this.displays, this.plate);
		const paint = bindPolicePaint(rig.root, 0);
		const plates = [];
		rig.root.traverse((mesh) => {
			if (mesh instanceof THREE.Mesh && mesh.material.name === "Plate") plates.push(mesh.material);
		});
		this.policePaint.push((active) => {
			paint(active);
			for (const mat of plates) mat.map = active ? this.policePlate : this.plate;
		});
		this.rigs.push(rig);
		return rig.root;
	}
	/** 桌面和移动档共用车轮挂点，直接使用同一套物理姿态。 */
	addLightModel(template) {
		if (!this.glbReady || this.rigs.length > 1) return;
		try {
			this.addModel(template).visible = false;
		} catch (error) {
			console.warn("[CarView] 轻量车模不可用，保留已载入的主车。", error);
		}
	}
	setDetail(reduced) {
		this.reduced = reduced;
		if (this.body && this.body.reduced !== reduced) this.setVehicle(this.vehicle);
		const [high, low] = this.rigs;
		if (!high || !low) return;
		high.root.visible = !reduced;
		low.root.visible = reduced;
	}
	get cockpitEye() {
		return this.mode === "glb" ? this.rigs[0]?.eye : void 0;
	}
	setVehicle(id) {
		if (this.vehicle === id && (!this.body || this.body.reduced === this.reduced)) return;
		this.vehicle = id;
		for (const apply of this.policePaint) apply(id === "police");
		if (this.body) this.root.remove(this.body.root);
		this.body = void 0;
		if (id === "su7" || id === "v800") {
			const key = id + (this.reduced ? "-low" : "-high");
			this.body = this.bodies.get(key) ?? new PlayerBody(PLAYER_VEHICLES[id], this.bodyDamage, this.reduced);
			this.bodies.set(key, this.body);
			this.root.add(this.body.root);
		}
		const size = this.spec.chassisSize;
		this.contact.scale.set(size.width / 1.8, 1, size.length / 4.4);
		this.positionDriver();
		this.setCameraPerspective(this.inside);
	}
	get spec() {
		return PLAYER_VEHICLES[this.vehicle];
	}
	setMode(mode) {
		this.mode = this.glbReady ? mode : "fallback";
		this.positionDriver();
		this.setCameraPerspective(this.inside);
	}
	setCameraPerspective(isCockpit, inTransit = false) {
		this.inside = isCockpit;
		this.driverRig.visible = !inTransit && !isCockpit;
		this.patrolLights.root.visible = this.vehicle === "police" && !isCockpit && !inTransit;
		this.patrolLights.root.position.y = this.mode === "glb" ? .625 : .755;
		this.cockpitRig.visible = !inTransit && isCockpit && this.mode === "fallback";
		this.contact.visible = !isCockpit;
		if (this.body) this.body.root.visible = !inTransit && !isCockpit;
		this.glbWrapper.visible = !inTransit && this.mode === "glb" && (!this.body || isCockpit);
		this.fallbackGroup.visible = !this.body && !inTransit && !isCockpit && this.mode === "fallback";
		for (const rig of this.rigs) rig.setInside(isCockpit, this.mirrorFeed);
		this.bodyDamage.setView(isCockpit && !inTransit, this.mode === "glb");
	}
	/** 在加载遮罩下提交一次座舱绘制。部分显卡要到第一次 draw 才完成程序链接。 */
	warmCockpit(viewer) {
		const renderer = viewer.renderer;
		const scissor = renderer.getScissor(new THREE.Vector4());
		const clipped = renderer.getScissorTest();
		const wasCockpit = this.inside;
		try {
			this.setCameraPerspective(true);
			renderer.setScissor(0, 0, 2, 2);
			renderer.setScissorTest(true);
			renderer.render(viewer.scene, viewer.camera);
		} finally {
			renderer.setScissor(scissor);
			renderer.setScissorTest(clipped);
			this.setCameraPerspective(wasCockpit);
		}
	}
	setReflections(cover, s) {
		this.bodyDamage.cover.value = cover;
		this.bodyDamage.origin.value = (s + this.root.position.z) % 50;
	}
	syncDamage(damage) {
		this.bodyDamage.sync(damage);
	}
	syncPose(prev, curr, alpha, meters = 0, simTime = 0, reducedMotion = false, sirenActive = true) {
		this.tmpPrevPos.set(prev.position.x, prev.position.y, prev.position.z);
		this.tmpNextPos.set(curr.position.x, curr.position.y, curr.position.z);
		this.root.position.lerpVectors(this.tmpPrevPos, this.tmpNextPos, alpha);
		this.tmpPrevQuat.set(prev.rotation.x, prev.rotation.y, prev.rotation.z, prev.rotation.w);
		this.tmpNextQuat.set(curr.rotation.x, curr.rotation.y, curr.rotation.z, curr.rotation.w);
		this.root.quaternion.slerpQuaternions(this.tmpPrevQuat, this.tmpNextQuat, alpha);
		this.contact.position.y = .025 - this.root.position.y;
		this.contact.quaternion.copy(this.root.quaternion).invert();
		this.contact.rotateY(this.root.rotation.y);
		if (this.vehicle === "police") this.patrolLights.update(simTime, reducedMotion, 0, sirenActive, sirenActive);
		this.reverseLamps.visible = !!curr.reversing && (this.vehicle === "sedan-v1" || this.vehicle === "police");
		this.reverseLamps.position.z = this.mode === "glb" ? 0 : .085;
		if (this.driverRig.visible) {
			if (reducedMotion) {
				this.driverFrog.position.set(0, 0, 0);
				this.driverFrog.rotation.set(0, 0, 0);
			} else {
				const steer = THREE.MathUtils.lerp(prev.steerAngle, curr.steerAngle, alpha);
				this.driverFrog.rotation.z = THREE.MathUtils.clamp(-steer * .24, -.1, .1);
				this.driverFrog.rotation.y = THREE.MathUtils.clamp(steer * .3, -.14, .14);
				this.driverFrog.position.y = Math.sin(simTime * (4.5 + Math.min(curr.speedKmh, 240) * .025)) * .015;
			}
		}
		this.body?.update(prev, curr, alpha);
		for (const rig of this.rigs) if (rig.root.visible && this.glbWrapper.visible) rig.update(prev, curr, alpha);
		if (this.mode === "glb") {
			if (this.inside) this.displays.update(curr.speedKmh, meters, curr.braking, this.vehicle, curr.reversing, curr.brakeFailed, simTime, curr.tireBlowout, curr.skidding);
			return;
		}
		for (let i = 0; i < this.fallbackWheels.length && i < curr.wheels.length; i++) {
			const wheelGroup = this.fallbackWheels[i];
			const w = curr.wheels[i];
			wheelGroup.position.set(w.localPosition.x, w.localPosition.y, w.localPosition.z);
			wheelGroup.rotation.set(0, w.steering, 0);
			const tire = wheelGroup.children[0];
			if (tire) tire.rotation.x = w.rotation;
		}
		if (this.steeringWheelMesh) this.steeringWheelMesh.rotation.z = curr.steerAngle * 9;
		const emissiveIntensity = curr.braking ? 3.2 : .7;
		for (const mat of this.brakeMaterials) mat.emissiveIntensity = emissiveIntensity;
		const rounded = Math.round(curr.speedKmh);
		const blink = curr.brakeFailed || curr.tireBlowout || curr.skidding ? Math.floor(simTime * 5) % 2 : 0;
		const gauge = [
			this.vehicle,
			rounded,
			curr.reversing,
			curr.brakeFailed,
			curr.tireBlowout,
			curr.skidding,
			blink
		].join("-");
		if (gauge !== this.lastGauge) {
			this.lastGauge = gauge;
			this.redrawGauge(rounded, curr.reversing, curr.brakeFailed, blink === 1, curr.tireBlowout, curr.skidding);
		}
	}
	buildFallbackSedan() {
		const paintMat = new THREE.MeshStandardMaterial({
			name: "Coachwork",
			color: 3887459,
			metalness: .62,
			roughness: .28
		});
		const glassMat = new THREE.MeshStandardMaterial({
			color: 1450540,
			metalness: .2,
			roughness: .08,
			transparent: true,
			opacity: .78
		});
		const trimMat = new THREE.MeshStandardMaterial({
			color: 1580322,
			metalness: .3,
			roughness: .7
		});
		const headlightMat = new THREE.MeshStandardMaterial({
			color: 0xf6fbff,
			emissive: 0xeef7ff,
			emissiveIntensity: 1.2
		});
		const taillightMat = new THREE.MeshStandardMaterial({
			color: 0x991b1b,
			emissive: 0xff2a36,
			emissiveIntensity: .7
		});
		this.brakeMaterials.push(taillightMat);
		const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(1.86, .56, 4.46), paintMat);
		lowerBody.position.set(0, -.02, 0);
		lowerBody.castShadow = true;
		lowerBody.receiveShadow = true;
		this.fallbackGroup.add(lowerBody);
		const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.56, .48, 2.25), paintMat);
		cabin.position.set(0, .46, .14);
		cabin.castShadow = true;
		this.fallbackGroup.add(cabin);
		const frontGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.48, .66), glassMat);
		frontGlass.position.set(0, .44, -1);
		frontGlass.rotation.set(-.98, 0, 0);
		this.fallbackGroup.add(frontGlass);
		const rearGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.46, .64), glassMat);
		rearGlass.position.set(0, .44, 1.28);
		rearGlass.rotation.set(.96, Math.PI, 0);
		this.fallbackGroup.add(rearGlass);
		const tailStrip = new THREE.Mesh(new THREE.BoxGeometry(1.66, .08, .06), taillightMat);
		tailStrip.position.set(0, .1, 2.23);
		this.fallbackGroup.add(tailStrip);
		const leftLamp = new THREE.Mesh(new THREE.BoxGeometry(.36, .1, .06), headlightMat);
		leftLamp.position.set(-.64, .06, -2.23);
		const rightLamp = leftLamp.clone();
		rightLamp.position.x = .64;
		this.fallbackGroup.add(leftLamp, rightLamp);
		const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(1.82, .18, .12), trimMat);
		rearBumper.position.set(0, -.22, 2.21);
		this.fallbackGroup.add(rearBumper);
		const leftMirror = new THREE.Mesh(new THREE.BoxGeometry(.18, .1, .12), paintMat);
		leftMirror.position.set(-.98, .34, -.78);
		const rightMirror = leftMirror.clone();
		rightMirror.position.x = .98;
		this.fallbackGroup.add(leftMirror, rightMirror);
		const tireGeo = new THREE.CylinderGeometry(.34, .34, .24, 20);
		tireGeo.rotateZ(Math.PI / 2);
		const rimGeo = new THREE.CylinderGeometry(.21, .21, .255, 12);
		rimGeo.rotateZ(Math.PI / 2);
		const tireMat = new THREE.MeshStandardMaterial({
			color: 1645600,
			roughness: .85
		});
		const rimMat = new THREE.MeshStandardMaterial({
			color: 0xb7c2cc,
			metalness: .8,
			roughness: .25
		});
		for (let i = 0; i < 4; i++) {
			const wg = new THREE.Group();
			const spinGroup = new THREE.Group();
			const tire = new THREE.Mesh(tireGeo, tireMat);
			tire.castShadow = true;
			const rim = new THREE.Mesh(rimGeo, rimMat);
			spinGroup.add(tire, rim);
			wg.add(spinGroup);
			this.fallbackGroup.add(wg);
			this.fallbackWheels.push(wg);
		}
	}
	buildCockpitInterior() {
		const dashMat = new THREE.MeshStandardMaterial({
			color: 1778217,
			roughness: .78,
			metalness: .12
		});
		const pillarMat = new THREE.MeshStandardMaterial({
			color: 1383201,
			roughness: .85
		});
		const dash = new THREE.Mesh(new RoundedBoxGeometry(1.84, .42, .71, 3, .065), dashMat);
		dash.position.set(0, .176, -.99);
		this.cockpitRig.add(dash);
		const trim = new THREE.MeshStandardMaterial({
			color: 5858672,
			metalness: .7,
			roughness: .32
		});
		for (const side of [-1, 1]) {
			const door = new THREE.Mesh(new THREE.BoxGeometry(.12, .62, 1.3), dashMat);
			door.position.set(side * .81, .05, -.24);
			const strip = new THREE.Mesh(new THREE.BoxGeometry(.14, .012, 1.25), trim);
			strip.position.set(side * .81, .314, -.24);
			this.cockpitRig.add(door, strip);
		}
		const dashStrip = new THREE.Mesh(new THREE.BoxGeometry(1.6, .012, .024), trim);
		dashStrip.position.set(0, .273, -.636);
		this.cockpitRig.add(dashStrip);
		for (const x of [
			-.688,
			.113,
			.69
		]) {
			const width = x === .113 ? .304 : .14;
			const vent = new THREE.Mesh(new RoundedBoxGeometry(width, .067, .024, 2, .01), pillarMat);
			vent.position.set(x, .319, -.632);
			this.cockpitRig.add(vent);
			for (let i = -1; i <= 1; i++) {
				const slat = new THREE.Mesh(new THREE.BoxGeometry(width - .016, .003, .012), trim);
				slat.position.set(x, .319 + i * .016, -.621);
				this.cockpitRig.add(slat);
			}
		}
		const cowl = new THREE.Mesh(new RoundedBoxGeometry(.423, .22, .27, 4, .054), pillarMat);
		cowl.position.set(-.38, .45, -.902);
		cowl.rotation.x = -.21;
		this.cockpitRig.add(cowl);
		const leftPillar = new THREE.Mesh(new THREE.BoxGeometry(.08, .9, .08), pillarMat);
		leftPillar.position.set(-.78, .72, -.74);
		leftPillar.rotation.set(.42, 0, -.14);
		const rightPillar = leftPillar.clone();
		rightPillar.position.x = .78;
		rightPillar.rotation.z = .14;
		const roofBeam = new THREE.Mesh(new THREE.BoxGeometry(2.4, .14, .65), pillarMat);
		roofBeam.position.set(0, 1.22, -.32);
		this.cockpitRig.add(leftPillar, rightPillar, roofBeam);
		const gaugeMat = new THREE.MeshBasicMaterial({
			map: this.gaugeTexture,
			toneMapped: false
		});
		const gaugeMesh = new THREE.Mesh(new THREE.PlaneGeometry(.32, .16), gaugeMat);
		gaugeMesh.position.set(-.38, .48, -.739);
		gaugeMesh.rotation.x = -.24;
		this.cockpitRig.add(gaugeMesh);
		const wheelGroup = new THREE.Group();
		wheelGroup.position.set(-.38, .278, -.49);
		wheelGroup.rotation.x = -.26;
		const rim = new THREE.Mesh(new THREE.TorusGeometry(.165, .018, 12, 48), dashMat);
		const seam = new THREE.Mesh(new THREE.TorusGeometry(.151, .002, 5, 48), trim);
		seam.position.z = .012;
		const hub = new THREE.Mesh(new THREE.CylinderGeometry(.055, .055, .03, 16), pillarMat);
		hub.rotation.x = Math.PI / 2;
		const spokeH = new THREE.Mesh(new THREE.BoxGeometry(.3, .025, .02), pillarMat);
		const spokeV = new THREE.Mesh(new THREE.BoxGeometry(.028, .14, .02), pillarMat);
		spokeV.position.y = -.07;
		const accent = new THREE.Mesh(new THREE.TorusGeometry(.057, .003, 6, 32), trim);
		accent.position.z = .016;
		const mark = new THREE.Mesh(new THREE.BoxGeometry(.015, .035, .035), new THREE.MeshBasicMaterial({ color: 0xf5d94e }));
		mark.position.y = .165;
		wheelGroup.add(rim, seam, hub, spokeH, spokeV, accent, mark);
		for (const side of [-1, 1]) {
			const key = new THREE.Mesh(new RoundedBoxGeometry(.052, .039, .018, 2, .005), trim);
			key.position.set(side * .108, 0, .007);
			const rocker = new THREE.Mesh(new THREE.BoxGeometry(.035, .021, .005), pillarMat);
			rocker.position.set(side * .108, 0, .018);
			wheelGroup.add(key, rocker);
		}
		this.steeringWheelMesh = wheelGroup;
		this.cockpitRig.add(wheelGroup);
		this.cockpitRig.visible = false;
	}
	redrawGauge(speedKmh, reversing = false, brakeFailed = false, blink = false, tireBlowout = false, skidding = false) {
		const ctx = this.gaugeCtx;
		const w = this.gaugeCanvas.width;
		const h = this.gaugeCanvas.height;
		ctx.clearRect(0, 0, w, h);
		ctx.fillStyle = brakeFailed && blink ? "#2f0a0c" : "#0e161d";
		ctx.fillRect(0, 0, w, h);
		ctx.strokeStyle = brakeFailed ? blink ? "#ff3a30" : "#99221d" : "rgba(241, 248, 255, 0.35)";
		ctx.lineWidth = brakeFailed ? 4 : 2;
		ctx.strokeRect(4, 4, w - 8, h - 8);
		for (let i = 0; i <= 32; i++) {
			const a = Math.PI * (1.18 + .64 * i / 32);
			ctx.lineWidth = i % 4 ? 1 : 2;
			ctx.strokeStyle = i > 24 ? "#ff8e78" : "#83929c";
			ctx.beginPath();
			const outer = i % 4 ? 137 : 140;
			ctx.moveTo(w / 2 + Math.cos(a) * outer, h + 18 + Math.sin(a) * outer);
			ctx.lineTo(w / 2 + Math.cos(a) * 134, h + 18 + Math.sin(a) * 134);
			ctx.stroke();
		}
		const ratio = Math.min(1, speedKmh / PLAYER_VEHICLES[this.vehicle].maxSpeedKmh);
		ctx.strokeStyle = "rgba(255,255,255,0.14)";
		ctx.lineWidth = 6;
		ctx.beginPath();
		ctx.arc(w / 2, h + 18, 128, Math.PI * 1.18, Math.PI * 1.82);
		ctx.stroke();
		ctx.strokeStyle = brakeFailed ? "#ff3630" : speedKmh > 120 ? "#FF8E78" : "#F5D94E";
		ctx.beginPath();
		ctx.arc(w / 2, h + 18, 128, Math.PI * 1.18, Math.PI * (1.18 + .64 * ratio));
		ctx.stroke();
		ctx.fillStyle = "#FBFDFF";
		ctx.font = "italic 700 54px \"Chakra Petch\", \"Bahnschrift\", sans-serif";
		ctx.textAlign = "center";
		ctx.textBaseline = "middle";
		ctx.fillText(String(speedKmh), w / 2, h / 2 + 4);
		ctx.fillStyle = brakeFailed ? "#ff8070" : "#C0CBCF";
		ctx.font = "600 16px \"Chakra Petch\", sans-serif";
		ctx.fillText(brakeFailed ? "BRAKE FAIL" : tireBlowout ? "TIRE FLAT" : skidding ? "ESP SLIP" : "km/h", w / 2, h - 18);
		ctx.fillStyle = brakeFailed ? "#ff6045" : "#fbd955";
		ctx.fillText(brakeFailed ? "!" : reversing ? "R" : "D", 36, h / 2 + 4);
		this.gaugeTexture.needsUpdate = true;
	}
};
// src/core/world/HighwayConfig.ts
/**
* 中国双向六车道高速公路几何规范（对应 doc/plan.md §3.5 & architecture.md §5.2）
* 车辆沿 −Z 方向行驶（正向车道位于 +X 侧，对向车道位于 −X 侧）。
*/
const HIGHWAY_SPEC = {
	/** 单车道标准宽度（米） */
	laneWidth: 3.75,
	/** 每向行车道数量 */
	lanesPerDirection: 3,
	/** 应急车道宽度（米） */
	emergencyLaneWidth: 3,
	/** 中央隔离带总宽度（米） */
	medianWidth: 2.4,
	/** 单个流式道路分段长度（米） */
	chunkLength: 200,
	/** 前方预保留分段数（约 1.4 km） */
	chunksAhead: 7,
	/** 逆向驾驶时也要覆盖极速雾距（460 m）和后视镜范围。 */
	chunksBehind: 3,
	/** 浮动原点触发距离（米） */
	floatingOriginThreshold: 2e3
};
const CARRIAGEWAY_WIDTH = HIGHWAY_SPEC.lanesPerDirection * HIGHWAY_SPEC.laneWidth + HIGHWAY_SPEC.emergencyLaneWidth;
const TOTAL_ROAD_WIDTH = HIGHWAY_SPEC.medianWidth + CARRIAGEWAY_WIDTH * 2;
/**
* 返回正向第 laneIndex 条车道的横向中心 X 坐标（0=最内侧快车道, 1=中车道, 2=慢车道, 3=应急车道）
*/
function getForwardLaneCenterX(laneIndex) {
	const innerEdge = HIGHWAY_SPEC.medianWidth / 2;
	if (laneIndex === 3) return innerEdge + HIGHWAY_SPEC.lanesPerDirection * HIGHWAY_SPEC.laneWidth + HIGHWAY_SPEC.emergencyLaneWidth / 2;
	return innerEdge + (laneIndex + .5) * HIGHWAY_SPEC.laneWidth;
}
// src/core/world/BiomeTimeline.ts
const BIOMES = [
	"plain",
	"mountain",
	"suburb"
];
const BIOME_LENGTH = 4 * HIGHWAY_SPEC.chunkLength;
const BIOME_CYCLE_LENGTH = BIOMES.length * BIOME_LENGTH;
const TUNNEL_HALF_LENGTH = 5 * HIGHWAY_SPEC.chunkLength / 2;
const TUNNEL_CENTER_PHASE = 5 * HIGHWAY_SPEC.chunkLength + TUNNEL_HALF_LENGTH;
function smoothstep$1(x, edge0, edge1) {
	const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
	return t * t * (3 - 2 * t);
}
function biomeAt(s) {
	const i = Math.floor(s / BIOME_LENGTH);
	return BIOMES[(i % 3 + 3) % 3];
}
function biomeWeight(s, biome) {
	const blend = HIGHWAY_SPEC.chunkLength;
	const phase = (s % BIOME_LENGTH + BIOME_LENGTH) % BIOME_LENGTH;
	const edge = Math.min(phase, BIOME_LENGTH - phase);
	const u = Math.min(1, edge / blend);
	const k = .5 * (1 + u * u * (3 - 2 * u));
	if (biomeAt(s) === biome) return k;
	return biomeAt(phase < BIOME_LENGTH / 2 ? s - BIOME_LENGTH : s + BIOME_LENGTH) === biome ? 1 - k : 0;
}
/** 隧道覆盖度（0=洞外晴天，1=洞内深处），与 Scenery / SpeedFx / 隧道事故共用同一几何真源。 */
function tunnelCoverAt(s) {
	const phase = (s % BIOME_CYCLE_LENGTH + BIOME_CYCLE_LENGTH) % BIOME_CYCLE_LENGTH;
	return smoothstep$1(TUNNEL_HALF_LENGTH - Math.abs(phase - TUNNEL_CENTER_PHASE), -7, 12);
}
/** 返回距离当前里程 s 最近的“当前所在或即将进入”的隧道绝对里程范围。 */
function nextTunnelBounds(s) {
	const center = Math.floor(s / BIOME_CYCLE_LENGTH) * BIOME_CYCLE_LENGTH + TUNNEL_CENTER_PHASE;
	const chosenCenter = s <= center + TUNNEL_HALF_LENGTH + 15 ? center : center + BIOME_CYCLE_LENGTH;
	return {
		enterS: chosenCenter - TUNNEL_HALF_LENGTH,
		exitS: chosenCenter + TUNNEL_HALF_LENGTH,
		centerS: chosenCenter
	};
}
// src/core/world/StageTimeline.ts
const EXIT_METERS = [
	1e4,
	2e4,
	3e4
];
const RAMP_HALF_WIDTH = 3.8;
const RAMP_SLOPE = .044;
const ROAD_EDGE = TOTAL_ROAD_WIDTH / 2;
const GORE_WIDTH = 1.4;
const EXIT_SIGNS = [
	2e3,
	1e3,
	500,
	0
];
/** 分流区需要露天路面，预告牌也要避开隧道拱顶和桥梁。两个系统同取路段中心里程。 */
function exitSection(centerMeters, covered) {
	const reach = HIGHWAY_SPEC.chunkLength / 2 + 10;
	for (const exit of EXIT_METERS) {
		const gap = exit - centerMeters;
		if (gap > 2e3 + reach || gap < -300 - reach) continue;
		if (gap < 85 + reach || covered && EXIT_SIGNS.some((m) => Math.abs(gap - m) < 82)) return true;
	}
	return false;
}
/** 隧道是连续的整体；出口或预告牌占用其中一段时，整条隧道让开，避免悬空洞口。 */
function tunnelBlockedByInterchange(centerMeters) {
	for (const exit of EXIT_METERS) {
		if (centerMeters + TUNNEL_HALF_LENGTH >= exit - 85 - 10 && centerMeters - TUNNEL_HALF_LENGTH <= exit + 300 + 10) return true;
		if (EXIT_SIGNS.some((meters) => Math.abs(centerMeters - (exit - meters)) <= TUNNEL_HALF_LENGTH + 85)) return true;
	}
	return false;
}
/** 分流点为 0，正值沿出口方向。物理护栏、渲染和判定共用同一坐标。 */
function rampCenterX(offset) {
	return ROAD_EDGE + GORE_WIDTH + RAMP_HALF_WIDTH + offset * RAMP_SLOPE;
}
function rampOuterX(offset) {
	const outer = rampCenterX(0) + RAMP_HALF_WIDTH;
	return offset >= 0 ? outer + offset * RAMP_SLOPE : ROAD_EDGE + (outer - ROAD_EDGE) * Math.max(0, 1 + offset / 85);
}
// src/render/views/StaticBatch.ts
const box = new THREE.BoxGeometry();
const up = new THREE.Vector3(0, 1, 0);
const v = new THREE.Vector3();
const rotate = new THREE.Quaternion();
const rgb = new THREE.Color();
/** 共用材质的静态路具写入一个索引缓冲，避免为每根立柱单独分配网格与材质。 */
var StaticBatch = class {
	positions = [];
	colors = [];
	normals = [];
	uvs = [];
	indices = [];
	get empty() {
		return !this.indices.length;
	}
	vertex(p, c, u, t) {
		this.positions.push(p.x, p.y, p.z);
		this.colors.push(c.r, c.g, c.b);
		this.uvs.push(u, t);
	}
	add(shape, color, x, y, z, w = 1, h = 1, d = 1, rotation, repeatX = 1, repeatY = 1) {
		const start = this.positions.length / 3;
		const p = shape.getAttribute("position"), n = shape.getAttribute("normal"), uv = shape.getAttribute("uv");
		rgb.setHex(color);
		for (let i = 0; i < p.count; i++) {
			v.set(p.getX(i) * w, p.getY(i) * h, p.getZ(i) * d);
			if (rotation) v.applyQuaternion(rotation);
			v.x += x;
			v.y += y;
			v.z += z;
			this.vertex(v, rgb, uv.getX(i) * repeatX, uv.getY(i) * repeatY);
			v.set(n.getX(i) / w, n.getY(i) / h, n.getZ(i) / d).normalize();
			if (rotation) v.applyQuaternion(rotation);
			this.normals.push(v.x, v.y, v.z);
		}
		const index = shape.index;
		if (index) for (let i = 0; i < index.count; i++) this.indices.push(start + index.getX(i));
		else for (let i = 0; i < p.count; i++) this.indices.push(start + i);
	}
	box(color, x, y, z, w, h, d, yaw = 0, repeatX = 1, repeatY = 1) {
		this.add(box, color, x, y, z, w, h, d, yaw ? rotate.setFromAxisAngle(up, yaw) : void 0, repeatX, repeatY);
	}
	beam(color, a, b, width, depth = width) {
		const [x, y, z] = a;
		v.set(b[0] - x, b[1] - y, b[2] - z);
		const length = v.length();
		rotate.setFromUnitVectors(up, v.normalize());
		this.add(box, color, (x + b[0]) / 2, (y + b[1]) / 2, (z + b[2]) / 2, width, length, depth, rotate);
	}
	/** 四角按左下、右下、右上、左上的顺序给出，可选独立图集坐标及垂直色差。 */
	quad(a, b, c, d, bottom, top = bottom, u0 = 0, v0 = 0, u1 = 1, v1 = 1) {
		const first = this.positions.length / 3;
		this.vertex(v.fromArray(a), bottom, u0, v0);
		this.vertex(v.fromArray(b), bottom, u1, v0);
		this.vertex(v.fromArray(c), top, u1, v1);
		this.vertex(v.fromArray(d), top, u0, v1);
		v.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).cross(new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2])).normalize();
		for (let i = 0; i < 4; i++) this.normals.push(v.x, v.y, v.z);
		this.indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
	}
	geometry() {
		const geo = new THREE.BufferGeometry();
		geo.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
		geo.setAttribute("normal", new THREE.Float32BufferAttribute(this.normals, 3));
		geo.setAttribute("color", new THREE.Float32BufferAttribute(this.colors, 3));
		geo.setAttribute("uv", new THREE.Float32BufferAttribute(this.uvs, 2));
		geo.setIndex(this.indices);
		geo.computeBoundingSphere();
		return geo;
	}
	mesh(mat, layer = 0) {
		const result = new THREE.Mesh(this.geometry(), mat);
		result.layers.set(layer);
		return result;
	}
};
// src/render/views/RoadFurniture.ts
const length$1 = HIGHWAY_SPEC.chunkLength;
const mid = HIGHWAY_SPEC.medianWidth / 2;
const edge$1 = TOTAL_ROAD_WIDTH / 2;
const axis = getForwardLaneCenterX(1);
const steel$1 = 0xb3b5ae;
const frame = 7898243;
/** 同一截面沿道路连续拉伸。正反面共用压弯的波形板，折边朝向路面。 */
function barriers(outer = "all") {
	const group = new THREE.Group();
	const main = new StaticBatch(), posts = new StaticBatch(), studs = new StaticBatch();
	const metal = new THREE.MeshStandardMaterial({
		metalness: .42,
		roughness: .48,
		vertexColors: true,
		side: THREE.DoubleSide
	});
	const base = new THREE.MeshLambertMaterial({ vertexColors: true });
	const reflect = new THREE.MeshBasicMaterial({ vertexColors: true });
	const curbWidth = .19;
	if (outer !== "onlyRight") {
		main.box(6907481, 0, .065, 0, 2 * (mid - curbWidth + .01), .13, length$1);
		main.box(3622981, 0, .74, 0, .28, .12, length$1);
	}
	const profile = [
		-.027,
		.005,
		.052,
		.054,
		.004,
		-.017,
		.004,
		.054,
		.052,
		.005,
		-.027
	];
	for (const side of [-1, 1]) {
		if (outer === "onlyRight" && side < 0) continue;
		if (outer !== "onlyRight") {
			main.box(0xb4b0a4, side * (mid - curbWidth / 2), .112, 0, curbWidth, .22, length$1);
			main.box(8027506, side * (mid - .23), .28, 0, .17, .42, length$1);
		}
		const skipRight = side > 0 && outer === "skipRight";
		if (!skipRight) main.box(9868426, side * (edge$1 + .24), 0, 0, .56, .07, length$1);
		for (const inside of [true, false]) {
			if (inside ? outer === "onlyRight" : skipRight) continue;
			const dir = side * (inside ? 1 : -1);
			const x = side * (inside ? mid - .105 : edge$1 + .08);
			for (let i = 1; i < profile.length; i++) {
				const y0 = .475 + (i - 1) * .036;
				const a = x + dir * profile[i - 1], b = x + dir * profile[i];
				const tint = new THREE.Color(i === 1 || i === profile.length - 1 ? 6910319 : steel$1);
				main.quad([
					a,
					y0,
					-length$1 / 2
				], [
					a,
					y0,
					length$1 / 2
				], [
					b,
					y0 + .036,
					length$1 / 2
				], [
					b,
					y0 + .036,
					-length$1 / 2
				], tint);
			}
			for (let j = 0; j < length$1 / 4; j++) {
				const z = -length$1 / 2 + j * 4 + 2;
				posts.box(frame, x - dir * .155, .452, z, .156, .87, .16);
				studs.box(inside ? 0xe9b146 : 0xf2eee3, x + dir * .45, .026, z, .095, .03, .095);
				if (j % 2 === 0) {
					posts.box(3292220, x - dir * .12, .912, z, .15, .19, .055);
					studs.box(inside ? 0xffb83c : 0xf3f6ed, x - dir * .12, .921, z, .106, .116, .064);
				}
				if (!inside && j % 4 === 0) {
					posts.box(0xeef2f4, x - dir * .46, .56, z, .13, 1.12, .06);
					studs.box(2072421, x - dir * .46, .94, z, .135, .22, .07);
				}
			}
		}
	}
	for (let j = 0; outer !== "onlyRight" && j < length$1 / 1.6; j++) {
		const z = -length$1 / 2 + (j + .5) * 1.6;
		posts.box(3756103, 0, .47, z, .09, .76, .12);
		posts.box(1989701, 0, 1.195, z, .49, .85, .053, -.29);
		posts.box(4093528, 0, 1.595, z, .495, .053, .06, -.29);
	}
	const rails = main.mesh(metal);
	rails.receiveShadow = true;
	const supports = posts.mesh(base, 3);
	supports.receiveShadow = true;
	supports.castShadow = true;
	group.add(rails, supports, studs.mesh(reflect, 3));
	return group;
}
const legends = {
	plain: [
		"京沪高速",
		"上海方向",
		"Jinghu Expwy",
		"Shanghai"
	],
	mountain: [
		"青峰岭隧道",
		"保持车距",
		"Qingfengling Tunnel",
		"Keep Distance"
	],
	suburb: [
		"城北互通",
		"上海方向",
		"Chengbei Interchange",
		"Shanghai"
	]
};
function board(biome) {
	const canvas = document.createElement("canvas");
	canvas.width = 1536;
	canvas.height = 384;
	const g = canvas.getContext("2d");
	g.fillStyle = "#087151";
	g.fillRect(0, 0, 1536, 384);
	g.lineWidth = 8;
	g.strokeStyle = "#f6f6ed";
	g.beginPath();
	__roundRect(g,12, 12, 1512, 360, 21);
	g.stroke();
	g.fillStyle = "#bd2635";
	g.fillRect(71, 61, 193, 45);
	g.lineWidth = 5;
	g.strokeRect(71, 61, 193, 151);
	g.fillStyle = "#fffef7";
	g.textAlign = "center";
	g.font = "700 29px \"Microsoft YaHei\",sans-serif";
	g.fillText("国家高速", 168, 96);
	g.font = "700 87px Bahnschrift,sans-serif";
	g.fillText("G2", 168, 194);
	const [left, right, en1, en2] = legends[biome];
	g.font = "700 101px \"Microsoft YaHei\",\"PingFang SC\",sans-serif";
	g.fillText(left, 605, 151, 583);
	g.fillText(right, 1203, 151, 536);
	g.font = "600 46px \"Bahnschrift\",sans-serif";
	g.fillText(en1, 605, 220);
	g.fillText(en2, 1203, 220);
	for (const x of [
		256,
		768,
		1280
	]) {
		g.fillRect(x - 10, 265, 20, 56);
		g.beginPath();
		g.moveTo(x - 44, 298);
		g.lineTo(x, 345);
		g.lineTo(x + 44, 298);
		g.lineTo(x + 24, 298);
		g.lineTo(x, 317);
		g.lineTo(x - 24, 298);
		g.closePath();
		g.fill();
	}
	const map = new THREE.CanvasTexture(canvas);
	map.colorSpace = THREE.SRGBColorSpace;
	map.anisotropy = 4;
	return map;
}
function overheadSigns() {
	const frameParts = new StaticBatch();
	const column = new THREE.CylinderGeometry(.18, .225, 8.25, 12);
	for (const x of [.54, edge$1 + .83]) {
		frameParts.add(column, steel$1, x, 4.125, 0);
		frameParts.box(9671564, x, .58, 0, .82, 1.16, .94);
		for (const y of [
			1.18,
			6.85,
			7.87
		]) frameParts.box(frame, x, y, 0, .46, .1, .56);
	}
	for (const z of [-.26, .26]) {
		for (const y of [6.84, 7.86]) frameParts.box(steel$1, 8.4, y, z, 16.2, .12, .12);
		for (let j = 0; j < 16; j++) {
			const x = j + .46;
			frameParts.beam(0xa9aeab, [
				x,
				j % 2 ? 6.84 : 7.86,
				z
			], [
				x + 1,
				j % 2 ? 7.86 : 6.84,
				z
			], .081);
		}
	}
	frameParts.box(7371129, axis, 7.12, .49, 11.36, 2.9, .094);
	for (let i = -5; i <= 5; i++) frameParts.box(steel$1, axis + i, 7.12, .398, .084, 2.81, .096);
	const support = frameParts.mesh(new THREE.MeshStandardMaterial({
		vertexColors: true,
		metalness: .42,
		roughness: .54
	}), 3);
	support.castShadow = true;
	const panel = new THREE.PlaneGeometry(11.25, 2.82);
	const make = (biome) => {
		const group = new THREE.Group();
		const face = new THREE.Mesh(panel, new THREE.MeshBasicMaterial({
			map: board(biome),
			toneMapped: false
		}));
		face.position.set(axis, 7.12, .545);
		face.layers.set(3);
		group.add(support.clone(), face);
		return group;
	};
	return {
		plain: make("plain"),
		mountain: make("mountain"),
		suburb: make("suburb")
	};
}
/** 四张 3:1 宽幅海报共用全跨门架。画面以两根立柱为中心，覆盖行车道和应急车道。 */
function overheadBillboards(textures) {
	if (!textures.length) return [];
	const left = .54, right = edge$1 + .83;
	const centerX = (left + right) / 2, width = right - left, height = width / 3;
	const bottom = 4.35, top = bottom + height, centerY = (bottom + top) / 2;
	const parts = new StaticBatch();
	const column = new THREE.CylinderGeometry(.2, .25, top, 12);
	for (const x of [left, right]) {
		parts.add(column, steel$1, x, top / 2, 0);
		parts.box(9671564, x, .58, 0, .82, 1.16, .94);
		for (const y of [1.18, 4.109999999999999]) parts.box(frame, x, y, 0, .52, .12, .54);
	}
	for (const y of [4.47, top - .12]) parts.box(steel$1, centerX, y, 0, width, .22, .48);
	for (let j = 0; j < 8; j++) {
		const x = left + j * width / 8;
		parts.beam(frame, [
			x,
			j % 2 ? bottom : top,
			0
		], [
			x + width / 8,
			j % 2 ? top : bottom,
			0
		], .11);
	}
	parts.box(2634297, centerX, centerY, .38, width + .24, height + .24, .28);
	const support = parts.mesh(new THREE.MeshStandardMaterial({
		vertexColors: true,
		metalness: .42,
		roughness: .54
	}), 3);
	support.castShadow = true;
	const panel = new THREE.PlaneGeometry(width, height);
	return textures.map((map, index) => {
		const group = new THREE.Group();
		group.name = `BillboardPoster-${index}`;
		const face = new THREE.Mesh(panel, new THREE.MeshBasicMaterial({
			map,
			toneMapped: false
		}));
		face.name = "BillboardArtwork";
		face.position.set(centerX, centerY, .54);
		face.layers.set(3);
		group.add(support.clone(), face);
		return group;
	});
}
// src/render/views/ExitRamp.ts
const { chunkLength: chunkLength$3 } = HIGHWAY_SPEC;
const white = 0xf3f4e9;
const steel = 0xa6b0aa;
/** 按路牌距离缓存纹理。预告牌靠右悬臂安装，分流点门架横跨匝道。 */
function gantry(meters) {
	const group = new THREE.Group();
	const canvas = document.createElement("canvas");
	canvas.width = 1024;
	canvas.height = 320;
	const g = canvas.getContext("2d");
	g.fillStyle = "#07674e";
	g.fillRect(0, 0, 1024, 320);
	g.strokeStyle = "#fafff2";
	g.lineWidth = 8;
	g.beginPath();
	__roundRect(g,10, 10, 1004, 300, 18);
	g.stroke();
	g.fillStyle = "#fafff2";
	g.textAlign = "center";
	g.font = "700 124px \"Microsoft YaHei\",sans-serif";
	g.fillText("出口", 207, 167);
	g.font = "700 69px Bahnschrift,sans-serif";
	g.fillText("EXIT", 205, 257);
	g.font = "700 145px Bahnschrift,\"Microsoft YaHei\",sans-serif";
	g.fillText(meters ? meters >= 1e3 ? meters / 1e3 + " km" : "500 m" : "结算", 563, 208, 358);
	g.fillStyle = "#ffe96b";
	g.beginPath();
	g.moveTo(770, 211);
	for (const [x, y] of [
		[885, 96],
		[841, 96],
		[841, 55],
		[961, 55],
		[961, 175],
		[920, 175],
		[920, 130],
		[804, 245]
	]) g.lineTo(x, y);
	g.closePath();
	g.fill();
	const map = new THREE.CanvasTexture(canvas);
	map.colorSpace = THREE.SRGBColorSpace;
	map.anisotropy = 4;
	const width = meters ? 7.2 : 8.8;
	const face = new THREE.Mesh(new THREE.PlaneGeometry(width, width * .3125), new THREE.MeshBasicMaterial({
		map,
		toneMapped: false
	}));
	const pole = meters ? ROAD_EDGE + .28 : rampOuterX(0) + .3;
	const center = meters ? pole - 3.1 : rampCenterX(0);
	face.position.set(center, 6.8, .18);
	const frame = new StaticBatch();
	frame.box(5858661, center, 6.8, .08, width, width * .3125, .18);
	for (const x of meters ? [pole] : [ROAD_EDGE + .52, pole]) {
		frame.box(steel, x, 3.82, -.24, .24, 7.64, .24);
		frame.box(7634807, x, .48, -.24, .55, .96, .55);
	}
	for (const y of [6.08, 7.54]) frame.box(steel, center, y, -.2, width, .16, .15);
	group.add(frame.mesh(new THREE.MeshLambertMaterial({ vertexColors: true })), face);
	return group;
}
/** 以分流鼻端为原点。地面、导流标线和护栏分别合批。 */
function branch(asphalt) {
	const group = new THREE.Group();
	const road = new StaticBatch(), rail = new StaticBatch(), paint = new StaticBatch();
	const color = new THREE.Color(asphalt ? 0xfbfafa : 5527385);
	const inner = (s) => rampCenterX(s) - RAMP_HALF_WIDTH;
	road.quad([
		ROAD_EDGE,
		.01,
		85
	], [
		ROAD_EDGE + .001,
		.01,
		85
	], [
		rampOuterX(0),
		.01,
		0
	], [
		ROAD_EDGE,
		.01,
		0
	], color, color, 0, 0, 2, 20);
	road.quad([
		inner(0),
		.01,
		0
	], [
		rampOuterX(0),
		.01,
		0
	], [
		rampOuterX(300),
		.01,
		-300
	], [
		inner(300),
		.01,
		-300
	], color, color, 0, 0, 2, 75);
	const paving = road.mesh(new THREE.MeshLambertMaterial({
		map: asphalt ?? null,
		vertexColors: true
	}));
	paving.receiveShadow = true;
	function line(batch, tint, y, w, h, x0, s0, x1, s1) {
		batch.box(tint, (x0 + x1) / 2, y, -(s0 + s1) / 2, w, h, Math.hypot(x1 - x0, s1 - s0), -Math.atan2(x1 - x0, s1 - s0));
	}
	function side(xAt, from, to, dir) {
		const x0 = xAt(from), x1 = xAt(to);
		line(rail, steel, .69, .13, .34, x0, from, x1, to);
		line(rail, 6647921, .54, .15, .06, x0, from, x1, to);
		line(paint, white, .023, .17, .012, x0 + .38 * dir, from, x1 + .38 * dir, to);
		for (let s = from; s < to; s += 4) {
			const x = xAt(s) - .08 * dir;
			rail.box(6845042, x, .36, -s, .16, 1.28, .14);
			paint.box(dir < 0 ? white : 0xffcf45, x, .915, -s, .14, .13, .16);
		}
	}
	side(rampOuterX, -85, 0, -1);
	side(rampOuterX, 0, 300, -1);
	side(inner, 0, 300, 1);
	line(paint, white, .026, .14, .015, ROAD_EDGE, -36, inner(0), 0);
	for (let s = -29; s <= -3; s += 2.4) line(paint, white, .027, .22, .014, ROAD_EDGE, s, ROAD_EDGE + GORE_WIDTH * (1 + s / 36), s + .84);
	for (const s of [
		-53,
		-25,
		20,
		55,
		90,
		130,
		180,
		230
	]) {
		const x = s < 0 ? (ROAD_EDGE + rampOuterX(s)) / 2 : rampCenterX(s);
		const slope = s < 0 ? .053 : RAMP_SLOPE;
		line(paint, 0xffdc62, .025, .35, .012, x - 4 * slope, s - 4, x + 3 * slope, s + 3);
		for (const dir of [-1, 1]) line(paint, 0xffdc62, .026, .35, .012, x + dir, s, x + 3 * slope, s + 3);
	}
	const barrel = new THREE.CylinderGeometry(.32, .34, 1, 10);
	for (let i = 0; i < 4; i++) for (const dir of [-1, 1]) {
		const x = ROAD_EDGE + GORE_WIDTH / 2 + dir * .34, z = .76 - i * .75;
		rail.add(barrel, 0xf88017, x, .56, z, 1, 1.12, 1);
		for (const y of [.28, .72]) paint.add(barrel, white, x, y, z, 1.07, .16, 1.07);
		rail.add(barrel, 2436659, x, 1.14, z, 1.03, .08, 1.03);
	}
	group.add(paving, rail.mesh(new THREE.MeshLambertMaterial({ vertexColors: true })), paint.mesh(new THREE.MeshBasicMaterial({ vertexColors: true })));
	return group;
}
/** 仅在附近创建一套可复用的出口设施，回放跳转时直接根据米标定位。 */
var ExitRamp = class {
	asphalt;
	root = new THREE.Group();
	boards = /* @__PURE__ */ new Map();
	lane;
	fill;
	constructor(asphalt) {
		this.asphalt = asphalt;
	}
	overlapsSign(z) {
		return this.root.visible && EXIT_SIGNS.some((meters) => Math.abs(z - this.root.position.z - meters) < 85);
	}
	update(distance, playerZ, visibility) {
		this.root.visible = false;
		if (distance === null) return null;
		const exit = EXIT_METERS.find((d) => d - distance <= 2e3 + visibility && d - distance >= -300 - visibility);
		if (exit === void 0) return null;
		const gap = exit - distance;
		this.root.visible = true;
		this.root.position.z = playerZ - gap;
		for (const child of this.root.children) child.visible = false;
		for (const meters of EXIT_SIGNS) {
			if (Math.abs(gap - meters) > visibility) continue;
			let board = this.boards.get(meters);
			if (!board) {
				board = gantry(meters);
				board.position.z = meters;
				this.boards.set(meters, board);
				this.root.add(board);
			}
			board.visible = true;
		}
		if (gap > visibility + 85) return null;
		if (!this.lane) {
			this.lane = branch(this.asphalt);
			const rails = barriers("onlyRight");
			this.fill = [rails, rails.clone()];
			this.root.add(this.lane, ...this.fill);
		}
		this.lane.visible = true;
		return this.root.position.z;
	}
	/** 仅分流口横跨的分段缺右栏，补回两端未开口的部分。 */
	bridgeGap(sectionCenterZ) {
		if (!this.fill) return;
		const center = sectionCenterZ - this.root.position.z;
		const lo = center - chunkLength$3 / 2, hi = center + chunkLength$3 / 2;
		const place = (rail, from, to) => {
			rail.visible = true;
			rail.position.z = (from + to) / 2;
			rail.scale.z = (to - from) / chunkLength$3;
		};
		if (hi > 85) place(this.fill[0], 85, hi);
		if (lo < 0) place(this.fill[1], lo, 0);
	}
};
// src/render/views/Daylight.ts
/** 生成一张经纬图供主镜、后视镜和车漆反射共用。只在启动时生成一次。 */
function makeDaylight() {
	const width = 1024, height = 512;
	const pixels = new Uint8Array(width * height * 4);
	const rng = new SeededRandom(681);
	const lattice = Float32Array.from({ length: 65536 }, () => rng.range(0, 1));
	const at = (x, y) => lattice[((y & 255) << 8) + (x & 255)];
	const { lerp, smoothstep } = THREE.MathUtils;
	const noise = (x, y) => {
		const i = Math.floor(x), j = Math.floor(y);
		const u = smoothstep(x - i, 0, 1), v = smoothstep(y - j, 0, 1);
		return lerp(lerp(at(i, j), at(i + 1, j), u), lerp(at(i, j + 1), at(i + 1, j + 1), u), v);
	};
	const dx = new Float32Array(width), dz = new Float32Array(width);
	for (let x = 0; x < width; x++) {
		const phi = (x + .5) * 2 * Math.PI / width - Math.PI;
		dx[x] = Math.cos(phi);
		dz[x] = Math.sin(phi);
	}
	for (let y = 0; y < height; y++) {
		const angle = ((y + .5) / height - .5) * Math.PI;
		const h = Math.sin(angle), r = Math.cos(angle);
		const sky = Math.pow(Math.max(0, h), .62);
		const haze = smoothstep(h, -.1, -.008);
		const cloudBand = smoothstep(h, .07, .26) * (1 - smoothstep(h, .48, .94));
		for (let x = 0; x < width; x++) {
			const nx = dx[x] * r, nz = dz[x] * r;
			const p = (y * width + x) * 4;
			let red = lerp(78, 188, haze) - 133 * sky;
			let green = lerp(84, 209, haze) - 90 * sky;
			let blue = lerp(91, 220, haze) - 40 * sky;
			if (cloudBand > 0) {
				const u = 1.7 * nx / h, v = 2.4 * nz / h;
				const cloud = cloudBand * smoothstep(.52 * noise(u, v) + .27 * noise(2 * u, 2 * v) + .14 * noise(4 * u, 4 * v) + .07 * noise(8 * u, 8 * v), .45, .77) * .67;
				red = lerp(red, 242, cloud);
				green = lerp(green, 247, cloud);
				blue = lerp(blue, 250, cloud);
			}
			pixels[p] = red;
			pixels[p + 1] = green;
			pixels[p + 2] = blue;
			pixels[p + 3] = 255;
		}
	}
	const map = new THREE.DataTexture(pixels, width, height);
	map.mapping = THREE.EquirectangularReflectionMapping;
	map.colorSpace = THREE.SRGBColorSpace;
	map.minFilter = map.magFilter = THREE.LinearFilter;
	map.needsUpdate = true;
	return map;
}
// douyin-mini/build-src/LandscapeR160.ts
const textures = [
	"day-sky",
	"country-light",
	"asphalt",
	"asphalt-normal",
	"embankment",
	"roadside-trees",
	"billboard-gx-blue",
	"billboard-gx-red",
	"billboard-tts",
	"billboard-frog-group"
];
const HIGHWAY_FOG_END = 320;
const HIGHWAY_FOG_MAX = 460;
const haze = 0xc7d8e1;
async function loadLandscape(resolve) {
	const loader = new THREE.TextureLoader();
	const result = {};
	await Promise.all(textures.map(async (id) => {
		const url = resolve(id);
		if (!url) return;
		try {
			const map = await loader.loadAsync(url);
			if (id !== "asphalt-normal") map.colorSpace = THREE.SRGBColorSpace;
			if (id === "asphalt" || id === "asphalt-normal" || id === "embankment") {
				map.wrapS = map.wrapT = THREE.RepeatWrapping;
				map.anisotropy = id === "asphalt" ? 4 : 2;
			}
			result[id] = map;
		} catch {
			console.warn("[Landscape] Using built-in fallback for", id);
		}
	}));
	return result;
}
function skyHaze(material, map) {
	if (!map) return;
	const base = material.onBeforeCompile.bind(material);
	const program = material.customProgramCacheKey();
	material.customProgramCacheKey = () => program + "-skyHaze";
	material.onBeforeCompile = (shader, renderer) => {
		base(shader, renderer);
		shader.uniforms.horizon = { value: map };
		shader.vertexShader = "varying vec3 toHorizon;\n" + shader.vertexShader.replace("#include <fog_vertex>", `
      #include <fog_vertex>
      toHorizon = (modelMatrix * vec4(transformed, 1.)).xyz - cameraPosition;
    `);
		shader.fragmentShader = "uniform sampler2D horizon; varying vec3 toHorizon;\n" + shader.fragmentShader.replace("#include <fog_fragment>", `
        #include <fog_fragment>
        #if defined(USE_FOG) && !defined(FOG_EXP2)
          if (vFogDepth > fogFar * .45 && toHorizon.y > 0.) {
            vec3 ray = normalize(toHorizon);
            vec2 uvSky = vec2(.5 + atan(ray.z, ray.x) * .15915494, asin(ray.y) * .63661977);
            vec3 sky = linearToOutputTexel(texture2D(horizon, uvSky)).rgb;
            gl_FragColor.rgb += (sky - fogColor) * fogFactor * smoothstep(.45, 1., vFogDepth / fogFar);
          }
        #endif
      `);
	};
}
function dome(map) {
	const sphere = new THREE.SphereGeometry(95, 36, 14);
	const uv = sphere.getAttribute("uv");
	for (let i = 0; i < uv.count; i++) uv.setXY(i, 1 - uv.getX(i), Math.max(0, 2 * uv.getY(i) - 1));
	map.wrapS = THREE.RepeatWrapping;
	const sky = new THREE.Mesh(sphere, new THREE.MeshBasicMaterial({
		side: THREE.BackSide,
		depthWrite: false,
		fog: false,
		toneMapped: false,
		map
	}));
	sky.frustumCulled = false;
	sky.renderOrder = -10;
	sky.onBeforeRender = (_renderer, _scene, camera) => sky.matrixWorld.copyPosition(camera.matrixWorld);
	return sky;
}
/**
* r160 兼容日间光照与天空：
* - 移除 r165+ 才有的 shadow.intensity 和 scene.environmentIntensity
* - 统一限制阴影贴图 <= 1024，并复用 PMREM 烘焙环境贴图
*/
function daylight(scene, renderer, maps) {
	const lightMap = maps["country-light"] ?? makeDaylight();
	lightMap.mapping = THREE.EquirectangularReflectionMapping;
	if (maps["day-sky"]) {
		scene.background = new THREE.Color(haze);
		scene.add(dome(maps["day-sky"]));
	} else scene.background = lightMap;
	const fog = new THREE.Fog(haze, 53, 320);
	scene.fog = fog;
	if (typeof dy !== "undefined" && typeof dy?.platform?.bakeEnvMap === "function") {
		const pmrem = new THREE.PMREMGenerator(renderer);
		scene.environment = pmrem.fromEquirectangular(lightMap).texture;
		pmrem.dispose();
	} else {
		const pmrem = new THREE.PMREMGenerator(renderer);
		scene.environment = pmrem.fromEquirectangular(lightMap).texture;
		pmrem.dispose();
	}
	const ambient = new THREE.HemisphereLight(0xe3efff, 0xb7a898, 1);
	const sun = new THREE.DirectionalLight(0xfff0dc, 3.15);
	const shadow = sun.shadow;
	sun.castShadow = renderer.shadowMap.enabled;
	shadow.mapSize.set(1024, 1024);
	const size = 52;
	Object.assign(shadow.camera, {
		near: 15,
		far: 132,
		left: -26,
		right: size / 2,
		top: size / 2,
		bottom: -26
	});
	shadow.camera.updateProjectionMatrix();
	shadow.bias = -22e-5;
	shadow.normalBias = .018;
	shadow.radius = 2;
	scene.add(ambient, sun, sun.target);
	const offset = new THREE.Vector3(38.2, 48, 27.8);
	const right = new THREE.Vector3(offset.z, 0, -offset.x).normalize();
	const up = new THREE.Vector3().crossVectors(offset, right).normalize();
	function update(position, cover, s, speedKmh = 80, maxFar = 460) {
		const center = sun.target.position.set(position.x, 0, position.z - 11);
		const unit = size / shadow.mapSize.width;
		for (const axis of [right, up]) {
			const d = center.dot(axis);
			center.addScaledVector(axis, Math.round(d / unit) * unit - d);
		}
		sun.position.copy(center).add(offset);
		sun.target.updateMatrixWorld();
		sun.intensity = 3.15 * (1 - cover * .86);
		ambient.intensity = 1 - cover * .56;
		const targetFar = Math.min(maxFar, 320 + Math.max(0, speedKmh - 140) * .65);
		fog.far = THREE.MathUtils.lerp(fog.far, targetFar, .08);
		fog.color.setHex(haze).multiplyScalar(1 - cover * .58);
		if (scene.background instanceof THREE.Color) scene.background.setHex(haze).multiplyScalar(1 - cover * .58);
	}
	return {
		sun,
		ambient,
		fog,
		update
	};
}
// src/render/views/Pavement.ts
const periods = 13;
const { laneWidth, medianWidth, lanesPerDirection, chunkLength: chunkLength$2 } = HIGHWAY_SPEC;
/** 标线单独铺满横断面，纵向每块正好 13 个周期。虚实交界和石料纹理使用独立的采样尺度。 */
function markings() {
	const canvas = document.createElement("canvas");
	canvas.width = 2048;
	canvas.height = 1024;
	const g = canvas.getContext("2d");
	const unit = canvas.width / TOTAL_ROAD_WIDTH;
	const center = canvas.width / 2;
	const rng = new SeededRandom(377);
	const inner = medianWidth / 2;
	const shoulder = inner + lanesPerDirection * laneWidth;
	const stripe = (x, w, color, dashed = false) => {
		g.fillStyle = color;
		g.fillRect(x - w / 2, dashed ? 126 : 0, w, dashed ? 400 : canvas.height);
	};
	const gradient = (x, w, a, b, c) => {
		const fill = g.createLinearGradient(x - w / 2, 0, x + w / 2, 0);
		fill.addColorStop(0, a);
		fill.addColorStop(.5, b);
		fill.addColorStop(1, c);
		g.fillStyle = fill;
		g.fillRect(x - w / 2, 0, w, canvas.height);
	};
	stripe(center, canvas.width, "#4c5055");
	for (const side of [-1, 1]) {
		const at = (m) => center + side * m * unit;
		stripe(at(shoulder + 1.5), 3 * unit, "#555556");
		stripe(at(inner + .3), .6 * unit, "#525252");
		for (let i = 0; i < lanesPerDirection; i++) {
			const x = at(inner + (i + .5) * laneWidth);
			gradient(x, 3.6 * unit, "#a8a6a126", "#4d505200", "#b8b3a925");
			for (const offset of [-.84, .84]) {
				const pos = x + offset * unit;
				gradient(pos, unit * 1.42, "#181e2500", "#181e2527", "#181e2500");
				for (let j = 0; j < 25; j++) stripe(pos + rng.range(-.36, .36) * unit, rng.range(.3, 2.2), "#15191d0a");
			}
		}
		for (const m of [inner, TOTAL_ROAD_WIDTH / 2]) {
			gradient(at(m), unit * 2.2, "#443d3300", "#181b20ab", "#443d3300");
			gradient(at(m), unit * .6, "#181b2000", "#0e1319ac", "#181b2000");
		}
		stripe(at(inner + .21), unit * .16, "#efb638");
		for (let lane = 1; lane < lanesPerDirection; lane++) {
			const x = at(inner + lane * laneWidth);
			stripe(x + unit * .105, 2.4, "#25272860");
			stripe(x, unit * .155, "#e9e8e2", true);
		}
		stripe(at(shoulder), unit * .17, "#e3e2dc");
		stripe(at(shoulder + .135), unit * .027, "#414141");
		stripe(at(TOTAL_ROAD_WIDTH / 2 - .15), unit * .115, "#d4d2c8");
	}
	const tex = new THREE.CanvasTexture(canvas);
	tex.colorSpace = THREE.SRGBColorSpace;
	tex.wrapT = THREE.RepeatWrapping;
	tex.repeat.set(1, periods);
	tex.anisotropy = 8;
	return tex;
}
function pavement(maps) {
	const normalMap = maps["asphalt-normal"] ?? null;
	normalMap?.repeat.set(10, 65);
	const mat = new THREE.MeshStandardMaterial({
		map: markings(),
		vertexColors: true,
		roughness: .855,
		normalMap,
		normalScale: new THREE.Vector2(.43, .43)
	});
	const aggregate = maps.asphalt;
	if (aggregate) mat.onBeforeCompile = (shader) => {
		shader.uniforms.aggregate = { value: aggregate };
		shader.fragmentShader = "uniform sampler2D aggregate;\n" + shader.fragmentShader.replace("#include <map_fragment>", `
        #include <map_fragment>
        float stones = texture2D(aggregate,vMapUv*vec2(10.,5.)).r;
        float patches = texture2D(aggregate,vMapUv*vec2(2.44,16./13.)).g;
        float marking = smoothstep(0.22,0.66,diffuseColor.r);
        float variation = clamp((stones-.11)*4.3+(patches-.11)*1.92,-.57,.85);
        diffuseColor.rgb *= 1.+variation*(1.-marking*.62);
      `);
	};
	return mat;
}
/** 路面顶点色烘焙高架桥与隧道的遮光，关闭阴影时洞内灯池仍可见。 */
function roadSurface(section, portal) {
	const covered = section !== "open";
	const road = new THREE.PlaneGeometry(TOTAL_ROAD_WIDTH, chunkLength$2, section === "tunnel" ? 14 : 1, covered ? 100 : 1);
	road.rotateX(-Math.PI / 2);
	const p = road.getAttribute("position");
	const colors = new THREE.BufferAttribute(new Float32Array(3 * p.count), 3);
	for (let i = 0; i < p.count; i++) {
		const x = Math.abs(p.getX(i)), z = p.getZ(i);
		let k = 1, pool = 0;
		if (section === "bridge") k = .48 + .52 * THREE.MathUtils.smoothstep(Math.abs(z + 4.5), 6.3, 8.7);
		else if (section === "tunnel") {
			const half = chunkLength$2 / 2;
			const shade = portal === "entrance" ? 1 - THREE.MathUtils.smoothstep(z, half - 14, half) : portal === "exit" ? THREE.MathUtils.smoothstep(z, -half, -half + 14) : 1;
			pool = (1 - Math.cos(z * Math.PI / 5)) * .5 * shade * (.3 + .7 * Math.cos((x - 3.5) * Math.PI / 9.5) ** 2);
			k = 1 - shade * .31;
		}
		colors.setXYZ(i, k + pool * .61, k + pool * .52, k + pool * .29);
	}
	road.setAttribute("color", colors);
	return road;
}
// src/render/views/Crossings.ts
/** 预制箱梁、支座、检修栏杆和上方的隔离网。 */
function overpass(structure, fittings) {
	const pier = new THREE.CylinderGeometry(.89, .84, 7.4, 12);
	for (const side of [-1, 1]) {
		const x = 18.8 * side;
		for (const z of [-4, 4]) {
			structure.add(pier, 0xb7b4a7, x, 3, z);
			structure.box(8685185, x, 6.8, z, 2.52, .37, 2.07);
			structure.box(4475206, x, 7.05, z, 1.8, .24, 1.68);
		}
		structure.box(0xb4b2a9, x, 6.22, 0, 2.73, 1.12, 13.3);
		for (const y of [6.52, 6.63]) structure.box(7829878, x, y, 0, 2.76, .042, 13.36);
	}
	for (let z = -6; z <= 6; z += 2) {
		structure.box(9803151, 0, 7.67, z, 155, 1, 1.86);
		structure.box(7698291, 0, 7.25, z, 155, .12, 1.92);
	}
	structure.box(0xafa99e, 0, 8.32, 0, 155, .4, 14.7);
	for (const side of [-1, 1]) {
		const z = side * 7.19;
		structure.box(0xbdb9b0, 0, 8.97, z, 155, .95, .32);
		structure.box(7829871, 0, 8.64, z, 155, .072, .337);
		for (const y of [
			9.51,
			9.97,
			10.45
		]) fittings.box(4941409, 0, y, z, 155, .076, .083);
		for (let x = -64; x <= 64; x += 2) fittings.box(5662306, x, 9.96, z, .078, 1.05, .09);
		for (let x = -70; x <= 70; x += 5) fittings.box(7895416, x, 8.95, z, .036, 1, .36);
	}
}
/** 双孔隧道的内壁、拱顶与端墙使用同一截面。洞内的灯光、轮廓标和消防箱按里程布置。 */
function tunnel(shell, interior, lights, entrance, exit) {
	const span = HIGHWAY_SPEC.chunkLength;
	const half = span / 2;
	const portals = [entrance ? 1 : 0, exit ? -1 : 0].filter((end) => end !== 0);
	const wall = 0xb5b4aa;
	const masonry = new THREE.Color(wall);
	const soffit = new THREE.Color(2436145);
	const edge = new THREE.Color(4475726);
	shell.box(wall, 0, 5.3, 0, 2.26, 10.6, span);
	for (const side of [-1, 1]) {
		const axis = 8.4 * side;
		shell.box(wall, 16.7 * side, 5.3, 0, 2.06, 10.6, span);
		shell.box(7896947, axis, 9.85, 0, 18.6, 1.5, span);
		for (const end of portals) {
			shell.box(7830648, axis, 10.46, (half + .08) * end, 18.6, .26, .52);
			shell.box(9738129, axis, 9.17, (half + .014) * end, 18.6, .12, .13);
		}
		const crossSection = (i) => {
			const angle = i * Math.PI / 24;
			return {
				x: axis - 7.27 * Math.cos(angle),
				y: 4.25 + 3.35 * Math.sin(angle)
			};
		};
		for (let j = 0; j < 24; j++) {
			const a = crossSection(j), b = crossSection(j + 1);
			interior.quad([
				a.x,
				a.y,
				half
			], [
				b.x,
				b.y,
				half
			], [
				b.x,
				b.y,
				-half
			], [
				a.x,
				a.y,
				-half
			], j < 4 || j >= 20 ? edge : soffit);
			for (const z of portals.map((end) => half * end)) {
				shell.quad([
					a.x,
					a.y,
					z
				], [
					b.x,
					b.y,
					z
				], [
					b.x,
					10.6,
					z
				], [
					a.x,
					10.6,
					z
				], masonry);
				const lineZ = z + Math.sign(z) * .012;
				const band = new THREE.Color(5725786);
				shell.quad([
					a.x,
					a.y,
					lineZ
				], [
					b.x,
					b.y,
					lineZ
				], [
					b.x,
					b.y + .21,
					lineZ
				], [
					a.x,
					a.y + .21,
					lineZ
				], band);
			}
		}
		for (const offset of [-1, 1]) {
			const x = axis + offset * 7.25;
			interior.box(4080448, x, 2.11, 0, .071, 4.23, span);
			interior.box(8423044, x - .043 * offset, 2.19, 0, .048, 2.25, span);
			interior.box(1730145, x - .06 * offset, 3.44, 0, .06, .23, span);
			lights.box(0xe8bd59, x - .06 * offset, 1.13, 0, .06, .117, span);
			for (let i = -half + 2.5; i < half; i += 5) {
				interior.box(6318180, x - .081 * offset, 2.21, i, .03, 2.02, .044);
				lights.box(0xfff3c5, x - .071 * offset, 1.13, i, .052, .16, .43);
			}
			for (const i of [
				-75,
				-25,
				25,
				75
			]) {
				interior.box(3160381, x - .093 * offset, 2.03, i, .17, 1.49, 1.16);
				lights.box(0xb33a2c, x - .19 * offset, 2.03, i, .035, 1.24, 1);
				lights.box(0xf3efd6, x - .216 * offset, 2.25, i, .04, .16, .64);
			}
			const rail = axis + offset * 4.7;
			interior.box(3159352, rail, 6.72, 0, .53, .31, span);
			for (let i = -half + 5; i < half; i += 10) {
				lights.box(0xfff1c6, rail, 6.536, i, .35, .078, 3.2);
				lights.box(0xb7b4a5, rail + offset * .19, 6.512, i, .071, .083, 3.31);
			}
			for (let i = -half + 2.5; i < half; i += 5) interior.box(1580833, axis + offset * 2.42, 7.13, i, 3.35, .097, .17);
		}
		for (const end of portals) {
			const z = (half + .08) * end;
			for (const lane of [
				0,
				1,
				2
			]) {
				const x = side * getForwardLaneCenterX(lane);
				shell.box(1582628, x, 8.36, z, 1.1, .72, .12);
				const front = z + end * .1;
				if (end === side) {
					lights.box(5439404, x, 8.39, front, .084, .41, .048);
					for (const dir of [-1, 1]) lights.beam(5439404, [
						x,
						8.15,
						front
					], [
						x + dir * .23,
						8.37,
						front
					], .083);
				} else for (const dir of [-1, 1]) lights.beam(0xff4336, [
					x - dir * .206,
					8.154,
					front
				], [
					x + dir * .206,
					8.566,
					front
				], .095);
			}
			shell.box(4474953, side * 16.48, 2.12, z, 1.44, 4.24, .22);
			for (let i = 0; i < 6; i++) lights.box(0xf6c049, side * 16.48, .3 + i * .71, z + end * .125, 1.46, .34, .042);
		}
	}
}
// src/render/views/Scenery.ts
const length = HIGHWAY_SPEC.chunkLength;
const tunnelKey = 5;
const tunnelAt = (key) => key >= tunnelKey && key < 10;
const bridgeAt = (key) => key === 4 || key === 10;
const farmlandAt = (key) => key === 1 || key === 2;
/** 广告门架避开跨线桥，同时供道路两侧的树木预留净空。 */
const billboardOffset = (key) => key === 1 ? 0 : key === 4 ? 65 : key === 10 ? -65 : null;
/** 隧道口按绝对坐标过渡，回放和重试不依赖上一帧光照。 */
function tunnelCover(s) {
	return tunnelCoverAt(s);
}
var Scenery = class {
	surface;
	lining;
	windows = new THREE.MeshLambertMaterial({
		map: facade(),
		vertexColors: true
	});
	water = new THREE.MeshStandardMaterial({
		color: 5535863,
		roughness: .18,
		metalness: .34
	});
	marker = new THREE.MeshBasicMaterial({
		vertexColors: true,
		side: THREE.DoubleSide,
		toneMapped: false
	});
	constructor(concrete, sky) {
		skyHaze(this.windows, sky);
		this.surface = new THREE.MeshLambertMaterial({
			vertexColors: true,
			side: THREE.DoubleSide
		});
		this.lining = new THREE.MeshBasicMaterial({
			vertexColors: true,
			side: THREE.DoubleSide,
			toneMapped: false
		});
		detailSurface(this.surface, concrete, false);
		skyHaze(this.surface, sky);
		detailSurface(this.lining, concrete, true);
	}
	build(key) {
		const group = new THREE.Group();
		const biome = biomeAt((key + .5) * length);
		const rng = new SeededRandom(719 + key * 97);
		const near = new StaticBatch(), detail = new StaticBatch();
		const glass = new StaticBatch(), lights = new StaticBatch(), lining = new StaticBatch();
		if (biome === "plain") fields(near, detail, glass, rng, key);
		if (farmlandAt(key)) {
			const channel = new StaticBatch();
			paddyFields(near, detail, channel, key);
			group.add(channel.mesh(this.water));
		}
		if (biome === "suburb") city(near, detail, glass, rng);
		if (tunnelAt(key)) tunnel(near, lining, lights, key === tunnelKey, key === 9);
		if (bridgeAt(key)) overpass(near, detail);
		for (const [pieces, material, layer] of [
			[
				near,
				this.surface,
				0
			],
			[
				detail,
				this.surface,
				3
			],
			[
				glass,
				this.windows,
				0
			],
			[
				lights,
				this.marker,
				0
			],
			[
				lining,
				this.lining,
				0
			]
		]) {
			if (pieces.empty) continue;
			const mesh = pieces.mesh(material, layer);
			mesh.receiveShadow = material === this.surface;
			mesh.castShadow = pieces === near && (bridgeAt(key) || tunnelAt(key));
			group.add(mesh);
		}
		return group;
	}
};
function fields(near, detail, glass, rng, key) {
	for (const side of [-1, 1]) for (let i = 0; i < 5; i++) {
		const x = side * (farmlandAt(key) ? rng.range(68, 87) : rng.range(53, 77)), z = i * 38 - 76;
		const h = rng.pick([
			4.1,
			7.3,
			10.5
		]);
		glass.box(0xc4bfb2, x, h / 2 - .3, z, 14, h + 1, 17, 0, 1, h / 24);
		for (const dir of [-1, 1]) detail.beam(7949375, [
			x + dir * 7.6,
			h,
			z
		], [
			x,
			h + 2.7,
			z
		], .31, 18);
	}
	const tower = new THREE.CylinderGeometry(.13, .24, 14.6, 8);
	const poleX = 33;
	for (let j = 0; j < 4; j++) {
		const z = 100 - 50 * j;
		near.add(tower, 9342338, poleX, 6.6, z);
		detail.box(6317411, poleX, 13.3, z, 3.7, .16, .18);
		for (const dx of [
			-1.5,
			0,
			1.5
		]) {
			const x = poleX + dx;
			detail.box(4406327, x, 13.67, z, .17, .64, .17);
			if (key === 3 && j === 3) continue;
			const y = (i) => 13.95 - 1.63 * Math.sin(i * Math.PI / 8);
			for (let n = 0; n < 8; n++) detail.beam(3685433, [
				x,
				y(n),
				z - n * 6.25
			], [
				x,
				y(n + 1),
				z - (n + 1) * 6.25
			], .039);
		}
	}
}
/** 平原中间两段共用一片平整的田地，水面、田埂和机耕道跨分段衔接。 */
function paddyFields(land, rows, water, key) {
	const span = length - 24;
	const z = key === 1 ? -12 : 12;
	const rng = new SeededRandom(721 + key);
	for (const side of [-1, 1]) {
		water.box(0xffffff, side * 25.5, -.14, z, 4.4, .025, span);
		for (const x of [23.2, 27.8]) land.box(0xb2a890, side * x, -.15, z, .28, .65, span);
		land.box(0xc7ba90, side * 31.46, -.24, z, 6.99, .57, span);
		for (const x of [29.7, 31.52]) rows.box(9799531, side * x, .049, z, .31, .026, span);
		for (let j = 0; j < 8; j++) {
			const mid = z - span / 2 + 11 + j * 22;
			const crop = rng.pick([
				9547088,
				0xdac16c,
				0xb7bd59,
				9282135,
				0xdfbf6a
			]);
			const h = rng.range(.32, .74);
			land.box(8813132, side * 46.5, -.22, mid, 23, .61, 22);
			land.box(crop, side * 46.4, h / 2, mid, 22.3, h, 20.6);
			for (let i = 0; i < 13; i++) rows.box(crop, side * 46.4, h, mid + 1.54 * (i - 6), 22.41, .23, .94);
			if (j === 2 || j === 6) land.box(0xb3aa8c, side * 25.5, .21, mid, 5.85, .23, 2.6);
		}
	}
}
function city(near, detail, glass, rng) {
	for (const side of [-1, 1]) {
		const x = side * 16.45;
		near.box(0x9a9a8c, x, .6, 0, .27, 1.2, length);
		for (let j = 0; j < 5; j++) {
			near.box(j < 3 ? 6915463 : 9480621, x, 1.47 + j * .49, 0, .1, .5, length);
			near.box(0xb4b9b1, x, 1.71 + j * .49, 0, .14, .049, length);
		}
		for (let j = 0; j < 50; j++) {
			const z = j * 4 - 100;
			near.box(5005925, x, 2.47, z, .23, 2.74, .126);
			detail.box(0xb9bcb1, x - side * .123, 2.45, z, .052, 2.69, .069);
			detail.box(6384488, x, .65, z, .276, 1.03, .033);
		}
		for (let j = 0; j < 17; j++) {
			const w = rng.range(15, 27);
			const d = rng.range(14, 21);
			const h = rng.pick([
				28,
				33,
				45,
				54,
				60,
				73,
				85
			]);
			const towerX = side * (56 + j % 3 * 36 + rng.range(-5, 6));
			const z = -88 + Math.floor(j / 3) * 35 + rng.range(-5, 5);
			const tint = rng.pick([
				0xd7cebc,
				0xbdcbd1,
				0xd3d4d0,
				0xb6b4ac,
				0xa4b8be
			]);
			glass.box(tint, towerX, h / 2 - 1, z, w, h + 2, d, 0, Math.round(w / 14), Math.round(h / 24));
			detail.box(0xa8aca8, towerX, h + 1.12, z, w * .49, 2.2, d * .53);
			detail.box(0x989d99, towerX, h - .27, z, w + .62, .57, d + .62);
			for (const offset of [-.45, .36]) detail.box(tint, towerX + w * offset, h / 2, z, w * .072, h + .4, d + .32);
		}
	}
}
function facade() {
	const canvas = document.createElement("canvas");
	canvas.width = 256;
	canvas.height = 512;
	const ctx = canvas.getContext("2d");
	const rng = new SeededRandom(9032);
	ctx.fillStyle = "#e1e0db";
	ctx.fillRect(0, 0, 256, 512);
	for (let y = 0; y < 8; y++) {
		ctx.fillStyle = "#b4b4ac";
		ctx.fillRect(0, y * 64, 256, 4);
		for (let x = 0; x < 5; x++) {
			const u = 4 + x * 51, v = y * 64 + 9;
			ctx.fillStyle = "#364449";
			ctx.fillRect(u, v, 42, 40);
			ctx.fillStyle = rng.pick([
				"#7d9199",
				"#4d5b60",
				"#bbc2c4",
				"#899da8",
				"#55666b"
			]);
			ctx.fillRect(u + 2, v + 4, 38, 34);
			ctx.fillStyle = "#b6b8b5";
			ctx.fillRect(u + 22, v, 2, 40);
			ctx.fillStyle = "#939897";
			ctx.fillRect(u - 1, v + 40, 45, 4);
		}
	}
	const tex = new THREE.CanvasTexture(canvas);
	tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
	tex.colorSpace = THREE.SRGBColorSpace;
	return tex;
}
/** 路具和隧道共用石料细纹。按几何坐标烘入接地暗部、渗水痕迹与壁面灯光，镜中使用同一光照。 */
function detailSurface(mat, texture, tunnel) {
	mat.customProgramCacheKey = () => "concrete-" + tunnel + "-" + !!texture;
	mat.onBeforeCompile = (shader) => {
		shader.vertexShader = "varying vec3 point;\n" + shader.vertexShader.replace("#include <begin_vertex>", `
      #include <begin_vertex>
      point = position;
    `);
		shader.uniforms.concrete = { value: texture };
		const grit = texture ? `
      vec2 coord = vec2(point.z+point.x,point.y+point.x*.45);
      float stone = texture2D(concrete,coord*.22).r;
      float streak = texture2D(concrete,coord*vec2(.045,.006)).r;
      diffuseColor.rgb *= clamp(1.+(stone-.11)*1.1+(streak-.11)*1.32,.66,1.24);
    ` : "";
		const shade = tunnel ? `
      vec2 d = vec2(abs(abs(abs(point.x)-8.4)-4.7),abs(mod(point.z,10.)-5.));
      float strip = max(0.,1.-smoothstep(1.2,5.,d.y));
      float arc = smoothstep(3.4,6.5,point.y);
      float halo = max(0.,1.-smoothstep(.17,2.6,d.x))*arc;
      float warm = strip*(.32+.68*halo);
      float ceiling = 1.-smoothstep(.08,.29,abs(mod(point.z,5.)-2.5));
      float tile = 1.-smoothstep(.007,.021,abs(mod(point.y,.30)-.15));
      diffuseColor.rgb *= mix(.36,.28,arc)+warm*.86;
      diffuseColor.rgb *= 1.-mix(.17*tile,.26*ceiling,arc);
      diffuseColor.rgb += vec3(1.,.85,.63)*(.015*warm+.17*halo*pow(strip,3.));
    ` : `
      diffuseColor.rgb *= mix(.46,1.,smoothstep(.0,1.8,point.y));
    `;
		shader.fragmentShader = "varying vec3 point; uniform sampler2D concrete;\n" + shader.fragmentShader.replace("#include <color_fragment>", "#include <color_fragment>\n" + grit + shade);
	};
}
// src/render/views/Terrain.ts
const { chunkLength: chunkLength$1 } = HIGHWAY_SPEC;
const cycle = BIOME_LENGTH * BIOMES.length;
const { sin, cos, abs, PI } = Math;
const { smoothstep } = THREE.MathUtils;
const distances = [
	TOTAL_ROAD_WIDTH / 2,
	15.93,
	16.43,
	17.9,
	20,
	22,
	25,
	29,
	34,
	39,
	45,
	51,
	58,
	66,
	75,
	85,
	97,
	110,
	125,
	142,
	160,
	181,
	203,
	229,
	261,
	300,
	350
];
function terrainHeight(x, s) {
	const u = s * 2 * PI / cycle;
	const d = abs(x);
	const bank = smoothstep(d, 16, 24);
	const valley = smoothstep(d, 22, 76);
	const peaks = .69 + .16 * sin(8 * u - x * .031) + .09 * cos(14 * u + x * .037) + .035 * sin(36 * u + .08 * x) + .015 * sin(82 * u - x * .21);
	const hills = biomeWeight(s, "mountain") * (valley * 29 + smoothstep(d, 80, 165) * 27);
	const ridge = smoothstep(d, 60, 186) * 28;
	const verge = -.17 + bank * (.74 + .62 * sin(x * .17 + 27 * u) + .31 * sin(69 * u + x * .61));
	const phase = (s % cycle + cycle) % cycle;
	const level = smoothstep(phase, 188, 220) * (1 - smoothstep(phase, 580, 612)) * smoothstep(d, 17.9, 22) * (1 - smoothstep(d, 58, 75));
	return THREE.MathUtils.lerp(verge + (ridge + hills) * peaks, -.45, level);
}
/** 洞口以上的山体衔接侧坡，顶点落在拱顶之外，避免穿进隧道内壁。 */
function rockHeight(x, s) {
	const inside = TUNNEL_HALF_LENGTH - abs(s - TUNNEL_CENTER_PHASE);
	const crest = 10.52 + smoothstep(inside, 0, 47) * (16 + 4 * sin(.09 * x + .07 * s) + 1.45 * cos(x * .35 + s * .17));
	const outer = 18 + 28 * smoothstep(inside, 0, 23);
	return crest * (1 - smoothstep(abs(x), 16, outer)) - smoothstep(abs(x), 16, outer);
}
function tunnelHill(key) {
	const hill = new THREE.PlaneGeometry(92, chunkLength$1, 46, 50).rotateX(-PI / 2);
	const pos = hill.getAttribute("position");
	const colors = new THREE.BufferAttribute(new Float32Array(3 * pos.count), 3);
	const uv = hill.getAttribute("uv");
	for (let i = 0; i < pos.count; i++) {
		const x = pos.getX(i), z = pos.getZ(i), s = (key + .5) * chunkLength$1 - z;
		pos.setY(i, rockHeight(x, s));
		colors.setXYZ(i, .63, .91, 1.1);
		uv.setXY(i, x / 15, s / 15);
	}
	hill.setAttribute("color", colors);
	hill.computeVertexNormals();
	return hill;
}
function slope(key, textured, trees, interchange) {
	const positions = [], colors = [], uvs = [], indices = [];
	const tint = new THREE.Color();
	const rows = 50, width = distances.length;
	for (const side of [-1, 1]) for (let row = 0; row <= rows; row++) {
		const s = (key + row / rows) * chunkLength$1;
		const z = chunkLength$1 * (.5 - row / rows);
		for (let col = 0; col < width; col++) {
			const i = positions.length / 3, d = distances[col], x = side * d;
			const hill = terrainHeight(x, s);
			const h = interchange && x > 0 ? THREE.MathUtils.lerp(Math.min(hill, -.2), hill, smoothstep(x, 41, 58)) : hill;
			const colorshift = .84 + .16 * cos(2 * PI * s / 48 + x * .32) + .1 * sin(2 * PI * s / 120 - x * .81);
			const verge = d < 16.5;
			const mountain = h > 4;
			if (textured) {
				if (verge) tint.setRGB(1.1, 1.06, 1.65);
				else if (mountain) tint.setRGB(.51, .84, 1.01);
				else tint.setRGB(1.04, 1.49, 1.15);
			} else tint.setHex(verge ? 8683116 : mountain ? 4742472 : 7897933);
			let shade = 0;
			if (row > 0 && row < rows && d < 36) for (const tree of trees) {
				const dx = tree.x - x, dz = tree.z - z;
				const f = 1 - (dx * dx + dz * dz) / (tree.radius * tree.radius);
				if (f > shade) shade = f;
			}
			tint.multiplyScalar(colorshift * (1 - .48 * shade * shade));
			positions.push(x, h, z);
			colors.push(tint.r, tint.g, tint.b);
			uvs.push(x / 15, s / 15);
			if (!row || !col) continue;
			if (side > 0) indices.push(i - width - 1, i - width, i, i - width - 1, i, i - 1);
			else indices.push(i - width - 1, i, i - width, i - width - 1, i - 1, i);
		}
	}
	const geo = new THREE.BufferGeometry();
	geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
	geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
	geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
	geo.setIndex(indices);
	geo.computeVertexNormals();
	return geo;
}
const species = [
	[
		78,
		4,
		801,
		510,
		426
	],
	[
		1030,
		3,
		1249,
		513,
		1140
	],
	[
		161,
		518,
		687,
		1019,
		432
	],
	[
		818,
		516,
		1495,
		1020,
		1150
	]
];
function fallbackTrees() {
	const canvas = document.createElement("canvas");
	canvas.width = 1536;
	canvas.height = 1024;
	const g = canvas.getContext("2d");
	const rng = new SeededRandom(34);
	for (const [x, y, right, bottom, stem] of species) {
		const w = right - x, h = bottom - y;
		g.fillStyle = "#665749";
		g.fillRect(stem - 10, bottom - h * .59, 20, h * .59);
		for (let i = 0; i < 270; i++) {
			const a = i * 2.4, r = Math.sqrt(rng.next());
			g.fillStyle = rng.pick([
				"#64773d",
				"#899b59",
				"#455a31",
				"#526638"
			]);
			g.beginPath();
			__ellipse(g,x + w * (.5 + .39 * r * sin(a)), y + h * (.4 + .3 * r * cos(a)), .074 * w, .067 * h, 0, 0, 2 * PI);
			g.fill();
		}
	}
	const map = new THREE.CanvasTexture(canvas);
	map.colorSpace = THREE.SRGBColorSpace;
	return map;
}
var Terrain = class {
	mirrorFields = new THREE.Mesh(new THREE.PlaneGeometry(290, chunkLength$1).rotateX(-PI / 2), new THREE.MeshBasicMaterial({ color: 6582598 }));
	grass;
	leaves;
	constructor(maps) {
		this.mirrorFields.layers.set(4);
		this.mirrorFields.position.y = -.25;
		this.grass = new THREE.MeshLambertMaterial({
			map: maps.embankment ?? null,
			vertexColors: true
		});
		this.leaves = new THREE.MeshBasicMaterial({
			map: maps["roadside-trees"] ?? fallbackTrees(),
			vertexColors: true,
			side: THREE.DoubleSide,
			alphaTest: .32,
			toneMapped: false
		});
		skyHaze(this.grass, maps["day-sky"]);
		skyHaze(this.leaves, maps["day-sky"]);
	}
	build(key, interchange = false) {
		const result = new THREE.Group();
		const canopies = [];
		const covered = !interchange && tunnelAt(key), fields = farmlandAt(key);
		if (covered) {
			const cover = new THREE.Mesh(tunnelHill(key), this.grass);
			cover.receiveShadow = true;
			result.add(cover);
		}
		const near = new StaticBatch(), far = new StaticBatch();
		const rng = new SeededRandom(2314 + key * 911);
		const rand = (a, b) => rng.range(a, b);
		const midpoint = (key + .5) * chunkLength$1;
		const region = biomeAt(midpoint);
		const posterZ = interchange ? null : billboardOffset(key);
		const tree = (x, z, h, id, close, bush = false) => {
			if (interchange && x > 0 && x < 58) return;
			if (posterZ !== null && x > 0 && abs(z - posterZ) < 12) x = Math.max(x, 26);
			const [left, top, right, bottom, stem] = species[id];
			const ground = terrainHeight(x, midpoint - z);
			const baseY = covered ? Math.max(rockHeight(x, midpoint - z), ground) : ground;
			if (close && !bush && baseY === ground) canopies.push({
				x,
				z,
				radius: 2.8 + .29 * h
			});
			const y = baseY - (bush ? .45 * h : close ? .25 : 1.55);
			const scale = h / (bottom - top) * rand(.81, 1.12) * (bush ? 1.45 : 1);
			const base = new THREE.Color(8752519).multiplyScalar(rand(.55, 1.16));
			const crown = new THREE.Color(rng.pick([
				0xdeeced,
				0xe6fdfa,
				0xe1edff,
				0xf9f6ed
			])).multiplyScalar(rand(.66, 1.05));
			const batch = close ? near : far;
			const leaf = (a, cut) => {
				const dx = cos(a) * scale, dz = sin(a) * scale;
				const l = left - stem, r = right - stem;
				const low = y + h * cut, high = y + h;
				batch.quad([
					x + dx * l,
					low,
					z + dz * l
				], [
					x + dx * r,
					low,
					z + dz * r
				], [
					x + dx * r,
					high,
					z + dz * r
				], [
					x + dx * l,
					high,
					z + dz * l
				], base, crown, left / 1536, 1 - (bottom - cut * (bottom - top)) / 1024, right / 1536, 1 - top / 1024);
			};
			const angle = Math.sign(x) * rand(.42, .89);
			leaf(angle, 0);
			if (close) leaf(angle - PI / 2, bush ? .31 : .22);
		};
		for (const side of [-1, 1]) {
			if (covered) for (let i = 0; i < 64; i++) tree(rand(-32, 32), side * rand(12, 63), rand(5, 11), rng.pick([
				0,
				1,
				2,
				3
			]), true);
			const poplars = region === "plain" && (key + side + 1) % 3 !== 0;
			for (let i = 0; i < 24; i++) {
				const z = (i + rand(.11, .89)) * chunkLength$1 / 24 - chunkLength$1 / 2;
				if (covered && abs(z) < 69 || bridgeAt(key) && abs(z) < 10) continue;
				if (fields && (i + key) % 7 > 1) continue;
				const id = poplars && i % 5 !== 3 ? 1 : rng.pick([
					0,
					1,
					2,
					2,
					3
				]);
				tree(side * (fields ? rand(18.9, 21.2) : region === "suburb" ? rand(23, 27) : rand(19.6, 25)), z, id === 1 ? rand(9.3, 15) : rand(6, 11.2), id, true);
			}
			for (let i = 0; i < 60; i++) {
				const z = rand(-99, 99);
				if (covered && abs(z) < 70 || fields && i % 4 !== 0) continue;
				tree(side * rand(19.3, 22), z, rand(1.3, 3.8), rng.pick([
					0,
					2,
					3
				]), true, true);
			}
			for (let i = 0; i < 95; i++) tree(side * (fields ? rand(59, 130) : i < 34 ? rand(28, 38) : rand(42, 115)), rand(-100, 100), rand(7.8, 17), rng.pick([
				0,
				1,
				2,
				3
			]), false);
		}
		const earth = new THREE.Mesh(slope(key, !!this.grass.map, canopies, interchange), this.grass);
		earth.receiveShadow = true;
		earth.layers.set(3);
		result.add(earth, this.mirrorFields.clone());
		const trees = near.mesh(this.leaves);
		trees.castShadow = true;
		const forest = far.mesh(this.leaves, 3);
		forest.name = "forest";
		result.add(trees, forest);
		return {
			group: result,
			forest
		};
	}
};
// src/render/views/HighwayView.ts
const { chunkLength, chunksAhead, chunksBehind } = HIGHWAY_SPEC;
const period = BIOMES.length * BIOME_LENGTH / chunkLength;
const visibilityBase = 320 + chunkLength / 2 + 15;
const visibilityMax = 460 + chunkLength / 2 + 15;
/** 根据绝对路段选择画面，回放、倒车和浮动原点切换时不闪变。 */
function billboardVariant(index, count) {
	if (count <= 0) return -1;
	const rng = new SeededRandom(Math.imul(index, 73244475) + 168);
	return Math.floor(rng.next() * count);
}
/** 使用绝对里程索引分段。景观循环长于前后可见范围，原点平移和回放均可复用同一组静态网格。 */
var HighwayView = class {
	root = new THREE.Group();
	sections = /* @__PURE__ */ new Map();
	rails = barriers();
	openRails;
	exit;
	inInterchange = false;
	signs = overheadSigns();
	billboards;
	surfaces = {
		open: roadSurface("open"),
		bridge: roadSurface("bridge"),
		tunnel: roadSurface("tunnel"),
		tunnelEntrance: roadSurface("tunnel", "entrance"),
		tunnelExit: roadSurface("tunnel", "exit")
	};
	asphalt;
	mirrorRoad;
	terrain;
	scenery;
	detail = 1;
	constructor(maps = {}) {
		this.root.name = "HighwayRoot";
		this.exit = new ExitRamp(maps.asphalt);
		this.billboards = overheadBillboards([
			maps["billboard-gx-blue"],
			maps["billboard-gx-red"],
			maps["billboard-tts"],
			maps["billboard-frog-group"]
		].filter((map) => !!map));
		this.root.add(this.exit.root);
		this.asphalt = pavement(maps);
		this.terrain = new Terrain(maps);
		this.scenery = new Scenery(maps.asphalt, maps["day-sky"]);
		this.mirrorRoad = new THREE.Mesh(this.surfaces.open, new THREE.MeshLambertMaterial({
			map: this.asphalt.map,
			color: 0xededed
		}));
		this.mirrorRoad.position.y = .01;
		this.mirrorRoad.layers.set(4);
	}
	update(playerZ, origin, speedKmh = 80, distance = null) {
		const current = Math.floor((origin - playerZ) / chunkLength);
		const speedFactor = THREE.MathUtils.clamp((speedKmh - 120) / 129, 0, 1);
		const visibility = visibilityBase + speedFactor * (visibilityMax - visibilityBase);
		for (const child of this.root.children) child.visible = false;
		this.inInterchange = false;
		const splitZ = this.exit.update(distance, playerZ, visibility);
		for (let i = -chunksBehind; i <= chunksAhead; i++) {
			const index = current + i;
			const z = origin - (index + .5) * chunkLength;
			if (Math.abs(z - playerZ) >= visibility) continue;
			const key = (index % period + period) % period;
			const near = z + chunkLength / 2, far = z - chunkLength / 2;
			const stageCenter = distance === null ? null : distance + playerZ - z;
			const interchange = stageCenter !== null && (tunnelAt(key) ? tunnelBlockedByInterchange(stageCenter + TUNNEL_CENTER_PHASE - (key + .5) * chunkLength) : exitSection(stageCenter, bridgeAt(key)));
			const gap = splitZ !== null && near > splitZ + .001 && far < splitZ + 85 - .001;
			if (gap) this.exit.bridgeGap(z);
			if (index === current) this.inInterchange = interchange;
			const sectionId = key + (gap ? 2 : interchange ? 1 : 0) * period;
			let section = this.sections.get(sectionId);
			if (!section) {
				section = this.build(key, interchange, gap);
				this.sections.set(sectionId, section);
				this.root.add(section.group);
			}
			section.group.position.z = z;
			section.group.visible = true;
			if (section.sign) section.sign.visible = !this.exit.overlapsSign(z + section.sign.position.z);
			if (section.billboard) {
				if (section.posterIndex !== index) {
					const variant = billboardVariant(index, section.billboard.children.length);
					section.billboard.children.forEach((poster, i) => {
						poster.visible = i === variant;
					});
					section.posterIndex = index;
				}
				section.billboard.visible = !this.exit.overlapsSign(z + section.billboard.position.z);
			}
			section.forest.visible = this.detail >= .6;
		}
	}
	setBillboards(textures) {
		if (!textures.length) return;
		this.billboards = overheadBillboards(textures);
		for (const section of this.sections.values()) {
			if (section.interchange || section.billboard) continue;
			const offset = billboardOffset(section.key);
			if (offset === null) continue;
			const billboard = new THREE.Group();
			billboard.name = "OverheadBillboard";
			billboard.position.z = offset;
			billboard.add(...this.billboards.map((poster) => poster.clone()));
			section.group.add(billboard);
			section.billboard = billboard;
			section.posterIndex = NaN;
		}
	}
	build(key, interchange, gap) {
		const { group, forest } = this.terrain.build(key, interchange);
		group.name = "Highway-" + key;
		const kind = interchange ? "open" : key === 5 ? "tunnelEntrance" : key === 9 ? "tunnelExit" : tunnelAt(key) ? "tunnel" : bridgeAt(key) ? "bridge" : "open";
		const road = new THREE.Mesh(this.surfaces[kind], this.asphalt);
		road.position.y = .01;
		road.receiveShadow = true;
		road.layers.set(3);
		const rails = gap ? this.openRails ??= barriers("skipRight") : this.rails;
		group.add(road, this.mirrorRoad.clone(), rails.clone());
		if (!interchange) group.add(this.scenery.build(key));
		let sign;
		if (!interchange && [
			0,
			2,
			3,
			11
		].includes(key)) {
			const direction = [2, 11].includes(key) ? -1 : 1;
			const biome = key === 3 ? "mountain" : biomeAt((key + .5) * chunkLength);
			sign = this.signs[biome].clone();
			if (direction === -1) sign.rotation.y = Math.PI;
			if (key === 0) sign.position.z = 18;
			group.add(sign);
		}
		let billboard;
		const offset = billboardOffset(key);
		if (!interchange && offset !== null && this.billboards.length) {
			billboard = new THREE.Group();
			billboard.name = "OverheadBillboard";
			billboard.position.z = offset;
			billboard.add(...this.billboards.map((poster) => poster.clone()));
			group.add(billboard);
		}
		return {
			group,
			forest,
			sign,
			billboard,
			posterIndex: NaN,
			key,
			interchange
		};
	}
};
// src/core/traffic/VehicleKinds.ts
const VEHICLE_KIND_SPECS = {
	police: {
		kind: "police",
		length: 4.4,
		width: 1.82,
		height: 1.52,
		cruiseKmh: [72, 72],
		allowedLanes: [3],
		innateRogue: false,
		lightTarget: false,
		wobbleAmp: 0,
		wobbleFreq: 0,
		smashBonus: 0,
		smashKey: "",
		justiceDamagePct: 0,
		explosiveSmash: false
	},
	sedan: {
		kind: "sedan",
		length: 4.4,
		width: 1.82,
		height: 1.44,
		cruiseKmh: [82, 118],
		allowedLanes: [
			0,
			1,
			2
		],
		innateRogue: false,
		lightTarget: false,
		wobbleAmp: 0,
		wobbleFreq: 0,
		smashBonus: 320,
		smashKey: "bonusCutIn",
		justiceDamagePct: 3,
		explosiveSmash: true
	},
	truck: {
		kind: "truck",
		length: 8.17,
		width: 2.34,
		height: 2.76,
		cruiseKmh: [72, 92],
		allowedLanes: [1, 2],
		innateRogue: false,
		lightTarget: false,
		wobbleAmp: 0,
		wobbleFreq: 0,
		smashBonus: 360,
		smashKey: "bonusRogue",
		justiceDamagePct: 4,
		explosiveSmash: true
	},
	etrike: {
		kind: "etrike",
		length: 2.65,
		width: 1.24,
		height: 1.56,
		cruiseKmh: [26, 40],
		allowedLanes: [2, 3],
		innateRogue: true,
		lightTarget: true,
		wobbleAmp: .24,
		wobbleFreq: 1.9,
		smashBonus: 280,
		smashKey: "bonusEtrike",
		justiceDamagePct: 2,
		explosiveSmash: true
	},
	ebike: {
		kind: "ebike",
		length: 1.85,
		width: .78,
		height: 1.48,
		cruiseKmh: [32, 52],
		allowedLanes: [2, 3],
		innateRogue: true,
		lightTarget: true,
		wobbleAmp: .42,
		wobbleFreq: 2.6,
		smashBonus: 260,
		smashKey: "bonusEbike",
		justiceDamagePct: 1,
		explosiveSmash: true
	},
	van: {
		kind: "van",
		length: 4.35,
		width: 1.72,
		height: 1.96,
		cruiseKmh: [78, 102],
		allowedLanes: [1, 2],
		innateRogue: false,
		lightTarget: false,
		wobbleAmp: .05,
		wobbleFreq: .9,
		smashBonus: 340,
		smashKey: "bonusRogue",
		justiceDamagePct: 3,
		explosiveSmash: true
	},
	bus: {
		kind: "bus",
		length: 10.6,
		width: 2.52,
		height: 3.35,
		cruiseKmh: [80, 96],
		allowedLanes: [1, 2],
		innateRogue: false,
		lightTarget: false,
		wobbleAmp: 0,
		wobbleFreq: 0,
		smashBonus: 380,
		smashKey: "bonusRogue",
		justiceDamagePct: 4,
		explosiveSmash: true
	},
	suv: {
		kind: "suv",
		length: 4.72,
		width: 1.96,
		height: 1.76,
		cruiseKmh: [98, 130],
		allowedLanes: [0, 1],
		innateRogue: false,
		lightTarget: false,
		wobbleAmp: 0,
		wobbleFreq: 0,
		smashBonus: 320,
		smashKey: "bonusCutIn",
		justiceDamagePct: 3,
		explosiveSmash: true
	},
	tractor: {
		kind: "tractor",
		length: 4.2,
		width: 1.82,
		height: 1.92,
		cruiseKmh: [20, 30],
		allowedLanes: [2, 3],
		innateRogue: true,
		lightTarget: false,
		wobbleAmp: .14,
		wobbleFreq: 1.4,
		smashBonus: 350,
		smashKey: "bonusTractor",
		justiceDamagePct: 3,
		explosiveSmash: true
	}
};
// src/core/traffic/TrafficSystem.ts
const TRAFFIC_LENGTH = 4.4;
const TRAFFIC_WIDTH = 1.82;
const vehicleKind = (car) => car.kind ?? (car.truck ? "truck" : "sedan");
const vehicleLength = (car) => VEHICLE_KIND_SPECS[vehicleKind(car)].length;
const vehicleWidth = (car) => VEHICLE_KIND_SPECS[vehicleKind(car)].width;
const vehicleHeight = (car) => VEHICLE_KIND_SPECS[vehicleKind(car)].height;
// src/render/views/ExtraTrafficMeshes.ts
function coloredBox(w, h, d, hex, x, y, z, rx = 0, ry = 0, rz = 0) {
	const geo = new THREE.BoxGeometry(w, h, d);
	if (rx) geo.rotateX(rx);
	if (ry) geo.rotateY(ry);
	if (rz) geo.rotateZ(rz);
	geo.translate(x, y, z);
	return paintGeo$1(geo, hex);
}
function coloredCyl(rt, rb, h, segs, hex, x, y, z, rx = 0, rz = Math.PI / 2) {
	const geo = new THREE.CylinderGeometry(rt, rb, h, segs);
	if (rx) geo.rotateX(rx);
	if (rz) geo.rotateZ(rz);
	geo.translate(x, y, z);
	return paintGeo$1(geo, hex);
}
function paintGeo$1(geo, hex) {
	const nonIndexed = geo.index ? geo.toNonIndexed() : geo;
	nonIndexed.deleteAttribute("uv");
	const count = nonIndexed.getAttribute("position").count;
	const col = new THREE.Color(hex);
	const arr = new Float32Array(count * 3);
	for (let i = 0; i < count; i++) col.toArray(arr, i * 3);
	nonIndexed.setAttribute("color", new THREE.BufferAttribute(arr, 3));
	return nonIndexed;
}
/** 电动三轮车：蓝/红棚顶风挡 + 单前轮车把 + 满载纸箱/菜筐的货斗 */
function buildEtrikeGeometry() {
	const p = [];
	p.push(coloredBox(.95, .14, 2.2, 2503224, 0, .36, .05));
	p.push(coloredBox(.92, .78, .56, 1402304, 0, .78, -.82));
	p.push(coloredBox(.86, .52, .08, 9489145, 0, 1.32, -.98, .14));
	p.push(coloredBox(.96, .08, .92, 2001125, 0, 1.56, -.62));
	for (const s of [-.42, .42]) {
		p.push(coloredBox(.05, .54, .05, 3622735, s, 1.3, -.96));
		p.push(coloredBox(.05, .54, .05, 3622735, s, 1.3, -.22));
	}
	p.push(coloredBox(.46, .48, .32, 3754411, 0, 1.02, -.52));
	p.push(coloredCyl(.14, .14, .22, 10, 0xfdd835, 0, 1.36, -.52, 0, 0));
	p.push(coloredBox(.24, .14, .08, 0xfff9c4, 0, .84, -1.12));
	p.push(coloredBox(1.18, .44, 1.36, 1668818, 0, .66, .54));
	p.push(coloredBox(1.22, .06, 1.4, 870305, 0, .9, .54));
	p.push(coloredBox(.52, .48, .58, 0xc89352, -.24, 1.12, .34));
	p.push(coloredBox(.46, .36, .54, 4431943, .26, 1.04, .56));
	p.push(coloredBox(.42, .32, .42, 0xd8a866, .18, 1.34, .48));
	p.push(coloredCyl(.24, .24, .14, 12, 1447964, 0, .24, -1.06));
	p.push(coloredCyl(.13, .13, .15, 10, 9479342, 0, .24, -1.06));
	for (const s of [-.56, .56]) {
		p.push(coloredCyl(.26, .26, .16, 12, 1447964, s, .26, .72));
		p.push(coloredCyl(.14, .14, .17, 10, 9479342, s, .26, .72));
	}
	return mergeGeometries(p);
}
/** 外卖电动二轮车：轻巧踏板 + 鲜黄外卖骑手头盔夹克 + 方形保温外卖箱 */
function buildEbikeGeometry() {
	const p = [];
	p.push(coloredBox(.42, .22, 1.28, 2503224, 0, .38, .02));
	p.push(coloredBox(.44, .62, .34, 2001125, 0, .68, -.54, -.18));
	p.push(coloredBox(.68, .06, .07, 2171169, 0, .98, -.48));
	p.push(coloredBox(.18, .12, .07, 0xfffde7, 0, .84, -.72));
	p.push(coloredBox(.44, .54, .28, 0xffca28, 0, 1.02, .02, .18));
	p.push(coloredBox(.38, .34, .3, 2503224, 0, .62, .06));
	p.push(coloredCyl(.14, .14, .24, 10, 0xffd54f, 0, 1.38, -.04, 0, 0));
	p.push(coloredBox(.22, .09, .08, 1383458, 0, 1.38, -.16));
	p.push(coloredBox(.5, .46, .48, 0xffb300, 0, .86, .58));
	p.push(coloredBox(.52, .08, .5, 2171169, 0, 1.1, .58));
	for (const z of [-.66, .62]) {
		p.push(coloredCyl(.22, .22, .12, 12, 1316634, 0, .22, z));
		p.push(coloredCyl(.11, .11, .13, 10, 0x9ea7ad, 0, .22, z));
	}
	return mergeGeometries(p);
}
/** 五菱风格面包车：银白高顶方盒子、短车头、行李架 */
function buildVanGeometry() {
	const p = [];
	p.push(coloredBox(1.66, .82, 4.18, 0xd8dfe3, 0, .68, 0));
	p.push(coloredBox(1.56, .82, 3.35, 0xe8eef2, 0, 1.48, .32));
	p.push(coloredBox(1.58, .72, .56, 0xd8dfe3, 0, 1.38, -1.62, .36));
	p.push(coloredBox(1.6, .52, 3.24, 1977400, 0, 1.46, .34));
	p.push(coloredBox(1.48, .5, .12, 1977400, 0, 1.42, -1.78, .34));
	for (const s of [-.62, .62]) p.push(coloredBox(.05, .07, 2.4, 3622735, s, 1.94, .42));
	p.push(coloredBox(1.68, .24, .14, 2503224, 0, .34, -2.08));
	p.push(coloredBox(1.68, .24, .14, 2503224, 0, .34, 2.08));
	p.push(coloredBox(.92, .18, .06, 1581094, 0, .66, -2.1));
	for (const s of [-.62, .62]) {
		p.push(coloredBox(.26, .16, .08, 0xeef9ff, s, .7, -2.09));
		p.push(coloredBox(.2, .32, .07, 0xb71c1c, s, .78, 2.09));
	}
	for (const s of [-.76, .76]) for (const z of [-1.28, 1.24]) {
		p.push(coloredCyl(.3, .3, .2, 12, 1382428, s, .3, z));
		p.push(coloredCyl(.17, .17, .21, 10, 9479342, s, .3, z));
	}
	return mergeGeometries(p);
}
/** 高速大客车：修长高大、蓝白涂装、整排暗色客窗、车顶空调机组 */
function buildBusGeometry() {
	const p = [];
	p.push(coloredBox(2.46, 2.62, 10.3, 0xf2f5f8, 0, 1.82, 0));
	p.push(coloredBox(2.5, .52, 10.34, 1402304, 0, .92, 0));
	p.push(coloredBox(2.5, .18, 10.34, 0xef5350, 0, 1.26, 0));
	p.push(coloredBox(2.5, 1.08, 9.4, 1451055, 0, 2.18, .1));
	p.push(coloredBox(2.36, 1.38, .14, 1451055, 0, 2.12, -5.16));
	p.push(coloredBox(1.56, .28, 2.8, 0xdbe3ea, 0, 3.24, -.4));
	for (const s of [-.94, .94]) {
		p.push(coloredBox(.36, .18, .08, 0xeef9ff, s, .86, -5.17));
		p.push(coloredBox(.28, .42, .08, 0xc62828, s, 1.02, 5.17));
	}
	for (const s of [-1.14, 1.14]) for (const z of [-3.35, 2.85]) {
		p.push(coloredCyl(.46, .46, .32, 14, 1316634, s, .46, z));
		p.push(coloredCyl(.24, .24, .33, 12, 9279390, s, .46, z));
	}
	return mergeGeometries(p);
}
/** 城市 SUV / 越野车：比轿车高宽、深灰/珠光涂装、车顶行李条 */
function buildSuvGeometry() {
	const p = [];
	p.push(coloredBox(1.92, .72, 4.62, 3622735, 0, .74, 0));
	p.push(coloredBox(1.74, .66, 2.66, 4545124, 0, 1.38, .42));
	p.push(coloredBox(1.78, .5, 2.52, 1450540, 0, 1.38, .42));
	p.push(coloredBox(1.96, .24, 4.66, 1909544, 0, .34, 0));
	for (const s of [-.72, .72]) {
		p.push(coloredBox(.06, .06, 2.1, 0xb0bec5, s, 1.74, .42));
		p.push(coloredBox(.36, .12, .08, 0xe8f8ff, s * .95, .84, -2.32));
		p.push(coloredBox(.42, .14, .08, 0xb71c1c, s * .92, .92, 2.32));
	}
	for (const s of [-.88, .88]) for (const z of [-1.42, 1.42]) {
		p.push(coloredCyl(.37, .37, .26, 12, 1316634, s, .37, z));
		p.push(coloredCyl(.22, .22, .27, 10, 9479342, s, .37, z));
	}
	return mergeGeometries(p);
}
/** 农用拖拉机（平原高速误入彩蛋）：红绿车头 + 大后轮 + 烟囱 + 小拖斗 */
function buildTractorGeometry() {
	const p = [];
	p.push(coloredBox(.92, .68, 1.36, 3046706, 0, .92, -1.24));
	p.push(coloredCyl(.05, .05, .88, 8, 2503224, -.34, 1.54, -1.42, 0, 0));
	p.push(coloredBox(1.12, .08, .92, 0xc62828, 0, 1.88, -.28));
	for (const s of [-.48, .48]) {
		p.push(coloredBox(.06, .88, .06, 2503224, s, 1.44, -.68));
		p.push(coloredBox(.06, .88, .06, 2503224, s, 1.44, .12));
	}
	p.push(coloredBox(1.64, .56, 1.82, 1793568, 0, .84, 1.18));
	p.push(coloredBox(1.48, .28, 1.58, 0xc8a45c, 0, 1.18, 1.18));
	for (const s of [-.62, .62]) p.push(coloredCyl(.3, .3, .2, 12, 1382428, s, .3, -1.55));
	for (const s of [-.76, .76]) {
		p.push(coloredCyl(.56, .56, .3, 14, 1382428, s, .56, -.32));
		p.push(coloredCyl(.28, .28, .31, 10, 0xfbc02d, s, .56, -.32));
	}
	for (const s of [-.74, .74]) p.push(coloredCyl(.34, .34, .22, 12, 1382428, s, .34, 1.32));
	return mergeGeometries(p);
}
const EXTRA_KINDS = [
	"etrike",
	"ebike",
	"van",
	"bus",
	"suv",
	"tractor"
];
const MAX_PER_KIND = 24;
/**
* 新增中国路况车种的实例化渲染批（零外部 GLB 依赖，单次合并几何，画质与帧率兼顾）
* 同时管理双闪（危险报警灯）、逆行远光灯、倒车白灯等高辨识度信号灯。
*/
var ExtraTrafficMeshes = class {
	root = new THREE.Group();
	batches;
	counts = {
		etrike: 0,
		ebike: 0,
		van: 0,
		bus: 0,
		suv: 0,
		tractor: 0
	};
	signalLights;
	signalCount = 0;
	lampDummy = new THREE.Object3D();
	lampColor = new THREE.Color();
	constructor() {
		const mat = new THREE.MeshStandardMaterial({
			vertexColors: true,
			roughness: .52,
			metalness: .18
		});
		this.batches = {
			etrike: this.makeBatch(buildEtrikeGeometry(), mat),
			ebike: this.makeBatch(buildEbikeGeometry(), mat),
			van: this.makeBatch(buildVanGeometry(), mat),
			bus: this.makeBatch(buildBusGeometry(), mat),
			suv: this.makeBatch(buildSuvGeometry(), mat),
			tractor: this.makeBatch(buildTractorGeometry(), mat)
		};
		const lampGeo = new THREE.BoxGeometry(.22, .14, .08);
		const lampMat = new THREE.MeshBasicMaterial({ toneMapped: false });
		this.signalLights = new THREE.InstancedMesh(lampGeo, lampMat, 96);
		this.signalLights.frustumCulled = false;
		this.signalLights.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
		this.signalLights.count = 0;
		this.root.add(this.signalLights);
	}
	makeBatch(geo, mat) {
		const mesh = new THREE.InstancedMesh(geo, mat, MAX_PER_KIND);
		mesh.frustumCulled = false;
		mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
		mesh.castShadow = true;
		mesh.receiveShadow = true;
		mesh.count = 0;
		this.root.add(mesh);
		return mesh;
	}
	begin() {
		for (const k of EXTRA_KINDS) this.counts[k] = 0;
		this.signalCount = 0;
	}
	addVehicle(kind, matrix) {
		const idx = this.counts[kind];
		if (idx >= MAX_PER_KIND) return;
		this.batches[kind].setMatrixAt(idx, matrix);
		this.counts[kind] = idx + 1;
	}
	/** 添加车辆信号灯（双闪琥珀灯 / 逆行远光 / 倒车白灯） */
	addSignals(pose, halfW, halfL, height, opts) {
		const pushLamp = (lx, ly, lz, sx, sy, hex) => {
			if (this.signalCount >= 96) return;
			this.lampDummy.position.set(lx, ly, lz).applyQuaternion(pose.quaternion).add(pose.position);
			this.lampDummy.quaternion.copy(pose.quaternion);
			this.lampDummy.scale.set(sx, sy, 1);
			this.lampDummy.updateMatrix();
			this.signalLights.setMatrixAt(this.signalCount, this.lampDummy.matrix);
			this.signalLights.setColorAt(this.signalCount, this.lampColor.setHex(hex));
			this.signalCount++;
		};
		const y = Math.min(1.05, height * .56);
		if (opts.wrongWay) for (const s of [-1, 1]) pushLamp(s * (halfW * .68), y, -halfL - .08, 1.9, 1.6, 0xfffef0);
		if (opts.reversing) for (const s of [-1, 1]) pushLamp(s * (halfW * .62), y, halfL + .08, 1.5, 1.3, 0xffffff);
		if (opts.hazard && opts.blinkOn) {
			const zEnd = opts.wrongWay ? -halfL - .1 : halfL + .1;
			for (const s of [-1, 1]) pushLamp(s * (halfW * .78), y + .06, zEnd, 1.45, 1.35, 0xffaa00);
		}
	}
	commit() {
		for (const k of EXTRA_KINDS) {
			this.batches[k].count = this.counts[k];
			this.batches[k].instanceMatrix.needsUpdate = true;
		}
		this.signalLights.count = this.signalCount;
		this.signalLights.instanceMatrix.needsUpdate = true;
		if (this.signalLights.instanceColor) this.signalLights.instanceColor.needsUpdate = true;
	}
};
// src/render/views/RoadHazardView.ts
function paintGeo(geo, hex) {
	const nonIndexed = geo.index ? geo.toNonIndexed() : geo;
	nonIndexed.deleteAttribute("uv");
	const count = nonIndexed.getAttribute("position").count;
	const col = new THREE.Color(hex);
	const arr = new Float32Array(count * 3);
	for (let i = 0; i < count; i++) col.toArray(arr, i * 3);
	nonIndexed.setAttribute("color", new THREE.BufferAttribute(arr, 3));
	return nonIndexed;
}
/** D 险情：金属破胎钉带（横铺车道、银灰尖刺 + 黄黑警示端头） */
function buildNailsMesh() {
	const parts = [];
	const bar = new THREE.BoxGeometry(2.85, .045, .42);
	bar.translate(0, .024, 0);
	parts.push(paintGeo(bar, 2896696));
	const bar2 = new THREE.BoxGeometry(2.75, .036, .28);
	bar2.translate(0, .02, -.58);
	parts.push(paintGeo(bar2, 3620934));
	for (const side of [-1.42, 1.42]) {
		const cap = new THREE.BoxGeometry(.22, .085, .56);
		cap.translate(side, .045, 0);
		parts.push(paintGeo(cap, 0xffc107));
		const cap2 = new THREE.BoxGeometry(.16, .07, .34);
		cap2.translate(side * .96, .038, -.58);
		parts.push(paintGeo(cap2, 0xd32f2f));
	}
	for (let i = -9; i <= 9; i++) {
		const x = i * .145;
		const spike1 = new THREE.ConeGeometry(.036, .17, 5);
		spike1.translate(x, .125, i % 2 * .12 - .06);
		parts.push(paintGeo(spike1, 0xe8f0f6));
		if (i % 2 === 0) {
			const spike2 = new THREE.ConeGeometry(.034, .15, 5);
			spike2.translate(x, .11, -.58);
			parts.push(paintGeo(spike2, 0xd8e4ec));
		}
	}
	const mesh = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshStandardMaterial({
		vertexColors: true,
		metalness: .72,
		roughness: .28
	}));
	mesh.castShadow = true;
	mesh.receiveShadow = true;
	return mesh;
}
/** D 险情专属：钉子所在车道的红色警示提示带（提前几十米醒目提示玩家换道躲避） */
function buildRedLaneHintMesh() {
	const canvas = document.createElement("canvas");
	canvas.width = 256;
	canvas.height = 512;
	const g = canvas.getContext("2d");
	g.clearRect(0, 0, 256, 512);
	const grad = g.createLinearGradient(0, 0, 0, 512);
	grad.addColorStop(0, "rgba(255, 38, 38, 0.56)");
	grad.addColorStop(.22, "rgba(255, 42, 42, 0.42)");
	grad.addColorStop(.75, "rgba(255, 32, 32, 0.22)");
	grad.addColorStop(1, "rgba(255, 24, 24, 0.0)");
	g.fillStyle = grad;
	g.fillRect(10, 0, 236, 512);
	g.fillStyle = "rgba(255, 70, 56, 0.92)";
	g.fillRect(10, 0, 12, 470);
	g.fillRect(234, 0, 12, 470);
	g.strokeStyle = "rgba(255, 232, 224, 0.85)";
	g.lineWidth = 8;
	for (let y = 34; y < 440; y += 78) {
		g.beginPath();
		g.moveTo(48, y + 26);
		g.lineTo(128, y);
		g.lineTo(208, y + 26);
		g.stroke();
	}
	const tex = new THREE.CanvasTexture(canvas);
	tex.colorSpace = THREE.SRGBColorSpace;
	const mat = new THREE.MeshBasicMaterial({
		map: tex,
		transparent: true,
		opacity: .9,
		depthWrite: false,
		toneMapped: false,
		side: THREE.DoubleSide
	});
	const stripLen = 62;
	const plane = new THREE.PlaneGeometry(HIGHWAY_SPEC.laneWidth * .9, stripLen);
	plane.rotateX(-Math.PI / 2);
	plane.translate(0, .036, stripLen * .5 - 3.5);
	const mesh = new THREE.Mesh(plane, mat);
	mesh.renderOrder = 2;
	return mesh;
}
/** K 险情变体 1：高辨识度大号亮黄香蕉皮 */
function buildBananaMesh() {
	const parts = [];
	const stem = new THREE.CylinderGeometry(.08, .12, .24, 8);
	stem.translate(0, .42, 0);
	parts.push(paintGeo(stem, 6044190));
	for (let i = 0; i < 4; i++) {
		const angle = i * Math.PI / 2 + .35;
		const upper = new THREE.BoxGeometry(.24, .075, .62);
		upper.rotateX(.45);
		upper.translate(0, .24, .28);
		upper.rotateY(angle);
		parts.push(paintGeo(upper, i % 2 === 0 ? 0xffd60a : 0xffc300));
		const tip = new THREE.BoxGeometry(.18, .06, .44);
		tip.rotateX(-.18);
		tip.translate(0, .08, .72);
		tip.rotateY(angle);
		parts.push(paintGeo(tip, 0xffe14d));
		const inner = new THREE.BoxGeometry(.16, .04, .46);
		inner.rotateX(.35);
		inner.translate(0, .16, .34);
		inner.rotateY(angle);
		parts.push(paintGeo(inner, 0xfff3b0));
	}
	const mesh = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshStandardMaterial({
		vertexColors: true,
		roughness: .38,
		metalness: .06
	}));
	mesh.castShadow = true;
	return mesh;
}
/** K 险情变体 2：大片高反光积水潭 */
function buildPuddleMesh() {
	const canvas = document.createElement("canvas");
	canvas.width = 256;
	canvas.height = 512;
	const g = canvas.getContext("2d");
	g.clearRect(0, 0, 256, 512);
	const drawBlob = (cx, cy, rx, ry, alpha, color) => {
		g.save();
		g.translate(cx, cy);
		g.scale(1, ry / rx);
		const grad = g.createRadialGradient(0, 0, rx * .12, 0, 0, rx);
		grad.addColorStop(0, color);
		grad.addColorStop(.72, color);
		grad.addColorStop(1, "rgba(30, 82, 128, 0)");
		g.globalAlpha = alpha;
		g.fillStyle = grad;
		g.beginPath();
		g.arc(0, 0, rx, 0, Math.PI * 2);
		g.fill();
		g.restore();
	};
	drawBlob(128, 256, 108, 224, .88, "rgba(34, 98, 152, 0.92)");
	drawBlob(104, 170, 74, 130, .65, "rgba(66, 158, 214, 0.85)");
	drawBlob(148, 336, 78, 135, .65, "rgba(54, 138, 196, 0.85)");
	g.strokeStyle = "rgba(218, 245, 255, 0.65)";
	g.lineWidth = 4;
	for (let i = 0; i < 6; i++) {
		g.beginPath();
		__ellipse(g,128 + (i % 2 ? 14 : -14), 100 + i * 62, 52 - i % 3 * 10, 14, 0, 0, Math.PI * 2);
		g.stroke();
	}
	const tex = new THREE.CanvasTexture(canvas);
	tex.colorSpace = THREE.SRGBColorSpace;
	const mat = new THREE.MeshStandardMaterial({
		map: tex,
		transparent: true,
		roughness: .08,
		metalness: .45,
		depthWrite: false,
		polygonOffset: true,
		polygonOffsetFactor: -2
	});
	const geo = new THREE.PlaneGeometry(3.2, 9.2);
	geo.rotateX(-Math.PI / 2);
	const mesh = new THREE.Mesh(geo, mat);
	mesh.position.y = .032;
	return mesh;
}
/** K 险情变体 3：路面白色积雪与暗冰带 */
function buildSnowMesh() {
	const canvas = document.createElement("canvas");
	canvas.width = 256;
	canvas.height = 512;
	const g = canvas.getContext("2d");
	g.clearRect(0, 0, 256, 512);
	const patch = (cx, cy, rx, ry, col) => {
		g.save();
		g.translate(cx, cy);
		g.scale(1, ry / rx);
		const grad = g.createRadialGradient(0, 0, rx * .2, 0, 0, rx);
		grad.addColorStop(0, col);
		grad.addColorStop(.78, col);
		grad.addColorStop(1, "rgba(218, 240, 255, 0)");
		g.fillStyle = grad;
		g.beginPath();
		g.arc(0, 0, rx, 0, Math.PI * 2);
		g.fill();
		g.restore();
	};
	patch(128, 256, 118, 240, "rgba(232, 246, 255, 0.95)");
	patch(95, 160, 82, 130, "rgba(250, 253, 255, 0.96)");
	patch(160, 340, 84, 138, "rgba(200, 232, 250, 0.92)");
	g.strokeStyle = "rgba(255, 255, 255, 0.85)";
	g.lineWidth = 5;
	for (let i = 0; i < 8; i++) {
		const y = 70 + i * 52;
		g.beginPath();
		g.moveTo(48 + i % 2 * 18, y);
		g.lineTo(204 - i % 3 * 16, y + 14);
		g.stroke();
	}
	const tex = new THREE.CanvasTexture(canvas);
	tex.colorSpace = THREE.SRGBColorSpace;
	const mat = new THREE.MeshStandardMaterial({
		map: tex,
		transparent: true,
		roughness: .16,
		metalness: .22,
		depthWrite: false,
		polygonOffset: true,
		polygonOffsetFactor: -2
	});
	const geo = new THREE.PlaneGeometry(3.4, 11.2);
	geo.rotateX(-Math.PI / 2);
	const mesh = new THREE.Mesh(geo, mat);
	mesh.position.y = .034;
	return mesh;
}
/**
* 渲染 D（钉子 + 红色车道提示带）与 K（香蕉皮 / 积水 / 积雪）路面可躲避障碍物。
* 最多同时支持 2 组障碍物（匹配 L 多重险情并发上限）。
*/
var RoadHazardView = class {
	root = new THREE.Group();
	slots = [];
	constructor() {
		for (let i = 0; i < 2; i++) {
			const slotRoot = new THREE.Group();
			slotRoot.visible = false;
			const nails = buildNailsMesh();
			const redLane = buildRedLaneHintMesh();
			const banana = buildBananaMesh();
			const puddle = buildPuddleMesh();
			const snow = buildSnowMesh();
			slotRoot.add(nails, redLane, banana, puddle, snow);
			this.root.add(slotRoot);
			this.slots.push({
				root: slotRoot,
				nails,
				redLane,
				banana,
				puddle,
				snow
			});
		}
	}
	update(hazards, origin, playerS, simTime, reducedMotion = false) {
		const pulse = reducedMotion ? .85 : .62 + .34 * (.5 + .5 * Math.sin(simTime * 11));
		for (let i = 0; i < this.slots.length; i++) {
			const slot = this.slots[i];
			const hz = hazards[i];
			if (!hz || Math.abs(hz.s - playerS) > 360) {
				slot.root.visible = false;
				continue;
			}
			slot.root.visible = true;
			slot.root.position.set(hz.x, 0, origin - hz.s);
			slot.nails.visible = hz.kind === "nails";
			slot.redLane.visible = hz.kind === "nails" && !!hz.redLaneHint;
			slot.banana.visible = hz.kind === "banana";
			slot.puddle.visible = hz.kind === "puddle";
			slot.snow.visible = hz.kind === "snow";
			if (slot.redLane.visible) slot.redLane.material.opacity = pulse;
			if (slot.banana.visible) slot.banana.rotation.y = simTime * .4;
		}
	}
};
// src/render/views/vehicleGlass.ts
/** GLB 的折射玻璃会为每台相机额外绘制一次全景。改用带高光的透明夹层玻璃。 */
function vehicleGlass() {
	return new THREE.MeshStandardMaterial({
		color: 2571594,
		transparent: true,
		opacity: .57,
		depthWrite: false,
		metalness: .32,
		roughness: .22,
		side: THREE.FrontSide
	});
}
// src/render/views/TrafficModels.ts
function crateMesh() {
	const canvas = document.createElement("canvas");
	canvas.width = canvas.height = 256;
	const g = canvas.getContext("2d");
	g.fillStyle = "#ad622d";
	g.fillRect(0, 0, 256, 256);
	for (let i = 0; i < 6; i++) {
		g.fillStyle = i % 2 ? "#ca8844" : "#d09856";
		g.fillRect(0, i * 43, 256, 40);
		g.fillStyle = "#efb977";
		g.fillRect(0, i * 43, 256, 2);
	}
	for (const x of [20, 215]) {
		g.fillStyle = "#2d3334";
		g.fillRect(x, 0, 21, 256);
		g.fillStyle = "#697171";
		g.fillRect(x + 2, 0, 4, 256);
		g.fillStyle = "#eeae47";
		for (let i = 0; i < 6; i++) g.fillRect(x + 9, 44 * i + 7, 7, 6);
	}
	g.fillStyle = "#f8e9c2";
	g.fillRect(54, 84, 86, 76);
	g.fillStyle = "#282f33";
	g.font = "bold 52px sans-serif";
	g.fillText("↑↑", 64, 135);
	g.fillRect(65, 141, 60, 4);
	const map = new THREE.CanvasTexture(canvas);
	map.colorSpace = THREE.SRGBColorSpace;
	return new THREE.Mesh(new THREE.BoxGeometry(CARGO_EDGE, CARGO_EDGE, CARGO_EDGE), new THREE.MeshStandardMaterial({
		map,
		roughness: .9
	}));
}
/** 远距车与模型加载失败时共用的货车。将所有固定部件合成一次绘制。 */
function simplifiedTruck() {
	const parts = [];
	function add(geometry, hex, x, y, z) {
		const c = new THREE.Color(hex);
		const n = geometry.getAttribute("position").count;
		const attr = new THREE.Float32BufferAttribute(new Float32Array(n * 3), 3);
		for (let i = 0; i < n; i++) attr.setXYZ(i, c.r, c.g, c.b);
		geometry.setAttribute("color", attr);
		parts.push(geometry.translate(x, y, z));
	}
	add(new THREE.BoxGeometry(2.22, .5, 8), 2634034, 0, .67, 0);
	add(new THREE.BoxGeometry(2.26, 1.95, 1.97), 0xb43b31, 0, 1.83, -3.06);
	add(new THREE.BoxGeometry(2.28, .72, 1.96), 2307130, 0, 2.22, -3.1);
	add(new THREE.BoxGeometry(2.27, .29, .14), 9674144, 0, .8, -4.02);
	add(new THREE.BoxGeometry(1.34, .48, .05), 2107435, 0, 1.29, -4.06);
	for (const y of [
		1.15,
		1.31,
		1.47
	]) add(new THREE.BoxGeometry(1.29, .045, .045), 9673374, 0, y, -4.09);
	add(new THREE.BoxGeometry(.46, .14, .04), 0xd8a443, 0, .8, -4.11);
	add(new THREE.BoxGeometry(.46, .14, .04), 0xd8a443, 0, .74, 4.01);
	for (const side of [-1, 1]) {
		add(new THREE.BoxGeometry(.32, .21, .1), 0xe7f1ed, side * .92, 1.12, -4.05);
		add(new THREE.BoxGeometry(.14, .4, .19), 2436662, side * 1.22, 2.16, -3.98);
		add(new THREE.BoxGeometry(.065, .77, .08), 0xac3d2b, side * 1.11, 2.2, -4.05);
		add(new THREE.BoxGeometry(.045, .77, .89), 0xac3d2b, side * 1.13, 2.2, -2.59);
	}
	add(new THREE.BoxGeometry(2.38, .64, 6.02), 0xa8aaa5, 0, 1.28, 1);
	for (let i = 0; i < 3; i++) add(new THREE.BoxGeometry(2.39, .04, 6.04), 6779251, 0, 1.1 + i * .21, 1);
	for (const side of [-1, 1]) for (const z of [
		-2.95,
		1.66,
		2.96
	]) {
		add(new THREE.CylinderGeometry(.48, .48, .34, 14).rotateZ(Math.PI / 2), 1514013, side, .48, z);
		add(new THREE.CylinderGeometry(.26, .26, .35, 12).rotateZ(Math.PI / 2), 7961722, side, .48, z);
	}
	return new THREE.Mesh(mergeGeometries(parts), new THREE.MeshStandardMaterial({ vertexColors: true }));
}
function detailCar(template, truck, decal) {
	let plate;
	const root = new THREE.Group();
	const model = template.clone();
	if (truck) {
		model.rotation.y = Math.PI;
		model.scale.setScalar(.92);
	} else fitSedan(model, TRAFFIC_LENGTH);
	root.add(model);
	const paint = [];
	const lamps = [];
	root.traverse((node) => {
		if (!(node instanceof THREE.Mesh) || !(node.material instanceof THREE.MeshStandardMaterial)) return;
		if (node.material instanceof THREE.MeshPhysicalMaterial && node.material.transmission > 0) node.material = vehicleGlass();
		const name = node.material.name;
		const light = truck ? name === "Lamp_Red" : name === "LED_Red";
		const body = !truck && name === "Coachwork";
		if (body || name === "Paint_Red" || name === "Alu") {
			node.castShadow = true;
			node.receiveShadow = true;
		}
		if (light || body) {
			const mat = node.material.clone();
			if (light) {
				mat.emissive.setHex(0xff1b08);
				lamps.push(mat);
			} else {
				mat.map = null;
				paint.push(mat);
			}
			node.material = mat;
		}
		if (!truck && name === "Plate" && decal) {
			plate = new THREE.MeshStandardMaterial({ map: decal });
			node.material = plate;
		}
		if (!truck && name === "Glass") {
			node.material = vehicleGlass();
			node.material.opacity = .94;
		}
		if (!truck && name === "Lens_Red") {
			node.material = node.material.clone();
			node.material.opacity = .42;
			node.material.depthWrite = false;
		}
	});
	return {
		root,
		paint,
		lamps,
		plate,
		wheels: truck ? [] : sedanWheels(model)
	};
}
var TrafficModels = class {
	root = new THREE.Group();
	crate = crateMesh();
	low = simplifiedTruck();
	trucks = [];
	sedans = [];
	plates = [
		"苏E·CD102",
		"沪B·CD326",
		"浙A·CD798",
		"鲁D·CD821",
		"京D·CD316",
		"皖A·CD272"
	].map((text) => plateTexture(text));
	truck;
	patrol;
	truckCount = 0;
	carCount = 0;
	truckUsed = false;
	detailRange = 62;
	constructor() {
		this.root.add(this.crate);
		this.crate.visible = false;
		this.crate.castShadow = true;
	}
	async load(viewer, truckUrl, carUrl) {
		const [truck, car] = await Promise.allSettled([truckUrl, carUrl].map((url) => viewer.resources.load({ url })));
		if (truck?.status === "fulfilled") {
			const model = detailCar(truck.value.scene, true);
			model.root.visible = false;
			this.root.add(model.root);
			this.truck = model;
		}
		if (car?.status === "fulfilled") try {
			this.patrol = detailCar(car.value.scene, false, plateTexture("沪A·0110警"));
			bindPolicePaint(this.patrol.root, 0)(true);
			this.patrol.root.visible = false;
			this.root.add(this.patrol.root);
			for (let slot = 0; slot < 3; slot++) {
				const model = detailCar(car.value.scene, false, this.plates[slot]);
				model.root.visible = false;
				this.root.add(model.root);
				this.sedans.push(model);
			}
		} catch (error) {
			console.warn("[Traffic] 轿车细节不可用，保留远景车型。", error);
		}
		viewer.compiler.add(this.root).catch((error) => console.warn("[Traffic precompile]", error));
		return !!this.truck && this.sedans.length > 0;
	}
	begin(cargo, origin) {
		this.truckCount = this.carCount = 0;
		this.truckUsed = false;
		this.crate.visible = !!cargo;
		if (cargo) {
			this.crate.position.set(cargo.x, cargo.y, origin - cargo.s);
			this.crate.quaternion.copy(cargo.rotation);
		}
		if (this.truck) this.truck.root.visible = false;
		if (this.patrol) this.patrol.root.visible = false;
		for (const s of this.sedans) s.root.visible = false;
		for (const t of this.trucks) t.root.visible = false;
	}
	/** 近车克隆共享几何与贴图。远车只保留轮廓、载货及刹车信号。 */
	show(car, pose, ds, paint, origin) {
		const near = car.direction === 1 && ds >= -12 && ds < this.detailRange;
		let detail;
		if (car.truck) {
			if (near && !this.truckUsed && this.truck) {
				this.truckUsed = true;
				detail = this.truck;
			}
			if (!this.trucks[this.truckCount]) {
				const root = new THREE.Group();
				const body = this.low.clone();
				const load = this.crate.clone();
				load.position.set(0, 1.84, 3.22);
				const lights = new THREE.MeshBasicMaterial({ toneMapped: false });
				for (const side of [-1, 1]) {
					const lamp = new THREE.Mesh(new THREE.BoxGeometry(.27, .12, .06), lights);
					lamp.position.set(.76 * side, .7, 4.06);
					root.add(lamp);
				}
				root.add(body, load);
				this.root.add(root);
				this.trucks.push({
					root,
					body,
					load,
					lights
				});
			}
			const t = this.trucks[this.truckCount++];
			t.root.visible = true;
			t.root.position.copy(pose.position);
			t.root.rotation.copy(pose.rotation);
			t.body.visible = !detail;
			t.load.visible = !!car.loaded;
			t.lights.color.setHex(car.braking ? 0xff3228 : 0x9d1b13);
		} else if (car.kind === "police") {
			if (Math.abs(ds) < 105) detail = this.patrol;
		} else if (near) detail = this.sedans[this.carCount++];
		if (detail) {
			detail.root.visible = true;
			detail.root.position.copy(pose.position);
			detail.root.position.y += .01;
			detail.root.rotation.copy(pose.rotation);
			if (detail.plate && detail !== this.patrol) detail.plate.map = this.plates[car.id % this.plates.length];
			const roll = (pose.position.z - origin) / .304;
			for (let i = 0; i < detail.wheels.length; i++) rollWheel(detail.wheels[i], i, roll, 0);
			for (const mat of detail.paint) mat.color.setHex(paint);
			for (const mat of detail.lamps) mat.emissiveIntensity = car.braking ? 4.5 : .18;
		}
		return !!car.truck || !!detail;
	}
};
// src/render/views/TrafficView.ts
const PAINT = [
	0x9caeba,
	3032920,
	0xb64132,
	0xe2e5e4,
	2508387,
	4212297,
	0xb3a390
];
const capacity = 48;
/** 与车辆运动共用插值位置。阴影合成一次绘制，镜中和关闭阴影贴图时都能判断车距。 */
function contactShadows() {
	const mask = document.createElement("canvas");
	mask.width = mask.height = 64;
	const pen = mask.getContext("2d");
	/* no ctx.filter on mobile */
	pen.beginPath();
	__roundRect(pen,10, 8, 44, 48, 7);
	pen.fill();
	const shadows = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
		map: new THREE.CanvasTexture(mask),
		transparent: true,
		depthWrite: false,
		opacity: .68,
		polygonOffset: true,
		polygonOffsetFactor: -1
	}), capacity);
	shadows.frustumCulled = false;
	shadows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
	shadows.count = 0;
	return shadows;
}
/** 透明灯晕单独批绘，在小屏和雾里也可看清前车开始制动。 */
function brakeLights() {
	const image = document.createElement("canvas");
	image.width = image.height = 64;
	const ctx = image.getContext("2d");
	const glow = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
	glow.addColorStop(0, "#ffbb88");
	glow.addColorStop(.27, "#ff2811ee");
	glow.addColorStop(.49, "#ff140066");
	glow.addColorStop(1, "#ff130000");
	ctx.fillStyle = glow;
	ctx.fillRect(0, 0, 64, 64);
	const lights = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, .55), new THREE.MeshBasicMaterial({
		map: new THREE.CanvasTexture(image),
		blending: THREE.AdditiveBlending,
		transparent: true,
		depthWrite: false,
		toneMapped: false
	}), 96);
	lights.frustumCulled = false;
	lights.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
	lights.count = 0;
	return lights;
}
function shell(sections) {
	const vertices = [], indices = [];
	for (const section of sections) {
		const [z, w, low, high] = section;
		const dy = high - low;
		vertices.push(-.91 * w, low, z, .91 * w, low, z, w, low + dy * .17, z, w, high - dy * .24, z, .9 * w, high - dy * .045, z, .72 * w, high, z, -.72 * w, high, z, -.9 * w, high - dy * .045, z, -w, high - dy * .24, z, -w, low + dy * .17, z);
	}
	const ring = 10;
	const last = vertices.length / 3 - ring;
	for (let i = 0; i < last; i++) {
		const j = i % ring === 9 ? i - ring + 1 : i + 1;
		indices.push(i, j, j + ring, i, j + ring, i + ring);
	}
	for (let i = 1; i < 9; i++) indices.push(0, i + 1, i, last, last + i, last + i + 1);
	const geo = new THREE.BufferGeometry();
	geo.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
	geo.setIndex(indices);
	geo.computeVertexNormals();
	return geo;
}
function detail(geo, color) {
	geo.deleteAttribute("uv");
	const colors = new Float32Array(geo.getAttribute("position").count * 3);
	const tone = new THREE.Color(color);
	for (let i = 0; i < colors.length; i += 3) tone.toArray(colors, i);
	geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
	return geo;
}
/** 车漆、固定细节与刹车灯各用一个实例批次，主镜头和后视镜共享。 */
var TrafficView = class {
	root = new THREE.Group();
	models = new TrafficModels();
	extras = new ExtraTrafficMeshes();
	hazards = new RoadHazardView();
	patrolLights = new PoliceLights();
	batches;
	dummy = new THREE.Object3D();
	glow = brakeLights();
	shadows = contactShadows();
	shadow = new THREE.Object3D();
	lamp = new THREE.Object3D();
	color = new THREE.Color();
	constructor() {
		this.root.add(this.models.root, this.extras.root, this.hazards.root, this.glow, this.shadows, this.patrolLights.root);
		const w = TRAFFIC_WIDTH / 2;
		const z = TRAFFIC_LENGTH / 2;
		const paint = mergeGeometries([shell([
			[
				-2.2,
				.73,
				.22,
				.65
			],
			[
				-2.07,
				.87,
				.18,
				.75
			],
			[
				-1.57,
				w,
				.18,
				.83
			],
			[
				-.94,
				w,
				.18,
				.89
			],
			[
				1.34,
				w,
				.18,
				.95
			],
			[
				1.94,
				.89,
				.2,
				.94
			],
			[
				z,
				.78,
				.25,
				.86
			]
		]), shell([
			[
				-.46,
				.66,
				1.34,
				1.39
			],
			[
				.2,
				.72,
				1.36,
				1.43
			],
			[
				.84,
				.68,
				1.31,
				1.39
			]
		])]);
		const parts = [
			detail(shell([
				[
					-1.31,
					.79,
					.81,
					.86
				],
				[
					-.4,
					.71,
					.85,
					1.39
				],
				[
					.9,
					.72,
					.86,
					1.38
				],
				[
					1.7,
					.8,
					.88,
					.96
				]
			]), 1714486),
			detail(new THREE.BoxGeometry(.46, .13, .037).translate(0, .55, z), 2314904),
			detail(new THREE.BoxGeometry(1.57, .12, .054).translate(0, .24, 2.18), 2106930),
			detail(new THREE.BoxGeometry(.46, .13, .033).translate(0, .37, -2.224), 2314904),
			detail(new THREE.BoxGeometry(1.1, .18, .05).translate(0, .45, -2.2), 1054235),
			detail(new THREE.BoxGeometry(1.54, .09, 3.8).translate(0, .16, 0), 1514016)
		];
		const lamps = [];
		for (const side of [-1, 1]) {
			for (const axle of [-1, 1]) {
				const tire = new THREE.CylinderGeometry(.33, .33, .23, 12).rotateZ(Math.PI / 2);
				const rim = new THREE.CylinderGeometry(.21, .21, .24, 10).rotateZ(Math.PI / 2);
				parts.push(detail(tire.translate(side * .81, .34, axle * 1.41), 1382428), detail(rim.translate(side * .81, .34, axle * 1.41), 8818840));
			}
			parts.push(detail(new THREE.BoxGeometry(.39, .089, .069).rotateY(-side * .27).translate(side * .56, .614, -2.2 + .013), 0xe6f7ff), detail(new THREE.BoxGeometry(.06, .5, .115).translate(side * .721, 1.1, .22), 2238251), detail(new THREE.BoxGeometry(.09, .095, .93).rotateX(.52).translate(side * .715, 1.128, 1.248), 4343627), detail(new THREE.BoxGeometry(.21, .1, .14).translate(side * .93, 1, -.65), 2106924));
			lamps.push(new THREE.BoxGeometry(.49, .095, .08).rotateY(side * .22).translate(side * .554, .738, 2.1780000000000004));
		}
		this.batches = [
			new THREE.InstancedMesh(paint, new THREE.MeshStandardMaterial({
				metalness: .38,
				roughness: .33
			}), capacity),
			new THREE.InstancedMesh(mergeGeometries(parts), new THREE.MeshStandardMaterial({ vertexColors: true }), capacity),
			new THREE.InstancedMesh(mergeGeometries(lamps), new THREE.MeshBasicMaterial(), capacity)
		];
		for (const batch of this.batches) {
			batch.frustumCulled = false;
			batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
			batch.count = 0;
			this.root.add(batch);
		}
	}
	update(cars, origin, alpha, playerS, cargo, viewRange = 325, simTime = 0, reducedMotion = false, roadHazards = []) {
		this.models.begin(cargo, origin);
		this.hazards.update(roadHazards, origin, playerS, simTime, reducedMotion);
		this.patrolLights.root.visible = false;
		this.extras.begin();
		this.glow.count = 0;
		this.shadows.count = 0;
		const blinkOn = Math.floor(simTime * 3.2) % 2 === 0;
		if (cargo) {
			this.shadow.position.set(cargo.x, .019, origin - cargo.s);
			this.shadow.rotation.y = 0;
			const spread = Math.max(.6, 2.2 - cargo.y * .45);
			this.shadow.scale.set(spread, 1, spread);
			this.shadow.updateMatrix();
			this.shadows.setMatrixAt(this.shadows.count++, this.shadow.matrix);
		}
		let i = 0;
		for (const car of cars) {
			if (Math.abs(car.s - playerS) > viewRange) continue;
			const kind = vehicleKind(car);
			const len = vehicleLength(car);
			const wid = vehicleWidth(car);
			const hei = vehicleHeight(car);
			const liftY = car.launchY ?? 0;
			this.dummy.position.set(THREE.MathUtils.lerp(car.prevX, car.x, alpha), liftY, origin - THREE.MathUtils.lerp(car.prevS, car.s, alpha));
			this.dummy.rotation.set(car.launchPitch ?? 0, car.yaw, car.launchRoll ?? 0, "YXZ");
			if (Math.abs(car.s - playerS) < 150 && liftY < 4 && this.shadows.count < capacity) {
				this.shadow.position.set(this.dummy.position.x, .018, this.dummy.position.z);
				this.shadow.rotation.y = car.yaw;
				const spread = Math.max(.4, 1 - liftY * .16);
				this.shadow.scale.set(wid * 1.48 * spread, 1, len * 1.28 * spread);
				this.shadow.updateMatrix();
				this.shadows.setMatrixAt(this.shadows.count++, this.shadow.matrix);
			}
			if (car.braking && car.direction > 0 && !car.wrongWay && !car.smashed && Math.abs(car.s - playerS) < 105 && this.glow.count + 2 <= 96) {
				const gap = car.s - playerS;
				this.lamp.rotation.y = car.yaw;
				const size = 1 + Math.max(0, gap - 12) * .009;
				this.lamp.scale.set(size, size, 1);
				for (const side of [-1, 1]) {
					this.lamp.position.set(wid * .34 * side, Math.min(1, hei * .54), len / 2 + .13).applyQuaternion(this.dummy.quaternion).add(this.dummy.position);
					this.lamp.updateMatrix();
					this.glow.setMatrixAt(this.glow.count++, this.lamp.matrix);
				}
			}
			if ((car.hazardLights || car.wrongWay || car.reversing) && !car.smashed && Math.abs(car.s - playerS) < 260) this.extras.addSignals(this.dummy, wid / 2, len / 2, hei, {
				hazard: car.hazardLights,
				wrongWay: car.wrongWay,
				reversing: car.reversing,
				blinkOn
			});
			if (kind === "police") {
				const bar = this.patrolLights.root;
				bar.visible = true;
				const roofY = Math.abs(car.s - playerS) < 105 ? 1.37 : 1.48;
				bar.position.set(0, roofY, 0).applyQuaternion(this.dummy.quaternion).add(this.dummy.position);
				bar.quaternion.copy(this.dummy.quaternion);
				this.patrolLights.update(simTime, reducedMotion, Math.abs(car.s - playerS), true, !!car.smashed || (car.knockTimer ?? 0) > 0);
			} else if (kind !== "sedan" && kind !== "truck") {
				this.dummy.updateMatrix();
				this.extras.addVehicle(kind, this.dummy.matrix);
				continue;
			}
			const paint = kind === "police" ? 0xf3f7ff : PAINT[car.id % PAINT.length];
			if (!car.smashed && this.models.show(car, this.dummy, car.s - playerS, paint, origin)) continue;
			if (i >= capacity) continue;
			this.dummy.updateMatrix();
			for (const batch of this.batches) batch.setMatrixAt(i, this.dummy.matrix);
			this.batches[0].setColorAt(i, this.color.setHex(paint));
			this.batches[2].setColorAt(i, this.color.setHex(car.braking ? 0xff3030 : 9901852));
			i++;
		}
		this.extras.commit();
		this.glow.instanceMatrix.needsUpdate = true;
		this.shadows.instanceMatrix.needsUpdate = true;
		for (const batch of this.batches) {
			batch.count = i;
			batch.instanceMatrix.needsUpdate = true;
			if (batch.instanceColor) batch.instanceColor.needsUpdate = true;
		}
	}
};
// src/render/views/CombatView.ts
const unlit = new THREE.MeshBasicMaterial({
	vertexColors: true,
	toneMapped: false
});
const ring = new THREE.RingGeometry(.92, 1, 32).rotateX(-Math.PI / 2);
const ground = new THREE.MeshBasicMaterial({
	color: 0xffda43,
	transparent: true,
	opacity: .72,
	depthWrite: false
});
const cube = new THREE.BoxGeometry(1.52, 1.52, 1.52);
const sides = new THREE.EdgesGeometry(cube);
const edge = new THREE.LineBasicMaterial({
	color: 0xfff49a,
	toneMapped: false
});
const empDome = new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2);
const empRing = new THREE.RingGeometry(.76, 1, 36).rotateX(-Math.PI / 2);
let supplyMatCache = null;
let missileGeoCache = null;
function getSupplyMaterial() {
	if (!supplyMatCache) {
		const canvas = document.createElement("canvas");
		canvas.width = canvas.height = 128;
		const pen = canvas.getContext("2d");
		pen.fillStyle = "#ffd449";
		pen.fillRect(0, 0, 128, 128);
		pen.fillStyle = "#142c42";
		pen.fillRect(7, 7, 114, 114);
		pen.fillStyle = "#ffe260";
		pen.textAlign = "center";
		pen.font = "bold 108px sans-serif";
		pen.fillText("?", 64, 103);
		const map = new THREE.CanvasTexture(canvas);
		map.colorSpace = THREE.SRGBColorSpace;
		supplyMatCache = new THREE.MeshBasicMaterial({
			map,
			toneMapped: false
		});
	}
	return supplyMatCache;
}
function getMissileGeometry() {
	if (!missileGeoCache) {
		const batch = new StaticBatch();
		const barrel = new THREE.CylinderGeometry(.32, .34, 2.85, 10).rotateX(Math.PI / 2);
		batch.add(barrel, 0xffede1, 0, 1.35, 0);
		batch.add(new THREE.ConeGeometry(.36, 1.15, 10).rotateX(-Math.PI / 2), 0xff3b22, 0, 1.35, -1.95);
		batch.add(new THREE.ConeGeometry(.36, 3.6, 10).rotateX(Math.PI / 2), 0xffbe22, 0, 1.35, 3.15);
		batch.add(new THREE.TorusGeometry(.55, .08, 6, 16), 0xff7020, 0, 1.35, .9);
		batch.box(16724e3, 0, 1.35, 1.15, 1.45, .14, .85);
		batch.box(16724e3, 0, 1.35, 1.15, .14, 1.45, .85);
		missileGeoCache = batch.geometry();
	}
	return missileGeoCache;
}
function supply() {
	const group = new THREE.Group();
	const box = new THREE.Mesh(cube, getSupplyMaterial());
	box.add(new THREE.LineSegments(sides, edge));
	const light = new THREE.Mesh(ring, ground);
	light.position.y = .06;
	group.add(box, light);
	return group;
}
function projectile(kind) {
	if (kind === "frog") {
		const group = new THREE.Group();
		const frog = new MilkFrogMesh();
		const shock = new THREE.Mesh(ring, new THREE.MeshBasicMaterial({
			color: 0xffe252,
			transparent: true,
			opacity: .75,
			depthWrite: false,
			blending: THREE.AdditiveBlending,
			toneMapped: false
		}));
		shock.position.y = .14;
		shock.scale.setScalar(2.6);
		group.add(frog, shock);
		return group;
	}
	if (kind === "emp") {
		const group = new THREE.Group();
		const dome = new THREE.Mesh(empDome, new THREE.MeshBasicMaterial({
			color: 5171455,
			transparent: true,
			opacity: .36,
			depthWrite: false,
			side: THREE.DoubleSide,
			blending: THREE.AdditiveBlending,
			toneMapped: false
		}));
		const outer = new THREE.Mesh(empRing, new THREE.MeshBasicMaterial({
			color: 0x9ef6ff,
			transparent: true,
			opacity: .92,
			depthWrite: false,
			side: THREE.DoubleSide,
			blending: THREE.AdditiveBlending,
			toneMapped: false
		}));
		outer.position.y = .18;
		const mid = new THREE.Mesh(ring, new THREE.MeshBasicMaterial({
			color: 2279679,
			transparent: true,
			opacity: .85,
			depthWrite: false,
			side: THREE.DoubleSide,
			blending: THREE.AdditiveBlending,
			toneMapped: false
		}));
		mid.position.y = 1.4;
		mid.scale.setScalar(.72);
		group.add(dome, outer, mid);
		return group;
	}
	const group = new THREE.Group();
	group.add(new THREE.Mesh(getMissileGeometry(), unlit));
	return group;
}
function marker() {
	const g = new THREE.Group();
	const triangle = new THREE.ConeGeometry(.32, .42, 4).rotateZ(Math.PI);
	const red = new THREE.MeshBasicMaterial({
		color: 0xff3739,
		toneMapped: false,
		depthTest: false,
		depthWrite: false
	});
	const pin = new THREE.Mesh(triangle, red);
	const bar = new THREE.BoxGeometry(2.1, .165, .08);
	const back = new THREE.Mesh(bar, new THREE.MeshBasicMaterial({
		color: 2297359,
		depthTest: false,
		depthWrite: false
	}));
	const health = new THREE.Mesh(bar, red);
	health.position.y = back.position.y = .42;
	back.scale.set(1.05, 1.55, 1);
	back.renderOrder = 8;
	pin.renderOrder = health.renderOrder = 9;
	g.add(pin, back, health);
	return {
		g,
		health
	};
}
function reticle() {
	const batch = new StaticBatch();
	for (const x of [-1, 1]) for (const y of [-1, 1]) {
		batch.box(0xffffff, x * .8, y, 0, .48, .068, .07);
		batch.box(0xffffff, x, y * .8, 0, .068, .48, .07);
	}
	const mesh = batch.mesh(new THREE.MeshBasicMaterial({
		depthTest: false,
		depthWrite: false,
		toneMapped: false
	}));
	mesh.renderOrder = 7;
	return mesh;
}
var CombatView = class {
	root = new THREE.Group();
	boxes = [];
	shots = /* @__PURE__ */ new Map();
	wanted = marker();
	lock = reticle();
	constructor() {
		this.root.add(this.wanted.g, this.lock);
	}
	update(state, reduced, visible) {
		const c = state.combat;
		this.root.visible = !!c && visible && state.mode === "arcade" && !state.demo;
		if (!this.root.visible || !c) return;
		const origin = state.originOffsetZ;
		const s = origin - state.pose.position.z;
		const time = reduced ? 0 : state.simTime;
		for (const box of this.boxes) box.visible = false;
		let boxUsed = 0;
		for (let i = 0; i < c.boxes.length; i++) {
			const item = c.boxes[i];
			if (Math.abs(item.s - s) > 310) continue;
			let box = this.boxes[boxUsed++];
			if (!box) {
				box = supply();
				this.boxes.push(box);
				this.root.add(box);
			}
			box.visible = true;
			box.position.set(item.x, 0, origin - item.s);
			box.children[0].position.y = 1.48 + Math.sin(time * 3.4) * .24;
			box.children[0].rotation.y = time * 1.6;
			box.children[1].scale.setScalar(1.48 + Math.sin(time * 4.2) * .22);
		}
		for (const pool of this.shots.values()) for (const shot of pool) shot.visible = false;
		for (const p of c.projectiles) {
			let pool = this.shots.get(p.kind);
			if (!pool) this.shots.set(p.kind, pool = []);
			let obj = pool.find((item) => !item.visible);
			if (!obj) {
				obj = projectile(p.kind);
				pool.push(obj);
				this.root.add(obj);
			}
			obj.visible = true;
			obj.position.set(p.x, 0, origin - p.s);
			if (p.kind === "frog") {
				const frog = obj.children[0];
				const shock = obj.children[1];
				frog.bounce(p.age, reduced);
				const hop = p.age * 3.15 % 1;
				shock.scale.setScalar(2.2 + hop * 2.8);
				shock.material.opacity = (reduced ? .3 : .72) * (1 - hop);
			} else if (p.kind === "emp") {
				const progress = Math.min(1, p.age / .6);
				const radius = 28 * (1 - (1 - progress) * (1 - progress));
				const fade = Math.max(0, 1 - p.age / .85);
				obj.scale.set(radius, Math.max(.5, radius * .42), radius);
				for (let cIdx = 0; cIdx < obj.children.length; cIdx++) {
					const mat = obj.children[cIdx].material;
					mat.opacity = (reduced ? .25 : cIdx === 0 ? .34 : .92) * fade;
				}
			} else obj.rotation.z = reduced ? 0 : p.age * 14;
		}
		this.wanted.g.visible = this.lock.visible = false;
		const p = c.pursuit;
		if (p?.end === null) {
			const target = state.traffic.find((car) => car.id === p.targetId);
			if (target) {
				const { g, health } = this.wanted;
				const scale = Math.max(1, Math.abs(target.s - s) * .04);
				g.visible = true;
				g.position.set(target.x, vehicleHeight(target) + .44 * scale, origin - target.s);
				g.scale.setScalar(scale);
				health.scale.x = p.hp / p.maxHp;
				health.position.x = (health.scale.x - 1) * 1.05;
			}
		}
		if (c.lock) {
			const target = state.traffic.find((car) => car.id === c.lock.targetId);
			if (target) {
				this.lock.visible = true;
				this.lock.position.set(target.x, vehicleHeight(target) * .55, origin - target.s);
				this.lock.scale.set(vehicleWidth(target) * .72, vehicleHeight(target) * .65, 1);
				this.lock.material.color.setHex(0xff362e);
			}
		}
	}
};
// src/render/camera/CameraRig.ts
/**
* 驾驶双视角镜头控制器（对应 doc/plan.md §5.1 & doc/architecture.md §5.8）
* - 第三人称跟车：阻尼平滑跟随 + 前向预判 + 速度动态 FOV
* - 第一人称驾驶舱：驾驶员位视角，可见方向盘与同步车内仪表
* - 两者之间 0.3s 平滑插值过渡
*/
var CameraRig = class {
	mode = "chase";
	blend = 0;
	transitionSec = .3;
	chasePos = new THREE.Vector3();
	chaseLook = new THREE.Vector3();
	cockpitPos = new THREE.Vector3();
	cockpitLook = new THREE.Vector3();
	desiredPos = new THREE.Vector3();
	desiredLook = new THREE.Vector3();
	tmpOffset = new THREE.Vector3();
	initialized = false;
	demo = 1;
	reverse = 0;
	get inside() {
		return this.blend >= .72;
	}
	get crossingRoof() {
		return this.blend > .42 && this.blend < .97;
	}
	get currentMode() {
		return this.mode;
	}
	setMode(mode) {
		this.mode = mode;
	}
	toggleMode() {
		this.mode = this.mode === "chase" ? "cockpit" : "chase";
		return this.mode;
	}
	highlight(root, camera, progress, region) {
		const side = region === "left" ? -1 : region === "right" ? 1 : root.position.x < 8 ? 1 : -1;
		const end = region === "rear" ? 1 : -1;
		const d = camera.aspect < .9 ? 9.4 : 5.7;
		camera.position.copy(root.position);
		camera.position.x += side * (d - progress * .95);
		camera.position.z += end * (4.35 - progress * 4);
		camera.position.y += 1.7 - progress * .83;
		camera.lookAt(root.position.x, root.position.y + .3, root.position.z + end * 1.55);
		camera.fov = camera.aspect < .9 ? 79 : 52;
		camera.updateProjectionMatrix();
		this.initialized = false;
	}
	exitHighlight(root, camera, progress, reducedMotion) {
		const t = reducedMotion ? .5 : THREE.MathUtils.smoothstep(progress, 0, 1);
		const portrait = camera.aspect < .9;
		camera.position.copy(root.position);
		camera.position.x -= (portrait ? 5 : 4.5) + 1.9 * t;
		camera.position.y += 2.2 - .45 * t;
		camera.position.z += (portrait ? 9 : 6.6) - 1.45 * t;
		camera.lookAt(root.position.x + .18, root.position.y + .4, root.position.z - .65);
		camera.fov = portrait ? 68 : 43;
		camera.updateProjectionMatrix();
		this.initialized = false;
	}
	snap(carRoot, camera, spec) {
		this.initialized = false;
		this.blend = this.mode === "cockpit" ? 1 : 0;
		this.update(carRoot, camera, spec, 80, 1 / 60, true);
	}
	/** 车辆一键复位后立刻摆正跟车机位，避免镜头阻尼从翻转车底扫过。 */
	snapOrientation() {
		this.initialized = false;
		this.reverse = 0;
	}
	update(carRoot, camera, spec, speedKmh, dt, home = false, eye, reducedMotion = false, reversing = false) {
		const targetBlend = this.mode === "cockpit" ? 1 : 0;
		const step = dt / this.transitionSec;
		if (this.blend < targetBlend) this.blend = Math.min(targetBlend, this.blend + step);
		else if (this.blend > targetBlend) this.blend = Math.max(targetBlend, this.blend - step);
		const smoothT = this.blend * this.blend * (3 - 2 * this.blend);
		const speedRatio = Math.min(1, Math.max(0, (speedKmh - 40) / 120));
		const hyperRatio = Math.min(1, Math.max(0, (speedKmh - 120) / 129)) * (reducedMotion ? .35 : 1);
		const portrait = camera.aspect < .85;
		this.demo = THREE.MathUtils.damp(this.demo, home ? 1 : 0, 7.5, dt);
		this.reverse = THREE.MathUtils.damp(this.reverse, reversing && !home ? 1 : 0, 5, dt);
		const demo = this.demo;
		const reverse = this.reverse * (reducedMotion ? .72 : 1);
		const angle = demo * (portrait ? .205 : .54);
		const van = spec.id === "v800";
		const extraRoom = van ? portrait ? 1.58 : 2.84 : (spec.chassisSize.length - 4.4) * 1.22;
		const radius = THREE.MathUtils.lerp(spec.chaseCameraOffset.z + speedRatio * 1.15 + hyperRatio * .55 + reverse * 2.6, (portrait ? 8.52 : 8.12) + extraRoom, demo) + (portrait ? 1.35 : 0);
		this.tmpOffset.set(spec.chaseCameraOffset.x + Math.sin(angle) * radius, THREE.MathUtils.lerp(spec.chaseCameraOffset.y - .23 + speedRatio * .16 - hyperRatio * .14 + reverse * 4.2, van ? 1.82 : 1.56, demo), Math.cos(angle) * radius);
		this.tmpOffset.applyQuaternion(carRoot.quaternion);
		if (!this.initialized) {
			this.chasePos.copy(this.tmpOffset);
			this.initialized = true;
		} else {
			const posDamp = 1 - Math.exp(-9.5 * dt);
			this.chasePos.lerp(this.tmpOffset, posDamp);
		}
		const ahead = THREE.MathUtils.lerp(14 + speedRatio * 5 + hyperRatio * 4 - reverse * 15.7, .5, demo);
		this.chaseLook.set(-Math.sin(angle) * ahead, THREE.MathUtils.lerp(portrait ? -.76 : -.28, (portrait ? 1.35 : 1.08) + (van ? .435 : 0), demo), -Math.cos(angle) * ahead);
		this.chaseLook.applyQuaternion(carRoot.quaternion).add(carRoot.position);
		const driver = eye ?? spec.cockpitCameraOffset;
		this.cockpitPos.set(driver.x, driver.y, driver.z).applyQuaternion(carRoot.quaternion).add(carRoot.position);
		this.cockpitLook.set(driver.x, eye ? -1.7 : -1, -24).applyQuaternion(carRoot.quaternion).add(carRoot.position);
		this.desiredPos.copy(this.chasePos).add(carRoot.position).lerp(this.cockpitPos, smoothT);
		this.desiredLook.lerpVectors(this.chaseLook, this.cockpitLook, smoothT);
		camera.position.copy(this.desiredPos);
		camera.lookAt(this.desiredLook);
		const exteriorFov = THREE.MathUtils.lerp(53 + speedRatio * 6 + hyperRatio * 11, portrait ? 54 : 43.5, demo);
		const targetFov = THREE.MathUtils.lerp(exteriorFov, 62 + speedRatio * 3.5 + hyperRatio * 4.5, smoothT);
		if (Math.abs(camera.fov - targetFov) > .05) {
			camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, 1 - Math.exp(-8 * dt));
			camera.updateProjectionMatrix();
		}
	}
};
// src/render/effects/CollisionEffects.ts
const SMOKE_COUNT = 12;
/**
* 碰撞碎片与街机“正义执行”爆炸特效：
* - 普通碰撞：金属/玻璃/木箱碎片抛物线
* - 街机撞飞违规目标：白热闪核 + 膨胀火球 + 地面冲击波环 + 升腾浓烟 + 炽热火花与碎片
* 所有状态均由 (simTime - 触发时刻) 确定性算出，回放、倒拖、慢动作完全同步。
*/
var CollisionEffects = class {
	root = new THREE.Group();
	shards;
	flash;
	fireball;
	ring;
	smoke;
	dummy = new THREE.Object3D();
	color = new THREE.Color();
	rng = new SeededRandom();
	age = 2;
	hit;
	smashBurst = false;
	smashScale = 1;
	count = 54;
	constructor() {
		this.shards = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(.08), new THREE.MeshStandardMaterial({
			roughness: .3,
			metalness: .45
		}), 54);
		this.shards.frustumCulled = false;
		this.shards.visible = false;
		this.flash = new THREE.Mesh(new THREE.IcosahedronGeometry(.9, 1), new THREE.MeshBasicMaterial({
			color: 0xfff8cc,
			transparent: true,
			opacity: .95,
			blending: THREE.AdditiveBlending,
			depthWrite: false,
			toneMapped: false
		}));
		this.flash.visible = false;
		this.fireball = new THREE.Mesh(new THREE.IcosahedronGeometry(1.15, 2), new THREE.MeshBasicMaterial({
			color: 0xff6218,
			transparent: true,
			opacity: .88,
			blending: THREE.AdditiveBlending,
			depthWrite: false,
			toneMapped: false
		}));
		this.fireball.visible = false;
		this.ring = new THREE.Mesh(new THREE.RingGeometry(.65, 1, 28), new THREE.MeshBasicMaterial({
			color: 0xffc94d,
			side: THREE.DoubleSide,
			transparent: true,
			opacity: .85,
			blending: THREE.AdditiveBlending,
			depthWrite: false,
			toneMapped: false
		}));
		this.ring.rotation.x = -Math.PI / 2;
		this.ring.visible = false;
		this.smoke = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(.65, 1), new THREE.MeshLambertMaterial({
			color: 2829616,
			transparent: true,
			opacity: .65,
			depthWrite: false
		}), SMOKE_COUNT);
		this.smoke.frustumCulled = false;
		this.smoke.visible = false;
		this.root.add(this.shards, this.smoke, this.fireball, this.flash, this.ring);
	}
	update(state, tail) {
		this.shards.visible = false;
		this.flash.visible = false;
		this.fireball.visible = false;
		this.ring.visible = false;
		this.smoke.visible = false;
		this.hit = void 0;
		this.smashBurst = false;
		let originPos;
		let power = .7;
		let seedTime = 0;
		let wood = false;
		let explosive = false;
		for (let i = state.impacts.length - 1; i >= 0; i--) {
			const hit = state.impacts[i];
			const t = state.simTime - hit.firstAt + tail;
			if (t > 1.35) break;
			if (t < 0 || !hit.position) continue;
			this.age = t;
			this.hit = hit;
			originPos = hit.position;
			power = Math.min(1, .24 + hit.peakImpulse / 16500);
			seedTime = hit.firstAt;
			wood = hit.kind === "debris";
			break;
		}
		if (!originPos && state.lastSmash) {
			const t = state.simTime - state.lastSmash.at;
			if (t >= 0 && t <= 1.45) {
				this.age = t;
				this.smashBurst = true;
				explosive = state.lastSmash.explosive;
				this.smashScale = state.lastSmash.scale;
				originPos = {
					x: state.lastSmash.x,
					y: state.lastSmash.y,
					s: state.lastSmash.s
				};
				power = 1;
				seedTime = state.lastSmash.at;
			}
		}
		if (!originPos) return;
		const t = this.age;
		const worldZ = state.originOffsetZ - originPos.s;
		const colors = this.smashBurst ? [
			0xfff275,
			0xff8c1a,
			0xff3b1f,
			0xffd040,
			2500136
		] : wood ? [
			7685411,
			0xb57635,
			0xf9b660
		] : [
			1976627,
			0xd4edf5,
			8856606,
			7108732,
			1119512
		];
		this.shards.count = Math.round(this.count * power);
		this.rng.setState(Math.floor(seedTime * 100) + 1);
		const burstMul = this.smashBurst ? 1.45 * this.smashScale : 1;
		for (let i = 0; i < this.shards.count; i++) {
			const vx = this.rng.range(-8.5, 8.5) * power * burstMul;
			const vy = this.rng.range(1.2, this.smashBurst ? 11.5 : 5.5) * power * burstMul;
			const vz = this.rng.range(-8.5, 5.5) * power * burstMul;
			const y = originPos.y + vy * t - 5.4 * t * t;
			this.dummy.position.set(originPos.x + vx * t, Math.max(.05, y), worldZ + vz * t);
			this.dummy.rotation.set(vx * t * 1.4, vy * t * 4, vz * t * 3);
			this.dummy.scale.set(wood ? 2.5 : this.smashBurst ? 2.1 : 1.3, .42, this.rng.range(.5, 2.6)).multiplyScalar(Math.min(1, (1.45 - t) * 2.5));
			this.dummy.updateMatrix();
			this.shards.setMatrixAt(i, this.dummy.matrix);
			this.shards.setColorAt(i, this.color.setHex(colors[i % colors.length]));
		}
		this.shards.visible = true;
		this.shards.instanceMatrix.needsUpdate = true;
		this.shards.instanceColor.needsUpdate = true;
		if (this.smashBurst && explosive) {
			const sc = this.smashScale;
			if (t < .28) {
				const p = t / .28;
				this.flash.visible = true;
				this.flash.position.set(originPos.x, originPos.y + .4 + p * .8, worldZ);
				this.flash.scale.setScalar((.7 + p * 2.8) * sc);
				this.flash.material.opacity = (1 - p) * .95;
			}
			if (t < .78) {
				const p = t / .78;
				const ease = 1 - (1 - p) * (1 - p);
				this.fireball.visible = true;
				this.fireball.position.set(originPos.x, originPos.y + .6 + ease * 3.4, worldZ);
				this.fireball.rotation.set(t * 2.8, t * 3.5, 0);
				this.fireball.scale.setScalar((1.15 + ease * 4.6) * sc);
				const fMat = this.fireball.material;
				fMat.color.setHex(p < .35 ? 0xffae24 : 0xff3b14);
				fMat.opacity = Math.max(0, (1 - p) * .92);
			}
			if (t < .68) {
				const p = t / .68;
				const ease = 1 - (1 - p) * (1 - p);
				this.ring.visible = true;
				this.ring.position.set(originPos.x, Math.max(.24, originPos.y), worldZ);
				this.ring.rotation.x = originPos.y > 1.8 ? -Math.PI * .28 : -Math.PI / 2;
				this.ring.scale.setScalar((1.2 + ease * 10.5) * sc);
				this.ring.material.opacity = (1 - p) * .92;
			}
			if (t < 1.45) {
				const p = t / 1.45;
				const sMat = this.smoke.material;
				sMat.opacity = Math.max(0, (1 - p) * .58);
				this.smoke.count = SMOKE_COUNT;
				for (let i = 0; i < SMOKE_COUNT; i++) {
					const ang = i / SMOKE_COUNT * Math.PI * 2 + seedTime;
					const rad = (.4 + p * 3.2) * sc * (.65 + i % 3 * .25);
					const rise = (.8 + p * (4.2 + i % 4 * 1.1)) * sc;
					this.dummy.position.set(originPos.x + Math.cos(ang) * rad, originPos.y + rise, worldZ + Math.sin(ang) * rad);
					this.dummy.rotation.set(i + t, i * .7 - t, 0);
					this.dummy.scale.setScalar((.6 + p * 2.3) * sc);
					this.dummy.updateMatrix();
					this.smoke.setMatrixAt(i, this.dummy.matrix);
				}
				this.smoke.visible = true;
				this.smoke.instanceMatrix.needsUpdate = true;
			}
		}
	}
	shake(camera) {
		if (this.smashBurst && this.age <= .42) {
			const amp = (1 - this.age / .42) ** 2 * Math.min(1.65, this.smashScale);
			camera.translateX(Math.cos(this.age * 96) * amp * .056);
			camera.translateY(Math.sin(this.age * 78) * amp * .072);
			camera.rotateZ(Math.cos(this.age * 88) * amp * .022);
			return;
		}
		if (!this.hit || this.age > .46) return;
		const amp = Math.min(1, this.hit.peakImpulse / 9800) * (1 - this.age / .46) ** 2;
		camera.translateX(Math.cos(this.age * 119) * amp * .083);
		camera.translateY(Math.sin(this.age * 93) * amp * .09);
		camera.rotateZ(Math.cos(this.age * 107) * amp * .026);
	}
};
// src/render/effects/SpeedFx.ts
const STREAK_COUNT = 34;
/**
* 高速速度感特效系统（F2 + F5）：
* - 全档：动态微抖、桥面/路面伸缩缝“咯噔”、擦肩超车侧向气流推力、出隧道曝光过冲
* - Q1+：仅主镜头可见的 3D 气流速度线（挂在 layer 3，不污染三面后视镜）
* - Q2+：单通道径向动态模糊 + 边缘微色差 + 暗角（复用当前帧缓冲，零重绘）
* - 支持“减弱动效”开关一键收敛强度
*/
var SpeedFx = class {
	streaks;
	reducedMotion = false;
	dummy = new THREE.Object3D();
	streakSeeds = [];
	passedIds = /* @__PURE__ */ new Map();
	kickX = 0;
	jointImpulse = 0;
	lastJointIndex = -1;
	prevTunnelCover = 0;
	tunnelDark = 0;
	tunnelFlash = 0;
	lastPlayerS = NaN;
	phase = 0;
	fbTex = null;
	fbW = 0;
	fbH = 0;
	postScene = null;
	postCam = null;
	postMat = null;
	copyOrigin = new THREE.Vector2(0, 0);
	drawSize = new THREE.Vector2();
	constructor() {
		const geo = new THREE.BoxGeometry(.022, .022, 1);
		const mat = new THREE.MeshBasicMaterial({
			color: 0xeef8ff,
			transparent: true,
			opacity: .34,
			depthWrite: false,
			blending: THREE.AdditiveBlending,
			toneMapped: false
		});
		this.streaks = new THREE.InstancedMesh(geo, mat, STREAK_COUNT);
		this.streaks.frustumCulled = false;
		this.streaks.layers.set(3);
		this.streaks.visible = false;
		for (let i = 0; i < STREAK_COUNT; i++) {
			const angle = (i % 2 === 0 ? 1 : -1) * (.28 + i * 7 % 17 / 17 * 1.15);
			const radius = 2.6 + i * 13 % 11 * .36;
			const phase = i * 29 % 100 / 100;
			const len = 1.6 + i * 5 % 7 * .45;
			this.streakSeeds.push({
				angle,
				radius,
				phase,
				len
			});
		}
	}
	/** 返回当前归一化高速强度（105→249 km/h）与极速段强度（165→249 km/h） */
	intensity(speedKmh) {
		const scale = this.reducedMotion ? .25 : 1;
		return {
			s01: THREE.MathUtils.clamp((speedKmh - 105) / 144, 0, 1) * scale,
			high01: THREE.MathUtils.clamp((speedKmh - 165) / 84, 0, 1) * scale
		};
	}
	/** 每帧更新 3D 风线、伸缩缝脉冲、超车气流推力与隧道进出明暗视觉适应 */
	update(dt, state, carRoot, qualityTier, tunnelCover, activeDrive) {
		const speedKmh = state.pose.speedKmh;
		const { s01 } = this.intensity(speedKmh);
		const d = Math.min(dt, .05);
		this.phase += d * (1 + s01 * 2.8);
		const playerS = state.originOffsetZ - state.pose.position.z;
		const jointIndex = Math.floor(playerS / 36);
		if (activeDrive && speedKmh > 95 && this.lastJointIndex >= 0 && jointIndex > this.lastJointIndex) this.jointImpulse = Math.min(1, .35 + s01 * .65);
		this.lastJointIndex = jointIndex;
		this.jointImpulse *= Math.exp(-18 * d);
		this.kickX *= Math.exp(-11 * d);
		if (activeDrive && speedKmh >= 110) {
			for (const car of state.traffic) {
				const ds = car.s - playerS;
				const dx = car.x - state.pose.position.x;
				const halfLen = vehicleLength(car) * .5 + 2.4;
				if (Math.abs(ds) < halfLen && Math.abs(dx) < 3.5 && Math.abs(dx) > 1.2) {
					const prev = this.passedIds.get(car.id) ?? -99;
					if (state.simTime - prev > 1.8) {
						this.passedIds.set(car.id, state.simTime);
						const pushDir = dx > 0 ? -1 : 1;
						this.kickX = THREE.MathUtils.clamp(this.kickX + pushDir * (.45 + s01 * .55), -1, 1);
					}
				}
			}
			if (this.passedIds.size > 48) this.passedIds.clear();
		}
		const jumped = Number.isNaN(this.lastPlayerS) || Math.abs(playerS - this.lastPlayerS) > 35;
		if (activeDrive) {
			if (jumped && state.replay) {
				const tunnel = nextTunnelBounds(playerS);
				const intoTunnel = playerS - tunnel.enterS;
				const outOfTunnel = playerS - tunnel.exitS;
				this.tunnelDark = intoTunnel >= -4 && intoTunnel <= 62 ? Math.max(0, 1 - Math.max(0, intoTunnel) / 62) * .9 : 0;
				this.tunnelFlash = outOfTunnel >= -4 && outOfTunnel <= 78 ? Math.max(0, 1 - Math.max(0, outOfTunnel) / 78) * .92 : 0;
			} else if (!jumped) {
				if (this.prevTunnelCover < .32 && tunnelCover >= .32) {
					this.tunnelDark = 1;
					this.tunnelFlash = 0;
				} else if (this.prevTunnelCover > .55 && tunnelCover <= .55) {
					this.tunnelFlash = 1;
					this.tunnelDark = 0;
				}
			}
		} else {
			this.tunnelDark = 0;
			this.tunnelFlash = 0;
		}
		this.prevTunnelCover = tunnelCover;
		this.lastPlayerS = playerS;
		this.tunnelDark *= Math.exp(-.92 * d);
		this.tunnelFlash *= Math.exp(-.82 * d);
		if (this.tunnelDark < .01) this.tunnelDark = 0;
		if (this.tunnelFlash < .01) this.tunnelFlash = 0;
		const adaptScale = this.reducedMotion ? .35 : 1;
		const darkAdapt = this.tunnelDark * adaptScale;
		const glareAdapt = this.tunnelFlash * adaptScale;
		const exposureBoost = glareAdapt * .95 - darkAdapt * .72;
		const showStreaks = activeDrive && !this.reducedMotion && qualityTier !== "Q0" && s01 > .08;
		this.streaks.visible = showStreaks;
		if (showStreaks) {
			const mat = this.streaks.material;
			mat.opacity = .08 + s01 * .34;
			const speedMs = Math.max(20, state.pose.forwardSpeedMs);
			const count = qualityTier === "Q1" ? Math.floor(STREAK_COUNT * .55) : STREAK_COUNT;
			this.streaks.count = count;
			for (let i = 0; i < count; i++) {
				const seed = this.streakSeeds[i];
				const span = 44;
				const zLocal = -44 + ((seed.phase * span + playerS % span) % span - 8) + 10;
				const xLocal = Math.sin(seed.angle) * seed.radius;
				const yLocal = .55 + Math.abs(Math.cos(seed.angle)) * seed.radius * .62;
				this.dummy.position.set(xLocal, yLocal, zLocal).applyQuaternion(carRoot.quaternion).add(carRoot.position);
				this.dummy.quaternion.copy(carRoot.quaternion);
				const streakLen = seed.len * (.65 + speedMs / 69 * 2.2);
				this.dummy.scale.set(1, 1, streakLen);
				this.dummy.updateMatrix();
				this.streaks.setMatrixAt(i, this.dummy.matrix);
			}
			this.streaks.instanceMatrix.needsUpdate = true;
		}
		return {
			exposureBoost,
			darkAdapt,
			glareAdapt
		};
	}
	/** 将高速微抖、伸缩缝颠簸、擦肩气流侧推以及爆胎颠簸叠加到主相机 */
	applyCameraMotion(camera, speedKmh, activeDrive, tireBlowout = false, blowoutSide = 1) {
		if (!activeDrive) return;
		const { s01, high01 } = this.intensity(speedKmh);
		const scale = this.reducedMotion ? .2 : 1;
		if (this.jointImpulse > .01) camera.translateY(Math.sin(this.jointImpulse * Math.PI) * .016 * scale);
		if (Math.abs(this.kickX) > .01) {
			camera.translateX(this.kickX * .038 * scale);
			camera.rotateZ(-this.kickX * .0055 * scale);
		}
		if (tireBlowout && speedKmh > 15) {
			const thumpT = this.phase * 14;
			const amp = Math.min(1, speedKmh / 100) * scale;
			camera.translateY(Math.sin(thumpT) * .022 * amp);
			camera.translateX(Math.cos(thumpT * .5) * .014 * amp);
			camera.rotateZ((-blowoutSide * .018 + Math.sin(thumpT) * .009) * amp);
		}
		if (s01 > .05) {
			const amp = s01 * .006 + high01 * .011;
			const t = this.phase * 22;
			camera.translateX(Math.sin(t * 1.7) * amp);
			camera.translateY(Math.cos(t * 2.3) * amp * .85);
			camera.rotateZ(Math.sin(t * 1.1) * high01 * .0022);
		}
	}
	/** 单通道径向动态模糊 + 边缘微色差 + 速度暗角（仅 Q2+ 且速度 > 130 km/h） */
	renderPost(renderer, speedKmh, qualityTier, active) {
		if (!active || this.reducedMotion || qualityTier !== "Q2" && qualityTier !== "Q3") return;
		const blurAmt = THREE.MathUtils.clamp((speedKmh - 130) / 119, 0, 1);
		if (blurAmt <= .02) return;
		const size = renderer.getDrawingBufferSize(this.drawSize);
		const w = Math.max(1, Math.floor(size.x));
		const h = Math.max(1, Math.floor(size.y));
		if (!this.fbTex || this.fbW !== w || this.fbH !== h) {
			this.fbTex?.dispose();
			this.fbTex = new THREE.FramebufferTexture(w, h);
			this.fbTex.minFilter = THREE.LinearFilter;
			this.fbTex.magFilter = THREE.LinearFilter;
			this.fbW = w;
			this.fbH = h;
		}
		if (!this.postScene || !this.postCam || !this.postMat) {
			this.postScene = new THREE.Scene();
			this.postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
			this.postMat = new THREE.ShaderMaterial({
				depthTest: false,
				depthWrite: false,
				uniforms: {
					tDiffuse: { value: this.fbTex },
					uStrength: { value: 0 },
					uChroma: { value: 0 },
					uVignette: { value: 0 },
					uTime: { value: 0 }
				},
				vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = vec4(position.xy, 0.0, 1.0);
          }
        `,
				fragmentShader: `
          uniform sampler2D tDiffuse;
          uniform float uStrength;
          uniform float uChroma;
          uniform float uVignette;
          uniform float uTime;
          varying vec2 vUv;

          void main() {
            vec2 center = vec2(0.5, 0.46);
            vec2 delta = vUv - center;
            float dist = length(delta);
            // 中央清晰区保留视野，外围按径向拉伸模糊
            float edge = smoothstep(0.24, 0.88, dist);
            vec2 stepVec = delta * (uStrength * edge * 0.026);

            vec3 col = texture2D(tDiffuse, vUv).rgb * 0.28;
            col += texture2D(tDiffuse, vUv - stepVec * 0.4).rgb * 0.22;
            col += texture2D(tDiffuse, vUv - stepVec * 0.85).rgb * 0.18;
            col += texture2D(tDiffuse, vUv - stepVec * 1.35).rgb * 0.14;
            col += texture2D(tDiffuse, vUv - stepVec * 1.95).rgb * 0.10;
            col += texture2D(tDiffuse, vUv - stepVec * 2.65).rgb * 0.08;

            // 极速段边缘微色差
            if (uChroma > 0.001 && edge > 0.15) {
              vec2 cOff = delta * (uChroma * edge * 0.009);
              float r = texture2D(tDiffuse, vUv + cOff).r;
              float b = texture2D(tDiffuse, vUv - cOff).b;
              col.r = mix(col.r, r, 0.55);
              col.b = mix(col.b, b, 0.55);
            }

            // 屏幕外缘柔和速度线丝纹
            float angle = atan(delta.y, delta.x);
            float rays = pow(abs(sin(angle * 38.0 + sin(uTime * 14.0) * 1.6)), 18.0);
            col += vec3(0.85, 0.94, 1.0) * rays * smoothstep(0.52, 0.92, dist) * uStrength * 0.16;

            // 柔和暗角聚焦前方道路
            float vig = 1.0 - smoothstep(0.42, 1.02, dist) * uVignette;
            gl_FragColor = vec4(col * vig, 1.0);
          }
        `
			});
			this.postScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.postMat));
		}
		this.postMat.uniforms.tDiffuse.value = this.fbTex;
		this.postMat.uniforms.uStrength.value = blurAmt * (qualityTier === "Q3" ? 1 : .72);
		this.postMat.uniforms.uChroma.value = THREE.MathUtils.clamp((speedKmh - 180) / 69, 0, 1);
		this.postMat.uniforms.uVignette.value = blurAmt * .24;
		this.postMat.uniforms.uTime.value = this.phase;
		renderer.copyFramebufferToTexture(this.fbTex, this.copyOrigin);
		const prevAutoClear = renderer.autoClear;
		renderer.autoClear = false;
		renderer.render(this.postScene, this.postCam);
		renderer.autoClear = prevAutoClear;
	}
	reset() {
		this.passedIds.clear();
		this.kickX = 0;
		this.jointImpulse = 0;
		this.lastJointIndex = -1;
		this.tunnelDark = 0;
		this.tunnelFlash = 0;
		this.lastPlayerS = NaN;
	}
	dispose() {
		this.fbTex?.dispose();
		this.fbTex = null;
		this.postMat?.dispose();
		this.postMat = null;
	}
};
// douyin-mini/build-src/CanvasMirrorSystem.ts
/**
* 纯画布坐标版三面实时后视镜（脱离 DOM getBoundingClientRect()，适用于抖音小站容器）。
* 所有离屏 RenderTarget 严格使用 samples: 0，避免真机 MSAA FBO 故障。
*/
var CanvasMirrorSystem = class {
	renderer;
	scene;
	channels;
	blitScene = new THREE.Scene();
	blitCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
	blitMaterial;
	sideFeed;
	rects = {
		left: null,
		center: null,
		right: null
	};
	frameCounter = 0;
	sideInterval = 4;
	tmpWorldPos = new THREE.Vector3();
	tmpWorldLook = new THREE.Vector3();
	tmpUp = new THREE.Vector3(0, 1, 0);
	constructor(renderer, scene) {
		this.renderer = renderer;
		this.scene = scene;
		this.blitMaterial = new THREE.ShaderMaterial({
			uniforms: {
				tMirror: { value: null },
				size: { value: new THREE.Vector2(128, 64) }
			},
			vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
			fragmentShader: `
        precision highp float;
        uniform sampler2D tMirror;
        uniform vec2 size;
        varying vec2 vUv;
        void main() {
          vec2 p = vUv * 2. - 1.;
          vec2 corner = abs(p) * size * .5 - size * .5 + 8.;
          if (length(max(corner, 0.)) > 8.) discard;
          float r = dot(p, p);
          vec2 mirroredUv = .5 + vec2(-p.x, p.y) * (.49 + .005 * r);
          vec4 col = texture2D(tMirror, mirroredUv);
          gl_FragColor = vec4(col.rgb * vec3(.93, .98, 1.) * (1. - .105 * r), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
			depthTest: false,
			depthWrite: false
		});
		this.blitScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.blitMaterial));
		const makeChannel = (key, w, h, fov, localPos, localLookAt) => {
			const cam = new THREE.PerspectiveCamera(fov, w / h, .25, 220);
			cam.layers.enable(4);
			return {
				key,
				camera: cam,
				target: new THREE.WebGLRenderTarget(w, h, {
					minFilter: THREE.LinearFilter,
					magFilter: THREE.LinearFilter,
					depthBuffer: true,
					stencilBuffer: false,
					samples: 0
				}),
				localPos,
				localLookAt
			};
		};
		this.channels = [
			makeChannel("center", 224, 72, 25, new THREE.Vector3(0, .92, .35), new THREE.Vector3(0, .72, 26)),
			makeChannel("left", 140, 76, 31, new THREE.Vector3(-1.05, .42, -.35), new THREE.Vector3(-1.68, .24, 24)),
			makeChannel("right", 140, 76, 31, new THREE.Vector3(1.05, .42, -.35), new THREE.Vector3(1.68, .24, 24))
		];
		this.sideFeed = new THREE.ShaderMaterial({
			uniforms: {
				left: { value: this.channels[1].target.texture },
				right: { value: this.channels[2].target.texture }
			},
			vertexShader: `
        varying vec3 mirrorUV;
        void main() {
          float l = step(0., position.x);
          mirrorUV = vec3((position.x + mix(1.04, -.86, l)) / .18, (position.y - .95) / .10, l);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }
      `,
			fragmentShader: `
        precision highp float;
        uniform sampler2D left;
        uniform sampler2D right;
        varying vec3 mirrorUV;
        void main() {
          vec2 st = clamp(mirrorUV.xy, 0., 1.);
          gl_FragColor = mirrorUV.z > .5 ? texture2D(left, st) : texture2D(right, st);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `
		});
	}
	setRects(rects) {
		this.rects = rects;
	}
	/** 将三面镜离屏渲染至 RenderTarget 并合成到主画布指定逻辑像素矩形内 */
	renderMirrors(carRoot, viewWidth, viewHeight) {
		if (viewWidth <= 0 || viewHeight <= 0) return;
		if (!this.rects.center && !this.rects.left && !this.rects.right) return;
		this.frameCounter++;
		const renderer = this.renderer;
		const wasCarVisible = carRoot.visible;
		const prevShadowAuto = renderer.shadowMap.autoUpdate;
		carRoot.visible = false;
		renderer.shadowMap.autoUpdate = false;
		for (let i = 0; i < this.channels.length; i++) {
			const ch = this.channels[i];
			const rect = this.rects[ch.key];
			if (!rect || rect.w < 4 || rect.h < 4) continue;
			if (!(this.frameCounter === 1 || (ch.key === "center" ? this.frameCounter % 2 === 0 : this.frameCounter % this.sideInterval === (ch.key === "left" ? 1 : 3)))) continue;
			const aspect = rect.w / rect.h;
			if (Math.abs(ch.camera.aspect - aspect) > .02) {
				ch.camera.aspect = aspect;
				ch.camera.updateProjectionMatrix();
			}
			this.tmpWorldPos.copy(ch.localPos).applyQuaternion(carRoot.quaternion).add(carRoot.position);
			this.tmpWorldLook.copy(ch.localLookAt).applyQuaternion(carRoot.quaternion).add(carRoot.position);
			ch.camera.position.copy(this.tmpWorldPos);
			ch.camera.up.copy(this.tmpUp).applyQuaternion(carRoot.quaternion);
			ch.camera.lookAt(this.tmpWorldLook);
			renderer.setRenderTarget(ch.target);
			renderer.clear();
			renderer.render(this.scene, ch.camera);
		}
		renderer.shadowMap.autoUpdate = prevShadowAuto;
		carRoot.visible = wasCarVisible;
		renderer.setRenderTarget(null);
		const prevAutoClear = renderer.autoClear;
		renderer.autoClear = false;
		renderer.setScissorTest(true);
		for (const ch of this.channels) {
			const rect = this.rects[ch.key];
			if (!rect || rect.w < 4 || rect.h < 4) continue;
			const vx = Math.floor(rect.x);
			const vy = Math.floor(viewHeight - (rect.y + rect.h));
			const vw = Math.ceil(rect.w);
			const vh = Math.ceil(rect.h);
			renderer.setViewport(vx, vy, vw, vh);
			renderer.setScissor(vx, vy, vw, vh);
			this.blitMaterial.uniforms.tMirror.value = ch.target.texture;
			this.blitMaterial.uniforms.size.value.set(vw, vh);
			renderer.render(this.blitScene, this.blitCamera);
		}
		renderer.setScissorTest(false);
		renderer.setViewport(0, 0, viewWidth, viewHeight);
		renderer.autoClear = prevAutoClear;
	}
	dispose() {
		for (const ch of this.channels) ch.target.dispose();
		this.blitMaterial.dispose();
		this.sideFeed.dispose();
	}
};
// douyin-mini/build-src/xviewer-shim.ts
/**
* 极简 Viewer 兼容壳（替代 @xviewer.js/core），直接复用 r160 原生 WebGLRenderer 与 GLTFLoader。
*/
var MinimalViewer = class {
	renderer;
	scene;
	camera;
	canvas;
	resources;
	compiler = { add: async () => {} };
	gltfLoader = new GLTFLoader();
	constructor(renderer, scene, camera, canvas) {
		this.renderer = renderer;
		this.scene = scene;
		this.camera = camera;
		this.canvas = canvas;
		this.resources = { load: async (opts) => {
			return await this.gltfLoader.loadAsync(opts.url);
		} };
	}
	createRenderTarget(width, height) {
		return new THREE.WebGLRenderTarget(width, height, {
			minFilter: THREE.LinearFilter,
			magFilter: THREE.LinearFilter,
			depthBuffer: true,
			stencilBuffer: false,
			samples: 0
		});
	}
};
export { CameraRig, CanvasMirrorSystem, CarView, CollisionEffects, CombatView, HIGHWAY_FOG_END, HIGHWAY_FOG_MAX, HighwayView, MinimalViewer, SpeedFx, TrafficView, daylight, loadLandscape, skyHaze, tunnelCover, vehicleLength };

function __roundRect(c,x,y,w,h,r){if(typeof c.roundRect==="function"){c.roundRect(x,y,w,h,r);return;}var a=Array.isArray(r)?r:[r||0,r||0,r||0,r||0];var k=function(v){return Math.max(0,Math.min(v||0,Math.abs(w)/2,Math.abs(h)/2));};var tl=k(a[0]),tr=k(a[1]),br=k(a[2]),bl=k(a[3]);c.moveTo(x+tl,y);c.lineTo(x+w-tr,y);c.quadraticCurveTo(x+w,y,x+w,y+tr);c.lineTo(x+w,y+h-br);c.quadraticCurveTo(x+w,y+h,x+w-br,y+h);c.lineTo(x+bl,y+h);c.quadraticCurveTo(x,y+h,x,y+h-bl);c.lineTo(x,y+tl);c.quadraticCurveTo(x,y,x+tl,y);c.closePath();}
function __clip(c){if(typeof c.clip==="function"){c.clip();}}
function __ellipse(c,x,y,rx,ry,rot,sa,ea){if(typeof c.ellipse==="function"){c.ellipse(x,y,rx,ry,rot,sa,ea);return;}c.save();c.translate(x,y);if(rot)c.rotate(rot);c.scale(Math.max(rx,1e-3),Math.max(ry,1e-3));c.arc(0,0,1,sa,ea);c.restore();}
function __shadowPatch(pen,w,h){if(typeof pen.createImageData==="function"&&typeof pen.putImageData==="function"){var image=pen.createImageData(w,h);for(var y=0;y<h;y++){for(var x=0;x<w;x++){var dx=Math.abs(x/64-1.5),dz=Math.abs(y/64-3);var distance=Math.hypot(Math.max(0,dx-0.53),Math.max(0,dz-1.69));var shade=1-THREE.MathUtils.smoothstep(distance,0.13,0.86);var wheel=Math.hypot((dx-0.79)*1.45,dz-1.32);var tire=1-THREE.MathUtils.smoothstep(wheel,0.1,0.42);image.data[(y*w+x)*4+3]=Math.min(247,shade*190+tire*100);}}pen.putImageData(image,0,0);return;}var grad=pen.createRadialGradient(w/2,h/2,w*0.1,w/2,h/2,h*0.48);grad.addColorStop(0,"rgba(0,0,0,0.85)");grad.addColorStop(0.55,"rgba(0,0,0,0.45)");grad.addColorStop(1,"rgba(0,0,0,0)");pen.fillStyle=grad;pen.fillRect(0,0,w,h);}
