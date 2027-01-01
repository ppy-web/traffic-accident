# 高速判官 · 写实质感与高性能平衡升级方案

2026-12-28 · 规划稿（供本机 Codex 分阶段实施） · [首版计划](plan.md) · [高速判官 v2.1](judge-v2.1-plan.md) · [架构设计](architecture.md) · [M3–M6 性能基线](m3-m6-report.md)

## 0. 一句话目标与策略

在不引入重型多 Pass 后处理（不加全屏 HDR Bloom / SSR / SSAO）、**保证桌面 Q3 ≥ 46–52 FPS（P95 ≤ 32 ms）且移动 Q1 稳住 ≥ 30 FPS** 的前提下，采用 **“先省油，再加料”** 策略：

1. **先回收 20–30% 隐藏渲染浪费**：去掉低矮灌木的高开销 `alphaTest` 阴影投射、收紧阴影视锥提升纹素利用率、收窄树片透明留白、严格清理后视镜中的高模与次要细节。
2. **再以零额外 Pass 着色器与轻量实例化拉满质感**：补齐四时段真实环境反射、干湿分区路面与雨夜解析光带倒影、受光树冠、逆反射高速路牌、全车清漆微闪与底盘路尘、座舱皮革质感、隧道柔光与夜间都市窗灯。

```mermaid
flowchart LR
    A["性能开源（省油 ~20-30%）"] --> A1["灌木移出阴影投射\n收紧树片透明边界"]
    A --> A2["阴影视锥收紧至 42m\n阴影更锐利且省填充"]
    A --> A3["镜面剔除高模与细件\n严格 Layer 3 分层"]

    B["零 Pass 质感升级（加料 ~10-15%）"] --> B1["4 时段 PMREM 环境光\n+ 太阳暖散射雾效"]
    B --> B2["单 Pass 沥青粗糙度\n+ 雨夜水洼与光带倒影"]
    B --> B3["受光树叶/逆反射路牌\n+ 全车路尘微闪与玻璃分级"]
    B --> B4["隧道光晕/建筑夜景窗灯\n+ 座舱皮革与雨天水雾"]

    A1 & A2 & A3 --> C["净结果：写实质感跃升\n帧率持平甚至更高"]
    B1 & B2 & B3 & B4 --> C
```

---

## 1. 现状诊断（代码与实机画面实锤）

对照当前实机截图（[home.jpg](visual/home.jpg)、[city.jpg](visual/city.jpg)、[tunnel.jpg](visual/tunnel.jpg)、[cockpit.jpg](visual/cockpit.jpg)、[dusk.jpg](visual/v21/dusk.jpg)、[rain.jpg](visual/v21/rain.jpg)、[truck.jpg](visual/v21/truck.jpg)、[aurora.jpg](visual/v21/aurora.jpg)）与渲染层源码，核心短板集中在 7 处：

