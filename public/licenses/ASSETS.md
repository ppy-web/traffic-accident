# 第三方资源与运行依赖许可清单

依据 `doc/plan.md` §8.2 与验收项 T17，记录所有随网页部署的第三方模型、字体、解码器与运行库来源及授权。

下表以源码目录为准。部署后去掉路径中的 `public/` 前缀。[机器可读清单](../assets/manifest.json) 按实际文件记录字节数。Vite 按内容生成的入口和依赖分包由 `index.html` 引用。

## 1. 运行依赖（随构建包部署）

| 名称 | 版本 | 许可 | 来源 | 用途 |
|---|---|---|---|---|
| `three` | 0.187.0 | MIT | https://github.com/mrdoob/three.js | 3D 渲染内核及站内 Draco 解码器 |
| `@xviewer.js/core` | 1.0.7 | MIT | https://www.npmjs.com/package/@xviewer.js/core | Three.js 插件式组件渲染框架 |
| `@dimforge/rapier3d-compat` | 0.21.0 | Apache-2.0 | https://github.com/dimforge/rapier.js | WASM 刚体与射线车辆物理引擎（含原生快照） |

随包提供 [Three.js MIT](three-MIT.txt)、[xviewer MIT](xviewer-MIT.txt)、[Apache 2.0](Apache-2.0.txt)。xviewer 的 npm 包仅在 package.json 中声明 MIT，未单附版权行。构建时修改了 xviewer 的默认解码器路径和静态字段初始化方式，也将 Three.js 加载器默认资源指向站内。物理模块未经本项目改写。

## 2. 3D 模型与视觉资产

