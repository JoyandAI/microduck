# web —— 8090 控制台前端（部署版）

OpenMicroDuck 机器人的 LAN 控制台页面。纯 HTML + CSS + JS，**无框架、无构建步骤**。

> 2026-12-01 从板子 `/var/www/web` 同步到最新：已包含第 19 章教程页、第 20 章自定义叫声、
> 横屏「更多 → 自定义叫声」等。
>
> 本目录同时被 `webd/src/main.rs` 用 `include_str!` 引用；但 **webd 只路由 4 个基础页 + 9 个静态文件**，
> `/features/*`、`/tutorial`、`/zx/`、`/cam2/` 这些由 nginx 直接发。
> 不要把编译出来的 webd 当成完整 8090 站点运行。

## 部署方式：静态直发（当前）

```nginx
root /var/www/web;                 # 本目录内容
location / { try_files $uri $uri.html /index.html; }
location /ws   { proxy_pass http://127.0.0.1:8091; }   # webd
location /api/ { proxy_pass http://127.0.0.1:6096; }   # duck-zxctl / quackd / battery ...
```

页面里的 `features/*.js`、`style.css`、`app.js` 用 `src="/features/…"` 这种**根路径**引用，
所以必须部署在站点根目录。

## 目录

| 文件 | 作用 |
| --- | --- |
| `index.html` | 控制页（动作 / 摇杆 / 技能 / 头嘴 / 姿态 / 关节） |
| `app.js` | 控制页逻辑：`/ws`（JSON-RPC over WebSocket）+ `/api/meta` |
| `style.css` | 全站样式 |
| `calibrate.html` / `calibrate.js` | 标定页 |
| `servo.html` / `servo.js` | 舵机页（直连串口，会独占 `/dev/ttyS2`，用完必须点「断开」） |
| `logs.html` / `logs.js` | 日志页 |
| `cam.html` | `/cam2/` 的 iframe 壳（WebRTC 画面来自 mediad） |
| `zx.html` | 小智面板（内嵌 noVNC，指向板子 Xvfb 上的 py-xiaozhi 窗口） |
| `tutorial.html` | 教程页（第 19 章：GitHub / 官网 / B站 / 淘宝 4 张卡片） |
| `zxmic/index.html` | 小智「电脑麦克风」页（8444 HTTPS 单独站点） |
| `duck-rc.webmanifest` | 横屏遥控页的 PWA 清单 |
| `duck-model/` | 3D 模型资源：`duck.glb`（模型）、`duck-poster.webp`（海报）、`three-viewer.js`（three.js 打包件） |
| `features/` | **13 个**附加功能脚本，见下表 |

## `features/` 的 13 个功能

| 文件 | 功能 | 依赖接口 |
| --- | --- | --- |
| `quack.js` | 鸭子叫（短叫 / 长叫） | `POST /api/quack?kind=short\|long` |
| `battery.js` | 电池 / 温度 / 系统资源面板 | `GET /api/battery` |
| `tof8x8.js` | TOF 8×8 距离图（插在摄像头框上方） | `GET /tof/frame` |
| `duck-model.js` | 3D 模型查看器（**只在标定页**，`PAGES=['/calibrate']`） | 无（本地静态资源） |
| `landscape.js` | 横屏遥控页（含「更多」里的自定义叫声） | `/ws`、`/api/sounds*` |
| `i18n.js` | 中英文切换（遍历文本节点替换） | 无 |
| `cal-all.js` | 一键设 0 位 | `/ws` |
| `cal-rename.js` | 标定页按键改名 + 说明 | 无 |
| `cal-remove-save.js` | 去掉「保存为默认站姿」按钮 | 无 |
| `duck-power.js` | 关机 | `POST /api/power/shutdown` |
| `xiaozhi.js` | 小智面板框 + 开关 + 重置设备 | `/api/zxctl`、`POST /api/zx-reset`、`/zx/*` |
| `tutorial.js` | 导航栏「教程」按钮（插在 EN/中文 左边） | 无（纯前端） |
| `custom-sound.js` | 自定义叫声（上传 WAV / 单选 / 播放 / 删除） | `/api/sounds`、`/api/sounds/play`、`/api/sounds/state` |

## 后端依赖

页面本身是静态的，但这些接口要有人提供（本板由 `webd` + 若干 Python 小服务提供）。缺哪个，对应区块就是空的或按钮报错：

| 接口 | 提供者 | 端口 |
| --- | --- | --- |
| `/ws`、`/api/meta`、`/api/logs`、`/api/servo/*` | `webd` | 8091 |
| `/api/quack` | `duck-quackd` | 8093 |
| `/api/battery` | `duck-battery` | 8094 |
| `/api/power/shutdown` | `duck-powerd` | 8092 |
| `/tof/frame` | `duck-tof8x8` | 6091 |
| `/api/zxctl`、`/api/zx-reset` | `duck-zxctl` | 6096 |
| `/zx/micmode`、`/zx/volume`、`/zx/health`、`/zx/type` | `mic-bridge` | 6081 |
| `/api/sounds`、`/api/sounds/play`、`/api/sounds/state` | `duck-soundd` | 6097 |

## 本地打开

> **不要直接双击 `index.html`**（地址栏是 `file:///...`）。页面用的是 `/style.css`、`/features/*.js`
> 这种根路径，`file://` 下会解析到盘符根目录，样式和功能脚本全部 404，看起来就像“旧版/没功能”。
> 必须在 `web/` 目录起一个 HTTP server，再打开 `http://localhost:8000/`。

```bash
cd webd/web
python3 -m http.server 8000     # 打开 http://localhost:8000/
```

> 导航链接是 `/calibrate`、`/servo`、`/logs`（**不带 `.html`**）。板子上的 nginx 有
> `try_files $uri $uri.html /index.html`，所以能直接点；`python -m http.server` 没有这条规则，
> 点导航会 404。本地快速预览请直接开 `/calibrate.html`、`/servo.html`、`/logs.html`、`/tutorial.html`。
> 要支持无扩展名导航，用带 `try_files` 的 nginx；本机的预览脚本只用于开发，不随 `webd` 上传。

**能看到完整布局，但按钮不会工作**——它们要连上面那些接口。想真跑，把 nginx（或任意反代）
把 `/ws`、`/api/*` 转发到板子上，或者直接在板子上访问 `http://<板子IP>:8090/`。

## 许可

本目录代码随 OpenMicroDuck 以 **Apache-2.0** 发布。
`duck-model/three-viewer.js` 内含 [three.js](https://threejs.org/) r180 的打包产物（MIT），
版权与许可声明见仓库根目录的 `NOTICE`。
