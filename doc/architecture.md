# 临界车距 · Critical Distance — 技术架构文档

**版本** v1.1 · 2026-12-16 · 依据 [plan.md](plan.md) v1.0 与融合 UI 方案（`ui/` 主视觉 + `output/agyui/` 交互增强）

> **一句话版本**：整个游戏像一台「录像机 + 模拟器」。模拟器（游戏核心）负责算出每一帧发生了什么，录像机（记录器）把它们存下来；屏幕（xviewer.js 渲染层）和面板（DOM 界面）只负责「看」。因为「算」和「看」分开，所以回放、慢动作、重试、自适应画质都不会改变游戏结果。

---

## 0. 结论速览

| 层 | 选型 | 版本基线 | 结论 |
|---|---|---|---|
| 渲染框架 | **xviewer.js**（`@xviewer.js/core`） | 1.0.7（锁定精确版本） | ✅ 采用。负责 Viewer 生命周期、组件调度、资源加载、着色器预编译、性能监测 |
| 3D 引擎 | three.js | **≥ 0.181**，建议锁 0.18x 某一版 | ⚠️ 与 plan 的 0.160.x 不同，xviewer 的 peer 依赖强制要求 ≥ 0.181 |
| 物理 | **Rapier**（`@dimforge/rapier3d-compat`） | 0.21.x | ⚠️ 建议替换 plan 中的 cannon-es。理由见 §1.3。保留物理适配层，可退回 cannon-es |
| 语言与构建 | **TypeScript + Vite** | Vite 8 / TS 5.x+ | ⚠️ plan 建议原生 ES Modules。xviewer 使用裸模块导入与 `Addons.js`，打包后仍输出静态多文件，满足部署要求 |
| 界面 | 原生 DOM + CSS 变量（`ui/` 冷白磨砂切角视觉 + `output/agyui/` 6 项交互增强） | — | 不引入 React/Vue。界面状态少、刷新频率高，原生 DOM 更轻；复用两套稿的字体、图标与词条资产 |
| 声音 | Web Audio API | — | 自写轻量音频总线 |
| 存储 | localStorage（带版本号与内存降级） | — | 符合 §6.6 |
| 测试 | Vitest（逻辑单测）+ Playwright（离线冒烟、截图） | — | 覆盖 T01–T17 中可自动化的部分 |

---

## 1. 选型决策

### 1.1 xviewer.js：采用，但划清边界

已下载 `@xviewer.js/core@1.0.7` 核对类型声明与源码，可直接用到的能力：

| xviewer 能力 | 对应 plan 需求 | 用法 |
|---|---|---|
| `Viewer`：渲染器、场景、相机、resize、`maxDPR`、`targetFrameRate`、`freeze` | §2.2 3D 显示、§10 画质 | 全局唯一 Viewer，`maxDPR` 作为画质旋钮之一 |
| `Component` 生命周期：`onLoad / onEnable / start / tick / update / lastUpdate / render / resize / onDestroy`，`order` 排序，`@dependencies` `@single` 装饰器 | §2.2 主循环 | 所有「每帧要做事」的系统都写成组件，用 `order` 固定执行顺序 |
| `ResourceManager`：`onProgress / onError`、`resolveURL`、`path`、`dracoPath`、`basisPath` | §8.2 加载、失败重试 | 驱动加载页进度条与「重试」按钮 |
| `CompileManager.add()` / `ready()` | §8.2「首段可用后开放开始驾驶」 | 进入首页前预编译车辆、碎片、受损材质，避免险情出现时卡顿 |
| `PerformanceMonitor`（`onIncline / onDecline / onFallback`、`factor`） | §10 自适应画质 | 直接作为画质调度器的输入 |
| `viewer.createRenderTarget()`、`viewer.render(rt, node, camera)`、`RenderTexture` | §5.3 三面后视镜 | 后视镜离屏渲染 |
| `FreelookVirtualCamera`（拖拽旋转、缩放、`goto()` 平滑过渡） | §6.3 结算页 3D 车辆、§6.4 回放外部视角 | 结算页检视受损车辆 |
| `DeviceInput.keys` / `touches` | §4 输入 | 只用作键盘源，触屏按钮走 DOM 事件（见 §5.11） |
| `Animation`、`Damp`、`Easing`、`AnimationCurve`、`Perlin` | 镜头阻尼、震动、慢动作曲线 | 镜头与特效 |

**已识别的风险与对策**

| 风险 | 事实 | 对策 |
|---|---|---|
| 文档稀少 | 包内 README 仅 31 字节，主要靠类型声明和源码 | 保留 `src` 调试入口；团队内部写一页 xviewer 速查；锁定精确版本，不用 `^` |
| three 版本强绑定 | `peerDependencies: three >= 0.181.0` | three 锁 0.18x 某一版，与 xviewer 同时升级。所有 three 插件（GLTFLoader 等）必须来自同一 three 包 |
| 默认 Draco 解码器指向 Google CDN | 源码中 `dracoPath` 默认值为 `https://www.gstatic.com/draco/v1/decoders/` | **必须**显式传入站内 `dracoPath` / `basisPath`，否则违反 §2.1 与 T01。构建后脚本扫描外链（§8） |
| 主循环为可变步长 | `update(dt)` 中 `dt` 被截断到 ≤ 0.067 s；`tick(dt)` 未截断 | 物理和模拟不直接用 `dt`，由自建 `SimClock` 做固定步长累加（§3） |
| 内置屏幕旋转 | `Orientation.LANDSCAPE/PORTRAIT` 会用 CSS 旋转根节点 | 固定使用 `Orientation.AUTO`。plan 要求竖屏也能完整游玩，由 CSS 响应式重排，不强制旋转 |
| 依赖 `three/examples/jsm/Addons.js` | 该文件汇总全部 addons | 必须走打包工具做 tree-shaking，这也是采用 Vite 的直接原因 |
| 单一维护者 | 社区规模小 | **游戏核心不 import xviewer**。xviewer 只出现在 `render/` 层，最坏情况可替换为裸 three.js 的自写循环，工作量限定在渲染层 |

### 1.2 three.js 版本

- 基线改为 **0.181 ≤ three ≤ 0.187**，M0 选定一版后锁死。
- 使用 `WebGLRenderer`（xviewer 基于它）。不在首版采用 WebGPU，保证 iOS Safari 兼容面。

### 1.3 物理：建议 Rapier 替代 cannon-es

