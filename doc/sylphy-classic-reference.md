# 轩逸·经典建模参考

以东风日产 **2026 款轩逸·经典 1.6L CVT 安心版，珠光白** 为外观基准。保留经典轿车 `sedan-v1` 与警用涂装 `police` 共用车身的设计。实拍对应[汽车之家车型 76612](https://www.autohome.com.cn/cars/imglist-x-x-448-76612-x-x-x-x-x-1.html)，[整车铭牌](https://www.autohome.com.cn/cars/imgs-448-76612-12-x/12699252.html)标注 DFL7160VBTH1。

[本地图册](../assets-src/sylphy-classic/index.html)收录 8 张厂方造型图、46 张安心版实拍和 2 张同底盘巡逻车照片。每张图均有来源链接，[清单](../assets-src/sylphy-classic/sources.json)记录文件、说明、原页面及原图网址。第三方图片只作本地参考，位于已有的 Git 忽略目录 `assets-src/`，不随仓库分发。其他工作区可从下方公开资料查看。

## 尺寸与轮心

依据[东风日产车型页](https://www.dongfeng-nissan.com.cn/car/sylphy-classic)、[第 388 批车型公告数据](https://zc.cn-truck.com/gonggao/583042_DFL7160VBTH1)和[安心版配置表](https://detail.zol.com.cn/2139/2138550/param.shtml)。尺寸单位为毫米，车身高度不含后装设备。

| 项目 | 数值 | 建模用途 |
| --- | --- | --- |
| 长 × 宽 × 高 | 4631 × 1760 × 1503 | 建车身包围盒，后视镜另计 |
| 前悬 / 轴距 / 后悬 | 908 / 2700 / 1023 | 从车头起算，前轴在 908，后轴在 3608 |
| 前轮距 / 后轮距 | 1540 / 1540 | 左右轮心各离中线 770 |
| [胎侧实拍](https://www.autohome.com.cn/cars/imgs-448-76612-12-x/12699270.html) | 195/60 R16 89H | 名义胎宽 195，胎侧高 117，轮辋直径 406.4 |
| 名义外径 / 半径 | 640.4 / 320.2 | 由规格推算，静载接地半径需另调 |

先设轮心和车身边界，再画轮拱。厂方[侧面宣传图](https://upload.dongfeng-nissan.com.cn/nissan/image/202601/a81ecc40-e9d2-11f0-9a1a-2fa26f4e3b96.png)中两轮心横向相隔约 502 像素，车长约 818 像素，按车长直接缩放会得到约 2840 mm 的轴距。用它观察车顶弧线、腰线和窗框，硬尺寸以公告为准。透明底侧影是同车系舒畅版，前雾灯等细节不能照搬。尚无可靠正投影俯视图，车顶宽度与机盖收窄程度需结合多角度实拍判断。

## 对图顺序

1. **车尾和后侧。** [正后](https://www.autohome.com.cn/cars/imgs-448-76612-1-x/12699376.html)看尾厢盖宽度、牌照凹槽和下杠黑色区域。[左尾灯](https://www.autohome.com.cn/cars/imgs-448-76612-12-x/12699264.html)由侧围和尾厢两段组成，先对齐分缝，再分出红色灯带、透明灯区和后杠反光片。追车视角优先比对。
2. **侧围和车顶。** 从[珠光白细节图](https://www.autohome.com.cn/cars/imglist-x-x-448-76612-12-3105-x-x-x-1.html)核对后门上缘的小三角窗、后轮拱前方的门缝、镀铬拉手、翼子板侧转向灯和右后加油口。安心版为[无天窗车顶](https://www.autohome.com.cn/cars/imgs-448-76612-12-x/12699285.html)。
3. **前脸。** [正前](https://www.autohome.com.cn/cars/imgs-448-76612-1-x/12699380.html)对照 V 形镀铬饰条、蜂窝格栅和下杠两侧封板。[点亮特写](https://www.autohome.com.cn/cars/imgs-448-76612-12-x/12699248.html)显示卤素反射碗，保留回旋镖式灯壳，避免额外添加 LED 灯带和雾灯。
4. **驾驶舱。** 以[驾驶舱实拍](https://www.autohome.com.cn/cars/imgs-448-76612-10-x/12699333.html)定位三辐方向盘、双圆仪表、中控出风口、后视镜和 A 柱。游戏仪表、手部动画与驾驶视点另行对齐。

## 警用涂装和游戏接入

[歌睿途 GXC5020XXU 厂商资料](https://www.xcgrt.com/shang-yong-che/ge-rui-tu-pai-xun-luo-che.html)列出相同底盘型号。[巡逻车前后照片](https://finance.sina.com.cn/stock/aigc/xcsb/2026-06-17/doc-iniazyeh5454058.shtml)用于看车顶横梁支点和车顶曲率。照片中为白车加勤务设备，游戏的蓝白涂装和红蓝灯沿用[现有设计](../src/render/views/PoliceCar.ts)。不要把设备做进普通版车身。

| 参数 | 替换前 | [新车配置](../src/core/types.ts)，单位 m |
| --- | ---: | ---: |
| 车长 | 4.400 | 4.631 |
| 半轴距 | 1.450 | 1.350 |
| 半轮距 | 0.860 | 0.770 |
| 轮胎半径 | 0.340 | 0.3202 |
| 两轴中点相对车身中心的 Z 偏移 | 0 | −0.0575 |

新模型和普通、警用两套物理配置采用右列尺寸，动力和限速仍按原玩法区分。以车身外廓中心为原点，按[游戏车体局部坐标](../src/core/PlayerVehicles.ts)车头朝 −Z，前后轴 Z 分别为 −1.4075 和 +1.2925 m。[SedanRig](../src/render/views/SedanRig.ts) 接收车头朝 +Z 的米制 GLB，绕 Y 轴旋转半圈。主车保持导出尺寸，车流沿用包围盒缩放。

保留 `Wheel_FL/FR/RL/RR` 四个独立轮组、`Steering_Wheel`、车漆 `Coachwork` 和车牌 `Plate`。按新侧围调整警用投影、尾杠和机盖范围。前后车灯、镀铬条与玻璃独立分材质。[警灯挂点](../src/render/views/CarView.ts)按车顶和灯架尺寸定位。内饰保留游戏的动态仪表、导航屏及驾驶员双手，细节与量产车有差异。见[重建步骤](../scripts/art/README.md)。
