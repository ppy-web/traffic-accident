# M0 阶段技术验证与交付报告

**日期**：2026-12-16 · **对照文档**：[plan.md](plan.md) §11.1 M0、[architecture.md](architecture.md) §10

---

## 1. M0 四项前置技术验证结论

| # | 验证项 | 结论 | 实测数据与发现 |
|---|---|---|---|
| 1 | **xviewer 1.0.7 + Three.js 0.187.0 + Vite 8 打包** | ✅ 通过（含兼容性修正） | 成功在静态产物中用站内 `./vendor/draco/` 解码加载 1.35 MB Draco GLB 写实车模；组件执行顺序严格为 `Input(0) → Simulation(10) → Presenter(30) → CameraRig(40) → MirrorRender(90)`；`scripts/check-offline.mjs` 扫描 `dist/` 16 个文本文件及浏览器实测 13 个资源请求均为 **0 第三方外链**。<br>**关键排坑**：① 源码内置 `gstatic.com` Draco 默认地址已通过 `vite.config.ts` 替换；② `@xviewer.js/core` 误标 `"sideEffects": false` 导致 Vite 8 (Rolldown) 裁剪 `PropertyManager._classMap/_propertyMap`，已在 `vite.config.ts` 中内联为类体 `static` 字段彻底修复。 |
| 2 | **Rapier 0.21.0 车辆手感与坐标系约定** | ✅ 通过（Vitest 自动化验证） | 前进方向 `−Z`、`80 km/h` 一键接管无车速突变、`0 km/h` 起步加速、全力制动停稳后再起步、左转（`−X`）/右转（`+X`）正负号及松手平滑回正全部通过实测。<br>**关键排坑**：Rapier `RigidBody.addForce()` 默认跨步持久化，每固定步施加空气阻力前必须调用 `resetForces(true)`。 |
| 3 | **三面实时后视镜 + 写实车模性能** | ⚠️ 桌面浏览器已跑通；**手机实机待测** | 三面实时后视镜（离屏 RenderTarget + 光学水平翻转着色器 + sRGB 色彩匹配 + DOM 占位框裁切）与自适应画质（`PerformanceMonitor` 自动降档 `Q3 → Q2 / Q1`）均正常工作；竖屏 `390×844` 模拟下顶部三联镜精确对齐（`y=60, h=54`）且触控区贴底不遮路。<br>**性能观察**：当前自动化 Chromium（无独立 GPU 硬解优化）下加载未减面的 64 万渲染顶点 `CarConcept` 约 `20–42 FPS`（P95 ~67 ms）；**M1 阶段建议对车模生成移动端减面 LOD（目标 ≤ 4 万面）并在真实 iOS Safari / Android Chrome 上补齐 60 秒连续压测报告**。 |
| 4 | **长局快照与回放缓存内存** | ✅ 通过（远优于预算） | 实测 **50 次 Rapier 物理快照合计仅 `159.7 KB`**（单份 ~3.2 KB），**30 s × 30 Hz × 40 对象 TypedArray 回放环占用 `1.38 MB`**，总计 **`1.54 MB`**（远低于 50 MB 目标），且恢复第 1 次险情快照后重挂车辆控制器可继续正常驾驶。 |

---

## 2. M0 交付清单

- **静态工程与依赖边界**：`package.json`、`vite.config.ts`、`tsconfig.json`、`eslint.config.js`（强制 `src/core` 隔离 `xviewer/three/render/ui`，`src/ui` 隔离 `core/three/xviewer`）。
- **站内资产与离线保障**：
  - `public/vendor/draco/`、`public/vendor/basis/`（同步自 `three@0.187.0`）
  - `public/assets/fonts/`（Chakra Petch OFL 字体）
  - `public/assets/models/player-sedan-draco.glb`（Khronos `CarConcept` CC-BY-4.0，经 `gltf-transform` Draco + WebP 从 11.78 MB 压缩至 **1.35 MB**）
  - `public/locales/zh-CN.json`、`public/locales/en.json`（双语词条键集对齐测试通过）
  - `public/assets/manifest.json`、`public/licenses/ASSETS.md`
  - `scripts/sync-vendor.mjs`、`scripts/check-offline.mjs`
- **自动化验证结果**：
  - `npm run lint`：0 错误、0 警告
  - `npm test`：3 个测试套件 / 8 项用例全部通过
  - `npm run build`：`tsc --noEmit` + `vite build` + 离线外链扫描全部通过

---

## 3. 未覆盖与留待 M1 重点关注事项

1. **真实手机设备未实测**：本次仅在桌面 Chromium 模拟 `390×844` 竖屏视口与触控布局；真实 iOS Safari 与 Android Chrome 实机 FPS（30 FPS 目标）标记为 **未验证**。（2026-12-24 补记：后续已完成真机验证，见 [M3–M6 报告](m3-m6-report.md)。）
2. **车模面数与首包体积优化**：`player-sedan-draco.glb` 压缩后文件体积仅 1.35 MB，但解压后三角形数偏高（~16 万上传顶点）；另外 `@dimforge/rapier3d-compat` 内联 WASM 约 1.67 MB gzip。M1 建议补充中低面数移动端车模或正式写实家用轿车模型，并在实机记录冷启动时间（目标 ≤ 5 秒）。