| 维度 | cannon-es 0.20.0 | Rapier 0.21.x（compat 版） |
|---|---|---|
| 维护 | 最后发布 2022-08，已停更 | 2026 年仍在发布 |
| 车辆 | `RaycastVehicle` | `DynamicRayCastVehicleController`，参数概念基本一致（悬挂、摩擦、驱动力、转向） |
| 性能 | 纯 JS | WASM，碰撞与求解更快，适合手机 30 FPS 目标 |
| **快照** | 需手写序列化每个刚体 | 原生 `world.takeSnapshot()` / `World.restoreSnapshot()`，正好服务 §6.5「任意险情重试」 |
| 确定性 | 不保证 | 同平台同输入可复现，便于固定种子测试 |
| 碰撞事件 | `collide` 事件 | `EventQueue` + `contactForceEvents`，可直接取冲击力大小，适合车损与「严重碰撞」阈值 |
| 部署 | 一个 JS 文件 | compat 版把 WASM 内联进 JS，无额外 MIME 配置。体积约 1–2 MB，需实测并计入首屏预算 |

**决定**：首选 Rapier。plan §2.3 的车辆原型初值（质量 1200 kg、轮距、悬挂、`frictionSlip=1.8`、驱动力 4000 N）原样迁移为 Rapier 参数初值。所有物理调用经 `PhysicsAdapter` 接口，M0 技术验证若 Rapier 车辆手感不达标，可切回 cannon-es，不影响上层。

> [!NOTE]
> Rapier 快照不包含车辆控制器本身的对象，只包含刚体和碰撞体。恢复快照后需要按 `VehicleConfig` 重新挂载车辆控制器。这一步在 `RetrySystem` 中统一处理。

### 1.4 为什么界面不用 React / Vue

- 驾驶 HUD 每帧都在变（车速、车损、预警），框架的虚拟 DOM 收益不大，直接改 `textContent` / CSS 变量最省。
- 视觉上采用 `ui/` 的冷白磨砂 + 45° 切角体系，开发资产两边兼收：`ui/assets/fonts/` 提供 OFL 授权的 Chakra Petch 字体，`output/agyui/shared/` 提供现成可用的线性 SVG 图标（`icons.js`）与双语词条（`i18n.js`），对照 `ui/` 30 屏状态表补齐模板即可。
- 页面数量约 15 个，用一个轻量 `UIStore`（发布订阅）+ 每屏一个类就够。

---

## 2. 总体架构

### 2.1 分层图

```mermaid
flowchart TD
    subgraph UI["界面层 DOM + CSS"]
        HUD["HUD / 触控按钮"]
        Screens["首页 / 暂停设置 / 结算 / 时间轴 / 回放控件 / 历史"]
    end

    subgraph Render["渲染层 xviewer.js + three.js"]
        Viewer["Viewer 与组件调度"]
        Views["车辆/道路/车流视图组件"]
        Cam["CameraRig 镜头"]
        Mirror["MirrorSystem 三面镜"]
        FX["碎片/震动/损伤外观"]
        Quality["QualityManager"]
    end

    subgraph Core["游戏核心 纯 TypeScript，不依赖 three 渲染"]
        FSM["GameStateMachine"]
        Clock["SimClock 固定步长/慢动作"]
        Sim["Simulation: 车辆·车流·道路·险情"]
        Dmg["DamageModel 碰撞合并/车损"]
        Score["ScoringEngine 纯函数"]
        Rec["Recorder 事件日志/回放缓存/快照"]
    end

    subgraph Platform["平台层"]
        Input["InputSystem 键盘+触屏"]
        Audio["AudioEngine"]
        Assets["AssetPipeline"]
        I18n["I18n"]
        Store["RecordsStore / Settings"]
        Phys["PhysicsAdapter → Rapier"]
    end

    Input --> Sim
    Clock --> Sim
    Sim --> Phys
    Sim --> Dmg --> Rec
    Sim --> Rec
    Rec --> Score
    FSM --> Clock
    Sim -- "只读状态" --> Views
    Rec -- "回放帧" --> Views
    Views --> Viewer
    Cam --> Viewer
    Mirror --> Viewer
    Quality --> Viewer
    Sim -- "事件总线" --> HUD
    Score --> Screens
    Store --> Screens
    I18n --> UI
    Sim --> Audio
    Assets --> Render
```

### 2.2 四条铁律

1. **模拟是唯一事实来源**。车速、车损、事件结果只由 `Simulation` 算出。HUD 数字车速和驾驶舱仪表读同一个 `vehicle.speedKmh`（满足 T05）。
2. **视图只读**。渲染组件每帧从「状态源」拷贝变换。状态源可以是实时模拟，也可以是回放帧，渲染层不知道区别。这就是回放能复用全部画面的原因。
3. **画质不碰模拟**。`QualityManager` 只能改 DPR、阴影、镜面分辨率、远景密度、粒子数量，不能改车流数量、物理步长、事件频率（§10.1）。
4. **正式记录只写一次**。只有 `SessionKind.Official` 的会话能写成绩；回放、特写、重试都在只读或副本会话中运行（§6.4–6.6）。

---

## 3. 时间与主循环

### 3.1 SimClock

```ts
class SimClock {
  realTime = 0;        // 墙钟时间（含暂停）
  simTime = 0;         // 模拟时间（不含暂停，慢动作按倍率累加）
  timeScale = 1;       // 1 正常；慢动作约 0.3（待调）；暂停 0
  readonly step = 1 / 60;
  private acc = 0;

  advance(realDt: number, stepFn: (h: number) => void) {
    this.realTime += realDt;
    this.acc += Math.min(realDt, 0.1) * this.timeScale;
    let n = 0;
    while (this.acc >= this.step && n++ < 5) { stepFn(this.step); this.acc -= this.step; this.simTime += this.step; }
    return this.acc / this.step; // 渲染插值系数 alpha
  }
}
```

- 物理固定 1/60 s，与渲染解耦（§10.2）。手机 30 FPS 时每帧跑 2 步。
- 慢动作改 `timeScale`，自车、车流、掉落物天然同步减速（§3.2），玩家仍可控制。
- 反应时间按 `simTime` 计算，自动排除暂停、特写、回放（§6.2）。慢动作对反应分的影响在 `ScoringEngine` 中按倍率修正。

### 3.2 每帧执行顺序（xviewer 组件 `order`）