| 维度 | 现状代码位置与问题 | 实际观感 / 性能后果 |
|---|---|---|
| **光照与环境反射** | [Landscape.ts](../src/render/views/Landscape.ts) 全天候仅生成 1 张白昼 `PMREM`；白天 `ambient=0.91`、`env=1.12` 偏高且太阳偏白高仰角 | 白天发灰发平、立体感弱；黄昏/雨夜/极光里车漆与玻璃仍在反射灰暗的白天蓝天 |
| **干湿路面材质** | [Pavement.ts](../src/render/views/Pavement.ts) 使用固定标量 `roughness=0.855`；[HighwayView.ts](../src/render/views/HighwayView.ts) 雨天仅全局降粗糙度并染蓝 | 干路缺轮辙抛光光泽，标线过于数码平滑；雨夜整条路像均匀涂油的蓝塑料，缺水洼质感与车灯/路灯拉长倒影 |
| **无光照物体穿帮** | 树木（[Terrain.ts](../src/render/views/Terrain.ts)）、隧道内壁（[Scenery.ts](../src/render/views/Scenery.ts)）、高速路牌（[RoadFurniture.ts](../src/render/views/RoadFurniture.ts)）均用 `MeshBasicMaterial({ toneMapped: false })` | 树木像纸片、不吃阳光方向；雨夜和极光中绿色高速龙门牌亮得像巨型发光 LED 电视 |
| **交通车与自车质感** | [TrafficView.ts](../src/render/views/TrafficView.ts) 的 `batches[1]` 与 [TrafficModels.ts](../src/render/views/TrafficModels.ts) 的 `truckBodies` 用默认 `MeshStandardMaterial`（Three.js 默认 `roughness=1.0`）；[UtilityBodies.ts](../src/render/views/vehicles/UtilityBodies.ts) 色块偏干净 | NPC 车辆玻璃、轮毂、镀铬全成“100% 哑光泥塑”；重卡近看偏积木塑料；自车底盘接触阴影外圈溢出过宽 |
| **驾驶舱内饰** | [CarView.ts](../src/render/views/CarView.ts) 与 [SedanRig.ts](../src/render/views/SedanRig.ts) 仪表台/A 柱接近纯黑平面，缺皮革微粒与屏幕微光反照 | 驾驶舱下半部分层次发闷，缺少真车内饰与前风挡边界的真实质感 |
| **建筑与隧道细节** | [Scenery.ts](../src/render/views/Scenery.ts) 高楼 `facade()` 仅 256×512 且无夜间亮灯；[Crossings.ts](../src/render/views/Crossings.ts) 隧道消防箱是纯红白方块、顶灯无光晕 | 城郊高楼重复单调、夜景死黑；隧道缺少反光瓷砖、排烟熏黑与灯具光晕层次 |
| **隐藏性能浪费** | [Terrain.ts](../src/render/views/Terrain.ts) 每块 60 丛低矮灌木 + 24 棵树全开 `castShadow` + `alphaTest` 写 2048 阴影图；[Landscape.ts](../src/render/views/Landscape.ts) 阴影视锥 `52×52` 偏松；三面后视镜重复绘制部分非必要细节 | Intel UHD 1080p Q3 约 46 FPS（P95 36 ms），大量 GPU 时间浪费在看不见的阴影与镜面冗余绘制上 |

---

## 2. 通用工程红线（所有阶段必须遵守）

1. **严禁改动核心模拟层**：不修改 `src/core/` 下的物理、车流、险情、评分、回放、快照及天气时间轴逻辑；不改变渲染与模拟的读写边界。
2. **零运行时着色器重编**：晴天/黄昏/雨夜/极光/隧道切换必须全部通过共享 `uniform` 驱动，禁止运行时增减光源或切换材质宏开关；所有 `onBeforeCompile` 必须声明唯一且稳定的 `customProgramCacheKey()`，并在启动阶段预编译/预热。
3. **100% 离线零外链**：禁止引入任何外部 CDN 资源或在线贴图，所有新增细节纹理均采用程序化 Canvas / DataTexture / GLSL 生成，且 `npm run build`（含 `scripts/check-offline.mjs`）必须通过。
4. **严格保护既有测试契约**：
   - `tests/unit/records-quality.test.ts` 保证 Q0–Q3 三面后视镜随时可用，保留近车模型。自 U4 起默认使用智能模式。中央镜始终更新，邻道后方 30 m 内有车、变道或后方险情时拉出对应侧镜，触发结束后保留 1.5 秒。设置可改为始终三面或仅中央。收起的侧镜跳过离屏绘制。
   - `tests/unit/visual-assets.test.ts`：保持 `roadSurface` 边界法线、UV 与隧道衔接顶点色连续性，`barriers` / `overheadBillboards` / `terrainHeight` 等导出接口签名与返回值行为兼容；
   - 尊重 `reducedMotion`（减弱动效）开关：风摇、雨雾喷溅、高速微抖与动态光晕在开启时须自动收敛或关闭；
   - 保持 `FrameRing` 回放、拖动进度条、浮动原点平移（`originOffsetZ`）下所有新增视觉效果确定性同步，无跳变闪烁。

---

## 3. 分阶段实施蓝图（M1 ~ M4）

