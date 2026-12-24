# 临界车距 · Critical Distance — AI Agent 复刻指南

**文档版本**：v1.0（基于仓库 `v1.0.0` 实际源码整理）
**目标读者**：需要从零搭建或完整复刻本项目的 AI Coding Agent
**项目本质**：一款基于 TypeScript + Vite + Three.js + `@xviewer.js/core` + Rapier3D (WASM) 的静态部署高速公路驾驶与事故应急处置游戏，支持零外链离线运行、中英双语、4 款玩家车型、7 类险情、实时三面后视镜、30 Hz 录像回放、任意险情物理快照重试与纯 Web Audio 合成音效。

> [!IMPORTANT]
> 本文档以当前仓库**真实源码**为准（已包含较早期 `doc/architecture.md` 之后演进的街机模式、4 车型、7 险情、执法规则、45 个称号、合成 BGM、Vite 兼容插件等）。复刻时请优先依据本文档的契约与参数表。

---

## 1. 产品概览与七条不可违背的铁律

### 1.1 核心玩法与模式

| 维度 | 说明 |
| --- | --- |
| 游戏模式 | 只有一种：`arcade`（极速狂飙）。`?mode=classic` 为仅供自动化测试使用的内部开关，不对玩家开放 |
| 启动接管 | 首页播放 80 km/h 自动巡航演示（`demo=true`）；点击开始后以 80 km/h 无缝接管（重置时钟、里程、车损、事件、快照） |
| 玩家车型 | `sedan-v1`（经典轿车 180 km/h）、`police`（警车 260 km/h）、`su7`（小米 SU7 320 km/h）、`v800`（尊界 V800 220 km/h，>150 km/h 摇摆 + 踩一次刹车即断刹） |
| 险情类型 | Classic 3 类（急刹/加塞/掉货）+ Arcade 追加 4 类（三轮乱并线/外卖电驴蛇形/逆行/行车道倒车） |
| 道路与执法 | 双向 6 车道 + 应急车道 + 2.4 m 中央隔离带；每 800 m 循环切换平原/山区/城郊（含桥梁与隧道）；最右应急车道行驶巡逻警车（72 km/h，碰到立即结束）；连续逆行 2000 m 逮捕 |
| 复盘闭环 | 严重撞击特写（可跳过）→ 结算页（3D 可旋转车损展台 + 评分/趣味统计 + 驾驶称号）→ 时间轴 → 最后一次险情回放（0.25×/0.5×/1×）→ 任意险情独立物理快照重试（`Practice` 会话） |
| 离线与部署 | 纯静态站点（`base: './'`），支持子目录部署；所有模型、贴图、字体、解码器均站内托管，音效与 BGM 全部 Web Audio 合成 |

### 1.2 七条架构铁律（复刻时严禁违反）

1. **模拟是唯一事实来源**：车速、里程、车损、险情结果只由 `src/core/Simulation.ts` 算出。HUD 数字车速与驾驶舱 Canvas 仪表读取同一个 `speedKmh`。
2. **视图只读**：渲染层（`src/render/`）每帧只从 `SimReadonlyState` 读状态并插值写入 Three.js 对象；状态源在实时模拟与回放采样之间无缝切换，渲染层不感知差异。
3. **严格分层依赖（由 ESLint 强制）**：
   - `src/core/**` 严禁 import `three`、`@xviewer.js/*`、`render/`、`ui/`。
   - `src/ui/**` 严禁 import `three`、`@xviewer.js/*`、`core/`；只能通过 `src/app/`（`UIStore`、`AppCommands`）与 `src/platform/` 通信。
4. **右手坐标系约定**：前进方向 **`-Z`**，右侧 **`+X`**，上方 **`+Y`**。道路全局沿路里程 **`s = originOffsetZ - z`**，正向驾驶时 `s` 单调递增、`z` 递减。
5. **固定步长与确定性**：物理步长固定 **`1/60 s`**，随机性全部经由 `SeededRandom`（mulberry32）。同种子 + 同输入序列必须可复现相同事件序列。
6. **画质不碰模拟**：`QualityManager` 只修改 DPR、阴影贴图、后视镜分辨率/刷新间隔、视距与近车精细模型距离；严禁修改车流数量、物理步长、险情频率。
7. **正式记录单次写入与练习隔离**：`EndConditionResolver` 确保同一固定步内仅锁死一个终局原因；只有 `official` 且计分的会话能写入 `localStorage`；`practice` 使用独立 `PhysicsAdapter` 与 `Simulation` 实例，结束或退出绝不污染原局结果。

---

## 2. 技术栈、依赖版本与构建踩坑修复

### 2.1 运行环境与精确依赖（`package.json`）

- Node.js 24 / npm 11（支持 ES2022、WebGL 2、WebAssembly、ES Modules）

| 包名 | 锁定版本 | 类型 | 用途 |
| --- | --- | --- | --- |
| `three` | `0.187.0` | dependencies | 3D 渲染内核（与 xviewer peer `>=0.181.0` 配套） |
| `@xviewer.js/core` | `1.0.7` | dependencies | Viewer 生命周期、组件调度、ResourceManager、CompileManager、PerformanceMonitor |
| `@dimforge/rapier3d-compat` | `0.21.0` | dependencies | WASM 刚体物理、`DynamicRayCastVehicleController`、原生快照 |
| `vite` | `8.4.4` | devDependencies | 构建工具（Rolldown 内核） |
| `typescript` | `5.9.3` | devDependencies | 类型检查 |
| `vitest` | `^5.1.2` | devDependencies | 单元测试与确定性回归 |
| `playwright` | `1.63.0` | devDependencies | E2E 验收、多视口布局、性能采样 |
| `eslint` / `typescript-eslint` | `^10.17.0` / `^8.76.0` | devDependencies | 代码规范与分层依赖红线 |

> [!WARNING]
> 不要使用 `^` 浮动升级 `@xviewer.js/core`、`three` 或 `@dimforge/rapier3d-compat`；`three` 所有 addons 必须来自同一包。

### 2.2 `vite.config.ts` 必配的两个兼容插件

1. **`xviewerCompatPlugin`（`enforce: 'pre'`，匹配 `@xviewer.js`）**：
   - 将源码内置默认值 `https://www.gstatic.com/draco/v1/decoders/` 替换为 `'./vendor/draco/'`，杜绝外链残留。
   - 修复 Vite 8（Rolldown）tree-shaking 误删类外静态赋值的问题：把 `PropertyManager._classMap = new Map();` 和 `PropertyManager._propertyMap = new Map();` 移入 `class PropertyManager {` 内部作为 ES2022 `static` 字段。
2. **`dedupeThreeDecodersPlugin`（`enforce: 'pre'`，匹配 `DRACOLoader.js` 与 `KTX2Loader.js`）**：
   - 将 7 处 `new URL('../libs/draco|basis/...', import.meta.url).toString()` 替换为 `'./vendor/draco/...'` 或 `'./vendor/basis/...'`，防止 Vite 把约 1.9 MB 解码器重复打进 `dist/assets/`。
3. **构建输出配置**：
   - `base: './'`（支持子目录部署）
   - `build.target: 'es2022'`, `sourcemap: false`, `chunkSizeWarningLimit: 1800`
   - `manualChunks` 拆分 `vendor-three`、`vendor-xviewer`、`vendor-rapier`

### 2.3 `tsconfig.json` 与 `eslint.config.js`

- `tsconfig.json` 关键项：`target: "ES2022"`、`useDefineForClassFields: true`、`moduleResolution: "bundler"`、`allowImportingTsExtensions: true`、`noEmit: true`、`strict: true`、`noUnusedLocals: true`、`noUnusedParameters: true`、`noFallthroughCasesInSwitch: true`、`noUncheckedIndexedAccess: true`、`experimentalDecorators: true`。
- `eslint.config.js`：用 `no-restricted-imports` 强制执行 §1.2 第 3 条的红线，并忽略 `dist/**`、`node_modules/**`、`public/**`、`ui/**`、`output/**`。

