临界车距 · Critical Distance 1.0

解压后将 index.html 和其余文件一起放到同一个静态 HTTP(S) 目录，保留子目录结构。
也可以在本目录启动本地服务器。安装 Python 3 后运行以下命令。

    python -m http.server 4173 --bind 127.0.0.1

打开 http://127.0.0.1:4173/ 。浏览器需要支持 WebGL 2、WebAssembly 和 ES Modules。
直接双击 HTML 会受到浏览器本地文件安全限制。

W 或上方向键加速，S 或下方向键制动，A/D 或左右方向键转向。
刹停后长按刹车挂 R 倒车，踩油门回到前进挡。撞偏后可倒车配合转向脱困。
连续逆行 2 公里会被逮捕，顺行后重新计数。碰撞最右侧巡逻警车立即结束本局。
首页可选经典轿车、警车、小米 SU7 和尊界 V800。车型表现均为游戏设定。
V800 挑战中，超过 150 km/h 会摇摆，第一次制动后刹车断裂，本局无法刹车和倒车。
C 切换驾驶舱，Esc 暂停，手动慢动作模式下按空格。
手机可横竖屏驾驶。左手控制方向，右手控制油门和刹车。
在暂停菜单选择结束并结算，打开复盘可以重试本局的任一次险情。
重试只做练习，成绩、驾驶称号、车型和语言设置存放于本机浏览器。

Serve the extracted directory over HTTP(S), including index.html and all subdirectories.
With Python 3 installed you can use the command above, then open http://127.0.0.1:4173/.
Use WASD or the arrow keys to drive, C to switch cameras, Esc to pause and Space for manual slow motion.
Hold the brake at a stop to reverse. Use the throttle to drive forward again.
Driving against traffic for 2 km or hitting the patrol car on the far right ends your run.
Pick a sedan, a police cruiser, the SU7 or the V800 on the home screen.
In the fictional V800 challenge the car sways above 150 km/h and braking disables brakes and reverse for the run.
On touchscreens use the left controls for steering and the right controls for acceleration and braking.
Choose End drive in the pause menu to review a drive. Practice attempts leave the original score unchanged.

See licenses/ASSETS.md for attribution and assets/manifest.json for local resource sizes.
评分与碰撞反馈仅供游戏体验。Scores and impact effects are simulation feedback only.