| order | 组件 | 所在层 | 做什么 |
|---:|---|---|---|
| 0 | `InputComponent` | 平台 | 采样键盘/触屏，生成本帧 `InputState` |
| 10 | `SimulationComponent` | 核心 | `SimClock.advance` → 每个固定步：车辆输入 → 车流 AI → 险情调度 → 物理步进 → 碰撞事件 → 车损 → 记录 |
| 20 | `WorldStreamComponent` | 核心 | 道路分块加载/回收、浮动原点平移 |
| 30 | `PresenterComponent` | 渲染 | 从状态源（实时或回放）按 alpha 插值写入 three 对象 |
| 40 | `CameraRigComponent` | 渲染 | 跟车/驾驶舱/特写/回放镜头 + 震动 |
| 50 | `AudioComponent` | 平台 | 发动机转速、胎噪风噪、空间声 |
| 60 | `HudComponent` | 界面 | 推送车速/车损/预警到 DOM（数字每帧，次要信息 10 Hz） |
| 90 | `MirrorComponent` | 渲染 | 三面镜离屏渲染（可隔帧） |
| 100 | xviewer `Renderer` | 渲染 | 主画面渲染 |

```mermaid
sequenceDiagram
    participant RAF as 浏览器帧
    participant V as xviewer Viewer
    participant In as Input
    participant Sim as Simulation
    participant P as Rapier
    participant Rec as Recorder
    participant Pre as Presenter
    participant UI as HUD
    RAF->>V: setAnimationLoop(time)
    V->>In: update(dt)
    V->>Sim: update(dt)
    loop 每个 1/60s 固定步
        Sim->>P: world.step()
        P-->>Sim: 接触力事件
        Sim->>Rec: 记录帧/事件
    end
    V->>Pre: update(alpha)
    V->>UI: update()
    V->>V: render()
```

---

## 4. 游戏状态机

```mermaid
stateDiagram-v2
    [*] --> Boot
    Boot --> Loading
    Loading --> LoadError: 关键资源失败
    LoadError --> Loading: 重试
    Loading --> Home: 首段资源与着色器就绪
    Home --> Driving: 开始驾驶(80 km/h 接管)
    Home --> Overlay: 设置/操作说明/本机成绩
    Overlay --> Home
    Driving --> Paused: Esc/暂停
    Paused --> Driving: 继续
    Paused --> Result: 结束并结算
    Driving --> CrashHighlight: 严重碰撞
    Driving --> Result: 车损100%
    CrashHighlight --> Result: 播完/跳过
    Result --> Timeline: 展开复盘
    Timeline --> Result
    Result --> Replay: 回放最后一次险情
    Replay --> Result
    Timeline --> Practice: 重试这次险情
    Practice --> PracticeResult
    PracticeResult --> Practice: 再试一次
    PracticeResult --> Result: 返回原结算
    Result --> Driving: 再来一局
    Result --> Home: 返回首页
```

| 状态 | SimClock | 会话类型 | 可写成绩 | 输入 |
|---|---|---|---|---|
| Home（演示） | 运行 | `Attract`（自动驾驶，不触发计分险情） | 否 | 仅 UI |
| Driving | 运行 | `Official` | 结算时写一次 | 驾驶 |
| Paused | `timeScale=0` | — | 否 | 仅 UI |
| CrashHighlight | 冻结模拟，播放 Recorder 片段 | 只读 | 否（已锁定结果） | 跳过 |
| Replay | 冻结模拟，播放片段 | 只读 | 否 | 播放控件 |
| Practice | 运行（从快照恢复） | `Practice` | 否 | 驾驶 |

- **单次结算锁**：`EndConditionResolver` 在同一固定步内收集「严重碰撞」「车损满 100%」，只产生一个 `SessionEnd` 事件（T08）。
- 语言切换不进入状态机，只触发 `I18n.change`，不影响进度（T03）。
- 横竖屏旋转只触发布局重排，状态与进度不变（T14）。

---

## 5. 核心模块设计

### 5.1 车辆 `vehicle/`

- `VehicleConfig`（JSON，按车型一份）：模型路径、内饰、驾驶舱相机位置、镜子挂点、物理参数、损伤分区映射。首版只有 `sedan.json`，为后续车型切换预留（§8.2）。
- `PlayerVehicle`：Rapier 底盘刚体 + `DynamicRayCastVehicleController`。坐标约定：前进方向 −Z（§2.3），M0 第一件事验证驱动力与转向正负号。
- 接管：`spawn({ lane, speed: 80/3.6 })` 时直接给底盘线速度和车轮转速，保证 80 km/h 无突变。
- 半拟真辅助：转向输入经 `Damp` 平滑，速度越高最大转角越小；松手回正；车身侧倾由悬挂自然产生，可加视觉侧倾补偿。
- 车损**不**影响操控（§3.2），`PlayerVehicle` 不读 `DamageModel`。

### 5.2 道路与环境 `world/`

- **车道坐标系**：所有逻辑用 `(s, d)`：`s` 为沿路里程，`d` 为横向偏移。车道中心 `d = ±(1.875 + 3.75·k)`，应急车道另计。车流 AI、险情触发、车道辅助线都用这套坐标，和 3D 世界坐标解耦。
- **分块流式**：道路按 200 m 一块，前方保留约 1.5 km、后方 300 m，环形复用。每块由 `RoadChunkGenerator(seed, s0)` 程序生成：路面、车道线、护栏、隔离带、路牌、地形、植被、建筑。
- **路段切换**：`BiomeTimeline` 按里程给出平原/山区/城郊的权重，相邻块插值过渡；隧道作为山区景观出现。切换不改变车速、车流、险情进度（T04）。
- **浮动原点**：无尽驾驶几十公里后浮点精度会抖。自车每离原点超过 2 km，整体平移场景、物理世界和记录坐标。Recorder 存的是 `(s, d)` + 局部姿态，回放不受平移影响。
- **实例化**：护栏、路灯、树木、车道线用 `InstancedMesh`，按画质档控制远景密度。
- **中文路牌**：用 Canvas 生成贴图（或 xviewer `bmfont` / MSDF），文字保留中文（§7.2）。

### 5.3 车流 `traffic/`

- **两级车流**：
  - 近场（自车 ±150 m）：运动学刚体（kinematic），参与碰撞。
  - 远场：纯逻辑点 + 实例化渲染，不进物理世界。