> 建议每阶段独立开分支/独立提交，先采基线，再按 **M1 → M2 → M3 → M4** 顺序由本机 Codex 逐段落地并过门禁验收。

### 阶段 M1：性能开源 + 电影级光影与四时段环境反射

**目标**：先省出 20%+ GPU 帧时间，并一举消除“白天发灰、黄昏/雨夜/极光反射蓝天、树木无光照像纸片”三大核心失真。

**主要涉及文件**：
- `src/render/views/Terrain.ts`
- `src/render/views/Landscape.ts`
- `src/render/views/Daylight.ts`
- `src/render/views/HighwayView.ts`
- `src/render/mirrors/MirrorSystem.ts`
- `src/render/views/RoadFurniture.ts`
- `src/render/components/PipelineComponents.ts` / `src/main.ts`（仅透传所需 `weather` / `reducedMotion` / 光照参数）

**实施细则**：
1. **阴影与渲染层瘦身（省油）**：
   - `Terrain.ts`：将 `bush = true` 的 60 丛低矮灌木拆出到独立 `StaticBatch`（`castShadow = false`），仅高大乔木保留 `castShadow = true`，大幅削减阴影 Pass 的 `alphaTest` 丢弃开销；核对 `species` 裁剪边界，尽量缩减透明留白像素。
   - `Landscape.ts`：阴影正交相机 `size` 由 `52` 收紧到 `42`（目标中心前移至 `z - 13`），微调 `shadow.bias = -0.0002`、`shadow.normalBias = 0.014`，保持像素对齐吸附逻辑，使同样阴影分辨率下车身/护栏投影显著更锐利。
   - `RoadFurniture.ts` / `Crossings.ts` / `MirrorSystem.ts`：梳理仅主视图可见的高细碎装饰（如桥面细栏杆、门架斜撑等）归入 Layer 3，保证三面镜仍清晰可见车流、道路、桥隧主体与天际，同时减少镜面额外 3 Pass 的几何负担。
2. **四时段真实 PMREM 环境反射 + 电影光比**：
   - `Daylight.ts` & `Landscape.ts`：保留原有白天 `country-light` PMREM；启动时额外用程序化轻量等距圆柱贴图（256×128，一次性生成耗时 < 25 ms）预烘焙 **黄昏（dusk）**、**雨夜（night）**、**极光（aurora）** 对应的环境贴图或 PMREM。在 `daylight().update()` 中根据当前主导天气平滑切换（或在无重编前提下同步更新环境光着色与高光反射），彻底解决黄昏/极光车身反射白天蓝天的问题。
   - 调校白天光照与对比度：适当压低过亮的 `ambient.intensity`（约 `0.91 → 0.66–0.72`），微调太阳仰角与冷暖色温分离（暖日光 `0xfff0d4` + 清澈冷天空 `0xbad8ff` + 暖灰地面漫反射 `0x9c8e7c`），拉出立体明暗体积。
   - 在 `Landscape.ts` 的 `skyHaze` 中注入极简 **太阳方向 Mie 暖光散射**（基于视线与太阳方向点积 `pow(max(dot(ray, sunDir), 0.0), 6.0)`，随 `dusk/night` 调制），远景雾呈现自然空气透视感，0 额外 Pass。
3. **植被受光升级（单 Draw Call 树冠着色）**：
   - `Terrain.ts`：将 `this.leaves` 从 `MeshBasicMaterial({ toneMapped: false })` 升级为带 `toneMapped: true` 的轻量自定义受光着色器（保留 1 Draw Call、保留 `skyHaze` 远景衔接、共享太阳方向/天气颜色 Uniform）：
     - 依据树冠相对高度（顶点色/UV）估算柔光法线，计算太阳 **Wrap Diffuse** + 树梢逆光暖透射边缘（黄昏尤美）+ 天空/地面半球漫反射；
     - 叠加极轻微的树梢风动摇摆（由 `uTime` 与 `uWind` 控制，开启 `reducedMotion` 时设为 0）。

---

### 阶段 M2：干湿分区路面、雨夜水洼与零 Pass 光带倒影

