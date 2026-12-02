/* OpenMicroDuck 8090 —— 行人跟随（v4：NPU 检测 + ByteTrack + PID）
 *
 * 页面只做三件事：
 *   1. 4Hz 从 30fps 原画抓 640×360 JPEG，POST /api/follow/frame；
 *   2. 把服务端返回的人框画出来（灰框=候选，绿框=当前目标），点一下换目标；
 *   3. 显示状态、停止。
 *
 * 检测（YOLOv8 RKNN）和 ByteTrack、PID 都在板子上：duck-detectd(:6099) + duck-followd(:6098)。
 * 摄像头画面相对原始帧旋转 180°，所以框坐标要翻转一次再画。
 */
(function () {
  'use strict';
  if (window.__duckFollowCard) return;
  window.__duckFollowCard = true;

  var STYLE_ID = 'duck-follow-style';
  var CARD_ID = 'duck-follow-card';
  var API = '/api/follow';
  var FLIP = true;
  var SEND_MS = 250;      /* 4Hz 上传 */
  var FRAME_W = 640, FRAME_H = 360;

  function isEn() {
    try { return (document.documentElement.lang || '').toLowerCase().indexOf('en') === 0; } catch (e) { return false; }
  }

  var T = {
    title: function () { return isEn() ? 'Person following (NPU)' : '行人跟随（NPU）'; },
    start: function () { return isEn() ? 'Start' : '开始跟随'; },
    stop: function () { return isEn() ? 'Stop' : '停止跟随'; },
    pick: function () { return isEn() ? 'Tap the person to follow' : '点一下要跟随的人'; },
    waiting: function () { return isEn() ? 'Looking for people…' : '正在找人…'; },
    following: function () { return isEn() ? 'Following' : '● 跟随中'; },
    blocked: function (d) { return (isEn() ? 'Obstacle ' : '■ 障碍 ') + (d == null ? '--' : d.toFixed(2) + ' m') + (isEn() ? '' : '，已停'); },
    lost: function () { return isEn() ? 'Target lost — stopped' : '✕ 目标丢了，已停'; },
    idle: function () { return isEn() ? 'Off' : '未开启'; },
    hint: function () {
      return isEn()
        ? 'YOLOv8 runs on the NPU (≈60 ms/frame, 4 Hz). Tap a person to follow; the box size sets the distance.'
        : '检测在 NPU 上跑（YOLOv8，约 60ms/帧，4Hz）。点一下要跟的人；距离取「你点选时的距离」，用距离 −/+ 调（0.6× 更近 ~ 1.6× 更远）。点绿框可改名。';
    }
  };

  function addStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent =
      '#duck-follow-card{margin-top:1rem;max-width:calc(100vw - 32px);box-sizing:border-box}' +
      '#duck-follow-card .df-row{display:flex;gap:18px;align-items:center;flex-wrap:wrap}' +
      '#duck-follow-card .df-state{font-weight:600}' +
      '#duck-follow-card .df-state.on{color:#2f855a}' +
      '#duck-follow-card .df-state.warn{color:#b7791f}' +
      '#duck-follow-card .df-state.err{color:#c53030}' +
      '#duck-follow-card .df-toggle{margin-left:auto;border:0;color:#fff;border-radius:6px;' +
      'padding:8px 18px;font:inherit;cursor:pointer;background:#2b6cb0}' +
      '#duck-follow-card .df-toggle.on{background:#c53030}' +
      '#duck-follow-card .df-toggle[disabled]{opacity:.45;cursor:default}' +
      '#duck-follow-card .df-nudge{width:28px;height:28px;border:1px solid #cbd5e0;border-radius:6px;' +
      'background:#fff;color:#2b6cb0;font:600 18px/1 system-ui;cursor:pointer;padding:0}' +
      '#duck-follow-card .df-nudge:hover{background:#ebf4ff}' +
      '#duck-follow-card input.df-dist{-webkit-appearance:none;appearance:none;width:150px;height:6px;' +
      'box-sizing:border-box;padding:0 8px;background-clip:content-box;' +
      'border-radius:3px;outline:none;cursor:pointer;background:linear-gradient(to right,#2b6cb0 var(--p,40%),#cbd5e0 var(--p,40%))}' +
      '#duck-follow-card input.df-dist::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;' +
      'width:16px;height:16px;border-radius:50%;background:#2b6cb0;border:2px solid #fff;box-shadow:0 0 0 1px #2b6cb0}' +
      '#duck-follow-card input.df-dist::-moz-range-thumb{width:16px;height:16px;border-radius:50%;background:#2b6cb0;' +
      'border:2px solid #fff;box-shadow:0 0 0 1px #2b6cb0}' +
      '.df-ov{position:absolute;inset:0;z-index:7;pointer-events:none}' +
      '.df-ov.active{pointer-events:auto;cursor:crosshair}' +
      '.df-b{border:2px solid rgba(160,160,160,.85);position:absolute;pointer-events:none}' +
      '.df-b.sel{border-color:#2f855a;box-shadow:0 0 0 1px rgba(0,0,0,.3)}' +
      '.df-b span{position:absolute;left:-2px;top:-20px;font-size:12px;line-height:18px;padding:0 5px;' +
      'background:#2f855a;color:#fff;border-radius:3px;white-space:nowrap;pointer-events:auto;cursor:pointer}' +
      '.df-b:not(.sel) span{background:#4a5568}' +
      '.df-tip{position:absolute;left:50%;top:12px;transform:translateX(-50%);background:rgba(0,0,0,.6);' +
      'color:#fff;padding:4px 10px;border-radius:6px;font-size:13px;pointer-events:none}';
    (document.head || document.documentElement).appendChild(st);
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  /* ---------------- 覆盖层：画框 ---------------- */

  var OV = { wrap: null, ov: null, boxes: {}, tip: null };

  function ensureOverlay() {
    var wrap = document.querySelector('#duck-camera .dc-wrap');
    if (!wrap) return null;
    if (OV.wrap === wrap && OV.ov && wrap.contains(OV.ov)) return OV;
    OV.wrap = wrap;
    OV.ov = el('div', 'df-ov');
    OV.tip = el('div', 'df-tip', '');
    OV.tip.style.display = 'none';
    OV.ov.appendChild(OV.tip);
    wrap.appendChild(OV.ov);
    OV.ov.addEventListener('click', function (ev) {
      if (!FR.on) return;
      var r = OV.wrap.getBoundingClientRect();
      var px = (ev.clientX - r.left) / r.width;
      var py = (ev.clientY - r.top) / r.height;
      if (FLIP) { px = 1 - px; py = 1 - py; }
      pickAt(px, py);
    });
    return OV;
  }

  function setTip(text) {
    var o = ensureOverlay();
    if (!o) return;
    if (!text) { o.tip.style.display = 'none'; return; }
    o.tip.textContent = text;
    o.tip.style.display = 'block';
  }

  function clearBoxes() {
    var o = ensureOverlay();
    if (!o) return;
    Object.keys(o.boxes).forEach(function (k) {
      var e = o.boxes[k];
      if (e && e.parentNode) e.parentNode.removeChild(e);
    });
    o.boxes = {};
  }

  function drawBoxes(boxes, pickId) {
    var o = ensureOverlay();
    if (!o) return;
    var seen = {};
    (boxes || []).forEach(function (b) {
      var id = b[0], x0 = b[1], y0 = b[2], x1 = b[3], y1 = b[4], score = b[5];
      seen[id] = true;
      if (FLIP) { var t = 1 - x1; x1 = 1 - x0; x0 = t; t = 1 - y1; y1 = 1 - y0; y0 = t; }
      var e = o.boxes[id];
      if (!e) {
        e = el('div', 'df-b');
        var lab = el('span', null, '');
        lab.addEventListener('click', function (ev) {
          ev.stopPropagation();
          var nm = prompt(isEn() ? 'Name this person' : '给这个人起个名字', lab.textContent || ('#' + id));
          if (nm === null) return;
          nm = String(nm).trim().slice(0, 16);
          lab.textContent = nm || ('#' + id);
          fetch(API + '/name', { method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: nm }) }).catch(function () {});
        });
        e.appendChild(lab);
        o.ov.appendChild(e);
        o.boxes[id] = e;
      }
      e.className = 'df-b' + (id === pickId ? ' sel' : '');
      e.style.left = (x0 * 100).toFixed(1) + '%';
      e.style.top = (y0 * 100).toFixed(1) + '%';
      e.style.width = Math.max(1, (x1 - x0) * 100).toFixed(1) + '%';
      e.style.height = Math.max(1, (y1 - y0) * 100).toFixed(1) + '%';
      var lab2 = e.firstChild;
      if (lab2) lab2.textContent = (id === pickId ? '● ' : '') + '#' + id + ' ' + Math.round((score || 0) * 100) + '%';
    });
    Object.keys(o.boxes).forEach(function (k) {
      if (!seen[k]) { o.boxes[k].remove(); delete o.boxes[k]; }
    });
  }

  /* ---------------- 抓帧上传 ---------------- */

  var FR = { on: false, timer: 0, canvas: null, ctx: null, started: false, lastPick: null, waitingSince: 0 };

  function getVideo() {
    try {
      var fr = document.getElementById('dc-frame');
      var doc = fr && fr.contentDocument;
      var v = doc && doc.getElementById('v');
      return v && v.readyState >= 2 ? v : null;
    } catch (e) { return null; }
  }

  function grabJpeg() {
    var v = getVideo();
    if (!v) return null;
    if (!FR.canvas) {
      FR.canvas = document.createElement('canvas');
      FR.canvas.width = FRAME_W; FR.canvas.height = FRAME_H;
      FR.ctx = FR.canvas.getContext('2d');
    }
    FR.ctx.drawImage(v, 0, 0, FRAME_W, FRAME_H);
    return FR.canvas.toDataURL('image/jpeg', 0.6).split(',')[1];
  }

  function b64ToBytes(b64) {
    var bin = atob(b64), n = bin.length, u8 = new Uint8Array(n);
    for (var i = 0; i < n; i++) u8[i] = bin.charCodeAt(i);
    return u8;
  }

  function tick() {
    if (!FR.on) return;
    var b64 = grabJpeg();
    if (!b64) return;
    fetch(API + '/frame', { method: 'POST', body: b64ToBytes(b64) })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (!FR.on || !d || d.ok !== true) return;
        drawBoxes(d.boxes, d.pick);
        if (!FR.started) {
          if (d.boxes && d.boxes.length) {
            startFollow(d.pick, d.boxes);
          } else if (Date.now() - FR.waitingSince > 8000) {
            stateText('warn', isEn() ? 'No person found' : '没找到人，换个角度试试');
          }
        }
      })
      .catch(function () {});
  }

  function startFollow(pickId, boxes) {
    var box = (boxes || []).filter(function (b) { return b[0] === pickId; })[0];
    FR.started = true;
    var ref = box ? (box[3] - box[1]) : 0.2;
    fetch(API + '/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target_m: 1.0, ref_w: ref, dist_scale: (card && card._distScale) || 1.0 })
    }).catch(function () {});
    stateText('on', T.following());
    var card = document.getElementById(CARD_ID);
    if (card) { card._btn.textContent = T.stop(); card._btn.className = 'df-toggle on'; }
  }

  function pickAt(px, py) {
    var best = null, bd = 1e9;
    var o = ensureOverlay();
    if (!o) return;
    (FR.lastBoxes || []).forEach(function (b) {
      var x0 = b[1], y0 = b[2], x1 = b[3], y1 = b[4];
      if (px >= x0 && px <= x1 && py >= y0 && py <= y1) { best = b[0]; bd = 0; return; }
      var cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      var d = (cx - px) * (cx - px) + (cy - py) * (cy - py);
      if (d < bd) { bd = d; best = b[0]; }
    });
    if (best == null) return;
    fetch(API + '/pick', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: best }) }).catch(function () {});
    var box = (FR.lastBoxes || []).filter(function (b) { return b[0] === best; })[0];
    fetch(API + '/start', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target_m: 1.0, ref_w: box ? (box[3] - box[1]) : 0.2, dist_scale: (card && card._distScale) || 1.0 })
    }).catch(function () {});
    FR.started = true;
    stateText('on', T.following());
  }

  /* ---------------- 卡片 ---------------- */

  function makeCard() {
    var card = el('section', 'dc-sec');
    card.id = CARD_ID;
    var row = el('div', 'df-row');
    var labDist = el('label');
    labDist.appendChild(document.createTextNode(isEn() ? 'Distance ' : '距离 '));
    var minus = el('button', 'df-nudge', '−');
    minus.type = 'button';
    var dv = el('b', null, '1.0×');
    dv.style.minWidth = '52px';
    dv.style.textAlign = 'center';
    var plus = el('button', 'df-nudge', '+');
    plus.type = 'button';
    var scale = 1.0;
    function setScale(v) {
      scale = Math.max(0.6, Math.min(1.6, Math.round(v * 10) / 10));
      dv.textContent = scale.toFixed(1) + '×';
      card._distScale = scale;
      fetch(API + '/tune', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dist_scale: scale }) }).catch(function () {});
    }
    minus.addEventListener('click', function () { setScale(scale - 0.1); });
    plus.addEventListener('click', function () { setScale(scale + 0.1); });
    labDist.appendChild(minus);
    labDist.appendChild(dv);
    labDist.appendChild(plus);
    row.appendChild(labDist);

    var state = el('span', 'df-state', T.idle());
    var btn = el('button', 'df-toggle', T.start());
    btn.type = 'button';
    btn.addEventListener('click', function () {
      if (FR.on) stopAll();
      else beginFollow();
    });
    row.appendChild(state);
    row.appendChild(btn);
    card.appendChild(el('h2', null, T.title()));
    card.appendChild(row);
    card.appendChild(el('p', 'hint', T.hint()));
    card._state = state;
    card._btn = btn;
    card._distScale = 1.0;
    return card;
  }

  function beginFollow() {
    if (!getVideo()) { stateText('err', isEn() ? 'Camera not ready' : '摄像头还没准备好'); return; }
    FR.on = true;
    FR.started = false;
    FR.waitingSince = Date.now();
    ensureOverlay().ov.classList.add('active');
    setTip(T.waiting());
    stateText('warn', T.waiting());
    var card = document.getElementById(CARD_ID);
    if (card) { card._btn.textContent = T.stop(); card._btn.className = 'df-toggle on'; }
    clearInterval(FR.timer);
    FR.timer = setInterval(tick, SEND_MS);
    tick();
  }

  function stopAll() {
    FR.on = false;
    FR.started = false;
    clearInterval(FR.timer);
    FR.timer = 0;
    var o = ensureOverlay();
    if (o) o.ov.classList.remove('active');
    setTip(null);
    clearBoxes();
    fetch(API + '/stop', { method: 'POST' }).catch(function () {});
    stateText('', T.idle());
    var card = document.getElementById(CARD_ID);
    if (card) { card._btn.textContent = T.start(); card._btn.className = 'df-toggle'; }
  }

  function stateText(kind, text) {
    var card = document.getElementById(CARD_ID);
    if (!card) return;
    card._state.textContent = text;
    card._state.className = 'df-state' + (kind ? ' ' + kind : '');
  }

  /* 服务端状态：障碍/丢失 时提示 */
  function poll() {
    var card = document.getElementById(CARD_ID);
    if (!card) return;
    var cam = document.getElementById('duck-camera');
    if (cam && cam.parentNode && cam.nextElementSibling !== card) {
      cam.parentNode.insertBefore(card, cam.nextSibling);
    }
    ensureOverlay();
    if (!FR.on) return;
    fetch(API + '/status', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (s) {
        if (!s || s.ok !== true || !FR.on) return;
        if (s.boxes && s.boxes.length) FR.lastBoxes = s.boxes;
        if (s.state === 'blocked') stateText('warn', T.blocked(s.obstacle_m));
        else if (s.state === 'lost') { stateText('err', T.lost()); setTip(T.lost()); }
        else if (s.state === 'following') { stateText('on', T.following()); setTip(null); }
      })
      .catch(function () {});
  }

  function mount() {
    if (document.getElementById(CARD_ID)) return true;
    var cam = document.getElementById('duck-camera');
    if (!cam || !cam.parentNode) return false;
    addStyle();
    var card = makeCard();
    cam.parentNode.insertBefore(card, cam.nextSibling);
    ensureOverlay();
    setInterval(poll, 500);
    return true;
  }

  function boot() {
    if (mount()) return;
    var n = 0;
    var t = setInterval(function () { if (mount() || ++n > 40) clearInterval(t); }, 250);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  window.__duckFollow = {
    start: function () { beginFollow(); },
    stop: function () { stopAll(); },
    status: function () { return fetch(API + '/status', { cache: 'no-store' }).then(function (r) { return r.json(); }); }
  };
})();