- **驾驶模型**：跟车采用 IDM（智能驾驶模型），换道采用简化 MOBIL 规则。险情脚本可临时接管某辆车的控制。
- **对向车流**：仅渲染与声音，不参与碰撞（被中央隔离带挡住）。
- **密度曲线**：`DifficultyCurve(completedIncidents)` → 目标密度与险情间隔，均有上限（§3.4、T06）。
- 交通车模型复用 + 车漆随机（材质颜色实例属性），制动灯为独立材质槽，可单独点亮（§8.1）。

### 5.4 险情系统 `scenarios/`

```ts
interface ScenarioDef {
  id: 'A_SUDDEN_BRAKE' | 'B_CUT_IN' | 'C_FALLING_CARGO' /* D–L 预留 */;
  cooldown: number;                               // 同类最小间隔
  canTrigger(ctx: WorldQuery): TriggerPlan | null; // 检查车道、车速、可视距离、周边车辆
  start(plan: TriggerPlan, sim: SimContext): ScenarioInstance;
}
interface ScenarioInstance {
  incidentId: string;
  update(h: number): void;
  firstVisibleAt?: number;  // 玩家首次可见时刻（simTime）
  status(): 'active' | 'resolved' | 'collided';
}
```

- `ScenarioScheduler`：一次只跑一个险情（§3.4）；前一个解除且车流恢复后，按 `DifficultyCurve` 抽下一个；避免同类紧接重复；车流稀疏时先让目标车从远处驶入再触发。
- **「首次可见」判定**：目标物进入主相机视锥 + 距离阈值 + 无遮挡射线检测，记录为反应计时起点（§3.4 表格）。
- **解除判定**：条件持续一小段时间（如 0.5 s）才判定解除，防止单帧抖动（§3.4）。
- **调度触发瞬间先拍快照**（§5.7），再启动险情。
- 掉落物（箱体/轮胎）为动态刚体，对象池复用。
- 调试：URL 参数 `?seed=123&scenario=C` 可强制触发，正式首页仍一键开玩（§11.2）。

### 5.5 碰撞与车损 `damage/`

```mermaid
flowchart LR
    E["Rapier 接触力事件"] --> Agg["ImpactAggregator 同一对物体 0.3s 内合并"]
    Agg --> Imp["Impact: 部位 前/后/左/右, 峰值力, 相对速度, 对象"]
    Imp --> DM["DamageModel 车损%"]
    Imp --> Sev{"峰值超过严重阈值?"}
    Sev -- 是 --> End["EndConditionResolver"]
    DM -- "≥100%" --> End
    End --> One["SessionEnd 仅一次"]
    Imp --> FX["外观: 划痕/凹陷/裂纹 + 碎片 + 震动 + 方向撞击声"]
    Imp --> Rec["Recorder"]
```

- 部位判定：接触点转到自车局部坐标，按象限归入四区；车顶/乘员舱冲击单独累计，供「车内人员安全」分项。
- 外观分级（每区 0–3 级）：材质参数混合（划痕/凹陷法线贴图 + 遮罩）+ 车窗裂纹贴花 + 可选形态目标（morph target）。不做深度形变（§1）。
- 外观状态是**纯数据**（`DamageVisualState`），Recorder 每帧带上，回放拖回碰撞前车身即恢复（T12）。
- 严重碰撞阈值、合并时间窗待原型标定。

### 5.6 评分 `scoring/`

- `ScoringEngine.score(log: SessionLog): ScoreResult | Unscored` —— **纯函数**，只读日志，便于单测。
- 规则直接对应 plan §6.2：自车 40×(1−车损)、乘员 25、他车 15 为整局项；反应 10、操作 10 为逐险情求平均；四舍五入后定级（S/A/B/C/D 边界见 T11）。
- 首次险情前主动结束 → `Unscored`，不生成分数/等级/评价（§6.2）。
- 「无险情就撞车」：从回放缓存提取风险出现、输入、接触时刻，沿用五项权重（§6.2）。
- 结果只存稳定标识（`grade: 'B'`、`commentKey: 'grade.B'`），显示时再查语言表。同时为五项得分和每次险情输出结构化扣分明细（`reasonKey` + 数值参数，如平均反应耗时、单项扣分值），供结算页与时间轴展示大白话扣分说明。

### 5.7 记录、回放与重试 `record/`（最关键的子系统）

三种数据，各管一件事：

| 数据 | 内容 | 频率/数量 | 用途 |
|---|---|---|---|
| `EventLog` | 险情开始/首次可见/首次有效输入/接触/解除、车损变化、结束原因 | 整局，事件级 | 时间轴、评分、历史摘要 |
| `FrameRing` | 自车与周边 ~40 个对象的位置·朝向·速度、刹车灯、掉落物、`DamageVisualState`、输入、`s/d`、路段 | 30 Hz 采样，环形保留最近约 30 s | 重撞特写、最后一次险情回放 |
| `IncidentSnapshot` | Rapier 快照 + 车流状态 + 道路种子与当前块 + 险情参数 + RNG 状态 + 车损 + 难度进度 | 每次险情触发前 1 份 | 任意险情重试 |

- **保留规则**：险情开始时把 `FrameRing` 中险情前约 5 s 的数据「钉住」，险情结束后再录约 3 s，存为 `LastIncidentClip`。长时间平稳驾驶不会覆盖它，直到下一个险情发生（§6.4）。
- **回放**：`ReplayPlayer` 按 `t` 在两帧间插值，作为 Presenter 的状态源，支持 `0.25× / 0.5× / 1.0×` 播放倍速，并向外暴露关键节点时间（`firstVisibleAt`、`firstInputAt`、`contactAt / resolvedAt`）以及当前时刻的实时车速与车损供界面同步显示。切换跟车/驾驶舱/外部视角只换镜头，`t` 与播放状态不变（§6.4、T12）。不运行物理，不触发扣分。
- **重试**：`RetrySystem.restore(snapshot)` → 新建 `Practice` 会话 → 恢复物理世界、重挂车辆控制器、重建车流与道路块 → 交给玩家。车流 AI 照常对新操作作出反应（§6.5）。结束后对比原处置与本次的车损和反应时间。
- **内存估算**：40 对象 × 约 60 B × 30 Hz × 30 s ≈ 2.2 MB；快照每份估计几十 KB，长局 50 次险情约数 MB。M0 实测并设上限（plan 原型验证事项）。退出本局即释放（§10.2）。

