高速判官 · Highway Judge 2.1

解压后将 index.html 和其余文件一起放到同一个静态 HTTP(S) 目录，保留子目录结构。
也可以在本目录启动本地服务器。安装 Python 3 后运行以下命令。

    python -m http.server 4173 --bind 127.0.0.1

打开 http://127.0.0.1:4173/ 。浏览器需要支持 WebGL 2、WebAssembly 和 ES Modules。
直接双击 HTML 会受到浏览器本地文件安全限制。

用 WASD 或方向键驾驶。刹停后长按刹车挂 R，踩油门回到前进挡，R 键可以复位。
C 切换视角，E 按喇叭，警车按 H 可鸣笛让道。Esc 暂停，手动慢动作模式下按空格。
M 开关音乐，N 开关道具、车库和交互音效。触屏可横竖屏驾驶，左手控制方向，右手加速和制动。
手柄在驾驶时按 L3 鸣笛，Y 切换视角，R3 开关音乐，十字键下开关交互音效。
首页或自由局结算页按 L3 进车库。LB / RB 换车，LT / RT 喷漆，X 修车，Y 洗车，B 返回。
自由局损伤和污渍按车型保存在本机。保养完成自动保存，车漆需要确认。旧伤不影响新一局的耐久。
道具栏有三格，Q 切换，F 使用。接近目标后用磁力拖网，后车逼近时用香蕉油污弹。
连续逆行 2 公里会被逮捕，碰撞巡逻警车立即结束本局，金钟罩也无法豁免。
首页可选轩逸经典、小米 SU7、尊界 V800 和豪沃 7 重卡。可在车库为轩逸换上警用涂装。车型表现均为游戏设定。
车损和爆胎可以在右侧快修道处理。
5 km 起每 10 km 一站，进入绿色通道后保持顺行，车速不超过 120 km/h，连续通过维修区 1 秒。
10、20、30 km 右侧出口可结算。留在主路进入黄昏、湿滑雨夜、极光无尽路段。
今日挑战按本地日期固定车型和种子，再点一次可切回自由局。日赛次数和最佳分单独保存在本机。
结算后拖动车辆并点击「保存战绩卡」下载竖版 PNG。在复盘里重试险情不会覆盖本局分数。

Serve the extracted directory over HTTP(S), including index.html and all subdirectories.
With Python 3 installed, use the command above and open http://127.0.0.1:4173/.
Drive with WASD or the arrow keys. Hold the brake at a stop to reverse. Throttle returns you to drive.
Use C for cameras, E for the horn, H for the police siren, Esc to pause, Space for manual slow motion.
M toggles music. N toggles item, garage and menu sounds. On touchscreens steer on the left and use the pedals on the right.
While driving, press L3 for the horn, Y for cameras, R3 for music and D-pad down for interaction sounds.
From home or free play results, press L3 to open the garage. LB/RB change cars, LT/RT paint, X repairs, Y washes and B returns.
Damage and dirt carry over as cosmetic wear in free play. Completed repairs and washes save automatically. Confirm to keep paint.
Use Q to change slots and F to fire. The grapple net stops targets up ahead. Drop a banana slick behind you.
Driving against traffic for 2 km or hitting a patrol car ends the run, even with the shield up.
Choose the Sylphy Classic, SU7, V800 or dump truck. Select the police livery for the Sylphy in the garage. Vehicle traits are fictional.
Use a pit stop to repair body damage and tires.
From 5 km, look for a green bay on the right every 10 km. Stay in its service zone for one second,
moving forward at 120 km/h or less. Taking service breaks your combo.
Exit at 10, 20 or 30 km to bank your score, or stay on the highway for dusk, rain and the aurora.
Daily locks the car and seed for your local date. Toggle Daily again to return to free play.
After a scored drive, rotate your car and select Save card to download a portrait PNG.
Retry a hazard from the timeline to practice without changing the original result.

See licenses/ASSETS.md for attribution and assets/manifest.json for local resource sizes.
评分与碰撞反馈仅供游戏体验。Scores and impact effects are simulation feedback only.
