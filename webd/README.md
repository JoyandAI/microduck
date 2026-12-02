# webd — OpenMicroDuck LAN console

Rust 服务 + 8090 控制台页面。`webd` 负责 `/ws`、`/api/meta`、`/api/logs`、`/api/servo/*`，
以及 4 个基础页（控制 / 标定 / 舵机 / 日志）。

## 目录

```text
webd/
├── Cargo.toml
├── src/
│   ├── main.rs          ← axum 路由 + WebSocket / JSON-RPC
│   └── logs.rs
└── web/                 ← 8090 静态页面（2026-12-01 从板端 /var/www/web 同步，33 个文件）
    ├── index.html / calibrate.html / servo.html / logs.html
    ├── tutorial.html / cam.html / zx.html
    ├── app.js / style.css / *.js
    ├── features/         ← 13 个前端功能
    ├── duck-model/       ← 3D 模型 + three.js
    └── zxmic/index.html
```

`web/` 里包含最新全量页面；`src/main.rs` 用 `include_str!("../web/...")` 嵌入其中 9 个
基础文件，因此这些文件必须保留原名：

```text
web/index.html  web/app.js  web/style.css
web/calibrate.html  web/calibrate.js
web/servo.html  web/servo.js
web/logs.html  web/logs.js
```

## 编译

`webd` 是 workspace 成员，必须在 microduck 仓库根目录编译：

```bash
cargo check -p webd
# 或
cargo build --release -p webd
```

根 `Cargo.toml` 需要有 `"webd"`（`members` / `default-members`），
同级需要 `duck-ipc-proto/`、`duck-control/`、`robotd-params/`。

## 板上怎么跑

板子上 8090 的实际部署是：

```text
浏览器 → nginx :8090
           ├─ /            → /var/www/web（静态全量页面，features/* 也由 nginx 发）
           ├─ /ws、/api/*  → webd :8091（或其它 duck-* 服务）
           └─ 其它          → 对应后端
```

也就是说：

- `webd/web/` 里的全量页面用于**源码归档/部署参考**；
- 真正跑完整 8090 页面时，由 nginx 直接发 `/var/www/web`；
- **webd 自己的路由只覆盖 4 个基础页 + 9 个静态文件**，不路由 `/features/*`、`/tutorial`、`/cam2/`、`/zx/`。
  不要把编译出来的 webd 当完整静态服务器跑。

## 本地预览

不要直接双击 `web/index.html`（`file://` 下 `/style.css`、`/features/*.js` 会 404）。
在 `web/` 目录起 HTTP 服务：

```bash
cd webd/web
python3 -m http.server 8000
# 打开 http://localhost:8000/
```

导航链接是 `/calibrate`、`/servo`、`/logs`（不带 `.html`），Python 自带 server 没有 nginx 的
`try_files $uri $uri.html`，点导航会 404；本地直接开 `/calibrate.html`、`/servo.html`、`/logs.html`。
没有板子后端时，连接、电池、关节数据会报错，属正常。

## 许可

按仓库根目录的 **Apache-2.0** 发布。
`web/duck-model/three-viewer.js` 内含 three.js（MIT），版权声明见仓库根目录 `NOTICE`。