### 5.8 镜头 `render/camera/`

- `CameraRig` 持有多个虚拟机位：`Chase`（约 (0, 3.2, 7)，阻尼跟随 + 速度前瞻 + 速度越快视野越远）、`Cockpit`（来自 `VehicleConfig`）、`Highlight`（低机位侧拍，按碰撞点自动选位）、`ReplayOrbit`（基于 `FreelookVirtualCamera`）。
- 视角切换 0.3 s 位置/朝向/FOV 插值（§5.1）。
- 震动：Perlin 噪声叠加，强度由 `Impact` 峰值决定，只作用于最终相机，不影响记录。

### 5.9 三面实时后视镜 `render/mirrors/`

这是性能最敏感的部分，单独设计：

- 三台 `PerspectiveCamera` 挂在自车上（中央镜朝正后，左右镜朝侧后），左右画面水平翻转，保证「镜中位置与实际相对位置一致」（§5.3）。
- **两种输出方式**：

| 模式 | 用于 | 做法 | 成本 |
|---|---|---|---|
| 视口模式 | 跟车视角、竖屏边缘镜窗 | 读取 DOM 镜框占位元素的 `getBoundingClientRect()`，在主画布上用 `setViewport + setScissor` 直接画到该矩形，DOM 镜框只画边框与标签 | 无额外拷贝，最省 |
| 纹理模式 | 驾驶舱实体镜面 | `viewer.createRenderTarget()` 离屏渲染，贴到车内后视镜和外后视镜网格 | 多一次纹理采样 |

- 镜面相机使用独立 `layers`：排除自车外壳（驾驶舱视角）、远景细节、粒子，降低成本。
- 手机竖屏采用顶部单行紧凑三联条（左 26% · 中 48% · 右 26%，高度 ≤ 56 px）腾出纵向视野；由于视口模式直接读取 DOM 占位框的 `getBoundingClientRect()`，渲染层无需为横竖屏写两套坐标逻辑。
- 画质旋钮：镜面分辨率比例、刷新频率（高档每帧、低档隔帧轮流刷新三面镜）、远裁剪面。任何档位都保留三面镜（§10.1、T15）。

### 5.10 声音 `audio/`

- 总线：`master → { engine, tyre, wind, traffic, warning, impact }`，`warning` 总线由「危险预警」开关单独静音（§3.2）。
- 发动机：循环采样按转速变调 + 多层交叉淡化；胎噪/风噪按车速调音量与滤波。
- 周围车流与撞击：`PannerNode`（HRTF）按相对位置定位，撞击声带方向（T09）。
- 慢动作时音高随 `timeScale` 下调；暂停时挂起 `AudioContext`。
- 移动端首次点击「开始驾驶」时解锁 `AudioContext`。
- 素材：站内授权音频优先，缺口用 Web Audio 程序合成（§8.1）。

### 5.11 输入 `input/`

```ts
interface InputState {
  throttle: number;  // 0..1，平滑后
  brake: number;     // 0..1
  steer: number;     // -1..1，平滑插值、松手回正
  pressed: { slowmo: boolean; view: boolean; pause: boolean }; // 边沿事件
}
```

- 键盘：W/↑、S/↓、A·D/←·→、空格、C、Esc（§4）。短按也生效：按下即给出最小输入量再平滑。
- 触屏：DOM 按钮用 Pointer Events + `setPointerCapture`，每个手指独立跟踪，支持左手转向、右手油门/刹车同时按（T05）。左右转向按钮支持滑动切换。
- 键盘与触屏同时可用，取最大值合并，无需模式切换。
- `InputState` 每个固定步写入 Recorder，回放可显示「按下刹车」等操作标记。

### 5.12 界面层 `ui/`（已确认融合方案）

**视觉基底（沿用 `ui/`）**
- **色彩与材质**：深底 `#10191F`、冷白半透明磨砂叠层 `rgba(246, 251, 255, 0.10–0.26)`（主按钮 ~0.88 配深字 `#12202A`）、细描边 `rgba(241, 248, 255, 0.22)`；语义色为公路黄 `#F5D94E`（焦点/标线/来险/主进度）、珊瑚红 `#FF8E78`（碰撞/车损）、薄荷绿 `#8DDBBB`（成功避险/练习提升）。
- **几何与排版**：统一 45° 切角容器（封装通用 `.chamfer-box`：CSS `clip-path` + SVG/伪元素 1px 抗锯齿描边，避免切角处断边）与双黄斜杠 `//` 品牌符；英文标题/车速/总分使用 `Chakra Petch BoldItalic`，英文控件使用 `SemiBold`（均从 `ui/assets/fonts/` 随包部署，保留 `OFL.txt`）；中文标题轻微右倾，正文用系统无衬线字体，所有动态数字强制 `tabular-nums`。
- **驾驶态克制**：保持 `ui/` 极简视野，不在路面上叠加大段提示说明，30 个页面状态以 `ui/render.py` 状态表为准逐一覆盖（含无损结算、报废结算、降级提示、空记录、存储不可用等边界态）。

**吸纳 `output/agyui/` 的 6 项交互与信息增强（统一换上 `ui/` 视觉皮肤）**
1. **暂停与设置合一**：宽屏采用左右双栏（左栏展示当前里程/车损/成功避险/路段与 4 个主操作按钮，右栏直接内嵌慢动作与辅助开关）；竖屏等窄屏保留紧凑切换，减少操作层级。
2. **结算页信息增强**：3D 受损车辆展台下方增加前/左/右/后四区受损明细卡、右上角提供「拖动旋转 3D 车辆」轻提示；车身受损标注点由 Three.js 将 3D 锚点实时投影到 DOM 跟随旋转；五项评分条下方各附单行本地化扣分/得分说明。
3. **自由回放增强**：进度条节点直接标注文字（「险情可见」「首次输入」「接触/解除」），支持 `0.25× / 0.5× / 1.0×` 倍速切换，顶角同步显示回放时刻的实时车速与车损。
4. **复盘时间轴增强**：保留 `ui/` 清爽的三段式横线布局，卡片补充「路段 + 当时车速」胶囊与具体扣分账单，最后一次险情卡片提供快捷「回放最后一次险情」按钮。
5. **驾驶轻提示**：桌面端暂停/视角按钮内嵌迷你 `Esc` / `C` 键帽提示；自动慢动作触发时在慢动作胶囊底部增加细黄倒计时进度条，反馈剩余时长。
6. **移动端竖屏与触控优化**：竖屏三面后视镜合并为顶部单行紧凑三联条（左 26% · 中 48% · 右 26%，高 ≤ 56 px）；右下角刹车/油门按钮做高低错位与微色区分防误触，全端避让 `env(safe-area-inset-*)`。

