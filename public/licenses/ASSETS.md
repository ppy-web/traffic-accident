# 第三方资源与运行依赖许可清单

依据 `doc/plan.md` §8.2 与验收项 T17，记录所有随网页部署的第三方模型、字体、解码器与运行库来源及授权。

## 1. 运行依赖（随构建包部署）

| 名称 | 版本 | 许可 | 来源 | 用途 |
|---|---|---|---|---|
| `three` | 0.187.0 | MIT | https://github.com/mrdoob/three.js | 3D 渲染内核及站内 Draco / Basis 解码器 |
| `@xviewer.js/core` | 1.0.7 | MIT | https://www.npmjs.com/package/@xviewer.js/core | Three.js 插件式组件渲染框架 |
| `@dimforge/rapier3d-compat` | 0.21.0 | Apache-2.0 | https://github.com/dimforge/rapier.js | WASM 刚体与射线车辆物理引擎（含原生快照） |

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

## 4. 解码器资产（站内托管，零外链）

| 名称 | 本地路径 | 许可 | 来源 |
|---|---|---|---|
| Draco glTF WASM Decoder | `public/vendor/draco/` | Apache-2.0 | 复制自 `node_modules/three/examples/jsm/libs/draco/gltf/`（three@0.187.0） |
| Basis / KTX2 Transcoder | `public/vendor/basis/` | Apache-2.0 | 复制自 `node_modules/three/examples/jsm/libs/basis/`（three@0.187.0） |