### 2.4 离线检查与打包脚本（`scripts/`）

- `npm run build` 流程：`tsc --noEmit && vite build && node scripts/check-offline.mjs`
- `scripts/check-offline.mjs` 必须校验：
  1. `dist/assets/manifest.json` 内每条资源的 `id` 唯一、`path` 为合法相对路径、`licenseId` 有对应许可文件且非空、文件字节数与 `bytes` 一致。
  2. 所有 `gltf`（GLB）文件头为 `glTF`、长度匹配 `bytes`，且 `buffers` / `images` 不含外部 `uri`（仅允许 `data:` 或内嵌）。
  3. 所有文本产物（`.html/.js/.mjs/.cjs/.css/.json/.svg`）不得包含调试句柄 `__M0_DEBUG__`、`prepareDrive`、`readDrive(`。
  4. 扫描禁用 CDN 黑名单（`gstatic.com/draco`、`jsdelivr`、`unpkg`、`fonts.googleapis`、`fonts.gstatic`、`cdnjs`、`raw.githubusercontent`）以及不在白名单内的 `http(s)://` URL。
- `scripts/package.mjs`：复用 `three/addons/libs/fflate.module.js` 的 `zipSync` 打包 `dist/` 到 `output/critical-distance-v1.zip`，并用 `unzipSync` 逐文件回验字节一致性与输出 SHA-256。
- `scripts/sync-vendor.mjs`：从 `node_modules/three/examples/jsm/libs/` 同步 Draco 与 Basis 解码器到 `public/vendor/`。
- `scripts/update-manifest.mjs`：重新计算 `public/assets/manifest.json` 中各文件的精确 `bytes`。

---

## 3. 目录结构与模块职责

```text
/
├─ index.html                         页面骨架、首屏关键内联 CSS、全套 DOM 覆盖层
├─ vite.config.ts                     xviewer 兼容插件 + 解码器去重 + 分包
├─ tsconfig.json / eslint.config.js   严格 TS 与分层依赖红线
├─ public/
│  ├─ favicon.svg / README.txt
│  ├─ assets/manifest.json            21 项站内资源清单（路径/分组/降级/字节/许可）
│  ├─ assets/fonts/                   ChakraPetch-BoldItalic.ttf, SemiBold.ttf, OFL.txt
│  ├─ assets/models/                  player-sedan-{draco,mobile}.glb, traffic-sedan.glb, traffic-truck-{draco,mobile}.glb
│  ├─ assets/textures/                day-sky, country-light, asphalt, asphalt-normal, embankment, roadside-trees (.webp)
│  ├─ locales/                        zh-CN.json, en.json（键集与 {param} 占位符必须严格一致）
│  ├─ vendor/draco/ & vendor/basis/   站内 WASM 解码器
│  └─ licenses/                       ASSETS.md, Apache-2.0.txt, CC-BY-4.0.txt, three-MIT.txt, xviewer-MIT.txt
├─ scripts/
│  ├─ check-offline.mjs               构建后离线与合规扫描
│  ├─ package.mjs                     ZIP 打包与回验
│  ├─ sync-vendor.mjs                 同步解码器
│  ├─ update-manifest.mjs             更新 manifest 字节数
│  └─ art/                            离线素材再制作脚本（sedans.mjs, textures.mjs；独立 package.json）
├─ src/
│  ├─ main.ts                         启动入口：解析 URL 参数、加载语言/清单/Rapier/Viewer、挂载组件、DEV 调试句柄
│  ├─ app/
│  │  ├─ DriveSession.ts              串联 official / practice / replay / highlight 会话，统一结算入口 finish()
│  │  └─ UIStore.ts                   发布订阅状态仓库 HudSnapshot 与 AppCommands 契约
│  ├─ core/                           【纯逻辑层，禁止 three/xviewer/render/ui】
│  │  ├─ types.ts                     Vec3, Quat, CargoPose, WheelPose, VehiclePose, ControlInput, VehicleSpec, DEFAULT_SEDAN_SPEC
│  │  ├─ model.ts                     Damage, SlowMode, GameMode, ScenarioType, Incident, Result, ArcadeStats, RewardPopup
│  │  ├─ PlayerVehicles.ts            4 款玩家车型参数表 + WRONG_WAY_LIMIT_METERS (2000)
│  │  ├─ SimClock.ts                  固定 1/60s 累加时钟
│  │  ├─ Simulation.ts                核心模拟编排（步进、浮动原点、快照、练习副本、复位、只读态）
│  │  ├─ rng/SeededRandom.ts          mulberry32 可复现 PRNG
│  │  ├─ world/HighwayConfig.ts       道路宽度与车道中心坐标公式
│  │  ├─ world/BiomeTimeline.ts       平原/山区/城郊循环与权重混合
│  │  ├─ physics/DriveControls.ts     倒挡状态机、尊界 V800 断刹与高速摇摆逻辑
│  │  ├─ physics/PhysicsAdapter.ts    物理抽象接口与快照/碰撞类型
│  │  ├─ physics/RapierAdapter.ts     Rapier 0.21 射线车辆、动态货物、运动学车流、快照恢复
│  │  ├─ traffic/VehicleKinds.ts      9 种车种参数与路段配比
│  │  ├─ traffic/TrafficSystem.ts     IDM 跟车、简化 MOBIL 变道、摇摆、高抛/撞偏反馈、雾外回收
│  │  ├─ scenarios/types.ts           ScenarioDef / ScenarioInstance / TrafficOverride / WorldQuery
│  │  ├─ scenarios/DifficultyCurve.ts 按已完成险情数提升车流上限与缩短最小间隔
│  │  ├─ scenarios/encounter.ts       车道识别、视锥与遮挡射线、fog-out 调车 approach()、通用遇险封装
│  │  ├─ scenarios/suddenBrake.ts     A：前车急刹
│  │  ├─ scenarios/cutIn.ts           B：旁车加塞
│  │  ├─ scenarios/fallingCargo.ts    C：货车掉落货物
│  │  ├─ scenarios/chineseRoad.ts     M/N/O/P：三轮乱并/电驴蛇形/逆行/行车道倒车
│  │  ├─ scenarios/ScenarioScheduler.ts 调度器（轮换去重、冷却、首轮排除高危、练习定点恢复）
│  │  ├─ damage/ImpactAggregator.ts   同目标时间窗合并、峰值迁移、乘员舱权重
│  │  ├─ damage/DamageModel.ts        冲量转车损公式、Arcade 减免与封顶
│  │  ├─ damage/EndConditionResolver.ts 单次终局结算锁
│  │  ├─ scoring/grades.ts            S/A/B/C/D 边界
│  │  ├─ scoring/ScoringEngine.ts     纯函数五项评分 + Arcade justiceBonus + Deductions
│  │  ├─ scoring/ArcadeRewards.ts     速度带倍率、擦肩超车、违规清理奖励与连击
│  │  ├─ scoring/DrivingHighlights.ts 物理步累积高光（倒车/逆行/断刹/摇摆/脱困三步）
│  │  ├─ scoring/ArcadePersonas.ts    45 个驾驶称号判定与文本键映射
│  │  ├─ record/FrameRing.ts          零 GC 紧凑 TypedArray 环形缓冲、thinClip 稀疏压缩、快照存储
│  │  ├─ record/Recorder.ts           协调 frameRing / clip / snapshots
│  │  └─ record/traceRisk.ts          首次险情前撞车时的风险回溯提取
│  ├─ platform/
│  │  ├─ assets/AssetPipeline.ts      加载与校验 manifest.json（同源相对路径约束）
│  │  ├─ i18n/I18n.ts                 加载与校验双语 JSON、内置启动兜底文案、DOM 批量替换
│  │  ├─ input/InputSystem.ts         键盘 + 触屏 PointerEvents 合并、75ms tap 缓冲、边沿动作
│  │  ├─ storage/RecordsStore.ts      cd_records_v1 持久化、校验、10 条上限、内存降级
│  │  ├─ audio/AudioEngine.ts         引擎/风噪/胎噪/HRTF 超车/撞击/爆炸/预警/奖励纯合成
│  │  └─ audio/BgmEngine.ts           124 BPM 16 步 Synthwave 常驻节点合成 BGM
│  ├─ render/                         【xviewer + three.js 层】
│  │  ├─ components/PipelineComponents.ts  xviewer Component 管线（order 0/10/30/40/85/90）
│  │  ├─ quality/QualityManager.ts    Q0–Q3 档位、30 FPS 滞回升降档、3s 过载观察窗
│  │  ├─ camera/CameraRig.ts          跟车/驾驶舱 0.3s 插值、倒车俯视、撞击特写
│  │  ├─ mirrors/MirrorSystem.ts      三面镜离屏 RenderTarget、水平翻转 scissor 合成、车门侧镜纹理
│  │  ├─ effects/BodyDamage.ts        着色器驱动四区凹陷、漆面划痕、粗糙度与玻璃裂纹
│  │  ├─ effects/PaintReflections.ts  GLSL 近似近处树带/护栏/隧道灯带车漆反射
│  │  ├─ effects/CollisionEffects.ts  确定性碎片、白热闪核、火球、冲击波环与烟团
│  │  ├─ effects/SpeedFx.ts           3D 气流线（Layer 3）、伸缩缝震感、超车侧推、隧道过冲、单通道径向模糊
│  │  └─ views/
│  │     ├─ CarView.ts / SedanRig.ts / SedanDisplays.ts / PoliceCar.ts / vehicleGlass.ts
│  │     ├─ vehicles/{PlayerBody,Coachwork,AlloyWheel}.ts  SU7 与 V800 程序化放样车身与轮毂
│  │     ├─ HighwayView.ts / Pavement.ts / RoadFurniture.ts / Terrain.ts / Scenery.ts / Crossings.ts / StaticBatch.ts
│  │     ├─ Landscape.ts / Daylight.ts  分离天空球与 PMREM、skyHaze 地平线融合
│  │     ├─ TrafficView.ts / TrafficModels.ts / ExtraTrafficMeshes.ts
│  │     └─ Showroom.ts               结算页单 WebGL 上下文展台 + DOM 四区锚点投影
│  └─ ui/                             【原生 DOM + CSS 层，禁止 three/xviewer/core】
│     ├─ GameHud.ts                   首页选车、HUD 数值刷新、触屏踏板、设置/操作/历史 dialog
│     ├─ ReviewScreens.ts             结算/称号/车损卡/时间轴/回放控制/练习对比
│     ├─ PerfOverlay.ts               ?perf=1 采样面板
│     ├─ icons.ts                     24×24 线性 SVG 图标库
│     └─ styles/{tokens,hud,screens,review}.css
└─ tests/
   ├─ unit/                           12 个单元测试文件（物理/时钟/驾驶/险情/称号/趣味/双语/视觉/记录/画质）
   ├─ support/                        layout.mjs, pilot.ts
   └─ e2e/                            acceptance, benchmark, endurance, layout, sequence, vehicles
```