**架构与实现**
- **资产复用**：字体来自 `ui/assets/fonts/`；24×24 线性 SVG 图标集与基础双语词条迁移自 `output/agyui/shared/icons.js`、`i18n.js`，按 `ui/` 30 屏补齐缺口词条。
- **结构与数据流**：`ScreenManager` 按状态机切换屏幕；每屏一个类（`HomeScreen`、`LoadingScreen`、`HudScreen`、`PauseSettingsScreen`、`ResultScreen`、`TimelinePanel`、`ReplayControls`、`PracticeResult`、`RecordsScreen`、`ControlsScreen`）。核心层发事件到 `EventBus` → `UIStore` 汇总 → 屏幕订阅更新；UI 操作通过 `Commands` 回到核心，不直接改模拟状态。
- **HUD 刷新**：车速每帧检查，仅在整数变化时写 DOM；车损、里程、避险数、慢动作倒计时条按需节流更新。
- **驾驶舱仪表**：Canvas 2D 绘制表盘（沿用 `ui/screens/desktop/zh/cockpit.png` 简洁风格）→ `CanvasTexture` 贴在仪表网格，与 HUD 读同一车速（T05）。
- **结算页 3D 车辆**：不新建第二个 WebGL 上下文（手机上限低）。进入结算时主场景切换为「展台场景」：克隆受损车辆 + 展台灯光 + `FreelookVirtualCamera`，用视口模式只画到左栏（宽屏）或上半屏（竖屏）矩形内，并同步输出四区 3D 锚点的屏幕坐标供 DOM 标注（§6.3）。

### 5.13 多语言 `i18n/`

- `locales/zh-CN.json`、`locales/en.json` 以 `output/agyui/shared/i18n.js` 的 `CD_I18N` 为底稿迁移，并补齐 `ui/` 30 屏的全部文案（含降级提示、空记录、存储不可用、三段式复盘与扣分明细模板）。
- DOM 用 `data-i18n` 属性批量替换；动态文案用 `t(key, params)`。
- 游戏名不进词条表，始终中英同屏。路牌（3D 贴图）不随语言变化。
- 历史记录只存标识与数值，旧成绩可随时切换语言显示（§7.2）。
- 首次默认简体中文，选择存本机。

### 5.14 本机存储 `storage/`

```ts
interface RecordsV1 {
  version: 1;
  best: { score?: number; distanceKm: number; maxAvoided: number }; // 三项独立
  recent: DriveSummary[];   // ≤10，新→旧，第 11 条挤出最早
  settings: { lang: 'zh-CN' | 'en'; slowmo: 'auto' | 'manual' | 'off'; hazardWarning: boolean; gapHint: boolean; laneAssist: boolean };
}
```

- 只有计分的正式对局写入；每局 `sessionId` 去重，回放与返回结算页不重复写入（§6.6、T13）。
- localStorage 不可用时降级为内存存储，界面显示「无法保存」提示，游戏照常（对应设计稿 records-off）。

### 5.15 自适应画质 `render/quality/`

2026-12-19 根据画质优先的要求调整，实测结果见 [M3–M6 报告](m3-m6-report.md)。桌面和手机均以 30 FPS 为调节目标，保留设备能提供的更高帧率。模拟固定步长为 1/60 秒。

| 档位 | DPR 上限 | 阴影 | 中央镜 / 单侧镜 | 远景细节 | 近车模型距离 |
|---|---|---|---|---|---|
| Q3 高 | 2.0 | 2048 | 320×100 / 220×110 | 全量 | 62 m |
| Q2 中 | 1.5 | 1024 | 256×80 / 176×88 | 70% | 48 m |
| Q1 低 | 1.0 | 512 | 200×64 / 144×72 | 40% | 28 m |
| Q0 最低 | 0.75 | 仅接触阴影 | 160×52 / 112×56 | 20% | 18 m |

- 浏览器设备标识与粗指针检测决定起始档位，电脑从 Q3 开始，触屏设备从 Q1 开始。中央镜始终逐帧刷新，Q0 与 Q1 的两面侧镜隔帧轮换。各档保留雾效与色调映射。
- `PerformanceMonitor` 每 300 ms 取样，聚合 8 个窗口。扣除起点帧的计数偏差，持续低于约 28 FPS 时降一档，稳定高于约 38 FPS 时尝试升档。独立的 3 秒窗口检查分散慢帧，限制单帧尖峰对降档的影响。
- 最短降档间隔 3 秒，最短升档间隔 8 秒。升档后 15 秒内再次降档时，延后 60 秒再尝试升档。换档后重新统计负载，物理、难度和评分不订阅画质事件。

### 5.16 资源管线 `assets/`

- **清单** `assets/manifest.json`：每个资源的路径、分组、大小、降级替代、许可证编号。
- **加载分组**：
  1. `critical`：xviewer/three/Rapier、自车、近处道路材质、UI 字体与图标、语言包 → 完成前显示加载页。
  2. `firstDrive`：交通车、首段环境、基础音效 → 完成后开放「开始驾驶」（§8.2）。
  3. `deferred`：其他路段、碎片、受损贴图、特写资源 → 后台加载；对应险情要等资源就绪才允许触发。
- **模型优化**：GLB + Meshopt 或 Draco 压缩（gltf-transform 处理），贴图 KTX2。解码器文件放 `public/vendor/draco/`、`public/vendor/basis/`，通过 xviewer 的 `dracoPath` / `basisPath` 指向站内。
- **降级**：非关键远景失败 → 程序化简模；车模失败 → 内置简化车模（对应设计稿 fallback 提示）；关键模块失败 → `LoadError` 屏 + 当前语言重试按钮（§8.2）。
- **许可**：`licenses/ASSETS.md` 记录资源名、作者、来源、许可、署名、本地路径、体积（§8.2、T17）。

---

## 6. 目录结构

在 plan §9 基础上改为 TypeScript + Vite + xviewer 组件化结构：

