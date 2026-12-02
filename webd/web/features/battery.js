/* OpenMicroDuck 8090 控制台 —— 右上角电池 + 主控温度卡片
 *
 * 数据来自本机 duck-battery 服务（127.0.0.1:8094），经 nginx 的 /api/battery
 * 暴露。服务把 robotd 的 15 颗舵机平均电压做时间域滤波 + 轻松段 + 2S OCV
 * 查表，卡片只负责显示，不在浏览器里重复算；主控温度也由同一个服务读
 * /sys/class/thermal（和 7风扇 的 fan_temp.sh 同一个传感器）。
 *
 * 行为：
 *   - 四个页面（控制 / 标定 / 舵机 / 日志）共用 header，卡片插在 header 里；
 *     桌面端和「已连接」一起放进 .db-status-group，排在 header 最后；
 *     手机端 header 改成两行 grid，group 放第一行右侧，和 OpenMicroDuck 对齐；
 *     两种都不悬浮，页面往下滚跟着 header 一起滚走。
 *   - 卡片正面只有「电池图标 + 电量」（例如 `2%`），不再显示小字；电压、主控温度、
 *     估算依据都在点开后的详情里（详情开着时每秒跟着刷新）。只有异常/过期才在
 *     小字位置提示：读不到电压 / robotd 未连接 / 数据过期。
 *   - 卡片**不设 title 悬停提示**：数据每秒刷新，原生 tooltip 会跟着闪；要看就点开。
 *     `aria-label` 仍然每秒更新，只给读屏软件用，不显示。
 *   - 控制页「姿态与状态」里原来的「电池」小卡会被隐藏（不是删除 DOM，
 *     这样 app.js 继续更新 #battery 也不会报错）。
 *   - 点卡片展开详情：估算电压、原始总线电压、主控温度、负载状态、依据、样本数。
 *   - 中英文跟随 window.__duckLang / localStorage.duckLang / <html lang>。
 *
 * 安装：install.sh 把本文件放到 /var/www/duck/battery.js，并让 nginx 在
 *       <main> 前注入 <script src=/battery.js>。
 */