---

## 4. 启动流程、帧流水线与状态机

### 4.1 URL 启动参数与本地存储键

| 参数 | 取值 | 作用 |
| --- | --- | --- |
| `?seed=` | 非负整数 | 固定随机种子（`>>> 0`） |
| `?scenario=` | `a`/`suddenbrake`, `b`/`cutin`, `c`/`fallingcargo`, `m`/`etrikeswerve`, `n`/`ebikeweave`, `o`/`wrongway`, `p`/`reversingcar` | 强制调度指定险情 |
| `?mode=` | `classic`/`safety`, `arcade`/`fun` | 指定模式（默认 `arcade`） |
| `?vehicle=` | `sedan-v1`, `police`, `su7`, `v800` | 指定初始车型 |
| `?perf=1` | `1` | 挂载性能采样悬浮窗 `PerfOverlay` |

本地存储（`localStorage`，均需 `try/catch` 降级）：
- `cd_locale_v1`：`'zh-CN' | 'en'`
- `cd_assists_v1`：`{ warning, distanceHint, laneAssist, reducedMotion, bgm, gameMode, slowMode, vehicle }`
- `cd_records_v1`：`Records`（见 §7.4）

### 4.2 启动顺序（`src/main.ts`）

1. 解析 URL 参数 → 实例化 `UIStore`, `I18n`, `AssetPipeline`, `InputSystem`, `QualityManager`, `CameraRig`, `AudioEngine`, `DriveSession`, `GameHud`。
2. 从 `cd_assists_v1` 恢复辅助设置与车型（URL `?mode` 与 `?vehicle` 优先级更高）。
3. **关键加载（失败阻断并显示重试页）**：`i18n.loadAll('./locales')` → `assets.loadManifest('./assets/manifest.json')`。
4. 并行启动 `loadLandscape(...)` 贴图加载与动态 `import('./core/physics/RapierAdapter')`（避免 4 MB WASM 阻塞首屏进度条）。
5. 初始化 `Simulation`，`await activeSim.init(80)`，进入首页演示 `activeSim.startDemo(initialSeed)`。
6. 创建 `Viewer`（`Orientation.AUTO`、`ACESFilmicToneMapping`、`toneMappingExposure: 1.05`、`dracoPath: './vendor/draco/'`、`basisPath: './vendor/basis/'`、`resolveURL` 相对 `document.baseURI`、`antialias: !isMobile || maxPixels <= 1920*1080`）。`viewer.camera.layers.enable(3)`；`shadowMap.type = THREE.PCFShadowMap`。
7. 构建 `daylight`、并行加载主车/交通车/移动简模 GLB（失败自动回退程序化模型，不阻断开玩）。
8. 装配 `MirrorSystem` 与 `quality.onChange(...)` 联动，预编译驾驶舱（`carView.warmCockpit`）与后视镜车模着色器（`mirrors.prepareTraffic`）。
9. 绑定 `input.attach(window)`、首次交互解锁音频、按 `M` 切换 BGM、`visibilitychange` 自动挂起音频与暂停对局。
10. 注册 xviewer 组件并 `viewer.start()`。**仅在 `import.meta.env.DEV` 下**挂载 `window.__M0_DEBUG__`。

### 4.3 `SimClock` 与每帧组件执行顺序

`SimClock`：
- `step = 1/60`, `maxFrameDt = 0.1`, `maxSubSteps = 5`
- `timeScale <= 0` 直接返回当前插值系数 `accumulator / step`
- 若 `subSteps === maxSubSteps && accumulator > step`，将 `accumulator` 压回 `step * 0.5` 防死亡螺旋。

xviewer 组件顺序（`PipelineComponents.ts`）：

