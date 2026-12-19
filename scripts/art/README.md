# 车辆与环境素材的离线制作

仓库内 `public/assets/` 已含运行所需的文件。普通开发、测试和打包只安装仓库根目录的依赖。下面的工具仅用于重新制作素材，原始大文件放在已忽略的 `assets-src/` 目录。作者与许可见[授权说明](../../public/licenses/ASSETS.md)。

在仓库根目录使用 Node.js 24 安装工具依赖。

```sh
npm ci
npm ci --prefix scripts/art
```

## 车辆

将 [Sport Sedan](https://models.vinish.dev/realistic-cars/sport-sedan.glb) 和 [Executive Sedan](https://models.vinish.dev/realistic-cars/executive-sedan.glb) 按原文件名放入 `assets-src/sedan/`，然后执行下列命令。

```sh
node scripts/art/sedans.mjs
npm run sync:manifest
```

主车保留方向盘、四个独立轮组、四组卡钳、玻璃、前灯透镜、制动灯、车牌与仪表的独立材质或挂点。移动版根据法线误差简化车漆曲面，保留仪表和车牌的贴图坐标。车流用另一款车型，剔除不可见的驾驶舱结构。三份成品保留原始 glTF 署名。游戏内动态车损、车漆和屏幕由 `src/render/` 实现。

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