| 资源 ID | 本地路径 | 体积 | 原始来源 | 作者 / 版权方 | 许可 | 署名要求 |
|---|---|---|---|---|---|---|
| `player-sedan` | `public/assets/models/player-sedan-draco.glb` | 见资源清单 | 轩逸·经典外观参考，Blender 参数化建模 | 本项目 | 项目自制网格 | 见第 5 节 |
| `player-sedan-mobile` | `public/assets/models/player-sedan-mobile.glb` | 见资源清单 | 同上，移动端精简版 | 本项目 | 项目自制网格 | 见第 5 节 |
| `player-howo` | `public/assets/models/player-howo.glb` | 见资源清单 | [HOWO 7 6×4 样本](https://cfao.co.zm/wp-content/uploads/2023/brochure/2023-07-26-HOWO-7-SERIES-TIPPER-%28FINAL%29.pdf#page=1)仅作外观参考，Blender 参数化建模 | 本项目 | 项目自制网格 | 不含样本图片 |
| `player-howo-mobile` | `public/assets/models/player-howo-mobile.glb` | 见资源清单 | 同上，移动端精简版 | 本项目 | 项目自制网格 | 同上 |
| `impact` | `public/assets/models/impact.glb` | 见资源清单 | 冲击弹，Blender 参数化建模及顶点色涂装 | 本项目 | 项目自制网格 | 无 |
| `traffic-sedan` | `public/assets/models/traffic-sedan.glb` | 63,136 B | [Executive Sedan](https://vinish.dev/free-3d-models/realistic-cars) | vinish.dev（Vinish Kapoor） | CC BY 4.0 | 保留第 5 节署名与修改说明 |
| `traffic-truck` | `public/assets/models/traffic-truck-draco.glb` | 869 KB（869,328 B，自原 5.89 MB 压缩） | https://vinish.dev/free-3d-models/trucks（原文件 `flatbed-truck.glb`，*Flatbed Truck / Dropside 6x4*） | vinish.dev（Vinish Kapoor，原创无商标通用货车模型）；由本项目经 `gltf-transform` 进行去重、WebP（≤ 1024）与 Draco 压缩优化 | CC-BY-4.0 | 需保留作者与 CC-BY-4.0 声明并注明已修改：`“Flatbed Truck” by vinish.dev (https://vinish.dev/free-3d-models/), CC BY 4.0` |
| `traffic-truck-mobile` | `public/assets/models/traffic-truck-mobile.glb` | 296 KB（295,872 B） | 同上，基于原 `flatbed-truck.glb` 裁剪不可见内饰/紧固件、分材质减面至 15,907 面并经 WebP（≤ 512）与 Draco 压缩 | vinish.dev（Vinish Kapoor）；由本项目生成移动端 LOD | CC-BY-4.0 | 保留同上署名、许可与已修改声明 |

下列环境贴图均在 `public/assets/textures/`，字节数见[资源清单](../assets/manifest.json)。

| 文件 | 原作与作者 | 许可与处理 |
|---|---|---|
| `day-sky.webp`、`country-light.webp` | [Rural Asphalt Road](https://polyhaven.com/a/rural_asphalt_road) · Alexander Scholten | [CC0](https://polyhaven.com/license)，调整曝光、地平线和白平衡，分离天空与反射 |
| `asphalt.webp`、`asphalt-normal.webp` | [Asphalt 02](https://polyhaven.com/a/asphalt_02) · Rob Tuytel | [CC0](https://polyhaven.com/license)，合成颜色与粗糙度，缩放 OpenGL 法线贴图 |
| `embankment.webp` | [Aerial Grass Rock](https://polyhaven.com/a/aerial_grass_rock) · Rob Tuytel | [CC0](https://polyhaven.com/license)，调整饱和度及分辨率 |
| `roadside-trees.webp` | 为本项目使用 OpenAI 图像生成工具制作的透明树木图集 | 四种树形合图，保留透明通道并转为 WebP |
| `roadside-trees-2.webp` | 项目原创程序化植被 | `scripts/art/roadside-trees.mjs` 固定种子生成松柏、水杉、香樟、银杏和草片 |
| `v800-koi.webp` | 为本项目尊界 V800 尾灯生成的发光金色锦鲤贴图 | 纯黑底羽化裁剪为 256×512 WebP，站内自制 |

`public/assets/billboards/` 的 GX API、dsh-xiaomi-tts 和奶蛙集团海报以用户提供的素材为参考，由 OpenAI 图像生成工具制作，并转为适合游戏加载的 WebP；素材及其中品牌、角色的权利归相应权利人所有。

车库列表的五张缩略图由项目车辆渲染。其中 `sedan-v1.webp` 和 `police.webp` 使用同一个玩家轿车模型和两种外观。

## 3. 字体资产

| 名称 | 本地路径 | 许可 | 署名 / 许可文件 |
|---|---|---|---|
| Chakra Petch（BoldItalic / SemiBold） | `public/assets/fonts/ChakraPetch-*.ttf` | SIL Open Font License 1.1 (OFL) | 随包附带 `public/assets/fonts/OFL.txt` |
| Noto Sans SC | `assets/fonts/JudgeSC-*.woff2`、`assets/wordmark.svg` | [SIL OFL 1.1](NotoSansSC-OFL.txt) | [原始字体](https://github.com/google/fonts/tree/main/ofl/notosanssc)，由 `scripts/art/subset-fonts.py` 按本地文案生成 550/900 字重子集和轮廓字标 |

© 2018 The Chakra Petch Project Authors。[项目来源](https://github.com/m4rc1e/Chakra-Petch) · [OFL 原文](../assets/fonts/OFL.txt)。BoldItalic 80,828 字节，SemiBold 78,604 字节。

## 4. 解码器资产（站内托管，零外链）

| 名称 | 本地路径 | 许可 | 来源 |
|---|---|---|---|
| Draco glTF WASM Decoder | `public/vendor/draco/` | Apache-2.0 | 复制自 `node_modules/three/examples/jsm/libs/draco/gltf/`（three@0.187.0） |

[Google Draco](https://github.com/google/draco) 使用随包的 [Apache 2.0 文本](Apache-2.0.txt)。车模 GLB 使用 Draco 网格，部分包含 WebP 贴图，不再随包部署未使用的 Basis/KTX2 转码器。

## 5. 车模署名与项目自制部分

长安 Lumin（糯玉米）的双档车身、第一人称座舱、动态双屏与车库缩略图由本项目制作，造型与尺寸参考[长安 Lumin 维基公开参数](https://en.wikipedia.org/wiki/Changan_Lumin)及 [Wikimedia Commons 实拍图集](https://commons.wikimedia.org/wiki/Category:Chang%27an_Lumin)。源文件为 `scripts/art/build-lumin.py` 和 `scripts/art/cockpits/lumin.py`，发布包不含外部实拍照片或第三方模型。

尊界 V800 与豪沃 7 的第一人称内饰由项目在 `scripts/art/cockpits/` 中建模。造型参考[鸿蒙智行尊界 V800](https://hima.auto/zunjie/v800/)、[豪沃 7 实拍](https://www.360che.com/tech/200311/140425_3.html)及[驾驶员手册](https://www.ml-vehicle.com/Content/upload/PDF/2022931296/HOWO-7-SERIES-VEHICLE-DRIVER%27S-MANUAL-IN-ENGLISH.pdf)。仪表、屏幕背景与图标由项目绘制，发布包不包含实拍照片、手册或第三方模型。

小米 SU7 Max 的车身及主动尾翼由本项目通过 `scripts/art/build-su7.py` 生成。尾翼造型参考[新出行的实车图文](https://www.xchuxing.com/article/166899)，分档角度参考[小米汽车答网友问第 224 集](https://weibo.com/ttarticle/p/show?id=2309405282299246936473)。外部实拍照片未打包。

小米 SU7 Max 的独立驾驶舱由本项目通过 `scripts/art/build-su7-cockpit.py` 生成，造型参考[小米汽车](https://www.xiaomiev.com/su7)与[公开内饰照片](https://www.ithome.com/0/911/195.htm)。双屏为项目自绘游戏界面，中控车辆图来自项目车库。发布包不含外部照片或厂商车机素材。

玩家车型轩逸经典由本项目通过 `scripts/art/build-sylphy.py` 生成，参考[东风日产轩逸·经典](https://www.dongfeng-nissan.com.cn/car/sylphy-classic)公开资料。外部参考照片未打包，车型名称及相关标识归各自权利人所有。警用外观为游戏设计。

“Executive Sedan” by vinish.dev (https://vinish.dev/free-3d-models/), CC BY 4.0. Modified for traffic with simplified bodywork, removed interior, new plates, paint and lighting, mesh simplification and Draco compression.

“Flatbed Truck” by vinish.dev (https://vinish.dev/free-3d-models/), CC BY 4.0. Modified for web delivery and in-game brake lights. See the [truck collection](https://vinish.dev/free-3d-models/trucks).

第三方车流车型的来源和修改说明见第 2 节。[CC BY 4.0 许可全文](CC-BY-4.0.txt) · [许可页面](https://creativecommons.org/licenses/by/4.0/)。

路面标线、路牌、护栏、地形、楼群、隧道、桥梁、仪表盘显示、备用简化车模、箱体、车损纹理与碎片由项目代码生成。界面图标、站点图标和两套文案随项目提供。

历史版本使用的 [Car Concept](https://github.com/KhronosGroup/glTF-Sample-Assets/blob/main/Models/CarConcept/README.md#license) 由 Darmstadt Graphics Group GmbH © 2024 提供，Eric Chadwick 基于 Unity Fan 的 CC0 模型优化。历史衍生版按 CC BY 4.0 标示，原标识归各自权利方所有。现有驾驶场景已移除该模型。

奶蛙模型 `milk-frog.glb` 以项目提供的黄色梨形生物四视图为参考，在 Blender 中通过 `scripts/art/build-milkfrog.py` 生成网格、顶点色、骨骼与动作。车库工具和粒子由项目代码生成。

## 6. 游戏音乐与音效

以下站内音频位于 `assets/audio/`。驾驶、碰撞、道具和车库的 23 个音效使用 OpenAI Sound 为本项目生成，经剪辑、均衡、音量校准和 MP3 编码后随游戏分发。

- `redline.mp3` 现为用户提供的 `3457513074.mp3` 试听版，沿用游戏原资源名。整曲约 132.74 秒，44.1 kHz 立体声，128 kbps，增益 −5.9 dB，首尾短淡化。来源标为 `user-provided`，项目未附该音乐的公开分发许可。
- 驾驶与路面包括 `engine`、`asphalt`、`squeal`、`flyby`、`airhorn`、`splash`、`snow`、`slip`。
- 撞击与故障包括 `dent`、`crash`、`metal`、`glass`、`snap`、`blowout`。
- 道具与爆炸包括 `rocket`、`emp`、`blast`。
- 车库开关门与落脚、喷漆罐、棘轮扳手和水枪分别为 `garage-step`、`garage-paint`、`garage-repair`、`garage-wash`。
- 出库和回库的卷帘门、起步和停车声为 `garage-depart`、`garage-arrive`。出库声中混入了 `garage-step` 的脚步和车门声。

`frog`、`cheer` 和 `capture` 由原项目音效重新剪辑并校准音量。戳奶蛙时从道具发射原音 `frog` 取两声、四声和完整笑声。中英文出口提示及驾驶播报沿用项目原录音。Web Audio 实时合成动力谐波、风噪、车流、警笛、鸣笛、警报与奖励提示，并根据驾驶状态混合采样。