| `order` | 组件 | 生命周期 | 职责 |
| ---: | --- | --- | --- |
| `0` | `InputComponent` | `update` | 采样 `InputSystem`，分发 `switchView`/`slowmo`/`recover`/`pause` 边沿动作 |
| `10` | `SimulationComponent` | `update(dt)` | 非暂停/非结算时写入输入，推进 `session.update(dt, throttle)` |
| `30` | `PresenterComponent` | `update(dt)` | 同步车道辅助线、主车姿态与损伤、碰撞特效、`SpeedFx`、道路段、车流、光照、`quality.recordFrame(dt)`；车速整数变化/状态边沿/10 Hz 节流推送 `UIStore` |
| `40` | `CameraRigComponent` | `update(dt)` | 跟车/驾驶舱/特写机位 + `SpeedFx.applyCameraMotion` + 撞击抖动 |
| `85` | `SpeedPostComponent` | `render` | Q2+ 且高速驾驶时对帧缓冲执行单通道径向动态模糊 + 色差暗角（**在后视镜之前**，防止模糊镜面） |
| `90` | `MirrorComponent` | `render` | 结算态且有分非回放/特写/练习时绘制 `Showroom`；否则在驾驶/回放态渲染三面实时后视镜 |
| 辅助 | `PerformanceMonitor` | 300ms×8 窗 | 仅在非暂停/非结算/非加载/页面可见时向 `quality.observe(±1)` 发升降档信号 |

### 4.4 游戏状态机

```mermaid
stateDiagram-v2
    [*] --> Loading
    Loading --> LoadError: 语言包或 manifest 失败
    LoadError --> Loading: 重试(reload)
    Loading --> Home: 初始化完成(demo=true)
    Home --> Driving: startDrive (80km/h 无缝接管)
    Driving --> Paused: Esc / 暂停 / 切后台
    Paused --> Driving: 继续
    Paused --> Result: 结束并结算
    Driving --> CrashHighlight: severeImpact && !practice && 非执法
    Driving --> Result: scrap / 执法 / 主动结束
    CrashHighlight --> Result: 播完(回看1.35s+0.38s尾巴)或跳过
    Result --> Timeline: 展开时间轴
    Result --> Replay: 回放最后一次险情/撞击
    Replay --> Result: 退出回放
    Timeline --> Practice: retryIncident(id) 独立物理副本
    Practice --> PracticeResult: 险情结束或主动结束
    PracticeResult --> Practice: 再试一次
    PracticeResult --> Result: 返回原结算
    Result --> Driving: 再来一局
    Result --> Home: 返回首页
```

> [!NOTE]
> `home` 态运行的是 `demo` 自动巡航（不计里程/车损/险情）；切车 `setVehicle()` 仅在 `home && !loading` 生效。`recoverVehicle()`（`R` 键）带 600 ms 冷却，摆正车辆到净空最充足的正向车道（`0/1/2`，避开应急车道警车），保留里程、车损与断刹故障。

---

## 5. 核心子系统精确规范

### 5.1 玩家车型参数（`src/core/PlayerVehicles.ts`）

基于 `DEFAULT_SEDAN_SPEC`（`wheelRadius=0.34`, `suspensionRestLength=0.32`, `suspensionStiffness=30`, `suspensionCompression=4.4`, `suspensionRelaxation=4.8`, `maxSuspensionTravel=0.22`, `maxSuspensionForce=28000`, `frictionSlip=1.8`, `sideFrictionStiffness=1.5`, `maxBrakeForce=110`, `maxSteerRad=0.42`）覆写：

| `id` | 质量 kg | 尺寸 W×H×L (m) | 半轴距 / 半轮距 / 轮半径 | 最大动力 / 制动 | 极速 km/h | 特殊物理规则 |
| --- | ---: | --- | --- | --- | ---: | --- |
| `sedan-v1` | 1200 | 1.80×0.70×4.40 | 1.45 / 0.86 / 0.34 | 5400 / 110 | 180 | 默认基准（`player-sedan-draco.glb`） |
| `police` | 1200 | 1.80×0.70×4.40 | 1.45 / 0.86 / 0.34 | 6100 / 125 | 260 | 红蓝警灯与警用涂装，仍受逆行/巡逻执法约束 |
| `su7` | 1550 | 1.96×0.70×5.00 | 1.535 / 0.827 / 0.382 | 10600 / 185 | 320 | `maxSteerRad=0.49`, `steeringResponse=1.5`, `highSpeedSteerScale=1.22`, `frictionSlip=2.25`, `sideFrictionStiffness=1.8` |
| `v800` | 1950 | 2.00×0.92×5.50 | 1.78（`axleCenterZ=-0.08`）/ 0.84 / 0.409 | 9400 / 110 | 220 | `swayAboveKmh=150`（超速左右正弦摇摆）；`fragileBrakes=true`（踩刹车 >0.05 永久断刹，无法制动和倒车） |

### 5.2 Rapier 物理适配器与控制状态机（`RapierAdapter.ts` + `DriveControls.ts`）

- **路面与护栏**：单个 fixed 刚体（`y=-0.5`），宽 `TOTAL_ROAD_WIDTH+30`、长 `5000`。护栏为同一刚体上的 collider 1 和 2（`x = medianWidth/2 - 0.1` 与 `TOTAL_ROAD_WIDTH/2 + 0.1`，高 4.4 m，摩擦 0.05）。
- **底盘与车轮**：`setCcdEnabled(true)`、`setCanSleep(false)`、`linearDamping=0.04`、`angularDamping=0.55`、`friction=0.4`、`restitution=0.1`。`controller.indexUpAxis = 1`、`controller.setIndexForwardAxis = 2`。四轮顺序：`0 FL, 1 FR, 2 RL, 3 RR`，挂点 `y = -chassisHeight * 0.22`，`directionCs=(0,-1,0)`，`axleCs=(-1,0,0)`。
- **关键符号约定**：
  - `input.steer`：`-1` 左转，`+1` 右转；Rapier `targetSteer = -steer * effectiveMaxSteer + sway`。
  - 因 `indexForwardAxis = 2`（`+Z`），向 **`-Z`** 加速时 **`enginePerWheel` 取负值**。后轮驱动（索引 2、3），四轮制动前 65% 后 35%。
  - 每次 `setVehicleControls` **必须先 `chassisBody.resetForces(true)`** 再施加气动阻力与高速下压力（因为 Rapier `addForce` 跨步持久化）。
- **倒挡与故障（`DriveControls`）**：
  - `REVERSE_LIMIT_MS = 32 / 3.6`。
  - 刹停（`forwardSpeedMs <= 0.25`）且持续踩刹车 `pedal > 0.5 && throttle < 0.05`：行进中踩住需延时 `1.5s`，停车后重新踩下只需 `0.3s`，防急刹误挂 R。
  - `fragileBrakes` 车型只要 `pedal > 0.05` 即锁死 `brakeFailed = true`，此后 `brake = 0` 且无法挂 R。
  - `swayAboveKmh` 超速时叠加余弦转向扰动 `sway`，并在无玩家转向时微量修正航向偏差。
- **纵向限速**：每步 `world.step()` 后仅截断前向/倒车纵向速度（保留撞击反弹的横向与负向冲量）。
- **运动学车流同步（`syncTraffic`）**：仅同步正向车（`direction > 0`）、未撞飞、未超出 `max(150, |v|*3.5)` 的车辆；**Arcade 模式下跳过 `car.rogue` 车辆**（`softRogue=true`），改由 `Simulation.fixedStep` 做软碰撞扫描以触发高抛撞飞与低车损。车辆被回收跳变 > 1 m 时先直接 `setTranslation`，防运动学刚体一步横穿玩家。
- **碰撞上报（`getImpacts`）**：遍历 `contactPairsWith(chassisCollider)`，忽略地面；过滤 `impulse <= 100`（但 **`userData === 'police'` 轻擦即使 `touching || impulse > 0` 也要上报**）。部位判定用主接触点 `localContactPoint` 与法线 `|normal.x| > |normal.z|` 归入 `front / rear / left / right`。
- **快照与恢复（关键陷阱）**：`world.takeSnapshot()` **不会序列化 `DynamicRayCastVehicleController`**！`restoreSnapshot` 必须重新 `attachVehicleController(spec)`，并按 `isFixed()` 重建 `groundBody` 与 `guardrailHandles`（collider index ≥ 1），以及恢复 `controls`、`trafficHandles`、`cargoHandle`。
- **浮动原点**：当 `|pose.position.z| >= 2000` 时，遍历所有非 fixed 刚体平移 `shiftZ = -pose.position.z`，同步累加 `originOffsetZ += shiftZ`。
- **侧翻检测**：`upY = 1 - 2*(x*x + z*z) < 0.55` 或 `y < -0.5` 或 `y > 4.5` 持续 `0.35s` 标记 `flipped = true`。