**目标**：让玩家 70% 视线落点的公路路面具备真实沥青质感、轮辙抛光、逆反射标线、雨夜积水与璀璨倒影，并补齐雨天轮胎水雾。

**主要涉及文件**：
- `src/render/views/Pavement.ts`
- `src/render/views/HighwayView.ts`
- `src/render/effects/NightLights.ts`
- `src/render/effects/WeatherFx.ts`
- `src/render/views/TrafficView.ts`（仅雨夜近车尾灯路面反光与水雾位置读取）
- `src/render/components/PipelineComponents.ts`

**实施细则**：
1. **干路轮辙抛光、标线磨损与逆反射**：
   - `Pavement.ts`：
     - 保留 `markings()` 现有车道布局与 `roadSurface()` 顶点色边界契约（保护 `visual-assets.test.ts`）。
     - 同步生成 1 张轻量单通道/多通道特征图（或复用 `markings()` 纹理的 Alpha / 辅助小图）标注**轮辙抛光带**与**标线区域**，在 `onBeforeCompile` 的 `#include <roughnessmap_fragment>` 中驱动 `roughnessFactor`：轮辙压光处 `~0.54–0.64`，中央油迹与路肩 `~0.88–0.95`，白/黄热熔标线 `~0.42`。
     - 在车道白虚线和黄实线上叠加细微压胎断边/颗粒透出，并加入**大灯扇区逆反射增亮**（夜间/隧道内当路面片元落入玩家车前方大灯扇区时，标线自然提亮反光）。
     - 每 36 m 叠加极细微的横向伸缩缝暗线（与 `SpeedFx.ts` 的 36 m 伸缩缝“咯噔”严格对齐），增强视觉-触觉联动并弱化远景平铺感。
2. **雨夜积水水洼 + 解析拉伸倒影（0 额外 RenderTarget）**：
   - `Pavement.ts` & `HighwayView.ts`：
     - 注入共享天气 Uniform（`uRain`、`uNight`、`uDusk`、`uAurora`、`uOriginZ`、`uCarPos`、`uCarDir`），取消旧版把整条路均匀染蓝压低 roughness 的粗暴做法。
     - 利用已有的 `aggregate` 贴图做双频噪声 + 车辙权重，生成**自然积水水洼遮罩**：积水区域 `roughness` 压低至 `0.06–0.12` 且法线抚平，呈现深沉如镜的水泽；周围湿沥青维持 `0.38–0.52` 粗糙度并适度加深暗湿反差。
     - 在路面片元着色器中解析计算 **纵向拉长高光带（Anisotropic Specular Streaks）**：按 40 m 周期的路灯位置与 10 m 周期的隧道顶灯位置，沿视线方向在湿沥青/水洼上拉出柔和的亮光倒影条纹（成本 < 0.25 ms）。
3. **尾灯湿面红光反射池 + 雨夜轮胎水雾尾流**：
   - `NightLights.ts` & `TrafficView.ts`：在雨夜与隧道内，为自车和前方近车尾灯/制动灯在路面贴地处叠加轻量 `InstancedMesh` 纵向拉长红光反射池（刹车时明显加亮拉长）。
   - `WeatherFx.ts`：雨天车速 > 50 km/h 时，在玩家车与前方 65 m 内近车后轮后方渲染 1 个 `InstancedMesh` 柔化**轮胎水雾喷溅**（Q0 关闭，Q1/Q2/Q3 分级控制粒子数，开启 `reducedMotion` 时大幅减弱/隐藏）。

---

### 阶段 M3：全车材质精修、底盘接地感与沉浸驾驶舱

**目标**：消除交通车“哑光泥塑感”与工程车“干净积木感”，升级四款自车的漆面微闪、接地阴影与驾驶舱高级质感。

**主要涉及文件**：
- `src/render/views/TrafficView.ts`
- `src/render/views/TrafficModels.ts`
- `src/render/effects/BodyDamage.ts`
- `src/render/effects/PaintReflections.ts`
- `src/render/views/CarView.ts`
- `src/render/views/SedanRig.ts`
- `src/render/views/vehicles/UtilityBodies.ts`
- `src/render/views/Showroom.ts`