```
/
├─ index.html                     页面骨架、DOM 界面容器、画布
├─ vite.config.ts                 base: './'，静态多文件输出
├─ public/
│  ├─ assets/                     模型、贴图、音频、图标、字体
│  ├─ locales/                    zh-CN.json、en.json
│  ├─ vendor/draco/ vendor/basis/ 站内解码器
│  └─ licenses/                   第三方授权与资源清单
├─ src/
│  ├─ main.ts                     启动：创建 Viewer、注册组件、进入 Boot
│  ├─ app/
│  │  ├─ GameStateMachine.ts      状态与会话类型
│  │  ├─ Session.ts               Official / Practice / Attract 会话
│  │  ├─ EventBus.ts  Commands.ts
│  ├─ core/                       ← 纯逻辑，禁止 import xviewer
│  │  ├─ SimClock.ts
│  │  ├─ Simulation.ts
│  │  ├─ physics/PhysicsAdapter.ts  RapierAdapter.ts
│  │  ├─ vehicle/PlayerVehicle.ts  VehicleConfig.ts
│  │  ├─ world/LaneFrame.ts  RoadChunkGenerator.ts  BiomeTimeline.ts  FloatingOrigin.ts
│  │  ├─ traffic/TrafficManager.ts  IDM.ts  LaneChange.ts
│  │  ├─ scenarios/ScenarioScheduler.ts  DifficultyCurve.ts  suddenBrake.ts  cutIn.ts  fallingCargo.ts
│  │  ├─ damage/ImpactAggregator.ts  DamageModel.ts  EndConditionResolver.ts
│  │  ├─ scoring/ScoringEngine.ts  grades.ts
│  │  ├─ record/EventLog.ts  FrameRing.ts  IncidentSnapshot.ts  ReplayPlayer.ts  RetrySystem.ts
│  │  └─ rng/SeededRandom.ts
│  ├─ render/                     ← xviewer 组件
│  │  ├─ components/SimulationComponent.ts  PresenterComponent.ts  WorldStreamComponent.ts
│  │  ├─ views/CarView.ts  TrafficView.ts  RoadView.ts  SceneryView.ts  DebrisView.ts
│  │  ├─ damage/DamageVisual.ts
│  │  ├─ camera/CameraRig.ts  Shake.ts  HighlightDirector.ts
│  │  ├─ mirrors/MirrorSystem.ts
│  │  ├─ showroom/ResultShowroom.ts
│  │  ├─ cockpit/Gauges.ts
│  │  └─ quality/QualityManager.ts
│  ├─ platform/
│  │  ├─ input/InputSystem.ts  KeyboardSource.ts  TouchSource.ts
│  │  ├─ audio/AudioEngine.ts  EngineSound.ts
│  │  ├─ assets/AssetPipeline.ts  manifest.ts
│  │  ├─ i18n/I18n.ts
│  │  └─ storage/RecordsStore.ts  Settings.ts
│  ├─ ui/
│  │  ├─ styles/tokens.css  components.css  hud.css  screens.css
│  │  ├─ icons.ts  ScreenManager.ts  UIStore.ts
│  │  └─ screens/Home.ts  Loading.ts  Hud.ts  TouchControls.ts  Pause.ts  Result.ts  Timeline.ts  ReplayControls.ts  PracticeResult.ts  Records.ts  Controls.ts
│  └─ debug/DebugPanel.ts         ?debug=1 时加载：种子、强制险情、画质档、物理参数
└─ tests/
   ├─ unit/                       评分、等级边界、车损合并、调度、记录挤出
   └─ e2e/                        离线冒烟、横竖屏截图、语言切换
```

**依赖规则**（用 ESLint `no-restricted-imports` 强制）：`core/` 不得引用 `render/`、`ui/`、`@xviewer.js/*`；`ui/` 不得引用 `core/` 内部实现，只能通过 `Commands` 与 `UIStore`。

---

## 7. 关键接口示例

### 7.1 Viewer 初始化

```ts
import { Viewer, Orientation, PerformanceMonitor } from '@xviewer.js/core';

const viewer = new Viewer({
  canvas: document.getElementById('canvas') as HTMLCanvasElement,
  orientation: Orientation.AUTO,          // 不强制旋转，竖屏靠 CSS 重排
  maxDPR: quality.initial.dpr,
  shadows: true,
  dracoPath: './vendor/draco/',           // 必须站内，默认值指向 gstatic
  basisPath: './vendor/basis/',
  resolveURL: (url) => new URL(url, document.baseURI).href,
  resources: {
    onProgress: (url, loaded, total) => ui.loading.setProgress(loaded / total),
    onError: (url) => app.fail('asset', url),
  },
});

viewer.add(InputComponent);
viewer.add(SimulationComponent);
viewer.add(PresenterComponent);
viewer.add(CameraRigComponent);
viewer.add(MirrorComponent);
viewer.add(PerformanceMonitor, { args: [{ bounds: quality.bounds, onChange: (m) => quality.apply(m.factor) }] });
viewer.start();
```

> [!NOTE]
> `viewer.add(Constructor, props)` 的 `args` 传参方式来自 xviewer 的 `AddProps` 类型声明，具体写法以 M0 实际跑通为准。

### 7.2 一个渲染组件的形态

```ts
import { Component } from '@xviewer.js/core';

export class PresenterComponent extends Component {
  order = 30;
  source!: StateSource;   // LiveSimSource 或 ReplaySource，可热切换

  update() {
    const alpha = this.source.alpha;
    for (const actor of this.source.actors()) {
      const view = this.views.get(actor.id);
      view.position.lerpVectors(actor.prevPos, actor.pos, alpha);
      view.quaternion.slerpQuaternions(actor.prevRot, actor.rot, alpha);
      view.setBrakeLight(actor.brake);
      view.setDamage(actor.damageVisual);
    }
  }
}
```

### 7.3 核心数据结构

```ts
type SessionKind = 'attract' | 'official' | 'practice';

interface IncidentRecord {
  id: string;
  type: 'A_SUDDEN_BRAKE' | 'B_CUT_IN' | 'C_FALLING_CARGO';
  biomeId: 'plains' | 'mountain' | 'suburb';
  entrySpeedKmh: number;
  startAt: number; firstVisibleAt: number; firstInputAt?: number;
  contactAt?: number; resolvedAt?: number;
  outcome: 'avoided' | 'minor' | 'severe' | 'interrupted';
  damageDelta: number;
  scoreDeductions: { key: string; delta: number }[]; // 供复盘时间轴展示扣分账单
  snapshotRef: string;          // 指向 IncidentSnapshot
}

interface SessionLog {
  sessionId: string; kind: SessionKind; seed: number;
  distanceKm: number; damage: number;
  incidents: IncidentRecord[];
  impacts: Impact[];
  endReason: 'severe' | 'totaled' | 'user';
}
```