### 5.3 道路与生物群系（`HighwayConfig.ts` + `BiomeTimeline.ts`）

- 道路常量：`laneWidth = 3.75`、`lanesPerDirection = 3`、`emergencyLaneWidth = 3.0`、`medianWidth = 2.4`、`chunkLength = 200`、`chunksAhead = 7`、`chunksBehind = 3`、`floatingOriginThreshold = 2000`。
- 单向车行道宽：`CARRIAGEWAY_WIDTH = 3 * 3.75 + 3.0 = 14.25 m`；总宽：`TOTAL_ROAD_WIDTH = 2.4 + 28.5 = 30.9 m`。
- 车道中心 X：
  - 正向（`+X` 侧）：`lane 0/1/2` → `1.2 + (lane + 0.5) * 3.75`；`lane 3`（应急车道）→ `1.2 + 11.25 + 1.5 = 13.95 m`。
  - 对向（`-X` 侧）：`-getForwardLaneCenterX(lane)`。
- 生物群系循环：`BIOMES = ['plain', 'mountain', 'suburb']`，每段长 `BIOME_LENGTH = 4 * 200 = 800 m`（总循环 2400 m = 12 个路块）。全部按绝对里程 `s` 取样，边界 200 m 用 smoothstep 混合权重。

### 5.4 车流与 9 种车种（`TrafficSystem.ts` + `VehicleKinds.ts`）

| `kind` | 尺寸 L×W×H (m) | 巡航 km/h | 允许车道 | 天生违规 `innateRogue` | 轻型 `lightTarget` | 正义清理基础分 / 轻损% |
| --- | --- | --- | --- | :---: | :---: | --- |
| `police` | 4.4×1.82×1.52 | 72 | `[3]` | 否 | 否 | 执法车，不可撞飞，触碰立即结束 |
| `sedan` | 4.4×1.82×1.44 | 82–118 | `[0,1,2]` | 否 | 否 | 320 / 3% |
| `suv` | 4.72×1.96×1.76 | 98–130 | `[0,1]` | 否 | 否 | 320 / 3% |
| `van` | 4.35×1.72×1.96 | 78–102 | `[1,2]` | 否 | 否 | 340 / 3% |
| `truck` | 8.17×2.34×2.76 | 72–92 | `[1,2]` | 否 | 否 | 360 / 4%（唯一可掉货车） |
| `bus` | 10.6×2.52×3.35 | 80–96 | `[1,2]` | 否 | 否 | 380 / 4% |
| `etrike` | 2.65×1.24×1.56 | 26–40 | `[2,3]` | **是** | **是** | 280 / 2%（横向摇摆 0.24 m） |
| `ebike` | 1.85×0.78×1.48 | 32–52 | `[2,3]` | **是** | **是** | 260 / 1%（横向摇摆 0.42 m） |
| `tractor` | 4.2×1.82×1.92 | 20–30 | `[2,3]` | **是** | 否 | 350 / 3%（横向摇摆 0.14 m） |

- **跟车与换道**：IDM 模型（`desired = 2.5 + max(0, v*1.35 + v*(v-vLeader)/(2*sqrt(6)))`，加速度限制 `[-9, 2]`）；简化 MOBIL（加速度收益 ≥ `0.8`、目标道无 32 m 内障碍且后车无需 `<-2.5` 急刹、冷却 7 s）。
- **雾外回收**：`backEdge = max(340, v*5.5, -v*9.5)`，`frontEdge = max(520, v*9.5)`，越界时投放到另一侧雾外并错开 55 m。
- **Arcade 正义执行撞飞（`launchRogue`）**：概率分布 **72% 纯高抛**、**18% 空中延时爆炸（0.32–0.62 s）**、**10% 当场爆炸**；车损仅扣 `1%–4%`（`applyReducedScratch` 且最多封顶到总车损 `95%`，不会因正义清理直接报废）。
- **Arcade 普通车碰撞反馈（`reactToImpact`）**：轻型/中型车在 `impulseRatio >= 3.0 || playerSpeedMs >= 22` 时高抛撞飞；重车（`truck`/`bus`）或轻擦时触发横向甩偏、摇晃（`knockTimer` 2.1 s / 1.5 s）、双闪急刹，绝不“纹丝不动”。

### 5.5 险情调度系统（`ScenarioScheduler.ts` + `encounter.ts` + 7 险情）

- **难度曲线（`DifficultyCurve.ts`）**：`level = min(7, floor(completed))`，`cars = 24 + level * 2`（上限 38；Arcade 再 +3），`minGapSec = 13 - level`（下限 6 s）。首个险情延迟 `firstDelaySec = 8 s`。
- **调度策略**：一次仅活跃 1 个险情；整轮抽完不重复（`drawn` 集合），跨轮避免相邻重复；Arcade 模式下首轮排除高危 `wrongWay`、`reversingCar`（`unlockAfterFirst`）。
- **防死锁**：若已到间隔但无满足间距/可见/遮挡条件的车辆，`approach()` 在雾外调配或调整领车/末车速度（`freeDistantSlot`），确保不会出现永远等不到目标车的死局。
- **首次可见判定**：在道路坐标计算驾驶员前向视锥余弦阈值 `>= 0.88`，并对中间同向非撞飞车辆做线段横向遮挡检测（`vehicleWidth * 0.55`）。
- **触发瞬间**：先调用 `captureIncidentSnapshot(incidentId)` 和 `recorder.onIncidentStart(simTime)`，再启动险情。
- **练习恢复**：`startPractice(ctx, original)` 定点锁定 `original.targetId`，严禁重新抽签。

7 类险情一览：

| 代号 / ID | 模式 | 冷却 s | 核心行为 | 解除条件 |
| --- | --- | ---: | --- | --- |
| A `suddenBrake` | 通用 | 10 | 前方同道未亮灯车辆亮刹车灯并 `-7 m/s²` 急刹 4 s | 横偏 >2.7 m / 甩在后方 7 m / 4 s 后速度低于前车+0.3 |
| B `cutIn` | 通用 | 11 | 邻道非货/客车辆 `3.2 m/s` 横向加塞 2.5 s 并伴随减速（标记 `rogue`） | 撞飞 / 1.65 s 后横偏 >2.65 m 或甩后 6 m 或速度跟上 |
| C `fallingCargo` | 通用 | 12 | 载货平板车掉落边长 `1.25 m`、360 kg 动态刚体木箱（CCD 开启） | 货物消失 / 落后 3 m / 停稳在货箱前 |
| M `etrikeSwerve` | Arcade | 11 | 电动三轮不打灯双闪横向并入玩家车道（`2.7 m/s` + 摇摆） | 撞飞 / 落后 5 m / 1.2 s 后横偏 >2.6 m |
| N `ebikeWeave` | Arcade | 11 | 外卖电驴 `4.2 m/s` 大幅蛇形穿行（`wobbleAmp=1.5`, `freq=3.1`） | 撞飞 / 落后 4 m / 1.2 s 后横偏 >2.5 m |
| O `wrongWay` | Arcade | 16 | 逆行车在正向车道开双闪以 `22 m/s` 迎面驶来，1.3 s 后犹豫横移 0.65 m | 撞飞 / 落后 8 m / 1.4 s 后横偏 >2.9 m |
| P `reversingCar` | Arcade | 14 | 错过出口车辆在行车道打双闪以 `7.5 m/s` 倒车 | 撞飞 / 落后 7 m / 1.2 s 后横偏 >2.7 m |