**实施细则**：
1. **修复交通车“100% 哑光泥塑”缺陷**：
   - `TrafficView.ts`：将 `parts` 拆为两批共享同变换的 `InstancedMesh`：
     - **光泽件**（车窗玻璃、轮毂、镀铬件）：`roughness: 0.14, metalness: 0.56, envMapIntensity: 1.35`；
     - **哑光件**（轮胎橡胶、进气格栅、底盘、门框密封条）：`roughness: 0.84, metalness: 0.12`。
     - 主车漆 `batches[0]` 调校为 `metalness: 0.52, roughness: 0.24, envMapIntensity: 1.35`。仅多 1 次 Draw Call，全路交通车质感立变。
   - `TrafficModels.ts`：修正远景货车 `truckBodies` 默认 `roughness=1.0` 的问题（改为 `roughness: 0.55, metalness: 0.22`），近景高模玻璃增强环境反射通透感。
2. **全车清漆微闪、底部路尘 AO 与精准接地阴影**：
   - `BodyDamage.ts` & `PaintReflections.ts`：
     - 在 `BodyDamage.ts` 既有的统一着色器中追加两项零 Draw Call 细节：
       1. **底盘路尘与自遮蔽渐变**：按车身局部高度 `bodyPoint.y` 在离地 0–32 cm 范围内柔和压暗并微升粗糙度（`roughness +0.16`），让轿车、SU7、V800、渣土重卡车底裙边与保险杠下沿都有真实接地厚重感；
       2. **车漆金属微闪（Micro-Flake Sparkle）**：仅在 `Coachwork` 且近距镜头（距离衰减防闪烁）叠加细腻的高频颗粒清漆微闪。
     - 扩展 `PaintReflections.ts` 接入当前天气权重 Uniform（`uDusk`、`uNight`、`uAurora`），使车身倒影的树带、护栏和天空光带色调随阶段自然变化，并加入雨夜高杆路灯掠过车顶的柔和流光条。
   - `UtilityBodies.ts`：为渣土重卡绿色防尘篷布生成程序化**斜纹帆布纹理与细微褶皱**，给翻斗箱加轻微金属漆使用痕迹，去掉玩具塑料感。
   - `CarView.ts`：重绘玩家底盘 `ContactShadow` 贴图——收紧外溢黑边，突出车底核心浓影与四轮接地点暗核，并随隧道覆盖度动态调制透明度避免双重叠黑。
3. **驾驶舱与结算展台精修**：
   - `CarView.ts` & `SedanRig.ts`：生成 1 张 128×128 可平铺程序化**汽车皮革/软搪塑颗粒法线与粗糙度贴图**，应用到仪表台、门饰板与方向盘；在仪表罩内壁和方向盘上沿加入柔和的**屏幕环境反照微光**；为前风挡边缘加极淡的玻璃 Fresnel 层次（不遮挡视野，Q0 关闭）。
   - `Showroom.ts`：同步微调展台补光与地面渐变/轮下阴影，确保结算 3D 检视与导出的战绩卡海报呈现升级后的漆面与微闪质感。

---

### 阶段 M4：沿途环境去“玩具感”——路牌、护栏、隧道与夜景都市

**目标**：清除最后几处“程序生成痕迹”，统一白天、黄昏、雨夜、极光与隧道五种场景的整体电影感。

**主要涉及文件**：
- `src/render/views/RoadFurniture.ts`
- `src/render/views/Crossings.ts`
- `src/render/views/Scenery.ts`
- `src/render/effects/NightLights.ts`
- `src/render/effects/SpeedFx.ts`

**实施细则**：
1. **逆反射高速路牌 & 写实防眩板/波形护栏**：
   - `RoadFurniture.ts`：
     - 龙门指路牌（`overheadSigns`）取消 `MeshBasicMaterial({ toneMapped: false })`“夜光电视机”效果，改用受光材质 + 轻量 **车灯逆反射片元着色**：白天正常受日光与天空光照；黄昏/雨夜/极光整体合理压暗，当玩家大灯扇区靠近照射时，文字、箭头和白边发出真实的反光膜高亮！
     - 中央绿色防眩板降低荧光绿饱和度，增加底部泥尘渐变与顶部棱线微亮；镀锌波形护栏增加细微金属拉丝/老化明暗变化，消除塑料护栏感。
