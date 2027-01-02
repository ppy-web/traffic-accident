# 车辆与环境素材的离线制作

仓库内 `public/assets/` 已含运行所需的文件。普通开发、测试和打包只安装仓库根目录的依赖。下面的工具仅用于重新制作素材，原始大文件放在已忽略的 `assets-src/` 目录。作者与许可见[授权说明](../../public/licenses/ASSETS.md)。

在仓库根目录使用 Node.js 24 安装工具依赖。

```sh
npm ci
npm ci --prefix scripts/art
```

## 车辆

### 长安 Lumin（糯玉米，三门）

外观与座舱参考[公开参数](https://en.wikipedia.org/wiki/Changan_Lumin)及 [Wikimedia Commons 实拍图集](https://commons.wikimedia.org/wiki/Category:Chang%27an_Lumin)。车身长 3.27 m、宽 1.70 m、高 1.545 m、轴距 1.98 m，轮胎 165/70 R14（半径 0.293 m），前后轮心在 Blender 的 Y = 0.965、−1.015 m，半轮距 0.735 m。还原圆形带白色“眼皮”前后灯组、全黑悬浮 A/B/C 柱、车身同色悬浮车顶、隐藏式门把手、三瓣式低风阻轮毂盖及 7 英寸仪表 + 10.25 英寸悬浮中控双屏座舱。车头朝 +Y，导出后朝 −Z。车漆 `Coachwork` 覆盖下车身、蛤壳前盖、车顶与后视镜，白色灯眉与轮毂花瓣固定为 `Accent`。两档外观共用独立座舱。

在仓库根目录使用 Blender 5.3 构建。外观构建省略参数时写入可编辑工程，加机位名（如 `draft front rear nose back side`）可输出棚拍图；座舱构建用 `draft driver` 替换 `--game` 可预览驾驶位。

```sh
blender -b --factory-startup --python-exit-code 1 -P scripts/art/build-lumin.py
blender -b --factory-startup --python-exit-code 1 -P scripts/art/build-lumin.py -- --game
blender -b --factory-startup --python-exit-code 1 -P scripts/art/build-lumin.py -- --mobile
blender -b --factory-startup --python-exit-code 1 -P scripts/art/build-cockpit.py -- lumin --game
node scripts/art/render-garage.mjs --lumin
npm run sync:manifest
```

### HOWO 7

豪沃 7 重卡的平头驾驶室、三道格栅、双层后视镜、货斗压筋和双后桥参考
[CFAO 的 HOWO 7 系列公开样本第 1 页](https://cfao.co.zm/wp-content/uploads/2023/brochure/2023-07-26-HOWO-7-SERIES-TIPPER-%28FINAL%29.pdf#page=1)
上方的 6×4 自卸车。橙色车漆、绿篷布、警示牌和虚构牌照沿用游戏中的工程车设定。
网格、笔画和材质由 `scripts/art/howo/` 生成，构建时无需下载实车照片或第三方网格。

Blender 5.3 使用米制坐标，车头朝 +Y，导出后朝 −Z。保留 `heavy-truck` 的 7.74 × 2.40 m 底盘和半径 0.51 m 的轮胎，
按游戏轴距调整比例。前轮每侧单胎，后两轴每侧双胎。第三轴的 `Wheel_TL/TR` 比 `Wheel_RL/RR` 后移 1.08 m，
使用同侧悬挂采样。驾驶室外观、静态举升机构和底盘为游戏近似。第一人称使用[独立驾驶室](#专属座舱构建)。

从仓库根目录运行下列命令。第一条在 `output/HOWO/studio/` 生成可编辑工程和各机位 PNG。
在机位名前加 `draft` 可输出至 `output/HOWO/draft/` 快速检查。游戏使用后两条 Blender 命令导出的 Draco GLB。
车漆材质用灰度顶点色保留凹槽阴影，篷布 UV 在游戏中采样程序化斜纹。车流和加载失败时使用简化几何。

```sh
blender -b --factory-startup --python-exit-code 1 -P scripts/art/build-howo.py -- front rear side nose chase
blender -b --factory-startup --python-exit-code 1 -P scripts/art/build-howo.py -- game
blender -b --factory-startup --python-exit-code 1 -P scripts/art/build-howo.py -- mobile
node scripts/art/render-garage.mjs --howo
npm run sync:manifest
```

### 新一代小米 SU7 Max

玩家车采用 [2026 款 Max 的外观](https://www.xiaomiev.com/su7)，选用卡布里蓝、21 英寸双层锻造梅花轮毂和红色卡钳。外观包含车顶激光雷达、前格栅雷达、每侧四颗透镜的水滴大灯、带三道回纹的光环尾灯和可收回尾翼。灯组、车标、分缝和轮毂均由网格构成。座舱、车底、传感器内部和尾翼行程是外观近似。

用[四视图](../../ui/car/小米SU7四视图工程参考-2.png)定位轮廓，依据[工信部申报数据](https://www.miit.gov.cn/datainfo/dljdclscqyjcpgg/xcpgs40389wefsd/art/2026/art_9d805b8b068d4a6f978c8e12a985ee24.html)校准尺寸。标称长、宽、高为 4997、1963、1445 毫米，轴距 3000 毫米，前后轮距 1693 和 1682 毫米。模型的激光雷达略高于车顶。前轮使用 245/35 R21，后轮使用 265/35 R21。Blender 中车头朝 +Y，Z 轴向上，导出后车头朝 −Z，Y 轴向上。

使用 Blender 5.3 在仓库根目录分别构建可编辑工程、桌面 GLB 和移动 GLB。生成脚本会覆盖对应文件，手工改动前请另存副本。游戏只使用压缩后的 GLB。重建游戏模型时请修改 `scripts/art/su7/` 中的参数化源文件。

```sh
blender -b --factory-startup --python-exit-code 1 --python scripts/art/build-su7.py
blender -b --factory-startup --python-exit-code 1 --python scripts/art/build-su7.py -- --game
blender -b --factory-startup --python-exit-code 1 --python scripts/art/build-su7.py -- --mobile
npm run sync:manifest
```

单独更新车库缩略图时，在同步清单前运行 `node scripts/art/render-garage.mjs --su7`。

摄影棚和海岸场景共用车身。打开工程后，摄影棚的 `Active aero` 相机对准车尾。第 1 帧收起，第 16、32、60 帧依次为 5°、12°、25°，第 94 帧完全收回。实体编辑视图中四个透明灯罩默认隐藏，渲染时可见。以下命令只读取保存的工程，输出位于工程同目录。`--proof` 可快速试渲染，`--samples` 和 `--width` 可调整正式渲染质量。正交四视图固定为 2244 × 2804。

```sh
blender -b output/SU7/SU7.blend --python-exit-code 1 --python scripts/art/render-su7.py -- front rear coast sheet
blender -b output/SU7/SU7.blend --python-exit-code 1 --python scripts/art/render-su7.py -- lamp halo-down max-down
blender -b output/SU7/SU7.blend --python-exit-code 1 --python scripts/art/render-su7.py -- wing-down wing-p1 wing-p2 wing wing-back-down wing-back links
blender -b output/SU7/SU7.blend --python-exit-code 1 --python scripts/art/render-su7.py -- --compare
```

`--compare` 把原图和渲染图打包进可独立打开的 `SU7-compare.html`。交付的工程已内嵌四张参考图。重新构建工程时，如需保留三张局部参考，请先将用户提供的前灯、尾灯、正后方 PNG 分别以 `lamp.png`、`halo.png`、`rear.png` 放在 `output/qa/su7-max/references/`。这些图片只用于造型对照，不进游戏发布包。

#### 主动尾翼

对照[收起时的尾门](https://www.xiaomiev.com/su7)、[展开时的后侧实拍](https://s3.xchuxing.com/xchuxing/article/2026/03/08/42eab202603082010579994.jpg)和[正后方实拍](https://s3.xchuxing.com/xchuxing/article/2026/03/08/dea1f202603082010571214.jpg)重建翼板、底座和铰链。[`deck.py`](su7/deck.py) 的翼面和尾门使用同一条分缝轮廓。[`active.py`](su7/active.py) 负责运动。铰点、升程和后移距离按照片比例估算，未使用原厂 CAD。

| 档位 | 行驶速度 | 倾角 | Blender 帧 |
| --- | --- | --- | --- |
| 收起 | 低于 70 km/h | 0° | 1 |
| P1 | 70 至不足 100 km/h | 5° | 16 |
| P2 | 100 至不足 140 km/h | 12° | 32 |
| P3 | 140 km/h 及以上 | 25° | 60 |

档位参考[小米汽车答网友问第 224 集第 5 问](https://weibo.com/ttarticle/p/show?id=2309405282299246936473)。游戏用 70 km/h 及以上的制动信号简化实车的高速大力制动条件。车库按钮在收起和 P3 间切换，途中可反转。尾翼仅影响外观，不参与车辆物理计算。

两份 GLB 都在 `Spoiler` 节点的 `extras` 中写入升程、后移量、倾角和导向座高度。前后连杆 `AeroFront`、`AeroRear` 围绕各自的铰点转动。打开 `SU7-compare.html#wing` 可拖动分隔线查看[收起与展开](../../doc/visual/v21/su7-spoiler.jpg)，右上角可切换已渲染的展开角度。移动版减少曲面采样，保留同一套运动参数。

#### SU7 Max 驾驶舱

第一人称采用独立的暗夜黑内饰。参考[小米汽车的车型介绍](https://www.xiaomiev.com/su7)和[公开的内饰细节图](https://www.ithome.com/0/911/195.htm)，在 `su7/cockpit.py` 中建模了平底方向盘、滚轮和圆形按键、悬浮中控屏、仪表、门板灯带、无线充电区和杯架。尺寸依据照片比例和游戏视点调整。车库和跟车视角继续使用车身模型内的简化内饰。

```sh
blender -b --factory-startup --python-exit-code 1 --python scripts/art/build-su7-cockpit.py -- wide driver controls console
blender -b --factory-startup --python-exit-code 1 --python scripts/art/build-su7-cockpit.py -- --game
npm run sync:manifest
```

首条命令在 `output/SU7/cockpit/` 生成可编辑工程和四个角度的渲染图。可将游戏双屏的 Canvas 导出到同目录下的 `Cluster.png` 和 `Media.png`，再次运行即可将静态预览嵌入工程。游戏 GLB 不含截图。运行时由 `Su7Displays` 绘制仪表和行程界面，中控车图复用车库缩略图。

桌面与移动端共用 `player-su7-cockpit.glb`。保留 `SU7Wheel` 的转轴和俯角、`Paint` 的车漆材质以及两块屏幕的独立 UV。`CabinMirror` 将三面镜合批，每面镜使用完整 UV，局部 X 正方向对应左镜，以匹配实时后视镜着色器。切换镜头时隐藏外观车身，加载失败时沿用通用驾驶舱。

### 尊界 V800 豪华 MPV

依据[四视图参考](../../ui/car/尊界V800豪华MPV四视图-1.png)、实拍图与 `PLAYER_VEHICLES.v800` 物理挂点在 Blender 5.3 中参数化构建。原厂为曜日金棕双拼（下车身 `Coachwork`、上车身 `Accent`），车库内支持切换官方六款外观配色（曜日金棕、破晓金黑、瑞雪银红、凌云墨白、云水天青、星耀黑），搭配大饼锻造轮毂、竖向星河大灯、竖向锦鲤 OLED 尾灯（`TailKoi` 节点配站内 `public/assets/textures/v800-koi.webp` 贴图，上下为暖红横条灯带）、`MAEXTRO` 拉丝银饰板及米色三排座舱。

```sh
blender -b --factory-startup --python-exit-code 1 --python scripts/art/build-v800.py
blender -b --factory-startup --python-exit-code 1 --python scripts/art/build-v800.py -- --game
blender -b --factory-startup --python-exit-code 1 --python scripts/art/build-v800.py -- --mobile
blender -b output/V800/V800.blend --python-exit-code 1 --python scripts/art/render-v800.py -- front rear sheet lamp tail wheel --compare
npm run sync:manifest
```

### 专属座舱构建

尊界 V800 参考[鸿蒙智行](https://hima.auto/zunjie/v800/)和[三联屏及用材介绍](https://chejiahao.m.autohome.com.cn/info/26425679)。按项目原有配色使用米色皮革、木饰轮缘和干邑色扶手，建模水晶旋钮、双杯盖、出风口、门板扬声器和仪表台顶部散射体。仪表、中控与副驾区由两张动态贴图驱动。副驾山景为程序绘制，断刹提示使用游戏状态。

豪沃 7 参考[驾驶员手册第 21–22 页](https://www.ml-vehicle.com/Content/upload/PDF/2022931296/HOWO-7-SERIES-VEHICLE-DRIVER%27S-MANUAL-IN-ENGLISH.pdf#page=21)和[卡车之家自卸车实拍](https://www.360che.com/tech/200311/140425_3.html)。四辐方向盘、倾斜开关面板、竖排空调、换挡杆和凸地板按驾驶视点调整。左右主表分别显示估算转速和游戏车速，辅助表与空调面板为装饰。双层外镜按主镜与补盲镜的比例裁切同侧实时画面，沿用现有渲染通道。

在仓库根目录运行以下命令。`--game` 输出桌面、移动共用的 Draco GLB。去掉它并指定机位会在 `output/V800/cockpit/` 或 `output/HOWO/cockpit/` 保存 Blender 工程和预览图。可选的屏幕预览图沿用 SU7 的命名。加入 `draft` 可快速试渲染。

```sh
blender -b --factory-startup --python-exit-code 1 -P scripts/art/build-cockpit.py -- v800 --game
blender -b --factory-startup --python-exit-code 1 -P scripts/art/build-cockpit.py -- howo --game
blender -b --factory-startup --python-exit-code 1 -P scripts/art/build-cockpit.py -- v800 wide driver controls console
blender -b --factory-startup --python-exit-code 1 -P scripts/art/build-cockpit.py -- howo wide driver controls console
npm run sync:manifest
```

四款座舱由 `BlenderCockpit` 统一控制视点、后视镜、方向盘、双手和车漆。模型以米为单位，车头朝 Blender +Y，导出后为 −Z。驾驶位和方向盘挂点与各自车身在同一坐标系，切勿重复叠加重卡的通用座舱偏移。独立文件缺失时仍可用通用座舱驾驶。

### 轩逸·经典与警用涂装

以 [2026 款安心版](../../doc/sylphy-classic-reference.md) 为造型参考，使用 Blender 5.3 从 `scripts/art/sylphy/` 的截面、灯具和轮组参数建模，不依赖照片文件。第一条命令在 `output/Sylphy/` 生成 `Sylphy-Classic.blend` 和各机位的 PNG。警用版复用同一模型，在游戏中切换涂装、警牌和独立灯架。

```sh
blender -b --factory-startup --python-exit-code 1 -P scripts/art/build-sylphy.py -- hero match catalog quarter front rear side nose back
blender -b --factory-startup --python-exit-code 1 -P scripts/art/build-sylphy.py -- game
blender -b --factory-startup --python-exit-code 1 -P scripts/art/build-sylphy.py -- mobile
node scripts/art/render-garage.mjs --sedan
npm run sync:manifest
```

`match` 按安心版正面实拍估算机位，固定输出 1040 × 752。用 `elevation` 查看正投影，用 `headlamp taillamp wheel` 查看局部。加 `final` 提高采样并将常规机位宽度设为 1920 像素，加 `stats` 打印各网格面数。

建模以毫米计，车头位于纵向站点 0，向车尾增加，输出原点在车身中点正下方的地面。GLB 车头朝 +Z，进入游戏后由 `SedanRig` 绕 Y 轴转半圈。四轮共享网格，保留独立轮心、转向、卡钳和悬挂。两档均保留车牌、仪表、后视镜 UV 及灯组材质，移动档降低曲面采样并简化格栅与胎纹。三块镜面共用 `Mirror` 网格，各自使用完整 UV 区间，按模型局部横坐标选择左、中、右镜头。双圆仪表在游戏中动态绘制，转速按速度和模拟挡位估算。

### 车流轿车

将 [Executive Sedan](https://models.vinish.dev/realistic-cars/executive-sedan.glb) 按原文件名放入 `assets-src/sedan/`，然后执行下列命令。

```sh
node scripts/art/sedans.mjs
npm run sync:manifest
```

车流轿车剔除不可见的驾驶舱结构并保留原始 glTF 署名。脚本只输出 `traffic-sedan.glb`。

### 奶蛙骨骼与车库动作

参考[黄色梨形生物四视图](../../ui/car/黄色梨形生物四视图.png)，使用 Blender 5.3 在独立后台进程生成。站立身高 2.408 个单位，足底在地面，游戏中按车型缩放。

```sh
blender -b --factory-startup --python-exit-code 1 -P scripts/art/build-milkfrog.py
npm run sync:manifest
```

正式运行会生成 `output/MilkFrog/MilkFrog.blend`、四视图 `MilkFrog.png` 与游戏资源 `public/assets/models/milk-frog.glb`。命令末尾添加 `-- draft` 可只输出 `output/MilkFrog/proof.*`，不会替换游戏模型。

`milkfrog/shape.py` 生成身体、眼睛和蒙皮权重。`milkfrog/rig.py` 生成 21 根骨骼和每秒 24 帧的 `Idle`、`Exit`、`Board`、`Step`、`Laugh`、`Spray`、`Wrench`、`Wash` 动作。工具跟随 `Palm_L`，修改动作长度时要同步调整 `src/app/VehicleCare.ts` 中的帧数和工具声。车外驾驶员使用独立骨架，根据各车轮圈和拍喇叭的位置实时计算肩、肘、腕姿态，第一人称沿用近景手部模型。

`Laugh` 从第 0 帧的待命姿势逐渐过渡到第 24 帧捧腹弯腰。`Smile` 带动笑眼和嘴角，`Jaw` 控制下颌。游戏按 `src/app/FrogPoke.ts` 中的笑声节拍采样姿势并叠加回弹。替换 `frog.mp3` 时要一并校对短笑的起止时间和口型节拍。

车库沿各车门缝切分原车合批网格，在驾驶侧铰链处旋转门板和玻璃，关门后恢复原几何体。更新车体时检查 `GarageDoor.ts` 里的门框尺寸和材质名。`Exit` 从车内座位起步，第 22 帧触地，货车的腾空时间更长。简化车模使用 `Step`，减弱动效时直接进入待命姿势。

`Board` 用 36 帧完成转身、蹬地、跨门槛和入座。游戏在 `GarageMechanic.ts` 内根据车型调整落点和踏板高度。`GarageMotion.ts` 让车轮在关门后开始滚动，镜头跟随车辆并对齐公路视角。

长安糯玉米、SU7、V800 和豪沃的两档外观 GLB 保留 `SteeringWheel` 节点，轩逸保留 `Steering_Wheel`。方向盘原点位于轮圈中心，转向柱固定。改变座位或方向盘位置后同步校准 `src/app/DriverControls.ts`，用 `npm test -- tests/unit/milk-frog.test.ts tests/unit/visual-assets.test.ts` 检查握距和回位。

### 车库缩略图

运行 `node scripts/art/render-garage.mjs`，再运行 `npm run sync:manifest`。脚本在临时 Vite 服务中打开 Chrome，复用游戏展台的透明海报渲染，将五款车型及轩逸警用涂装的六张 340 × 160 WebP 写入 `public/assets/garage/`。重制车辆后检查轮胎、车顶和尾翼是否完整入镜。

## 冲击弹

[红白 07 号冲击弹](../../doc/visual/v21/impact.jpg)由 Blender 5.3 建模。弹头指向 Blender +Y，导出后指向游戏 −Z。
原点在弹轴上，网格不含离地高度。四片尾翼、喷口和涂装合并成一个带顶点色的网格 `Impact`。
`MissileMesh.ts` 负责飞行高度、滚转和尾焰，喷口末端对应局部 Z = 1.61。

第一条命令在 `output/qa/missile/` 输出可编辑的 `Impact.blend` 和指定视图。机位前加 `draft` 可快速预览。
第二条命令写入游戏资源 `public/assets/models/impact.glb`，随后同步清单中的字节数。

```sh
blender -b --factory-startup --python-exit-code 1 -P scripts/art/build-missile.py -- front aft rear side
blender -b --factory-startup --python-exit-code 1 -P scripts/art/build-missile.py -- game
npm run sync:manifest
```

## 环境

把以下文件放入 `assets-src/daylight/`，左列给出脚本使用的文件名。

| 本地文件 | 原始文件 |
| --- | --- |
| `rural_asphalt_road_4k.hdr` | [Rural Asphalt Road · 4K HDR](https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/4k/rural_asphalt_road_4k.hdr) |
| `asphalt_diff.jpg` | [Asphalt 02 · Diffuse](https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/asphalt_02/asphalt_02_diff_1k.jpg) |
| `asphalt_rough.jpg` | [Asphalt 02 · Roughness](https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/asphalt_02/asphalt_02_rough_1k.jpg) |
| `asphalt_nor_gl.jpg` | [Asphalt 02 · Normal GL](https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/asphalt_02/asphalt_02_nor_gl_1k.jpg) |
| `terrain.jpg` | [Aerial Grass Rock · Diffuse](https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/aerial_grass_rock/aerial_grass_rock_diff_1k.jpg) |
| `roadside-trees.png` | 可选，见下节。已有 WebP 图集可直接使用 |

```sh
node scripts/art/textures.mjs
npm run sync:manifest
npm run build
```

脚本将全景转换为单独的天空贴图和反射环境，缩放法线与草地贴图，并将粗糙度对石料颜色的影响合并进灰度贴图。浏览器按相对路径读取，运行时无需访问源站。

## 树木图集

使用 OpenAI 内置图像生成工具，模式为文生图，透明背景，生成 1536 × 1024 RGBA 图集。发布版文件为 [roadside-trees.webp](../../public/assets/textures/roadside-trees.webp)。若重新生成，应按新的树干位置和透明边界更新 [Terrain.ts](../../src/render/views/Terrain.ts) 的 `species`。生成结果可能不同。

使用的完整提示词如下。

> Photorealistic-natural. Create one landscape 3:2 transparent RGBA texture atlas for a realistic daytime driving simulator. Four isolated full summer roadside deciduous trees photographed straight on from a distance. Arrange them in a precise grid of TWO rows and TWO columns, one complete tree centered inside each equal quadrant, each silhouette entirely separate with transparent padding around it. Top left is a mature spreading Chinese elm with an irregular cloudlike canopy and a branching gray trunk. Top right is a tall slender columnar Lombardy poplar with many fine leafy spires. Bottom left is a medium tall airy green ash with visible branches and gaps in the crown. Bottom right is a dense mature round field maple with a wide slightly asymmetric crown. Natural many tiny leaves in muted olive, sage and deep forest green, individual sunlit leaf clusters on the upper right and cool shadow inside the branches, subtle warm side sunlight, realistic contrast. Every tree base is its trunk cut cleanly at ground level. Render the entire trunk and all outer foliage, transparent gaps between leaves and twigs. Keep the two rows clearly separated. Real photographic detail suitable for architectural visualization, no illustrations. Fully transparent background with no sky, no ground, no grass, no drop shadow, no outlines, no labels or text, no grid lines.