### 5.6 碰撞、车损、终局与慢动作

- **`ImpactAggregator`**：合并时间窗 Classic `0.3 s` / Arcade `1.2 s`。同一刚体连续接触仅保留一条记录；峰值更新时若部位变化，将旧区已扣车损迁至峰值区并补差额。`cabinFactor`：两侧且 `|localZ|<=1.25` 为 `1.0`，两侧边缘 `0.7`，前后吸能区 `0.6`。
- **`DamageModel`**：
  - `SEVERE_IMPULSE_RATIO = 12`（`peakImpulse / massKg >= 12` 为严重碰撞）。
  - 单次车损公式：`clamp((impulse / massKg - 0.1) * scale, 1, maxSingle)`。
  - Classic：`scale=6`, `maxSingle=100`，单次重撞可直接终局 `severe`。
  - Arcade：护栏 `scale=0.75, maxSingle=10`；普通车辆 `scale=1.15, maxSingle=20`；掉落木箱仅 `applyReducedScratch('front', 1.5)` 且碎裂；**仅累计车损达 100% 才结束**，单次重撞不直接结束。
  - 车损绝不修改车辆动力学参数。
- **`EndConditionResolver` 锁定优先级**：`enforcement ('policeCrash' | 'arrested')` → `'scrap'` (≥100%) → `'severe'` → `'normal'`。
- **慢动作**：`slowMode = 'auto' | 'manual' | 'off'`。触发后持续 3 s 真实时间，最低倍率 `slowFloor = 0.35 - clamp((speedKmh-120)/129, 0, 1) * 0.10`（0.35→0.25），最后 `0.55 s` 线性回弹至 `1.0`。重撞特写回看撞击前最多 `1.35 s`，接续 `0.38 s` 碎片尾巴，固定 `0.37×` 播放。

### 5.7 评分、正向奖励与 45 个驾驶称号

- **计分门槛**：`incidents.length > 0 || reason !== 'normal' || (arcade && (distanceMeters >= 150 || funScore > 0))`；否则返回 `score: null, grade: null`（未评分）。
- **Classic 五项（共 100 分，分项保留 1 位小数，总分四舍五入）**：
  1. 自车完好（40）：`40 * (1 - damagePct / 100)`
  2. 车内安全（25）：`25 - Σ((peakImpulse/massKg) * cabinFactor * 2.0)`
  3. 他车安全（15）：仅交通车碰撞扣除 `Σ(3 + (peakImpulse/massKg) * 1.2)`
  4. 紧急反应（10）：逐险情平均；有操作为 `clamp(10 - max(0, rt - 0.5) * 3, 0, 10)`（`rt` 为模拟秒）；无操作则 `avoided=7, interrupted=5, collision=0`
  5. 操作合理性（10）：逐险情平均；`avoided=10, interrupted=6, collision=clamp(6 - damageDelta*0.1, 0, 10)`
  - 等级边界：`S ≥ 95`, `A ≥ 85`, `B ≥ 70`, `C ≥ 55`, `D < 55`。
- **Arcade 追加**：
  - `justiceBonus = min(20, rogueClearedCount * 4 + min(6, nearMissCount * 0.8))`，加在五项总和后仍 `clamp(..., 0, 100)`。
  - 速度带：`120/160/200/240 km/h` → 倍率 `1.2 / 1.5 / 2.0 / 2.5`，持续得分 `16 / 36 / 65 / 115` 分/秒。
  - 连击：最高 `5×`，`4.8 s` 倒计时（≥190 km/h 时衰减速率 ×0.35）；撞守规矩普通车归零。
  - 奖励分基数（乘以 `speedMult * combo`）：擦肩超车 90、避险 200、木箱 220、电驴 260、三轮 280、加塞/SUV 320、面包 340、农机 350、货车 360、大巴 380、倒车车 400、逆行车 500；突破 200/240 km/h 另给 80/150。
- **`DrivingHighlights`**：用换原点前真实轮迹位移累计 `travelledMeters`、`reverseMeters`、`reverseWrongWayMeters`、`longestWrongWay`、`returnedToLane`、`brakeFailed`、`metersWithoutBrakes`、`swaySeconds`、`peakKmh`，以及三步脱困状态机 `none → sideways (撞后车头余弦<0.24) → backingOut (挂R倒车<-0.7) → recovered (回正>0.8 且前速>4)`。
- **`ArcadePersonas`（45 个称号）**：两种模式共享，按「执法结局 → 脱困/回头 → 车型专属挑战（SU7/V800/警车/轿车）→ 满连击/高均速/无损/清理王/险情单项 → 兜底」优先级命中。词条键由 `'persona' + 首字母大写 ID + 'Title'/'Note'` 生成（早期 8 个保留短键映射表）。

### 5.8 录制、回放与重试（`FrameRing.ts` + `Recorder.ts`）

- 两个实例：`frameRing`（30 Hz × 30 s 实时环）与 `clip`（30 Hz × 45 s，`preserveStart: true` 钉住最后一场险情；前滚 `5 s`、后摇 `3 s`；执法终局直接拷贝终局前 `10 s`）。`maxActors = 44`。
- **TypedArray 零 GC 布局**：
  - `timestamps` / `originOffsets` / `distances`：`Float64Array`（防跨原点丢精度）
  - `actorCounts`：`Uint16Array`
  - `damages`：`Float32Array`（每帧 4 个）
  - `playerExtra`：`Float32Array`（每帧 27 个：转角、车速、接地位掩码、input×3、cargo存在+x/y/z/quat×4/speed=9、wrongWayMeters、vel×3、4轮累计滚动角与悬长×2=8）
  - `data`：`Float32Array`（每对象 10 个：`id, x, y, z, qx, qy, qz, qw, speedMs, flags`）
  - 交通车 `flags` 位定义：bit0 braking, bit1 oncoming, bit2..3 lane, bit4 truck, bit5 loaded, bit6..9 kindIndex(4位), bit10 hazardLights, bit11 reversing, bit12 wrongWay, bit13 rogue, bit14 smashed。
- **插值关键细节**：
  1. 跨浮动原点时在 `Float64` 的全局 `s = originOffsetZ - z` 空间插值后再减回 `originOffsetZ`。
  2. 交通车相邻帧 `|sB - sA| > 100 m`（雾外回收）时直接切换，禁止横穿画面插值。
  3. 车损在正常间隔内按阶跃处理（`t < 1` 取前一帧），防止碰撞前画面提前凹陷。
  4. 车轮累计滚动角用线性 `lerp`，不用最短弧（高速相邻帧可超半圈）。
  5. `clip` 写满时由 `thinClip()` 原地保留第 0 帧、末帧及 `pinned`（`exact=true` 动作/接触/起点）帧，稀疏减半普通帧；极端密帧时也强制腾出空间。

---

## 6. 渲染层关键设计

### 6.1 图层（Layer）约定

- **`Layer 0`（默认）**：车流、近处植被、天空、建筑、桥隧 —— 主相机与三面后视镜共享。
- **`Layer 3`（主相机启用）**：高细节路面（含法线/多层沥青）、远林细节、3D 气流速度线 `SpeedFx.streaks`、护栏精细部件。
- **`Layer 4`（后视镜启用）**：轻量 `MeshLambertMaterial` 简化路面（同步标线，省去法线与多层沥青采样）。

### 6.2 车辆、环境、特效与展台

