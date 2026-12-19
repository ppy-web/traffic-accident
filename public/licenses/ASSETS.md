# 第三方资源与运行依赖许可清单

依据 `doc/plan.md` §8.2 与验收项 T17，记录所有随网页部署的第三方模型、字体、解码器与运行库来源及授权。

下表以源码目录为准。部署后去掉路径中的 `public/` 前缀。[机器可读清单](../assets/manifest.json) 按实际文件记录字节数。Vite 按内容生成的入口和依赖分包由 `index.html` 引用。

## 1. 运行依赖（随构建包部署）

| 名称 | 版本 | 许可 | 来源 | 用途 |
|---|---|---|---|---|
| `three` | 0.187.0 | MIT | https://github.com/mrdoob/three.js | 3D 渲染内核及站内 Draco / Basis 解码器 |
| `@xviewer.js/core` | 1.0.7 | MIT | https://www.npmjs.com/package/@xviewer.js/core | Three.js 插件式组件渲染框架 |
| `@dimforge/rapier3d-compat` | 0.21.0 | Apache-2.0 | https://github.com/dimforge/rapier.js | WASM 刚体与射线车辆物理引擎（含原生快照） |

随包提供 [Three.js MIT](three-MIT.txt)、[xviewer MIT](xviewer-MIT.txt)、[Apache 2.0](Apache-2.0.txt)。xviewer 的 npm 包仅在 package.json 中声明 MIT，未单附版权行。构建时修改了 xviewer 的默认解码器路径和静态字段初始化方式，也将 Three.js 加载器默认资源指向站内。物理模块未经本项目改写。

## 2. 3D 模型与视觉资产

| 资源 ID | 本地路径 | 体积 | 原始来源 | 作者 / 版权方 | 许可 | 署名要求 |
|---|---|---|---|---|---|---|
| `player-sedan` | `public/assets/models/player-sedan-draco.glb` | 1.35 MB（1,353,860 B，自原 11.78 MB 压缩） | https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept | © 2024 Darmstadt Graphics Group GmbH（Eric Chadwick 优化，基于 Unity Fan 的 CC0 公有领域车模）；由本项目经 `gltf-transform` 进行 Draco 网格压缩与贴图缩放优化 | CC-BY-4.0（不含 Khronos 商标标识） | 需保留作者与 CC-BY-4.0 声明 |
| `player-sedan-mobile` | `public/assets/models/player-sedan-mobile.glb` | 629 KB | 同上，基于本项目 `player-sedan` 减面并重新压缩 | © 2024 Darmstadt Graphics Group GmbH，原作者及优化者同上 | CC-BY-4.0 | 保留同上署名与许可声明 |
| `traffic-truck` | `public/assets/models/traffic-truck-draco.glb` | 869 KB（869,328 B，自原 5.89 MB 压缩） | https://vinish.dev/free-3d-models/trucks（原文件 `flatbed-truck.glb`，*Flatbed Truck / Dropside 6x4*） | vinish.dev（Vinish Kapoor，原创无商标通用货车模型）；由本项目经 `gltf-transform` 进行去重、WebP（≤ 1024）与 Draco 压缩优化 | CC-BY-4.0 | 需保留作者与 CC-BY-4.0 声明并注明已修改：`“Flatbed Truck” by vinish.dev (https://vinish.dev/free-3d-models/), CC BY 4.0` |
| `traffic-truck-mobile` | `public/assets/models/traffic-truck-mobile.glb` | 296 KB（295,872 B） | 同上，基于原 `flatbed-truck.glb` 裁剪不可见内饰/紧固件、分材质减面至 15,907 面并经 WebP（≤ 512）与 Draco 压缩（见 `assets-src/truck/README.md`） | vinish.dev（Vinish Kapoor）；由本项目生成移动端 LOD | CC-BY-4.0 | 保留同上署名、许可与已修改声明 |

## 3. 字体资产

| 名称 | 本地路径 | 许可 | 署名 / 许可文件 |
|---|---|---|---|
| Chakra Petch（BoldItalic / SemiBold） | `public/assets/fonts/ChakraPetch-*.ttf` | SIL Open Font License 1.1 (OFL) | 随包附带 `public/assets/fonts/OFL.txt` |

© 2018 The Chakra Petch Project Authors。[项目来源](https://github.com/m4rc1e/Chakra-Petch) · [OFL 原文](../assets/fonts/OFL.txt)。BoldItalic 80,828 字节，SemiBold 78,604 字节。中文使用设备字体。

## 4. 解码器资产（站内托管，零外链）

| 名称 | 本地路径 | 许可 | 来源 |
|---|---|---|---|
| Draco glTF WASM Decoder | `public/vendor/draco/` | Apache-2.0 | 复制自 `node_modules/three/examples/jsm/libs/draco/gltf/`（three@0.187.0） |
| Basis / KTX2 Transcoder | `public/vendor/basis/` | Apache-2.0 | 复制自 `node_modules/three/examples/jsm/libs/basis/`（three@0.187.0） |

[Google Draco](https://github.com/google/draco) 和 [Binomial Basis Universal](https://github.com/BinomialLLC/basis_universal) 共用随包的 [Apache 2.0 文本](Apache-2.0.txt)。当前四个 GLB 含 WebP 贴图和 Draco 网格，Basis 作为框架的可选解码器保留。

## 5. 车模署名与项目自制部分

[Car Concept](https://github.com/KhronosGroup/glTF-Sample-Assets/blob/main/Models/CarConcept/README.md#license) 的移动版为 628,680 字节。两版均在渲染时更换车窗材质，对尾灯、车漆和损伤作动态处理。原模型中的 Khronos 与 3D Commerce 标志仍归原权利方所有。

“Flatbed Truck” by vinish.dev (https://vinish.dev/free-3d-models/), CC BY 4.0. Modified for web delivery and in-game brake lights. See the [truck collection](https://vinish.dev/free-3d-models/trucks).

两个模型的来源、作者和压缩修改见第 2 节。[CC BY 4.0 许可全文](CC-BY-4.0.txt) · [许可页面](https://creativecommons.org/licenses/by/4.0/)。

路面、路牌、树木、楼群、隧道、桥梁、驾驶舱、简化车模、掉落箱体、车损纹理与碎片均由项目代码生成。引擎、胎噪、风声、车流、预警和碰撞声由 Web Audio 实时合成。界面图标、站点图标和两套文案随项目提供。
