/* OpenMicroDuck 8090 —— 横屏遥控（landscape console）
 *
 * 需求（15 文件夹）：
 *   - 控制页（/）增加一个按键，一键进入手机横屏的「游戏手柄」式控制页；
 *   - 横屏页里有退出按键；
 *   - 不改现有页面布局，只多一个按键；
 *   - 按键功能只用现有功能：移动/转向、起立、开始行走、回到站姿、速度归零、
 *     卸力、技能（翻滚/坐下站起/左踢/右踢/捡起）、鸭子叫、头部滑条；
 *   - 手机横过来用，电脑上也能开（自动铺满窗口）。
 *
 * 实现：
 *   - 本文件由 nginx 注入，只在控制页（/）挂一个右下角浮动按键；
 *   - 点开后创建全屏覆盖层，自己连一条 ws://<host>/ws（和 app.js 同一套 JSON-RPC），
 *     不碰现有页面 DOM 布局，退出时全部还原；
 *   - 进入时暂停页面自带的摄像头 iframe，避免两路 WebRTC 同时解码。
 */
(function () {
  'use strict';

  if (window.__duckLandLoaded) return;
  window.__duckLandLoaded = true;

  /* 只在控制页挂按键；其它页面脚本也会被注入，直接退出 */
  var PATH = location.pathname.replace(/\/+$/, '') || '/';
  if (PATH !== '/') return;

  var MAX_VX = 0.3;
  var MAX_VY = 0.3;
  var MAX_VZ = 1.5;
  var SEND_MS = 100;
  var version = '2026-12-01c';

  /* ---------------- 文案 ---------------- */
  function detectLang() {
    if (window.__duckLang === 'en' || window.__duckLang === 'zh') return window.__duckLang;
    try {
      var saved = localStorage.getItem('duckLang');
      if (saved === 'en' || saved === 'zh') return saved;
    } catch (e) {}
    var doc = (document.documentElement.getAttribute('lang') || '').toLowerCase();
    if (doc.indexOf('en') === 0) return 'en';
    if (doc.indexOf('zh') === 0) return 'zh';
    return /^zh/i.test(navigator.language || '') ? 'zh' : 'en';
  }
  var LANG = detectLang();
  var EN = LANG === 'en';
  function t(zh, en) { return EN ? en : zh; }

  var TXT = {
    enter: t('横屏遥控', 'Landscape'),
    title: t('横屏遥控', 'Landscape control'),
    connecting: t('连接中…', 'Connecting…'),
    online: t('已连接', 'Connected'),
    offline: t('已断开', 'Disconnected'),
    move: t('移动', 'Move'),
    turn: t('转向', 'Turn'),
    start: t('开始行走', 'Walk'),
    more: t('更多', 'More'),
    exit: t('退出', 'Exit'),
    stand: t('起立', 'Stand up'),
    pick: t('捡起', 'Pick up'),
    kickL: t('左踢', 'Left kick'),
    kickR: t('右踢', 'Right kick'),
    roll: t('翻滚', 'Roll over'),
    zero: t('速度归零', 'Zero speed'),
    stance: t('回到站姿', 'Return to stance'),
    relax: t('卸力', 'Release torque'),
    quackShort: t('短叫', 'Quack'),
    quackLong: t('长叫', 'Wheee'),
    soundTitle: t('自定义叫声', 'Custom sounds'),
    soundEmpty: t('还没有自定义叫声，先在 8090 页面上传。', 'No custom sounds yet. Upload one on the 8090 page.'),
    soundPlay: t('播放', 'Play'),
    soundPlayingBtn: t('播放中…', 'Playing…'),
    soundAdd: t('添加 WAV', 'Add WAV'),
    soundDelete: t('删除', 'Delete'),
    soundOnlyWav: t('只支持 .wav 文件', 'WAV only'),
    soundUploading: t('上传中', 'Uploading'),
    soundUploadOk: t('已上传 {n} 个', 'Uploaded {n}'),
    soundUploadFail: t('上传失败：', 'Upload failed: '),
    soundDeleted: t('已删除', 'Deleted'),
    soundDeleteFail: t('删除失败：', 'Delete failed: '),
    soundStarting: t('正在开始…', 'Starting…'),
    soundPlaying: t('正在播放', 'Playing'),
    soundDone: t('播放完成', 'Playback finished'),
    soundPlayFail: t('播放失败：', 'Play failed: '),
    soundLoadFail: t('读取失败：', 'Load failed: '),
    soundConfirm: t('删除「{name}」？', 'Delete "{name}"?'),
    sit: t('坐下 / 站起', 'Sit / Stand'),
    head: t('头部', 'Head'),
    neck: t('颈俯仰', 'Neck pitch'),
    headPitch: t('头俯仰', 'Head pitch'),
    headYaw: t('头偏航', 'Head yaw'),
    headRoll: t('头滚转', 'Head roll'),
    mouth: t('嘴', 'Mouth'),
    headZero: t('头部归零', 'Reset head'),
    reload: t('重连', 'Reconnect'),
    camFill: t('铺满', 'Fill'),
    camFillOff: t('还原', 'Fit'),
    fsTip: t('想真正全屏？点 Safari 分享 → 添加到主屏幕，再从桌面图标打开',
      'For true fullscreen: Share → Add to Home Screen, then open from the icon'),
    relaxAsk: t('卸力后没人扶着，机器人会倒下。确定卸力？', 'The robot will fall if nobody holds it. Release torque?'),
    needConnect: t('还没连上 robotd', 'robotd is not connected'),
    refused: t('被拒绝', 'refused'),
    sent: t('已发出', 'sent'),
    failed: t('失败', 'failed')
  };

  /* ---------------- 样式 ---------------- */
  var CSS = `
.dl-enter{position:fixed;right:16px;bottom:calc(16px + env(safe-area-inset-bottom,0px));z-index:80;
  display:inline-flex;align-items:center;gap:8px;padding:10px 16px;border-radius:99px;
  border:1px solid #1b6cb5;background:linear-gradient(180deg,#3a95d8,#1b6cb5);color:#fff;
  font:600 14px/1 system-ui,-apple-system,"Segoe UI","Noto Sans SC",sans-serif;
  box-shadow:0 8px 24px rgba(27,108,181,.35);cursor:pointer;transition:transform .12s,filter .12s}
.dl-enter:hover{filter:brightness(1.07)}
.dl-enter:active{transform:scale(.96)}
.dl-enter[hidden]{display:none!important}
@media (max-width:760px){.dl-enter{right:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px));padding:9px 13px;font-size:13px}}
body.dl-open{position:fixed;left:0;top:0;width:100%;height:100%;overflow:hidden}

/* 淡蓝色主题（浅底 + 深蓝字 + 白卡片），尺寸按 --dlw/--dlh 算，
   竖屏时整层旋转 90° 仍保持横屏布局。 */
.dl{position:fixed;top:0;left:0;width:100vw;height:100vh;z-index:120;display:flex;flex-direction:column;
  --dlw:100vw;--dlh:100vh;
  background:
    radial-gradient(90% 55% at 50% -8%,rgba(255,255,255,.95) 0%,rgba(255,255,255,0) 62%),
    linear-gradient(168deg,#ecf6ff 0%,#dcecfb 46%,#cbe4f9 100%);
  color:#0f3050;font:14px/1.35 system-ui,-apple-system,"Segoe UI","Noto Sans SC",sans-serif;
  -webkit-user-select:none;user-select:none;overscroll-behavior:none;overflow:hidden}
.dl[hidden]{display:none!important}
.dl *{box-sizing:border-box}

/* ---------- 顶部 ---------- */
.dl-top{flex:none;display:flex;flex-direction:column;
  padding:calc(var(--dlh) * .012 + env(safe-area-inset-top,0px)) calc(clamp(10px, calc(var(--dlw) * .016), 18px) + env(safe-area-inset-right,0px)) calc(var(--dlh) * .014) calc(clamp(10px, calc(var(--dlw) * .016), 18px) + env(safe-area-inset-left,0px));
  background:linear-gradient(180deg,#ffffff 0%,#f3faff 100%);
  border-bottom:1px solid #b7d6ef;box-shadow:0 6px 18px rgba(30,90,150,.10)}
.dl-toprow{display:flex;align-items:center;gap:clamp(6px, calc(var(--dlw) * .012), 12px);
  min-height:clamp(32px, calc(var(--dlh) * .085), 46px);flex-wrap:wrap}
.dl-exit{height:clamp(30px, calc(var(--dlh) * .078), 42px);padding:0 clamp(10px, calc(var(--dlw) * .014), 16px);
  border-radius:99px;border:1px solid #e7a9a2;background:linear-gradient(180deg,#fff7f6,#fdeceb);color:#b42318;
  font:600 clamp(11px, calc(var(--dlh) * .016), 14px)/1 system-ui;display:inline-flex;align-items:center;gap:6px;
  cursor:pointer;white-space:nowrap;box-shadow:0 4px 12px rgba(180,35,24,.14);transition:transform .1s,filter .15s}
.dl-exit:hover{filter:brightness(.98)}
.dl-exit:active{transform:scale(.96)}
.dl-brand{display:flex;align-items:center;gap:8px;min-width:0}
.dl-brand b{font-size:clamp(13px, calc(var(--dlh) * .018), 17px);letter-spacing:.02em;white-space:nowrap;color:#0f3350}
.dl-dot{width:9px;height:9px;border-radius:50%;background:#9fb3c4;box-shadow:0 0 0 3px rgba(159,179,196,.18);flex:none}
.dl-dot.ok{background:#2f9e5f;box-shadow:0 0 0 3px rgba(47,158,95,.16)}
.dl-dot.warn{background:#d99524;box-shadow:0 0 0 3px rgba(217,149,36,.16)}
.dl-dot.bad{background:#cf3b30;box-shadow:0 0 0 3px rgba(207,59,48,.16)}
.dl-link{font-size:clamp(11px, calc(var(--dlh) * .015), 13px);color:#5a7f9e;white-space:nowrap}
.dl-vitals{margin-left:0;display:flex;align-items:center;gap:8px}
.dl-chip{display:inline-flex;align-items:center;gap:6px;height:clamp(26px, calc(var(--dlh) * .06), 34px);
  padding:0 10px;border-radius:99px;border:1px solid #b7d6ef;background:#fff;color:#144a72;
  font-size:clamp(11px, calc(var(--dlh) * .016), 14px);font-variant-numeric:tabular-nums;white-space:nowrap;
  box-shadow:0 2px 6px rgba(30,90,150,.08)}
.dl-chip.warn{color:#a86700;border-color:#efc98a;background:#fffaf0}
.dl-chip.bad{color:#b42318;border-color:#efb7b2;background:#fff5f4}
.dl-bat-ico{width:22px;height:12px;border:1.5px solid currentColor;border-radius:3px;position:relative;opacity:.95;color:#5fd08a;display:inline-block;vertical-align:-1px}
.dl-bat-ico i{position:absolute;left:2px;top:2px;bottom:2px;width:0;background:currentColor;border-radius:1px;transition:width .25s ease-out}
.dl-chip.warn .dl-bat-ico{color:#ffc46b}
.dl-chip.bad .dl-bat-ico{color:#ff9b93}
.dl-bat-ico:after{content:"";position:absolute;right:-3px;top:2px;width:2px;height:5px;background:currentColor;border-radius:0 1px 1px 0}
.dl-top .dl-btn{margin-left:2px}

.dl-skills{display:flex;align-items:center;justify-content:center;gap:clamp(4px, calc(var(--dlw) * .009), 9px);flex-wrap:nowrap;overflow:hidden;margin:0 auto;min-width:0}
.dl-skill{height:clamp(26px, calc(var(--dlh) * .068), 38px);padding:0 clamp(9px, calc(var(--dlw) * .015), 18px);
  border-radius:99px;border:1px solid #b7d6ef;background:#eaf5ff;color:#144a72;
  font:600 clamp(11px, calc(var(--dlh) * .016), 14px)/1 system-ui;cursor:pointer;white-space:nowrap;
  box-shadow:0 2px 6px rgba(30,90,150,.08);transition:transform .1s,background .15s}
.dl-skill:hover{background:#dcefff}
.dl-skill:active{transform:scale(.96);background:#cfe6fa}
.dl-skill.danger{color:#b42318;border-color:#e7a9a2;background:#fff2f0}
.dl-skill.danger:hover{background:#fde7e4}
.dl-skill.busy{opacity:.55;pointer-events:none}

/* ---------- 中间：摄像头绝对居中；左右摇杆贴底、镜像 ---------- */
.dl-main{position:relative;flex:1;min-height:0;overflow:hidden;touch-action:none}
.dl-top{touch-action:none}
.dl-sheet{touch-action:auto}
.dl button{touch-action:manipulation}
.dl-cam{position:absolute;left:50%;top:6px;transform:translateX(-50%);
  border-radius:18px;overflow:hidden;background:#0d1520;
  border:2px solid #ffffff;box-shadow:0 0 0 1px #b7d6ef,0 20px 44px rgba(25,70,120,.28)}
.dl-video{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);background:#000;object-fit:contain;display:block}
.dl-cam-mask{position:absolute;inset:0;z-index:1;display:flex;align-items:center;justify-content:center;padding:12px;background:rgba(5,10,16,.86);color:#cfe6f8;font-size:13px;text-align:center;line-height:1.4}
.dl-cam-mask[hidden]{display:none!important}
.dl-fps{position:absolute;left:8px;top:8px;z-index:2;font:600 10px/1.2 ui-monospace,Consolas,monospace;color:#7ef29a;background:rgba(0,0,0,.55);padding:3px 6px;border-radius:5px}
.dl-cam iframe{position:absolute;inset:0;width:100%;height:100%;border:0;display:block;background:#000}
.dl-cam-reload{position:absolute;right:8px;top:8px;z-index:2;height:28px;padding:0 10px;border-radius:8px;
  border:1px solid rgba(255,255,255,.35);background:rgba(8,16,26,.55);color:#fff;font:600 11px/1 system-ui;cursor:pointer}
.dl-cam-reload:hover{background:rgba(8,16,26,.75)}
/* 「铺满」态：摄像头占满整个画面区，摇杆/按钮缩小半透明叠在上面 */
.dl.dl-fill .dl-cam{left:0!important;top:0!important;width:100%!important;height:100%!important;
  transform:none!important;border:0!important;border-radius:0!important;box-shadow:none!important}
.dl.dl-fill .dl-video{object-fit:cover}
/* 铺满时画面顶到最上面（连顶栏那块区域也盖住），顶栏浮在画面上；半透明所以仍能看清按钮 */
.dl.dl-fill .dl-main{margin-top:calc(-1 * var(--dltop, 0px))}
.dl.dl-fill .dl-top{position:relative;z-index:4;background:linear-gradient(180deg,rgba(19,34,52,.72),rgba(10,18,28,.42))}
.dl.dl-fill .dl-padwrap{margin-top:var(--dltop, 0px)}
/* 画面左上角/右上角的浮层往下挪，避开顶栏 */
.dl.dl-fill .dl-fps{top:calc(var(--dltop, 0px) + 8px)}
.dl.dl-fill .dl-cam-reload{top:calc(var(--dltop, 0px) + 8px)}
.dl.dl-fill .dl-cam-fill{top:calc(var(--dltop, 0px) + 44px)}
.dl.dl-fill .dl-padwrap{opacity:.55;transform:scale(.68);transition:opacity .18s ease,transform .18s ease;
  z-index:3;pointer-events:auto}
.dl.dl-fill .dl-padwrap.dl-left{transform-origin:left bottom}
.dl.dl-fill .dl-padwrap.dl-right{transform-origin:right bottom}
.dl.dl-fill .dl-speed{background:linear-gradient(transparent,rgba(0,0,0,.45))}
.dl-cam-fill{position:absolute;right:8px;top:44px;z-index:2;height:28px;padding:0 10px;border-radius:8px;
  border:1px solid rgba(255,255,255,.35);background:rgba(8,16,26,.55);color:#fff;font:600 11px/1 system-ui;cursor:pointer}
.dl-cam-fill:hover{background:rgba(8,16,26,.75)}
.dl-speed{position:absolute;left:0;right:0;bottom:0;padding:8px 10px;display:flex;gap:14px;justify-content:center;
  font-size:clamp(10px, calc(var(--dlh) * .015), 13px);font-variant-numeric:tabular-nums;color:#dbe7f5;
  background:linear-gradient(0deg,rgba(0,0,0,.75),rgba(0,0,0,0))}
.dl-speed span{color:#fff;font-weight:600}

.dl-padwrap{position:absolute;bottom:calc(8px + env(safe-area-inset-bottom,0px));
  display:flex;flex-direction:column;align-items:center;gap:clamp(4px, calc(var(--dlh) * .01), 10px)}
.dl-left{left:calc(clamp(8px, calc(var(--dlw) * .014), 22px) + env(safe-area-inset-left,0px))}
.dl-right{right:calc(clamp(8px, calc(var(--dlw) * .014), 22px) + env(safe-area-inset-right,0px))}
.dl-sidebtn{width:clamp(78px, calc(var(--dlh) * .22), 108px);height:clamp(36px, calc(var(--dlh) * .11), 46px);
  border-radius:14px;border:1px solid #9cc7e8;background:linear-gradient(180deg,#ffffff,#eef7ff);color:#144a72;
  font:600 clamp(11px, calc(var(--dlh) * .016), 14px)/1 system-ui;cursor:pointer;
  display:flex;align-items:center;justify-content:center;
  box-shadow:0 8px 18px rgba(30,90,150,.18),inset 0 1px 0 #fff;transition:transform .1s,filter .15s}
.dl-sidebtn:hover{filter:brightness(.99)}
.dl-sidebtn:active{transform:scale(.94)}
.dl-sidebtn.primary{background:linear-gradient(180deg,#3a95d8,#1b6cb5);border-color:#1b6cb5;color:#fff;
  box-shadow:0 12px 26px rgba(27,108,181,.38),inset 0 1px 0 rgba(255,255,255,.35)}
.dl-sidebtn.primary:hover{filter:brightness(1.05)}
.dl-sidebtn.on{background:linear-gradient(180deg,#3a95d8,#1b6cb5);border-color:#1b6cb5;color:#fff}

.dl-pad{--pad:min(calc(var(--dlh) * .38), calc(var(--dlw) * .27), 300px);
  width:var(--pad);height:var(--pad);border-radius:50%;position:relative;touch-action:none;flex:none;
  border:3px solid #8fc2e8;
  background:radial-gradient(circle at 50% 32%,#ffffff 0%,#e9f5fe 52%,#cfe6fa 100%);
  box-shadow:0 14px 30px rgba(30,90,150,.22),inset 0 0 34px rgba(120,175,225,.28)}
.dl-pad:before{content:"";position:absolute;inset:21%;border-radius:50%;border:1px dashed #9cc7e8}
.dl-pad.on{border-color:#2b7fc4;
  box-shadow:0 0 0 6px rgba(43,127,196,.16),0 14px 30px rgba(30,90,150,.28),inset 0 0 34px rgba(120,175,225,.3)}
.dl-knob{position:absolute;left:50%;top:50%;width:36%;height:36%;border-radius:50%;
  background:radial-gradient(circle at 38% 30%,#7cc0f0 0%,#2f86c9 55%,#1b6cb5 100%);
  border:2px solid rgba(255,255,255,.8);
  transform:translate(-50%,-50%);transition:transform .14s ease-out;
  box-shadow:0 8px 18px rgba(20,70,120,.4),inset 0 2px 4px rgba(255,255,255,.45);pointer-events:none}
.dl-pad.on .dl-knob{transition:none}
.dl-cap{font-size:clamp(10px, calc(var(--dlh) * .014), 13px);color:#4a6f8f;font-variant-numeric:tabular-nums;white-space:nowrap}
.dl-cap b{color:#0f3050;font-weight:600}

/* ---------- 更多面板 ---------- */
.dl-btn{height:clamp(28px, calc(var(--dlh) * .06), 38px);padding:0 clamp(10px, calc(var(--dlw) * .014), 16px);
  border-radius:10px;cursor:pointer;font:600 clamp(11px, calc(var(--dlh) * .016), 14px)/1 system-ui;
  display:inline-flex;align-items:center;gap:6px;white-space:nowrap;transition:transform .1s,filter .15s}
.dl-btn:active{transform:scale(.96)}
.dl-btn.ghost{background:#fff;border:1px solid #b7d6ef;color:#144a72;box-shadow:0 2px 6px rgba(30,90,150,.08)}
.dl-btn.ghost:hover{background:#f2f9ff}

.dl-sheet{position:absolute;top:0;right:0;bottom:0;width:min(380px, calc(var(--dlw) * .88));z-index:5;
  display:flex;flex-direction:column;background:#f7fbff;border-left:1px solid #b7d6ef;
  box-shadow:-20px 0 50px rgba(30,90,150,.18);color:#0f3050}
.dl-sheet[hidden]{display:none!important}
.dl-sheet-head{flex:none;display:flex;align-items:center;justify-content:space-between;padding:12px 14px;
  border-bottom:1px solid #d7e9f7}
.dl-sheet-head h3{margin:0;font-size:15px}
.dl-sheet-x{width:32px;height:32px;border-radius:9px;border:1px solid #b7d6ef;background:#fff;color:#144a72;
  font-size:18px;line-height:1;cursor:pointer}
.dl-sheet-body{padding:12px 14px 18px;overflow:auto;display:flex;flex-direction:column;gap:10px}
.dl-sheet-body h4{margin:6px 0 0;font-size:13px;color:#5a7f9e;font-weight:600}
.dl-row{display:flex;gap:8px;flex-wrap:wrap}
.dl-act{width:100%;height:clamp(30px, calc(var(--dlh) * .072), 46px);border-radius:12px;
  border:1px solid #b7d6ef;background:#fff;color:#144a72;
  font:600 clamp(11px, calc(var(--dlh) * .016), 14px)/1 system-ui;cursor:pointer;
  display:flex;align-items:center;justify-content:center;gap:6px;white-space:nowrap;
  transition:transform .1s,background .15s}
.dl-act:hover{background:#f2f9ff}
.dl-act:active{transform:scale(.96);background:#e4f2fd}
.dl-act.danger{color:#b42318;border-color:#e7a9a2;background:#fff6f5}
.dl-row .dl-act{width:auto;flex:1 1 30%;min-width:88px;padding:0 8px}
.dl-slider{display:grid;grid-template-columns:64px 1fr 44px;align-items:center;gap:8px;font-size:12px;color:#3d6482}
.dl-slider output{text-align:right;font-variant-numeric:tabular-nums;color:#0f3050}
.dl-slider input[type=range]{width:100%;accent-color:#2b7fc4;height:26px}

/* ---------- 自定义叫声（更多面板内） ---------- */
.dl-sound{display:flex;gap:8px;align-items:center}
.dl-sound-pick{flex:1 1 auto;min-width:0;height:clamp(28px, calc(var(--dlh) * .06), 38px);
  display:flex;align-items:center;justify-content:space-between;gap:8px;padding:0 10px;
  border-radius:10px;border:1px solid #b7d6ef;background:#fff;color:#144a72;
  font:600 clamp(11px, calc(var(--dlh) * .016), 14px)/1 system-ui;cursor:pointer;text-align:left}
.dl-sound-pick:disabled{opacity:.6;cursor:default}
.dl-sound-pick .dl-sound-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dl-sound-caret{flex:0 0 auto;opacity:.7;font-size:11px}
.dl-sound-list{flex:0 0 auto;max-height:min(220px, 38vh);overflow:auto;display:flex;flex-direction:column;gap:2px;
  padding:4px;border:1px solid #b7d6ef;border-radius:10px;background:#fff}
.dl-sound-list[hidden]{display:none!important}
.dl-sound-opt{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;
  padding:8px 10px;border:0;border-radius:8px;background:transparent;color:#0f3050;
  font:600 clamp(11px, calc(var(--dlh) * .016), 14px)/1.2 system-ui;cursor:pointer;text-align:left}
.dl-sound-opt .nm{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dl-sound-opt .meta{flex:0 0 auto;margin-left:8px;font-size:11px;font-weight:500;color:#6b8ca6}
.dl-sound-opt:hover{background:#eef7ff}
.dl-sound-opt.on{background:#e3f1fd;color:#0b5a9e}
.dl-sound .dl-act{width:auto;flex:0 0 auto;padding:0 12px}
.dl-sound-actions{display:flex;gap:8px}
.dl-sound-actions .dl-act{width:auto;flex:1 1 0;min-width:0;padding:0 8px}
.dl-sound-add{position:relative;overflow:hidden}
.dl-sound-add input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
.dl-sound-status{font-size:12px;color:#5a7f9e;min-height:1.2em}
.dl-sound-status.ok{color:#1b7f3a}
.dl-sound-status.bad{color:#b42318}

.dl-toast{position:absolute;left:50%;bottom:18px;transform:translateX(-50%);z-index:20;max-width:80%;
  padding:9px 14px;border-radius:10px;background:rgba(255,255,255,.97);border:1px solid #b7d6ef;
  font-size:13px;color:#0f3050;box-shadow:0 10px 30px rgba(30,90,150,.2)}
.dl-toast[hidden]{display:none!important}
.dl-toast.bad{border-color:#e7a9a2;color:#b42318}

/* 窄屏（手机横屏 / 竖屏旋转后）：隐藏品牌文字，把「退出 + 7 个技能 + 电量/温度 + 更多」压成一行 */
@media (max-width: 960px){
  .dl-brand b,.dl-link{display:none}
  .dl-skill{padding:0 10px}
  .dl-toprow{gap:6px}
}

/* ================= 深色「游戏手柄」主题（覆盖上面的浅色变量） ================= */
body.dl-open{background:#060b12}
.dl{background:
  radial-gradient(110% 70% at 50% -10%,#17304a 0%,#0b1725 52%,#060b12 100%);
  color:#e9f2fb}
.dl-top{background:linear-gradient(180deg,rgba(19,34,52,.97),rgba(10,18,28,.94));
  border-bottom:1px solid rgba(120,180,240,.18);box-shadow:0 8px 26px rgba(0,0,0,.45)}
.dl-exit{border-color:rgba(255,122,112,.5);background:rgba(170,40,30,.22);color:#ffb4ad;
  box-shadow:0 4px 14px rgba(0,0,0,.3)}
.dl-exit:hover{background:rgba(190,48,36,.32)}
.dl-brand b{color:#eaf4ff}
.dl-link{color:#8fa9c0}
.dl-chip{border-color:rgba(120,180,240,.22);background:rgba(255,255,255,.06);color:#dcebf9;
  box-shadow:none}
.dl-chip.warn{color:#ffc46b;border-color:rgba(255,180,80,.45);background:rgba(120,80,20,.18)}
.dl-chip.bad{color:#ff9b93;border-color:rgba(255,122,112,.45);background:rgba(120,30,25,.2)}
.dl-skill{border-color:rgba(120,180,240,.22);background:rgba(255,255,255,.06);color:#cfe6f8;
  box-shadow:none}
.dl-skill:hover{background:rgba(255,255,255,.11)}
.dl-skill:active{background:rgba(255,255,255,.16)}
.dl-skill.danger{color:#ff9b93;border-color:rgba(255,122,112,.45);background:rgba(180,50,40,.16)}
.dl-skill.danger:hover{background:rgba(200,60,48,.26)}
.dl-btn.ghost{border-color:rgba(120,180,240,.22);background:rgba(255,255,255,.06);color:#dcebf9;box-shadow:none}
.dl-btn.ghost:hover{background:rgba(255,255,255,.11)}
.dl-cam{border:1px solid rgba(120,180,240,.28);box-shadow:0 0 0 1px rgba(10,20,30,.8),0 22px 54px rgba(0,0,0,.55)}
.dl-pad{border-color:rgba(90,160,220,.5);
  background:radial-gradient(circle at 50% 34%,rgba(70,140,210,.30) 0%,rgba(14,28,44,.78) 58%,rgba(7,14,22,.92) 100%);
  box-shadow:inset 0 0 44px rgba(60,140,220,.20),0 16px 34px rgba(0,0,0,.5)}
.dl-pad:before{border-color:rgba(140,200,250,.26)}
.dl-pad.on{border-color:#6fc0f4;box-shadow:inset 0 0 50px rgba(90,170,240,.28),0 0 0 5px rgba(90,170,240,.16),0 16px 34px rgba(0,0,0,.55)}
.dl-knob{background:radial-gradient(circle at 38% 30%,#e6f6ff 0%,#8fd0f5 48%,#3f9fe0 100%);
  border:2px solid rgba(255,255,255,.85);
  box-shadow:0 8px 20px rgba(0,40,80,.55),0 0 22px rgba(90,180,240,.35),inset 0 2px 5px rgba(255,255,255,.6)}
.dl-cap{color:#8fa9c0}
.dl-cap b{color:#eaf4ff}
.dl-sidebtn{border-color:rgba(120,180,240,.28);background:linear-gradient(180deg,rgba(255,255,255,.10),rgba(255,255,255,.04));
  color:#e6f1fb;box-shadow:0 10px 22px rgba(0,0,0,.35),inset 0 1px 0 rgba(255,255,255,.12)}
.dl-sidebtn:hover{background:rgba(255,255,255,.14)}
.dl-sidebtn.primary{background:linear-gradient(180deg,#3f9fe0,#1b6cb5);border-color:#5fb6ef;color:#fff;
  box-shadow:0 12px 28px rgba(27,108,181,.5),0 0 18px rgba(80,180,255,.25),inset 0 1px 0 rgba(255,255,255,.35)}
.dl-sidebtn.primary:hover{filter:brightness(1.08)}
.dl-sidebtn.on{background:linear-gradient(180deg,#3f9fe0,#1b6cb5);border-color:#5fb6ef;color:#fff}
.dl-sheet{background:rgba(9,17,27,.98);border-left:1px solid rgba(120,180,240,.18);
  box-shadow:-24px 0 60px rgba(0,0,0,.55);color:#e9f2fb}
.dl-sheet-head{border-bottom:1px solid rgba(120,180,240,.14)}
.dl-sheet-x{border-color:rgba(120,180,240,.25);background:rgba(255,255,255,.06);color:#dcebf9}
.dl-sheet-body h4{color:#8fa9c0}
.dl-act{border-color:rgba(120,180,240,.22);background:rgba(255,255,255,.06);color:#dcebf9}
.dl-act:hover{background:rgba(255,255,255,.11)}
.dl-act:active{background:rgba(255,255,255,.16)}
.dl-act.danger{color:#ff9b93;border-color:rgba(255,122,112,.45);background:rgba(180,50,40,.16)}
.dl-slider{color:#9fb6ca}
.dl-slider output{color:#eaf4ff}
.dl-slider input[type=range]{accent-color:#4aa8e8}
.dl-sound-pick{border-color:rgba(120,180,240,.22);background:rgba(255,255,255,.06);color:#dcebf9}
.dl-sound-list{border-color:rgba(120,180,240,.22);background:rgba(9,17,27,.98)}
.dl-sound-opt{color:#dcebf9}
.dl-sound-opt .meta{color:#8fa9c0}
.dl-sound-opt:hover{background:rgba(255,255,255,.08)}
.dl-sound-opt.on{background:rgba(74,168,232,.22);color:#fff;box-shadow:inset 0 0 0 1px rgba(120,200,255,.35)}
.dl-sound-status{color:#8fa9c0}
.dl-sound-status.ok{color:#7bd88f}
.dl-sound-status.bad{color:#ff9b93}
.dl-toast{background:rgba(10,18,28,.96);border-color:rgba(120,180,240,.22);color:#e9f2fb;
  box-shadow:0 12px 32px rgba(0,0,0,.55)}
.dl-toast.bad{border-color:rgba(255,122,112,.5);color:#ffb4ad}
.dl-speed{background:linear-gradient(0deg,rgba(0,0,0,.8),rgba(0,0,0,0))}

`;

  /* ---------------- 状态 ---------------- */
  var S = {
    open: false,
    built: false,
    ws: null,
    wsSeq: 1,
    pending: {},
    online: false,
    retry: 0,
    twist: { vx: 0, vy: 0, vyaw: 0 },
    sendTimer: 0,
    camSrc: null,
    pageCam: null,
    pageCamSrc: null,
    batteryTimer: 0,
    headTimer: 0,
    camTimer: 0,
    camFrame: null,
    camParent: null,
    camNext: null,
    camStyle: '',
    camClass: '',
    rot: false
  };
  var E = {}; /* element refs */

  function $(id) { return document.getElementById(id); }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ---------------- 小工具 ---------------- */
  function vibrate(ms) {
    try { if (navigator.vibrate) navigator.vibrate(ms || 8); } catch (e) {}
  }

  function toast(msg, bad) {
    if (!E.toast) return;
    E.toast.textContent = msg;
    E.toast.className = 'dl-toast' + (bad ? ' bad' : '');
    E.toast.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { E.toast.hidden = true; }, 2200);
  }

  function setLink(kind, text) {
    if (!E.dot) return;
    E.dot.className = 'dl-dot' + (kind ? ' ' + kind : '');
    E.link.textContent = text;
  }

  /* ---------------- 全屏 / 横屏 ---------------- */
  function lockLandscape() {
    try {
      if (screen.orientation && screen.orientation.lock) {
        screen.orientation.lock('landscape').catch(function () {});
      }
    } catch (e) {}
  }

  function goFullscreen() {
    var el = document.documentElement;
    try {
      var p = el.requestFullscreen ? el.requestFullscreen() : (el.webkitRequestFullscreen ? el.webkitRequestFullscreen() : null);
      if (p && p.then) p.then(lockLandscape).catch(lockLandscape);
      else lockLandscape();
    } catch (e) {
      lockLandscape();
    }
  }

  function leaveFullscreen() {
    try {
      if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock();
    } catch (e) {}
    try {
      if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(function () {});
      else if (document.webkitFullscreenElement && document.webkitExitFullscreen) document.webkitExitFullscreen();
    } catch (e) {}
  }

  /* 覆盖层按**布局视口**铺满（window.innerWidth/innerHeight），并且始终横屏排版：
       - 设备已经是横屏：正常铺满；
       - 设备是竖屏（或系统锁了旋转）：整层旋转 90° 按横屏尺寸排版，
         用户把手机横过来就能正着看，不依赖系统自动旋转。
     注意：不能用 visualViewport.height 当高度——它不含浏览器工具栏，
     而 fixed 元素是从布局视口顶部算的，两者不一致时下面会露出原页面。
     尺寸用 --dlw/--dlh 传给 CSS，避免旋转后 vh/vw 还是竖屏的值。 */
  var camPollTimer = 0, camFpsTimer = 0, camLast = { f: 0, t: 0, b: 0 };

  function layout() {
    if (!E.root || !S.open) return;
    var vw = Math.max(240, Math.round(window.innerWidth));
    var vh = Math.max(240, Math.round(window.innerHeight));
    var rot = vh > vw * 1.05;
    S.rot = rot;
    E.root.classList.toggle('dl-rot', !!rot);
    var w = rot ? vh : vw;   /* 覆盖层自己的宽（横屏宽度） */
    var h = rot ? vw : vh;   /* 覆盖层自己的高（横屏高度） */
    E.root.style.left = '0px';
    E.root.style.top = '0px';
    E.root.style.width = w + 'px';
    E.root.style.height = h + 'px';
    E.root.style.transformOrigin = 'top left';
    E.root.style.transform = rot ? 'rotate(90deg) translateY(-100%)' : 'none';
    E.root.style.setProperty('--dlw', w + 'px');
    E.root.style.setProperty('--dlh', h + 'px');
    fitCamVideo();
  }

  /* iPhone / iPad 的 Safari 不支持网页元素全屏；提示一次「添加到主屏幕」可以真全屏 */
  function maybeFullscreenTip() {
    var ios = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    var standalone = false;
    try {
      standalone = !!(window.navigator.standalone ||
        (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches));
    } catch (e) {}
    if (!ios || standalone) return;
    try {
      if (sessionStorage.getItem('duckLandFsTip')) return;
      sessionStorage.setItem('duckLandFsTip', '1');
    } catch (e) {}
    setTimeout(function () {
      toast(TXT.fsTip, false);
    }, 900);
  }

  /* ---------------- 连接 robotd ---------------- */
  function wsUrl() {
    return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';
  }

  function rpc(method, params, notify) {
    var ws = S.ws;
    if (!ws || ws.readyState !== 1) return Promise.reject(new Error(TXT.needConnect));
    var msg = { jsonrpc: '2.0', method: method, params: params || {} };
    if (notify) {
      try { ws.send(JSON.stringify(msg)); } catch (e) {}
      return Promise.resolve({});
    }
    var id = S.wsSeq++;
    msg.id = id;
    return new Promise(function (resolve, reject) {
      S.pending[id] = { resolve: resolve, reject: reject };
      try { ws.send(JSON.stringify(msg)); } catch (e) { reject(e); return; }
      setTimeout(function () {
        if (S.pending[id]) {
          delete S.pending[id];
          reject(new Error('timeout'));
        }
      }, 3000);
    });
  }

  function connect() {
    if (!S.open) return;
    if (S.ws && (S.ws.readyState === 0 || S.ws.readyState === 1)) return;
    setLink('warn', TXT.connecting);
    var ws;
    try {
      ws = new WebSocket(wsUrl());
    } catch (e) {
      setLink('bad', TXT.offline);
      return;
    }
    S.ws = ws;
    ws.onopen = function () {
      S.online = true;
      setLink('ok', TXT.online);
      var metaP = Promise.resolve(17);
      if (window.fetch) {
        metaP = fetch('/api/meta', { cache: 'no-store' }).then(function (r) { return r.json(); })
          .then(function (m) { return (m && m.api_version) || 17; }).catch(function () { return 17; });
      }
      metaP.then(function (ver) {
        return rpc('hello', { api_version: ver });
      }).then(function () {
        return rpc('robot.subscribe', { hz: 10 });
      }).catch(function (e) {
        setLink('bad', String(e.message || e));
      });
    };
    ws.onmessage = function (ev) {
      var msg;
      try { msg = JSON.parse(ev.data); } catch (e) { return; }
      if (!msg.id) return;
      var p = S.pending[msg.id];
      if (!p) return;
      delete S.pending[msg.id];
      if (msg.error) p.reject(new Error((msg.error && msg.error.message) || TXT.refused));
      else p.resolve(msg.result || {});
    };
    ws.onclose = function () {
      S.online = false;
      if (S.ws === ws) S.ws = null;
      if (S.open) {
        setLink('bad', TXT.offline);
        clearTimeout(S.retry);
        S.retry = setTimeout(connect, 1500);
      }
    };
    ws.onerror = function () { setLink('bad', TXT.offline); };
  }

  function disconnect() {
    clearTimeout(S.retry);
    if (S.ws) {
      try { S.ws.close(); } catch (e) {}
      S.ws = null;
    }
    S.online = false;
    S.pending = {};
  }

  /* ---------------- 指令 ---------------- */
  function run(method, params, label) {
    return rpc(method, params).then(function (res) {
      if (res && res.accepted === false) {
        toast(label + ' ' + TXT.refused + (res.reason ? '：' + res.reason : ''), true);
      } else {
        toast(label + ' ' + TXT.sent);
      }
      return res;
    }).catch(function (e) {
      toast(label + ' ' + TXT.failed + '：' + (e.message || e), true);
    });
  }

  function skill(name, label) {
    vibrate(10);
    return run('robot.do', { skill: name }, label);
  }

  function stopMotion(silent) {
    S.twist = { vx: 0, vy: 0, vyaw: 0 };
    stopSend();
    updateSpeed();
    placeKnob(E.movePad, 0, 0);
    placeKnob(E.turnPad, 0, 0);
    if (!silent) rpc('robot.move', S.twist, true).catch(function () {});
  }

  function zeroSpeed() {
    stopMotion();
    vibrate(12);
    run('robot.stop', {}, TXT.zero);
  }

  function enableWalk() {
    vibrate(14);
    run('robot.enable', { on: true, toggle: false }, TXT.start).then(function () {
      if (E.start) E.start.classList.add('on');
    });
  }

  function holdStance() {
    vibrate(10);
    run('robot.enable', { on: false, toggle: false }, TXT.stance);
  }

  function relax() {
    if (!window.confirm(TXT.relaxAsk)) return;
    stopMotion();
    vibrate(16);
    run('robot.relax', {}, TXT.relax);
  }

  /* 手柄优先（默认）：有手柄连着时，横屏的短叫/长叫也只出声，不做嘴/头动作，
     避免和 padd 每 20 ms 的 robot.mouth / robot.head 打架。 */
  /* 固定「手柄优先」：有手柄连着时横屏也只出声，嘴/头交给手柄。 */
  function padPriorityOn() { return true; }

  var quackLongBusy = false;

  function quack(kind) {
    vibrate(10);
    if (!window.fetch) return;
    /* 长叫播放中再点忽略：避免第二声排队后声音/嘴对不上，头也会回程被打断 */
    if (kind === 'long' && quackLongBusy) return;
    if (kind === 'long') quackLongBusy = true;
    var label = (kind === 'long') ? TXT.quackLong : TXT.quackShort;
    /* 短叫：张一下嘴；长叫：叫到一半低头再慢慢回、全程张嘴（都用 quack.js 里的同一套） */
    var mouthSeq = 0;

    function startGesture(pauseNeeded) {
      if (kind === 'long') {
        if (window.__duckLong) window.__duckLong.start(pauseNeeded ? 120 : 0);
      } else if (window.__duckMouth) {
        mouthSeq = window.__duckMouth.open();
      }
    }

    function play(skipGesture, hasPad) {
      var pp = !!skipGesture;
      /* 立刻给反馈：长叫要播 3 秒多，等 fetch 回来再提示就太晚了 */
      toast(label + ' ' + TXT.sent);
      var go = function () {
        fetch('/api/quack?kind=' + encodeURIComponent(kind || 'short') + (pp ? '&pp=1' : ''), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{}'
        })
          .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); })
          .catch(function (e) { toast(label + ' ' + TXT.failed + '：' + e.message, true); })
          .finally(function () {
            if (kind === 'long') quackLongBusy = false;
            if (pp) return;
            if (kind === 'long') {
              if (window.__duckLong) window.__duckLong.end();
            } else if (mouthSeq && window.__duckMouth) {
              setTimeout(function () { window.__duckMouth.close(mouthSeq); }, 80);
            }
          });
      };
      /* 声音实测 300~450 ms 才出来（paplay + PipeWire），嘴等 350 ms 再动 */
      go();
      if (!pp) setTimeout(function () { startGesture(hasPad); }, 350);
    }

    fetch('/api/pad', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) { return !!(d && d.connected); })
      .catch(function () { return false; })
      .then(function (hasPad) { play(hasPad && padPriorityOn(), hasPad); });
  }

  /* ---------------- 自定义叫声（更多面板） ---------------- */
  var SND = { items: [], selected: null, playing: null, busy: false, loaded: false, timer: 0, key: 'duckSoundPick' };

  function sndFmt(sec) {
    if (!sec || sec <= 0) return '--:--';
    var total = Math.round(sec);
    return Math.floor(total / 60) + ':' + ('0' + (total % 60)).slice(-2);
  }

  function sndSaved() {
    try { return localStorage.getItem(SND.key) || ''; } catch (e) { return ''; }
  }

  function sndApi(url, opt) {
    return fetch(url, opt).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (!r.ok || d.ok === false) throw new Error((d && d.error) || ('HTTP ' + r.status));
        return d;
      });
    });
  }

  function sndStatus(text, kind) {
    if (!E.soundStatus) return;
    E.soundStatus.textContent = text || '';
    E.soundStatus.className = 'dl-sound-status' + (kind ? ' ' + kind : '');
  }

  function sndUpdate() {
    if (!E.soundPick) return;
    var has = !!SND.selected;
    E.soundPick.disabled = !SND.items.length || !!SND.playing || SND.busy;
    E.soundPlay.disabled = !has || !!SND.playing || SND.busy;
    E.soundPlay.textContent = SND.playing ? TXT.soundPlayingBtn : TXT.soundPlay;
    E.soundDelete.disabled = !has || !!SND.playing || SND.busy;
    if (E.soundFile) E.soundFile.disabled = SND.busy || !!SND.playing;
    if (E.soundList && (SND.playing || SND.busy)) E.soundList.hidden = true;
  }

  function sndRender() {
    if (!E.soundPick) return;
    E.soundList.innerHTML = '';
    if (!SND.items.length) {
      E.soundCurrent.textContent = TXT.soundEmpty;
      SND.selected = null;
      if (!SND.playing) sndStatus(TXT.soundEmpty, '');
      sndUpdate();
      return;
    }
    var names = SND.items.map(function (it) { return it.name; });
    var saved = sndSaved();
    if (!SND.selected || names.indexOf(SND.selected) < 0) {
      SND.selected = (saved && names.indexOf(saved) >= 0) ? saved : names[0];
    }
    E.soundList.innerHTML = '';
    SND.items.forEach(function (it) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'dl-sound-opt' + (it.name === SND.selected ? ' on' : '');
      b.setAttribute('data-name', it.name);
      var nm = document.createElement('span');
      nm.className = 'nm';
      nm.textContent = it.name;
      var meta = document.createElement('span');
      meta.className = 'meta';
      meta.textContent = sndFmt(it.duration);
      b.appendChild(nm);
      b.appendChild(meta);
      E.soundList.appendChild(b);
    });
    var cur = SND.items.filter(function (it) { return it.name === SND.selected; })[0];
    E.soundCurrent.textContent = SND.selected + (cur ? ' · ' + sndFmt(cur.duration) : '');
    E.soundList.hidden = true;
    if (!SND.playing) sndStatus('', '');
    sndUpdate();
  }

  function sndLoad(force) {
    if (SND.loaded && !force) return Promise.resolve();
    return sndApi('/api/sounds', { cache: 'no-store' }).then(function (d) {
      SND.items = d.sounds || [];
      SND.loaded = true;
      sndRender();
    }).catch(function (e) {
      sndStatus(TXT.soundLoadFail + e.message, 'bad');
    });
  }

  function sndPoll() {
    if (SND.timer) clearInterval(SND.timer);
    SND.timer = setInterval(function () {
      sndApi('/api/sounds/state', { cache: 'no-store' }).then(function (d) {
        if (d.playing) {
          SND.playing = d.playing;
          sndStatus(TXT.soundPlaying + ' ' + sndFmt(d.elapsed) + ' / ' + sndFmt(d.duration), '');
          sndUpdate();
          return;
        }
        clearInterval(SND.timer);
        SND.timer = 0;
        var was = SND.playing;
        SND.playing = null;
        sndUpdate();
        if (d.error) sndStatus(TXT.soundPlayFail + d.error, 'bad');
        else sndStatus(was ? TXT.soundDone : '', 'ok');
      }).catch(function () {});
    }, 400);
  }

  function sndPlay() {
    if (!SND.selected || SND.playing || SND.busy) return;
    var name = SND.selected;
    SND.busy = true;
    sndStatus(TXT.soundStarting, '');
    sndUpdate();
    sndApi('/api/sounds/play', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: name })
    }).then(function (d) {
      SND.busy = false;
      SND.playing = d.name || name;
      sndStatus(TXT.soundPlaying + ' ' + SND.playing, '');
      sndUpdate();
      sndPoll();
    }).catch(function (e) {
      SND.busy = false;
      sndStatus(TXT.soundPlayFail + e.message, 'bad');
      sndUpdate();
    });
  }

  function sndUpload(fileList) {
    var files = Array.prototype.slice.call(fileList || []).filter(function (f) {
      return /\.wav$/i.test(f.name || '');
    });
    if (!files.length) {
      sndStatus(TXT.soundOnlyWav, 'bad');
      return;
    }
    if (SND.busy || SND.playing) return;
    SND.busy = true;
    sndUpdate();
    var total = files.length;
    var done = 0;
    var failed = 0;
    var last = '';
    var lastErr = '';

    function step() {
      if (!files.length) {
        SND.busy = false;
        if (last) {
          SND.selected = last;
          try { localStorage.setItem(SND.key, last); } catch (e) {}
        }
        sndLoad(true).then(function () {
          if (failed) {
            sndStatus(TXT.soundUploadOk.replace('{n}', String(done)) + '，' +
              TXT.soundUploadFail + lastErr, 'bad');
          } else {
            sndStatus(TXT.soundUploadOk.replace('{n}', String(done)), 'ok');
          }
          sndUpdate();
        });
        return;
      }
      var file = files.shift();
      var n = done + failed + 1;
      sndStatus(TXT.soundUploading + ' ' + n + '/' + total + '：' + file.name, '');
      fetch('/api/sounds?name=' + encodeURIComponent(file.name), {
        method: 'POST',
        headers: { 'Content-Type': 'audio/wav' },
        body: file
      }).then(sndApi).then(function (d) {
        done += 1;
        last = d.name || file.name;
      }).catch(function (e) {
        failed += 1;
        lastErr = e.message || String(e);
      }).then(step, step);
    }
    step();
  }

  function sndRemove() {
    if (!SND.selected || SND.busy || SND.playing) return;
    var name = SND.selected;
    if (!window.confirm(TXT.soundConfirm.replace('{name}', name))) return;
    SND.busy = true;
    sndUpdate();
    sndApi('/api/sounds?name=' + encodeURIComponent(name), { method: 'DELETE' })
      .then(function () {
        SND.selected = null;
        try { localStorage.removeItem(SND.key); } catch (e) {}
        sndStatus(TXT.soundDeleted, 'ok');
        SND.loaded = false;
        return sndLoad(true);
      })
      .catch(function (e) {
        sndStatus(TXT.soundDeleteFail + e.message, 'bad');
      })
      .then(function () {
        SND.busy = false;
        sndUpdate();
      });
  }

  /* ---------------- 摇杆 ---------------- */
  function placeKnob(pad, dx, dy) {
    if (!pad) return;
    var knob = pad.firstElementChild;
    if (!knob) return;
    var r = pad.getBoundingClientRect();
    var max = r.width * 0.32;
    knob.style.transform = 'translate(calc(-50% + ' + (dx * max).toFixed(1) + 'px), calc(-50% + ' + (dy * max).toFixed(1) + 'px))';
  }

  function bindPad(pad, onMove) {
    if (!pad) return;
    var pid = null;
    function point(ev) {
      var r = pad.getBoundingClientRect();
      var sx = (ev.clientX - (r.left + r.width / 2)) / (r.width / 2);
      var sy = (ev.clientY - (r.top + r.height / 2)) / (r.height / 2);
      /* 竖屏时整层被 rotate(90deg)，屏幕坐标要转回界面自己的坐标：
         localX = screenY，localY = -screenX */
      var dx = S.rot ? sy : sx;
      var dy = S.rot ? -sx : sy;
      var len = Math.sqrt(dx * dx + dy * dy);
      if (len > 1) { dx /= len; dy /= len; }
      placeKnob(pad, dx, dy);
      onMove(dx, dy);
    }
    pad.addEventListener('pointerdown', function (ev) {
      if (pid !== null) return;
      pid = ev.pointerId;
      try { pad.setPointerCapture(pid); } catch (e) {}
      pad.classList.add('on');
      point(ev);
      ev.preventDefault();
      vibrate(6);
    });
    pad.addEventListener('pointermove', function (ev) {
      if (pid === null || ev.pointerId !== pid) return;
      point(ev);
      ev.preventDefault();
    });
    function end(ev) {
      if (pid === null || (ev && ev.pointerId !== pid)) return;
      pid = null;
      pad.classList.remove('on');
      placeKnob(pad, 0, 0);
      onMove(0, 0);
      if (ev) ev.preventDefault();
    }
    pad.addEventListener('pointerup', end);
    pad.addEventListener('pointercancel', end);
    pad.addEventListener('lostpointercapture', end);
  }

  function updateSpeed() {
    var sp = Math.sqrt(S.twist.vx * S.twist.vx + S.twist.vy * S.twist.vy);
    if (E.moveV) E.moveV.textContent = sp.toFixed(2);
    if (E.turnV) E.turnV.textContent = Math.abs(S.twist.vyaw).toFixed(2);
    if (E.spdM) E.spdM.textContent = sp.toFixed(2);
    if (E.spdT) E.spdT.textContent = Math.abs(S.twist.vyaw).toFixed(2);
  }

  function startSend() {
    if (S.sendTimer) return;
    S.sendTimer = setInterval(function () {
      rpc('robot.move', S.twist, true).catch(function () {});
    }, SEND_MS);
  }

  function stopSend() {
    if (!S.sendTimer) return;
    clearInterval(S.sendTimer);
    S.sendTimer = 0;
  }

  function pushTwist() {
    var active = S.twist.vx || S.twist.vy || S.twist.vyaw;
    if (active) {
      startSend();
      rpc('robot.move', S.twist, true).catch(function () {});
    } else {
      stopSend();
      rpc('robot.move', S.twist, true).catch(function () {});
    }
    updateSpeed();
  }

  /* ---------------- 头部 ---------------- */
  function readHead() {
    return {
      neck_pitch: Number(E.neck ? E.neck.value : 0),
      head_pitch: Number(E.headPitch ? E.headPitch.value : 0),
      head_yaw: Number(E.headYaw ? E.headYaw.value : 0),
      head_roll: Number(E.headRoll ? E.headRoll.value : 0)
    };
  }

  function sendHead(immediate) {
    updateHeadOut();
    clearTimeout(S.headTimer);
    function fire() { rpc('robot.head', readHead(), true).catch(function () {}); }
    if (immediate) fire();
    else S.headTimer = setTimeout(fire, 80);
  }

  function updateHeadOut() {
    ['neck', 'headPitch', 'headYaw', 'headRoll'].forEach(function (k) {
      var el = E[k];
      var out = $('dl-' + k + '-v');
      if (el && out) out.textContent = Number(el.value).toFixed(2);
    });
    var m = E.mouth;
    var mo = $('dl-mouth-v');
    if (m && mo) mo.textContent = Number(m.value).toFixed(2);
  }

  function sendMouth() {
    updateHeadOut();
    rpc('robot.mouth', { open: Number(E.mouth ? E.mouth.value : 0) }, true).catch(function () {});
  }

  function resetHead() {
    ['neck', 'headPitch', 'headYaw', 'headRoll', 'mouth'].forEach(function (k) {
      if (E[k]) E[k].value = 0;
    });
    updateHeadOut();
    sendHead(true);
    sendMouth();
    toast(TXT.headZero + ' ' + TXT.sent);
  }

  /* ---------------- 复用页面摄像头的 MediaStream（不在横屏页里放 iframe） ----------------
     苹果手机上，把页面里已经出画面的 iframe 挪进覆盖层，画面会黑（WebKit 对
     re-parent / transform 里的跨文档视频不渲染）。改成：页面里那路视频不动，
     在横屏页放一个自己的 <video>，把它的 srcObject（同一个 MediaStream）接过来。
     同一路流、两个 <video> 同时播；不新建 RTCPeerConnection，也不动 iframe。 */
  function camMask(msg) {
    if (!E.camMask) return;
    if (msg) { E.camMask.textContent = msg; E.camMask.hidden = false; }
    else { E.camMask.hidden = true; }
  }

  var camFill = false;
  try { camFill = localStorage.getItem('duckCamFill') === '1'; } catch (e) {}

  function syncTopOffset() {
    if (!E.root) return;
    var bar = E.root.querySelector('.dl-top');
    /* 用 offsetHeight 取「排版高度」：根节点被 rotate(90deg) 时 getBoundingClientRect 会返回旋转后的外接框（=屏幕高度），会算错 */
    var h = bar ? bar.offsetHeight : 0;
    E.root.style.setProperty('--dltop', h + 'px');
  }

  function applyCamFill() {
    if (!E.root) return;
    E.root.classList.toggle('dl-fill', !!camFill);
    syncTopOffset();
    var b = $('dl-cam-fill');
    if (b) b.textContent = camFill ? TXT.camFillOff : TXT.camFill;
    fitCamVideo();
  }

  function toggleCamFill() {
    camFill = !camFill;
    try { localStorage.setItem('duckCamFill', camFill ? '1' : '0'); } catch (e) {}
    applyCamFill();
  }

  function camAspect() {
    /* cam.html 会把画面真实宽高通过 duckCamAspect 报上来：
       横屏版 640x360（16:9，rotate 180°），竖屏版 360x640（9:16，rotate 90°）。 */
    try {
      var f = document.getElementById('dc-frame');
      var a = f && f.contentWindow && f.contentWindow.duckCamAspect;
      if (a && a.w > 0 && a.h > 0) return a.w / a.h;
    } catch (e) {}
    return 16 / 9;
  }

  function fitCamBox() {
    if (!E.cam) return;
    var host = E.cam.parentNode;
    if (!host) return;
    var W = host.clientWidth, H = host.clientHeight;
    if (!W || !H) return;
    if (camFill) {                    /* 铺满：整个画面区都给它 */
      E.cam.style.width = W + 'px';
      E.cam.style.height = H + 'px';
      return;
    }
    /* 两侧还要放开摇杆，画面最多占 62% 宽 */
    var maxW = Math.max(160, Math.round(W * 0.62));
    var maxH = H - 16;
    var ar = camAspect();
    if (!(ar > 0)) ar = 16 / 9;
    var w = maxW, h = w / ar;
    if (h > maxH) { h = maxH; w = h * ar; }
    E.cam.style.width = Math.round(w) + 'px';
    E.cam.style.height = Math.round(h) + 'px';
  }

  function fitCamVideo() {
    if (!E.cam || !E.video) return;
    fitCamBox();
    var w = E.cam.clientWidth, h = E.cam.clientHeight;
    if (!w || !h) return;
    /* 只改尺寸，不额外改角度：横屏版 180°、竖屏版 90°（和 cam.html 里的处理一致） */
    var deg = camAspect() >= 1 ? 180 : 90;
    if (camFill) {
      E.video.style.width = w + 'px';
      E.video.style.height = h + 'px';
      E.video.style.transform = 'translate(-50%,-50%) rotate(' + deg + 'deg)';
      return;
    }
    var ar = camAspect();
    if (ar >= 1) {
      /* 横屏版：画面本身就是 16:9，铺满面板，只按摄像头倒装转 180° */
      E.video.style.width = w + 'px';
      E.video.style.height = h + 'px';
      E.video.style.transform = 'translate(-50%,-50%) rotate(' + deg + 'deg)';
    } else {
      /* 竖屏版：元素宽=面板高、元素高=面板宽，再绕中心转 90° */
      E.video.style.width = h + 'px';
      E.video.style.height = w + 'px';
      E.video.style.transform = 'translate(-50%,-50%) rotate(' + deg + 'deg)';
    }
  }

  window.addEventListener('resize', function () {
    if (!S.open) return;
    syncTopOffset();
    fitCamVideo();
  });

  function startCamFps() {
    clearInterval(camFpsTimer);
    camFpsTimer = setInterval(function () {
      if (!S.open) return;
      try {
        var f = document.getElementById('dc-frame');
        var pc = f && f.contentWindow && f.contentWindow.__pc;
        if (!pc || !pc.getStats) return;
        pc.getStats().then(function (rs) {
          rs.forEach(function (r) {
            if (r.type !== 'inbound-rtp' || r.kind !== 'video') return;
            var t = r.timestamp;
            if (camLast.t > 0 && r.framesDecoded >= camLast.f) {
              var fps = (r.framesDecoded - camLast.f) * 1000 / (t - camLast.t);
              if (E.fps) {
                E.fps.textContent = fps.toFixed(1) + ' fps  ' +
                  (r.frameWidth || 0) + 'x' + (r.frameHeight || 0);
              }
            }
            camLast = { f: r.framesDecoded, t: t, b: r.bytesReceived };
          });
        }).catch(function () {});
      } catch (e) {}
    }, 1000);
  }

  function attachCamera() {
    if (!S.open) return;
    var v = null;
    try {
      var frame = document.getElementById('dc-frame');
      if (frame && frame.contentDocument) v = frame.contentDocument.querySelector('video');
    } catch (e) {}
    if (v && v.srcObject) {
      try {
        E.video.srcObject = v.srcObject;
        var pr = E.video.play();
        if (pr && pr.catch) pr.catch(function () { camMask('点右上角「重连」播放'); });
        camMask(null);
        fitCamVideo();
        startCamFps();
        return;
      } catch (e) {}
    }
    camMask(TXT.camConnecting || '摄像头连接中…');
    camPollTimer = setTimeout(attachCamera, 500);
  }

  function stopCamera() {
    clearTimeout(camPollTimer);
    camPollTimer = 0;
    clearInterval(camFpsTimer);
    camFpsTimer = 0;
    camLast = { f: 0, t: 0, b: 0 };
    if (E.video) {
      try { E.video.srcObject = null; } catch (e) {}
    }
  }
  /* ---------------- 电量 / 温度 ---------------- */
  /* 电量图标：外框 + 按百分比填充的电池条（和页面那颗一样会“涨”） */
  function batHtml(pct, text) {
    var inner = 16; /* 22px 外框 - 2*1.5 边框 - 左右各 2px 间隙 */
    var w = (pct == null) ? 0 : Math.max(0, Math.min(inner, Math.round(inner * pct / 100)));
    return '<span class="dl-bat-ico"><i style="width:' + w + 'px"></i></span>' + text;
  }
  function pollBattery() {
    if (!window.fetch) return;
    fetch('/api/battery', { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (d) {
      if (!E.bat) return;
      var pct = (typeof d.percent === 'number') ? Math.max(0, Math.min(100, Math.round(d.percent))) : null;
      if (pct == null) {
        E.bat.className = 'dl-chip';
        E.bat.innerHTML = batHtml(null, '—');
      } else {
        E.bat.className = 'dl-chip' + (pct <= 10 ? ' bad' : (pct <= 20 ? ' warn' : ''));
        E.bat.innerHTML = batHtml(pct, pct + '%');
      }
      var t = (typeof d.soc_temp_c === 'number') ? Math.round(d.soc_temp_c) : null;
      E.temp.className = 'dl-chip' + (t != null && t >= 80 ? ' bad' : (t != null && t >= 65 ? ' warn' : ''));
      E.temp.textContent = (t == null) ? '—' : (t + ' °C');
    }).catch(function () {
      if (!E.bat) return;
      E.bat.className = 'dl-chip';
      E.bat.innerHTML = batHtml(null, '—');
      E.temp.className = 'dl-chip';
      E.temp.textContent = '—';
    });
  }

  /* ---------------- 构建 DOM ---------------- */
  function build() {
    if (S.built) return;
    S.built = true;

    var style = document.createElement('style');
    style.id = 'duck-land-style';
    style.textContent = CSS;
    (document.head || document.documentElement).appendChild(style);

    /* 右下角入口按键 */
    var enter = document.createElement('button');
    enter.id = 'duck-land-enter';
    enter.type = 'button';
    enter.className = 'dl-enter';
    enter.innerHTML = esc(TXT.enter);
    enter.title = TXT.enter;
    enter.addEventListener('click', open);
    document.body.appendChild(enter);
    E.enter = enter;

    /* 覆盖层 */
    var root = document.createElement('div');
    root.id = 'duck-land';
    root.className = 'dl';
    root.hidden = true;
    root.innerHTML = `
      <div class="dl-top">
        <div class="dl-toprow">
          <button type="button" class="dl-exit" id="dl-exit">← ${esc(TXT.exit)}</button>
          <div class="dl-brand">
            <span class="dl-dot" id="dl-dot"></span>
            <b>${esc(TXT.title)}</b>
            <span class="dl-link" id="dl-link">${esc(TXT.connecting)}</span>
          </div>
          <div class="dl-skills">
            <button type="button" class="dl-skill" data-skill="ground_pick">${esc(TXT.pick)}</button>
            <button type="button" class="dl-skill" data-skill="kick_left">${esc(TXT.kickL)}</button>
            <button type="button" class="dl-skill" data-skill="kick_right">${esc(TXT.kickR)}</button>
            <button type="button" class="dl-skill" data-skill="roulade" data-hold="1">${esc(TXT.roll)}</button>
            <button type="button" class="dl-skill" data-quack="short">${esc(TXT.quackShort)}</button>
            <button type="button" class="dl-skill" data-quack="long">${esc(TXT.quackLong)}</button>
            <button type="button" class="dl-skill" data-skill="sit_toggle">${esc(TXT.sit)}</button>
            <button type="button" class="dl-skill danger" data-cmd="relax">${esc(TXT.relax)}</button>
          </div>
          <div class="dl-vitals">
            <span class="dl-chip" id="dl-bat"><span class="dl-bat-ico"><i style="width:0"></i></span>—</span>
            <span class="dl-chip" id="dl-temp">—</span>
          </div>
          <button type="button" class="dl-btn ghost" id="dl-more">${esc(TXT.more)}</button>
        </div>
      </div>
      <div class="dl-main">
        <div class="dl-cam">
          <video id="dl-video" class="dl-video" autoplay muted playsinline></video>
          <div class="dl-cam-mask" id="dl-cam-mask" hidden></div>
          <div class="dl-fps" id="dl-fps">-- fps</div>
          <button type="button" class="dl-cam-reload" id="dl-cam-reload">${esc(TXT.reload)}</button>
          <button type="button" class="dl-cam-fill" id="dl-cam-fill">${esc(TXT.camFill)}</button>
          <div class="dl-speed"><span id="dl-spd-m">0.00</span> m/s · <span id="dl-spd-t">0.00</span> rad/s</div>
        </div>
        <div class="dl-padwrap dl-left">
          <button type="button" class="dl-sidebtn" data-cmd="init">${esc(TXT.stand)}</button>
          <div class="dl-cap">${esc(TXT.move)} <b id="dl-move-v">0.00</b> m/s</div>
          <div class="dl-pad" id="dl-move"><div class="dl-knob"></div></div>
        </div>
        <div class="dl-padwrap dl-right">
          <button type="button" class="dl-sidebtn primary" id="dl-start">${esc(TXT.start)}</button>
          <div class="dl-cap">${esc(TXT.turn)} <b id="dl-turn-v">0.00</b> rad/s</div>
          <div class="dl-pad" id="dl-turn"><div class="dl-knob"></div></div>
        </div>
      </div>
      <div class="dl-sheet" id="dl-sheet" hidden>
        <div class="dl-sheet-head">
          <h3>${esc(TXT.more)}</h3>
          <button type="button" class="dl-sheet-x" id="dl-sheet-x" aria-label="close">×</button>
        </div>
        <div class="dl-sheet-body">
          <h4>${esc(TXT.soundTitle)}</h4>
          <div class="dl-sound">
            <button type="button" class="dl-sound-pick" id="dl-sound-pick" aria-haspopup="listbox">
              <span class="dl-sound-name" id="dl-sound-current">${esc(TXT.soundEmpty)}</span>
              <span class="dl-sound-caret">▾</span>
            </button>
            <button type="button" class="dl-act" id="dl-sound-play">${esc(TXT.soundPlay)}</button>
          </div>
          <div class="dl-sound-list" id="dl-sound-list" role="listbox" hidden></div>
          <div class="dl-sound-actions">
            <label class="dl-act dl-sound-add">${esc(TXT.soundAdd)}<input type="file" id="dl-sound-file" accept=".wav,audio/wav" multiple></label>
            <button type="button" class="dl-act danger" id="dl-sound-del">${esc(TXT.soundDelete)}</button>
          </div>
          <div class="dl-sound-status" id="dl-sound-status"></div>
          <div class="dl-row">
            <button type="button" class="dl-act" data-cmd="stance">${esc(TXT.stance)}</button>
            <button type="button" class="dl-act" data-cmd="stop">${esc(TXT.zero)}</button>
          </div>
          <h4>${esc(TXT.head)}</h4>
          <label class="dl-slider">${esc(TXT.neck)}<input type="range" id="dl-neck" min="-1" max="1" step="0.02" value="0"><output id="dl-neck-v">0.00</output></label>
          <label class="dl-slider">${esc(TXT.headPitch)}<input type="range" id="dl-headPitch" min="-1" max="1" step="0.02" value="0"><output id="dl-headPitch-v">0.00</output></label>
          <label class="dl-slider">${esc(TXT.headYaw)}<input type="range" id="dl-headYaw" min="-1" max="1" step="0.02" value="0"><output id="dl-headYaw-v">0.00</output></label>
          <label class="dl-slider">${esc(TXT.headRoll)}<input type="range" id="dl-headRoll" min="-1" max="1" step="0.02" value="0"><output id="dl-headRoll-v">0.00</output></label>
          <label class="dl-slider">${esc(TXT.mouth)}<input type="range" id="dl-mouth" min="0" max="1" step="0.02" value="0"><output id="dl-mouth-v">0.00</output></label>
          <div class="dl-row">
            <button type="button" class="dl-act" data-cmd="head0">${esc(TXT.headZero)}</button>
          </div>
        </div>
      </div>
      <div class="dl-toast" id="dl-toast" hidden></div>
`;
    document.body.appendChild(root);
    E.root = root;
    applyCamFill();

    E.dot = $('dl-dot');
    E.link = $('dl-link');
    E.bat = $('dl-bat');
    E.temp = $('dl-temp');
    E.movePad = $('dl-move');
    E.turnPad = $('dl-turn');
    E.moveV = $('dl-move-v');
    E.turnV = $('dl-turn-v');
    E.spdM = $('dl-spd-m');
    E.spdT = $('dl-spd-t');
    E.start = $('dl-start');
    E.sheet = $('dl-sheet');
    E.toast = $('dl-toast');
    E.video = $('dl-video');
    E.camMask = $('dl-cam-mask');
    E.fps = $('dl-fps');
    E.cam = document.querySelector('.dl-cam');
    E.neck = $('dl-neck');
    E.headPitch = $('dl-headPitch');
    E.headYaw = $('dl-headYaw');
    E.headRoll = $('dl-headRoll');
    E.mouth = $('dl-mouth');
    E.soundPick = $('dl-sound-pick');
    E.soundCurrent = $('dl-sound-current');
    E.soundList = $('dl-sound-list');
    E.soundPlay = $('dl-sound-play');
    E.soundDelete = $('dl-sound-del');
    E.soundFile = $('dl-sound-file');
    E.soundStatus = $('dl-sound-status');

    /* 摇杆 */
    bindPad(E.movePad, function (dx, dy) {
      S.twist.vx = -dy * MAX_VX;
      S.twist.vy = -dx * MAX_VY;
      pushTwist();
    });
    bindPad(E.turnPad, function (dx) {
      S.twist.vyaw = -dx * MAX_VZ;
      pushTwist();
    });

    /* 顶部 / 退出 / 更多 */
    $('dl-exit').addEventListener('click', close);
    /* 「开始行走」= 原页面 robot.enable on；之前重构 HTML 时把这条监听弄丢了 */
    $('dl-start').addEventListener('click', enableWalk);
    $('dl-more').addEventListener('click', function () {
      E.sheet.hidden = !E.sheet.hidden;
      if (!E.sheet.hidden) {
        sndLoad();
      } else if (E.soundList) {
        E.soundList.hidden = true;
      }
    });
    if (E.sheet) {
      E.sheet.addEventListener('pointerdown', function (ev) {
        if (E.soundList && !E.soundList.hidden &&
            !(ev.target && ev.target.closest &&
              (ev.target.closest('.dl-sound') || ev.target.closest('.dl-sound-list')))) {
          E.soundList.hidden = true;
        }
      }, true);
    }
    if (E.soundPick) {
      E.soundPick.addEventListener('click', function () {
        if (E.soundPick.disabled || !SND.items.length) return;
        E.soundList.hidden = !E.soundList.hidden;
      });
    }
    if (E.soundList) {
      E.soundList.addEventListener('click', function (ev) {
        var b = ev.target.closest ? ev.target.closest('[data-name]') : null;
        if (!b || SND.playing || SND.busy) return;
        SND.selected = b.getAttribute('data-name');
        try { localStorage.setItem(SND.key, SND.selected || ''); } catch (e) {}
        sndRender();
        E.soundList.hidden = true;
      });
    }
    if (E.soundPlay) E.soundPlay.addEventListener('click', sndPlay);
    if (E.soundDelete) E.soundDelete.addEventListener('click', sndRemove);
    if (E.soundFile) {
      E.soundFile.addEventListener('change', function () {
        var fs = this.files;
        this.value = '';
        sndUpload(fs);
      });
    }
    $('dl-sheet-x').addEventListener('click', function () { E.sheet.hidden = true; });
    /* 摄像头手动重连：cam.html 自己会重试，卡住时点一下最快 */
    $('dl-cam-fill').addEventListener('click', function (ev) {
      ev.stopPropagation();
      toggleCamFill();
    });

    $('dl-cam-reload').addEventListener('click', function (ev) {
      ev.stopPropagation();
      if (!S.open) return;
      try {
        var f = document.getElementById('dc-frame');
        if (f && f.contentWindow && f.contentWindow.duckCamRestart) f.contentWindow.duckCamRestart();
      } catch (e) {}
      stopCamera();
      camMask(TXT.reload + '…');
      camPollTimer = setTimeout(attachCamera, 1500);
      toast(TXT.reload + '…');
    });
    /* 点空白区（摇杆/摄像头）收起「更多」，不用非得点 × */
    document.querySelector('.dl-main').addEventListener('pointerdown', function () {
      if (E.sheet && !E.sheet.hidden) E.sheet.hidden = true;
    }, true);

    /* 动作按钮（事件委托） */
    root.addEventListener('click', function (ev) {
      var btn = ev.target.closest ? ev.target.closest('[data-cmd],[data-skill],[data-quack]') : null;
      if (!btn) return;
      var skillName = btn.getAttribute('data-skill');
      if (skillName && btn.getAttribute('data-hold')) return; /* 按住类单独处理 */
      if (skillName) { skill(skillName, btn.textContent.trim()); return; }
      var cmd = btn.getAttribute('data-cmd');
      if (cmd === 'init') { vibrate(12); run('robot.init', {}, TXT.stand); }
      else if (cmd === 'stop') zeroSpeed();
      else if (cmd === 'stance') holdStance();
      else if (cmd === 'relax') relax();
      else if (btn.hasAttribute('data-quack')) quack(btn.getAttribute('data-quack'));
      else if (cmd === 'head0') resetHead();
    });

    /* 按住「翻滚」连发，和原控制页一致 */
    var holdTimer = 0;
    function stopHold() {
      clearTimeout(holdTimer);
      holdTimer = 0;
    }
    root.querySelectorAll('[data-hold]').forEach(function (btn) {
      btn.addEventListener('pointerdown', function (ev) {
        ev.preventDefault();
        if (holdTimer) return;
        var fire = function () {
          skill(btn.getAttribute('data-skill'), btn.textContent.trim());
          holdTimer = setTimeout(fire, 400);
        };
        fire();
      });
      btn.addEventListener('pointerup', stopHold);
      btn.addEventListener('pointercancel', stopHold);
      btn.addEventListener('pointerleave', stopHold);
    });

    /* 头部滑条 */
    [E.neck, E.headPitch, E.headYaw, E.headRoll].forEach(function (el) {
      el.addEventListener('input', function () { sendHead(false); });
      el.addEventListener('change', function () { sendHead(true); });
    });
    E.mouth.addEventListener('input', sendMouth);

    /* 键盘：和原页面一致（WASD 移动、QE 转向、空格归零），并挡住页面自己的监听 */
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('resize', layout);
    window.addEventListener('orientationchange', function () { setTimeout(layout, 300); });
    try {
      if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', layout);
        window.visualViewport.addEventListener('scroll', layout);
      }
    } catch (e) {}
    document.addEventListener('fullscreenchange', layout);

    /* 调试/排错用 */
    window.duckLand = {
      open: open,
      close: close,
      state: S,
      version: version
    };
  }

  /* ---------------- 键盘 ---------------- */
  var KEYS = { w: 0, a: 0, s: 0, d: 0, q: 0, e: 0 };
  function applyKeys() {
    var vx = (KEYS.w ? 1 : 0) - (KEYS.s ? 1 : 0);
    var vy = (KEYS.d ? 1 : 0) - (KEYS.a ? 1 : 0);
    var vz = (KEYS.q ? 1 : 0) - (KEYS.e ? 1 : 0);
    S.twist.vx = -vx * MAX_VX;
    S.twist.vy = -vy * MAX_VY;
    S.twist.vyaw = vz * MAX_VZ;
    if (vx || vy) placeKnob(E.movePad, -vy, -vx);
    else placeKnob(E.movePad, 0, 0);
    if (vz) placeKnob(E.turnPad, -vz, 0);
    else placeKnob(E.turnPad, 0, 0);
    pushTwist();
  }

  function onKeyDown(ev) {
    if (!S.open) return;
    var tag = (ev.target && ev.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopImmediatePropagation();
      close();
      return;
    }
    var k = String(ev.key || '').toLowerCase();
    if (k === ' ' || KEYS[k] !== undefined) {
      ev.preventDefault();
      ev.stopImmediatePropagation();
      if (k === ' ') { zeroSpeed(); return; }
      KEYS[k] = 1;
      applyKeys();
    }
  }

  function onKeyUp(ev) {
    if (!S.open) return;
    var k = String(ev.key || '').toLowerCase();
    if (KEYS[k] !== undefined) {
      ev.preventDefault();
      ev.stopImmediatePropagation();
      KEYS[k] = 0;
      applyKeys();
    }
  }

  /* ---------------- 打开 / 关闭 ---------------- */
  function open() {
    if (S.open) return;
    build();
    S.open = true;

    /* 用页面上的头部滑条值初始化，避免一进来把头部拉回 0 */
    var map = { neck: 'neck', headPitch: 'head-pitch', headYaw: 'head-yaw', headRoll: 'head-roll', mouth: 'mouth' };
    Object.keys(map).forEach(function (k) {
      var src = document.getElementById(map[k]);
      if (src && E[k]) E[k].value = src.value;
    });
    updateHeadOut();

    E.root.hidden = false;
    E.enter.hidden = true;
    document.body.classList.add('dl-open');
    E.sheet.hidden = true;

    /* 摄像头：直接「借」页面里已经连上的那一路（移动 DOM 不会丢流），
       不另开 WebRTC 会话——iPhone 上另开会抢不到 mediad 会话，黑屏。 */
    stopCamera();
    fitCamVideo();
    attachCamera();

    setLink('warn', TXT.connecting);
    pollBattery();
    clearInterval(S.batteryTimer);
    S.batteryTimer = setInterval(pollBattery, 1000);

    connect();
    layout();
    goFullscreen();
    maybeFullscreenTip();
    vibrate(14);
  }

  function close() {
    if (!S.open) return;
    S.open = false;

    stopMotion(true);
    stopSend();
    clearTimeout(S.camTimer);
    clearInterval(S.batteryTimer);
    S.batteryTimer = 0;
    disconnect();
    leaveFullscreen();

    stopCamera();
    E.root.hidden = true;
    if (E.enter) E.enter.hidden = false;
    document.body.classList.remove('dl-open');
    if (E.sheet) E.sheet.hidden = true;
    KEYS = { w: 0, a: 0, s: 0, d: 0, q: 0, e: 0 };
  }

  /* ---------------- 启动 ---------------- */
  function boot() {
    build();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  /* 页面切走时松手，避免一直发速度 */
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && S.open) stopMotion();
  });
  window.addEventListener('pagehide', function () {
    if (S.open) stopMotion(true);
  });

  /* 横屏页打开时禁止缩放：iOS 的 gesture* + 双指 touchmove；Android 主要靠
     viewport 的 user-scalable=no（install.sh 会注入）。允许「更多」面板里滚动。 */
  function blockZoom(ev) {
    if (!S.open) return;
    if (ev.target && ev.target.closest && ev.target.closest('.dl-sheet')) return;
    ev.preventDefault();
  }
  document.addEventListener('gesturestart', blockZoom, { passive: false });
  document.addEventListener('gesturechange', blockZoom, { passive: false });
  document.addEventListener('gestureend', blockZoom, { passive: false });
  document.addEventListener('touchmove', function (ev) {
    if (!S.open) return;
    if (ev.touches && ev.touches.length > 1) {
      if (!(ev.target && ev.target.closest && ev.target.closest('.dl-sheet'))) ev.preventDefault();
    }
  }, { passive: false });
})();