(function () {
  'use strict';

  if (window.__duckBatteryLoaded) return;
  window.__duckBatteryLoaded = true;

  var POLL_MS = 1000;
  var CACHE_KEY = 'duckBatteryLastV1';
  var CACHE_TTL = 5 * 60 * 1000;

  function detectLang() {
    if (window.__duckLang === 'en' || window.__duckLang === 'zh') return window.__duckLang;
    try {
      var saved = localStorage.getItem('duckLang');
      if (saved === 'en' || saved === 'zh') return saved;
    } catch (e) {}
    var docLang = (document.documentElement.getAttribute('lang') || '').toLowerCase();
    if (docLang.indexOf('en') === 0) return 'en';
    if (docLang.indexOf('zh') === 0) return 'zh';
    return /^zh/i.test(navigator.language || '') ? 'zh' : 'en';
  }

  var LANG = detectLang();
  var EN = LANG === 'en';

  function tr(zh, en) {
    return EN ? en : zh;
  }

  var TXT = {
    aria: ['电池', 'Battery'],
    loading: ['读取中…', 'Reading…'],
    percent: ['%', '%'],
    volts: ['V', 'V'],
    estimating: ['估算中', 'estimating'],
    stale: ['数据过期', 'stale'],
    no_data: ['读不到电压', 'no voltage'],
    offline: ['robotd 未连接', 'robotd offline'],
    service_off: ['电池服务未启动', 'battery service is not running'],
    mode_calm: ['静置', 'rest'],
    mode_light: ['轻载', 'light'],
    mode_rest: ['卸力', 'limp'],
    mode_heavy: ['带载', 'load'],
    mode_unknown: ['未知', 'unknown'],
    title: ['电池估算', 'Battery estimate'],
    row_percent: ['估算电量', 'Estimated charge'],
    row_volts: ['估算电压', 'Estimated voltage'],
    row_raw: ['原始总线', 'Raw bus voltage'],
    row_soc_temp: ['主控温度', 'SoC temperature'],
    soc_temp: ['主控温度', 'SoC temperature'],
    row_load: ['负载状态', 'Load'],
    row_basis: ['估算依据', 'Basis'],
    row_samples: ['最近 60 秒样本', 'Samples in last 60 s'],
    row_cal: ['校准偏移', 'Calibration offset'],
    row_age: ['数据年龄', 'Data age'],
    basis_calm: ['静置/轻载中位 (5 分钟内)', 'calm median (last 5 min)'],
    basis_load: ['运动中，30 秒中位', 'moving; 30 s median'],
    basis_warm: ['起步中 (等 20 秒)', 'warming up (20 s)'],
    basis_none: ['还没有有效电压', 'no valid voltage yet'],
    note: [
      '这是电压式估算，不是库仑计。旧页面用 6.6–8.2 V 直线，7.4 V 会显示 50%；本卡片按 2S 开路电压表，同样电压约 26–30%，更保守，也更能挡住走路时的带载压降。误差约 ±15%。',
      'This is a voltage-based estimate, not a coulomb counter. The old 6.6–8.2 V straight line shows 50% at 7.4 V; this card uses a 2S open-circuit table (about 26–30% at the same voltage), which is more conservative and rejects most load droop. Expect about ±15% error.'
    ],
    moved: [
      '电池电量和电压已移到页面右上角。',
      'Battery charge and voltage moved to the top-right corner.'
    ]
  };

  function T(key) {
    var pair = TXT[key] || [key, key];
    return pair[EN ? 1 : 0];
  }

  function fmtV(v) {
    return (typeof v === 'number' && isFinite(v)) ? v.toFixed(2) + ' ' + T('volts') : '—';
  }

  /* 切换页面时先用同一个标签页里上一次的读数画出来，避免先看到一个 0% 的
     空电池、再跳到当前电量。缓存 5 分钟，随后 refresh() 会马上用新数据覆盖。 */
  function readCache() {
    try {
      var raw = window.sessionStorage.getItem(CACHE_KEY);
      if (!raw) return null;
      var obj = JSON.parse(raw);
      if (!obj || !obj.t || !obj.data) return null;
      if (Date.now() - obj.t > CACHE_TTL) return null;
      var d = obj.data;
      if (typeof d.percent !== 'number' || d.connected === false) return null;
      return d;
    } catch (e) {
      return null;
    }
  }

  function writeCache(data) {
    try {
      if (!data || typeof data.percent !== 'number' || data.connected === false) return;
      window.sessionStorage.setItem(CACHE_KEY, JSON.stringify({ t: Date.now(), data: data }));
    } catch (e) {}
  }

  function installStyle() {
    if (document.getElementById('duck-battery-style')) return;
    var css = '' +
      '.db-status-group{order:99;display:inline-flex;align-items:center;gap:.35rem;flex:0 0 auto}' +
      '.db-card{order:99;display:inline-flex;align-items:center;gap:.42rem;min-height:32px;' +
      'padding:.16rem .58rem;font:inherit;text-align:left;white-space:nowrap;' +
      'color:var(--ink,#142033);background:var(--card,#f7fbff);' +
      'border:1px solid var(--line,rgba(20,32,51,.14));border-radius:99px;' +
      'box-shadow:var(--shadow);cursor:pointer;transition:border-color .2s,background .2s}' +
      '.db-card:hover{background:color-mix(in srgb,var(--accent,#1b6cb5) 7%,var(--card,#f7fbff))}' +
      '.db-card:focus-visible{outline:2px solid var(--accent,#1b6cb5);outline-offset:3px}' +
      '.db-ico{position:relative;flex:none;width:23px;height:12px;border:2px solid currentColor;' +
      'border-radius:3px;opacity:.9;color:var(--ok,#1f7a4d)}' +
      '.db-ico::after{content:"";position:absolute;right:-4px;top:2px;width:2px;height:6px;' +
      'background:currentColor;border-radius:0 1px 1px 0}' +
      '.db-ico i{position:absolute;left:1px;top:1px;bottom:1px;width:var(--fill,0%);' +
      'background:currentColor;border-radius:1px}' +
      '.db-txt{display:flex;align-items:baseline;gap:.3rem;min-width:0;line-height:1.2}' +
      '.db-pct{font-size:13px;font-weight:700;font-variant-numeric:tabular-nums;letter-spacing:.01em}' +
      '.db-sub{font-size:12px;color:var(--muted,#5a6d82);white-space:nowrap;' +
      'font-variant-numeric:tabular-nums}' +
      '.db-sub:empty{display:none}' +
      '.db-card.warn .db-ico{color:#b7791f}' +
      '.db-card.warn .db-pct{color:#b7791f}' +
      '.db-card.bad .db-ico{color:var(--danger,#b42318)}' +
      '.db-card.bad .db-pct{color:var(--danger,#b42318)}' +
      '.db-card.stale .db-ico{opacity:.45}' +
      '.db-card.stale .db-pct,.db-card.stale .db-sub{color:var(--muted,#5a6d82)}' +
      '@media(prefers-color-scheme:dark){.db-card.warn .db-ico,.db-card.warn .db-pct{color:#f0b35a}}' +
      '.db-card.off .db-ico{color:var(--muted,#5a6d82)}' +
      '.db-card.off .db-pct,.db-card.off .db-sub{color:var(--muted,#5a6d82)}' +
      '.db-card.busy .db-ico i{opacity:.45}' +
      '.db-card.busy .db-ico{color:var(--muted,#5a6d82)}' +
      '.db-card.busy .db-pct{font-size:12px;font-weight:600;color:var(--muted,#5a6d82)}' +
      '#duck-battery-pop{position:fixed;z-index:90;width:min(360px,calc(100vw - 24px));' +
      'padding:.8rem .9rem;background:var(--card,#f7fbff);color:var(--ink,#142033);' +
      'border:1px solid var(--line,rgba(20,32,51,.14));border-radius:12px;' +
      'box-shadow:0 12px 36px color-mix(in srgb,var(--ink,#142033) 22%,transparent);font-size:13px}' +
      '#duck-battery-pop h3{margin:0 0 .45rem;font-size:14px}' +
      '#duck-battery-pop dl{display:grid;grid-template-columns:auto 1fr;gap:.2rem .7rem;margin:0}' +
      '#duck-battery-pop dt{color:var(--muted,#5a6d82);white-space:nowrap}' +'#duck-battery-pop dd{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
      '#duck-battery-pop dd{margin:0;text-align:right;font-variant-numeric:tabular-nums}' +
      '#duck-battery-pop .db-note{margin:.6rem 0 0;color:var(--muted,#5a6d82);font-size:12px;line-height:1.55}' +
      '@media(max-width:760px){' +
      'main{min-width:0}main>*{min-width:0}' +
      'header{width:100%;min-width:0;display:grid;grid-template-columns:minmax(0,1fr) auto;' +
      'grid-template-areas:"title status" "nav nav";gap:.7rem .6rem;align-items:center}' +
      'header.db-wide-status{grid-template-areas:"title title" "status status" "nav nav"}' +
      'header.db-wide-status .db-status-group{justify-self:end;align-self:center}' +
      'header>div:first-child{grid-area:title;min-width:0}' +
      'header nav{grid-area:nav;flex-wrap:wrap}' +
      'header>.grow{display:none}' +
      'header h1{font-size:1.05rem}' +
      '.db-status-group{position:static;grid-area:status;justify-self:end;align-self:end;order:0;gap:.3rem}' +
      '.db-card{min-height:30px;padding:.14rem .5rem}' +
      '.db-pct{font-size:12px}.db-sub{font-size:11px}' +
      '#duck-battery-pop{left:12px;right:12px;width:auto;top:auto;bottom:12px}' +
      '}';
    var style = document.createElement('style');
    style.id = 'duck-battery-style';
    style.textContent = css;
    (document.head || document.documentElement).appendChild(style);

    var css2 = '' +
      '#duck-battery-pop .db-h{margin:.85rem 0 .45rem;padding-top:.6rem;font-size:13px;' +
      'color:var(--muted,#5a6d82);font-weight:600;border-top:1px solid rgba(120,140,160,.18)}' +
      '#duck-battery-pop .db-bars{display:grid;gap:.5rem;margin:0 0 .55rem}' +
      '#duck-battery-pop .db-bar-row{display:grid;grid-template-columns:auto 1fr auto;gap:.5rem;' +
      'align-items:center;font-size:12px}' +
      '#duck-battery-pop .db-bar-row span:last-child{font-variant-numeric:tabular-nums;' +
      'color:var(--muted,#5a6d82)}' +
      '#duck-battery-pop .db-bar{position:relative;height:6px;border-radius:999px;' +
      'background:rgba(120,140,160,.18);overflow:hidden}' +
      '#duck-battery-pop .db-bar i{position:absolute;left:0;top:0;bottom:0;border-radius:999px;' +
      'background:var(--accent,#1b6cb5);transition:width .3s ease}' +
      '#duck-battery-pop .db-bar i.hot{background:#e5533d}' +
      '#duck-battery-pop .db-bar i.warm{background:#d9a83c}' +
      /* db-pop-scroll：内容多了要能滚，且不超出屏幕 */
      '#duck-battery-pop{overflow-y:auto;overscroll-behavior:contain;' +
      '-webkit-overflow-scrolling:touch;scrollbar-width:thin}' +
      '#duck-battery-pop::-webkit-scrollbar{width:8px}' +
      '#duck-battery-pop::-webkit-scrollbar-thumb{background:rgba(120,140,160,.45);' +
      'border-radius:999px}' +
      '#duck-battery-pop::-webkit-scrollbar-track{background:transparent}' +
      '@media(max-width:760px){#duck-battery-pop{max-height:calc(100vh - 88px)}}';
    var style2 = document.createElement('style');
    style2.textContent = css2;
    (document.head || document.documentElement).appendChild(style2);
  }

  var el = {};
  var state = {
    data: null,
    errors: 0,
    lastOk: 0,
    timer: null,
    popOpen: false
  };

  function build() {
    installStyle();

    var header = document.querySelector('header');

    var card = document.createElement('button');
    card.type = 'button';
    card.id = 'duck-battery';
    card.className = 'db-card busy';
    card.setAttribute('aria-haspopup', 'dialog');
    card.setAttribute('aria-expanded', 'false');

    var ico = document.createElement('span');
    ico.className = 'db-ico';
    ico.setAttribute('aria-hidden', 'true');
    var fill = document.createElement('i');
    ico.appendChild(fill);

    var txt = document.createElement('span');
    txt.className = 'db-txt';
    var pct = document.createElement('span');
    pct.className = 'db-pct';
    pct.textContent = '—';
    var sub = document.createElement('span');
    sub.className = 'db-sub';
    sub.textContent = T('loading');
    txt.appendChild(pct);
    txt.appendChild(sub);

    card.appendChild(ico);
    card.appendChild(txt);
    card.addEventListener('click', togglePopover);

    /* 把「已连接」和电池放在同一个 group 里：
       - 桌面：group 排在 header 末尾，两个 pill 紧挨着；
       - 手机：group 绝对定位到 header 右上角，和 OpenMicroDuck 同一行，
         不再单独占第三行。 */
    var link = document.getElementById('link');
    var group = document.createElement('span');
    group.id = 'duck-status-group';
    group.className = 'db-status-group';
    if (link && link.parentNode) {
      link.parentNode.insertBefore(group, link);
      group.appendChild(link);
    } else {
      (header || document.body).appendChild(group);
    }
    group.appendChild(card);

    var pop = document.createElement('div');
    pop.id = 'duck-battery-pop';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-modal', 'false');
    pop.setAttribute('tabindex', '-1');
    pop.hidden = true;
    pop.innerHTML = '<h3></h3><dl></dl><p class="db-note"></p>' +
      '<h3 class="db-h">' + tr('系统资源', 'System resources') + '</h3>' +
      '<div class="db-bars"></div>' +
      '<dl class="db-sys"></dl>' +
      '<h3 class="db-h">' + tr('系统信息', 'System info') + '</h3>' +
      '<dl class="db-hw"></dl>';
    document.body.appendChild(pop);

    el = { card: card, ico: ico, fill: fill, pct: pct, sub: sub, pop: pop };
    positionPopover();
    window.addEventListener('resize', positionPopover);
    window.addEventListener('scroll', function () {
      if (state.popOpen) closePopover();
    }, { passive: true });
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && state.popOpen) closePopover();
    });
    document.addEventListener('pointerdown', function (ev) {
      if (!state.popOpen) return;
      if (el.card.contains(ev.target) || el.pop.contains(ev.target)) return;
      closePopover();
    });
    hidePanelBattery();
    return true;
  }

  function positionPopover() {
    if (!el.pop || el.pop.hidden) return;
    var r = el.card.getBoundingClientRect();
    var w = Math.min(360, window.innerWidth - 24);
    if (window.innerWidth <= 760) {
      el.pop.style.left = '12px';
      el.pop.style.right = '12px';
      el.pop.style.top = 'auto';
      el.pop.style.bottom = '12px';
      el.pop.style.width = 'auto';
      el.pop.style.maxHeight = 'calc(100vh - 88px)';
      return;
    }
    var right = Math.max(12, (window.innerWidth - r.right));
    var left = Math.min(window.innerWidth - w - 12, Math.max(12, r.right - w));
    var top = Math.round(r.bottom + 8);
    var avail = window.innerHeight - top - 12;
    // 头一次先按剩余空间给上限，量完高度再决定要不要往上顶
    el.pop.style.maxHeight = Math.max(240, avail) + 'px';
    el.pop.style.left = left + 'px';
    el.pop.style.right = 'auto';
    el.pop.style.top = top + 'px';
    el.pop.style.bottom = 'auto';
    el.pop.style.width = w + 'px';
    var need = el.pop.scrollHeight;
    if (need > avail) {
      // 下面放不下：尽量往上贴（但不要盖住 header）
      var header = document.querySelector('header');
      var minTop = header ? Math.max(8, header.getBoundingClientRect().bottom + 8) : 8;
      var newTop = Math.max(minTop, window.innerHeight - need - 12);
      if (newTop < top) {
        el.pop.style.top = Math.round(newTop) + 'px';
        el.pop.style.maxHeight = Math.max(240, window.innerHeight - newTop - 12) + 'px';
      }
    }
  }

  function hidePanelBattery() {
    var strong = document.getElementById('battery');
    if (!strong) return false;
    var article = strong.closest ? strong.closest('article') : strong.parentElement;
    if (article) article.style.display = 'none';
    if (!document.getElementById('duck-battery-moved')) {
      var metrics = document.getElementById('metrics');
      if (metrics && metrics.parentNode) {
        var note = document.createElement('p');
        note.id = 'duck-battery-moved';
        note.className = 'hint';
        note.textContent = T('moved');
        metrics.parentNode.insertBefore(note, metrics.nextSibling);
      }
    }
    return true;
  }

  function togglePopover(ev) {
    ev.preventDefault();
    if (state.popOpen) closePopover();
    else openPopover();
  }

  function openPopover() {
    if (!el.pop) return;
    renderPopover();
    el.pop.hidden = false;
    state.popOpen = true;
    el.card.setAttribute('aria-expanded', 'true');
    positionPopover();
    renderPopover();   // 结构/高度就绪后再填一次，滚动高度才准
    positionPopover();
    try { el.pop.focus({ preventScroll: true }); } catch (e) {}
  }

  function closePopover() {
    if (!el.pop) return;
    el.pop.hidden = true;
    state.popOpen = false;
    el.card.setAttribute('aria-expanded', 'false');
  }

  function loadLabel(mode) {
    if (mode === 'rest') return T('mode_rest');
    if (mode === 'light') return T('mode_light');
    if (mode === 'heavy') return T('mode_heavy');
    return T('mode_unknown');
  }

  function basisLabel(d) {
    if (!d) return T('basis_none');
    if (d.mode === 'calm') return T('basis_calm');
    if (d.mode === 'load') return T('basis_load');
    if (d.mode === 'estimating') return T('basis_warm');
    return T('basis_none');
  }

  function renderPopover() {
    if (!el.pop) return;
    var d = state.data || {};
    var title = el.pop.querySelector('h3');
    var dl = el.pop.querySelector('dl');
    var note = el.pop.querySelector('.db-note');
    title.textContent = T('title');
    var rows = [];
    rows.push([T('row_percent'), d.percent == null ? '—' : d.percent + '%']);
    rows.push([T('row_volts'), fmtV(d.volts)]);
    rows.push([T('row_raw'), fmtV(d.raw_volts)]);
    rows.push([T('row_load'), loadLabel(d.load)]);
    rows.push([T('row_basis'), basisLabel(d)]);
    rows.push([T('row_samples'), d.samples == null ? '—' : String(d.samples)]);
    rows.push([T('row_cal'), (typeof d.cal_offset_v === 'number' ? (d.cal_offset_v >= 0 ? '+' : '') + d.cal_offset_v.toFixed(2) + ' V' : '—')]);
    if (d.age_s != null) rows.push([T('row_age'), d.age_s.toFixed(1) + ' s']);
    var html = '';
    for (var i = 0; i < rows.length; i++) {
      html += '<dt>' + escapeHtml(rows[i][0]) + '</dt><dd>' + escapeHtml(rows[i][1]) + '</dd>';
    }
    dl.innerHTML = html;
    note.textContent = T('note');
    renderSys(d.sys);
  }

  function fmtBytes(v) {
    if (typeof v !== 'number' || v <= 0) return '—';
    var gb = v / 1073741824;
    return (gb >= 10 ? gb.toFixed(0) : gb.toFixed(1)) + ' GiB';
  }

  function fmtPct(v) {
    return (typeof v === 'number') ? v.toFixed(0) + '%' : '—';
  }

  function fmtMHz(v) {
    return (typeof v === 'number' && v > 0) ? Math.round(v) + ' MHz' : '—';
  }

  function fmtUptime(sec) {
    if (typeof sec !== 'number' || sec < 0) return '—';
    var s = Math.floor(sec);
    var d = Math.floor(s / 86400); s -= d * 86400;
    var h = Math.floor(s / 3600); s -= h * 3600;
    var m = Math.floor(s / 60);
    if (d > 0) return d + tr(' 天 ', 'd ') + h + tr(' 小时', 'h');
    if (h > 0) return h + tr(' 小时 ', 'h ') + m + tr(' 分', 'm');
    return m + tr(' 分', 'm');
  }

  function barRow(label, pct) {
    var p = (typeof pct === 'number') ? Math.max(0, Math.min(100, pct)) : 0;
    var cls = p >= 90 ? 'hot' : (p >= 70 ? 'warm' : '');
    return '<div class="db-bar-row"><span>' + escapeHtml(label) + '</span>' +
      '<span class="db-bar"><i class="' + cls + '" style="width:' + p.toFixed(1) + '%"></i></span>' +
      '<span>' + (typeof pct === 'number' ? pct.toFixed(1) + '%' : '—') + '</span></div>';
  }

  function renderSys(sys) {
    if (!el.pop) return;
    var bars = el.pop.querySelector('.db-bars');
    var dlSys = el.pop.querySelector('.db-sys');
    var dlHw = el.pop.querySelector('.db-hw');
    if (!bars || !dlSys || !dlHw) return;
    if (!sys) {
      bars.innerHTML = '';
      dlSys.innerHTML = '<dt>' + escapeHtml(tr('状态', 'State')) + '</dt><dd>' +
        escapeHtml(tr('暂无数据', 'no data')) + '</dd>';
      dlHw.innerHTML = '';
      return;
    }
    var memPct = (sys.mem_used && sys.mem_total) ? 100 * sys.mem_used / sys.mem_total : null;
    var diskPct = (sys.disk_used && sys.disk_total) ? 100 * sys.disk_used / sys.disk_total : null;
    bars.innerHTML =
      barRow(tr('CPU 利用率', 'CPU usage'), sys.cpu_pct) +
      barRow(tr('内存使用率', 'Memory'), memPct) +
      barRow(tr('磁盘空间', 'Disk'), diskPct);

    var loadTxt = (sys.load && sys.load.length)
      ? sys.load.map(function (x) { return x.toFixed(2); }).join(', ') : '—';
    var rows = [];
    rows.push([tr('平均负载', 'Load average'), loadTxt + (sys.cpu_count ? tr('（' + sys.cpu_count + ' 核）', ' (' + sys.cpu_count + ' cores)') : '')]);
    rows.push([tr('SOC 温度', 'SOC temp'),
      (typeof sys.soc_temp_c === 'number')
        ? Math.round(sys.soc_temp_c) + ' °C' + (sys.soc_temp_zone ? ' · ' + sys.soc_temp_zone : '')
        : '—']);
    rows.push([tr('GPU 温度', 'GPU temp'), (typeof sys.gpu_temp_c === 'number') ? Math.round(sys.gpu_temp_c) + ' °C' : '—']);
    rows.push([tr('运行时长', 'Uptime'), fmtUptime(sys.uptime_s)]);
    rows.push([tr('内存', 'Memory'), fmtBytes(sys.mem_used) + ' / ' + fmtBytes(sys.mem_total)]);
    rows.push([tr('磁盘', 'Disk'), fmtBytes(sys.disk_used) + ' / ' + fmtBytes(sys.disk_total)]);
    dlSys.innerHTML = rows.map(function (r) {
      return '<dt>' + escapeHtml(r[0]) + '</dt><dd>' + escapeHtml(r[1]) + '</dd>';
    }).join('');

    var hw = [];
    hw.push([tr('处理器', 'CPU'), (sys.model || '—') + (sys.cpu_count ? ' · ' + sys.cpu_count + tr(' 核', ' cores') : '')]);
    hw.push([tr('内核版本', 'Kernel'), sys.kernel || '—']);
    hw.push([tr('CPU 频率', 'CPU freq'), fmtMHz(sys.cpu_mhz) + (sys.cpu_max_mhz ? tr('（最大 ', ' (max ') + sys.cpu_max_mhz + tr(' MHz）', ' MHz)') : '')]);
    hw.push([tr('GPU 频率', 'GPU freq'), fmtMHz(sys.gpu_mhz)]);
    hw.push([tr('NPU 频率', 'NPU freq'), fmtMHz(sys.npu_mhz)]);
    dlHw.innerHTML = hw.map(function (r) {
      return '<dt>' + escapeHtml(r[0]) + '</dt><dd>' + escapeHtml(r[1]) + '</dd>';
    }).join('');
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function setCardState(data) {
    if (!el.card) return;
    if (!data) {
      el.card.classList.add('busy');
      el.pct.textContent = '—';
      el.fill.style.setProperty('--fill', '0%');
      el.sub.textContent = T('loading');
      el.card.setAttribute('aria-label', T('aria') + ': ' + T('loading'));
      return;
    }
    var d = data;
    var pct = (typeof d.percent === 'number') ? Math.max(0, Math.min(100, Math.round(d.percent))) : null;
    var volts = (typeof d.volts === 'number') ? d.volts : null;
    var mode = d.mode || 'no_data';
    var flags = d.flags || {};
    var off = d.ok === false || d.connected === false || mode === 'no_data';
    var busy = mode === 'estimating';
    var stale = mode === 'stale';

    el.card.classList.toggle('warn', !off && !!flags.warn && !flags.low);
    el.card.classList.toggle('bad', !off && !!flags.low);
    el.card.classList.toggle('off', off);
    el.card.classList.toggle('busy', busy);
    el.card.classList.toggle('stale', stale);

    if (pct == null) {
      el.pct.textContent = (mode === 'estimating') ? T('estimating') : '—';
    } else {
      el.pct.textContent = pct + '%';
    }
    el.fill.style.setProperty('--fill', (pct == null ? 0 : pct) + '%');

    /* 卡片正面只留「图标 + 电量」：电压、主控温度、估算依据都在点开后的详情里。
       只有异常/过期才在小字位置给一句提示（读不到电压、robotd 未连接、数据过期）。 */
    var line = '';
    if (off) line = (d.connected === false) ? T('offline') : T('no_data');
    else if (stale) line = T('stale');
    el.sub.textContent = line;

    var temp = (typeof d.soc_temp_c === 'number' && isFinite(d.soc_temp_c)) ? d.soc_temp_c : null;
    var aria = T('aria') + ': ' + (pct == null ? '—' : pct + '%') + ', ' + fmtV(volts)
      + (temp == null ? '' : ', ' + T('soc_temp') + ' ' + Math.round(temp) + ' °C')
      + (line ? ', ' + line : '');
    /* 只留 aria-label 给读屏用；不设 title —— 浏览器原生 tooltip 每秒跟着
       数据更新会一直闪，想看详情点开卡片即可。 */
    el.card.setAttribute('aria-label', aria);
    if (state.popOpen) renderPopover();
  }

  function renderError() {
    if (!el.card) return;
    el.card.classList.add('off');
    el.card.classList.remove('warn', 'bad', 'busy');
    if (el.pct.textContent === '—') el.sub.textContent = T('service_off');
    else el.sub.textContent = T('offline');
  }

  function refresh() {
    if (document.hidden) return;
    if (!window.fetch) return;
    var ctrl = null;
    try { ctrl = new AbortController(); } catch (e) {}
    var opts = { cache: 'no-store', credentials: 'same-origin' };
    if (ctrl) opts.signal = ctrl.signal;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 3500) : 0;
    fetch('/api/battery', opts).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    }).then(function (data) {
      if (timer) clearTimeout(timer);
      state.data = data;
      state.errors = 0;
      state.lastOk = Date.now();
      writeCache(data);
      setCardState(data);
    }).catch(function () {
      if (timer) clearTimeout(timer);
      state.errors++;
      /* 连续失败才把卡片标成离线；偶发一次不闪。 */
      if (state.errors >= 3 || !state.data) renderError();
      else if (state.data && state.data.connected === false) setCardState(state.data);
    });
  }

  /* 拿元素里“文字本身”的宽度（不受 grid 把格子压窄的影响）。
     标题那格是 1fr，会被 status 挤小，用 getBoundingClientRect 量出来的是格子宽，
     不是字宽，所以这里用 Range 量文字。 */
  function textWidth(el) {
    if (!el || !el.firstChild) return 0;
    try {
      var r = document.createRange();
      r.selectNodeContents(el);
      return r.getBoundingClientRect().width;
    } catch (e) {
      return el.getBoundingClientRect().width;
    }
  }

  /* 标定/舵机页连上串口后 #link 会变成“已连接 /dev/ttyS2”，比标题还长；
     这种时候让状态组单独占一行，避免把标题挤变形。

     判断必须按**实际宽度**，不能数字符：英文 `Not connected` 有 13 个字符，
     但比中文 `已连接 /dev/ttyS2` 还窄；旧规则 `length > 9` 会把它误判成“太长”，
     手机端加载完（`正在连接…` → `Not connected`）header 会突然跳成两行。
     标题宽度用文字本身宽度（textWidth），不能用被 grid 压过的格子宽。 */
  function syncStatusWidth() {
    var link = document.getElementById('link');
    var header = document.querySelector('header');
    var group = document.getElementById('duck-status-group');
    if (!link || !header || !group) return;
    var wide = false;
    if (window.innerWidth <= 760) {
      var title = header.firstElementChild;
      var small = title && title.querySelector('small');
      var h1 = title && title.querySelector('h1');
      var minTitle = Math.max(textWidth(small), textWidth(h1));
      var cs = getComputedStyle(header);
      var avail = header.clientWidth
        - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
      var gap = parseFloat(cs.columnGap) || 0;
      var need = minTitle + group.getBoundingClientRect().width + gap;
      wide = need > avail + 0.5;
    }
    if (header.classList.contains('db-wide-status') !== wide) {
      header.classList.toggle('db-wide-status', wide);
    }
  }

  function boot() {
    if (!build()) return;
    syncStatusWidth();
    setInterval(syncStatusWidth, 800);
    var cached = readCache();
    if (cached) {
      state.data = cached;
      setCardState(cached);
    } else {
      setCardState(null);
    }
    refresh();
    state.timer = setInterval(refresh, POLL_MS);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) refresh();
    });
    /* app.js 可能在 DOMContentLoaded 之后才建好状态卡；多试几次隐藏它。 */
    var tries = 0;
    var hideTimer = setInterval(function () {
      tries++;
      if (hidePanelBattery() || tries >= 12) clearInterval(hideTimer);
    }, 250);
    /* #link 的文案由各页自己的脚本写；电池卡片不碰它。 */
    /* 调试用：控制台可看 window.duckBattery.state.data */
    window.duckBattery = {
      refresh: refresh,
      state: state,
      open: openPopover,
      close: closePopover,
      /* 调试：临时喂一份数据看卡片状态，例如
         duckBattery.render(Object.assign({}, duckBattery.state.data, {percent: 4})) */
      render: setCardState
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