---

## 8. 构建、部署与离线约束

- **构建**：`vite build`，`base: './'`，产物为 `dist/` 静态多文件（带哈希文件名），任意静态 HTTP(S) 服务可托管（§2.1）。
- **无第三方请求保障**（T01）：
  1. 构建后脚本扫描 `dist/` 中的 `http(s)://` 链接，白名单外即失败（已确认 xviewer 源码含 gstatic 默认地址，必须被覆盖）。
  2. 部署时建议加响应头 `Content-Security-Policy: default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; img-src 'self' data: blob:; media-src 'self' blob:`，第三方请求会被浏览器直接拦截，问题暴露在开发期。
  3. Playwright 用例拦截所有非本站请求后跑完一局。
- **字体**：Chakra Petch（OFL，已在 `ui/assets/fonts/`）或系统字体栈，随包部署。中文用系统字体，不内嵌大体积中文字库。
- **缓存**：哈希文件名 + 长缓存；`index.html` 与 `locales/` 短缓存。

---

## 9. 测试与调试

| 类型 | 工具 | 覆盖 |
|---|---|---|
| 逻辑单测 | Vitest | 评分五项与等级边界（T11）、车损合并、终局单次结算（T08）、记录 10 条挤出与三项最佳（T13）、调度冷却与上限、存储降级 |
| 确定性测试 | Vitest + 固定种子 | 同种子同输入序列 → 同 `EventLog`，回归检测物理参数改动 |
| 端到端 | Playwright | 离线冒烟（T01）、首页到结算全流程、语言切换不丢进度（T03）、横竖屏截图对比设计稿（T14） |
| 性能 | 内置 `?perf=1` 面板 + 手动实机 | 平均 FPS、P95 帧耗时、画质档变化、内存，按 plan §10.3 记录 |
| 调试面板 | `?debug=1`（lil-gui，仅开发构建） | 种子、强制险情、慢动作倍率、严重碰撞阈值、车辆物理参数热调 |

---

## 10. 里程碑与技术验证

在 plan §11.1 的 M0–M6 基础上，M0 前置四项**技术验证**，任何一项不过关都要在 M1 前调整方案：

| 验证项 | 通过标准 | 不通过时 |
|---|---|---|
| xviewer 1.0.7 + three 0.18x + Vite 打包 | 能加载 GLB（站内 Draco）、组件顺序正确、产物无外链 | 渲染层改为裸 three.js 自写循环（核心层不受影响） |
| Rapier 车辆手感 | 80 km/h 接管无突变、静止可再起步、高速转向平滑回正 | 切回 cannon-es `RaycastVehicle` |
| 手机三面镜 + 主画面 | 中端安卓/iPhone 上 Q1 档 ≥ 30 FPS | 镜面隔帧更新、降分辨率、镜中只渲染车辆与路面 |
| 快照与回放内存 | 50 次险情长局内存增量可控（目标 < 50 MB） | 快照只保留关键字段，旧快照压缩 |

| 阶段 | 架构侧重点 |
|---|---|
| M0 | 工程骨架、依赖规则、xviewer 封装、Rapier 适配、资源管线、站内解码器、离线检测脚本 |
| M1 | 道路分块与浮动原点、车流 IDM、自车、CameraRig、MirrorSystem、InputSystem、首页演示会话、i18n |
| M2 | 险情框架 + 首个险情、ImpactAggregator、DamageModel、Recorder 三件套、初版评分 |
| M3 | 三类险情、DifficultyCurve、BiomeTimeline、EndConditionResolver |
| M4 | AudioEngine、HighlightDirector、五项评分定稿、QualityManager 接入 PerformanceMonitor |
| M5 | 结算展台、时间轴、ReplayPlayer、RetrySystem、RecordsStore |
| M6 | 全量双语核对、许可清单、离线 E2E、双端性能报告 |

---

## 11. 风险与待决事项

| # | 事项 | 影响 | 建议 |
|---|---|---|---|
| 1 | ~~两套 UI 视觉方向并存~~ **✅ 已定稿（融合方案）** | 界面需手工实现 45° 切角组件库（`ui/` 原稿为静态 PNG） | M1 优先封装通用 `.chamfer-box` 切角+描边样式组件，复用 `ui/assets/fonts/` 与 `output/agyui/shared/` 图标和词条 |
| 2 | xviewer 文档少、版本新 | 开发初期摸索成本 | M0 技术验证 + 内部速查表 + 锁版本 |
| 3 | three 基线从 0.160 升至 ≥ 0.181 | 与 plan 文字不一致 | 本文为准，同步更新 plan §2.2 |
| 4 | 物理从 cannon-es 改为 Rapier | 与 plan 文字不一致 | 本文为准，保留适配层与回退路径 |
| 5 | 写实免费车模的许可与体积 | 首屏时间、合规 | M0 选型时同步压缩测试，记录许可 |
| 6 | 严重碰撞阈值、慢动作倍率、反应分阈值 | 手感与评分公平性 | 调试面板热调，试驾后写回配置 |
| 7 | iOS Safari WebGL 内存上限 | 长局崩溃 | 单 WebGL 上下文、对象池、退出本局释放快照、纹理 KTX2 |

---

## 12. 与 plan.md 的差异汇总

| plan 原文 | 本文调整 | 原因 |
|---|---|---|
| §2.2 Three.js 0.160.x | three ≥ 0.181（锁定 0.18x 某一版） | xviewer peer 依赖要求 |
| §2.2 cannon-es 0.20.0 | Rapier 0.21.x，保留 cannon-es 回退 | cannon-es 停更；Rapier 原生快照服务重试功能；WASM 性能更适合手机 |
| §2.2 原生 JavaScript ES Modules | TypeScript + Vite，产物仍为静态多文件 | xviewer 依赖裸模块导入与 `Addons.js`，需打包 tree-shaking；类型约束降低多人协作成本 |
| §9 文件结构 | 按「核心 / 渲染 / 平台 / 界面」四层重组 | 让回放、重试、画质调节互不干扰，并隔离 xviewer 替换风险 |
