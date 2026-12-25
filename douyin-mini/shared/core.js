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
/** 生成新会话种子（仅在应用层调用，核心逻辑只消费传入的种子） */
function randomSeed() {
	return Math.random() * 0xffffffff >>> 0;
}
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
/**
* 返回对向第 laneIndex 条车道的横向中心 X 坐标（位于 −X 侧）
*/
function getOppositeLaneCenterX(laneIndex) {
	return -getForwardLaneCenterX(laneIndex);
}
// src/core/combat/ItemSystem.ts
const ITEM_KINDS = [
	"missile",
	"emp",
	"frog"
];
const lanes = [
	0,
	1,
	2
];
/** 独立随机序列。前进里程只决定何时生成，投放后固定世界坐标，不随倒车、浮动原点移动。 */
var ItemSystem = class {
	rng = new SeededRandom();
	nextDistance = 0;
	nextId = 1;
	reset(seed) {
		this.rng.setState(seed ^ 49961825);
		this.nextDistance = this.rng.range(600, 800);
		this.nextId = 1;
	}
	save() {
		return {
			seed: this.rng.getState(),
			nextDistance: this.nextDistance,
			nextId: this.nextId
		};
	}
	restore(s) {
		this.rng.setState(s.seed);
		this.nextDistance = s.nextDistance;
		this.nextId = s.nextId;
	}
	supply(inv, distance, s, x, pursuing, hazard) {
		if (pursuing && this.nextDistance > distance + 360 && !inv.boxes.some((b) => b.s > s + 140)) this.nextDistance = distance + 360;
		if (this.nextDistance > distance + 360 || inv.boxes.length >= 4) return;
		const nearest = lanes.reduce((a, b) => Math.abs(getForwardLaneCenterX(b) - x) < Math.abs(getForwardLaneCenterX(a) - x) ? b : a);
		const lane = pursuing && this.rng.next() < .55 ? nearest : this.rng.pick(lanes);
		inv.boxes.push({
			id: this.nextId++,
			s: s + Math.max(0, this.nextDistance - distance),
			x: getForwardLaneCenterX(lane),
			kind: this.rng.pick(ITEM_KINDS)
		});
		const stage = Math.min(3, Math.floor(this.nextDistance / 1e4));
		const spacing = this.nextDistance < 2e3 ? this.rng.range(600, 800) : pursuing ? this.rng.range(145, 220) : this.rng.range(410, 570) - stage * 45;
		this.nextDistance += (hazard && distance >= 2e3 ? 1.35 : 1) * spacing;
	}
	pickUp(inv, prevS, s, x) {
		let picked = false;
		for (let i = inv.boxes.length - 1; i >= 0; i--) {
			const box = inv.boxes[i];
			if (box.s < s - 35 || box.s > s + 800) {
				inv.boxes.splice(i, 1);
				continue;
			}
			if (box.s < Math.min(prevS, s) - 2 || box.s > Math.max(prevS, s) + 2 || Math.abs(box.x - x) > 1.48) continue;
			const existing = inv.slots.find((s) => s?.kind === box.kind && s.count < 99);
			if (existing) {
				existing.count = Math.min(99, existing.count + 10);
				inv.boxes.splice(i, 1);
				picked = true;
				continue;
			}
			const slot = inv.slots.indexOf(null);
			if (slot < 0) continue;
			inv.slots[slot] = {
				kind: box.kind,
				count: 10
			};
			if (!inv.slots[inv.selected]) inv.selected = slot;
			inv.boxes.splice(i, 1);
			picked = true;
		}
		return picked;
	}
};
// src/core/traffic/VehicleKinds.ts
const VEHICLE_KINDS = [
	"sedan",
	"truck",
	"etrike",
	"ebike",
	"van",
	"bus",
	"suv",
	"tractor",
	"police"
];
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
function kindToIndex(kind) {
	const idx = kind ? VEHICLE_KINDS.indexOf(kind) : 0;
	return idx >= 0 ? idx : 0;
}
function indexToKind(idx) {
	return VEHICLE_KINDS[idx] ?? "sedan";
}
/** 按路段配比挑选街机模式新增车种（保持主体仍是常见车流，适度穿插中国特色路人与误入非机动车） */
function pickArcadeKind(biome, roll, lane, behind) {
	if (behind) {
		if (roll < .35) return "suv";
		if (roll < .55) return "van";
		return "sedan";
	}
	if (lane === 3) {
		if (biome === "plain" && roll < .25) return "tractor";
		return roll < .56 ? "etrike" : "ebike";
	}
	if (lane === 0) {
		if (roll < .38) return "suv";
		if (roll < .48) return "van";
		return "sedan";
	}
	if (lane === 1) {
		if (roll < .16) return "van";
		if (roll < .28) return "suv";
		if (roll < .36) return "bus";
		if (roll < .48) return "truck";
		return "sedan";
	}
	if (biome === "suburb") {
		if (roll < .14) return "etrike";
		if (roll < .26) return "ebike";
		if (roll < .42) return "van";
		if (roll < .54) return "bus";
		if (roll < .68) return "truck";
		return "sedan";
	}
	if (biome === "plain") {
		if (roll < .08) return "tractor";
		if (roll < .16) return "etrike";
		if (roll < .22) return "ebike";
		if (roll < .38) return "van";
		if (roll < .52) return "bus";
		if (roll < .68) return "truck";
		return "sedan";
	}
	if (roll < .09) return "etrike";
	if (roll < .15) return "ebike";
	if (roll < .32) return "van";
	if (roll < .48) return "bus";
	if (roll < .68) return "truck";
	return "sedan";
}
// src/core/traffic/TrafficSystem.ts
const TRUCK_LENGTH = 8.17;
const vehicleKind = (car) => car.kind ?? (car.truck ? "truck" : "sedan");
const vehicleLength = (car) => VEHICLE_KIND_SPECS[vehicleKind(car)].length;
const vehicleWidth = (car) => VEHICLE_KIND_SPECS[vehicleKind(car)].width;
const vehicleHeight = (car) => VEHICLE_KIND_SPECS[vehicleKind(car)].height;
const LANES = [
	0,
	1,
	2
];
const BACK = 340;
const FRONT = 520;
function acceleration(car, leader) {
	const v = car.speed;
	let penalty = 0;
	if (leader) {
		const gap = Math.max(.1, (leader.s - car.s) * car.direction - (vehicleLength(car) + vehicleLength(leader)) / 2);
		penalty = ((2.5 + Math.max(0, v * 1.35 + v * (v - leader.speed) / (2 * Math.sqrt(6)))) / gap) ** 2;
	}
	return Math.max(-9, 2 * (1 - (v / car.cruise) ** 4 - penalty));
}
/** 绝对沿路坐标 s 向前递增。换原点只影响显示与刚体坐标，不影响跟车。 */
var TrafficSystem = class {
	cars = [];
	reset(rng, arcade = false) {
		this.cars.length = 0;
		const add = (lane, s, kmh, direction, truck, kindOverride) => {
			const x = direction === 1 ? getForwardLaneCenterX(lane) : getOppositeLaneCenterX(lane === 3 ? 2 : lane);
			const kind = kindOverride ?? (truck ? "truck" : "sedan");
			const spec = VEHICLE_KIND_SPECS[kind];
			const speed = kmh / 3.6;
			const isTruck = kind === "truck";
			this.cars.push({
				id: this.cars.length + 1,
				lane,
				direction,
				s,
				x,
				prevS: s,
				prevX: x,
				speed,
				cruise: speed,
				yaw: direction === 1 ? 0 : Math.PI,
				braking: false,
				cooldown: 0,
				truck: isTruck,
				loaded: isTruck,
				kind,
				rogue: arcade && spec.innateRogue,
				wobblePhase: arcade && rng ? rng.range(0, Math.PI * 2) : 0
			});
		};
		for (const lane of LANES) {
			const baseOffset = [
				-32,
				-54,
				-48
			][lane];
			const offset = rng ? baseOffset + rng.range(-16, 16) : baseOffset;
			const spacing = [
				168,
				204,
				184
			][lane];
			for (let i = -1; i <= 2; i++) {
				const baseSpeed = [
					108,
					84,
					92
				][lane] + i * (lane === 1 ? 0 : -4);
				const speed = rng ? Math.max(60, baseSpeed + rng.range(-4, 4)) : baseSpeed;
				let forwardS = i === 1 && lane === 2 ? 51 : offset + spacing * i;
				if (rng) {
					forwardS += rng.range(-10, 10);
					if (lane === 1 && forwardS > -35 && forwardS < 45) forwardS = forwardS < 0 ? -42 : 52;
					else if (lane !== 1 && Math.abs(forwardS) < 12) forwardS = forwardS < 0 ? -18 : 18;
				}
				const defaultTruck = i === (lane === 1 ? 1 : 2);
				let fwdKind;
				let fwdSpeed = speed;
				if (arcade && rng && !defaultTruck) {
					if (lane === 0 && i === 0) fwdKind = "suv";
					else if (lane === 1 && i === 2) fwdKind = "van";
					else if (lane === 2 && i === 0) {
						fwdKind = "bus";
						fwdSpeed = 88;
					} else if (lane === 2 && i === 2 && forwardS > 95) {
						fwdKind = rng.next() < .55 ? "etrike" : "ebike";
						const range = VEHICLE_KIND_SPECS[fwdKind].cruiseKmh;
						fwdSpeed = rng.range(range[0], range[1]);
					}
				}
				add(lane, forwardS, fwdSpeed, 1, defaultTruck, fwdKind);
				const oppS = 52 + lane * 67 + i * 159 + (rng ? rng.range(-18, 18) : 0);
				const oppSpeed = 114 - lane * 14 + (rng ? rng.range(-4, 4) : 0);
				const oppKind = arcade && !(lane === 2 && i === 0) && lane === 1 && i === 1 ? "bus" : void 0;
				if (lane === 2 && i === 2) add(3, 72, VEHICLE_KIND_SPECS.police.cruiseKmh[0], 1, false, "police");
				else add(lane, oppS, oppSpeed, -1, lane === 2 && i === 0, oppKind);
			}
		}
		if (arcade && rng) {
			add(3, 165 + rng.range(0, 35), rng.range(28, 38), 1, false, "etrike");
			add(2, 260 + rng.range(0, 45), rng.range(36, 48), 1, false, "ebike");
			add(3, 390 + rng.range(0, 55), rng.range(20, 28), 1, false, "tractor");
		}
	}
	/** 新增的车只从视距外加入，每级各增加一辆同向车和对向车。 */
	growTo(count, playerS, rng, arcade = false, biome = "plain") {
		while (this.cars.length < count) {
			const id = this.cars.length + 1;
			const direction = id % 2 === 0 ? -1 : 1;
			const pickEmergency = arcade && direction === 1 && id % 9 === 0;
			const lane = pickEmergency ? 3 : rng.pick(LANES);
			const x = direction === 1 ? getForwardLaneCenterX(lane) : getOppositeLaneCenterX(lane === 3 ? 2 : lane);
			const behind = direction === 1 && !pickEmergency && id % 4 === 1;
			let s = playerS + (behind ? -350 : 365);
			while (this.cars.some((c) => Math.abs(c.x - x) < 2 && Math.abs(c.s - s) < 50)) s += behind ? -55 : 55;
			const kind = arcade ? pickArcadeKind(biome, rng.next(), lane, behind) : !behind && id % 5 === 0 ? "truck" : "sedan";
			const spec = VEHICLE_KIND_SPECS[kind];
			const truck = kind === "truck";
			const speed = arcade ? behind ? rng.range(30, 35) : rng.range(spec.cruiseKmh[0], spec.cruiseKmh[1]) / 3.6 : behind ? rng.range(30, 34) : rng.range(21, truck ? 25 : 30);
			this.cars.push({
				id,
				lane,
				direction,
				s,
				x,
				prevS: s,
				prevX: x,
				speed,
				cruise: speed,
				truck,
				loaded: truck,
				kind,
				rogue: arcade && spec.innateRogue,
				wobblePhase: arcade ? rng.range(0, Math.PI * 2) : 0,
				yaw: direction === 1 ? 0 : Math.PI,
				braking: false,
				cooldown: 0
			});
		}
	}
	/** 街机模式正义执行：沿车头正前方高抛撞飞；可选当场或飞行途中二次爆炸 */
	launchRogue(carId, playerSpeedMs, playerX, explodeAtAge, allowPolice = false, powerBoost = 1) {
		const car = this.cars.find((c) => c.id === carId);
		if (!car || car.smashed || !allowPolice && car.kind === "police") return null;
		const lightBoost = VEHICLE_KIND_SPECS[vehicleKind(car)].lightTarget ? 1.28 : 1.05;
		car.smashed = true;
		car.explodeAtAge = explodeAtAge;
		car.exploded = false;
		const sideOffset = car.x - playerX;
		const pushSide = Math.abs(sideOffset) > .15 ? Math.sign(sideOffset) : car.id % 2 === 0 ? 1 : -1;
		car.launchAge = 0;
		car.launchY = .3;
		car.launchPitch = 0;
		car.launchRoll = 0;
		car.launchVx = pushSide * (2.6 + Math.min(3.8, playerSpeedMs * .055)) * lightBoost * (.85 + powerBoost * .45);
		car.launchVy = (11.5 + Math.min(8.5, playerSpeedMs * .14)) * lightBoost * powerBoost;
		car.launchVz = Math.max(40, playerSpeedMs * 1.48 + 16) * (.75 + powerBoost * .35);
		return car;
	}
	/**
	* 碰撞反馈：路人车与巡逻警车被撞都不会纹丝不动！
	* - 巡逻警车：轻微剐蹭时摇晃偏离并保留继续行驶；高速重撞则高抛翻滚撞飞
	* - 大车（货车/大客车）：沉重撞偏离路线、车身剧烈摇晃并开启双闪急刹
	* - 小车（轿车/SUV/面包车）：高速碰撞直接翻滚撞飞，低速轻擦则大幅甩尾偏离路线
	*/
	reactToImpact(carId, playerSpeedMs, playerX, impulseRatio, region) {
		const car = this.cars.find((c) => c.id === carId);
		if (!car || car.smashed || car.direction < 0 || car.bounty) return null;
		const kind = vehicleKind(car);
		const isHeavy = kind === "truck" || kind === "bus";
		const isPolice = kind === "police";
		const sideOffset = car.x - playerX;
		let pushSide = Math.abs(sideOffset) > .12 ? Math.sign(sideOffset) : 0;
		if (pushSide === 0) pushSide = car.x > (HIGHWAY_SPEC.medianWidth / 2 + TOTAL_ROAD_WIDTH / 2) * .5 ? -1 : 1;
		if (isPolice ? impulseRatio >= (region === "left" || region === "right" ? 7.2 : 5.2) : !isHeavy && (impulseRatio >= 3 || playerSpeedMs >= 22)) {
			car.smashed = true;
			car.exploded = false;
			car.explodeAtAge = void 0;
			car.knockTimer = 0;
			car.launchAge = 0;
			car.launchY = .28;
			car.launchPitch = 0;
			car.launchRoll = 0;
			const forceScale = Math.min(1.4, .85 + impulseRatio * .04);
			car.launchVx = pushSide * (4.4 + Math.min(5.2, playerSpeedMs * .08)) * forceScale;
			car.launchVy = (8.2 + Math.min(5.8, playerSpeedMs * .11)) * forceScale;
			car.launchVz = Math.max(32, playerSpeedMs * 1.32 + 12);
			return "launched";
		}
		const heavyScale = isHeavy ? 1 : isPolice ? .85 : 1.35;
		const clampedImp = Math.max(2, Math.min(24, impulseRatio));
		car.knockTimer = isHeavy ? 2.1 : isPolice ? 1.35 : 1.5;
		car.knockPhase = 0;
		car.knockVx = pushSide * Math.min(9, (3.6 + clampedImp * .26) * heavyScale);
		car.knockYaw = -pushSide * Math.min(.46, (.2 + clampedImp * .013) * heavyScale);
		car.knockRoll = pushSide * Math.min(.3, (.14 + clampedImp * .008) * heavyScale);
		car.speed = Math.max(car.speed, Math.min(36, car.speed + Math.min(9, 2.2 + clampedImp * .32)));
		car.hazardLights = true;
		car.braking = true;
		car.cooldown = Math.max(car.cooldown, 3);
		return "deflected";
	}
	leader(car, x, player) {
		let closest;
		let gap = 1e400;
		if (car.direction === 1 && Math.abs(player.x - x) < 1.95 && player.s > car.s) {
			closest = player;
			gap = player.s - car.s;
		}
		for (const other of this.cars) {
			if (other.smashed || other.wrongWay || other.direction !== car.direction || Math.abs(other.x - x) > 1.95) continue;
			const ds = (other.s - car.s) * car.direction;
			if (ds > 0 && ds < gap) {
				gap = ds;
				closest = other;
			}
		}
		return closest;
	}
	chooseLane(car, player, current) {
		if (car.direction < 0 || car.lane === 3 || car.wrongWay || car.reversing || car.smashed) return;
		if (VEHICLE_KIND_SPECS[vehicleKind(car)].innateRogue) return;
		if (car.cooldown > 0 || current > -.6) return;
		car.cooldown = 1;
		for (const lane of LANES) {
			if (Math.abs(lane - car.lane) !== 1) continue;
			const x = getForwardLaneCenterX(lane);
			if (Math.abs(x - player.x) < 2.5 && Math.abs(player.s - car.s) < 45) continue;
			if (acceleration(car, this.leader(car, x, player)) < current + .8) continue;
			if (this.cars.some((other) => other !== car && other.direction > 0 && (other.lane === lane || Math.abs(other.x - x) < 2) && (Math.abs(other.s - car.s) < 32 || other.s < car.s && acceleration(other, car) < -2.5))) continue;
			car.lane = lane;
			car.cooldown = 7;
			break;
		}
	}
	step(h, player, brakingOrOverrides, cargo) {
		const overrides = typeof brakingOrOverrides === "number" ? [{
			id: brakingOrOverrides,
			braking: true,
			brakeDecel: -7
		}] : brakingOrOverrides;
		for (const car of this.cars) {
			car.prevS = car.s;
			car.prevX = car.x;
			car.cooldown = Math.max(0, car.cooldown - h);
			if (car.smashed) {
				car.launchAge = (car.launchAge ?? 0) + h;
				car.launchVy = (car.launchVy ?? 0) - 16.5 * h;
				car.x += (car.launchVx ?? 0) * h;
				car.s += (car.launchVz ?? 0) * h;
				car.launchY = Math.max(0, (car.launchY ?? 0) + (car.launchVy ?? 0) * h);
				car.yaw += 8.6 * h;
				car.launchPitch = (car.launchPitch ?? 0) + 7.2 * h;
				car.launchRoll = (car.launchRoll ?? 0) + 10.4 * h;
				if (car.launchAge > 2.6) this.recycleCar(car, player, Math.max(FRONT, player.speed * 9.5));
				continue;
			}
			if (car.disabledSec || car.slipSec) {
				car.disabledSec = Math.max(0, (car.disabledSec ?? 0) - h);
				car.slipSec = Math.max(0, (car.slipSec ?? 0) - h);
				car.braking = true;
				car.hazardLights = true;
				car.speed = Math.max(0, car.speed - (car.disabledSec ? 13 : 8) * h);
				car.s += car.speed * (car.wrongWay || car.reversing ? -1 : car.direction) * h;
				const sway = car.slipSec ? .56 * Math.sin(car.slipSec * Math.PI * 2 / 1.5) : 0;
				car.yaw = (car.wrongWay || car.direction < 0 ? Math.PI : 0) + sway;
				const halfWidth = vehicleWidth(car) * .5 + .1;
				const minX = car.direction > 0 ? HIGHWAY_SPEC.medianWidth / 2 + halfWidth : -TOTAL_ROAD_WIDTH / 2 + halfWidth;
				const maxX = car.direction > 0 ? TOTAL_ROAD_WIDTH / 2 - halfWidth : -HIGHWAY_SPEC.medianWidth / 2 - halfWidth;
				car.x = Math.min(maxX, Math.max(minX, car.x - Math.sin(sway) * Math.min(7, car.speed) * h));
				if (!car.disabledSec && !car.slipSec) car.hazardLights = false;
				continue;
			}
			if ((car.knockTimer ?? 0) > 0) {
				const remaining = Math.max(0, (car.knockTimer ?? 0) - h);
				car.knockTimer = remaining;
				car.knockPhase = (car.knockPhase ?? 0) + h * 7.8;
				const decay = Math.min(1, remaining / 1.4);
				car.braking = remaining > .35;
				car.speed = Math.max(8, car.speed - 3.6 * h);
				car.s += car.speed * h;
				car.knockVx = (car.knockVx ?? 0) * Math.exp(-2.1 * h);
				car.x += (car.knockVx ?? 0) * h;
				const halfW = vehicleWidth(car) * .5 + .15;
				const minX = HIGHWAY_SPEC.medianWidth / 2 + halfW;
				const maxX = TOTAL_ROAD_WIDTH / 2 - halfW;
				if (car.x < minX) {
					car.x = minX;
					car.knockVx = Math.abs(car.knockVx ?? 0) * .45;
				} else if (car.x > maxX) {
					car.x = maxX;
					car.knockVx = -Math.abs(car.knockVx ?? 0) * .45;
				}
				const sway = Math.sin(car.knockPhase) * decay;
				const rollWave = Math.sin(car.knockPhase * 1.15) * decay;
				car.yaw = (car.knockYaw ?? 0) * sway;
				car.launchRoll = (car.knockRoll ?? 0) * rollWave;
				if (remaining <= 0) {
					car.knockVx = 0;
					car.knockYaw = 0;
					car.knockRoll = 0;
					car.launchRoll = 0;
					if (car.kind === "police") {
						car.lane = 3;
						car.hazardLights = false;
					} else {
						let nearestLane = 1;
						let bestDist = 1e400;
						for (const lane of LANES) {
							const dist = Math.abs(car.x - getForwardLaneCenterX(lane));
							if (dist < bestDist) {
								bestDist = dist;
								nearestLane = lane;
							}
						}
						car.lane = nearestLane;
					}
				}
				continue;
			}
			const patrol = car.kind === "police";
			if (patrol) car.lane = 3;
			const override = patrol ? void 0 : overrides?.find((o) => o.id === car.id);
			if (override?.targetLane !== void 0) car.lane = override.targetLane;
			if (override?.hazardLights !== void 0) car.hazardLights = override.hazardLights;
			if (override?.reversing !== void 0) car.reversing = override.reversing;
			if (override?.wrongWay !== void 0) car.wrongWay = override.wrongWay;
			car.honking = !!override?.honking;
			if (override?.blockade !== void 0) car.blockade = override.blockade;
			else if (!override) car.blockade = false;
			if (override?.wrecked !== void 0) car.wrecked = override.wrecked;
			if (override?.rogue !== void 0) car.rogue = override.rogue;
			else if (!car.wrongWay && !car.reversing && !car.blockade) car.rogue = VEHICLE_KIND_SPECS[vehicleKind(car)].innateRogue;
			if (car.wrecked) {
				car.speed = 0;
				car.braking = false;
				car.hazardLights = true;
				if (override?.fixedYaw !== void 0) car.yaw = override.fixedYaw;
				const backEdgeWreck = Math.max(BACK, player.speed * 5.5, -player.speed * 9.5);
				if (car.s - player.s < -backEdgeWreck) this.recycleCar(car, player, Math.max(FRONT, player.speed * 9.5));
				continue;
			}
			if (car.wrongWay || car.reversing) {
				const desiredSpeed = override?.approachSpeed ?? (car.wrongWay ? 23 : 6.5);
				car.speed = Math.max(0, car.speed + Math.max(-6, Math.min(6, (desiredSpeed - car.speed) * 2.5)) * h);
				car.braking = false;
				car.s -= car.speed * h;
				const targetX = override?.targetX ?? getForwardLaneCenterX(car.lane);
				const limit = override?.lateralSpeed ?? 2.2;
				const lateral = Math.max(-limit, Math.min(limit, (targetX - car.x) * 3.5));
				car.x += lateral * h;
				car.yaw = car.wrongWay ? Math.PI + Math.atan2(lateral, Math.max(5, car.speed)) : -Math.atan2(lateral, Math.max(5, car.speed));
			} else {
				let leader = override?.ignoreLeader ? void 0 : this.leader(car, car.x, player);
				if (!override?.ignoreLeader && cargo && car.direction > 0 && cargo.s > car.s && Math.abs(cargo.x - car.x) < 1.9 && (!leader || cargo.s < leader.s)) leader = cargo;
				let a = override?.ignoreLeader ? 0 : acceleration(car, leader);
				if (override?.approachSpeed !== void 0) {
					const maxAccel = override.ignoreLeader || car.bounty ? 9.5 : 3.2;
					const minAccel = override.ignoreLeader || car.bounty ? -6 : -3.8;
					const desired = Math.max(minAccel, Math.min(maxAccel, (override.approachSpeed - car.speed) * 1.8));
					a = leader ? Math.min(desired, acceleration({
						...car,
						cruise: Math.max(42, override.approachSpeed)
					}, leader)) : desired;
				}
				if (override?.braking) a = Math.min(a, override.brakeDecel ?? -7);
				if (!override) this.chooseLane(car, player, a);
				car.braking = !override?.ignoreLeader && a < -.8;
				car.speed = Math.max(0, car.speed + a * h);
				car.s += car.direction * car.speed * h;
				const kindSpec = VEHICLE_KIND_SPECS[vehicleKind(car)];
				const wobbleFreq = kindSpec.wobbleFreq;
				const wobbleAmp = override?.wobbleAmp ?? kindSpec.wobbleAmp;
				let wobbleOffset = 0;
				if (car.direction > 0 && wobbleAmp > 0) {
					car.wobblePhase = (car.wobblePhase ?? 0) + h * (override?.wobbleFreq ?? wobbleFreq);
					wobbleOffset = Math.sin(car.wobblePhase) * wobbleAmp;
				}
				const laneCenter = car.direction === 1 ? getForwardLaneCenterX(car.lane) : getOppositeLaneCenterX(car.lane === 3 ? 2 : car.lane);
				const target = (override?.targetX ?? laneCenter) + wobbleOffset;
				const limit = override?.lateralSpeed ?? (wobbleAmp > 0 ? 2.8 : 1.6);
				const gain = override?.lateralSpeed ? 4 : wobbleAmp > 0 ? 2.5 : 2;
				const lateral = Math.max(-limit, Math.min(limit, (target - car.x) * gain));
				car.x += lateral * h;
				car.yaw = car.direction < 0 ? Math.PI : -Math.atan2(lateral, Math.max(5, car.speed));
			}
			const backEdge = Math.max(BACK, player.speed * 5.5, -player.speed * 9.5);
			const frontEdge = Math.max(FRONT, player.speed * 9.5);
			const relative = car.s - player.s;
			const moveVel = car.wrongWay || car.reversing ? -car.speed : car.direction * car.speed;
			if (!car.bounty && (relative < -backEdge && moveVel < player.speed || relative > frontEdge && moveVel > player.speed)) {
				const edge = relative > frontEdge ? -backEdge : frontEdge;
				this.recycleCar(car, player, edge);
			}
		}
	}
	recycleCar(car, player, edge) {
		const laneCenter = car.direction === 1 ? getForwardLaneCenterX(car.lane) : getOppositeLaneCenterX(car.lane === 3 ? 2 : car.lane);
		let s = player.s + edge;
		for (let attempt = 0; attempt < this.cars.length; attempt++) {
			if (!this.cars.some((o) => o !== car && !o.smashed && Math.abs(o.x - laneCenter) < 2 && Math.abs(o.s - s) < 55)) break;
			s += Math.sign(edge) * 56;
		}
		const spec = VEHICLE_KIND_SPECS[vehicleKind(car)];
		car.prevS = car.s = s;
		car.prevX = car.x = laneCenter;
		car.speed = car.cruise;
		car.bounty = car.hp = car.counterCooldown = void 0;
		car.slipSec = car.disabledSec = void 0;
		car.loaded = car.truck;
		car.smashed = false;
		car.wrongWay = false;
		car.reversing = false;
		car.hazardLights = false;
		car.honking = false;
		car.blockade = false;
		car.wrecked = false;
		car.rogue = spec.innateRogue;
		car.launchY = 0;
		car.launchPitch = 0;
		car.launchRoll = 0;
		car.launchAge = 0;
		car.explodeAtAge = void 0;
		car.exploded = false;
		car.knockTimer = 0;
		car.knockVx = 0;
		car.knockYaw = 0;
		car.knockRoll = 0;
		car.knockPhase = 0;
		car.yaw = car.direction === 1 ? 0 : Math.PI;
	}
};
// src/core/combat/JudgeLedger.ts
/** 锁定预警与实际命中共用同一套优先级，警车绝不因临时路况变成可得分目标。 */
function identifyTarget(car, incidents = []) {
	if (car.kind === "police") return "police";
	if (car.bounty) return "wanted";
	if (VEHICLE_KIND_SPECS[vehicleKind(car)].innateRogue) return "intruder";
	if (car.rogue || car.wrongWay || car.reversing || car.blockade || incidents.some((i) => i.outcome === "active" && (i.targetId === car.id || i.targetIds?.includes(car.id)))) return "rogue";
	return "civilian";
}
function enforcementReward(car, collision, frog) {
	const spec = VEHICLE_KIND_SPECS[vehicleKind(car)];
	const [key, base] = car.wrongWay ? ["bonusWrongWay", 500] : car.reversing ? ["bonusReversing", 400] : car.blockade ? ["bonusBlockade", 380] : car.kind === "police" ? ["bonusStrike", 300] : !spec.innateRogue && !car.rogue ? ["bonusStrike", 240] : [spec.smashKey, spec.smashBonus];
	return {
		key: frog ? "bonusMilkFrog" : key,
		points: base * (collision ? 1.2 : 1) + (frog ? 100 : 0)
	};
}
function captureReward(bounty, damage, elapsed) {
	return bounty * (1 + (damage <= 0 ? .5 : 0) + (elapsed <= 30 ? .3 : 0));
}
// src/core/combat/Projectiles.ts
const missileSpeed = 150;
const missileRange = 150;
const frogSpeed = 115;
const frogRange = 140;
const empRadius = 28;
const empDuration = .85;
function aimMissile(cars, s, x) {
	let closest = 1e400;
	let target;
	for (const car of cars) {
		if (car.smashed || car.s <= s || Math.abs(car.x - x) > vehicleWidth(car) / 2 + .65) continue;
		const speed = car.wrongWay || car.reversing ? -car.speed : car.direction * car.speed;
		const eta = (car.s - s - 2.2 - vehicleLength(car) / 2) / (missileSpeed - speed);
		if (eta * missileSpeed <= missileRange && eta < closest) {
			target = car;
			closest = eta;
		}
	}
	return target ? { targetId: target.id } : null;
}
function fire(shots, id, kind, s, x, hostile = false) {
	const flies = kind === "frog" || kind === "missile";
	if (flies && shots.filter((p) => p.kind === "missile" || p.kind === "frog").length >= 3) return false;
	const offset = flies ? 2.2 : 0;
	shots.push({
		id,
		kind,
		s: s + offset,
		x,
		age: 0,
		hostile
	});
	return true;
}
/** 相对运动线段与目标包围盒的相交时间，避免高速对穿漏判或数组顺序决定命中。 */
function contactTime(from, to, halfLength) {
	if (Math.abs(from) <= halfLength) return 0;
	if (from > halfLength && to <= halfLength) return (from - halfLength) / (from - to);
	if (from < -halfLength && to >= -halfLength) return (from + halfLength) / (from - to);
	return 1e400;
}
function stepProjectiles(shots, h, cars, prevS, s, x, hit) {
	let playerHit = false;
	for (let i = shots.length - 1; i >= 0; i--) {
		const p = shots[i];
		const first = p.age === 0;
		p.age += h;
		if (p.kind === "emp") {
			if (first) {
				for (const car of cars) if (!car.smashed && Math.hypot(car.s - p.s, car.x - p.x) <= empRadius) hit(car, p.kind);
			}
			if (p.age >= empDuration) shots.splice(i, 1);
			continue;
		}
		const frog = p.kind === "frog";
		const speed = frog ? frogSpeed : missileSpeed;
		const duration = frog ? frogRange / speed : missileRange / speed;
		const start = p.s;
		p.s += speed * Math.min(h, duration - p.age + h);
		let closest = 1e400;
		let target;
		if (p.hostile) {
			if (contactTime(start - prevS, p.s - s, 2.2) <= 1 && Math.abs(x - p.x) < 1.2) {
				playerHit = true;
				shots.splice(i, 1);
				continue;
			}
		} else {
			for (const car of cars) {
				if (car.smashed) continue;
				const t = contactTime(start - car.prevS, p.s - car.s, vehicleLength(car) / 2);
				if (t >= closest) continue;
				const dx = car.prevX + (car.x - car.prevX) * t - p.x;
				if (Math.abs(dx) > vehicleWidth(car) / 2 + (frog ? 1.45 : .65)) continue;
				closest = t;
				target = car;
			}
			if (target) hit(target, p.kind);
		}
		if (target || p.age >= duration - 1e-8) shots.splice(i, 1);
	}
	return playerHit;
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
function biomeAt(s) {
	const i = Math.floor(s / BIOME_LENGTH);
	return BIOMES[(i % 3 + 3) % 3];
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
const EXIT_CONFIRM_METERS = 80;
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
/** 只读本局的顺行里程，演示里程、倒车和浮动原点均不影响出口。 */
function stageAt(distanceMeters) {
	if (distanceMeters < EXIT_METERS[0]) return 1;
	if (distanceMeters < EXIT_METERS[1]) return 2;
	if (distanceMeters < EXIT_METERS[2]) return 3;
	return 4;
}
function nextExit(distanceMeters) {
	return EXIT_METERS[stageAt(distanceMeters) - 1] ?? null;
}
/** 包含分流前的变道区和分流后的独立匝道路面。 */
function rampAt(distanceMeters) {
	for (const exit of EXIT_METERS) if (distanceMeters >= exit - 85 && distanceMeters <= exit + 300) return exit;
	return null;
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
/** 压过导流线不计程。离开独立车道清零，倒车回扣进度，跨过分流点的首步只计过线部分。 */
function advanceRamp(previous, distanceMeters, x, deltaZ) {
	const exit = rampAt(distanceMeters);
	if (exit === null || distanceMeters < exit) return 0;
	const offset = distanceMeters - exit;
	if (Math.abs(x - rampCenterX(offset)) > 3.8) return 0;
	return Math.max(0, Math.min(80, offset, previous + deltaZ));
}
// src/core/combat/PursuitSystem.ts
/** 每段两次通缉，首段只出普通车，二段起有高级车，三段起提升反击频率。 */
function pursuitMilestone(index) {
	return 1e4 * Math.floor(index / 2) + (index % 2 ? 6650 : 1900);
}
function announcePursuit(cars, index, distance, playerS, time, damage, incidents) {
	if (incidents.length || distance < pursuitMilestone(index)) return null;
	const candidates = cars.filter((c) => c.direction > 0 && c.lane !== 3 && !c.smashed && !c.wrecked && !c.knockTimer && !c.disabledSec && !c.slipSec && identifyTarget(c) === "civilian");
	let car = candidates.filter((c) => c.s - playerS >= 70 && c.s - playerS <= 375).sort((a, b) => Math.abs(a.s - playerS - 175) - Math.abs(b.s - playerS - 175))[0];
	if (!car) {
		car = candidates.find((c) => Math.abs(c.s - playerS) > 300);
		if (!car) return null;
		const laneX = getForwardLaneCenterX(car.lane);
		let s = playerS + 330;
		while (cars.some((c) => c !== car && !c.smashed && Math.abs(c.x - laneX) < 2 && Math.abs(c.s - s) < 28)) s += 30;
		if (s > playerS + 520) return null;
		car.s = car.prevS = s;
		car.x = car.prevX = laneX;
	}
	const stage = stageAt(distance);
	const advanced = stage >= 3 || stage === 2 && index % 2 === 0;
	car.bounty = advanced ? 4e3 : 2e3;
	car.hp = advanced ? 160 : 100;
	car.counterCooldown = 2;
	return {
		id: `pursuit-${index + 1}`,
		targetId: car.id,
		kind: vehicleKind(car),
		bounty: car.bounty,
		hp: car.hp,
		maxHp: car.hp,
		status: "wanted",
		start: time,
		firstHit: null,
		end: null,
		damageAtStart: damage,
		counter: null,
		counterUntil: 0,
		counterX: car.x
	};
}
function chooseCounter(ds, dx, advanced) {
	if (Math.abs(ds) < 8 && dx > 1.3 && dx < 5.7) return "ram";
	if (ds > 0 && ds < 20 && dx <= 1.3) return "brake";
	if (ds >= 20 && ds <= 60 && dx <= 2.1) return "nails";
	if (ds > 0 && ds <= 40 && dx > 1.3 && dx <= 5.7) return "weave";
	if (advanced && ds < -4 && ds >= -90 && dx <= 1.3) return "shot";
	return null;
}
/** 反击开始时才触发一次发射。车道控制复用跟车系统，失控时可被道具打断。 */
function pursuitOverride(p, car, h, ctx, fire) {
	const ds = car.s - ctx.s;
	const dx = Math.abs(car.x - ctx.x);
	const advanced = p.bounty === 4e3;
	const hard = stageAt(ctx.distance) >= 3;
	if (p.status === "wanted" && Math.abs(ds) <= 300) p.status = "chasing";
	car.counterCooldown = Math.max(0, (car.counterCooldown ?? 0) - h);
	const impaired = car.disabledSec || car.slipSec;
	if (ctx.time >= p.counterUntil || impaired) p.counter = null;
	if (!impaired && !p.counter && !car.counterCooldown && p.status === "chasing") {
		p.counter = chooseCounter(ds, dx, advanced);
		if (p.counter) {
			p.counterUntil = ctx.time + (p.counter === "weave" ? 2.2 : p.counter === "brake" ? 1.35 : .85);
			p.counterX = ctx.x;
			car.counterCooldown = hard ? 3.6 : advanced ? 4.8 : 6.4;
			if (p.counter === "nails" || p.counter === "shot") fire(p.counter);
		}
	}
	const speed = Math.min(advanced ? 70 : 56, Math.max(14, ctx.speed + (ds > 65 ? -10 : ds > 15 ? -1 : 7)));
	const override = {
		id: car.id,
		approachSpeed: speed,
		rogue: false,
		hazardLights: false
	};
	if (p.counter === "brake") {
		override.braking = true;
		override.brakeDecel = hard ? -16 : -12;
	} else if (p.counter === "ram" || p.counter === "weave") {
		const target = p.counter === "ram" ? p.counterX : p.counterX + 2.3 * Math.sin((p.counterUntil - ctx.time) * 4.2);
		override.targetX = Math.min(getForwardLaneCenterX(2), Math.max(getForwardLaneCenterX(0), target));
		override.lateralSpeed = hard ? 7.5 : 5.8;
	}
	return override;
}
function finishPursuit(p, car, time, capture) {
	p.status = capture ? "capture" : "escaped";
	p.counter = null;
	p.end = time;
	if (car) {
		car.bounty = void 0;
		car.hp = void 0;
		car.counterCooldown = void 0;
	}
}
// src/core/combat/CombatSystem.ts
function emptyCombatState() {
	return {
		slots: [
			null,
			null,
			null
		],
		selected: 0,
		boxes: [],
		projectiles: [],
		lock: null,
		pursuit: null
	};
}
const emptyEffects = () => ({
	nails: null,
	playerHit: false,
	policeHit: false,
	smash: null,
	blast: null,
	changed: false
});
/** 战斗使用独立的里程和随机序列。只有固定步能改变弹道、车流和判官积分。 */
var CombatSystem = class {
	traffic;
	rewards;
	items = new ItemSystem();
	live = emptyCombatState();
	effects = emptyEffects();
	pursuitIndex = 0;
	shotId = 0;
	pendingUse = false;
	ramDamage = 0;
	prevS = 0;
	constructor(traffic, rewards) {
		this.traffic = traffic;
		this.rewards = rewards;
	}
	get state() {
		return this.live;
	}
	reset(seed) {
		this.items.reset(seed);
		this.live = emptyCombatState();
		this.pursuitIndex = this.shotId = 0;
		this.pendingUse = false;
	}
	snapshot() {
		return structuredClone({
			state: this.live,
			rewards: this.rewards.save(),
			supply: this.items.save(),
			pursuitIndex: this.pursuitIndex,
			shotId: this.shotId,
			pendingUse: this.pendingUse
		});
	}
	restore(snapshot) {
		const s = structuredClone(snapshot);
		this.live = s.state;
		this.items.restore(s.supply);
		this.rewards.restore(s.rewards);
		this.pursuitIndex = s.pursuitIndex;
		this.shotId = s.shotId;
		this.pendingUse = s.pendingUse;
	}
	cycle(slot) {
		this.live.selected = slot === 0 || slot === 1 || slot === 2 ? slot : (this.live.selected + 1) % 3;
	}
	use() {
		this.pendingUse = !!this.live.slots[this.live.selected];
	}
	announce(distance, s, time, damage, incidents) {
		if (this.live.pursuit) return null;
		const p = announcePursuit(this.traffic.cars, this.pursuitIndex, distance, s, time, damage, incidents);
		if (p) {
			this.pursuitIndex++;
			this.live.pursuit = p;
		}
		return p;
	}
	beforeStep(h, ctx, overrides = []) {
		this.effects = emptyEffects();
		this.ramDamage = 0;
		this.prevS = ctx.s;
		const { pursuit: p, slots, selected, projectiles } = this.live;
		this.items.supply(this.live, ctx.distance, ctx.s, ctx.x, p?.end === null, !!ctx.incidents.length);
		const slot = slots[selected];
		if (this.pendingUse && slot && fire(projectiles, ++this.shotId, slot.kind, ctx.s, ctx.x)) {
			slot.count--;
			if (slot.count <= 0) {
				slots[selected] = null;
				const next = slots.findIndex((s) => s !== null);
				if (next >= 0) this.live.selected = next;
			}
			this.effects.changed = true;
		}
		this.pendingUse = false;
		if (!ctx.incidents.length && !p) return overrides;
		const combined = [...overrides];
		for (const incident of ctx.incidents) for (const id of incident.targetIds ?? [incident.targetId]) {
			if (id <= 0) continue;
			const car = this.traffic.cars.find((c) => c.id === id);
			if (!car || car.bounty || car.kind === "police" || car.smashed) continue;
			const index = combined.findIndex((o) => o.id === id);
			const rogue = incident.type !== "rearTruck";
			if (index === -1) combined.push({
				id,
				rogue
			});
			else combined[index] = {
				...combined[index],
				rogue
			};
		}
		if (p && p.end !== null && ctx.time - p.end >= 3) this.live.pursuit = null;
		if (p?.end === null) {
			const car = this.traffic.cars.find((c) => c.id === p.targetId);
			if (car && !car.smashed && car.bounty) combined.unshift(pursuitOverride(p, car, h, ctx, (kind) => {
				if (kind === "nails") this.effects.nails = {
					s: car.s - 4,
					x: car.x
				};
				else fire(projectiles, ++this.shotId, "missile", car.s, car.x, true);
				this.effects.changed = true;
			}));
		}
		return combined;
	}
	/** 每个合并接触事件结算一次，避免持续贴车按帧刷分。 */
	ram(car, impulseRatio) {
		if (car.bounty && car.id === this.live.pursuit?.targetId && impulseRatio > 0) this.ramDamage = Math.max(this.ramDamage, Math.min(75, 10 + Math.round(impulseRatio * 2.4)));
	}
	afterStep(h, ctx) {
		const state = this.live;
		const fx = this.effects;
		const cars = this.traffic.cars;
		if (this.items.pickUp(state, this.prevS, ctx.s, ctx.x)) fx.changed = true;
		const p = state.pursuit;
		const target = p && p.end === null ? cars.find((c) => c.id === p.targetId) : void 0;
		if (target && p && this.ramDamage) this.damageTarget(p, target, this.ramDamage, ctx.time);
		fx.playerHit = stepProjectiles(state.projectiles, h, cars, this.prevS, ctx.s, ctx.x, (car, kind) => {
			const identity = identifyTarget(car, ctx.incidents);
			fx.changed = true;
			if (kind === "emp") car.disabledSec = 3.5;
			if (identity === "wanted" && p) {
				if (kind === "frog") car.slipSec = 1.5;
				if (kind !== "missile") p.counter = null;
				const damage = {
					missile: 35,
					frog: 45,
					emp: 25
				}[kind];
				fx.blast = {
					x: car.x,
					s: car.s,
					scale: kind === "frog" ? 2.4 : kind === "emp" ? 2.2 : 1.9,
					explosive: true
				};
				this.damageTarget(p, car, damage, ctx.time);
				return;
			}
			if (kind === "missile" || kind === "frog") {
				const power = kind === "frog" ? 2.1 : 1.65;
				fx.smash = this.traffic.launchRogue(car.id, Math.max(24, ctx.speed), ctx.x, 0, true, power);
				car.exploded = true;
				fx.blast = {
					x: car.x,
					s: car.s,
					scale: kind === "frog" ? 2.6 : 2.2,
					explosive: true
				};
			} else {
				fx.smash = this.traffic.launchRogue(car.id, Math.max(26, ctx.speed), ctx.x, 0, true, 1.55);
				car.exploded = true;
				fx.blast = {
					x: ctx.x,
					s: ctx.s,
					scale: 2.8,
					explosive: true
				};
			}
			if (identity === "police") fx.policeHit = true;
			this.rewards.onRogueSmash(car, ctx.time, false, kind === "frog");
		});
		if (p && p.end === null) this.resolvePursuit(p, target, ctx);
		if (fx.playerHit) fx.changed = true;
		state.lock = state.slots[state.selected]?.kind === "missile" ? aimMissile(cars, ctx.s, ctx.x) : null;
		return fx;
	}
	damageTarget(p, car, damage, time) {
		if (p.hp <= 0 || p.end !== null) return;
		p.firstHit ??= time;
		p.hp = car.hp = Math.max(0, p.hp - damage);
		this.rewards.onTargetHit(time);
		this.effects.changed = true;
	}
	resolvePursuit(p, car, ctx) {
		if (!car || car.smashed || !car.bounty) {
			this.finish(ctx.time);
			return;
		}
		if (p.hp === 0) {
			finishPursuit(p, car, ctx.time, true);
			this.traffic.launchRogue(car.id, Math.max(24, ctx.speed), ctx.x, 0, true, 2.2);
			car.exploded = true;
			this.effects.smash = car;
			this.effects.blast = {
				x: car.x,
				s: car.s,
				scale: 3.1,
				explosive: true
			};
			this.effects.changed = true;
			this.rewards.onCapture(ctx.time, p.bounty, ctx.damage - p.damageAtStart, ctx.time - p.start);
		} else if (Math.abs(car.s - ctx.s) > 600 || ctx.time - p.start >= 90) this.finish(ctx.time);
	}
	finish(time) {
		const p = this.live.pursuit;
		if (!p || p.end !== null) return;
		finishPursuit(p, this.traffic.cars.find((c) => c.id === p.targetId), time, false);
		this.rewards.onNormalCollision();
		this.effects.changed = true;
	}
};
// src/core/enforcement/PoliceEnforcement.ts
/** 轻微剐蹭警车：红光轻微闪烁 + 警笛 + 「您已被通缉」持续秒数（可继续驾驶） */
const POLICE_WANTED_SEC = 3.8;
/** 撞飞警车后：屏幕持续闪烁红光 + 警笛，经此延时后屏幕正中弹出「您已被逮捕」 */
const POLICE_ARREST_DELAY_SEC = 2.4;
/** 屏幕正中「您已被逮捕」停留秒数，随后自动进入结算页 */
const POLICE_ARREST_BANNER_SEC = 1.8;
const EMPTY_POLICE_ALERT = {
	status: "none",
	remaining: 0,
	duration: 0,
	seq: 0
};
/**
* 巡逻警车通缉 / 撞飞逮捕倒计时状态机。
*/
var PoliceEnforcement = class {
	current = { ...EMPTY_POLICE_ALERT };
	get status() {
		return this.current.status;
	}
	get isArrestActive() {
		return this.current.status === "arresting" || this.current.status === "arrested";
	}
	get isArrestPending() {
		return this.current.status === "arresting" || this.current.status === "arrested" && this.current.remaining > 0;
	}
	get isArrestDone() {
		return this.current.status === "arrested" && this.current.remaining <= 0;
	}
	snapshot() {
		return { ...this.current };
	}
	reset() {
		this.current = { ...EMPTY_POLICE_ALERT };
	}
	triggerWanted() {
		if (this.isArrestActive) return;
		this.current = {
			status: "wanted",
			remaining: POLICE_WANTED_SEC,
			duration: POLICE_WANTED_SEC,
			seq: this.current.seq + 1
		};
	}
	triggerArrest() {
		if (this.isArrestActive) return;
		this.current = {
			status: "arresting",
			remaining: POLICE_ARREST_DELAY_SEC,
			duration: POLICE_ARREST_DELAY_SEC,
			seq: this.current.seq + 1
		};
	}
	/** 推进一步警报倒计时；返回 true 表示本帧刚进入 arrested 状态（需精确采样）。 */
	step(h) {
		if (this.current.status === "wanted") {
			this.current.remaining = Math.max(0, this.current.remaining - h);
			if (this.current.remaining <= 0) this.current = {
				status: "none",
				remaining: 0,
				duration: 0,
				seq: this.current.seq
			};
			return false;
		}
		if (this.current.status === "arresting") {
			this.current.remaining = Math.max(0, this.current.remaining - h);
			if (this.current.remaining <= 0) {
				this.current = {
					status: "arrested",
					remaining: POLICE_ARREST_BANNER_SEC,
					duration: POLICE_ARREST_BANNER_SEC,
					seq: this.current.seq + 1
				};
				return true;
			}
			return false;
		}
		if (this.current.status === "arrested") this.current.remaining = Math.max(0, this.current.remaining - h);
		return false;
	}
};
// src/core/simulation/StepResolvers.ts
/** 根据四元数判断车辆是否严重侧翻/四轮朝天（局部 +Y 轴的世界上分量 < 0.55，约倾斜 56° 以上）或异常离地 */
function isPoseFlipped(pose) {
	const { x, z } = pose.rotation;
	return 1 - 2 * (x * x + z * z) < .55 || pose.position.y < -.5 || pose.position.y > 4.5;
}
/** 优先在 3 条正向行车道（避开应急车道巡逻警车）中寻找安全复位位置 */
function findSafeRecoverySpot(cars, cargo, spec, currentX, playerS) {
	const myHalfW = spec.chassisSize.width * .5;
	const myHalfL = spec.chassisSize.length * .5;
	const lanes = [
		0,
		1,
		2
	];
	const clearanceAt = (x, s) => {
		let minGap = 1e400;
		for (const car of cars) {
			if (car.smashed || car.direction < 0) continue;
			if (Math.abs(car.x - x) < vehicleWidth(car) * .5 + myHalfW + .7) {
				const gap = Math.abs(car.s - s) - (vehicleLength(car) * .5 + myHalfL);
				if (gap < minGap) minGap = gap;
			}
		}
		if (cargo && Math.abs(cargo.x - x) < .65 + myHalfW + .6) {
			const gap = Math.abs(cargo.s - s) - (.65 + myHalfL);
			if (gap < minGap) minGap = gap;
		}
		return minGap;
	};
	const candidates = lanes.map((lane) => {
		const x = getForwardLaneCenterX(lane);
		return {
			x,
			clearance: clearanceAt(x, playerS),
			dist: Math.abs(x - currentX)
		};
	});
	const comfortable = candidates.filter((c) => c.clearance >= 10).sort((a, b) => a.dist - b.dist);
	if (comfortable.length > 0) return {
		x: comfortable[0].x,
		s: playerS
	};
	candidates.sort((a, b) => b.clearance - a.clearance || a.dist - b.dist);
	let bestX = candidates[0].x;
	let bestS = playerS;
	let bestClearance = candidates[0].clearance;
	if (bestClearance < 3) for (const offset of [
		-4,
		-8,
		-12,
		-16,
		4
	]) {
		const s = playerS + offset;
		for (const lane of lanes) {
			const x = getForwardLaneCenterX(lane);
			const gap = clearanceAt(x, s);
			if (gap > bestClearance) {
				bestClearance = gap;
				bestX = x;
				bestS = s;
			}
		}
		if (bestClearance >= 8) break;
	}
	return {
		x: bestX,
		s: bestS
	};
}
/** D / K 路面障碍物碾压判定：压中钉子触发延时爆胎，压中香蕉皮/积水/积雪触发明显侧滑失控 */
function resolveRoadHazardStrikes(roadHazards, spec, playerS, steppedPose, steppedPlayerS, input, rng, physics) {
	if (!roadHazards.length) return false;
	let exact = false;
	const sMin = Math.min(playerS, steppedPlayerS) - spec.chassisSize.length * .45;
	const sMax = Math.max(playerS, steppedPlayerS) + spec.chassisSize.length * .45;
	const px = steppedPose.position.x;
	const halfCarW = spec.chassisSize.width * .46;
	for (const hz of roadHazards) {
		if (hz.triggered) continue;
		const halfL = hz.length * .5;
		const halfW = hz.width * .5 + halfCarW;
		if (hz.s + halfL >= sMin && hz.s - halfL <= sMax && Math.abs(hz.x - px) <= halfW) {
			hz.triggered = true;
			if (hz.kind === "nails") {
				const side = rng.next() < .5 ? -1 : 1;
				physics.triggerNailPuncture(side, 2.2);
			} else {
				const dir = Math.abs(input.steer) > .1 ? input.steer < 0 ? 1 : -1 : rng.next() < .5 ? -1 : 1;
				physics.triggerSkid(hz.kind, dir, hz.kind === "banana" ? 2.6 : 3);
			}
			exact = true;
		}
	}
	return exact;
}
/** 街机模式“正义执行”撞飞与空中延时爆炸判定（严格保持随机数调用顺序以保证确定性） */
function resolveArcadeRogueSmashes(traffic, damageModel, arcadeRewards, rng, spec, playerS, steppedPose, steppedPlayerS, rearTruckId, simTime, smashSeq, lastSmash, lastExplosion) {
	let exact = false;
	let seq = smashSeq;
	let smash = lastSmash;
	let explosion = lastExplosion;
	const sMin = Math.min(playerS, steppedPlayerS) - spec.chassisSize.length * .5;
	const sMax = Math.max(playerS, steppedPlayerS) + spec.chassisSize.length * .5;
	const px = steppedPose.position.x;
	for (const car of traffic.cars) {
		if (car.direction < 0 || !car.rogue || car.bounty || car.smashed) continue;
		if (car.id === rearTruckId) continue;
		const halfL = vehicleLength(car) * .5 + .15;
		const halfW = vehicleWidth(car) * .5 + spec.chassisSize.width * .5 + .08;
		if (car.s + halfL >= sMin && car.s - halfL <= sMax && Math.abs(car.x - px) <= halfW) {
			const targetSpec = VEHICLE_KIND_SPECS[vehicleKind(car)];
			const reducedScratch = car.wrongWay ? 4 : car.reversing ? 3 : targetSpec.justiceDamagePct;
			damageModel.applyReducedScratch("front", reducedScratch);
			const roll = rng.next();
			const explodeAtAge = roll < .72 ? void 0 : roll < .9 ? rng.range(.32, .62) : 0;
			traffic.launchRogue(car.id, Math.max(24, steppedPose.forwardSpeedMs), px, explodeAtAge);
			arcadeRewards.onRogueSmash(car, simTime);
			const cue = {
				id: ++seq,
				at: simTime,
				x: car.x,
				y: 1,
				s: car.s,
				explosive: explodeAtAge === 0,
				scale: targetSpec.lightTarget ? 1.15 : 1.65
			};
			smash = cue;
			if (explodeAtAge === 0) {
				car.exploded = true;
				explosion = cue;
			}
			exact = true;
		}
	}
	for (const car of traffic.cars) {
		if (!car.smashed || car.exploded || car.explodeAtAge === void 0) continue;
		if ((car.launchAge ?? 0) >= car.explodeAtAge) {
			car.exploded = true;
			const targetSpec = VEHICLE_KIND_SPECS[vehicleKind(car)];
			const boomCue = {
				id: ++seq,
				at: simTime,
				x: car.x,
				y: Math.max(.85, car.launchY ?? 1.2),
				s: car.s,
				explosive: true,
				scale: targetSpec.lightTarget ? 1.25 : 1.75
			};
			explosion = boomCue;
			smash = boomCue;
			exact = true;
		}
	}
	return {
		exact,
		smashSeq: seq,
		lastSmash: smash,
		lastExplosion: explosion
	};
}
// src/core/model.ts
const emptyDamage = () => ({
	front: 0,
	rear: 0,
	left: 0,
	right: 0
});
function damageTotal(damage) {
	const total = damage.front + damage.rear + damage.left + damage.right;
	return total >= 100 - 1e-9 ? 100 : total;
}
/** 将单次碰撞峰值冲量换算为游戏内车损百分比（待试玩校准的原型公式） */
function computeDamageAmount(impulse, massKg = 1200, scale = 6, maxSingle = 100) {
	return Math.min(maxSingle, Math.max(1, (impulse / massKg - .1) * scale));
}
/**
* 车损模型（对应 plan.md §6.1 & architecture.md §5.5）
* 只负责数值与分区记录，绝不干预车辆操控参数。
*/
var DamageModel = class {
	state = emptyDamage();
	get damage() {
		return this.state;
	}
	get total() {
		return damageTotal(this.state);
	}
	clone() {
		return { ...this.state };
	}
	setDamage(next) {
		this.state = {
			front: Math.max(0, Math.min(100, next.front)),
			rear: Math.max(0, Math.min(100, next.rear)),
			left: Math.max(0, Math.min(100, next.left)),
			right: Math.max(0, Math.min(100, next.right))
		};
	}
	applyUpdate(update, massKg = 1200, options) {
		const rec = update.record;
		const beforeTotal = this.total;
		const prevApplied = rec.appliedDamage;
		const scale = options?.scale ?? 6;
		const maxSingle = options?.maxSingleDamage ?? 100;
		const targetAmount = Math.min(computeDamageAmount(rec.peakImpulse, massKg, scale, maxSingle), prevApplied + 100 - beforeTotal);
		if (update.isNew) this.state[rec.region] = Math.min(100, this.state[rec.region] + targetAmount);
		else if (update.prevRegion !== rec.region && prevApplied > 0) {
			this.state[update.prevRegion] = Math.max(0, this.state[update.prevRegion] - prevApplied);
			this.state[rec.region] = Math.min(100, this.state[rec.region] + targetAmount);
		} else {
			const diff = Math.max(0, targetAmount - prevApplied);
			this.state[rec.region] = Math.min(100, this.state[rec.region] + diff);
		}
		rec.appliedDamage = Math.max(prevApplied, targetAmount);
		const afterTotal = this.total;
		const severe = rec.peakImpulse / massKg >= 12;
		const totaled = afterTotal >= 100 - 1e-9;
		return {
			delta: Math.max(0, afterTotal - beforeTotal),
			severe,
			totaled
		};
	}
	/** 街机“正义执行”减免车损：仅计极轻微刮擦，绝不因清理违规目标导致报废 */
	applyReducedScratch(region, amount) {
		const before = this.total;
		const maxAllowed = Math.max(0, 95 - before);
		const applied = Math.min(Math.max(0, amount), maxAllowed);
		if (applied <= 0) return 0;
		this.state[region] = Math.min(100, this.state[region] + applied);
		return applied;
	}
	reset() {
		this.state = emptyDamage();
	}
};
// src/core/damage/EndConditionResolver.ts
/**
* 终局单次结算锁（对应 plan.md §3.1 & T08）
* 同一固定步内同时触发"严重碰撞"和"累计车损满 100%"时，只产出一次终局原因。
*/
var EndConditionResolver = class {
	pendingSevere = false;
	pendingTotaled = false;
	lockedReason = null;
	get isLocked() {
		return this.lockedReason !== null;
	}
	markSevere() {
		if (!this.lockedReason) this.pendingSevere = true;
	}
	markTotaled() {
		if (!this.lockedReason) this.pendingTotaled = true;
	}
	/** 在当前固定步末尾检查是否需要结束驾驶 */
	resolve(damagePct, enforcement, exited = false) {
		if (this.lockedReason) return null;
		if (enforcement) return this.lock(enforcement);
		if (this.pendingTotaled || damagePct >= 100) return this.lock("scrap");
		if (this.pendingSevere) return this.lock("severe");
		if (exited) return this.lock("exit");
		return null;
	}
	lock(reason) {
		this.lockedReason ??= reason;
		return this.lockedReason;
	}
	reset() {
		this.pendingSevere = false;
		this.pendingTotaled = false;
		this.lockedReason = null;
	}
};
// src/core/damage/ImpactAggregator.ts
function estimateCabinFactor(impact) {
	if (impact.region === "left" || impact.region === "right") return impact.localZ !== void 0 && Math.abs(impact.localZ) <= 1.25 ? 1 : .7;
	return .6;
}
/**
* 碰撞合并器（对应 architecture.md §5.5）
* 同一碰撞体在 windowSec（默认 0.3 s）内的连续接触合并为一次，持续挤压或先轻触后重撞时
* 以峰值冲量增量更新，既避免逐帧重复计损，又不会漏掉第一帧之后的真正重击。
*/
var ImpactAggregator = class {
	windowSec;
	active = /* @__PURE__ */ new Map();
	history = [];
	seq = 0;
	constructor(windowSec = .3) {
		this.windowSec = windowSec;
	}
	setWindow(windowSec) {
		this.windowSec = windowSec;
	}
	get records() {
		return this.history;
	}
	ingest(simTime, rawImpacts, originOffsetZ = 0) {
		for (const [targetId, rec] of this.active) if (simTime - rec.lastAt > this.windowSec) this.active.delete(targetId);
		const updates = [];
		for (const raw of rawImpacts) {
			const position = raw.point && {
				x: raw.point.x,
				y: raw.point.y,
				s: originOffsetZ - raw.point.z
			};
			const existing = this.active.get(raw.id);
			if (!existing) {
				const record = {
					id: `imp-${++this.seq}`,
					targetId: raw.id,
					kind: raw.kind,
					actorId: raw.actorId,
					position,
					region: raw.region,
					peakImpulse: raw.impulse,
					firstAt: simTime,
					lastAt: simTime,
					cabinFactor: estimateCabinFactor(raw),
					appliedDamage: 0
				};
				this.active.set(raw.id, record);
				this.history.push(record);
				updates.push({
					record,
					isNew: true,
					prevRegion: record.region,
					prevPeakImpulse: 0
				});
			} else {
				existing.lastAt = simTime;
				if (raw.impulse > existing.peakImpulse) {
					const prevRegion = existing.region;
					const prevPeakImpulse = existing.peakImpulse;
					existing.peakImpulse = raw.impulse;
					existing.region = raw.region;
					existing.position = position ?? existing.position;
					existing.cabinFactor = Math.max(existing.cabinFactor, estimateCabinFactor(raw));
					updates.push({
						record: existing,
						isNew: false,
						prevRegion,
						prevPeakImpulse
					});
				}
			}
		}
		return updates;
	}
	clearActive() {
		this.active.clear();
	}
	reset() {
		this.active.clear();
		this.history.length = 0;
		this.seq = 0;
	}
};
// src/core/record/FrameRing.ts
const FLOATS_PER_ACTOR = 10;
const DAMAGE_FLOATS = 4;
const WHEELS_OFFSET = 19;
const HAZARDS_OFFSET = 27;
const MAX_RECORDED_HAZARDS = 4;
const FLOATS_PER_HAZARD = 8;
const PLAYER_EXTRA_FLOATS = 59;
const HAZARD_KINDS = [
	"nails",
	"banana",
	"puddle",
	"snow"
];
const hazardKindToIdx = (kind) => HAZARD_KINDS.indexOf(kind) + 1;
const idxToHazardKind = (idx) => HAZARD_KINDS[idx - 1] ?? null;
const skidKindToCode = (kind) => kind === "banana" ? 1 : kind === "puddle" ? 2 : kind === "snow" ? 3 : 0;
const codeToSkidKind = (code) => code === 1 ? "banana" : code === 2 ? "puddle" : code === 3 ? "snow" : void 0;
function lerp(a, b, t) {
	return a + (b - a) * t;
}
function lerpAngle(a, b, t) {
	return a + ((b - a + Math.PI * 3) % (Math.PI * 2) - Math.PI) * t;
}
function slerpQuat(ax, ay, az, aw, bx, by, bz, bw, t) {
	let dot = ax * bx + ay * by + az * bz + aw * bw;
	if (dot < 0) {
		dot = -dot;
		bx = -bx;
		by = -by;
		bz = -bz;
		bw = -bw;
	}
	let x;
	let y;
	let z;
	let w;
	if (dot > .9995) {
		x = lerp(ax, bx, t);
		y = lerp(ay, by, t);
		z = lerp(az, bz, t);
		w = lerp(aw, bw, t);
	} else {
		const theta0 = Math.acos(Math.min(1, dot));
		const theta = theta0 * t;
		const sinTheta0 = Math.sin(theta0);
		const sinTheta = Math.sin(theta);
		const s0 = Math.cos(theta) - dot * sinTheta / sinTheta0;
		const s1 = sinTheta / sinTheta0;
		x = s0 * ax + s1 * bx;
		y = s0 * ay + s1 * by;
		z = s0 * az + s1 * bz;
		w = s0 * aw + s1 * bw;
	}
	const len = Math.hypot(x, y, z, w) || 1;
	return {
		x: x / len,
		y: y / len,
		z: z / len,
		w: w / len
	};
}
function replayWheels(spec, steer, data, a, b, t) {
	const mask = data[(t < 1 ? a : b) + 2];
	const wheels = [];
	for (let i = 0; i < 4; i++) {
		const k = WHEELS_OFFSET + i * 2;
		const length = lerp(data[a + k + 1], data[b + k + 1], t);
		const suspensionLength = Number.isFinite(length) ? length : spec.suspensionRestLength;
		wheels.push({
			localPosition: {
				x: (i % 2 ? 1 : -1) * spec.wheelTrackHalf,
				y: -spec.chassisSize.height * .22 - suspensionLength,
				z: (spec.axleCenterZ ?? 0) + (i < 2 ? -1 : 1) * spec.wheelBaseHalf
			},
			steering: i < 2 ? steer : 0,
			rotation: lerp(data[a + k], data[b + k], t),
			suspensionLength,
			inContact: !!(mask & 1 << i)
		});
	}
	return wheels;
}
var FrameRing = class {
	sampleRateHz;
	durationSec;
	maxActors;
	capacity;
	timestamps;
	originOffsets;
	distances;
	actorCounts;
	damages;
	playerExtra;
	data;
	combat;
	pinned;
	writeIndex = 0;
	count = 0;
	constructor(options) {
		this.sampleRateHz = options?.sampleRateHz ?? 30;
		this.durationSec = options?.durationSec ?? 30;
		this.maxActors = options?.maxActors ?? 40;
		this.capacity = Math.ceil(this.sampleRateHz * this.durationSec);
		this.combat = new Array(this.capacity);
		this.timestamps = new Float64Array(this.capacity);
		this.originOffsets = new Float64Array(this.capacity);
		this.distances = new Float64Array(this.capacity);
		this.actorCounts = new Uint16Array(this.capacity);
		this.damages = new Float32Array(this.capacity * DAMAGE_FLOATS);
		this.playerExtra = new Float32Array(this.capacity * PLAYER_EXTRA_FLOATS);
		this.data = new Float32Array(this.capacity * this.maxActors * FLOATS_PER_ACTOR);
		if (options?.preserveStart && this.capacity >= 8) this.pinned = new Uint8Array(this.capacity);
	}
	slotAt(logicalIndex) {
		return (this.writeIndex - this.count + logicalIndex + this.capacity) % this.capacity;
	}
	nextWriteSlot(simTime) {
		if (this.count > 0) {
			const lastSlot = this.slotAt(this.count - 1);
			if (Math.abs(this.timestamps[lastSlot] - simTime) < 1e-6) return {
				slot: lastSlot,
				overwrite: true
			};
		}
		if (this.pinned && this.count === this.capacity) this.thinClip();
		return {
			slot: this.writeIndex,
			overwrite: false
		};
	}
	/** 极长险情只在钉住的片段中稀疏采样。保留起点、精确动作和接触帧，实时环仍按原速滚动。 */
	thinClip() {
		const pinned = this.pinned;
		const stride = this.maxActors * FLOATS_PER_ACTOR;
		const dense = pinned.reduce((sum, v) => sum + v, 0) >= this.capacity * .75;
		let write = 1;
		let skip = true;
		for (let read = 1; read < this.capacity; read++) {
			if (read < this.capacity - 1 && (!pinned[read] || dense)) {
				skip = !skip;
				if (!skip) continue;
			}
			this.timestamps[write] = this.timestamps[read];
			this.originOffsets[write] = this.originOffsets[read];
			this.distances[write] = this.distances[read];
			this.actorCounts[write] = this.actorCounts[read];
			this.combat[write] = this.combat[read];
			pinned[write] = pinned[read];
			this.damages.copyWithin(write * DAMAGE_FLOATS, read * DAMAGE_FLOATS, (read + 1) * DAMAGE_FLOATS);
			this.playerExtra.copyWithin(write * PLAYER_EXTRA_FLOATS, read * PLAYER_EXTRA_FLOATS, (read + 1) * PLAYER_EXTRA_FLOATS);
			this.data.copyWithin(write * stride, read * stride, (read + 1) * stride);
			write++;
		}
		this.count = this.writeIndex = write;
	}
	commitWrite(overwrite) {
		if (overwrite) return;
		this.writeIndex = (this.writeIndex + 1) % this.capacity;
		if (this.count < this.capacity) this.count++;
	}
	/** 零临时对象写入当前帧完整模拟状态（位置统一存相对当前 originOffsetZ 的局部 z，防长距离精度丢失） */
	pushState(simTime, originOffsetZ, distanceMeters, damage, pose, traffic, cargo, input, exact = false, wrongWayMeters = 0, roadHazards, combat) {
		const { slot, overwrite } = this.nextWriteSlot(simTime);
		if (this.pinned && (!overwrite || exact)) this.pinned[slot] = Number(exact);
		const n = Math.min(1 + traffic.length, this.maxActors);
		this.timestamps[slot] = simTime;
		this.originOffsets[slot] = originOffsetZ;
		this.distances[slot] = distanceMeters;
		this.actorCounts[slot] = n;
		this.combat[slot] = combat;
		const dBase = slot * DAMAGE_FLOATS;
		this.damages[dBase] = damage.front;
		this.damages[dBase + 1] = damage.rear;
		this.damages[dBase + 2] = damage.left;
		this.damages[dBase + 3] = damage.right;
		const pBase = slot * PLAYER_EXTRA_FLOATS;
		this.playerExtra[pBase] = pose.steerAngle;
		this.playerExtra[pBase + 1] = pose.speedKmh;
		let contactMask = 0;
		for (let i = 0; i < 4; i++) {
			const wheel = pose.wheels[i];
			const k = pBase + WHEELS_OFFSET + i * 2;
			this.playerExtra[k] = wheel?.rotation ?? 0;
			this.playerExtra[k + 1] = wheel?.suspensionLength ?? NaN;
			if (wheel?.inContact) contactMask |= 1 << i;
		}
		this.playerExtra[pBase + 2] = contactMask;
		this.playerExtra[pBase + 3] = input?.throttle ?? 0;
		this.playerExtra[pBase + 4] = input?.brake ?? 0;
		this.playerExtra[pBase + 5] = input?.steer ?? 0;
		this.playerExtra[pBase + 6] = cargo ? 1 : 0;
		this.playerExtra[pBase + 15] = wrongWayMeters;
		this.playerExtra[pBase + 16] = pose.linearVelocity.x;
		this.playerExtra[pBase + 17] = pose.linearVelocity.y;
		this.playerExtra[pBase + 18] = pose.linearVelocity.z;
		if (cargo) {
			this.playerExtra[pBase + 7] = cargo.x;
			this.playerExtra[pBase + 8] = cargo.y;
			this.playerExtra[pBase + 9] = originOffsetZ - cargo.s;
			this.playerExtra[pBase + 10] = cargo.rotation.x;
			this.playerExtra[pBase + 11] = cargo.rotation.y;
			this.playerExtra[pBase + 12] = cargo.rotation.z;
			this.playerExtra[pBase + 13] = cargo.rotation.w;
			this.playerExtra[pBase + 14] = cargo.speed;
		}
		for (let hIdx = 0; hIdx < MAX_RECORDED_HAZARDS; hIdx++) {
			const hz = roadHazards?.[hIdx];
			const ho = pBase + HAZARDS_OFFSET + hIdx * FLOATS_PER_HAZARD;
			if (!hz) {
				this.playerExtra[ho + 1] = 0;
				continue;
			}
			this.playerExtra[ho] = hz.id;
			this.playerExtra[ho + 1] = hazardKindToIdx(hz.kind);
			this.playerExtra[ho + 2] = hz.lane;
			this.playerExtra[ho + 3] = hz.x;
			this.playerExtra[ho + 4] = originOffsetZ - hz.s;
			this.playerExtra[ho + 5] = hz.width;
			this.playerExtra[ho + 6] = hz.length;
			this.playerExtra[ho + 7] = (hz.redLaneHint ? 1 : 0) | (hz.triggered ? 2 : 0);
		}
		const base = slot * this.maxActors * FLOATS_PER_ACTOR;
		this.data[base] = 0;
		this.data[base + 1] = pose.position.x;
		this.data[base + 2] = pose.position.y;
		this.data[base + 3] = pose.position.z;
		this.data[base + 4] = pose.rotation.x;
		this.data[base + 5] = pose.rotation.y;
		this.data[base + 6] = pose.rotation.z;
		this.data[base + 7] = pose.rotation.w;
		this.data[base + 8] = pose.forwardSpeedMs;
		this.data[base + 9] = (pose.braking ? 1 : 0) | (pose.reversing ? 2 : 0) | (pose.brakeFailed ? 4 : 0) | (pose.nailPunctured ? 8 : 0) | (pose.tireBlowout ? 16 : 0) | ((pose.blowoutSide ?? 1) > 0 ? 32 : 0) | (pose.skidding ? 64 : 0) | (skidKindToCode(pose.skidKind) & 3) << 7;
		for (let i = 1; i < n; i++) {
			const car = traffic[i - 1];
			const o = base + i * FLOATS_PER_ACTOR;
			const flags = (car.braking ? 1 : 0) | (car.direction < 0 ? 2 : 0) | (car.lane & 3) << 2 | (car.truck ? 16 : 0) | (car.loaded ? 32 : 0) | (kindToIndex(car.kind ?? (car.truck ? "truck" : "sedan")) & 15) << 6 | (car.hazardLights ? 1024 : 0) | (car.reversing ? 2048 : 0) | (car.wrongWay ? 4096 : 0) | (car.rogue ? 8192 : 0) | (car.smashed ? 16384 : 0) | (car.honking ? 32768 : 0) | (car.blockade ? 65536 : 0) | (car.wrecked ? 131072 : 0) | (car.exploded ? 262144 : 0);
			this.data[o] = car.id;
			this.data[o + 1] = car.x;
			this.data[o + 2] = car.launchY ?? 0;
			this.data[o + 3] = originOffsetZ - car.s;
			this.data[o + 4] = car.launchPitch ?? 0;
			this.data[o + 5] = Math.sin(car.yaw * .5);
			this.data[o + 6] = car.launchRoll ?? 0;
			this.data[o + 7] = Math.cos(car.yaw * .5);
			this.data[o + 8] = car.speed;
			this.data[o + 9] = flags;
		}
		this.commitWrite(overwrite);
	}
	/** 将另一份环形缓存中 simTime >= minTime 的帧按时间顺序复制到当前缓存（用于钉住险情前 5 秒） */
	copyFrom(source, minTime) {
		this.clear();
		if (source.count === 0 || source.maxActors !== this.maxActors) return;
		const stride = this.maxActors * FLOATS_PER_ACTOR;
		const startIdx = source.lowerBound(minTime);
		for (let i = startIdx; i < source.count; i++) {
			const srcSlot = source.slotAt(i);
			if (this.pinned && this.count === this.capacity) this.thinClip();
			const dstSlot = this.writeIndex;
			if (this.pinned) this.pinned[dstSlot] = 0;
			this.timestamps[dstSlot] = source.timestamps[srcSlot];
			this.originOffsets[dstSlot] = source.originOffsets[srcSlot];
			this.distances[dstSlot] = source.distances[srcSlot];
			this.combat[dstSlot] = source.combat[srcSlot];
			this.actorCounts[dstSlot] = source.actorCounts[srcSlot];
			const sd = srcSlot * DAMAGE_FLOATS;
			const dd = dstSlot * DAMAGE_FLOATS;
			this.damages.set(source.damages.subarray(sd, sd + DAMAGE_FLOATS), dd);
			const sp = srcSlot * PLAYER_EXTRA_FLOATS;
			const dp = dstSlot * PLAYER_EXTRA_FLOATS;
			this.playerExtra.set(source.playerExtra.subarray(sp, sp + PLAYER_EXTRA_FLOATS), dp);
			const sa = srcSlot * stride;
			const da = dstSlot * stride;
			this.data.set(source.data.subarray(sa, sa + stride), da);
			this.commitWrite(false);
		}
	}
	getRange() {
		if (this.count === 0) return null;
		return {
			start: this.timestamps[this.slotAt(0)],
			end: this.timestamps[this.slotAt(this.count - 1)]
		};
	}
	/** 二分查找首个时间戳 >= time 的逻辑下标 */
	lowerBound(time) {
		let lo = 0;
		let hi = this.count;
		while (lo < hi) {
			const mid = lo + hi >>> 1;
			if (this.timestamps[this.slotAt(mid)] < time) lo = mid + 1;
			else hi = mid;
		}
		return lo;
	}
	/** 二分定位并在相邻两帧间线性/球面插值，返回可直接喂给渲染层的状态 */
	sampleAt(time, spec) {
		if (this.count === 0) return null;
		let idxA;
		let idxB;
		let t;
		const firstTime = this.timestamps[this.slotAt(0)];
		const lastTime = this.timestamps[this.slotAt(this.count - 1)];
		if (time <= firstTime || this.count === 1) {
			idxA = idxB = 0;
			t = 0;
		} else if (time >= lastTime) {
			idxA = idxB = this.count - 1;
			t = 0;
		} else {
			const hi = this.lowerBound(time);
			idxB = hi;
			const tB = this.timestamps[this.slotAt(idxB)];
			idxA = time === tB ? hi : hi - 1;
			const tA = this.timestamps[this.slotAt(idxA)];
			t = tB > tA ? (time - tA) / (tB - tA) : 0;
		}
		const slotA = this.slotAt(idxA);
		const slotB = this.slotAt(idxB);
		const originA = this.originOffsets[slotA];
		const originB = this.originOffsets[slotB];
		const originOffsetZ = t < .5 ? originA : originB;
		const distanceMeters = lerp(this.distances[slotA], this.distances[slotB], t);
		const dA = slotA * DAMAGE_FLOATS;
		const dB = slotB * DAMAGE_FLOATS;
		const damageT = (this.pinned || this.timestamps[slotB] - this.timestamps[slotA] <= .05) && t < 1 ? 0 : t;
		const damage = {
			front: lerp(this.damages[dA], this.damages[dB], damageT),
			rear: lerp(this.damages[dA + 1], this.damages[dB + 1], damageT),
			left: lerp(this.damages[dA + 2], this.damages[dB + 2], damageT),
			right: lerp(this.damages[dA + 3], this.damages[dB + 3], damageT)
		};
		const pA = slotA * PLAYER_EXTRA_FLOATS;
		const pB = slotB * PLAYER_EXTRA_FLOATS;
		const steerAngle = lerp(this.playerExtra[pA], this.playerExtra[pB], t);
		const speedKmh = lerp(this.playerExtra[pA + 1], this.playerExtra[pB + 1], t);
		const e = this.playerExtra;
		const p = t < 1 ? pA : pB;
		const input = {
			throttle: e[p + 3],
			brake: e[p + 4],
			steer: e[p + 5]
		};
		let cargo = null;
		if (e[p + 6]) {
			const a = e[pA + 6] ? pA : pB;
			const b = e[pB + 6] ? pB : pA;
			cargo = {
				x: lerp(e[a + 7], e[b + 7], t),
				y: lerp(e[a + 8], e[b + 8], t),
				s: lerp((a === pA ? originA : originB) - e[a + 9], (b === pB ? originB : originA) - e[b + 9], t),
				rotation: slerpQuat(e[a + 10], e[a + 11], e[a + 12], e[a + 13], e[b + 10], e[b + 11], e[b + 12], e[b + 13], t),
				speed: lerp(e[a + 14], e[b + 14], t)
			};
		}
		const stride = this.maxActors * FLOATS_PER_ACTOR;
		const baseA = slotA * stride;
		const baseB = slotB * stride;
		const countA = this.actorCounts[slotA];
		const countB = this.actorCounts[slotB];
		const playerS = lerp(originA - this.data[baseA + 3], originB - this.data[baseB + 3], t);
		const forwardSpeedMs = lerp(this.data[baseA + 8], this.data[baseB + 8], t);
		const playerFlags = this.data[t < 1 ? baseA + 9 : baseB + 9];
		const rotation = slerpQuat(this.data[baseA + 4], this.data[baseA + 5], this.data[baseA + 6], this.data[baseA + 7], this.data[baseB + 4], this.data[baseB + 5], this.data[baseB + 6], this.data[baseB + 7], t);
		const pose = {
			position: {
				x: lerp(this.data[baseA + 1], this.data[baseB + 1], t),
				y: lerp(this.data[baseA + 2], this.data[baseB + 2], t),
				z: originOffsetZ - playerS
			},
			rotation,
			linearVelocity: {
				x: lerp(e[pA + 16], e[pB + 16], t),
				y: lerp(e[pA + 17], e[pB + 17], t),
				z: lerp(e[pA + 18], e[pB + 18], t)
			},
			angularVelocity: {
				x: 0,
				y: 0,
				z: 0
			},
			forwardSpeedMs,
			speedKmh,
			steerAngle,
			braking: (playerFlags & 1) !== 0,
			reversing: (playerFlags & 2) !== 0,
			brakeFailed: (playerFlags & 4) !== 0,
			nailPunctured: (playerFlags & 8) !== 0,
			tireBlowout: (playerFlags & 16) !== 0,
			blowoutSide: (playerFlags & 32) !== 0 ? 1 : -1,
			skidding: (playerFlags & 64) !== 0,
			skidKind: codeToSkidKind(playerFlags >> 7 & 3),
			wheels: replayWheels(spec, steerAngle, e, pA, pB, t)
		};
		const roadHazards = [];
		const hOrigin = t < 1 ? originA : originB;
		for (let hIdx = 0; hIdx < MAX_RECORDED_HAZARDS; hIdx++) {
			const ho = p + HAZARDS_OFFSET + hIdx * FLOATS_PER_HAZARD;
			const kind = idxToHazardKind(Math.round(e[ho + 1]));
			if (!kind) continue;
			const hFlags = Math.round(e[ho + 7]);
			roadHazards.push({
				id: Math.round(e[ho]),
				kind,
				lane: Math.max(0, Math.min(2, Math.round(e[ho + 2]))),
				x: e[ho + 3],
				s: hOrigin - e[ho + 4],
				width: e[ho + 5],
				length: e[ho + 6],
				redLaneHint: (hFlags & 1) !== 0,
				triggered: (hFlags & 2) !== 0
			});
		}
		const traffic = [];
		for (let i = 1; i < countA; i++) {
			const oA = baseA + i * FLOATS_PER_ACTOR;
			const id = this.data[oA];
			let oB = -1;
			if (i < countB && this.data[baseB + i * FLOATS_PER_ACTOR] === id) oB = baseB + i * FLOATS_PER_ACTOR;
			else for (let j = 1; j < countB; j++) {
				const cand = baseB + j * FLOATS_PER_ACTOR;
				if (this.data[cand] === id) {
					oB = cand;
					break;
				}
			}
			const sA = originA - this.data[oA + 3];
			const xA = this.data[oA + 1];
			const yA = this.data[oA + 2];
			const pitchA = this.data[oA + 4];
			const rollA = this.data[oA + 6];
			const yawA = 2 * Math.atan2(this.data[oA + 5], this.data[oA + 7]);
			const speedA = this.data[oA + 8];
			const flagsA = this.data[oA + 9];
			let s = sA;
			let x = xA;
			let launchY = yA;
			let launchPitch = pitchA;
			let launchRoll = rollA;
			let yaw = yawA;
			let speed = speedA;
			let flags = flagsA;
			if (oB !== -1) {
				const sB = originB - this.data[oB + 3];
				if (Math.abs(sB - sA) > 100) {
					if (t >= .5) {
						s = sB;
						x = this.data[oB + 1];
						launchY = this.data[oB + 2];
						launchPitch = this.data[oB + 4];
						launchRoll = this.data[oB + 6];
						yaw = 2 * Math.atan2(this.data[oB + 5], this.data[oB + 7]);
						speed = this.data[oB + 8];
						flags = this.data[oB + 9];
					}
				} else {
					const yawB = 2 * Math.atan2(this.data[oB + 5], this.data[oB + 7]);
					s = lerp(sA, sB, t);
					x = lerp(xA, this.data[oB + 1], t);
					launchY = lerp(yA, this.data[oB + 2], t);
					launchPitch = lerp(pitchA, this.data[oB + 4], t);
					launchRoll = lerp(rollA, this.data[oB + 6], t);
					yaw = lerpAngle(yawA, yawB, t);
					speed = lerp(speedA, this.data[oB + 8], t);
					flags = t < 1 ? flagsA : this.data[oB + 9];
				}
			}
			const direction = (flags & 2) !== 0 ? -1 : 1;
			const lane = flags >> 2 & 3;
			const kind = indexToKind(flags >> 6 & 15);
			const isTruck = (flags & 16) !== 0 || kind === "truck";
			traffic.push({
				id,
				lane,
				direction,
				s,
				prevS: s,
				x,
				prevX: x,
				speed,
				cruise: speed,
				yaw,
				braking: (flags & 1) !== 0,
				truck: isTruck,
				loaded: (flags & 32) !== 0,
				kind,
				hazardLights: (flags & 1024) !== 0,
				reversing: (flags & 2048) !== 0,
				wrongWay: (flags & 4096) !== 0,
				rogue: (flags & 8192) !== 0,
				smashed: (flags & 16384) !== 0,
				honking: (flags & 32768) !== 0,
				blockade: (flags & 65536) !== 0,
				wrecked: (flags & 131072) !== 0,
				exploded: (flags & 262144) !== 0,
				launchY,
				launchPitch,
				launchRoll,
				cooldown: 0
			});
		}
		const older = this.combat[slotA];
		const newer = this.combat[slotB];
		const combat = older && copyCombat(older);
		if (combat?.pursuit && combat.pursuit.end === null) {
			const target = traffic.find((c) => c.id === combat.pursuit.targetId);
			if (target) {
				target.bounty = combat.pursuit.bounty;
				target.hp = combat.pursuit.hp;
			}
		}
		if (combat && newer) for (const shot of combat.projectiles) {
			const next = newer.projectiles.find((p) => p.id === shot.id);
			if (next) {
				shot.s = lerp(shot.s, next.s, t);
				shot.x = lerp(shot.x, next.x, t);
				shot.age = lerp(shot.age, next.age, t);
			}
		}
		return {
			combat,
			time: lerp(this.timestamps[slotA], this.timestamps[slotB], t),
			originOffsetZ,
			distanceMeters,
			wrongWayMeters: lerp(e[pA + 15], e[pB + 15], t),
			damage,
			pose,
			traffic,
			cargo,
			roadHazards,
			input
		};
	}
	get frameCount() {
		return this.count;
	}
	/** 精确估算 TypedArray 占用字节数 */
	get byteLength() {
		return this.timestamps.byteLength + this.originOffsets.byteLength + this.distances.byteLength + this.actorCounts.byteLength + this.damages.byteLength + this.playerExtra.byteLength + this.data.byteLength + (this.pinned?.byteLength ?? 0);
	}
	clear() {
		this.combat.fill(void 0);
		this.writeIndex = 0;
		this.count = 0;
	}
};
/** 同一采样的两个回放缓冲区共享一份只读数据。 */
function copyCombat(state) {
	return {
		slots: [
			state.slots[0] ? { ...state.slots[0] } : null,
			state.slots[1] ? { ...state.slots[1] } : null,
			state.slots[2] ? { ...state.slots[2] } : null
		],
		selected: state.selected,
		boxes: state.boxes.map((box) => ({ ...box })),
		projectiles: state.projectiles.map((p) => ({ ...p })),
		pursuit: state.pursuit && { ...state.pursuit },
		lock: state.lock && { ...state.lock }
	};
}
var IncidentSnapshotStore = class {
	entries = /* @__PURE__ */ new Map();
	maxEntries;
	bytes = 0;
	constructor(maxEntries = 1e400) {
		this.maxEntries = maxEntries;
	}
	save(entry) {
		if (this.entries.size >= this.maxEntries && !this.entries.has(entry.incidentId)) {
			const oldestKey = this.entries.keys().next().value;
			if (oldestKey !== void 0) {
				this.bytes -= this.entries.get(oldestKey).physics.worldBytes.byteLength;
				this.entries.delete(oldestKey);
			}
		}
		this.bytes -= this.entries.get(entry.incidentId)?.physics.worldBytes.byteLength ?? 0;
		this.bytes += entry.physics.worldBytes.byteLength;
		this.entries.set(entry.incidentId, entry);
	}
	get(incidentId) {
		return this.entries.get(incidentId);
	}
	get size() {
		return this.entries.size;
	}
	get totalBytes() {
		return this.bytes;
	}
	clear() {
		this.entries.clear();
		this.bytes = 0;
	}
};
// src/core/record/Recorder.ts
/**
* 录制与回放协调器（对应 architecture.md §5.7）
* 1. frameRing：30 Hz × 30 s 实时环形缓存（单份 TypedArray 事实来源，不再双份拷贝）
* 2. clip：最后一次险情的钉住片段（险情前 5 s + 险情全程 + 结束后 3 s），长时间平稳驾驶不会覆盖
* 3. snapshots：每次险情触发前的物理与车流快照，供任意险情重试
*/
var Recorder = class {
	frameRing;
	clip;
	snapshots;
	preRollSec;
	postRollSec;
	lastSampleSimTime = -1;
	clipState = "idle";
	postRollUntil = 0;
	constructor(options) {
		const sampleRateHz = options?.sampleRateHz ?? 30;
		const maxActors = options?.maxActors ?? 40;
		this.frameRing = new FrameRing({
			sampleRateHz,
			durationSec: options?.ringDurationSec ?? 30,
			maxActors
		});
		this.clip = new FrameRing({
			sampleRateHz,
			durationSec: options?.clipMaxDurationSec ?? 45,
			preserveStart: true,
			maxActors
		});
		this.snapshots = new IncidentSnapshotStore(options?.maxSnapshots);
		this.preRollSec = options?.preRollSec ?? 5;
		this.postRollSec = options?.postRollSec ?? 3;
	}
	/** 按 30 Hz 采样当前模拟状态 */
	maybeSample(simTime, originOffsetZ, distanceMeters, damage, pose, traffic, cargo, input, exact = false, wrongWayMeters = 0, roadHazards, combat) {
		if (!exact && simTime - this.lastSampleSimTime < 1 / this.frameRing.sampleRateHz - 1e-4) return;
		this.lastSampleSimTime = simTime;
		const frame = combat && copyCombat(combat);
		this.frameRing.pushState(simTime, originOffsetZ, distanceMeters, damage, pose, traffic, cargo, input, exact, wrongWayMeters, roadHazards, frame);
		if (this.clipState === "recording" || this.clipState === "postRoll") {
			this.clip.pushState(simTime, originOffsetZ, distanceMeters, damage, pose, traffic, cargo, input, exact, wrongWayMeters, roadHazards, frame);
			if (this.clipState === "postRoll" && simTime >= this.postRollUntil) this.clipState = "sealed";
		}
	}
	/** 险情开始：钉住前 preRollSec 秒并继续录制 */
	onIncidentStart(simTime) {
		this.clip.copyFrom(this.frameRing, simTime - this.preRollSec);
		this.clipState = "recording";
	}
	/** 险情结束：继续多录 postRollSec 秒，便于看清避险后的车身姿态 */
	onIncidentEnd(simTime) {
		if (this.clipState === "recording") {
			this.clipState = "postRoll";
			this.postRollUntil = simTime + this.postRollSec;
		}
	}
	/**
	* 结束驾驶：
	* - 若正在录制险情或后摇，补录精确终局帧（防止落在 30 Hz 采样间隙的碰撞被漏掉）
	* - 若未触发随机险情却发生碰撞终局（forcedCrash），钉住最近 preRollSec 秒供回放
	*/
	onSessionEnd(simTime, originOffsetZ, distanceMeters, damage, pose, traffic, forcedCrash, cargo, input, wrongWayMeters = 0, enforcement = false, roadHazards, combat) {
		const frame = combat && copyCombat(combat);
		if (forcedCrash) this.frameRing.pushState(simTime, originOffsetZ, distanceMeters, damage, pose, traffic, cargo, input, true, wrongWayMeters, roadHazards, frame);
		if (enforcement || this.clipState === "idle" && forcedCrash) {
			this.clip.copyFrom(this.frameRing, simTime - (enforcement ? 10 : this.preRollSec));
			this.clipState = "sealed";
		} else if (this.clipState === "recording" || this.clipState === "postRoll") {
			this.clip.pushState(simTime, originOffsetZ, distanceMeters, damage, pose, traffic, cargo, input, true, wrongWayMeters, roadHazards, frame);
			this.clipState = "sealed";
		}
	}
	get hasReplay() {
		return this.clip.frameCount > 0;
	}
	getReplayRange() {
		return this.clip.getRange();
	}
	sampleReplay(time, spec) {
		return this.clip.sampleAt(time, spec);
	}
	clearRingOnly() {
		this.lastSampleSimTime = -1;
		this.frameRing.clear();
	}
	reset() {
		this.lastSampleSimTime = -1;
		this.clipState = "idle";
		this.postRollUntil = 0;
		this.frameRing.clear();
		this.clip.clear();
		this.snapshots.clear();
	}
};
// src/core/record/traceRisk.ts
/** 首次随机险情前被迫结算时，从最近连续接近碰撞对象的片段提取反应时间。 */
function traceRisk(ring, spec, hit) {
	const range = ring.getRange();
	if (!hit || !range) return;
	const risk = {
		contact: hit.firstAt,
		firstVisible: hit.firstAt,
		firstInput: null
	};
	const step = 1 / ring.sampleRateHz;
	let lastGap = -1e400;
	for (let t = hit.firstAt; t >= Math.max(range.start, hit.firstAt - 4); t -= step) {
		const sample = ring.sampleAt(t, spec);
		const pos = sample.pose.position;
		let gap;
		if (hit.kind === "guardrail") {
			gap = Math.min(pos.x - HIGHWAY_SPEC.medianWidth / 2, TOTAL_ROAD_WIDTH / 2 - pos.x);
			if (gap > 3.5) break;
		} else {
			const other = sample.traffic.find((c) => c.id === hit.actorId);
			if (!other || Math.abs(other.x - pos.x) > 3.8) break;
			gap = Math.hypot(other.x - pos.x, other.s - (sample.originOffsetZ - pos.z));
			if (gap > 60) break;
		}
		if (gap < lastGap - .001) break;
		risk.firstVisible = t;
		lastGap = gap;
	}
	let previous = ring.sampleAt(risk.firstVisible, spec).input;
	for (let t = risk.firstVisible + step; t < risk.contact; t += step) {
		const input = ring.sampleAt(t, spec).input;
		if (input.brake > .05 && previous.brake <= .05) risk.action = "brake";
		else if (Math.abs(input.steer) > .05 && previous.steer * input.steer <= 0) risk.action = input.steer < 0 ? "steerLeft" : "steerRight";
		if (risk.action) {
			risk.firstInput = t;
			break;
		}
		previous = input;
	}
	return risk;
}
// src/core/scenarios/encounter.ts
function currentLane(ctx) {
	const x = ctx.playerPose.position.x;
	const lane = Math.floor((x - HIGHWAY_SPEC.medianWidth / 2) / HIGHWAY_SPEC.laneWidth);
	if (lane !== 0 && lane !== 1 && lane !== 2) return null;
	return Math.abs(x - getForwardLaneCenterX(lane)) < 1.45 ? lane : null;
}
/** 只在接近洞口且仍有反应距离时调度事故车，隧道中段留给其他险情。 */
function tunnelAccidentSite(playerS, speed) {
	const { enterS, exitS } = nextTunnelBounds(playerS);
	const near = Math.max(34, speed * 1.35);
	if (enterS - playerS <= Math.max(360, speed * 8) && enterS + 56 - playerS >= near) return {
		s: enterS + 56,
		yaw: .34
	};
	if (exitS - playerS <= Math.max(320, speed * 7) && exitS + 58 - playerS >= near) return {
		s: exitS + 58,
		yaw: -.32
	};
	return null;
}
/** 在道路坐标中检查驾驶员向前视锥，以及视线至目标车之间是否有遮挡。 */
function visible(ctx, target) {
	const ds = target.s - ctx.playerS;
	const dx = target.x - ctx.playerPose.position.x;
	const { x, y, z, w } = ctx.playerPose.rotation;
	const fx = -2 * (x * z + w * y);
	if (ds * (1 - 2 * (x * x + y * y)) + dx * fx < Math.hypot(dx, ds) * .88) return false;
	return !ctx.traffic.some((c) => {
		const along = c.s - ctx.playerS;
		if (c.smashed || c.direction < 0 || c === target || along <= 0 || along >= ds) return false;
		const rayX = ctx.playerPose.position.x + dx * along / ds;
		return Math.abs(c.x - rayX) < vehicleWidth(c) * .55;
	});
}
function isCandidate(c, lane, type) {
	if (c.smashed || c.direction < 0 || c.kind === "police") return false;
	const kind = vehicleKind(c);
	if (type === "etrikeSwerve") return kind === "etrike" && c.lane >= lane;
	if (type === "ebikeWeave") return kind === "ebike" && Math.abs(c.lane - lane) <= 1;
	if (type === "wrongWay") return !!c.wrongWay && c.lane === lane;
	if (type === "reversingCar") return !!c.reversing && c.lane === lane;
	if (c.wrongWay || c.reversing || kind === "etrike" || kind === "ebike" || kind === "tractor") return false;
	if (Math.abs(c.x - getForwardLaneCenterX(c.lane)) > .35) return false;
	if (type === "cutIn") return !c.truck && kind !== "bus" && Math.abs(c.lane - lane) === 1;
	return c.lane === lane && (type !== "fallingCargo" || !!c.loaded);
}
function gapBounds(type, speed) {
	const high = speed > 40;
	if (type === "cutIn") return [Math.max(14, speed * .5), Math.max(23, speed * (high ? 1.45 : .98))];
	if (type === "fallingCargo") return [Math.max(28, speed * .98), Math.max(44, speed * (high ? 2.25 : 1.75))];
	if (type === "etrikeSwerve" || type === "ebikeWeave") return [Math.max(32, speed * 1.45), Math.max(76, speed * 2.85)];
	if (type === "wrongWay") {
		const closing = speed + 22;
		return [Math.max(72, closing * 2), Math.max(145, closing * 4.1)];
	}
	if (type === "reversingCar") {
		const closing = speed + 7.5;
		return [Math.max(44, closing * 1.7), Math.max(96, closing * 3.1)];
	}
	return [Math.max(28, speed * 1.1), Math.max(46, speed * (high ? 2.25 : 1.65))];
}
function targetFor(ctx, type, targetId) {
	const lane = currentLane(ctx);
	const speed = -ctx.playerPose.linearVelocity.z;
	if (lane === null || speed < 10 || Math.abs(ctx.playerPose.linearVelocity.x) > 3.2) return;
	const [near, far] = gapBounds(type, speed);
	return ctx.traffic.find((c) => {
		if (targetId !== void 0 && c.id !== targetId) return false;
		if (!isCandidate(c, lane, type)) return false;
		if (type === "suddenBrake" && c.braking) return false;
		const ds = c.s - ctx.playerS;
		if (ds < near || ds > far) return false;
		if (type === "suddenBrake" || type === "cutIn" || type === "fallingCargo") {
			if ((speed - c.speed) * 1.65 > ds - 7) return false;
			if (c.speed < 6 || c.speed > speed + (type === "cutIn" ? 1 : 5)) return false;
			if (type === "cutIn" && ctx.traffic.some((other) => other !== c && other.direction > 0 && other.lane === lane && Math.abs(other.s - c.s) < 14)) return false;
		}
		return visible(ctx, c);
	});
}
/** 同向车全在视距内且车速接近时，等自然回收可能永远没有空位。
* 只调整车队末车或领车的速度，直到它驶出雾线。此时仍按正常跟车规则行驶。
*/
function freeDistantSlot(ctx, speed) {
	let rear;
	let front;
	for (const car of ctx.traffic) {
		if (car.direction < 0 || car.kind === "police") continue;
		if (!rear || car.s < rear.s) rear = car;
		if (!front || car.s > front.s) front = car;
	}
	if (rear && rear.s < ctx.playerS - 45) return [{
		id: rear.id,
		approachSpeed: Math.max(7, speed - 12)
	}];
	if (front && front.s > ctx.playerS + 45 && speed < 40) return [{
		id: front.id,
		approachSpeed: Math.min(42, speed + 10)
	}];
	return [];
}
/** 候选车渐进调整车速。没有可用目标时只在雾外安排车辆，不改变视野内的车型或位置。 */
function approach(ctx, type, remaining) {
	const lane = currentLane(ctx);
	const speed = -ctx.playerPose.linearVelocity.z;
	if (lane === null || speed < 10) return [];
	if (type === "nailBlowout" || type === "slipperySkid") return [];
	if (type === "slowBlockade") {
		const near = Math.max(36, speed * 1.45);
		const lanes = [
			0,
			1,
			2
		];
		const picked = /* @__PURE__ */ new Map();
		const usedIds = /* @__PURE__ */ new Set();
		const spawnOffset = Math.max(210, speed * 5.2);
		for (const l of lanes) {
			const existing = ctx.traffic.find((c) => c.direction > 0 && !c.smashed && !c.wrecked && c.kind !== "police" && c.blockade && c.lane === l && !usedIds.has(c.id) && c.s - ctx.playerS > near - 4 && c.s - ctx.playerS < spawnOffset + 140);
			if (existing) {
				picked.set(l, existing);
				usedIds.add(existing.id);
			}
		}
		if (picked.size < 3) {
			const anchorS = picked.size > 0 ? Math.max(ctx.playerS + spawnOffset, ...[...picked.values()].map((c) => c.s)) : ctx.playerS + spawnOffset;
			for (const l of lanes) {
				if (picked.has(l)) continue;
				const donor = ctx.traffic.filter((c) => c.direction > 0 && !c.smashed && !c.wrecked && c.kind !== "police" && !usedIds.has(c.id) && Math.abs(c.s - ctx.playerS) > Math.max(155, speed * 3.8)).sort((a, b) => Math.abs(b.s - ctx.playerS) - Math.abs(a.s - ctx.playerS))[0];
				if (!donor) return remaining <= 0 ? freeDistantSlot(ctx, speed) : [];
				const x = getForwardLaneCenterX(l);
				let s = anchorS;
				while (ctx.traffic.some((c) => c !== donor && !c.smashed && Math.abs(c.x - x) < 2 && Math.abs(c.s - s) < 20)) s += 22;
				donor.lane = l;
				donor.x = donor.prevX = x;
				donor.s = donor.prevS = s;
				donor.kind = l === 1 ? "van" : l === 0 ? "suv" : "sedan";
				donor.truck = donor.loaded = false;
				donor.wrongWay = donor.reversing = donor.wrecked = false;
				donor.hazardLights = false;
				donor.blockade = true;
				donor.rogue = ctx.mode === "arcade";
				donor.speed = donor.cruise = 14;
				picked.set(l, donor);
				usedIds.add(donor.id);
			}
		}
		const group = [...picked.values()];
		const avgS = group.reduce((sum, c) => sum + c.s, 0) / group.length;
		return group.map((car) => {
			const align = Math.max(-7, Math.min(9, (avgS - car.s) * .9));
			return {
				id: car.id,
				targetLane: car.lane,
				approachSpeed: Math.max(9, 14 + align),
				lateralSpeed: 3,
				blockade: true,
				rogue: ctx.mode === "arcade",
				ignoreLeader: true
			};
		});
	}
	if (type === "tunnelAccident") {
		const site = tunnelAccidentSite(ctx.playerS, speed);
		if (!site) return [];
		const existing = ctx.traffic.find((c) => c.direction > 0 && !c.smashed && c.wrecked && c.lane === lane && Math.abs(c.s - site.s) < 1);
		if (existing) return [{
			id: existing.id,
			wrecked: true,
			hazardLights: true,
			fixedYaw: existing.yaw
		}];
		const donor = ctx.traffic.find((c) => c.direction > 0 && !c.smashed && c.kind !== "police" && !c.wrecked && Math.abs(c.s - ctx.playerS) > Math.max(260, speed * 5.8));
		if (!donor) return remaining <= 0 ? freeDistantSlot(ctx, speed) : [];
		const x = getForwardLaneCenterX(lane);
		donor.lane = lane;
		donor.x = donor.prevX = x;
		donor.s = donor.prevS = site.s;
		donor.kind = "sedan";
		donor.truck = donor.loaded = false;
		donor.wrongWay = donor.reversing = donor.blockade = donor.rogue = false;
		donor.wrecked = true;
		donor.hazardLights = true;
		donor.speed = 0;
		donor.yaw = site.yaw;
		return [{
			id: donor.id,
			wrecked: true,
			hazardLights: true,
			fixedYaw: donor.yaw
		}];
	}
	if (type === "rearTruck") {
		const backNear = 36;
		const backFar = Math.max(105, speed * 2.9);
		let truck = ctx.traffic.find((c) => c.direction > 0 && !c.smashed && !c.wrecked && c.truck && c.lane === lane && ctx.playerS - c.s > 12 && ctx.playerS - c.s < Math.max(240, speed * 5.5));
		if (!truck) {
			const donor = ctx.traffic.filter((c) => c.direction > 0 && !c.smashed && !c.wrecked && c.kind !== "police" && Math.abs(c.s - ctx.playerS) > Math.max(150, speed * 3.5)).sort((a, b) => Math.abs(b.s - ctx.playerS) - Math.abs(a.s - ctx.playerS))[0];
			if (!donor) return remaining <= 0 ? freeDistantSlot(ctx, speed) : [];
			const x = getForwardLaneCenterX(lane);
			const backS = ctx.playerS - Math.max(145, backFar + 30);
			donor.lane = lane;
			donor.x = donor.prevX = x;
			donor.s = donor.prevS = backS;
			donor.kind = "truck";
			donor.truck = true;
			donor.loaded = false;
			donor.wrongWay = donor.reversing = donor.blockade = donor.wrecked = donor.rogue = false;
			donor.hazardLights = true;
			donor.speed = donor.cruise = Math.max(speed + 16, 44);
			truck = donor;
		}
		const chaseSpeed = ctx.playerS - truck.s > backNear ? Math.max(speed + 17, 46) : Math.max(speed + 10, 38);
		return [{
			id: truck.id,
			targetLane: lane,
			approachSpeed: chaseSpeed,
			hazardLights: true,
			wrongWay: false,
			reversing: false,
			blockade: false,
			rogue: false,
			ignoreLeader: true
		}];
	}
	const [near, far] = gapBounds(type, speed);
	let target = ctx.traffic.filter((c) => isCandidate(c, lane, type) && c.s - ctx.playerS > Math.min(9, near - 4)).sort((a, b) => Math.abs(a.s - ctx.playerS - far) - Math.abs(b.s - ctx.playerS - far))[0];
	if (!target) {
		const dest = type === "cutIn" ? lane === 1 ? 0 : 1 : type === "etrikeSwerve" ? Math.min(3, lane + 1) : lane;
		const x = getForwardLaneCenterX(dest);
		const spawnOffset = Math.max(330, speed * 7.5);
		target = ctx.traffic.find((c) => c.direction > 0 && !c.smashed && c.kind !== "police" && Math.abs(c.s - ctx.playerS) > spawnOffset);
		if (!target) return remaining <= 0 ? freeDistantSlot(ctx, speed) : [];
		let s = ctx.playerS + spawnOffset;
		while (ctx.traffic.some((c) => c !== target && !c.smashed && Math.abs(c.x - x) < 2 && Math.abs(c.s - s) < 45)) s += 48;
		target.lane = dest;
		target.x = target.prevX = x;
		target.s = target.prevS = s;
		target.wrongWay = false;
		target.reversing = false;
		target.hazardLights = false;
		target.rogue = false;
		if (type === "etrikeSwerve") {
			target.kind = "etrike";
			target.truck = target.loaded = false;
			target.rogue = true;
			target.speed = target.cruise = 9.5;
		} else if (type === "ebikeWeave") {
			target.kind = "ebike";
			target.truck = target.loaded = false;
			target.rogue = true;
			target.speed = target.cruise = 12;
		} else if (type === "wrongWay") {
			target.kind = "van";
			target.truck = target.loaded = false;
			target.wrongWay = true;
			target.hazardLights = true;
			target.rogue = true;
			target.speed = target.cruise = 22;
			target.yaw = Math.PI;
		} else if (type === "reversingCar") {
			target.kind = "sedan";
			target.truck = target.loaded = false;
			target.reversing = true;
			target.hazardLights = true;
			target.rogue = true;
			target.speed = target.cruise = 7.5;
		} else {
			target.kind = type === "fallingCargo" ? "truck" : "sedan";
			target.truck = target.loaded = type === "fallingCargo";
			target.speed = Math.max(9, speed - 11);
		}
	}
	const gap = target.s - ctx.playerS;
	const options = [];
	if (type !== "suddenBrake") {
		const blocker = ctx.traffic.filter((c) => c.direction === 1 && !c.smashed && c.kind !== "police" && !VEHICLE_KIND_SPECS[vehicleKind(c)].innateRogue && c !== target && c.lane === lane && c.s > ctx.playerS && c.s < (type === "cutIn" ? ctx.playerS + far + 20 : target.s)).sort((a, b) => a.s - b.s)[0];
		if (blocker) {
			const freeLane = [
				0,
				1,
				2
			].find((l) => Math.abs(l - lane) === 1 && l !== target.lane && !ctx.traffic.some((c) => c !== blocker && c.direction > 0 && (c.lane === l || Math.abs(c.x - getForwardLaneCenterX(l)) < 2) && Math.abs(c.s - blocker.s) < 30));
			options.push({
				id: blocker.id,
				targetLane: freeLane,
				approachSpeed: Math.min(40, speed + 7)
			});
		}
	}
	if (type === "wrongWay") {
		options.push({
			id: target.id,
			wrongWay: true,
			hazardLights: true,
			rogue: true,
			approachSpeed: 22
		});
		return options;
	}
	if (type === "reversingCar") {
		options.push({
			id: target.id,
			reversing: true,
			hazardLights: true,
			rogue: true,
			approachSpeed: 7.5
		});
		return options;
	}
	if (type === "etrikeSwerve" || type === "ebikeWeave") {
		const cap = type === "etrikeSwerve" ? 10 : 12.5;
		options.push({
			id: target.id,
			approachSpeed: Math.min(cap, Math.max(7, speed - 12))
		});
		return options;
	}
	const closing = Math.max(-6, Math.min(14, (gap - (near + far) * .5) / Math.max(2.8, remaining)));
	options.push({
		id: target.id,
		approachSpeed: Math.max(7, speed - closing)
	});
	return options;
}
/** 三种险情共用首次输入、接触和防抖判定，场景仅定义动作与解除条件。 */
function encounter(ctx, type, target, behavior) {
	return { start(id) {
		const incident = {
			id,
			type,
			targetId: target.id,
			start: ctx.simTime,
			firstVisible: ctx.simTime,
			direction: type === "cutIn" || type === "etrikeSwerve" ? target.x < ctx.playerPose.position.x ? "left" : "right" : "front",
			biome: biomeAt(ctx.playerS),
			speedKmh: Math.round(ctx.playerPose.speedKmh),
			damageAtStart: ctx.damagePct,
			damageDelta: 0,
			firstInput: null,
			contact: null,
			end: null,
			outcome: "active"
		};
		let stableTime = 0;
		let previous = ctx.input;
		function finish(time, interrupted) {
			incident.end = time;
			incident.outcome = incident.contact !== null ? "collision" : interrupted ? "interrupted" : "avoided";
		}
		return {
			incident,
			getTrafficOverrides: (t) => behavior.control(t - incident.start),
			onImpact(t, delta) {
				incident.contact ??= t;
				incident.damageDelta = Math.min(100, incident.damageDelta + delta);
			},
			interrupt: (time) => finish(time, true),
			updateAfterStep(h, q) {
				const { brake, steer } = q.input;
				if (incident.firstInput === null && incident.contact === null) {
					if (brake > .05 && previous.brake <= .05) incident.action = "brake";
					else if (Math.abs(steer) > .05 && (Math.abs(previous.steer) <= .05 || previous.steer * steer < 0)) incident.action = steer < 0 ? "steerLeft" : "steerRight";
					if (incident.action) incident.firstInput = q.simTime;
				}
				previous = q.input;
				const elapsed = q.simTime - incident.start;
				const car = q.traffic.find((c) => c.id === incident.targetId);
				stableTime = incident.contact !== null && q.simTime - incident.contact > .3 || elapsed > .8 && behavior.safe(q, elapsed, car) ? stableTime + h : 0;
				if (stableTime >= .6) finish(q.simTime, false);
			}
		};
	} };
}
// src/core/scenarios/advancedHazards.ts
function recordFirstInput(incident, prev, cur, simTime) {
	if (incident.firstInput !== null || incident.contact !== null) return;
	if (cur.brake > .05 && prev.brake <= .05) incident.action = "brake";
	else if (Math.abs(cur.steer) > .05 && (Math.abs(prev.steer) <= .05 || prev.steer * cur.steer < 0)) incident.action = cur.steer < 0 ? "steerLeft" : "steerRight";
	if (incident.action) incident.firstInput = simTime;
}
/**
* D 险情：前方车道出现钉子障碍（所在车道提供红色提示带，玩家可提前变道躲避）；
* 若碾压钉子，几秒后正式触发爆胎，车身拉偏与颠簸（独立于碰撞车损）。
*/
const nailBlowoutScenario = {
	id: "nailBlowout",
	cooldown: 14,
	canTrigger(ctx, _targetId, original) {
		const lane = original?.hazardLane ?? currentLane(ctx);
		const speed = -ctx.playerPose.linearVelocity.z;
		if (lane === null || speed < 14 || Math.abs(ctx.playerPose.linearVelocity.x) > 3.2) return null;
		if (ctx.roadHazards?.some((h) => Math.abs(h.s - ctx.playerS) < 95)) return null;
		const ahead = Math.max(54, Math.min(185, speed * 2.75));
		const hazardSpec = {
			kind: "nails",
			lane,
			x: getForwardLaneCenterX(lane),
			s: ctx.playerS + ahead,
			width: 2.9,
			length: 2.4,
			redLaneHint: true
		};
		return { start(incidentId) {
			const incident = {
				id: incidentId,
				type: "nailBlowout",
				targetId: 0,
				hazardKind: "nails",
				hazardLane: lane,
				direction: "front",
				biome: biomeAt(ctx.playerS),
				speedKmh: Math.round(ctx.playerPose.speedKmh),
				damageAtStart: ctx.damagePct,
				damageDelta: 0,
				start: ctx.simTime,
				firstVisible: ctx.simTime,
				firstInput: null,
				contact: null,
				end: null,
				outcome: "active"
			};
			let previous = ctx.input;
			let stableTime = 0;
			let triggeredAt = null;
			function finish(time, interrupted) {
				incident.end = time;
				incident.outcome = incident.contact !== null ? "collision" : interrupted ? "interrupted" : "avoided";
			}
			return {
				incident,
				initialHazard: hazardSpec,
				getTrafficOverrides: () => [],
				onImpact(t, delta) {
					incident.contact ??= t;
					incident.damageDelta = Math.min(100, incident.damageDelta + delta);
				},
				interrupt: (time) => finish(time, true),
				updateAfterStep(h, q) {
					recordFirstInput(incident, previous, q.input, q.simTime);
					previous = q.input;
					const elapsed = q.simTime - incident.start;
					const hazard = q.roadHazards?.find((item) => item.id === incident.hazardId);
					if (hazard?.triggered && triggeredAt === null) triggeredAt = q.simTime;
					const hit = incident.contact !== null && q.simTime - incident.contact > .3;
					let safe = false;
					if (triggeredAt !== null) safe = !(!!q.playerPose.nailPunctured || !!q.playerPose.tireBlowout) && q.simTime - triggeredAt > 2.5 || q.simTime - triggeredAt > 9;
					else safe = elapsed > .8 && (!hazard || hazard.s < q.playerS - 6);
					stableTime = hit || safe ? stableTime + h : 0;
					if (stableTime >= .5) finish(q.simTime, false);
				}
			};
		} };
	}
};
const SLIPPERY_KINDS = [
	"banana",
	"puddle",
	"snow"
];
/**
* K 险情：前方车道出现可躲避的滑溜障碍（香蕉皮、积水或积雪）；
* 压上后车辆抓地力骤降并产生明显横向侧滑失控。
*/
const slipperySkidScenario = {
	id: "slipperySkid",
	cooldown: 14,
	canTrigger(ctx, _targetId, original) {
		const lane = original?.hazardLane ?? currentLane(ctx);
		const speed = -ctx.playerPose.linearVelocity.z;
		if (lane === null || speed < 14 || Math.abs(ctx.playerPose.linearVelocity.x) > 3.2) return null;
		if (ctx.roadHazards?.some((h) => Math.abs(h.s - ctx.playerS) < 95)) return null;
		const kind = original?.hazardKind && original.hazardKind !== "nails" ? original.hazardKind : ctx.rng.pick(SLIPPERY_KINDS);
		const ahead = Math.max(48, Math.min(175, speed * 2.55));
		const width = kind === "banana" ? 2.2 : kind === "puddle" ? 3.1 : 3.3;
		const length = kind === "banana" ? 2.2 : kind === "puddle" ? 9 : 11;
		const hazardSpec = {
			kind,
			lane,
			x: getForwardLaneCenterX(lane),
			s: ctx.playerS + ahead,
			width,
			length,
			redLaneHint: false
		};
		return { start(incidentId) {
			const incident = {
				id: incidentId,
				type: "slipperySkid",
				targetId: 0,
				hazardKind: kind,
				hazardLane: lane,
				direction: "front",
				biome: biomeAt(ctx.playerS),
				speedKmh: Math.round(ctx.playerPose.speedKmh),
				damageAtStart: ctx.damagePct,
				damageDelta: 0,
				start: ctx.simTime,
				firstVisible: ctx.simTime,
				firstInput: null,
				contact: null,
				end: null,
				outcome: "active"
			};
			let previous = ctx.input;
			let stableTime = 0;
			let triggeredAt = null;
			function finish(time, interrupted) {
				incident.end = time;
				incident.outcome = incident.contact !== null ? "collision" : interrupted ? "interrupted" : "avoided";
			}
			return {
				incident,
				initialHazard: hazardSpec,
				getTrafficOverrides: () => [],
				onImpact(t, delta) {
					incident.contact ??= t;
					incident.damageDelta = Math.min(100, incident.damageDelta + delta);
				},
				interrupt: (time) => finish(time, true),
				updateAfterStep(h, q) {
					recordFirstInput(incident, previous, q.input, q.simTime);
					previous = q.input;
					const elapsed = q.simTime - incident.start;
					const hazard = q.roadHazards?.find((item) => item.id === incident.hazardId);
					if (hazard?.triggered && triggeredAt === null) triggeredAt = q.simTime;
					const hit = incident.contact !== null && q.simTime - incident.contact > .3;
					let safe = false;
					if (triggeredAt !== null) safe = !q.playerPose.skidding && q.simTime - triggeredAt > .8 || q.simTime - triggeredAt > 5.5;
					else safe = elapsed > .8 && (!hazard || hazard.s < q.playerS - hazard.length * .5 - 5);
					stableTime = hit || safe ? stableTime + h : 0;
					if (stableTime >= .5) finish(q.simTime, false);
				}
			};
		} };
	}
};
function findBlockadeWall(ctx, original) {
	const speed = -ctx.playerPose.linearVelocity.z;
	const near = Math.max(36, speed * 1.45);
	const far = Math.max(110, speed * 3.4);
	if (original?.targetIds?.length === 3) {
		const cars = original.targetIds.map((id) => ctx.traffic.find((c) => c.id === id)).filter((c) => !!c && !c.smashed);
		return cars.length === 3 ? cars : null;
	}
	const byLane = [
		[],
		[],
		[]
	];
	for (const c of ctx.traffic) {
		if (c.direction < 0 || c.smashed || c.wrecked || c.kind === "police") continue;
		if (c.wrongWay || c.reversing || VEHICLE_KIND_SPECS[vehicleKind(c)].innateRogue && !c.blockade) continue;
		if (c.lane !== 0 && c.lane !== 1 && c.lane !== 2) continue;
		const ds = c.s - ctx.playerS;
		if (ds >= near && ds <= far) byLane[c.lane].push(c);
	}
	for (const list of byLane) list.sort((x, y) => Number(!!y.blockade) - Number(!!x.blockade));
	for (const a of byLane[0]) for (const b of byLane[1]) {
		if (Math.abs(a.s - b.s) > 28) continue;
		for (const c of byLane[2]) if (Math.abs(a.s - c.s) <= 28 && Math.abs(b.s - c.s) <= 28) {
			const midS = (a.s + b.s + c.s) / 3;
			if (ctx.traffic.some((p) => p.kind === "police" && p.s > midS - 38 && p.s < midS + 58)) continue;
			return [
				a,
				b,
				c
			];
		}
	}
	return null;
}
/**
* F 险情：多车龟速并排堵死全部三条行车道；
* 玩家可以选择一脚油门创飞其中一辆车开路，或者切到最右侧应急车道超车。
*/
const slowBlockadeScenario = {
	id: "slowBlockade",
	cooldown: 18,
	canTrigger(ctx, _targetId, original) {
		const lane = currentLane(ctx);
		const speed = -ctx.playerPose.linearVelocity.z;
		if (lane === null || speed < 15 || Math.abs(ctx.playerPose.linearVelocity.x) > 3.2) return null;
		const wall = findBlockadeWall(ctx, original);
		if (!wall) return null;
		const wallIds = wall.map((c) => c.id);
		const primaryId = wall[1].id;
		const isArcade = ctx.mode === "arcade";
		return { start(incidentId) {
			const incident = {
				id: incidentId,
				type: "slowBlockade",
				targetId: primaryId,
				targetIds: wallIds,
				direction: "front",
				biome: biomeAt(ctx.playerS),
				speedKmh: Math.round(ctx.playerPose.speedKmh),
				damageAtStart: ctx.damagePct,
				damageDelta: 0,
				start: ctx.simTime,
				firstVisible: ctx.simTime,
				firstInput: null,
				contact: null,
				end: null,
				outcome: "active"
			};
			let previous = ctx.input;
			let stableTime = 0;
			let lastSimTime = ctx.simTime;
			let cachedCars = wall;
			function finish(time, interrupted) {
				incident.end = time;
				incident.outcome = incident.contact !== null ? "collision" : interrupted ? "interrupted" : "avoided";
			}
			return {
				incident,
				getTrafficOverrides(simTime) {
					if (simTime - incident.start > 8.5) return [];
					const live = cachedCars.filter((c) => !c.smashed);
					if (!live.length) return [];
					const avgS = live.reduce((sum, c) => sum + c.s, 0) / live.length;
					return wallIds.map((id, idx) => {
						const c = cachedCars[idx];
						const align = c ? Math.max(-4.5, Math.min(4.5, (avgS - c.s) * .75)) : 0;
						return {
							id,
							targetLane: idx,
							approachSpeed: Math.max(11, 13.8 + align),
							lateralSpeed: 2.6,
							blockade: true,
							rogue: isArcade
						};
					});
				},
				onImpact(t, delta) {
					incident.contact ??= t;
					incident.damageDelta = Math.min(100, incident.damageDelta + delta);
				},
				interrupt: (time) => finish(time, true),
				updateAfterStep(h, q) {
					recordFirstInput(incident, previous, q.input, q.simTime);
					previous = q.input;
					lastSimTime = q.simTime;
					cachedCars = wallIds.map((id) => q.traffic.find((c) => c.id === id)).filter((c) => !!c);
					const elapsed = lastSimTime - incident.start;
					const smashedAny = cachedCars.some((c) => c.smashed);
					const maxS = cachedCars.length ? Math.max(...cachedCars.map((c) => c.s)) : -1e400;
					const passedAll = q.playerS > maxS + 5;
					const hit = incident.contact !== null && q.simTime - incident.contact > .3;
					const safe = smashedAny || passedAll || elapsed > 8.2 && q.playerPose.forwardSpeedMs <= 15;
					stableTime = hit || elapsed > .7 && safe ? stableTime + h : 0;
					if (stableTime >= .5) finish(q.simTime, false);
				}
			};
		} };
	}
};
/**
* I 险情：隧道明暗视觉适应 + 前方事故车。
* - enter 变体：刚从刺眼阳光切进昏暗隧道，前方躺着双闪事故车；
* - exit  变体：刚冲出隧道遭遇强光闪眼，视野慢慢恢复过程中前方出现事故车。
*/
const tunnelAccidentScenario = {
	id: "tunnelAccident",
	cooldown: 16,
	isAvailable(ctx) {
		return tunnelAccidentSite(ctx.playerS, -ctx.playerPose.linearVelocity.z) !== null;
	},
	canTrigger(ctx, targetId, original) {
		const lane = currentLane(ctx);
		const speed = -ctx.playerPose.linearVelocity.z;
		if (lane === null || speed < 12 || Math.abs(ctx.playerPose.linearVelocity.x) > 3.2) return null;
		const tunnel = nextTunnelBounds(ctx.playerS);
		const near = Math.max(34, speed * 1.35);
		const far = Math.max(125, speed * 3.5);
		const wreck = ctx.traffic.find((c) => {
			if (targetId !== void 0 && c.id !== targetId) return false;
			if (c.direction < 0 || c.smashed || !c.wrecked || c.lane !== lane) return false;
			const ds = c.s - ctx.playerS;
			if (ds < near || ds > far) return false;
			return c.s >= tunnel.enterS + 20 && c.s <= tunnel.exitS + 115;
		});
		if (!wreck) return null;
		const tunnelPhase = original?.tunnelPhase ?? (wreck.s > tunnel.exitS - 8 ? "exit" : "enter");
		if (original === void 0) {
			if (tunnelPhase === "enter" && ctx.playerS < tunnel.enterS - Math.max(75, speed * 2.2)) return null;
			if (tunnelPhase === "exit" && ctx.playerS < tunnel.centerS - 25) return null;
		}
		const fixedYaw = wreck.yaw || (tunnelPhase === "exit" ? -.32 : .34);
		return { start(incidentId) {
			const incident = {
				id: incidentId,
				type: "tunnelAccident",
				targetId: wreck.id,
				tunnelPhase,
				direction: "front",
				biome: biomeAt(ctx.playerS),
				speedKmh: Math.round(ctx.playerPose.speedKmh),
				damageAtStart: ctx.damagePct,
				damageDelta: 0,
				start: ctx.simTime,
				firstVisible: ctx.simTime,
				firstInput: null,
				contact: null,
				end: null,
				outcome: "active"
			};
			let previous = ctx.input;
			let stableTime = 0;
			function finish(time, interrupted) {
				incident.end = time;
				incident.outcome = incident.contact !== null ? "collision" : interrupted ? "interrupted" : "avoided";
			}
			return {
				incident,
				getTrafficOverrides: (simTime) => simTime - incident.start < 9 ? [{
					id: wreck.id,
					wrecked: true,
					hazardLights: true,
					fixedYaw
				}] : [],
				onImpact(t, delta) {
					incident.contact ??= t;
					incident.damageDelta = Math.min(100, incident.damageDelta + delta);
				},
				interrupt: (time) => finish(time, true),
				updateAfterStep(h, q) {
					recordFirstInput(incident, previous, q.input, q.simTime);
					previous = q.input;
					const elapsed = q.simTime - incident.start;
					const car = q.traffic.find((c) => c.id === wreck.id);
					const hit = incident.contact !== null && q.simTime - incident.contact > .3;
					const safe = !car || !!car.smashed || car.s < q.playerS - 6 || q.playerPose.speedKmh < 2 && car.s > q.playerS || elapsed > 1.2 && Math.abs(car.x - q.playerPose.position.x) > 2.75 && car.s < q.playerS + 14;
					stableTime = hit || elapsed > .8 && safe ? stableTime + h : 0;
					if (stableTime >= .55) finish(q.simTime, false);
				}
			};
		} };
	}
};
/**
* J 险情：后方大货车失控逼近，后视镜可见压境并持续拉响大货车双音喇叭。
*/
const rearTruckScenario = {
	id: "rearTruck",
	cooldown: 16,
	canTrigger(ctx, targetId) {
		const lane = currentLane(ctx);
		const speed = -ctx.playerPose.linearVelocity.z;
		if (lane === null || speed < 10 || Math.abs(ctx.playerPose.linearVelocity.x) > 3.2) return null;
		const minBehind = 32;
		const maxBehind = Math.max(115, speed * 3.1);
		const truck = ctx.traffic.find((c) => {
			if (targetId !== void 0 && c.id !== targetId) return false;
			if (c.direction < 0 || c.smashed || c.wrecked || !c.truck || c.lane !== lane) return false;
			const behind = ctx.playerS - c.s;
			return behind >= minBehind && behind <= maxBehind;
		});
		if (!truck) return null;
		const chargeLane = lane;
		const chargeSpeed = Math.max(speed + 19, 49);
		return { start(incidentId) {
			const incident = {
				id: incidentId,
				type: "rearTruck",
				targetId: truck.id,
				direction: "rear",
				biome: biomeAt(ctx.playerS),
				speedKmh: Math.round(ctx.playerPose.speedKmh),
				damageAtStart: ctx.damagePct,
				damageDelta: 0,
				start: ctx.simTime,
				firstVisible: ctx.simTime,
				firstInput: null,
				contact: null,
				end: null,
				outcome: "active"
			};
			let previous = ctx.input;
			let stableTime = 0;
			function finish(time, interrupted) {
				incident.end = time;
				incident.outcome = incident.contact !== null ? "collision" : interrupted ? "interrupted" : "avoided";
			}
			return {
				incident,
				getTrafficOverrides: (simTime) => incident.contact === null && simTime - incident.start < 6.8 ? [{
					id: truck.id,
					targetLane: chargeLane,
					approachSpeed: chargeSpeed,
					lateralSpeed: 2,
					hazardLights: true,
					honking: true,
					wrongWay: false,
					reversing: false,
					blockade: false,
					rogue: false,
					ignoreLeader: true
				}] : [],
				onImpact(t, delta) {
					incident.contact ??= t;
					incident.damageDelta = Math.min(100, incident.damageDelta + delta);
				},
				interrupt: (time) => finish(time, true),
				updateAfterStep(h, q) {
					recordFirstInput(incident, previous, q.input, q.simTime);
					previous = q.input;
					const elapsed = q.simTime - incident.start;
					const car = q.traffic.find((c) => c.id === truck.id);
					const hit = incident.contact !== null && q.simTime - incident.contact > .3;
					const cleared = !car || !!car.smashed || car.s > q.playerS + 8 || elapsed > 2.2 && Math.abs(car.x - q.playerPose.position.x) > 2.75 && car.s > q.playerS + 2 || elapsed >= 6.6;
					stableTime = hit || elapsed > .8 && cleared ? stableTime + h : 0;
					if (stableTime >= .55) finish(q.simTime, false);
				}
			};
		} };
	}
};
/** L 多重险情（最多同时 2 个事件）兼容性校验：避免互相死锁或争抢同一目标车 */
function areScenariosCompatible(a, b) {
	if (a === b) return false;
	const isRoad = (t) => t === "nailBlowout" || t === "slipperySkid";
	if (isRoad(a) && isRoad(b)) return false;
	if ((a === "slowBlockade" || b === "slowBlockade") && (a === "wrongWay" || b === "wrongWay" || a === "reversingCar" || b === "reversingCar" || a === "tunnelAccident" || b === "tunnelAccident")) return false;
	if ((a === "tunnelAccident" || b === "tunnelAccident") && (a === "fallingCargo" || b === "fallingCargo")) return false;
	return true;
}
// src/core/scenarios/DifficultyCurve.ts
/** 第二段起提高车流密度，保留 44 个录像槽中的 1 个自车槽。 */
function difficultyAt(completed, distanceMeters = 0) {
	const level = Math.min(7, Math.max(0, Math.floor(completed)));
	const extra = stageAt(distanceMeters) >= 2 ? 2 : 0;
	return {
		level,
		cars: 24 + level * 2 + extra,
		minGapSec: 13 - level
	};
}
// src/core/scenarios/ScenarioScheduler.ts
const MAX_CONCURRENT = 2;
function targetIdsOf(inc) {
	const ids = /* @__PURE__ */ new Set();
	if (inc.targetId > 0) ids.add(inc.targetId);
	if (inc.targetIds) {
		for (const id of inc.targetIds) if (id > 0) ids.add(id);
	}
	return ids;
}
/**
* 险情调度器（对应 plan.md §3.4 & architecture.md §5.4）
* - 支持单局无限次连续触发，经典模式一次运行 1 个险情
* - 街机模式开启 L 多重险情：较低概率同时叠加最多 2 个兼容事件
* - 自动避免同类连续重复并遵守冷却；车流稀疏时允许从雾外自然引入目标车
*/
var ScenarioScheduler = class {
	defs;
	allDefs;
	firstDelaySec;
	minGapSec;
	unlockAfterFirst;
	enableMultiHazard;
	multiHazardChance;
	multiHazardMinCompleted;
	forcedScenario;
	forcedMultiHazard;
	stageDistance = 0;
	activeInstances = [];
	records = [];
	lastEndedByType = /* @__PURE__ */ new Map();
	lastType = null;
	lastEndedAt = -1e400;
	pending = null;
	wantSecondary = false;
	secondaryDeadline = 0;
	drawn = /* @__PURE__ */ new Set();
	seq = 0;
	previousCompleted = 0;
	constructor(defs, options) {
		this.defs = defs;
		this.allDefs = options?.allDefs ?? defs;
		this.firstDelaySec = options?.firstDelaySec ?? 8;
		this.minGapSec = options?.minGapSec;
		this.unlockAfterFirst = new Set(options?.unlockAfterFirst ?? []);
		this.enableMultiHazard = options?.enableMultiHazard ?? false;
		this.multiHazardChance = options?.multiHazardChance ?? .18;
		this.multiHazardMinCompleted = options?.multiHazardMinCompleted ?? 2;
		this.forcedScenario = options?.forcedScenario ?? null;
		this.forcedMultiHazard = options?.forcedMultiHazard ?? false;
	}
	get active() {
		const first = this.activeInstances.find((inst) => inst.incident.outcome === "active");
		return first ? first.incident : null;
	}
	get activeIncidents() {
		return this.activeInstances.filter((inst) => inst.incident.outcome === "active").map((inst) => inst.incident);
	}
	get last() {
		if (this.activeInstances.length) return this.activeInstances[this.activeInstances.length - 1].incident;
		return this.records.length ? this.records[this.records.length - 1] : null;
	}
	get history() {
		return this.records;
	}
	get completedCount() {
		return this.previousCompleted + this.records.length - this.activeInstances.length;
	}
	snapshotSchedule() {
		return {
			pending: this.pending?.id ?? null,
			lastType: this.lastType,
			lastEndedAt: this.lastEndedAt,
			lastEndedByType: [...this.lastEndedByType],
			completedCount: this.completedCount,
			drawn: [...this.drawn],
			seq: this.seq,
			stageDistance: this.stageDistance,
			forcedScenario: this.forcedScenario,
			forcedMultiHazard: this.forcedMultiHazard
		};
	}
	restoreSchedule(snapshot) {
		this.reset();
		this.pending = this.allDefs.find((def) => def.id === snapshot.pending) ?? null;
		this.lastType = snapshot.lastType;
		this.lastEndedAt = snapshot.lastEndedAt;
		for (const [type, end] of snapshot.lastEndedByType) this.lastEndedByType.set(type, end);
		this.previousCompleted = snapshot.completedCount;
		for (const type of snapshot.drawn) this.drawn.add(type);
		this.seq = snapshot.seq;
		this.stageDistance = snapshot.stageDistance;
		this.forcedScenario = snapshot.forcedScenario;
		this.forcedMultiHazard = snapshot.forcedMultiHazard;
	}
	available(def, ctx) {
		if (def.id === "tunnelAccident" && ctx.mode === "arcade") {
			const center = nextTunnelBounds(ctx.playerS).centerS;
			if (tunnelBlockedByInterchange(this.stageDistance + center - ctx.playerS)) return false;
		}
		return def.isAvailable?.(ctx) ?? true;
	}
	eligibleDefs(ctx) {
		if (this.forcedScenario) {
			const forced = this.allDefs.find((d) => d.id === this.forcedScenario);
			return forced ? [forced] : [];
		}
		const unlocked = this.defs.filter((d) => (this.completedCount > 0 || !this.unlockAfterFirst.has(d.id)) && this.available(d, ctx));
		if (unlocked.length && unlocked.every((d) => this.drawn.has(d.id))) this.drawn.clear();
		const ready = unlocked.filter((def) => {
			if (this.drawn.has(def.id)) return false;
			const prev = this.lastEndedByType.get(def.id);
			return prev === void 0 || ctx.simTime - prev >= def.cooldown;
		});
		if (ready.length > 1 && this.lastType) {
			const nonRepeat = ready.filter((d) => d.id !== this.lastType);
			if (nonRepeat.length) return nonRepeat;
		}
		return ready;
	}
	mergeOverrides(simTime) {
		if (this.activeInstances.length === 1) return [...this.activeInstances[0].getTrafficOverrides(simTime)];
		const merged = [];
		const claimed = /* @__PURE__ */ new Set();
		for (const inst of this.activeInstances) for (const ov of inst.getTrafficOverrides(simTime)) {
			if (claimed.has(ov.id)) continue;
			claimed.add(ov.id);
			merged.push(ov);
		}
		return merged;
	}
	tryTriggerSecondary(ctx, onBeforeStart, onStarted) {
		if (!this.wantSecondary || this.activeInstances.length !== 1 || this.activeInstances.length >= MAX_CONCURRENT) return;
		const primary = this.activeInstances[0].incident;
		if (ctx.simTime > this.secondaryDeadline) {
			this.wantSecondary = false;
			return;
		}
		if (ctx.simTime - primary.start < .45) return;
		const usedTargets = targetIdsOf(primary);
		const pool = (this.forcedMultiHazard ? this.allDefs : this.defs).filter((def) => {
			if (!areScenariosCompatible(primary.type, def.id)) return false;
			if (!this.available(def, ctx)) return false;
			const prev = this.lastEndedByType.get(def.id);
			return prev === void 0 || ctx.simTime - prev >= def.cooldown * .5;
		});
		if (!pool.length) return;
		const startIdx = Math.floor(ctx.rng.next() * pool.length);
		for (let offset = 0; offset < pool.length; offset++) {
			const def = pool[(startIdx + offset) % pool.length];
			const plan = !ctx.cargo || def.id !== "fallingCargo" ? def.canTrigger(ctx) : null;
			if (!plan) continue;
			const secId = `${def.id}-${this.seq + 1}`;
			const preview = plan.start(secId);
			const secTargets = targetIdsOf(preview.incident);
			let conflict = false;
			for (const id of secTargets) if (usedTargets.has(id)) {
				conflict = true;
				break;
			}
			if (conflict) continue;
			this.seq++;
			onBeforeStart(secId);
			preview.incident.pairedWith = primary.id;
			primary.pairedWith = secId;
			this.activeInstances.push(preview);
			this.records.push(preview.incident);
			this.drawn.add(def.id);
			this.wantSecondary = false;
			onStarted(preview.incident, preview);
			return;
		}
	}
	/**
	* 物理步前调用：若当前无活跃险情且间隔已到，尝试触发下一个；
	* 若已开启 L 多重险情且已有 1 个活跃险情，低概率尝试叠加第 2 个兼容险情（上限 2 个）。
	* 触发瞬间回调 onBeforeStart（用于拍下触发前快照和钉住回放前摇）。
	*/
	beforeStep(ctx, onBeforeStart, onStarted) {
		if (this.activeInstances.length > 0) {
			if (this.activeInstances.length === 1 && !ctx.playerPose.reversing && ctx.playerPose.linearVelocity.z <= .1) this.tryTriggerSecondary(ctx, onBeforeStart, onStarted);
			return this.mergeOverrides(ctx.simTime);
		}
		if (ctx.playerPose.reversing || ctx.playerPose.linearVelocity.z > .1) return [];
		const gap = this.minGapSec ?? difficultyAt(this.completedCount).minGapSec;
		const remaining = (this.completedCount === 0 ? this.firstDelaySec : this.lastEndedAt + gap) - ctx.simTime;
		if (this.completedCount && ctx.simTime - this.lastEndedAt < Math.min(2, gap)) return [];
		if (this.forcedScenario && this.pending?.id !== this.forcedScenario) this.pending = null;
		if (!this.forcedScenario && this.pending && !this.available(this.pending, ctx)) this.pending = null;
		this.pending ??= ctx.rng.pick(this.eligibleDefs(ctx)) ?? null;
		if (!this.pending) return [];
		const def = this.pending;
		const plan = remaining <= 1e-6 && (!ctx.cargo || def.id !== "fallingCargo") ? def.canTrigger(ctx) : null;
		if (!plan) return approach(ctx, def.id, remaining);
		const incidentId = `${def.id}-${++this.seq}`;
		onBeforeStart(incidentId);
		const instance = plan.start(incidentId);
		this.activeInstances.push(instance);
		this.records.push(instance.incident);
		this.drawn.add(def.id);
		this.pending = null;
		if (this.forcedMultiHazard) {
			this.wantSecondary = true;
			this.secondaryDeadline = ctx.simTime + 3.2;
		} else if (this.enableMultiHazard && !this.forcedScenario && this.completedCount >= this.multiHazardMinCompleted) {
			const chance = this.multiHazardChance * (stageAt(this.stageDistance) >= 3 ? 1.75 : 1);
			this.wantSecondary = ctx.rng.next() < chance;
			this.secondaryDeadline = ctx.simTime + 2.4;
		} else this.wantSecondary = false;
		onStarted(instance.incident, instance);
		return this.mergeOverrides(ctx.simTime);
	}
	/** 重试只恢复选中的那一辆目标车/障碍物和事件，不能重新抽签。 */
	startPractice(ctx, original) {
		const plan = this.allDefs.find((d) => d.id === original.type)?.canTrigger(ctx, original.targetId || void 0, original);
		if (!plan) throw new Error("Invalid incident snapshot");
		const instance = plan.start(original.id);
		this.activeInstances.length = 0;
		this.activeInstances.push(instance);
		this.records.push(instance.incident);
		this.wantSecondary = false;
		return instance;
	}
	onImpact(simTime, damageDelta) {
		for (const inst of this.activeInstances) inst.onImpact(simTime, damageDelta);
	}
	afterStep(h, ctx) {
		const ended = this.afterStepAll(h, ctx);
		return ended.length ? ended[ended.length - 1] : null;
	}
	afterStepAll(h, ctx) {
		if (!this.activeInstances.length) return [];
		const endedList = [];
		for (let i = this.activeInstances.length - 1; i >= 0; i--) {
			const inst = this.activeInstances[i];
			if (inst.incident.outcome !== "active") continue;
			inst.updateAfterStep(h, ctx);
			if (inst.incident.outcome !== "active") {
				const ended = inst.incident;
				this.lastType = ended.type;
				this.lastEndedAt = ended.end ?? ctx.simTime;
				this.lastEndedByType.set(ended.type, this.lastEndedAt);
				this.activeInstances.splice(i, 1);
				endedList.push(ended);
			}
		}
		if (!this.activeInstances.length) this.wantSecondary = false;
		return endedList;
	}
	interruptActive(simTime) {
		if (!this.activeInstances.length) return null;
		let lastEnded = null;
		for (const inst of this.activeInstances) {
			if (inst.incident.outcome !== "active") continue;
			inst.interrupt(simTime);
			lastEnded = inst.incident;
			this.lastType = lastEnded.type;
			this.lastEndedAt = simTime;
			this.lastEndedByType.set(lastEnded.type, simTime);
		}
		this.activeInstances.length = 0;
		this.wantSecondary = false;
		return lastEnded;
	}
	reset() {
		this.activeInstances.length = 0;
		this.records.length = 0;
		this.lastEndedByType.clear();
		this.lastType = null;
		this.lastEndedAt = -1e400;
		this.pending = null;
		this.wantSecondary = false;
		this.secondaryDeadline = 0;
		this.drawn.clear();
		this.seq = 0;
		this.stageDistance = 0;
		this.previousCompleted = 0;
	}
};
// src/core/scenarios/suddenBrake.ts
const suddenBrakeScenario = {
	id: "suddenBrake",
	cooldown: 10,
	canTrigger(ctx, targetId) {
		const target = targetFor(ctx, this.id, targetId);
		if (!target) return null;
		return encounter(ctx, this.id, target, {
			control: (t) => t < 4 ? [{
				id: target.id,
				braking: true,
				brakeDecel: -7
			}] : [],
			safe: (q, t, c) => !c || Math.abs(c.x - q.playerPose.position.x) > 2.7 || c.s < q.playerS - 7 || t >= 4 && q.playerPose.forwardSpeedMs <= c.speed + .3
		});
	}
};
// src/core/scenarios/cutIn.ts
const cutInScenario = {
	id: "cutIn",
	cooldown: 11,
	canTrigger(ctx, targetId) {
		const target = targetFor(ctx, this.id, targetId);
		const lane = currentLane(ctx);
		if (!target || lane === null) return null;
		return encounter(ctx, this.id, target, {
			control: (t) => t < 2.5 ? [{
				id: target.id,
				targetLane: lane,
				lateralSpeed: 3.2,
				braking: t < 1.9,
				brakeDecel: -3.6,
				rogue: true
			}] : [],
			safe: (q, t, c) => !c || !!c.smashed || t > 1.65 && (Math.abs(c.x - q.playerPose.position.x) > 2.65 || c.s < q.playerS - 6 || q.playerPose.forwardSpeedMs <= c.speed + .3)
		});
	}
};
// src/core/scenarios/fallingCargo.ts
const fallingCargoScenario = {
	id: "fallingCargo",
	cooldown: 12,
	canTrigger(ctx, targetId) {
		if (ctx.cargo) return null;
		const truck = targetFor(ctx, this.id, targetId);
		if (!truck) return null;
		return encounter(ctx, this.id, truck, {
			control: (t) => t < 2 ? [{ id: truck.id }] : [],
			safe: (q) => !q.cargo || q.cargo.s < q.playerS - 3 || q.playerPose.speedKmh < 1.5 && q.cargo.s >= q.playerS
		});
	}
};
// src/core/scenarios/chineseRoad.ts
/**
* M：电动三轮误入高速，接近时突然不打灯向左并线
*/
const etrikeSwerveScenario = {
	id: "etrikeSwerve",
	cooldown: 11,
	canTrigger(ctx, targetId) {
		const lane = currentLane(ctx);
		const target = targetFor(ctx, this.id, targetId);
		if (!target || lane === null) return null;
		const goalLane = lane;
		return encounter(ctx, this.id, target, {
			control: (t) => t < 3.4 ? [{
				id: target.id,
				targetLane: goalLane,
				lateralSpeed: 2.7,
				approachSpeed: 9.5,
				hazardLights: true,
				rogue: true,
				wobbleAmp: .32,
				wobbleFreq: 2.2
			}] : [],
			safe: (q, t, c) => !c || !!c.smashed || c.s < q.playerS - 5 || t > 1.2 && Math.abs(c.x - q.playerPose.position.x) > 2.6
		});
	}
};
/**
* N：外卖电动二轮误入高速，在车道线上大幅蛇形穿行
*/
const ebikeWeaveScenario = {
	id: "ebikeWeave",
	cooldown: 11,
	canTrigger(ctx, targetId) {
		const lane = currentLane(ctx);
		const target = targetFor(ctx, this.id, targetId);
		if (!target || lane === null) return null;
		const baseX = getForwardLaneCenterX(lane);
		return encounter(ctx, this.id, target, {
			control: (t) => t < 3.8 ? [{
				id: target.id,
				targetLane: lane,
				targetX: baseX,
				lateralSpeed: 4.2,
				approachSpeed: 12,
				rogue: true,
				wobbleAmp: 1.5,
				wobbleFreq: 3.1
			}] : [],
			safe: (q, t, c) => !c || !!c.smashed || c.s < q.playerS - 4 || t > 1.2 && Math.abs(c.x - q.playerPose.position.x) > 2.5
		});
	}
};
/**
* O：逆行车辆在正向车道开双闪远光迎面驶来，接近时犹豫轻微横移
*/
const wrongWayScenario = {
	id: "wrongWay",
	cooldown: 16,
	canTrigger(ctx, targetId) {
		const lane = currentLane(ctx);
		const target = targetFor(ctx, this.id, targetId);
		if (!target || lane === null) return null;
		const baseX = getForwardLaneCenterX(lane);
		const hesitateDir = lane === 0 ? 1 : -1;
		return encounter(ctx, this.id, target, {
			control: (t) => t < 5.5 ? [{
				id: target.id,
				targetLane: lane,
				targetX: t > 1.3 ? baseX + hesitateDir * .65 : baseX,
				lateralSpeed: 1.9,
				approachSpeed: 22,
				wrongWay: true,
				hazardLights: true,
				rogue: true
			}] : [],
			safe: (q, t, c) => !c || !!c.smashed || c.s < q.playerS - 8 || t > 1.4 && Math.abs(c.x - q.playerPose.position.x) > 2.9
		});
	}
};
/**
* P：错过出口的车辆在行车道打双闪、亮倒车灯高速倒车
*/
const reversingCarScenario = {
	id: "reversingCar",
	cooldown: 14,
	canTrigger(ctx, targetId) {
		const lane = currentLane(ctx);
		const target = targetFor(ctx, this.id, targetId);
		if (!target || lane === null) return null;
		return encounter(ctx, this.id, target, {
			control: (t) => t < 4.5 ? [{
				id: target.id,
				targetLane: lane,
				approachSpeed: 7.5,
				reversing: true,
				hazardLights: true,
				rogue: true
			}] : [],
			safe: (q, t, c) => !c || !!c.smashed || c.s < q.playerS - 7 || t > 1.2 && Math.abs(c.x - q.playerPose.position.x) > 2.7
		});
	}
};
// src/core/scoring/ArcadeRewards.ts
function speedBandFor(speedKmh) {
	if (speedKmh >= 240) return {
		band: 4,
		mult: 2.5,
		ratePerSec: 115
	};
	if (speedKmh >= 200) return {
		band: 3,
		mult: 2,
		ratePerSec: 65
	};
	if (speedKmh >= 160) return {
		band: 2,
		mult: 1.5,
		ratePerSec: 36
	};
	if (speedKmh >= 120) return {
		band: 1,
		mult: 1.2,
		ratePerSec: 16
	};
	return {
		band: 0,
		mult: 1,
		ratePerSec: 0
	};
}
/**
* 判官积分与连击
* - 高速巡航/疾驰持续累计奖励分并抬升速度带倍率（最高 2.5×）
* - 高速近距离擦肩超车触发“擦肩超车”连击
* - 撞飞乱入高速的电动三轮、外卖二轮、农机、逆行/倒车/加塞车辆获得“违规清理”高额正向奖励
*/
var ArcadeRewards = class {
	funScoreFloat = 0;
	combo = 1;
	maxCombo = 1;
	comboTimer = 0;
	speedBand = 0;
	speedMult = 1;
	topSpeedKmh = 0;
	highSpeedSec = 0;
	nearMissCount = 0;
	rogueClearedCount = 0;
	validHitCount = 0;
	captureCount = 0;
	popupSeq = 0;
	popup = null;
	nearMissed = /* @__PURE__ */ new Map();
	lastMilestoneBand = 0;
	reset() {
		this.funScoreFloat = 0;
		this.combo = 1;
		this.maxCombo = 1;
		this.comboTimer = 0;
		this.speedBand = 0;
		this.speedMult = 1;
		this.topSpeedKmh = 0;
		this.highSpeedSec = 0;
		this.nearMissCount = 0;
		this.rogueClearedCount = 0;
		this.validHitCount = 0;
		this.captureCount = 0;
		this.popup = null;
		this.nearMissed.clear();
		this.lastMilestoneBand = 0;
	}
	/** 每固定步推进高速计分、极速统计与擦肩超车判定 */
	step(h, simTime, speedKmh, playerS, prevPlayerS, playerX, traffic, arcade) {
		if (speedKmh > this.topSpeedKmh) this.topSpeedKmh = speedKmh;
		if (speedKmh >= 240) this.highSpeedSec += h;
		const { band, mult, ratePerSec } = speedBandFor(speedKmh);
		this.speedBand = band;
		this.speedMult = mult;
		if (!arcade) return;
		if (ratePerSec > 0) this.funScoreFloat += ratePerSec * mult * h;
		if (band >= 3 && band > this.lastMilestoneBand) {
			this.lastMilestoneBand = band;
			this.triggerPopup(band === 4 ? "bonusMaxSpeed" : "bonusHighSpeed", band === 4 ? 150 : 80, simTime, "speed", false);
		} else if (band <= 1) this.lastMilestoneBand = 0;
		if (this.comboTimer > 0) {
			const decay = speedKmh >= 190 ? h * .35 : h;
			this.comboTimer = Math.max(0, this.comboTimer - decay);
			if (this.comboTimer === 0) this.combo = 1;
		}
		if (speedKmh >= 110) {
			for (const car of traffic) {
				if (car.smashed || car.direction < 0) continue;
				const halfL = vehicleLength(car) * .5 + 2.2;
				const halfW = vehicleWidth(car) * .5 + .92;
				const dx = Math.abs(car.x - playerX);
				const crossed = prevPlayerS < car.s + halfL * .3 && playerS >= car.s - halfL * .3;
				const closeBand = dx > halfW - .08 && dx < halfW + 1.55;
				if (crossed && closeBand) {
					if (simTime - (this.nearMissed.get(car.id) ?? -99) > 2.5) {
						this.nearMissed.set(car.id, simTime);
						this.nearMissCount++;
						this.triggerPopup("bonusNearMiss", 90, simTime, "nearMiss", true);
					}
				}
			}
			if (this.nearMissed.size > 48) this.nearMissed.clear();
		}
	}
	/** 撞飞不守规矩 / 乱入高速目标的正向奖励 */
	onRogueSmash(car, simTime, collision = true, frog = false) {
		this.validHitCount++;
		if (car.smashed) this.rogueClearedCount++;
		const reward = enforcementReward(car, collision, frog);
		return this.triggerPopup(reward.key, reward.points, simTime, "smash", true);
	}
	onTargetHit(simTime) {
		this.validHitCount++;
		return this.triggerPopup("bonusTargetHit", 60, simTime, "smash", true);
	}
	onCapture(simTime, bounty, damage, elapsed) {
		this.captureCount++;
		return this.triggerPopup("bonusCapture", captureReward(bounty, damage, elapsed), simTime, "smash", false);
	}
	/** 撞碎掉落木箱的正向奖励 */
	onDebrisSmash(simTime) {
		this.rogueClearedCount++;
		return this.triggerPopup("bonusDebris", 220, simTime, "smash", true);
	}
	/** 成功避险奖励 */
	onAvoided(simTime) {
		return this.triggerPopup("bonusAvoided", 200, simTime, "evade", true);
	}
	/** 撞到守规矩普通车时中断连击 */
	onNormalCollision() {
		this.combo = 1;
		this.comboTimer = 0;
	}
	triggerPopup(key, basePoints, simTime, tone, incCombo) {
		if (incCombo) {
			this.combo = Math.min(5, this.comboTimer > 0 ? this.combo + 1 : 1);
			this.maxCombo = Math.max(this.maxCombo, this.combo);
			this.comboTimer = 4.8;
		}
		const mult = this.speedMult;
		const points = Math.round(basePoints * mult * this.combo);
		this.funScoreFloat += points;
		const event = {
			id: ++this.popupSeq,
			key,
			points,
			combo: this.combo,
			mult,
			at: simTime,
			tone
		};
		this.popup = event;
		return event;
	}
	snapshot() {
		return {
			funScore: Math.round(this.funScoreFloat),
			combo: this.combo,
			maxCombo: this.maxCombo,
			comboTimer: this.comboTimer,
			speedBand: this.speedBand,
			speedMult: this.speedMult,
			topSpeedKmh: Math.round(this.topSpeedKmh),
			highSpeedSec: Number(this.highSpeedSec.toFixed(1)),
			nearMissCount: this.nearMissCount,
			rogueClearedCount: this.rogueClearedCount,
			validHitCount: this.validHitCount,
			captureCount: this.captureCount,
			popup: this.popup
		};
	}
	/** 重试沿用未取整的积分和计时，避免快照切断连击，或让刚刚擦肩的车辆重复计分。 */
	save() {
		return {
			...this.snapshot(),
			funScore: this.funScoreFloat,
			topSpeedKmh: this.topSpeedKmh,
			highSpeedSec: this.highSpeedSec,
			nearMissed: [...this.nearMissed],
			lastMilestoneBand: this.lastMilestoneBand,
			popupSeq: this.popupSeq
		};
	}
	restore(s) {
		this.funScoreFloat = s.funScore;
		this.combo = s.combo;
		this.maxCombo = s.maxCombo;
		this.comboTimer = s.comboTimer;
		this.speedBand = s.speedBand;
		this.speedMult = s.speedMult;
		this.topSpeedKmh = s.topSpeedKmh;
		this.highSpeedSec = s.highSpeedSec;
		this.nearMissCount = s.nearMissCount;
		this.rogueClearedCount = s.rogueClearedCount;
		this.validHitCount = s.validHitCount ?? 0;
		this.captureCount = s.captureCount ?? 0;
		this.popup = s.popup;
		this.popupSeq = s.popupSeq;
		this.lastMilestoneBand = s.lastMilestoneBand;
		this.nearMissed.clear();
		for (const [id, at] of s.nearMissed) this.nearMissed.set(id, at);
	}
};
// src/core/scoring/DrivingHighlights.ts
function emptyHighlights() {
	return {
		travelledMeters: 0,
		reverseMeters: 0,
		reverseWrongWayMeters: 0,
		longestWrongWay: 0,
		returnedToLane: false,
		reversing: false,
		brakeFailed: false,
		metersWithoutBrakes: 0,
		swaySeconds: 0,
		recovery: "none",
		peakKmh: 0
	};
}
function recordHighlights(stats, spec, prev, pose, dt, wrongWayMeters, collided) {
	stats.peakKmh = Math.max(stats.peakKmh, Math.round(pose.speedKmh));
	stats.longestWrongWay = Math.max(stats.longestWrongWay, wrongWayMeters);
	stats.returnedToLane = stats.longestWrongWay > 0 && wrongWayMeters === 0;
	stats.reversing = !!pose.reversing;
	const deltaZ = pose.position.z - prev.position.z;
	const meters = Math.hypot(pose.position.x - prev.position.x, deltaZ);
	stats.travelledMeters += meters;
	if (!wrongWayMeters) stats.reverseWrongWayMeters = 0;
	if (pose.reversing && pose.forwardSpeedMs < 0) {
		stats.reverseMeters += meters;
		stats.reverseWrongWayMeters += Math.max(0, deltaZ);
	}
	if (pose.brakeFailed) {
		stats.brakeFailed = true;
		stats.metersWithoutBrakes += meters;
	}
	if (spec.swayAboveKmh && pose.speedKmh > spec.swayAboveKmh + 1e-4) stats.swaySeconds += dt;
	const { x, y } = pose.rotation;
	const heading = 1 - 2 * (x * x + y * y);
	if (stats.recovery === "none" && collided && heading < .24) stats.recovery = "sideways";
	if (stats.recovery === "sideways" && pose.reversing && pose.forwardSpeedMs < -.7) stats.recovery = "backingOut";
	if (stats.recovery === "backingOut" && heading > .8 && !pose.reversing && -pose.linearVelocity.z > 4) stats.recovery = "recovered";
}
// src/core/scoring/grades.ts
/**
* 按显示整数分判定字母等级（对应 plan.md §6.2 & T11）：
* 95–100 S · 85–94 A · 70–84 B · 55–69 C · 0–54 D
*/
function scoreToGrade(score) {
	const s = Math.round(score);
	if (s >= 95) return "S";
	if (s >= 85) return "A";
	if (s >= 70) return "B";
	if (s >= 55) return "C";
	return "D";
}
// src/core/scoring/ScoringEngine.ts
const clamp$1 = (v, min, max) => Math.max(min, Math.min(max, v));
const round1 = (v) => Math.round(v * 10) / 10;
function scoreIncidentReaction(inc) {
	const base = inc.firstVisible ?? inc.start;
	if (inc.firstInput === null) {
		if (inc.outcome === "avoided") return 7;
		if (inc.outcome === "interrupted") return 5;
		return 0;
	}
	const rt = Math.max(0, inc.firstInput - base);
	return clamp$1(10 - Math.max(0, rt - .5) * 3, 0, 10);
}
function scoreIncidentManeuver(inc) {
	if (inc.outcome === "avoided") return 10;
	if (inc.outcome === "interrupted") return 6;
	return clamp$1(6 - inc.damageDelta * .1, 0, 10);
}
/** 判官积分受出口与终局类型影响，百分制评级只看执法、车况和战果。 */
function judgeResult(input, stats, damagePct) {
	const exiting = input.reason === "exit";
	const stageReached = input.stageReached ?? stageAt(exiting ? (rampAt(input.distanceMeters) ?? input.distanceMeters) - 1 : input.distanceMeters);
	const exitedAt = exiting ? [
		10,
		20,
		30
	][stageReached - 1] ?? null : null;
	const stageMultiplier = input.reason === "severe" || input.reason === "scrap" ? .5 : stageReached === 4 ? 2.5 : exiting ? 1 + (stageReached - 1) * .5 : 1;
	const judgeScore = Math.max(0, Math.round(stats.funScore * stageMultiplier));
	const captureCount = stats.captureCount ?? 0;
	const validHitCount = stats.validHitCount ?? 0;
	const judgeComponents = {
		strikes: round1(Math.min(40, 5 * validHitCount / stageReached)),
		condition: round1(30 * (1 - damagePct / 100)),
		achievements: round1(Math.min(30, 5 * (stats.rogueClearedCount + 3 * captureCount) / stageReached))
	};
	return {
		stageReached,
		exitedAt,
		stageMultiplier,
		judgeScore,
		judgeComponents,
		score: Math.round(judgeComponents.strikes + judgeComponents.condition + judgeComponents.achievements),
		captureCount,
		validHitCount
	};
}
/** 两种口径共享驾驶明细，追击的命中时刻不参与避险反应时间计算。 */
function scoreSession(input) {
	const massKg = input.massKg ?? 1200;
	const incidents = input.incidents.map((inc) => ({ ...inc }));
	const lastIncident = incidents.length ? incidents[incidents.length - 1] : null;
	const hazards = incidents.filter((inc) => inc.type !== "pursuit");
	const avoidedCount = hazards.filter((inc) => inc.outcome === "avoided").length;
	const damagePct = clamp$1(input.damagePct, 0, 100);
	const hasArcadeProgress = input.gameMode === "arcade" && (input.distanceMeters >= 150 || (input.arcadeStats?.funScore ?? 0) !== 0);
	const scored = incidents.length > 0 || input.reason !== "normal" || hasArcadeProgress;
	const collision = {
		collisionCount: input.impacts.length,
		lastImpact: input.impacts.at(-1)?.kind ?? null
	};
	const driving = input.highlights ? {
		vehicle: input.vehicle,
		highlights: { ...input.highlights }
	} : {};
	const travel = input.highlights?.travelledMeters ?? input.distanceMeters;
	const avgSpeedKmh = input.durationSec && input.durationSec > .5 ? Math.round(travel / input.durationSec * 3.6) : void 0;
	const arcadeExtra = input.arcadeStats ? {
		gameMode: input.gameMode,
		funScore: input.arcadeStats.funScore,
		topSpeedKmh: input.arcadeStats.topSpeedKmh,
		...avgSpeedKmh !== void 0 ? { avgSpeedKmh } : {},
		highSpeedSec: input.arcadeStats.highSpeedSec,
		maxCombo: input.arcadeStats.maxCombo,
		nearMissCount: input.arcadeStats.nearMissCount,
		rogueClearedCount: input.arcadeStats.rogueClearedCount
	} : {
		...input.gameMode ? { gameMode: input.gameMode } : {},
		...avgSpeedKmh !== void 0 ? { avgSpeedKmh } : {}
	};
	if (!scored) return {
		...driving,
		distanceMeters: input.distanceMeters,
		damage: { ...input.damage },
		damagePct,
		incident: null,
		incidents,
		score: null,
		grade: null,
		components: [],
		deductions: [],
		reason: input.reason,
		severeImpact: false,
		...collision,
		avoidedCount: 0,
		replayAvailable: input.replayAvailable,
		...arcadeExtra
	};
	const car = clamp$1(40 * (1 - damagePct / 100), 0, 40);
	const cabinPenalty = input.impacts.reduce((sum, imp) => sum + imp.peakImpulse / massKg * imp.cabinFactor * 2, 0);
	const occupant = clamp$1(25 - cabinPenalty, 0, 25);
	const othersPenalty = input.impacts.filter((imp) => imp.kind === "traffic").reduce((sum, imp) => sum + 3 + imp.peakImpulse / massKg * 1.2, 0);
	const others = clamp$1(15 - othersPenalty, 0, 15);
	for (const incident of hazards) {
		incident.reactionPoints = round1(scoreIncidentReaction(incident));
		incident.maneuverPoints = round1(scoreIncidentManeuver(incident));
	}
	const reaction = hazards.length ? hazards.reduce((sum, inc) => sum + inc.reactionPoints, 0) / hazards.length : input.risk ? scoreIncidentReaction({
		...input.risk,
		start: input.risk.firstVisible,
		outcome: "collision"
	}) : 0;
	const maneuver = hazards.length ? hazards.reduce((sum, inc) => sum + inc.maneuverPoints, 0) / hazards.length : clamp$1(6 - damagePct * .1, 0, 10);
	const components = [
		car,
		occupant,
		others,
		reaction,
		maneuver
	].map(round1);
	const judge = input.gameMode === "arcade" && input.arcadeStats ? judgeResult(input, input.arcadeStats, damagePct) : void 0;
	const rawSum = round1(components.reduce((sum, value) => sum + value, 0));
	const total = judge?.score ?? clamp$1(Math.round(rawSum), 0, 100);
	const grade = scoreToGrade(total);
	const deductions = [];
	if (car < 40) deductions.push({
		key: "deductCarDamage",
		value: round1(40 - car)
	});
	if (occupant < 25) deductions.push({
		key: "deductCabinImpact",
		value: round1(25 - occupant)
	});
	if (others < 15) deductions.push({
		key: "deductOtherTraffic",
		value: round1(15 - others)
	});
	if (reaction < 10) deductions.push({
		key: "deductSlowReaction",
		value: round1(10 - reaction)
	});
	if (maneuver < 10) deductions.push({
		key: "deductManeuver",
		value: round1(10 - maneuver)
	});
	return {
		...driving,
		distanceMeters: input.distanceMeters,
		damage: { ...input.damage },
		damagePct,
		incident: lastIncident,
		incidents,
		...judge,
		score: total,
		grade,
		components,
		deductions,
		reason: input.reason,
		severeImpact: input.reason === "severe" || input.reason === "scrap" && input.impacts.length > 0 || input.reason !== "exit" && input.impacts.some((i) => i.peakImpulse / massKg >= 12),
		...collision,
		risk: input.risk,
		avoidedCount,
		replayAvailable: input.replayAvailable,
		...arcadeExtra
	};
}
// src/core/SimClock.ts
/**
* 固定步长模拟时钟（对应 doc/architecture.md §3.1）
* 物理永远按 1/60s 推进，与屏幕帧率解耦；慢动作只改 timeScale，暂停时 timeScale = 0。
*/
var SimClock = class {
	realTime = 0;
	simTime = 0;
	timeScale = 1;
	step = 1 / 60;
	accumulator = 0;
	maxFrameDt = .1;
	maxSubSteps = 5;
	advance(realDt, stepFn) {
		const safeDt = Math.max(0, realDt);
		this.realTime += safeDt;
		if (this.timeScale <= 0) return this.accumulator / this.step;
		this.accumulator += Math.min(safeDt, this.maxFrameDt) * this.timeScale;
		let subSteps = 0;
		const epsilon = 1e-9;
		while (this.timeScale > 0 && this.accumulator + epsilon >= this.step && subSteps < this.maxSubSteps) {
			stepFn(this.step);
			this.accumulator = Math.max(0, this.accumulator - this.step);
			this.simTime += this.step;
			subSteps++;
		}
		if (subSteps === this.maxSubSteps && this.accumulator > this.step) this.accumulator = this.step * .5;
		return Math.min(1, this.accumulator / this.step);
	}
	reset() {
		this.realTime = 0;
		this.simTime = 0;
		this.accumulator = 0;
		this.timeScale = 1;
	}
};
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
function isPlayerVehicle(value) {
	return typeof value === "string" && Object.hasOwn(PLAYER_VEHICLES, value);
}
const WRONG_WAY_LIMIT_METERS = 2e3;
// src/core/Simulation.ts
/**
* 纯 TypeScript 模拟内核（不引用 three.js 或 xviewer.js）
* 仅负责编排固定步长主循环、浮动原点平移与子模块协作；
* 车流、险情调度、碰撞合并、车损、评分与回放录制分别由各自子模块承担。
*/
var Simulation = class Simulation {
	clock = new SimClock();
	vehicleSpec;
	get spec() {
		return this.vehicleSpec;
	}
	physics;
	traffic = new TrafficSystem();
	rng;
	impacts = new ImpactAggregator(.3);
	damageModel = new DamageModel();
	endResolver = new EndConditionResolver();
	arcadeRewards = new ArcadeRewards();
	combat = new CombatSystem(this.traffic, this.arcadeRewards);
	pursuits = [];
	pursuitPractice = false;
	rampMeters = 0;
	scheduler;
	recorder = new Recorder({
		sampleRateHz: 30,
		ringDurationSec: 30,
		clipMaxDurationSec: 45,
		maxActors: 44,
		preRollSec: 5,
		postRollSec: 3
	});
	mode;
	currentSeed;
	demo = false;
	practice = false;
	practiceTrigger = null;
	completedBefore = 0;
	avoidedCount = 0;
	cargo = null;
	cargoBreakTime = 1e400;
	roadHazards = [];
	hazardSeq = 0;
	input = {
		throttle: 0,
		brake: 0,
		steer: 0
	};
	distanceMeters = 0;
	wrongWayMeters = 0;
	flippedSec = 0;
	highlights = emptyHighlights();
	originOffsetZ = 0;
	prevPose;
	currentPose;
	alpha = 1;
	lastSnapshotId = null;
	result = null;
	replaySample = null;
	slowRemaining = 0;
	slowFloor = .35;
	smashSeq = 0;
	lastSmash = null;
	lastExplosion = null;
	police = new PoliceEnforcement();
	slowMode = "manual";
	constructor(physics, spec = DEFAULT_SEDAN_SPEC, options) {
		this.physics = physics;
		this.vehicleSpec = spec;
		this.mode = options?.mode ?? "classic";
		this.impacts.setWindow(this.mode === "arcade" ? 1.2 : .3);
		this.currentSeed = (options?.seed ?? 1) >>> 0;
		this.rng = new SeededRandom(this.currentSeed);
		this.scheduler = this.createScheduler(options?.forcedScenario ?? null, options?.forcedMultiHazard ?? false);
		const emptyPose = this.physics.getVehiclePose();
		this.prevPose = emptyPose;
		this.currentPose = emptyPose;
	}
	createScheduler(forcedScenario, forcedMultiHazard = false) {
		const allDefs = [
			cutInScenario,
			fallingCargoScenario,
			suddenBrakeScenario,
			etrikeSwerveScenario,
			ebikeWeaveScenario,
			wrongWayScenario,
			reversingCarScenario,
			nailBlowoutScenario,
			slowBlockadeScenario,
			tunnelAccidentScenario,
			rearTruckScenario,
			slipperySkidScenario
		];
		return new ScenarioScheduler(this.mode === "arcade" ? allDefs : [
			cutInScenario,
			fallingCargoScenario,
			suddenBrakeScenario
		], {
			firstDelaySec: 8,
			forcedScenario,
			forcedMultiHazard,
			allDefs,
			enableMultiHazard: this.mode === "arcade",
			multiHazardChance: .18,
			multiHazardMinCompleted: 2,
			unlockAfterFirst: this.mode === "arcade" ? [
				"wrongWay",
				"reversingCar",
				"slowBlockade",
				"rearTruck",
				"tunnelAccident",
				"nailBlowout",
				"slipperySkid"
			] : []
		});
	}
	get gameMode() {
		return this.mode;
	}
	setGameMode(mode) {
		if (this.mode === mode) return;
		const forced = this.scheduler.forcedScenario;
		const multi = this.scheduler.forcedMultiHazard;
		this.mode = mode;
		this.impacts.setWindow(mode === "arcade" ? 1.2 : .3);
		this.scheduler = this.createScheduler(forced, multi);
	}
	setForcedMultiHazard(enabled) {
		this.scheduler.forcedMultiHazard = enabled;
	}
	get seed() {
		return this.currentSeed;
	}
	get frameRing() {
		return this.recorder.frameRing;
	}
	get snapshots() {
		return this.recorder.snapshots;
	}
	get damagePct() {
		return this.damageModel.total;
	}
	setForcedScenario(scenario) {
		this.scheduler.forcedScenario = scenario;
	}
	setSeed(seed) {
		this.currentSeed = seed >>> 0;
	}
	async init(initialSpeedKmh = 80) {
		await this.physics.init();
		this.physics.createRoadGround(TOTAL_ROAD_WIDTH + 30, 5e3);
		this.resetDrive(initialSpeedKmh);
	}
	/** 按指定初速重置玩家小轿车到中车道（默认 80 km/h 一键接管，也支持 0 km/h 静止起步验证） */
	resetDrive(initialSpeedKmh = 80, seed, spec = this.spec) {
		this.vehicleSpec = spec;
		if (seed !== void 0) this.currentSeed = seed >>> 0;
		this.rng.setState(this.currentSeed);
		this.demo = false;
		this.practice = false;
		this.practiceTrigger = null;
		this.completedBefore = 0;
		this.avoidedCount = 0;
		this.cargo = null;
		this.cargoBreakTime = 1e400;
		this.roadHazards.length = 0;
		this.hazardSeq = 0;
		this.damageModel.reset();
		this.impacts.reset();
		this.endResolver.reset();
		this.arcadeRewards.reset();
		this.combat.reset(this.currentSeed);
		this.pursuits.length = 0;
		this.pursuitPractice = false;
		this.rampMeters = 0;
		this.scheduler.reset();
		this.recorder.reset();
		this.result = null;
		this.replaySample = null;
		this.slowRemaining = 0;
		this.lastSmash = null;
		this.lastExplosion = null;
		this.police.reset();
		this.input = {
			throttle: 0,
			brake: 0,
			steer: 0
		};
		this.traffic.reset(this.rng, this.mode === "arcade");
		this.lastSnapshotId = null;
		this.clock.reset();
		this.distanceMeters = 0;
		this.wrongWayMeters = 0;
		this.flippedSec = 0;
		this.highlights = emptyHighlights();
		this.originOffsetZ = 0;
		const startX = getForwardLaneCenterX(1);
		this.physics.spawnPlayerVehicle(this.spec, {
			x: startX,
			y: 0,
			z: 0
		}, initialSpeedKmh);
		this.currentPose = this.physics.getVehiclePose();
		this.prevPose = this.currentPose;
		this.alpha = 1;
	}
	startDemo(seed, spec = this.spec) {
		this.resetDrive(80, seed, spec);
		this.demo = true;
	}
	takeOver() {
		if (!this.demo) return;
		this.demo = false;
		this.clock.reset();
		this.damageModel.reset();
		this.impacts.reset();
		this.endResolver.reset();
		this.arcadeRewards.reset();
		this.combat.reset(this.currentSeed);
		this.pursuits.length = 0;
		this.pursuitPractice = false;
		this.rampMeters = 0;
		this.scheduler.reset();
		this.recorder.reset();
		this.roadHazards.length = 0;
		this.distanceMeters = 0;
		this.wrongWayMeters = 0;
		this.flippedSec = 0;
		this.highlights = emptyHighlights();
		this.lastSnapshotId = null;
		this.lastSmash = null;
		this.lastExplosion = null;
		this.police.reset();
		this.input = {
			throttle: 0,
			brake: 0,
			steer: 0
		};
		this.prevPose = this.currentPose;
		this.alpha = 1;
	}
	useItem() {
		if (this.mode === "arcade" && !this.demo && !this.result && !this.replaySample) this.combat.use();
	}
	cycleItem(slot) {
		if (this.mode === "arcade" && !this.demo && !this.result && !this.replaySample) this.combat.cycle(slot);
	}
	setInput(input) {
		if (!this.demo) this.input = input;
	}
	/** 推进一帧真实时间，返回只读状态供渲染层插值 */
	update(realDt) {
		if (this.result || this.replaySample) return this.getReadonlyState();
		if (this.clock.timeScale > 0 && this.slowRemaining > 0) {
			this.slowRemaining = Math.max(0, this.slowRemaining - realDt);
			this.clock.timeScale = 1 - (1 - this.slowFloor) * Math.min(1, this.slowRemaining / .55);
		}
		this.alpha = this.clock.advance(realDt, (h) => this.fixedStep(h));
		return this.getReadonlyState();
	}
	buildWorldQuery(pose) {
		return {
			simTime: this.clock.simTime,
			playerS: this.originOffsetZ - pose.position.z,
			playerPose: pose,
			input: this.input,
			traffic: this.combat.state.pursuit?.end === null ? this.traffic.cars.filter((c) => !c.bounty) : this.traffic.cars,
			cargo: this.cargo,
			roadHazards: this.roadHazards,
			damagePct: this.damageModel.total,
			rng: this.rng,
			mode: this.mode,
			activeIncidents: this.scheduler.activeIncidents
		};
	}
	beginIncident(incident, instance) {
		if (incident.type === "fallingCargo") {
			const truck = this.traffic.cars.find((c) => c.id === incident.targetId);
			this.physics.dropCargo(truck, this.originOffsetZ);
			this.cargoBreakTime = 1e400;
			truck.loaded = false;
			this.cargo = this.physics.readCargo(this.originOffsetZ);
		}
		if (instance?.initialHazard) {
			const hz = {
				...instance.initialHazard,
				id: ++this.hazardSeq
			};
			this.roadHazards.push(hz);
			incident.hazardId = hz.id;
		}
		if (this.slowMode === "auto") this.activateSlowmo();
	}
	combatContext(pose) {
		return {
			time: this.clock.simTime,
			distance: this.distanceMeters,
			s: this.originOffsetZ - pose.position.z,
			x: pose.position.x,
			speed: pose.forwardSpeedMs,
			damage: this.damageModel.total,
			incidents: this.scheduler.activeIncidents
		};
	}
	registerPursuit(p) {
		this.pursuits.push({
			id: p.id,
			type: "pursuit",
			targetId: p.targetId,
			bounty: p.bounty === 4e3 ? 2 : 1,
			start: p.start,
			firstVisible: p.start,
			firstInput: null,
			contact: null,
			end: null,
			outcome: "active",
			damageAtStart: this.damagePct,
			damageDelta: 0,
			speedKmh: this.currentPose.speedKmh
		});
		this.recorder.onIncidentStart(p.start);
	}
	updatePursuit() {
		const p = this.combat.state.pursuit;
		const event = this.pursuits.at(-1);
		if (!p || !event || event.id !== p.id || event.end !== null) return false;
		event.firstInput = p.firstHit;
		event.damageDelta = this.damagePct - event.damageAtStart;
		if (p.end === null) return false;
		event.end = p.end;
		event.pursuitOutcome = p.status === "capture" ? "capture" : "escaped";
		event.outcome = p.status === "capture" ? "avoided" : "interrupted";
		if (!this.scheduler.active) this.recorder.onIncidentEnd(p.end);
		return true;
	}
	get history() {
		return this.pursuits.length ? [...this.scheduler.history, ...this.pursuits].sort((a, b) => a.start - b.start) : this.scheduler.history;
	}
	fixedStep(h) {
		if (this.result) return;
		this.prevPose = this.currentPose;
		const playerS = this.originOffsetZ - this.prevPose.position.z;
		if (this.practiceTrigger) {
			this.beginIncident(this.practiceTrigger.incident, this.practiceTrigger);
			this.practiceTrigger = null;
		}
		const isArcade = this.mode === "arcade";
		const judging = isArcade && !this.demo;
		this.scheduler.stageDistance = judging ? this.distanceMeters : 0;
		if (!this.demo) {
			const difficulty = difficultyAt(this.completedBefore + this.scheduler.completedCount, this.scheduler.stageDistance);
			const targetCount = isArcade ? difficulty.cars + 3 : difficulty.cars;
			this.traffic.growTo(targetCount, playerS, this.rng, isArcade, biomeAt(playerS));
		}
		const announced = judging && !this.practice ? this.combat.announce(this.distanceMeters, playerS, this.clock.simTime, this.damagePct, this.scheduler.activeIncidents) : null;
		if (announced) {
			this.registerPursuit(announced);
			this.captureIncidentSnapshot(announced.id);
		}
		const hadActiveBefore = this.scheduler.activeIncidents.length > 0 || this.combat.state.pursuit?.end === null;
		const overrides = this.demo ? void 0 : this.scheduler.beforeStep(this.buildWorldQuery(this.prevPose), (incidentId) => {
			this.captureIncidentSnapshot(incidentId);
			if (!hadActiveBefore) this.recorder.onIncidentStart(this.clock.simTime);
		}, (incident, instance) => this.beginIncident(incident, instance));
		this.traffic.step(h, {
			s: playerS,
			x: this.prevPose.position.x,
			speed: -this.prevPose.linearVelocity.z
		}, judging ? this.combat.beforeStep(h, this.combatContext(this.prevPose), overrides) : overrides, this.cargo);
		this.physics.syncExitRamp?.(judging ? this.distanceMeters : null, this.prevPose.position.z);
		this.physics.syncTraffic(this.traffic.cars, this.originOffsetZ, playerS, isArcade);
		const activeInput = this.police.status === "arrested" ? {
			throttle: 0,
			brake: this.spec.fragileBrakes ? 0 : .75,
			steer: 0
		} : this.input;
		this.physics.setVehicleControls(activeInput, h);
		this.physics.step(h);
		const activeIncidents = this.scheduler.activeIncidents;
		const rearTruckId = activeIncidents.find((inc) => inc.type === "rearTruck")?.targetId;
		let exact = !!announced || activeIncidents.some((inc) => inc.start === this.clock.simTime);
		const steppedPose = this.physics.getVehiclePose();
		const steppedPlayerS = this.originOffsetZ - steppedPose.position.z;
		if (!this.demo && resolveRoadHazardStrikes(this.roadHazards, this.spec, playerS, steppedPose, steppedPlayerS, this.input, this.rng, this.physics)) exact = true;
		if (!this.demo && isArcade) {
			const smashOutcome = resolveArcadeRogueSmashes(this.traffic, this.damageModel, this.arcadeRewards, this.rng, this.spec, playerS, steppedPose, steppedPlayerS, rearTruckId, this.clock.simTime, this.smashSeq, this.lastSmash, this.lastExplosion);
			this.smashSeq = smashOutcome.smashSeq;
			this.lastSmash = smashOutcome.lastSmash;
			this.lastExplosion = smashOutcome.lastExplosion;
			exact ||= smashOutcome.exact;
		}
		if (!this.demo) {
			const contacts = this.physics.getImpacts();
			const updates = this.impacts.ingest(this.clock.simTime, contacts, this.originOffsetZ);
			exact ||= updates.length > 0;
			for (const upd of updates) {
				const side = upd.record.region;
				upd.record.position ??= {
					x: this.prevPose.position.x + (side === "left" ? -.9 : side === "right" ? .9 : 0),
					y: this.prevPose.position.y,
					s: playerS + (side === "front" ? 2.16 : side === "rear" ? -2.16 : 0)
				};
				if (upd.record.kind === "debris") {
					this.cargoBreakTime = upd.record.firstAt + (isArcade ? .05 : .18);
					if (isArcade) {
						if (upd.isNew) {
							this.damageModel.applyReducedScratch("front", 1.5);
							this.arcadeRewards.onDebrisSmash(this.clock.simTime);
							const boom = this.rng.next() < .35;
							const cue = {
								id: ++this.smashSeq,
								at: this.clock.simTime,
								x: upd.record.position.x,
								y: upd.record.position.y + .5,
								s: upd.record.position.s,
								explosive: boom,
								scale: 1.1
							};
							this.lastSmash = cue;
							if (boom) this.lastExplosion = cue;
						}
						continue;
					}
				}
				const damageOptions = isArcade ? upd.record.kind === "guardrail" ? {
					maxSingleDamage: 10,
					scale: .75
				} : {
					maxSingleDamage: 20,
					scale: 1.15
				} : void 0;
				const applied = this.damageModel.applyUpdate(upd, this.spec.massKg, damageOptions);
				const hitCar = upd.record.kind === "traffic" && upd.record.actorId !== void 0 ? this.traffic.cars.find((c) => c.id === upd.record.actorId) : void 0;
				if (isArcade && hitCar && upd.isNew) {
					if (hitCar.bounty) this.combat.ram(hitCar, upd.record.peakImpulse / this.spec.massKg);
					else if (!hitCar.rogue && !hitCar.smashed) this.arcadeRewards.onNormalCollision();
				}
				const isPatrol = hitCar?.kind === "police";
				const rearTruckImpact = !!hitCar && hitCar.id === rearTruckId && hitCar.prevS < playerS;
				if (rearTruckImpact && upd.isNew) {
					const offset = hitCar.x - this.prevPose.position.x;
					const roadCenter = (HIGHWAY_SPEC.medianWidth + TOTAL_ROAD_WIDTH) / 4;
					const direction = Math.abs(offset) > .12 ? offset > 0 ? 1 : -1 : this.prevPose.position.x < roadCenter ? -1 : 1;
					const closingSpeed = Math.max(0, hitCar.speed + this.prevPose.linearVelocity.z);
					this.physics.triggerRearImpact(direction, closingSpeed);
					hitCar.speed = Math.min(hitCar.speed, Math.max(8, -steppedPose.linearVelocity.z - 6));
				}
				if (isPatrol && upd.record.actorId !== void 0) {
					const reaction = this.traffic.reactToImpact(upd.record.actorId, Math.max(12, steppedPose.forwardSpeedMs), steppedPose.position.x, upd.record.peakImpulse / this.spec.massKg, upd.record.region);
					if (reaction === "launched") {
						const pos = upd.record.position;
						this.lastSmash = {
							id: ++this.smashSeq,
							at: this.clock.simTime,
							x: pos?.x ?? steppedPose.position.x,
							y: (pos?.y ?? .6) + .35,
							s: pos?.s ?? steppedPlayerS + 2,
							explosive: false,
							scale: 1.45
						};
						this.triggerPoliceArrest();
						exact = true;
					} else if (reaction === "deflected") {
						this.triggerPoliceWanted();
						exact = true;
					}
				}
				if (upd.isNew || applied.delta > 0) {
					this.scheduler.onImpact(this.clock.simTime, applied.delta);
					if (!isPatrol && !rearTruckImpact && !hitCar?.bounty && !hitCar?.smashed && isArcade && upd.record.kind === "traffic") {
						if (upd.record.actorId !== void 0 && (upd.isNew || applied.delta > 2)) {
							if (this.traffic.reactToImpact(upd.record.actorId, Math.max(12, steppedPose.forwardSpeedMs), steppedPose.position.x, upd.record.peakImpulse / this.spec.massKg, upd.record.region) === "launched") {
								const pos = upd.record.position;
								this.lastSmash = {
									id: ++this.smashSeq,
									at: this.clock.simTime,
									x: pos?.x ?? steppedPose.position.x,
									y: (pos?.y ?? .6) + .35,
									s: pos?.s ?? steppedPlayerS + 2,
									explosive: false,
									scale: 1.35
								};
							}
						}
					}
				}
				const arrestActive = this.police.isArrestActive;
				if (applied.severe) {
					if (!isArcade && !isPatrol && !arrestActive) this.endResolver.markSevere();
					for (const activeInc of this.scheduler.activeIncidents) activeInc.severe = true;
				}
				if (applied.totaled && !arrestActive) this.endResolver.markTotaled();
			}
		}
		if (this.demo) this.physics.cruise(80 / 3.6);
		let nextPose = this.demo ? this.physics.getVehiclePose() : steppedPose;
		const deltaZ = this.prevPose.position.z - nextPose.position.z;
		if (!this.demo) {
			if (deltaZ > 0) this.distanceMeters += deltaZ;
			if (isArcade) this.rampMeters = advanceRamp(this.rampMeters, this.distanceMeters, nextPose.position.x, deltaZ);
			if (deltaZ < -.001) this.wrongWayMeters -= deltaZ;
			else if (deltaZ > .005) this.wrongWayMeters = 0;
			recordHighlights(this.highlights, this.spec, this.prevPose, nextPose, h, this.wrongWayMeters, this.impacts.records.length > 0);
		}
		if (Math.abs(nextPose.position.z) >= HIGHWAY_SPEC.floatingOriginThreshold) {
			const shiftZ = -nextPose.position.z;
			this.physics.shiftOrigin(shiftZ);
			this.originOffsetZ += shiftZ;
			this.prevPose = {
				...this.prevPose,
				position: {
					x: this.prevPose.position.x,
					y: this.prevPose.position.y,
					z: this.prevPose.position.z + shiftZ
				}
			};
			nextPose = this.physics.getVehiclePose();
		}
		this.currentPose = nextPose;
		if (this.demo) return;
		if (isPoseFlipped(nextPose)) this.flippedSec += h;
		else this.flippedSec = 0;
		this.cargo = this.physics.readCargo(this.originOffsetZ);
		if (this.cargo && (this.cargo.s < playerS - 150 || this.cargo.y < -2 || this.clock.simTime >= this.cargoBreakTime)) {
			this.physics.removeCargo();
			this.cargo = null;
			exact = true;
		}
		const nextPlayerS = this.originOffsetZ - nextPose.position.z;
		let pursuitFinished = false;
		if (isArcade) {
			const fx = this.combat.afterStep(h, this.combatContext(nextPose));
			if (fx.nails) {
				const lane = [
					0,
					1,
					2
				].reduce((a, b) => Math.abs(fx.nails.x - getForwardLaneCenterX(a)) < Math.abs(fx.nails.x - getForwardLaneCenterX(b)) ? a : b);
				this.roadHazards.push({
					id: ++this.hazardSeq,
					kind: "nails",
					lane,
					...fx.nails,
					width: 2.5,
					length: 1.5,
					redLaneHint: true
				});
			}
			if (fx.playerHit) {
				const damage = this.damageModel.clone();
				damage.rear += Math.min(6, 100 - this.damagePct);
				this.damageModel.setDamage(damage);
				this.physics.triggerSkid("puddle", nextPose.position.x > getForwardLaneCenterX(1) ? -1 : 1, .65);
			}
			if (fx.policeHit) this.triggerPoliceWanted();
			if (fx.blast || fx.smash) {
				const x = fx.blast?.x ?? fx.smash.x;
				const s = fx.blast?.s ?? fx.smash.s;
				const explosive = fx.blast?.explosive ?? !!fx.smash?.exploded;
				const scale = fx.blast?.scale ?? (explosive ? 2.2 : 1.5);
				this.lastSmash = {
					id: ++this.smashSeq,
					at: this.clock.simTime,
					x,
					s,
					y: 1.1,
					explosive,
					scale
				};
				if (explosive) this.lastExplosion = this.lastSmash;
			}
			pursuitFinished = this.updatePursuit();
			exact ||= fx.changed || pursuitFinished;
		}
		this.arcadeRewards.step(h, this.clock.simTime, nextPose.speedKmh, nextPlayerS, playerS, nextPose.position.x, this.traffic.cars, isArcade && deltaZ > 0 && !nextPose.reversing);
		const endedIncidents = this.scheduler.afterStepAll(h, this.buildWorldQuery(nextPose));
		exact ||= endedIncidents.length > 0 || this.scheduler.activeIncidents.some((inc) => inc.firstInput === this.clock.simTime);
		if (endedIncidents.length > 0) {
			for (const endedIncident of endedIncidents) if (endedIncident.outcome === "avoided") {
				this.avoidedCount++;
				if (isArcade) {
					if (!this.traffic.cars.find((c) => c.id === endedIncident.targetId)?.smashed) this.arcadeRewards.onAvoided(this.clock.simTime);
				}
			}
			if (!this.scheduler.active && this.combat.state.pursuit?.end !== null) this.recorder.onIncidentEnd(this.clock.simTime);
		}
		if (this.roadHazards.length) {
			const activeHazardIds = new Set(this.scheduler.activeIncidents.map((i) => i.hazardId).filter(Boolean));
			for (let i = this.roadHazards.length - 1; i >= 0; i--) {
				const hz = this.roadHazards[i];
				if (!activeHazardIds.has(hz.id) && hz.s < nextPlayerS - 140) this.roadHazards.splice(i, 1);
			}
		}
		if (this.police.step(h)) exact = true;
		this.recorder.maybeSample(this.clock.simTime, this.originOffsetZ, this.distanceMeters, this.damageModel.damage, nextPose, this.traffic.cars, this.cargo, this.input, exact, this.wrongWayMeters, this.roadHazards, this.mode === "arcade" ? this.combat.state : void 0);
		const arrestDone = this.police.isArrestDone;
		const arrestPending = this.police.isArrestPending;
		const enforcement = arrestDone ? "policeCrash" : !arrestPending && this.wrongWayMeters >= 2e3 ? "arrested" : void 0;
		const endReason = arrestPending ? null : this.endResolver.resolve(this.damageModel.total, enforcement, this.rampMeters >= 80);
		if (endReason) this.endDrive(endReason);
		else if (!arrestPending && this.practice && (this.pursuitPractice ? pursuitFinished : endedIncidents.length > 0 && !this.scheduler.active)) this.endDrive();
	}
	triggerPoliceWanted() {
		this.police.triggerWanted();
	}
	triggerPoliceArrest() {
		this.police.triggerArrest();
	}
	setSlowMode(mode) {
		this.slowMode = mode;
		if (mode === "off") {
			this.slowRemaining = 0;
			if (this.clock.timeScale > 0) this.clock.timeScale = 1;
		}
	}
	activateSlowmo() {
		if (this.slowMode === "off" || this.result || this.demo) return;
		const speedKmh = this.currentPose.speedKmh;
		const highFactor = Math.max(0, Math.min(1, (speedKmh - 120) / 129));
		this.slowFloor = .35 - highFactor * .1;
		this.slowRemaining = 3;
		this.clock.timeScale = this.slowFloor;
	}
	resume() {
		this.clock.timeScale = 1 - (1 - this.slowFloor) * Math.min(1, this.slowRemaining / .55);
	}
	/**
	* 车辆一键复位：把被撞翻、侧倾或卡住的玩家车辆摆正到最空旷的正向车道，
	* 保留当前里程、车损和故障状态，避免翻车后无法继续游戏。
	*/
	recoverVehicle() {
		if (this.demo || this.result || this.replaySample || this.police.status === "arrested") return false;
		const pose = this.currentPose;
		const playerS = this.originOffsetZ - pose.position.z;
		const { x: safeX, s: safeS } = findSafeRecoverySpot(this.traffic.cars, this.cargo, this.spec, pose.position.x, playerS);
		this.physics.recoverVehicle({
			x: safeX,
			y: 0,
			z: this.originOffsetZ - safeS
		}, 0);
		this.flippedSec = 0;
		this.wrongWayMeters = 0;
		this.input = {
			throttle: 0,
			brake: 0,
			steer: 0
		};
		this.currentPose = this.physics.getVehiclePose();
		this.prevPose = this.currentPose;
		this.alpha = 1;
		this.recorder.maybeSample(this.clock.simTime, this.originOffsetZ, this.distanceMeters, this.damageModel.damage, this.currentPose, this.traffic.cars, this.cargo, this.input, true, this.wrongWayMeters, this.roadHazards, this.mode === "arcade" ? this.combat.state : void 0);
		return true;
	}
	endDrive(reason = "normal") {
		if (this.result) return this.result;
		const lockedReason = this.endResolver.lock(reason);
		const enforcement = lockedReason === "arrested" || lockedReason === "policeCrash";
		this.scheduler.interruptActive(this.clock.simTime);
		this.combat.finish(this.clock.simTime);
		this.updatePursuit();
		this.recorder.onSessionEnd(this.clock.simTime, this.originOffsetZ, this.distanceMeters, this.damageModel.damage, this.currentPose, this.traffic.cars, lockedReason !== "normal", this.cargo, this.input, this.wrongWayMeters, enforcement || lockedReason === "exit", this.roadHazards, this.mode === "arcade" ? this.combat.state : void 0);
		this.result = scoreSession({
			vehicle: this.spec.id,
			highlights: this.highlights,
			distanceMeters: this.distanceMeters,
			damage: this.damageModel.clone(),
			damagePct: this.damageModel.total,
			incidents: this.history,
			impacts: this.impacts.records,
			reason: lockedReason,
			massKg: this.spec.massKg,
			replayAvailable: this.recorder.hasReplay,
			gameMode: this.mode === "arcade" ? "arcade" : void 0,
			arcadeStats: this.mode === "arcade" ? this.arcadeRewards.snapshot() : void 0,
			durationSec: this.clock.simTime,
			risk: !this.history.length && lockedReason !== "exit" && lockedReason !== "normal" && lockedReason !== "arrested" ? traceRisk(this.frameRing, this.spec, this.impacts.records.at(-1)) : void 0
		});
		this.clock.timeScale = 0;
		return this.result;
	}
	getReplayRange() {
		return this.recorder.getReplayRange();
	}
	seekReplay(time) {
		if (!this.result || !this.recorder.hasReplay) return false;
		this.replaySample = this.recorder.sampleReplay(time, this.spec);
		return this.replaySample !== null;
	}
	/** 特写取终局前的实时环，独立于已封存的上一场险情。 */
	seekHighlight(time) {
		if (!this.result?.severeImpact && this.result?.reason !== "exit") return false;
		this.replaySample = this.frameRing.sampleAt(time, this.spec);
		return !!this.replaySample;
	}
	exitReplay() {
		this.replaySample = null;
	}
	captureIncidentSnapshot(incidentId) {
		const snap = this.physics.takeSnapshot(this.distanceMeters, this.clock.simTime);
		this.recorder.snapshots.save({
			highlights: { ...this.highlights },
			incidentId,
			combat: this.mode === "arcade" ? this.combat.snapshot() : void 0,
			schedule: this.combat.state.pursuit?.id === incidentId ? this.scheduler.snapshotSchedule() : void 0,
			rampMeters: this.rampMeters,
			wrongWayMeters: this.wrongWayMeters,
			physics: snap,
			originOffsetZ: this.originOffsetZ,
			traffic: this.traffic.cars.map((car) => ({ ...car })),
			roadHazards: this.roadHazards.map((hz) => ({ ...hz })),
			damage: this.damageModel.clone(),
			rngState: this.rng.getState(),
			completedCount: this.scheduler.completedCount
		});
		this.lastSnapshotId = incidentId;
		return snap;
	}
	restoreIncidentSnapshot(incidentId) {
		const targetId = incidentId ?? this.lastSnapshotId;
		if (!targetId) return false;
		const entry = this.recorder.snapshots.get(targetId);
		if (!entry) return false;
		this.restore(entry);
		return true;
	}
	/** 独立物理世界、时钟和日志。正式结算及其全部快照保持只读。 */
	createPractice(incidentId, physics) {
		const entry = this.snapshots.get(incidentId);
		const original = this.result?.incidents.find((i) => i.id === incidentId);
		if (!entry || !original || this.practice) return null;
		const practice = new Simulation(physics, this.spec, {
			seed: this.seed,
			mode: this.mode
		});
		practice.restore(entry);
		practice.practice = true;
		practice.slowMode = this.slowMode;
		if (original.type === "pursuit") {
			practice.pursuitPractice = true;
			return practice;
		}
		practice.practiceTrigger = practice.scheduler.startPractice(practice.buildWorldQuery(practice.currentPose), original);
		return practice;
	}
	restore(entry) {
		this.physics.restoreSnapshot(entry.physics, this.spec);
		this.demo = false;
		this.practiceTrigger = null;
		this.cargoBreakTime = 1e400;
		this.avoidedCount = 0;
		this.clock.reset();
		this.recorder.clearRingOnly();
		this.impacts.reset();
		this.endResolver.reset();
		this.arcadeRewards.reset();
		this.combat.reset(this.currentSeed);
		this.pursuits.length = 0;
		this.pursuitPractice = false;
		this.rampMeters = 0;
		this.scheduler.reset();
		this.lastSmash = null;
		this.lastExplosion = null;
		this.police.reset();
		this.input = {
			throttle: 0,
			brake: 0,
			steer: 0
		};
		this.slowRemaining = 0;
		this.completedBefore = entry.completedCount ?? 0;
		this.result = null;
		this.replaySample = null;
		this.originOffsetZ = entry.originOffsetZ;
		this.cargo = this.physics.readCargo(this.originOffsetZ);
		this.traffic.cars.splice(0, this.traffic.cars.length, ...entry.traffic.map((car) => ({ ...car })));
		this.roadHazards.splice(0, this.roadHazards.length, ...(entry.roadHazards ?? []).map((hz) => ({ ...hz })));
		this.hazardSeq = this.roadHazards.reduce((m, h) => Math.max(m, h.id), 0);
		if (entry.damage) this.damageModel.setDamage(entry.damage);
		if (entry.rngState !== void 0) this.rng.setState(entry.rngState);
		this.distanceMeters = entry.physics.distanceMeters;
		this.wrongWayMeters = entry.wrongWayMeters ?? 0;
		this.flippedSec = 0;
		this.highlights = entry.highlights ? { ...entry.highlights } : emptyHighlights();
		this.rampMeters = entry.rampMeters ?? 0;
		if (entry.schedule) {
			this.scheduler.restoreSchedule(entry.schedule);
			this.completedBefore = 0;
		}
		if (entry.combat) this.combat.restore(entry.combat);
		this.clock.simTime = entry.physics.capturedAtSimTime;
		this.currentPose = this.physics.getVehiclePose();
		this.prevPose = this.currentPose;
		this.alpha = 1;
		const pursuit = this.combat.state.pursuit;
		if (pursuit && pursuit.id === entry.incidentId) this.registerPursuit(pursuit);
	}
	getReadonlyState() {
		const replay = this.replaySample;
		const damage = replay?.damage ?? this.damageModel.damage;
		return {
			mode: this.mode,
			vehicle: this.spec.id,
			wrongWayMeters: replay?.wrongWayMeters ?? this.wrongWayMeters,
			flipped: replay ? isPoseFlipped(replay.pose) : this.flippedSec >= .35,
			demo: this.demo,
			practice: this.practice,
			avoidedCount: this.avoidedCount,
			biome: biomeAt((replay?.originOffsetZ ?? this.originOffsetZ) - (replay?.pose ?? this.currentPose).position.z),
			cargo: replay ? replay.cargo : this.cargo,
			roadHazards: replay ? replay.roadHazards : this.roadHazards,
			slowRemaining: this.slowRemaining,
			traffic: replay?.traffic ?? this.traffic.cars,
			simTime: this.demo ? 0 : replay?.time ?? this.clock.simTime,
			realTime: this.clock.realTime,
			timeScale: this.clock.timeScale,
			distanceMeters: replay?.distanceMeters ?? this.distanceMeters,
			originOffsetZ: replay?.originOffsetZ ?? this.originOffsetZ,
			prevPose: replay?.pose ?? this.prevPose,
			pose: replay?.pose ?? this.currentPose,
			alpha: replay ? 1 : this.alpha,
			snapshotCount: this.recorder.snapshots.size,
			snapshotBytes: this.recorder.snapshots.totalBytes,
			ringBytes: this.recorder.frameRing.byteLength + this.recorder.clip.byteLength,
			damage,
			damagePct: damageTotal(damage),
			incident: this.scheduler.last,
			activeIncidents: this.scheduler.activeIncidents,
			incidents: this.history,
			combat: replay ? replay.combat ?? emptyCombatState() : this.combat.state,
			rampMeters: this.rampMeters,
			impacts: this.impacts.records,
			result: this.result,
			replay: replay !== null,
			arcade: this.arcadeRewards.snapshot(),
			policeAlert: replay ? { ...EMPTY_POLICE_ALERT } : this.police.snapshot(),
			lastSmash: this.lastSmash,
			lastExplosion: this.lastExplosion
		};
	}
	dispose() {
		this.physics.dispose();
		this.recorder.reset();
	}
};
// src/core/physics/DriveControls.ts
const REVERSE_LIMIT_MS = 32 / 3.6;
/** 换挡和故障只按物理步推进。油门、制动代表踏板意图，输出为带方向的驱动力比例、有效制动及临时故障扰动。 */
var DriveControls = class {
	state = this.initial();
	initial() {
		return {
			reversing: false,
			brakeFailed: false,
			brakePressActive: false,
			brakePressHighSpeed: false,
			brakePressTime: 0,
			reverseDelay: .3,
			swayPhase: 0,
			punctureTimer: 0,
			blowoutTimer: 0,
			blowoutSide: 1,
			blowoutPhase: 0,
			skidTimer: 0,
			skidDir: 1,
			skidKind: null,
			skidImpulsePending: false,
			impactSpinTimer: 0,
			impactSpinDir: 1,
			impactSpinStrength: 0,
			impactSpinImpulsePending: false
		};
	}
	get reversing() {
		return this.state.reversing;
	}
	get brakeFailed() {
		return this.state.brakeFailed;
	}
	get nailPunctured() {
		return this.state.punctureTimer > 0;
	}
	get tireBlowout() {
		return this.state.blowoutTimer > 0;
	}
	get blowoutSide() {
		return this.state.blowoutSide;
	}
	get skidding() {
		return this.state.skidTimer > 0;
	}
	get skidKind() {
		return this.state.skidTimer > 0 ? this.state.skidKind ?? void 0 : void 0;
	}
	snapshot() {
		return { ...this.state };
	}
	reset(saved) {
		this.state = saved ? {
			...this.initial(),
			...saved
		} : this.initial();
	}
	/** D 险情：碾压钉子后开始延时漏气倒计时，几秒后正式爆胎。 */
	triggerNailPuncture(side, delaySec = 2.2) {
		if (this.state.punctureTimer > 0 || this.state.blowoutTimer > 0) return;
		this.state.blowoutSide = side;
		this.state.punctureTimer = Math.max(.4, delaySec);
	}
	/** K 险情：碾压香蕉皮/积水/积雪触发明显横向侧滑失控。 */
	triggerSkid(kind, dir, durationSec = 2.8) {
		this.state.skidKind = kind;
		this.state.skidDir = dir;
		this.state.skidTimer = Math.max(this.state.skidTimer, durationSec);
		this.state.skidImpulsePending = true;
	}
	triggerRearImpact(dir, closingSpeedMs) {
		this.state.impactSpinDir = dir;
		this.state.impactSpinStrength = Math.max(.55, Math.min(1.3, closingSpeedMs / 20));
		this.state.impactSpinTimer = 2.2;
		this.state.impactSpinImpulsePending = true;
	}
	/** 车辆一键复位时退出倒挡并清除临时失控抖动，但保留本局已触发的 V800 断刹状态。 */
	recover() {
		this.state.reversing = false;
		this.state.brakePressActive = false;
		this.state.brakePressHighSpeed = false;
		this.state.brakePressTime = 0;
		this.state.reverseDelay = .3;
		this.state.swayPhase = 0;
		this.state.punctureTimer = 0;
		this.state.blowoutTimer = 0;
		this.state.blowoutPhase = 0;
		this.state.skidTimer = 0;
		this.state.skidKind = null;
		this.state.skidImpulsePending = false;
		this.state.impactSpinTimer = 0;
		this.state.impactSpinImpulsePending = false;
	}
	step(input, speedMs, spec, dt) {
		const s = this.state;
		const speedKmh = Math.abs(speedMs) * 3.6;
		const throttle = Math.max(0, Math.min(1, input.throttle));
		const pedal = Math.max(0, Math.min(1, input.brake));
		if (spec.fragileBrakes && !s.brakeFailed) {
			if (pedal > .05) {
				if (!s.brakePressActive) {
					s.brakePressActive = true;
					s.brakePressHighSpeed = speedKmh - 100 > 1e-4;
					s.brakePressTime = 0;
				}
				s.brakePressTime += dt;
				if (s.brakePressHighSpeed && s.brakePressTime - .5 > 1e-4) s.brakeFailed = true;
			} else {
				s.brakePressActive = false;
				s.brakePressHighSpeed = false;
				s.brakePressTime = 0;
			}
		} else if (s.brakePressActive) {
			s.brakePressActive = false;
			s.brakePressHighSpeed = false;
			s.brakePressTime = 0;
		}
		const wantReverse = !s.brakeFailed && pedal > .5 && throttle < .05;
		if (!wantReverse) s.reverseDelay = .3;
		else if (speedMs > .25) s.reverseDelay = 1.5;
		else s.reverseDelay = Math.max(0, s.reverseDelay - dt);
		if (speedMs > .25 || s.brakeFailed) s.reversing = false;
		else if (wantReverse && s.reverseDelay === 0) s.reversing = true;
		else if (throttle > .05 && speedMs >= -.25) s.reversing = false;
		const brakingFromReverse = s.reversing && throttle > .05 && speedMs < -.25;
		const reversePower = s.reversing && wantReverse;
		const brake = s.brakeFailed || reversePower ? 0 : Math.max(pedal, brakingFromReverse ? throttle : 0);
		const drive = reversePower ? -pedal : brake > .05 ? 0 : throttle;
		let sway = 0;
		if (spec.swayAboveKmh && speedKmh - spec.swayAboveKmh > 1e-4) {
			const strength = Math.min(1, (speedKmh - spec.swayAboveKmh) / 30);
			const amplitude = Math.min(1, strength * 10) * (.01 + strength * .013);
			sway = Math.cos(s.swayPhase + dt * 2.3) * amplitude;
			s.swayPhase += dt * 4.6;
		} else s.swayPhase = 0;
		if (s.punctureTimer > 0) {
			s.punctureTimer = Math.max(0, s.punctureTimer - dt);
			if (s.punctureTimer === 0) {
				s.blowoutTimer = 5.2;
				s.blowoutPhase = 0;
			}
		}
		let blowoutPull = 0;
		if (s.blowoutTimer > 0) {
			s.blowoutTimer = Math.max(0, s.blowoutTimer - dt);
			s.blowoutPhase += dt * Math.max(8, speedKmh * .22);
			if (speedKmh > 12) {
				const fade = Math.min(1, s.blowoutTimer / 1);
				const steady = (.013 + .008 * (1 - Math.min(1, speedKmh / 140))) * fade;
				const thump = Math.sin(s.blowoutPhase) * .0045 * fade;
				blowoutPull = -s.blowoutSide * (steady + thump);
			}
		}
		let skidFactor = 0;
		const skidImpulse = s.skidImpulsePending && s.skidTimer > 0;
		s.skidImpulsePending = false;
		if (s.skidTimer > 0) {
			s.skidTimer = Math.max(0, s.skidTimer - dt);
			skidFactor = Math.min(1, s.skidTimer / .85);
			if (s.skidTimer === 0) s.skidKind = null;
		}
		const impactSpinImpulse = s.impactSpinImpulsePending && s.impactSpinTimer > 0;
		s.impactSpinImpulsePending = false;
		const impactSpinFactor = Math.min(1, s.impactSpinTimer / .9);
		s.impactSpinTimer = Math.max(0, s.impactSpinTimer - dt);
		return {
			drive,
			brake,
			sway,
			blowoutPull,
			blowoutActive: s.blowoutTimer > 0,
			blowoutSide: s.blowoutSide,
			punctured: s.punctureTimer > 0,
			skidFactor,
			skidDir: s.skidDir,
			skidKind: s.skidKind,
			skidImpulse,
			impactSpinFactor,
			impactSpinDir: s.impactSpinDir,
			impactSpinStrength: s.impactSpinStrength,
			impactSpinImpulse
		};
	}
};
// douyin-mini/build-src/HighwayPhysicsAdapter.ts
const BOOST_ENGINE_MULTIPLIER = 1.6;
const clamp = (v, lo, hi) => v < lo ? lo : v > hi ? hi : v;
function encodeJsonBytes(obj) {
	const str = JSON.stringify(obj);
	const out = new Uint8Array(str.length);
	for (let i = 0; i < str.length; i++) out[i] = str.charCodeAt(i) & 255;
	return out;
}
function decodeJsonBytes(bytes) {
	let str = "";
	for (let i = 0; i < bytes.length; i++) str += String.fromCharCode(bytes[i]);
	return JSON.parse(str);
}
function quatFromEulerYXZ(pitch, yaw, roll) {
	const cy = Math.cos(yaw * .5);
	const sy = Math.sin(yaw * .5);
	const cx = Math.cos(pitch * .5);
	const sx = Math.sin(pitch * .5);
	const cz = Math.cos(roll * .5);
	const sz = Math.sin(roll * .5);
	return {
		w: cy * cx * cz + sy * sx * sz,
		x: cy * sx * cz + sy * cx * sz,
		y: sy * cx * cz - cy * sx * sz,
		z: cy * cx * sz - sy * sx * cz
	};
}
function mulQuat(a, b) {
	return {
		w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
		x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
		y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
		z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w
	};
}
function normalizeQuat(q) {
	const len = Math.hypot(q.x, q.y, q.z, q.w) || 1;
	return {
		x: q.x / len,
		y: q.y / len,
		z: q.z / len,
		w: q.w / len
	};
}
/**
* 纯 JS 高速公路四轮车辆物理适配器（零 WASM / 零 Base64）。
* 实现完整 PhysicsAdapter 接口，保持与原版 RapierAdapter 一致的右手坐标系（前进 -Z，右侧 +X，上方 +Y）
* 及相同量级的碰撞冲量、悬挂姿态、倒车/断刹/爆胎/侧滑手感和确定性快照恢复。
*/
var HighwayPhysicsAdapter = class {
	engineName = "PureJS HighwayPhysics 1.0";
	spec = DEFAULT_SEDAN_SPEC;
	groundHalfWidth = 30;
	groundHalfLength = 2500;
	x = 0;
	y = .72;
	z = 0;
	vx = 0;
	vy = 0;
	vz = 0;
	yaw = 0;
	omegaY = 0;
	pitch = 0;
	roll = 0;
	pitchVel = 0;
	rollVel = 0;
	currentSteerAngle = 0;
	currentBraking = false;
	wheelRoll = 0;
	lastInput = {
		throttle: 0,
		brake: 0,
		steer: 0
	};
	longAccel = 0;
	latAccel = 0;
	controls = new DriveControls();
	traffic = /* @__PURE__ */ new Map();
	cargo = null;
	stepImpacts = [];
	hitCooldown = /* @__PURE__ */ new Map();
	rampSplitZ;
	async init() {
		this.dispose();
	}
	createRoadGround(width, length) {
		this.groundHalfWidth = width / 2;
		this.groundHalfLength = length / 2;
		this.rampSplitZ = void 0;
	}
	syncExitRamp(distanceMeters, playerZ) {
		const exit = distanceMeters === null ? null : rampAt(distanceMeters);
		this.rampSplitZ = exit === null ? void 0 : playerZ - (exit - distanceMeters);
	}
	spawnPlayerVehicle(spec, position, initialSpeedKmh) {
		this.spec = spec;
		this.cargo = null;
		this.traffic.clear();
		this.stepImpacts = [];
		this.hitCooldown.clear();
		this.controls.reset();
		this.currentSteerAngle = 0;
		this.currentBraking = false;
		this.wheelRoll = 0;
		this.longAccel = 0;
		this.latAccel = 0;
		const chassisY = position.y > 0 ? position.y : spec.wheelRadius + spec.suspensionRestLength * .72 + .08;
		const speedMs = Math.min(initialSpeedKmh, spec.maxSpeedKmh) / 3.6;
		this.x = position.x;
		this.y = chassisY;
		this.z = position.z;
		this.vx = 0;
		this.vy = 0;
		this.vz = -speedMs;
		this.yaw = 0;
		this.omegaY = 0;
		this.pitch = 0;
		this.roll = 0;
		this.pitchVel = 0;
		this.rollVel = 0;
		this.lastInput = {
			throttle: 0,
			brake: 0,
			steer: 0
		};
	}
	recoverVehicle(position, speedMs = 12) {
		const spec = this.spec;
		if (!spec) return;
		const chassisY = position.y > 0 ? position.y : spec.wheelRadius + spec.suspensionRestLength * .72 + .08;
		this.x = position.x;
		this.y = chassisY;
		this.z = position.z;
		this.vx = 0;
		this.vy = 0;
		this.vz = -Math.max(0, speedMs);
		this.yaw = 0;
		this.omegaY = 0;
		this.pitch = 0;
		this.roll = 0;
		this.pitchVel = 0;
		this.rollVel = 0;
		this.currentSteerAngle = 0;
		this.currentBraking = false;
		this.controls.recover();
		this.hitCooldown.clear();
	}
	cruise(speedMs) {
		this.vx = 0;
		this.vy = 0;
		this.vz = -speedMs;
		this.yaw = 0;
		this.omegaY = 0;
	}
	triggerNailPuncture(side, delaySec = 2.2) {
		this.controls.triggerNailPuncture(side, delaySec);
	}
	triggerSkid(kind, dir, durationSec = 2.8) {
		this.controls.triggerSkid(kind, dir, durationSec);
	}
	triggerRearImpact(dir, closingSpeedMs) {
		this.controls.triggerRearImpact(dir, closingSpeedMs);
	}
	getForwardDir() {
		return {
			x: -Math.sin(this.yaw),
			z: -Math.cos(this.yaw)
		};
	}
	getRightDir() {
		return {
			x: Math.cos(this.yaw),
			z: -Math.sin(this.yaw)
		};
	}
	getForwardSpeedMs() {
		const f = this.getForwardDir();
		return this.vx * f.x + this.vz * f.z;
	}
	setVehicleControls(input, dt) {
		const spec = this.spec;
		if (!spec) return;
		this.lastInput = { ...input };
		const forwardSpeedMs = this.getForwardSpeedMs();
		const speedKmh = Math.abs(forwardSpeedMs) * 3.6;
		const { drive, brake, sway, blowoutPull, blowoutActive, skidFactor, skidDir, skidKind, skidImpulse, impactSpinFactor, impactSpinDir, impactSpinStrength, impactSpinImpulse } = this.controls.step(input, forwardSpeedMs, spec, dt);
		this.currentBraking = brake > .05;
		const steerSpeedKmh = Math.max(0, this.controls.reversing ? -forwardSpeedMs : forwardSpeedMs) * 3.6;
		const baseSteer = spec.maxSteerRad / (1 + (steerSpeedKmh / 30) ** 2);
		const highSpeedSteer = (.014 + .007 * clamp(1 - (steerSpeedKmh - 120) / 130, 0, 1)) * (spec.highSpeedSteerScale ?? 1);
		const steer = clamp(input.steer, -1, 1);
		const fullLock = clamp((Math.abs(steer) - .7) / .3, 0, 1);
		const effectiveMaxSteer = Math.max(baseSteer, highSpeedSteer) + .3 * fullLock * clamp(1 - (steerSpeedKmh / 36) ** 2, 0, 1);
		let targetSteer = -steer * effectiveMaxSteer + sway + blowoutPull;
		if (sway && !blowoutActive && Math.abs(steer) < .1) {
			const fwd = this.getForwardDir();
			targetSteer += clamp(-fwd.x * fwd.z * .16, -.009, .009) * (1 - 10 * Math.abs(steer));
		}
		const steerRate = (Math.abs(steer) > .01 ? 5.5 : 8) * (spec.steeringResponse ?? 1);
		const steerBlend = 1 - Math.exp(-steerRate * Math.max(dt, 1 / 240));
		this.currentSteerAngle += (targetSteer - this.currentSteerAngle) * steerBlend;
		if (skidImpulse && speedKmh > 25) {
			const intensity = skidKind === "banana" ? 1.15 : skidKind === "snow" ? .92 : .84;
			const speedScale = clamp(speedKmh / 110, .55, 1.35);
			this.omegaY += skidDir * .78 * intensity * speedScale;
			this.vx -= skidDir * 2.2 * intensity * speedScale;
		}
		if (impactSpinImpulse) {
			this.omegaY += impactSpinDir * .9 * impactSpinStrength;
			this.vx -= impactSpinDir * 2.8 * impactSpinStrength;
		}
		if (impactSpinFactor > 0 && speedKmh > 15) {
			const spin = impactSpinDir * .7 * impactSpinStrength * impactSpinFactor;
			this.omegaY += (spin - this.omegaY) * Math.min(1, dt * 9);
		}
		const lowCurve = Math.max(0, 1 - Math.pow(speedKmh / (180 * 1.1), 2));
		const highBand = clamp((speedKmh - 115) / 68, 0, 1);
		const highCurve = speedKmh >= spec.maxSpeedKmh ? 0 : (1.75 + highBand * 1.25) * Math.max(.68, 1 - Math.pow(speedKmh / (spec.maxSpeedKmh * 1.35), 2));
		const engineScale = speedKmh <= 115 ? lowCurve : lowCurve * (1 - highBand) + highCurve * highBand;
		const reverseForce = spec.massKg * 3.2 * clamp((REVERSE_LIMIT_MS + forwardSpeedMs) / 2, 0, 1);
		const boostScale = input.boost && drive > 0 ? BOOST_ENGINE_MULTIPLIER : 1;
		const totalEngine = drive * (drive < 0 ? reverseForce : spec.maxEngineForce * engineScale * boostScale);
		const brakeBoost = speedKmh > 110 ? 1 + clamp((speedKmh - 110) / 139, 0, 1) * 1.4 : 1;
		const totalBrake = brake * spec.maxBrakeForce * brakeBoost * 1.65;
		const dragCoeff = .36 - clamp((speedKmh - 110) / 90, 0, 1) * .1;
		const coastScale = this.controls.brakeFailed ? .32 : 1;
		const flatTireDrag = blowoutActive ? 420 : 0;
		const dragForce = speedKmh > .72 ? Math.sign(forwardSpeedMs) * ((dragCoeff * forwardSpeedMs * forwardSpeedMs + 120) * coastScale + flatTireDrag) : 0;
		let brakeForceSigned = 0;
		if (brake > .01 && Math.abs(forwardSpeedMs) > .05) brakeForceSigned = -Math.sign(forwardSpeedMs) * Math.min(totalBrake, Math.abs(forwardSpeedMs) * spec.massKg / Math.max(dt, .001));
		const fwdAccel = (totalEngine + brakeForceSigned - dragForce) / spec.massKg;
		this.longAccel = fwdAccel;
		const f = this.getForwardDir();
		const r = this.getRightDir();
		const vFwd = this.vx * f.x + this.vz * f.z;
		let vLat = this.vx * r.x + this.vz * r.z;
		let nextVFwd = vFwd + fwdAccel * dt;
		if (brake > .2 && Math.abs(nextVFwd) < .35 && Math.abs(drive) < .05) nextVFwd = 0;
		const maxSpeedMs = spec.maxSpeedKmh / 3.6;
		nextVFwd = clamp(nextVFwd, this.controls.reversing ? -8.88888888888889 : -1e400, maxSpeedMs);
		const wheelBase = Math.max(2.2, spec.wheelBaseHalf * 2);
		const gripBase = (spec.frictionSlip ?? 1.6) * 6;
		const skidDrop = skidFactor > 0 ? (skidKind === "banana" ? .72 : skidKind === "snow" ? .64 : .58) * skidFactor : 0;
		const effectiveGrip = gripBase * (1 - skidDrop);
		const targetOmega = nextVFwd / wheelBase * Math.tan(this.currentSteerAngle);
		const yawResp = Math.max(1.2, 8.5 * (1 - skidDrop * .75));
		this.omegaY += (targetOmega - this.omegaY) * Math.min(1, yawResp * dt);
		const latPush = skidFactor > .15 && speedKmh > 25 ? -skidDir * 1.55 * skidFactor : 0;
		const centripetal = nextVFwd * this.omegaY * .22;
		vLat += (latPush - centripetal) * dt;
		vLat *= Math.exp(-effectiveGrip * dt);
		this.latAccel = (this.vx * r.x + this.vz * r.z - vLat) / Math.max(dt, .001);
		if (Math.abs(input.steer) < .02 && skidFactor < .1 && !blowoutActive) this.omegaY *= Math.exp(-3.6 * dt);
		this.vx = f.x * nextVFwd + r.x * vLat;
		this.vz = f.z * nextVFwd + r.z * vLat;
		this.vy = 0;
		const blowoutRoll = blowoutActive ? -this.controls.blowoutSide * .042 : 0;
		const targetPitch = clamp(fwdAccel * .0085, -.065, .055);
		const targetRoll = clamp(nextVFwd * this.omegaY * .0052 + blowoutRoll, -.14, .14);
		this.pitchVel += ((targetPitch - this.pitch) * 65 - this.pitchVel * 11) * dt;
		this.rollVel += ((targetRoll - this.roll) * 58 - this.rollVel * 10) * dt;
		this.pitch += this.pitchVel * dt;
		this.roll += this.rollVel * dt;
		this.wheelRoll += nextVFwd / Math.max(.25, spec.wheelRadius) * dt;
	}
	step(dt) {
		const spec = this.spec;
		if (!spec) return;
		this.stepImpacts = [];
		for (const [k, v] of this.hitCooldown) if (v <= dt) this.hitCooldown.delete(k);
		else this.hitCooldown.set(k, v - dt);
		this.x += this.vx * dt;
		this.z += this.vz * dt;
		this.yaw += this.omegaY * dt;
		const restY = spec.wheelRadius + spec.suspensionRestLength * .72 + .08;
		const blowoutDrop = this.controls.tireBlowout ? .035 : 0;
		this.y = restY - blowoutDrop;
		const halfW = spec.chassisSize.width / 2;
		const halfL = spec.chassisSize.length / 2;
		const cosY = Math.abs(Math.cos(this.yaw));
		const sinY = Math.abs(Math.sin(this.yaw));
		const pHalfX = halfW * cosY + halfL * sinY;
		const leftRailX = HIGHWAY_SPEC.medianWidth / 2;
		let rightRailX = TOTAL_ROAD_WIDTH / 2;
		if (this.rampSplitZ !== void 0) {
			const start = this.rampSplitZ + 85;
			const end = this.rampSplitZ - 300;
			if (this.z <= start && this.z >= this.rampSplitZ) rightRailX = rampOuterX(this.z - this.rampSplitZ);
			else if (this.z < this.rampSplitZ && this.z >= end) {
				const offset = this.rampSplitZ - this.z;
				const inner = rampCenterX(offset) - RAMP_HALF_WIDTH;
				const outer = rampOuterX(offset);
				if (this.x > ROAD_EDGE + .7) {
					if (this.x - pHalfX < inner) {
						this.x = inner + pHalfX;
						if (this.vx < 0) this.vx = -this.vx * .25;
					}
					rightRailX = outer;
				}
			}
		}
		if (this.x - pHalfX < leftRailX) {
			const pen = leftRailX - (this.x - pHalfX);
			this.x += pen;
			if (this.vx < 0) {
				const impulse = Math.max(240, Math.abs(this.vx) * spec.massKg * 1.15);
				this.vx = -this.vx * .35 + 1.2;
				this.omegaY *= .65;
				this.yaw -= Math.min(.08, pen * .1);
				this.stepImpacts.push({
					id: -1,
					kind: "guardrail",
					impulse,
					region: "left",
					point: {
						x: leftRailX,
						y: this.y,
						z: this.z
					},
					localY: 0,
					localZ: 0
				});
			}
		} else if (this.x + pHalfX > rightRailX) {
			const pen = this.x + pHalfX - rightRailX;
			this.x -= pen;
			if (this.vx > 0) {
				const impulse = Math.max(240, Math.abs(this.vx) * spec.massKg * 1.15);
				this.vx = -this.vx * .35 - 1.2;
				this.omegaY *= .65;
				this.yaw += Math.min(.08, pen * .1);
				this.stepImpacts.push({
					id: -2,
					kind: "guardrail",
					impulse,
					region: "right",
					point: {
						x: rightRailX,
						y: this.y,
						z: this.z
					},
					localY: 0,
					localZ: 0
				});
			}
		}
		const pHalfZ = halfL * cosY + halfW * sinY;
		for (const car of this.traffic.values()) {
			const dx = this.x - car.x;
			const dz = this.z - car.z;
			const sumX = pHalfX + car.halfW;
			const sumZ = pHalfZ + car.halfL;
			const ox = sumX - Math.abs(dx);
			const oz = sumZ - Math.abs(dz);
			if (ox <= 0 || oz <= 0) continue;
			const relVx = this.vx - car.vx;
			const relVz = this.vz - car.vz;
			const isPolice = car.kind === "police";
			const cd = this.hitCooldown.get(car.id) ?? 0;
			dx < 0 || -pHalfX;
			const localZ = dz < 0 ? pHalfZ : -pHalfZ;
			const cY = Math.cos(-this.yaw);
			const sY = Math.sin(-this.yaw);
			const rlx = -(dx * cY - dz * sY);
			const rlz = -(dx * sY + dz * cY);
			let region;
			if (ox < oz) {
				this.x += (dx >= 0 ? ox : -ox) * .92;
				region = rlx < 0 ? "left" : "right";
				const normalSpeed = Math.abs(relVx);
				const impulse = Math.max(isPolice ? 120 : 180, (normalSpeed + Math.abs(relVz) * .25) * spec.massKg * .95);
				this.vx = car.vx + (dx >= 0 ? Math.max(2.6, normalSpeed * .48) : -Math.max(2.6, normalSpeed * .48));
				this.omegaY += (dx >= 0 ? -.35 : .35) * Math.min(1.5, normalSpeed * .1 + .3);
				if (cd <= 0 || isPolice) {
					this.stepImpacts.push({
						id: car.id,
						kind: "traffic",
						actorId: car.id,
						impulse,
						region,
						point: {
							x: (this.x + car.x) * .5,
							y: this.y,
							z: (this.z + car.z) * .5
						},
						localY: 0,
						localZ: rlz
					});
					this.hitCooldown.set(car.id, .16);
				}
			} else {
				this.z += (dz >= 0 ? oz : -oz) * .92;
				region = rlz > 0 ? "rear" : "front";
				const normalSpeed = Math.abs(relVz);
				const impulse = Math.max(isPolice ? 120 : 280, normalSpeed * spec.massKg * 1.15);
				const bounceDir = dz >= 0 ? 1 : -1;
				this.vz = car.vz + bounceDir * Math.max(3.5, normalSpeed * .42);
				this.vx += (dx >= 0 ? 1 : -1) * Math.min(3.5, normalSpeed * .16);
				this.omegaY += (dx >= 0 ? 1 : -1) * Math.min(.6, normalSpeed * .03);
				this.pitchVel += bounceDir * .9;
				if (cd <= 0 || isPolice) {
					this.stepImpacts.push({
						id: car.id,
						kind: "traffic",
						actorId: car.id,
						impulse,
						region,
						point: {
							x: (this.x + car.x) * .5,
							y: this.y,
							z: (this.z + car.z) * .5
						},
						localY: 0,
						localZ: localZ * Math.sign(rlz || 1)
					});
					this.hitCooldown.set(car.id, .18);
				}
			}
		}
		if (this.cargo) {
			const c = this.cargo;
			const r = CARGO_EDGE / 2;
			c.vy -= 9.81 * dt;
			c.vx *= Math.exp(-.26 * dt);
			c.vz *= Math.exp(-.26 * dt);
			c.x += c.vx * dt;
			c.y += c.vy * dt;
			c.z += c.vz * dt;
			if (c.y < r) {
				c.y = r;
				if (c.vy < -.5) c.vy = -c.vy * .22;
				else c.vy = 0;
				c.vx *= Math.exp(-3.6 * dt);
				c.vz *= Math.exp(-2.8 * dt);
				c.wx *= Math.exp(-4 * dt);
				c.wy *= Math.exp(-4 * dt);
				c.wz *= Math.exp(-4 * dt);
			}
			const wLen = Math.hypot(c.wx, c.wy, c.wz);
			if (wLen > 1e-4) {
				const ang = wLen * dt * .5;
				const s = Math.sin(ang) / wLen;
				c.rot = normalizeQuat(mulQuat({
					w: Math.cos(ang),
					x: c.wx * s,
					y: c.wy * s,
					z: c.wz * s
				}, c.rot));
			}
			const dx = this.x - c.x;
			const dz = this.z - c.z;
			const ox = pHalfX + r - Math.abs(dx);
			const oz = pHalfZ + r - Math.abs(dz);
			if (ox > 0 && oz > 0 && c.y < this.y + spec.chassisSize.height * .65) {
				const relV = Math.hypot(this.vx - c.vx, this.vz - c.vz);
				const impulse = Math.max(400, relV * 420);
				c.vx = this.vx * 1.1 + (dx >= 0 ? -4.5 : 4.5);
				c.vz = this.vz * 1.15 - 3;
				c.vy = Math.max(c.vy, 3.8 + relV * .14);
				c.wx += 3.5;
				c.wy += dx >= 0 ? -2.8 : 2.8;
				this.vx *= .86;
				this.vz *= .88;
				if ((this.hitCooldown.get(-99) ?? 0) <= 0) {
					this.stepImpacts.push({
						id: -99,
						kind: "debris",
						impulse,
						region: Math.abs(dx) > Math.abs(dz) ? dx < 0 ? "left" : "right" : dz > 0 ? "front" : "rear",
						point: {
							x: c.x,
							y: c.y,
							z: c.z
						},
						localY: 0,
						localZ: -halfL * .8
					});
					this.hitCooldown.set(-99, .25);
				}
			}
		}
	}
	dropCargo(truck, origin) {
		const r = CARGO_EDGE / 2;
		this.cargo = {
			x: truck.x,
			y: 2.275,
			z: origin - truck.s + TRUCK_LENGTH / 2 + r + .02,
			vx: .25,
			vy: -.35,
			vz: -truck.speed * .67,
			wx: 2.5,
			wy: .32,
			wz: -.17,
			rot: {
				x: 0,
				y: 0,
				z: 0,
				w: 1
			}
		};
	}
	readCargo(origin) {
		if (!this.cargo) return null;
		const c = this.cargo;
		return {
			x: c.x,
			y: c.y,
			s: origin - c.z,
			rotation: { ...c.rot },
			speed: -c.vz
		};
	}
	removeCargo() {
		this.cargo = null;
	}
	syncTraffic(cars, origin, playerS, softRogue = false) {
		const syncRange = Math.max(150, Math.abs(this.getForwardSpeedMs()) * 3.5);
		const active = /* @__PURE__ */ new Set();
		for (const car of cars) {
			if (car.direction < 0) continue;
			if (car.smashed || softRogue && car.rogue || Math.abs(car.s - playerS) > syncRange) continue;
			active.add(car.id);
			const nextX = car.x;
			const nextZ = origin - car.s;
			const prevX = car.prevX;
			const prevZ = origin - car.prevS;
			const dtInv = 60;
			const existing = this.traffic.get(car.id);
			const vx = existing && Math.abs(existing.z - prevZ) < 1 ? (nextX - existing.x) * dtInv : (nextX - prevX) * dtInv;
			const vz = existing && Math.abs(existing.z - prevZ) < 1 ? (nextZ - existing.z) * dtInv : (nextZ - prevZ) * dtInv;
			this.traffic.set(car.id, {
				id: car.id,
				x: nextX,
				z: nextZ,
				prevX,
				prevZ,
				vx,
				vz,
				halfW: vehicleWidth(car) / 2,
				halfH: vehicleHeight(car) / 2,
				halfL: vehicleLength(car) / 2,
				yaw: car.yaw,
				kind: car.kind
			});
		}
		for (const id of this.traffic.keys()) if (!active.has(id)) this.traffic.delete(id);
	}
	getVehiclePose() {
		const spec = this.spec ?? DEFAULT_SEDAN_SPEC;
		const forwardSpeedMs = this.getForwardSpeedMs();
		const wheels = [];
		const tw = spec.wheelTrackHalf;
		const wb = spec.wheelBaseHalf;
		const axleZ = spec.axleCenterZ ?? 0;
		const restSusp = spec.suspensionRestLength * .72;
		const coords = [
			[-tw, -wb + axleZ],
			[tw, -wb + axleZ],
			[-tw, wb + axleZ],
			[tw, wb + axleZ]
		];
		for (let i = 0; i < 4; i++) {
			const [lx, lz] = coords[i];
			const front = i < 2;
			const right = i % 2 === 1;
			const pitchOff = (front ? 1 : -1) * Math.sin(this.pitch) * wb * .45;
			const rollOff = (right ? -1 : 1) * Math.sin(this.roll) * tw * .45;
			const susp = clamp(restSusp + pitchOff + rollOff, .08, spec.suspensionRestLength);
			wheels.push({
				localPosition: {
					x: lx,
					y: -susp,
					z: lz
				},
				steering: front ? this.currentSteerAngle : 0,
				rotation: this.wheelRoll,
				suspensionLength: susp,
				inContact: true
			});
		}
		return {
			position: {
				x: this.x,
				y: this.y,
				z: this.z
			},
			rotation: quatFromEulerYXZ(this.pitch, this.yaw, this.roll),
			linearVelocity: {
				x: this.vx,
				y: this.vy,
				z: this.vz
			},
			angularVelocity: {
				x: this.pitchVel,
				y: this.omegaY,
				z: this.rollVel
			},
			forwardSpeedMs,
			speedKmh: Math.abs(forwardSpeedMs) * 3.6,
			reversing: this.controls.reversing,
			brakeFailed: this.controls.brakeFailed,
			nailPunctured: this.controls.nailPunctured,
			tireBlowout: this.controls.tireBlowout,
			blowoutSide: this.controls.blowoutSide,
			skidding: this.controls.skidding,
			skidKind: this.controls.skidKind,
			steerAngle: this.currentSteerAngle,
			braking: this.currentBraking,
			wheels
		};
	}
	getImpacts() {
		return this.stepImpacts;
	}
	shiftOrigin(offsetZ) {
		this.z += offsetZ;
		if (this.rampSplitZ !== void 0) this.rampSplitZ += offsetZ;
		if (this.cargo) this.cargo.z += offsetZ;
		for (const box of this.traffic.values()) {
			box.z += offsetZ;
			box.prevZ += offsetZ;
		}
		this.groundHalfWidth;
		this.groundHalfLength;
		this.lastInput;
		this.longAccel;
		this.latAccel;
	}
	takeSnapshot(distanceMeters, simTime) {
		const saved = {
			x: this.x,
			y: this.y,
			z: this.z,
			vx: this.vx,
			vy: this.vy,
			vz: this.vz,
			yaw: this.yaw,
			omegaY: this.omegaY,
			pitch: this.pitch,
			roll: this.roll,
			pitchVel: this.pitchVel,
			rollVel: this.rollVel,
			steerAngle: this.currentSteerAngle,
			wheelRoll: this.wheelRoll,
			braking: this.currentBraking,
			controls: this.controls.snapshot(),
			cargo: this.cargo ? {
				...this.cargo,
				rot: { ...this.cargo.rot }
			} : null,
			distanceMeters,
			capturedAtSimTime: simTime,
			rampSplitZ: this.rampSplitZ
		};
		return {
			worldBytes: encodeJsonBytes(saved),
			chassisHandle: 1,
			steerAngle: this.currentSteerAngle,
			trafficHandles: [],
			braking: this.currentBraking,
			controls: saved.controls,
			distanceMeters,
			capturedAtSimTime: simTime,
			rampSplitZ: this.rampSplitZ,
			cargoHandle: this.cargo ? 2 : void 0
		};
	}
	restoreSnapshot(snapshot, spec) {
		this.spec = spec;
		const saved = decodeJsonBytes(snapshot.worldBytes);
		this.x = saved.x;
		this.y = saved.y;
		this.z = saved.z;
		this.vx = saved.vx;
		this.vy = saved.vy;
		this.vz = saved.vz;
		this.yaw = saved.yaw;
		this.omegaY = saved.omegaY;
		this.pitch = saved.pitch;
		this.roll = saved.roll;
		this.pitchVel = saved.pitchVel;
		this.rollVel = saved.rollVel;
		this.currentSteerAngle = saved.steerAngle;
		this.wheelRoll = saved.wheelRoll;
		this.currentBraking = saved.braking;
		this.controls.reset(saved.controls);
		this.rampSplitZ = saved.rampSplitZ ?? snapshot.rampSplitZ;
		this.cargo = saved.cargo ? {
			...saved.cargo,
			rot: { ...saved.cargo.rot }
		} : null;
		this.traffic.clear();
		this.stepImpacts = [];
		this.hitCooldown.clear();
	}
	dispose() {
		this.traffic.clear();
		this.cargo = null;
		this.stepImpacts = [];
		this.hitCooldown.clear();
	}
};
// src/core/scoring/ArcadePersonas.ts
const tiers = {
	nurburgringChamp: "S",
	modelDriver: "S",
	rookie: "★",
	justiceLord: "S",
	justiceHero: "A",
	hyperPilot: "S",
	nearMissAce: "A",
	railPolisher: "B",
	oldDriverLegend: "S",
	oldDriver: "A",
	cleanMaster: "A",
	speedDemon: "B",
	zenCruiser: "B",
	joyrider: "C",
	selfArrest: "★",
	reverseBooked: "★",
	wrongExit: "★",
	rollCall: "★",
	patrolBrake: "★",
	expressTicket: "★",
	doorstep: "★",
	lastSecond: "S",
	comeback: "S",
	rearview: "A",
	reverseHelper: "B",
	stuntVan: "S",
	endlessVan: "S",
	vanWaltz: "A",
	singleUse: "★",
	concierge: "A",
	liftoff: "S",
	riceFlour: "★",
	threadNeedle: "S",
	ecoSu7: "B",
	onDuty: "S",
	speedTrap: "A",
	quietShift: "A",
	redline: "A",
	vintageSprint: "S",
	fullCombo: "S",
	parcel: "A",
	reverseReader: "A",
	twoDirections: "A",
	marketDay: "A",
	gapKeeper: "A",
	eagleEye: "A",
	ironJudge: "S",
	bountyHunter: "A",
	lastRamp: "A"
};
const originalKeys = {
	nurburgringChamp: "Nurburgring",
	nearMissAce: "NearMiss",
	railPolisher: "Rail",
	oldDriverLegend: "OldLegend",
	cleanMaster: "Clean",
	speedDemon: "Speed",
	zenCruiser: "Zen",
	joyrider: "Joy"
};
function persona(id) {
	const key = "persona" + (originalKeys[id] ?? id[0].toUpperCase() + id.slice(1));
	return {
		id,
		tier: tiers[id],
		titleKey: key + "Title",
		noteKey: key + "Note"
	};
}
function isPersonaId(value) {
	return typeof value === "string" && Object.hasOwn(tiers, value);
}
function personaValues(r) {
	const h = r.highlights;
	return {
		speed: Math.max(h?.peakKmh ?? 0, r.topSpeedKmh ?? 0),
		cap: PLAYER_VEHICLES[r.vehicle ?? "sedan-v1"].maxSpeedKmh,
		limit: WRONG_WAY_LIMIT_METERS / 1e3,
		wrong: Math.floor(h?.longestWrongWay ?? 0),
		reverse: Math.round(h?.reverseMeters ?? 0),
		failed: Math.round(h?.metersWithoutBrakes ?? 0),
		sway: Math.round(h?.swaySeconds ?? 0),
		swayAt: PLAYER_VEHICLES.v800.swayAboveKmh,
		rogue: r.rogueClearedCount ?? 0,
		captures: r.captureCount ?? 0,
		hits: r.validHitCount ?? 0,
		combo: r.maxCombo ?? 1,
		near: r.nearMissCount ?? 0
	};
}
/** 两种模式共享。优先评价真正结束本局的事件，其次是脱困、车型挑战与驾驶习惯。 */
function pickArcadePersona(r) {
	const { vehicle, highlights: h, distanceMeters: distance, damagePct, collisionCount } = r;
	const { speed, cap, rogue, combo, near, captures, hits } = personaValues(r);
	const clean = collisionCount === 0 && damagePct <= 5 && rogue === 0;
	if (r.reason === "arrested") {
		if (vehicle === "police") return persona("selfArrest");
		if (h?.reversing && h.reverseWrongWayMeters >= 1999) return persona("reverseBooked");
		return persona("wrongExit");
	}
	if (r.reason === "policeCrash") {
		if (vehicle === "police") return persona("rollCall");
		if (vehicle === "v800" && h?.brakeFailed) return persona("patrolBrake");
		return persona(speed >= 250 ? "expressTicket" : "doorstep");
	}
	if (captures >= 2) return persona("ironJudge");
	if (captures) return persona("bountyHunter");
	if (hits >= 3) return persona("eagleEye");
	if (r.exitedAt === 30) return persona("lastRamp");
	if (h?.recovery === "recovered") return persona("comeback");
	if (h?.returnedToLane && h.longestWrongWay >= 1500) return persona("lastSecond");
	if (h && h.reverseMeters >= 200) return persona("rearview");
	if (vehicle === "su7") {
		if (r.reason === "scrap" && speed >= 260) return persona("riceFlour");
		if (speed >= cap) return persona("liftoff");
		if (near >= 5) return persona("threadNeedle");
	}
	if (vehicle === "v800" && h) {
		if (h.brakeFailed && h.swaySeconds >= 3 && h.metersWithoutBrakes >= 150) return persona("stuntVan");
		if (h.metersWithoutBrakes >= 1e3) return persona("endlessVan");
		if (h.swaySeconds >= 1) return persona("vanWaltz");
		if (h.brakeFailed) return persona("singleUse");
	}
	if (vehicle === "police" && rogue >= 3) return persona("onDuty");
	if (combo >= 5) return persona("fullCombo");
	if (vehicle === "sedan-v1" && near >= 5) return persona("vintageSprint");
	if ((r.avgSpeedKmh ?? 0) >= 150 && distance >= 8e3) return persona("nurburgringChamp");
	if (distance >= 1e4 && clean) return persona("modelDriver");
	if (damagePct >= 95 && distance < 1500 || distance < 700 && damagePct >= 40) return persona("rookie");
	if (rogue >= 6) return persona("justiceLord");
	if (vehicle === "police" && speed >= 230) return persona("speedTrap");
	if (speed >= 245 && (r.highSpeedSec ?? 0) >= 8) return persona("hyperPilot");
	if (distance >= 8e3) return persona("oldDriverLegend");
	if (rogue >= 3) return persona("justiceHero");
	if (near >= 8 || combo >= 4) return persona("nearMissAce");
	const avoided = new Set(r.incidents?.filter((i) => i.outcome === "avoided").map((i) => i.type));
	if (avoided.has("etrikeSwerve") && avoided.has("ebikeWeave")) return persona("marketDay");
	if (avoided.has("wrongWay")) return persona("twoDirections");
	if (avoided.has("reversingCar")) return persona("reverseReader");
	if (avoided.has("fallingCargo")) return persona("parcel");
	if (avoided.has("cutIn") && avoided.has("suddenBrake")) return persona("gapKeeper");
	if (h && h.reverseMeters >= 15) return persona("reverseHelper");
	if (vehicle === "sedan-v1" && speed >= cap) return persona("redline");
	if (clean && distance >= 1500) {
		if (vehicle === "police") return persona("quietShift");
		if (vehicle === "su7" && speed < 130) return persona("ecoSu7");
		if (vehicle === "v800" && h && h.swaySeconds === 0) return persona("concierge");
	}
	if (distance >= 4e3) return persona("oldDriver");
	if (damagePct <= 5 && r.avoidedCount >= 1 && distance >= 1e3) return persona("cleanMaster");
	if (r.lastImpact === "guardrail" && collisionCount >= 2 && distance >= 1200) return persona("railPolisher");
	if (speed >= 210) return persona("speedDemon");
	if (speed < 130 && damagePct < 40) return persona("zenCruiser");
	return persona("joyrider");
}
// src/platform/storage/RecordsStore.ts
const judgeBests = [
	"judgeScore",
	"stageReached",
	"captureCount"
];
const key = "cd_records_v1";
const blank = () => ({
	version: 1,
	best: {
		score: null,
		distanceMeters: 0,
		avoided: 0
	},
	recent: []
});
const nonnegative = (value) => Number.isFinite(value) && value >= 0;
const validCount = (value) => value === void 0 || Number.isSafeInteger(value) && value >= 0;
function validJudge(item) {
	return validCount(item.judgeScore) && validCount(item.captureCount) && (item.stageReached === void 0 || [
		1,
		2,
		3,
		4
	].includes(item.stageReached)) && (item.exitedAt === void 0 || item.exitedAt === null || [
		10,
		20,
		30
	].includes(item.exitedAt));
}
function valid(item) {
	return !!item && typeof item.id === "string" && nonnegative(item.endedAt) && item.endedAt < 864e13 && Number.isInteger(item.score) && item.score >= 0 && item.score <= 100 && [
		"S",
		"A",
		"B",
		"C",
		"D"
	].includes(item.grade) && nonnegative(item.distanceMeters) && nonnegative(item.damagePct) && item.damagePct <= 100 && nonnegative(item.avoided) && nonnegative(item.incidents) && nonnegative(item.impacts) && (item.vehicle === void 0 || isPlayerVehicle(item.vehicle)) && (item.personaId === void 0 || isPersonaId(item.personaId)) && validJudge(item) && (item.newBests === void 0 || Array.isArray(item.newBests) && item.newBests.every((b) => judgeBests.includes(b))) && [
		"normal",
		"severe",
		"scrap",
		"arrested",
		"policeCrash",
		"exit"
	].includes(item.reason) && [
		null,
		"traffic",
		"debris",
		"guardrail",
		"unknown"
	].includes(item.lastImpact) && [
		null,
		"suddenBrake",
		"fallingCargo",
		"cutIn",
		"etrikeSwerve",
		"ebikeWeave",
		"wrongWay",
		"reversingCar",
		"nailBlowout",
		"slowBlockade",
		"tunnelAccident",
		"rearTruck",
		"slipperySkid",
		"pursuit"
	].includes(item.lastType);
}
function read(raw) {
	if (!raw) return blank();
	try {
		const { version, best, recent } = JSON.parse(raw);
		if (version !== 1 || !Array.isArray(recent) || !best || !(best.score === null || nonnegative(best.score) && best.score <= 100) || !(best.funScore === void 0 || nonnegative(best.funScore)) || !validJudge(best) || !nonnegative(best.distanceMeters) || !nonnegative(best.avoided)) return blank();
		return {
			version,
			best,
			recent: recent.filter(valid).slice(0, 10)
		};
	} catch {
		return blank();
	}
}
/** 只存稳定类型及数值，不写入回放、快照或本地化文案。浏览器拒绝读写时保留会话内摘要。 */
var RecordsStore = class {
	storage;
	records = blank();
	constructor(storage) {
		try {
			this.storage = storage ?? window.localStorage;
			this.records = read(this.storage.getItem(key));
			this.storage.setItem(key + "_probe", "1");
			this.storage.removeItem(key + "_probe");
		} catch {
			this.storage = void 0;
		}
	}
	get available() {
		return !!this.storage;
	}
	get snapshot() {
		return this.records;
	}
	finish(id, result, kind, endedAt = Date.now()) {
		if (kind !== "official" || result.score === null || !result.grade) return false;
		if (this.storage) try {
			this.records = read(this.storage.getItem(key));
		} catch {
			this.storage = void 0;
		}
		if (this.records.recent.some((r) => r.id === id)) return false;
		const summary = {
			id,
			endedAt,
			score: result.score,
			grade: result.grade,
			reason: result.reason,
			distanceMeters: result.distanceMeters,
			damagePct: result.damagePct,
			avoided: result.avoidedCount,
			incidents: result.incidents.length,
			lastType: result.incident?.type ?? null,
			impacts: result.collisionCount,
			lastImpact: result.lastImpact,
			...result.vehicle ? {
				vehicle: result.vehicle,
				personaId: pickArcadePersona(result).id
			} : {},
			...result.gameMode ? { gameMode: result.gameMode } : {},
			...result.funScore !== void 0 ? { funScore: result.funScore } : {},
			...result.topSpeedKmh !== void 0 ? { topSpeedKmh: result.topSpeedKmh } : {},
			...result.maxCombo !== void 0 ? { maxCombo: result.maxCombo } : {},
			...result.judgeScore !== void 0 ? {
				stageReached: result.stageReached,
				exitedAt: result.exitedAt,
				judgeScore: result.judgeScore,
				captureCount: result.captureCount
			} : {}
		};
		const best = this.records.best;
		const hasFunBest = summary.funScore !== void 0 || best.funScore !== void 0;
		const nextBest = {
			...best,
			score: Math.max(best.score ?? 0, summary.score),
			distanceMeters: Math.max(best.distanceMeters, summary.distanceMeters),
			avoided: Math.max(best.avoided, summary.avoided),
			...hasFunBest ? { funScore: Math.max(best.funScore ?? 0, summary.funScore ?? 0) } : {}
		};
		if (summary.judgeScore !== void 0) {
			summary.newBests = judgeBests.filter((k) => (summary[k] ?? 0) > (best[k] ?? 0));
			if (summary.stageReached !== void 0 && summary.stageReached > (best.stageReached ?? 0)) nextBest.stageReached = summary.stageReached;
			nextBest.judgeScore = Math.max(best.judgeScore ?? 0, summary.judgeScore);
			nextBest.captureCount = Math.max(best.captureCount ?? 0, summary.captureCount ?? 0);
		}
		this.records = {
			version: 1,
			recent: [summary, ...this.records.recent].slice(0, 10),
			best: nextBest
		};
		try {
			this.storage?.setItem(key, JSON.stringify(this.records));
		} catch {
			this.storage = void 0;
		}
		return true;
	}
};
// douyin-mini/build-src/AudioPool.ts
const SFX_FILES = {
	crash: "detail/assets/audio/crash.mp3",
	glassCrash: "detail/assets/audio/glass-crash.mp3",
	explosion: "detail/assets/audio/explosion.mp3",
	warn: "detail/assets/audio/warn.mp3",
	rewardSmash: "detail/assets/audio/reward-smash.mp3",
	rewardMiss: "detail/assets/audio/reward-miss.mp3",
	horn: "detail/assets/audio/horn.mp3",
	brakeSnap: "detail/assets/audio/brake-snap.mp3",
	brakeBeep: "detail/assets/audio/brake-beep.mp3",
	nailHiss: "detail/assets/audio/nail-hiss.mp3",
	blowout: "detail/assets/audio/blowout.mp3",
	skid: "detail/assets/audio/skid.mp3",
	frog: "detail/assets/audio/frog.mp3",
	capture: "detail/assets/audio/capture.mp3",
	cheer: "detail/assets/audio/cheer.mp3"
};
const VOICE_KEYS = [
	"exit",
	"voice-wanted",
	"voice-captured",
	"voice-escaped",
	"voice-pickup",
	"voice-endless",
	"voice-wrongway",
	"voice-brakefail",
	"voice-blowout",
	"voice-maxspeed"
];
const SPEED_EASTER_EGGS = {
	su7: [
		{
			speed: 100,
			key: "voice-su7-100"
		},
		{
			speed: 150,
			key: "voice-su7-150"
		},
		{
			speed: 180,
			key: "voice-su7-180"
		}
	],
	v800: [
		{
			speed: 100,
			key: "voice-v800-100"
		},
		{
			speed: 130,
			key: "voice-v800-130"
		},
		{
			speed: 150,
			key: "voice-v800-150"
		}
	]
};
const CRASH_EASTER_EGGS = {
	su7: "voice-su7-crash",
	v800: "voice-v800-crash"
};
const POOL_SIZE = 2;
/**
* 预制 44.1 kHz MP3 固定池化音频播放器（零 Web Audio 实时合成节点）。
* 每个音效最多创建 POOL_SIZE 个音频槽位并复播，彻底避免内存泄漏与 runtime-audio 拦截。
*/
var AudioPool = class {
	unlocked = false;
	bgmEnabled = true;
	active = false;
	ducked = false;
	bgm = null;
	engine = null;
	siren = null;
	pools = /* @__PURE__ */ new Map();
	warnedIds = /* @__PURE__ */ new Set();
	played = 0;
	lastRewardId = 0;
	lastExplosionId = 0;
	prevBrakeFailed = false;
	lastBrakeAlarmAt = -1e400;
	prevPunctured = false;
	prevBlowout = false;
	prevSkidding = false;
	lastHornAt = -1e400;
	lastShot = 0;
	lastItemTotal = 0;
	lastPickupVoiceAt = -1e400;
	lastWrongWayVoiceAt = -1e400;
	lastMaxSpeedVoiceAt = -1e400;
	lastCrashVoiceAt = -1e400;
	endlessSpoken = false;
	voiceAudio = null;
	voiceCache = /* @__PURE__ */ new Map();
	makeAudio(src, loop = false, volume = .5) {
		try {
			if (typeof Audio === "undefined") return null;
			const el = new Audio(src);
			el.loop = loop;
			el.volume = volume;
			return el;
		} catch {
			return null;
		}
	}
	ensureInit() {
		if (this.bgm) return;
		this.bgm = this.makeAudio("detail/assets/audio/bgm-loop.mp3", true, .34);
		this.engine = this.makeAudio("detail/assets/audio/engine-loop.mp3", true, .16);
		this.siren = this.makeAudio("detail/assets/audio/siren-loop.mp3", true, .24);
		for (const [key, src] of Object.entries(SFX_FILES)) {
			const items = [];
			for (let i = 0; i < POOL_SIZE; i++) {
				const a = this.makeAudio(src, false, .6);
				if (a) items.push(a);
			}
			this.pools.set(key, {
				items,
				cursor: 0
			});
		}
	}
	unlock() {
		this.ensureInit();
		this.unlocked = true;
		this.syncBgm();
	}
	setBgmEnabled(enabled) {
		this.bgmEnabled = enabled;
		this.syncBgm();
	}
	setBgmDucked(ducked) {
		this.ducked = ducked;
		this.syncBgm();
	}
	syncBgm() {
		if (!this.bgm || !this.unlocked) return;
		if (!(this.bgmEnabled && this.active)) {
			this.bgm.pause();
			return;
		}
		this.bgm.volume = this.ducked ? .14 : .34;
		if (this.bgm.paused) {
			const p = this.bgm.play();
			if (p && typeof p.catch === "function") p.catch(() => {});
		}
	}
	setActive(active) {
		this.active = active;
		if (!active) this.pauseLoops();
		else this.syncBgm();
	}
	pauseLoops() {
		try {
			this.bgm?.pause();
		} catch {}
		try {
			this.engine?.pause();
		} catch {}
		try {
			this.siren?.pause();
		} catch {}
	}
	reset() {
		this.warnedIds.clear();
		this.played = 0;
		this.lastRewardId = 0;
		this.lastExplosionId = 0;
		this.prevBrakeFailed = false;
		this.lastBrakeAlarmAt = -1e400;
		this.prevPunctured = false;
		this.prevBlowout = false;
		this.prevSkidding = false;
		this.lastHornAt = -1e400;
		this.lastShot = 0;
		this.lastItemTotal = 0;
		this.lastPickupVoiceAt = -1e400;
		this.lastWrongWayVoiceAt = -1e400;
		this.lastMaxSpeedVoiceAt = -1e400;
		this.lastCrashVoiceAt = -1e400;
		this.endlessSpoken = false;
		try {
			this.voiceAudio?.pause();
		} catch {}
		try {
			this.engine?.pause();
		} catch {}
		try {
			this.siren?.pause();
		} catch {}
	}
	speak(key, locale, volume = .85) {
		this.speakFile(`${key}-${locale === "en" ? "en" : "zh"}`, volume);
	}
	speakFile(id, volume = .9) {
		if (!this.unlocked || !this.active) return;
		let el = this.voiceCache.get(id);
		if (!el) {
			const created = this.makeAudio(`detail/assets/audio/${id}.mp3`, false, volume);
			if (!created) return;
			el = created;
			this.voiceCache.set(id, el);
		}
		try {
			if (this.voiceAudio && this.voiceAudio !== el) this.voiceAudio.pause();
			this.voiceAudio = el;
			el.volume = volume;
			el.currentTime = 0;
			const p = el.play();
			if (p && typeof p.catch === "function") p.catch(() => {});
		} catch {}
	}
	preloadVoices(locale) {
		const lang = locale === "en" ? "en" : "zh";
		for (const key of VOICE_KEYS) {
			const id = `${key}-${lang}`;
			if (!this.voiceCache.has(id)) {
				const el = this.makeAudio(`detail/assets/audio/${id}.mp3`, false, .85);
				if (el) this.voiceCache.set(id, el);
			}
		}
	}
	playSfx(key, volume = .55) {
		if (!this.unlocked || !this.active) return;
		const pool = this.pools.get(key);
		if (!pool || !pool.items.length) return;
		const audio = pool.items[pool.cursor % pool.items.length];
		pool.cursor++;
		try {
			audio.volume = Math.max(0, Math.min(1, volume));
			audio.currentTime = 0;
			const p = audio.play();
			if (p && typeof p.catch === "function") p.catch(() => {});
		} catch {}
	}
	update(state, warning, throttle, playerSiren = false, locale = "zh-CN") {
		if (!this.unlocked || !this.active || state.demo || state.replay) {
			try {
				this.engine?.pause();
			} catch {}
			try {
				this.siren?.pause();
			} catch {}
			return;
		}
		const now = state.realTime;
		while (this.played < state.impacts.length) {
			const hit = state.impacts[this.played++];
			const strength = Math.min(1, hit.peakImpulse / 14500);
			if (hit.appliedDamage >= 22) this.playSfx("glassCrash", .48 + strength * .4);
			else this.playSfx("crash", .36 + strength * .48);
			const crashVoice = CRASH_EASTER_EGGS[state.vehicle];
			if (crashVoice && hit.kind !== "debris" && now - this.lastCrashVoiceAt >= 4) {
				this.lastCrashVoiceAt = now;
				this.speakFile(crashVoice, .94);
			}
		}
		if (state.result || state.timeScale === 0) {
			try {
				this.engine?.pause();
			} catch {}
			try {
				this.siren?.pause();
			} catch {}
			this.setBgmDucked(true);
			return;
		}
		this.setBgmDucked(false);
		if (this.engine) {
			const spd = state.pose.speedKmh;
			const rate = Math.max(.6, Math.min(2, (.72 + spd / 220 * 1.15) * Math.max(.55, Math.sqrt(state.timeScale))));
			try {
				this.engine.playbackRate = rate;
				this.engine.volume = Math.min(.4, .08 + Math.min(1, spd / 160) * .16 + throttle * .12);
				if (this.engine.paused) {
					const p = this.engine.play();
					if (p && typeof p.catch === "function") p.catch(() => {});
				}
			} catch {}
		}
		if (this.siren) {
			const alert = state.policeAlert;
			const on = alert.status === "arresting" || alert.status === "arrested" || alert.status === "wanted" || playerSiren && state.vehicle === "police";
			try {
				if (on) {
					this.siren.volume = alert.status === "wanted" ? .2 : .28;
					this.siren.playbackRate = alert.status === "arresting" || alert.status === "arrested" ? 1.35 : 1;
					if (this.siren.paused) {
						const p = this.siren.play();
						if (p && typeof p.catch === "function") p.catch(() => {});
					}
				} else if (!this.siren.paused) this.siren.pause();
			} catch {}
		}
		const activeList = state.activeIncidents.length ? state.activeIncidents : state.incident?.outcome === "active" ? [state.incident] : [];
		for (const inc of activeList) {
			if (this.warnedIds.has(inc.id)) continue;
			this.warnedIds.add(inc.id);
			if (warning) this.playSfx("warn", .45);
		}
		if (state.traffic.find((car) => car.honking && !car.smashed) && now - this.lastHornAt >= .96) {
			this.lastHornAt = now;
			this.playSfx("horn", .46);
		}
		const brakeFailed = !!state.pose.brakeFailed;
		if (brakeFailed && !this.prevBrakeFailed) {
			this.playSfx("brakeSnap", .58);
			this.speak("voice-brakefail", locale);
			this.lastBrakeAlarmAt = now;
		} else if (brakeFailed && state.pose.speedKmh > 18 && now - this.lastBrakeAlarmAt >= 2.2) {
			this.playSfx("brakeBeep", .35);
			this.lastBrakeAlarmAt = now;
		}
		this.prevBrakeFailed = brakeFailed;
		const punctured = !!state.pose.nailPunctured;
		if (punctured && !this.prevPunctured) this.playSfx("nailHiss", .5);
		this.prevPunctured = punctured;
		const blowout = !!state.pose.tireBlowout;
		if (blowout && !this.prevBlowout) {
			this.playSfx("blowout", .72);
			this.speak("voice-blowout", locale);
		}
		this.prevBlowout = blowout;
		const skidding = !!state.pose.skidding;
		if (skidding && !this.prevSkidding) this.playSfx("skid", .55);
		this.prevSkidding = skidding;
		const eggList = SPEED_EASTER_EGGS[state.vehicle];
		if (eggList && !state.pose.reversing) for (let i = eggList.length - 1; i >= 0; i--) {
			const egg = eggList[i];
			if (state.pose.speedKmh >= egg.speed && !this.warnedIds.has(egg.key)) {
				for (let j = 0; j <= i; j++) this.warnedIds.add(eggList[j].key);
				this.speakFile(egg.key, .92);
				break;
			}
		}
		if (state.mode === "arcade") {
			const exit = nextExit(state.distanceMeters);
			if (exit && exit - state.distanceMeters <= 500 && !this.warnedIds.has("exit" + exit)) {
				this.warnedIds.add("exit" + exit);
				this.speak("exit", locale);
			}
			if (state.distanceMeters >= 3e4 && !this.endlessSpoken) {
				this.endlessSpoken = true;
				this.speak("voice-endless", locale);
			}
			if (state.wrongWayMeters >= 15 && now - this.lastWrongWayVoiceAt >= 8) {
				this.lastWrongWayVoiceAt = now;
				this.speak("voice-wrongway", locale);
			}
			const p = state.combat?.pursuit;
			if (p) {
				if (p.end === null && !this.warnedIds.has("wanted-" + p.id)) {
					this.warnedIds.add("wanted-" + p.id);
					this.speak("voice-wanted", locale);
				} else if (p.status === "capture" && !this.warnedIds.has(p.id)) {
					this.warnedIds.add(p.id);
					this.playSfx("capture", .72);
					this.speak("voice-captured", locale);
				} else if (p.status === "escaped" && !this.warnedIds.has("esc-" + p.id)) {
					this.warnedIds.add("esc-" + p.id);
					this.speak("voice-escaped", locale);
				}
			}
			const total = (state.combat?.slots ?? []).reduce((sum, s) => sum + (s?.count ?? 0), 0);
			if (total > this.lastItemTotal && now - this.lastPickupVoiceAt >= 6) {
				this.lastPickupVoiceAt = now;
				this.speak("voice-pickup", locale);
			}
			this.lastItemTotal = total;
			for (const shot of state.combat?.projectiles ?? []) if (this.lastShot < shot.id) {
				this.lastShot = shot.id;
				if (shot.kind === "frog") this.playSfx("frog", .35);
				else if (shot.kind === "emp") this.playSfx("explosion", .58);
				else this.playSfx("horn", .42);
			}
		}
		const exp = state.lastExplosion;
		if (exp && exp.id !== this.lastExplosionId) {
			this.lastExplosionId = exp.id;
			this.playSfx("explosion", .75);
		}
		const popup = state.arcade.popup;
		if (popup && popup.id !== this.lastRewardId) {
			this.lastRewardId = popup.id;
			if (popup.key === "bonusMaxSpeed" && now - this.lastMaxSpeedVoiceAt >= 15) {
				this.lastMaxSpeedVoiceAt = now;
				this.speak("voice-maxspeed", locale);
			}
			this.playSfx(popup.tone === "smash" ? "rewardSmash" : "rewardMiss", .42);
		}
	}
	dispose() {
		this.pauseLoops();
		try {
			this.voiceAudio?.pause();
		} catch {}
		this.voiceAudio = null;
		this.voiceCache.clear();
		this.bgm = null;
		this.engine = null;
		this.siren = null;
		this.pools.clear();
	}
};
// douyin-mini/build-src/CloudStorage.ts
const DEFAULT_ARCHIVE = () => ({
	version: 1,
	locale: "zh-CN",
	vehicle: "sedan-v1",
	bgm: true,
	warning: true,
	distanceHint: false,
	laneAssist: false,
	slowMode: "manual",
	records: {
		version: 1,
		best: {
			score: null,
			distanceMeters: 0,
			avoided: 0
		},
		recent: []
	}
});
/**
* 抖音小站云存档封装：统一走 dy.loadArchive / dy.saveArchive，失败或模拟器未实现时平滑降级内存状态。
*/
var CloudStorage = class {
	data = DEFAULT_ARCHIVE();
	loaded = false;
	dirty = false;
	get snapshot() {
		return this.data;
	}
	async load() {
		if (this.loaded) return this.data;
		this.loaded = true;
		try {
			const d = globalThis.dy;
			if (d && typeof d.loadArchive === "function") {
				const res = await d.loadArchive();
				if (res && res.ok && res.exist && typeof res.archive === "string" && !this.dirty) {
					const obj = JSON.parse(res.archive);
					this.data = {
						...DEFAULT_ARCHIVE(),
						...obj,
						records: obj.records && Array.isArray(obj.records.recent) ? obj.records : this.data.records
					};
				}
			}
		} catch {}
		return this.data;
	}
	patch(next) {
		this.dirty = true;
		this.data = {
			...this.data,
			...next
		};
		this.save();
	}
	async save() {
		try {
			const d = globalThis.dy;
			if (d && typeof d.saveArchive === "function") await d.saveArchive(JSON.stringify(this.data));
		} catch {}
	}
};
export { AudioPool, CloudStorage, EXIT_CONFIRM_METERS, HIGHWAY_SPEC, HighwayPhysicsAdapter, PLAYER_VEHICLES, RecordsStore, SeededRandom, Simulation, TOTAL_ROAD_WIDTH, TrafficSystem, WRONG_WAY_LIMIT_METERS, getForwardLaneCenterX, isPersonaId, isPlayerVehicle, nextExit, pickArcadePersona, randomSeed };