2. **隧道沉浸氛围重做**：
   - `Crossings.ts` & `Scenery.ts`：
     - 隧道内壁（`detailSurface(..., true)`）增加**下方釉面反光瓷砖微高光 + 顶部尾气熏黑渐变**；
     - 为隧道顶部灯管合批叠加轻量 `AdditiveBlending` **柔光光晕片**（1 Draw Call），呈现柔和的灯雾体积感；
     - 用程序化 Canvas 贴图替换消防箱纯红白方块（暗红金属柜门、透明视窗、细边框与微弱绿灯）。
3. **城郊高楼高清立面与夜间万家灯火**：
   - `Scenery.ts`：将 `facade()` 从 256×512 升级为 512×1024（增加窗框深浅、遮檐阴影、窗帘/百叶变化与玻璃天空渐变），并同步生成**随机窗灯发光遮罩**；通过共享 `uNight / uDusk / uAurora` Uniform 在黄昏/雨夜/极光时平滑点亮暖黄/冷白窗灯，0 新增几何与 Draw Call。
4. **路灯柔光晕 & 高速后处理轻量优化**：
   - `NightLights.ts`：为高杆路灯灯头补充极轻 `InstancedMesh` 柔光光晕（与 M2 路面湿反光带上下呼应）。
   - `SpeedFx.ts`：优化 Q2 档径向模糊采样（6 tap → 4 tap），进一步降低极速段在核显/中端机上的填充压力。

---

## 4. 验收门禁与性能基线流程

### 4.1 开工前：先留基线
在派发 M1 前，建议在本机先运行并留存当前基线（避免后续全凭感觉评估）：

```powershell
git checkout -b feat/realism-perf
npm run test:perf -- chrome rain
```

记录 `output/qa/chrome.json` 与 `output/qa/rain.json` 中的 `fps`、`p95ms`、`maxMs` 和各画质档停留时间，作为全流程性能红线。

### 4.2 每阶段必过门禁（M1–M4 每完成一阶段均执行）

```powershell
npm run typecheck
npm run lint
npm test -- --maxWorkers=1
npm run build
npm run check:offline
npm run test:perf -- chrome rain
```

**放行标准**：
- 类型检查、ESLint、全量单元测试、离线资源检查 **100% 通过**；
- `chrome` 与 `rain` 平均 FPS **不低于开工前基线**（目标提升或持平），P95 帧耗时不恶化，无 >120 ms 新卡顿尖峰；
- 人工打开 `npm run preview` 核对 6 个关键画面：**白天跟车、黄昏逆光、雨夜、隧道、驾驶舱、渣土重卡/城郊**，确认无闪烁、无穿帮、无回放不同步。

---

## 5. 可直接发给本机 Codex 的分阶段任务单

> 使用建议：每次只发 **1 个阶段** 给本机 Codex（交互模式直接粘贴，或用 `codex exec` 传入），跑完第 4 节全部门禁并目视验收后，再发下一阶段。

### 阶段 M1 任务单（性能开源 + 光影与四时段反射）

```text
请严格按照仓库内 doc/realism-perf-plan.md 的「第 2 节 通用工程红线」与「第 3 节 阶段 M1」实施改造。

要求：
1. 仅修改 M1 列出的渲染层文件（严禁修改 src/core/）。
2. 先完成阴影与渲染层瘦身（灌木移出 castShadow、收紧阴影视锥与树片裁剪、整理镜面 Layer 3 分层），再实现四时段轻量 PMREM 环境反射、白天光比与 Mie 太阳散射雾效、以及单 Draw Call 受光树冠着色器（尊重 reducedMotion）。
3. 所有天气切换均走 uniform，禁止运行时重编 shader，每个 onBeforeCompile 必须配置唯一 customProgramCacheKey。
4. 完成后依次运行并确保全部通过：
   - npm run typecheck
   - npm run lint
   - npm test -- --maxWorkers=1
   - npm run build
   - npm run check:offline
   - npm run test:perf -- chrome rain
5. 汇报改动清单、测试结果以及 chrome/rain 的 FPS 与 P95 对比数据。
```

