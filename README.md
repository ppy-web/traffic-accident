# 高速判官 · Highway Judge

一款可部署在静态站点的高速公路驾驶游戏。选车后以 80 km/h 接管车辆，在持续变化的车流中应对前车急刹、旁车加塞、掉落货物和突发逆行等险情。结束后可以查看专属驾驶称号和车损、回放最后一段，或从本局某次险情的起点重新练习。后续玩法升级计划见 [judge-plan.md](doc/judge-plan.md)。

![高速判官 · 高速公路驾驶实机截图](doc/visual/home.jpg)

[在线试玩](https://ppy-web.github.io/traffic-accident/) · [查看主车特写、驾驶舱与桥隧实景](doc/visual/README.md) · [车型与材质制作](scripts/art/README.md) · [素材授权](public/licenses/ASSETS.md)

## 本地运行

开发环境使用 Node.js 24 和 npm 11。安装依赖后启动 Vite。

```sh
npm ci
npm run dev
```

浏览器打开终端显示的本地地址。需要 WebGL 2、WebAssembly 和 ES Modules。手机可在同一可信局域网内访问 `npm run dev:lan` 输出的网络地址。

| 操作 | 键盘 | 触屏 |
| --- | --- | --- |
| 油门、制动 | W / S 或 ↑ / ↓ | 右侧踏板 |
| 全力加速 | 踩油门时按住 Shift | — |
| 倒车、切回前进 | 停稳后长按 S 或 ↓，按 W 或 ↑ 回到前进挡 | 长按刹车，踩油门前进 |
| 转向 | A / D 或 ← / → | 左侧方向键，可滑动切换 |
| 切换跟车与驾驶舱视角 | C | 视角按钮 |
| 暂停、继续 | Esc | 暂停、继续按钮 |
| 手动慢动作 | 空格 | 选择手动模式后点慢动作按钮 |

### 车型与道路规则

首页选车后会记住选择。以下是游戏内的平衡参数与虚构挑战规则。

| 车型 | 极速（km/h） | 特点 |
| --- | ---: | --- |
| 经典轿车 | 180 | 默认车型，适合练习避险与调头 |
| 警车 | 260 | 带红蓝警灯，仍受巡逻车与逆行规则约束 |
| 小米 SU7 | 320 | 转向响应更快、抓地力更强，高速时升起尾翼 |
| 尊界 V800 | 220 | 超过 150 km/h 会左右摇摆。第一次踩刹车即断裂，本局只能加速或松油门滑行，无法制动和倒车 |

撞偏后可以长按刹车挂 R，配合转向倒出，再踩油门回正。逆行按实际沿路位移计算，车头朝后挂 R 顺着车流走也算顺行。连续逆行 2 公里会被逮捕，顺行后重新计数。碰到最右侧的巡逻警车会立即结束本局。这两种结局都能回放最后一段。

在首页或暂停时切换语言。暂停时可以调节预警、车距提示、车道辅助线、音乐与慢动作。结算点评会结合车型、倒车脱困、避险、连击等经历。计分后打开复盘时间轴即可选择某次险情重试。练习成绩独立，原局分数保持不变。浏览器本机保留最近 10 局摘要、称号和个人纪录。完整回放和重试只保留在当前对局内。

电脑默认画质优先，以 30 FPS 为调节目标，不限制最高帧率。只有持续负载较高时才逐级降低画质。物理模拟按固定 1/60 秒步长运行。

## 构建与部署

```sh
npm run package
npm run preview
```

将 `output/highway-judge-v2.zip` 解压至静态 HTTP(S) 目录，或直接发布 `dist/` 的全部内容。支持子目录部署。保留资源、解码器及授权文件的相对路径。浏览器会限制通过 `file://` 启动，解压后的 [README.txt](public/README.txt) 提供本地 HTTP 服务命令。推送至 `main` 分支会通过 [deploy-pages.yml](.github/workflows/deploy-pages.yml) 自动构建并发布到 [GitHub Pages](https://ppy-web.github.io/traffic-accident/)。

仅构建时运行 `npm run build`。真机联调可在构建后运行 `npm run preview:lan`，默认端口 4173。游戏运行时的资源全部由同一站点提供。更改模型、语言包等资源后用 `npm run sync:manifest` 更新清单，更新本地解码器时先运行 `npm run sync:vendor`。

### 哔哩哔哩 Toy

[在哔哩哔哩 Toy 游玩](https://www.bilibili.com/toy/critical-distance/index.html)

运行 `npm run package:toy` 生成 `output/critical-distance-bilibili-toy.zip`，压缩包根目录即为发布入口；标准站点仍使用原有构建命令。Toy 版使用虚构车型名称及无品牌车标，玩法不变；素材署名和完整许可可从游戏的操作说明中查看。它加载 B 站官方 Toy SDK 以跟随容器安全区；SDK 不可用时回退到浏览器布局，游戏资源仍随包提供。成绩和设置保存在本机浏览器，未接入云存档。

`npm run test:toy` 会在 Toy 子路径下模拟桌面和手机容器并生成 4:3 封面 `output/critical-distance-toy-poster.jpg`。上传到 [Toy 发布平台](https://www.bilibili.com/toy/publish) 后，仍需在 B 站 App 真机检查画面、触控及横竖屏，并以平台审核结果为准。

## 复现与验收

- `?vehicle=su7` 指定初始车型，也可用 `sedan-v1`、`police` 或 `v800`。游戏只有极速狂飙一种模式；`&mode=classic` 仅供自动化测试使用，不对玩家开放。
- `?seed=5` 固定随机种子。复现时保持相同的接管时间和控制输入。附加 `&scenario=A`、`B` 或 `C` 可限定险情类型，调度仍检查速度、间距与周围车流。
- `?perf=1` 显示性能面板。预热后开始采样，连续行驶至少 60 秒再停止，可查看平均帧率、P95 帧耗时和画质变化。切换设备和浏览器时分别记录。

| 命令 | 检查内容 |
| --- | --- |
| `npm run typecheck`、`npm run lint`、`npm test` | 类型、代码规范和单元测试 |
| `npm run test:long` | 固定种子长局、首个险情恢复与新局重置 |
| `npm run test:seeds` | 64 个种子的三轮 A/B/C 调度、576 次独立重试与原局数据隔离 |
| `npm run test:sequence` | 浏览器中依次触发 A、B、C，回放、重试并核对原成绩 |
| `npm run test:vehicles` | 浏览器中验证选车记忆、音乐与引擎增益、SU7 极速、V800 断刹、巡逻执法、倒车与双语称号 |
| `npm run test:layout` | 9 种手机与平板尺寸 × 中英文 × 11 个状态，共 198 组。覆盖首页、设置、操作说明、驾驶、暂停、多条辅助提示同时出现、结算、时间轴、回放、练习对比和历史 |
| `npm run test:e2e` | 生产构建的子目录离线资源、双语、桌面、触屏与故障恢复 |
| `npm run test:perf` | 逐个采集 Chrome、Edge、移动竖屏和横屏模拟的帧时间 |
| `npm run check:offline` | 核对已有构建的资源清单、本地路径与授权声明 |

机器负载较高时，可用 `npm test -- --maxWorkers=1` 串行运行各测试文件。长局和多种子回归直接运行 Rapier 物理模拟。

仓库的浏览器测试脚本使用 Playwright 调用本机 Chrome，完整性能测试还需要 Edge。可用 `npm run test:perf -- chrome` 单测一个环境。截图和原始指标输出至 `output/qa/`。移动视口模拟无法验证真机 GPU、温控或 Safari 行为。

## 项目资料

- [首版范围与 T01–T17 验收用例](doc/plan.md) · [架构设计](doc/architecture.md)
- [M0](doc/m0-report.md) · [M1](doc/m1-report.md) · [M2](doc/m2-report.md) · [M3–M6 交付与实测结果](doc/m3-m6-report.md)
- [素材来源与授权](public/licenses/ASSETS.md) · [运行时资源清单](public/assets/manifest.json)

本作的避险评分与碰撞反馈仅供游戏体验。