- **主车（`CarView`）**：GLB 车型经 `SedanRig.fitSedan` 按包围盒校准长度与地面高度，自动联动 4 个独立轮毂与制动卡钳（卡钳仅随转向与悬长，不跟随滚动）；支持桌面/精简双模型切换；`PoliceCar` 用 2048×1024 Canvas 涂装与红蓝警灯；`SU7` 与 `V800` 由 `PlayerBody` + `Coachwork` + `AlloyWheel` 连续截面程序化放样；`SedanDisplays` 用 Canvas 同步绘制数字车速/制动/里程。加载失败自动回退本地简化车模。
- **动态车损（`BodyDamage`）**：向漆面/玻璃材质注入 `onBeforeCompile` 着色器，按 `vec4 wear`（前/后/左/右）做局部顶点凹陷变形、划痕纹理混合、粗糙度拉高（0.82）与前风挡裂纹贴片（仅驾驶舱内可见），**不改动物理碰撞体**。
- **道路与景观**：`HighwayView` 按绝对里程索引维护 12 个路块周期（`period = 12`），`Terrain` 按 `terrainHeight(x,s)` 与 `river/mountain/verge` 连续衔接并在树干周围烘焙 AO，`StaticBatch` 合并静态路具减少 drawcall，`Scenery` + `Crossings` 生成农田、城市建筑、高架桥、隧道与指路牌。`Landscape` 分离高清天空球（`day-sky.webp`）与低分环境光（`country-light.webp` 生成 PMREM，缺失时用 `Daylight.makeDaylight()` 程序化生成），`skyHaze` 让远山/树梢/建筑按仰角融合天球色。
- **车漆反射（`PaintReflections`）**：不渲染实时立方体贴图，直接在片段着色器中按沿路坐标（`originZ` 补偿）投影树带、护栏与隧道灯带光斑。
- **高速速度感（`SpeedFx`）**：`105→249 km/h` 渐变驱动 3D 气流线、每 36 m 伸缩缝垂向震感、擦肩超车侧向推力、出隧道白光曝光过冲；Q2+ 时在 `order=85` 用 `FramebufferTexture` 单通道采样做径向模糊、边缘色差与暗角（零重绘）。
- **撞击与爆炸（`CollisionEffects`）**：完全由 `(simTime - 触发时刻)` 确定性计算，包括金属/木箱碎片、白热闪核、橙红火球、扩散冲击波环与升腾烟团，回放拖进度条完全同步。
- **双视角与展台**：`CameraRig` 在 `chase` 与 `cockpit` 间 0.3 s smoothstep 插值（含演示后侧角、高速拉低 FOV、倒车俯视视角、撞击低机位特写）。`Showroom` **不新建第二个 WebGL 上下文**，而是在 `MirrorComponent.render()` 中按 `#showroom` DOM 矩形 `setViewport` 绘制展台车辆副本，并实时将四区 3D 锚点投影为 DOM `#pin-front/rear/left/right` 百分比坐标。
- **三面后视镜（`MirrorSystem`）**：中央/左/右三个离屏 `RenderTarget`（侧镜偏角约 16°），绘制时临时隐藏自车壳并关闭阴影贴图更新；随后开启 `scissor` 按 `#mirror-*` DOM 框水平翻转（含轻微弧面暗角）贴回主画布。车门实体侧镜材质 `sideFeed` 直接复用左右侧镜纹理，零额外渲染。

### 6.3 自适应画质（`QualityManager.ts`）

| 档位 | `maxDpr` | 阴影 | 景物细节 | 近车模距 m | 中央镜 / 单侧镜 | 侧镜间隔 | `farClip` |
| --- | ---: | --- | ---: | ---: | --- | ---: | ---: |
| `Q3`（桌面起始） | 2.0 | 开 2048 | 1.0 | 62 | 320×100 / 220×110 | 1 | 1200 |
| `Q2` | 1.5 | 开 1024 | 0.7 | 48 | 256×80 / 176×88 | 1 | 900 |
| `Q1`（触屏起始） | 1.0 | 开 512 | 0.4 | 28 | 200×64 / 144×72 | 2（隔帧轮换） | 680 |
| `Q0` | 0.75 | 关（仅接触影） | 0.2 | 18 | 160×52 / 112×56 | 2（隔帧轮换） | 520 |

- 目标 `TARGET_FPS = 30`，降档阈值 `< 28`，升档阈值 `> 38`，`MONITOR_BIAS = 3`（补偿 PerformanceMonitor 首帧计数误差）。
- 防抖冷却：最短降档间隔 `3 s`，最短升档间隔 `8 s`；若升档后 `15 s` 内又降档，则锁定 `60 s` 内不再尝试升档。另有独立 3 s 观察窗捕获分散慢帧 `sustainedOverload`。

---

## 7. 平台层与 UI 层规范

### 7.1 输入系统（`InputSystem.ts`）

- 键盘：`W/↑` 油门、`Shift+W/↑` 加速键更快加速、`S/↓` 刹车/长按倒车、`A/D/←/→` 转向、`Space` 手动慢动作、`C` 切视角、`R` 复位、`Esc` 暂停/跳过特写/退出回放、`M` 静音 BGM。
- 触屏：DOM 按钮 Pointer Events（`setPointerCapture`）支持双指并发与左/右滑切，与键盘取最大值合并，无需模式切换。
- 短按保护：`75 ms` tap 保持；失焦 `blur` 自动清空；聚焦在 `dialog`、`input`、`select`、`#showroom` 时不抢按键（保留回放进度条后按 `C` 切镜）。

### 7.2 音频引擎（`AudioEngine.ts` + `BgmEngine.ts`）

- **零外部音频文件**，全部 Web Audio 实时合成，经过主总线 `Gain(0.46) → DynamicsCompressor → destination`。
- `AudioEngine`：3 振荡器换挡谐波引擎（随车速与 `sqrt(timeScale)` 变速变调）、风噪（lowpass）、胎噪（bandpass，刹车抬升）、4 声道常驻立体声超车噪声（按车头朝向算相对接近速度与多普勒）、方向性撞击与碎玻璃声、爆炸轰鸣、险情双/三音警报、奖励和弦。
- `BgmEngine`：124 BPM、16 步经典 `Am → F → C → G` Synthwave（常驻 sawtooth bass + triangle arp + 双振荡 pad + kick + hat，播放中零节点分配/零 GC），首页/暂停/结算自动柔化（ducked），滤波亮度随车速打开。

### 7.3 多语言与资源清单

- `I18n.ts`：启动时内置一份中英文加载/报错兜底文案，防止语言包 404 时无法显示提示。加载 `zh-CN.json` 与 `en.json` 后严格校验：均为非空字符串字典、键集完全相等、含必备键。支持 `{param}` 模板替换，切换语言实时刷新 DOM 但不重置游戏进度。
- `AssetPipeline.ts`：校验 `manifest.json` 的 `version === 1`、`path` 均以 `./` 开头且与当前 `origin` 同源。

### 7.4 本机记录（`RecordsStore.ts`）

- 键名 `cd_records_v1`，结构 `{ version: 1, best: { score, distanceMeters, avoided, funScore? }, recent: DriveSummary[] }`。
- `recent` 最多保留 **10 条**（新→旧），每条以 `id` 去重。仅存稳定枚举与数值（如 `personaId`、`reason`、`lastType`、`grade`），不存本地化文本、回放帧或快照。读取时逐字段严格校验，不合法回退空表；存储不可用时静默降级为内存对象并置 `available = false`。

### 7.5 UI 视觉 Tokens 与界面清单