### 阶段 M2 任务单（干湿路面、雨夜水洼倒影与轮胎水雾）

```text
请严格按照仓库内 doc/realism-perf-plan.md 的「第 2 节 通用工程红线」与「第 3 节 阶段 M2」实施改造。

要求：
1. 仅修改 M2 列出的渲染层文件（严禁修改 src/core/），确保 roadSurface 边界顶点属性继续满足 tests/unit/visual-assets.test.ts。
2. 实现干路轮辙抛光粗糙度分区、标线轻微磨损与大灯逆反射、每 36m 伸缩缝视觉线；实现雨夜双频水洼粗糙度遮罩与 0 额外 RT 的解析拉伸光带倒影；补充雨夜/隧道尾灯路面反光池与轮胎水雾尾流（Q0 关闭，尊重 reducedMotion）。
3. 保持零运行时 shader 重编与零外链，并在启动预热阶段覆盖新增材质。
4. 完成后依次运行并确保全部通过：
   - npm run typecheck
   - npm run lint
   - npm test -- --maxWorkers=1
   - npm run build
   - npm run check:offline
   - npm run test:perf -- chrome rain
5. 汇报改动清单、测试结果以及 chrome/rain 的 FPS 与 P95 对比数据。
```

### 阶段 M3 任务单（全车材质精修、接地感与驾驶舱升级）

```text
请严格按照仓库内 doc/realism-perf-plan.md 的「第 2 节 通用工程红线」与「第 3 节 阶段 M3」实施改造。

要求：
1. 仅修改 M3 列出的渲染层文件（严禁修改 src/core/）。
2. 修复 TrafficView 与 TrafficModels 中默认 roughness=1.0 导致的哑光泥塑问题（拆出光泽件与哑光件批次，严格控制仅新增极少 Draw Call）；在 BodyDamage 与 PaintReflections 中统一加入低成本底部路尘 AO、清漆近距微闪与多时段反射着色；为渣土重卡篷布添加程序化织纹；收紧玩家底盘接触阴影；为驾驶舱添加程序化皮革颗粒贴图、屏幕环境微光与极淡前风挡 Fresnel，并同步润色 Showroom 展台。
3. 保证车损变形、四款车型切换、回放拖动与战绩卡导出（Showroom.capture）完全正常。
4. 完成后依次运行并确保全部通过：
   - npm run typecheck
   - npm run lint
   - npm test -- --maxWorkers=1
   - npm run build
   - npm run check:offline
   - npm run test:perf -- chrome rain
5. 汇报改动清单、测试结果以及 chrome/rain 的 FPS 与 P95 对比数据。
```

### 阶段 M4 任务单（路牌、护栏、隧道、夜景都市与收尾优化）

```text
请严格按照仓库内 doc/realism-perf-plan.md 的「第 2 节 通用工程红线」与「第 3 节 阶段 M4」实施改造。

要求：
1. 仅修改 M4 列出的渲染层文件（严禁修改 src/core/），确保 barriers 与 overheadBillboards 等契约测试继续通过。
2. 将高速龙门路牌升级为受光 + 车灯逆反射着色器（告别夜光电视感），润色中央绿色防眩板与波形护栏；升级隧道内壁瓷砖光泽/熏黑渐变、合批顶灯柔光光晕片与消防箱细节贴图；升级城郊建筑 512x1024 程序立面与多时段夜间自发光窗灯（0 新增网格）；为路灯灯头补充柔光晕并优化 SpeedFx 在 Q2 档的采样开销。
3. 完成后依次运行并确保全部通过：
   - npm run typecheck
   - npm run lint
   - npm test -- --maxWorkers=1
   - npm run build
   - npm run check:offline
   - npm run test:perf -- chrome rain
4. 汇报全阶段最终改动清单、测试结果以及与基线相比的 FPS / P95 性能总结。
```