- 主底色：`--bg-deep: #10191f`、`--bg-dark: #12202a`；磨砂层：`rgba(16, 25, 31, 0.52)` + 描边 `rgba(241, 248, 255, 0.48)`。
- 语义色：公路黄 `--accent-yellow: #f5d94e`（主焦点/预警/进度）、珊瑚红 `--accent-red: #ff8e78`（碰撞/车损）、薄荷绿 `--accent-green: #8ddbbb`（避险/提升）。
- 排版：英文与数字用站内 `Chakra Petch`（600 / 700 italic，`tabular-nums`）；中文用系统无衬线字体；统一 45° 切角容器 `.chamfer` / `.chamfer-box`（`clip-path` + `::after` 1 px 伪元素切角描边）；24×24 线性 SVG 图标集（`src/ui/icons.ts`）。
- 屏幕模块（`index.html` + `GameHud.ts` + `ReviewScreens.ts`）：`#loading-overlay`、`#error-overlay`、`#home`（含选车）、`.hud-layer`（三面后视镜、预警/车距/奖励/慢动作、速度/R挡/里程/车损、触控区）、`#pause-overlay`（宽屏左右双栏内嵌设置）、`#highlight`、`#result-overlay`（展台+四区标记+双模式计分+称号）、`dialog#timeline`、`#practice-result`、`#replay-bar`、`dialog#menu`（设置/操作/历史）。竖屏三面镜自动收拢为顶部单行紧凑三联条，并避让 `env(safe-area-inset-*)`。

---

## 8. AI Agent 分阶段复刻路线图（M0 → M6）

按以下顺序逐段构建并验证，每完成一段运行对应检查：

| 阶段 | 核心交付 | 验收门禁 |
| --- | --- | --- |
| **M0 骨架与约束** | 初始化 Vite/TS/ESLint/Vitest、配好 `vite.config.ts` 双插件、`sync-vendor.mjs`、`check-offline.mjs`、`I18n`、`AssetPipeline`、`SimClock`、`SeededRandom`、`RapierAdapter` 空跑 | `npm run typecheck`、`lint`、`npm run build` 均通过，产物无 `gstatic` 外链与重复解码器 |
| **M1 可玩闭环** | `HighwayConfig`、`BiomeTimeline`、`DriveControls`、`PlayerVehicles`、`TrafficSystem`、`Simulation` demo→takeOver 80km/h、`CarView`、`HighwayView`、`TrafficView`、`Landscape`、`CameraRig`、`MirrorSystem`、`InputSystem`、基础首页与 HUD | 80 km/h 接管无跳变、浮动原点平移不断裂、键盘与双指触屏同时响应、三面镜水平翻转正确 |
| **M2 险情与录像** | `ImpactAggregator`、`DamageModel`、`EndConditionResolver`、`FrameRing`、`Recorder`、`ScenarioScheduler` + 首个险情 `suddenBrake`、初版 `ScoringEngine` | `npm test` 覆盖合并/车损/终局单次锁/TypedArray 插值/回放恢复 |
| **M3 全量险情与双模式** | `cutIn`、`fallingCargo`、`chineseRoad`（M/N/O/P）、`DifficultyCurve`、`approach` 防死锁、Arcade 正义执行撞飞/爆炸、`DrivingHighlights`、`ArcadeRewards`、`ArcadePersonas`、巡逻警车与逆行执法 | `npm run test:seeds`（64 种子 × 3 轮 A/B/C + 576 次重试）全通过 |
| **M4 视觉与音频打磨** | `BodyDamage`、`PaintReflections`、`CollisionEffects`、`SpeedFx`、`AudioEngine`、`BgmEngine`、`QualityManager`、`PlayerBody`（SU7/V800 程序化车型）、`PoliceCar`、`SedanDisplays` | `Q0–Q3` 升降档不触发模拟变化；无外部音频请求 |
| **M5 复盘与持久化** | `Showroom` 单上下文展台 + 四区锚点投影、`ReviewScreens`（结算/时间轴/回放/练习对比）、`RecordsStore`（10 条挤出 + 内存降级） | 回放切视角进度不变、重试退出后原局成绩与历史条数不变 |
| **M6 全量验收与打包** | 补齐双语词条与 `public/licenses/ASSETS.md`、更新 `manifest.json` 字节数、跑通所有 E2E 与离线包检查 | `test:e2e`、`test:sequence`、`test:vehicles`、`test:layout`、`npm run package` 全通过 |

---

## 9. 验收命令速查与常见踩坑清单

### 9.1 全套脚本命令

```sh
npm run typecheck       # tsc --noEmit
npm run lint            # eslint src scripts tests（强制检查分层依赖红线）
npm test                # vitest run（高负载时可加 -- --maxWorkers=1）
npm run test:long       # 固定种子长局 + 浮动原点 + 新局重置
npm run test:seeds      # 64 种子 × 3 轮 A/B/C + 576 次独立重试回归
npm run test:sequence   # 浏览器端连续触发 A/B/C、回放、重试核对原成绩
npm run test:vehicles   # 浏览器端 4 车型、SU7 极速、V800 断刹、警车执法、倒车与称号
npm run test:layout     # 9 种手机/平板尺寸 × 中英 × 11 状态（共 198 组）
npm run test:e2e        # 生产构建子目录离线、双语、桌面/触屏、故障恢复
npm run test:perf       # 性能基准采样（可传 chrome 单测）
npm run check:offline   # 校验已有 dist/ 清单、GLB 内嵌、外链与调试句柄
npm run sync:vendor     # 同步 three 内的 Draco/Basis 解码器到 public/vendor/
npm run sync:manifest   # 更新 public/assets/manifest.json 字节数
npm run package         # build + 离线检查 + 打包 output/critical-distance-v1.zip 并校验 SHA-256
```

### 9.2 十大高频踩坑点（复刻必看）

1. **xviewer 默认外链 & Rolldown 树摇**：不加 `xviewerCompatPlugin()` 会同时导致 T01 离线失败和运行时 `PropertyManager._classMap` 未定义崩溃。
2. **Three 解码器重复打包**：不加 `dedupeThreeDecodersPlugin()` 会导致 `dist/assets/` 多出 ~1.9 MB 重复 wasm/js。
3. **Rapier 驱动力与转向符号**：`indexForwardAxis=2` 时前进 `-Z` 需负引擎力；`addForce` 跨步持久化，每步前必须 `resetForces(true)`。
4. **Rapier 快照不含 VehicleController**：恢复快照后若忘调 `attachVehicleController(spec)` 与重建 `guardrailHandles`，车辆会变成滑行砖块且护栏无碰撞类型。
5. **运动学车流瞬移撞飞玩家**：车流回收后坐标跳变数百米，若不先调 `setTranslation` 再 `setNextKinematicTranslation`，物理步会把车当成高速横穿导弹撞飞玩家。
6. **警车轻擦漏报**：普通碰撞过滤 `impulse <= 100`，必须对 `userData === 'police'` 放开 `touching || impulse > 0`，否则轻蹭巡逻车不会结束对局。
7. **跨原点与回放插值伪影**：`FrameRing` 必须在 `Float64` 的 `s` 空间插值；回收跳变 `>100 m` 禁止插值；车损阶跃 `t < 1` 取前帧；车轮累计滚动角线性插值不取最短弧。
8. **后处理顺序**：`SpeedPostComponent` 必须排在 `MirrorComponent` **之前**（`85 < 90`），否则径向模糊会糊掉三面后视镜；3D 速度线放 `Layer 3`，避免出现在镜中。
9. **单一 WebGL 上下文**：结算展台 `Showroom` 绝不能 `new THREE.WebGLRenderer()`，必须复用主 `renderer` 的 `setViewport` 绘制（规避 iOS/手机上下文上限）。
10. **生产包禁入调试接口**：`window.__M0_DEBUG__` 必须包裹在 `if (import.meta.env.DEV)` 内，否则 `check-offline.mjs` 会拒绝构建产物。
