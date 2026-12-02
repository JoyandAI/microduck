/* 小智AI语音控制 —— 在 8090 控制页「摄像头」框下面加一个框
 *
 * 工作方式：
 *   1. 控制页 HTML 由 nginx 注入 <script src=/xiaozhi.js>（和 landscape.js / duck-model.js 同一处）；
 *   2. 本脚本找到 #duck-camera 那个 section，在它后面插一个 <section id="duck-xiaozhi">；
 *   3. 框里是 /zx.html 的 iframe —— 它把板子 Xvfb :97 上跑的 py-xiaozhi 原窗口串过来，
 *      所以看到的就是程序原本那个上位机页面，可以点按。
 *
 * 只改 DOM，不碰页面原有的任何元素；摄像头框不在（比如别的页面）就什么都不做。
 */
(function () {
  'use strict';

  var ID = 'duck-xiaozhi';
  var I18N = {
    zh: {
      title: '小智AI语音控制',
      hint: '板子上运行的小智（py-xiaozhi）原界面。第一次使用要按画面提示去 xiaozhi.me 绑定设备。',
      board: '板载麦克风',
      local: '本机麦克风',
      micPc: '电脑麦克风',
      micPhone: '手机麦克风',
      indBoard: '板载麦克风 · 收音中',
      recOn: '录音中',
      recOff: '未录音',
      rec: '录音',
      reload: '重连',
      full: '全屏',
      send: '发文字',
      placeholder: '在这里打字，点「发文字」发给小智',
      sent: '已发送',
      wait: '滚到这里再连接…',
      onBtn: '开启小智',
      onBusy: '开启中…（约 12 秒）',
      offBtn: '关闭小智',
      offBusy: '关闭中…（约 10 秒）',
      offTip: '不想用小智时点这里（释放 CPU，不再弹激活窗口）',
      offConfirm: '关闭小智？关闭后语音对话不可用，可随时再打开。',
      offNotice: '小智功能已关闭（省 CPU / 不弹激活窗口）。需要时点下面的「开启小智」按钮。',
      resetBtn: '重置小智设备',
      resetBusy: '重置中…（约 15 秒）',
      resetTip: '删掉本机设备身份并重启小智，重新播报验证码（约 15 秒）',
      resetConfirm: '重置小智设备身份？会删除本地绑定信息并重启小智，之后需要重新绑定。'
    },
    en: {
      title: 'Xiaozhi AI voice',
      hint: 'The original py-xiaozhi window running on the robot. Bind the device on xiaozhi.me the first time.',
      board: 'Board mic',
      local: "This device's mic",
      micPc: 'PC mic',
      micPhone: 'Phone mic',
      indBoard: 'Board mic · live',
      recOn: 'recording',
      recOff: 'idle',
      rec: 'Record',
      reload: 'Reconnect',
      full: 'Fullscreen',
      send: 'Send',
      placeholder: 'Type here, then Send',
      sent: 'Sent',
      wait: 'Scroll here to connect…',
      onBtn: 'Turn on Xiaozhi',
      onBusy: 'Turning on… (~12 s)',
      offBtn: 'Turn off Xiaozhi',
      offBusy: 'Turning off… (~10 s)',
      offTip: 'Free the CPU and stop the bind window while you are not using Xiaozhi',
      offConfirm: 'Turn off Xiaozhi? Voice chat is unavailable until you turn it back on.',
      offNotice: 'Xiaozhi is off (saves CPU, no bind window). Use the button below to turn it back on.',
      resetBtn: 'Reset Xiaozhi device',
      resetBusy: 'Resetting… (~15 s)',
      resetTip: 'Delete this robot’s device identity and restart Xiaozhi to show a new code (~15 s)',
      resetConfirm: 'Reset the Xiaozhi device identity? Local binding is deleted and you must bind again.'
    }
  };

  function lang() {
    try {
      var v = localStorage.getItem('duckLang');
      if (v === 'en' || v === 'zh') return v;
    } catch (e) {}
    return /^zh/i.test(navigator.language || '') ? 'zh' : 'en';
  }

  function styleOnce() {
    if (document.getElementById(ID + '-css')) return;
    var css = document.createElement('style');
    css.id = ID + '-css';
    css.textContent = [
      '#' + ID + '{margin-top:1rem}',
      '#' + ID + ' h2{overflow:hidden}',   /* 包住两个 float:right 的按钮，否则下面的 .zx-wrap 会被挤偏 */
      '#' + ID + ' .zx-wrap{position:relative;margin:0 auto;width:min(100%,480px);',
      '  aspect-ratio:42/52;background:#ffffff;overflow:hidden;border:0;box-shadow:none}',
      '#' + ID + ' .zx-wrap iframe{position:absolute;inset:0;width:100%;height:100%;border:0;display:block;background:#ffffff}',

      /* 工具条：来源分段开关 + 录音 + 重连/全屏 */
      '#' + ID + ' .zx-indrow{position:relative;display:flex;justify-content:center;align-items:center;gap:8px;',
      '  min-height:26px;margin:.6rem auto 0}',
      '#' + ID + ' .zx-volicon{font:13px/1 system-ui,sans-serif;opacity:.85}',
      '#' + ID + ' .zx-slider{position:relative;display:inline-block;width:88px;height:22px;vertical-align:middle}',
      '#' + ID + ' .zx-track{position:absolute;left:7px;right:7px;top:50%;height:6px;margin-top:-3px;background:#dbe4ee;border-radius:3px}',
      '#' + ID + ' .zx-fill{position:absolute;left:0;top:0;bottom:0;width:0;background:#2b6cb0;border-radius:3px}',
      '#' + ID + ' .zx-knob{position:absolute;top:50%;left:0;width:14px;height:14px;margin:-7px 0 0 -7px;background:#2b6cb0;',
      '  border-radius:50%;box-shadow:0 1px 3px rgba(0,0,0,.25)}',
      '#' + ID + ' .zx-slider input[type=range]{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;',
      '  -webkit-appearance:none;appearance:none;cursor:pointer}',
      '#' + ID + ' .zx-volpct{font:12px/1 system-ui,sans-serif;color:#33506b;min-width:32px}',
      '#' + ID + ' .zx-tools{display:flex;align-items:center;justify-content:center;flex-wrap:wrap;',
      '  gap:8px;margin:.7rem auto 0;font:13px/1.2 system-ui,-apple-system,"Noto Sans CJK SC","Microsoft YaHei",sans-serif;color:#33506b}',
      '#' + ID + ' .zx-ind{display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border-radius:999px;',
      '  background:#f2f6fb;color:#33506b;font-size:12px}',
      '#' + ID + ' .zx-ind i{width:8px;height:8px;border-radius:50%;background:#22c55e;display:inline-block;flex:0 0 auto}',
      '#' + ID + ' .zx-ind.local i{background:#f59e0b}',
      '#' + ID + ' .zx-ind.off i{background:#94a3b8}',
      '#' + ID + ' .zx-seg{display:inline-flex;border:1px solid #c9d6e3;border-radius:999px;overflow:hidden;background:#fff}',
      '#' + ID + ' .zx-seg button{font:inherit;padding:6px 13px;border:0;background:transparent;color:#33506b;cursor:pointer}',
      '#' + ID + ' .zx-seg button.on{background:#2b6cb0;color:#fff}',
      '#' + ID + ' .zx-seg button.remote{opacity:.55}',
      '#' + ID + ' .zx-seg button.remote.on{opacity:1}',
      '#' + ID + ' .zx-btn{font:inherit;padding:6px 13px;border-radius:999px;border:1px solid #c9d6e3;',
      '@media (max-width:520px){#' + ID + ' .zx-btn,#' + ID + ' .zx-seg button{padding:5px 10px;font-size:12px}}',
      '  background:#fff;color:#33506b;cursor:pointer}',
      '#' + ID + ' .zx-btn:hover{background:#f2f6fb}',
      '#' + ID + ' .zx-btn.primary{background:#2b6cb0;border-color:#2b6cb0;color:#fff}',
      '#' + ID + ' .zx-btn.primary:hover{filter:brightness(1.06);background:#2b6cb0}',
      '#' + ID + ' .zx-btn[disabled]{opacity:.45;cursor:not-allowed}',
      '#' + ID + ' .zx-btn[disabled]:hover{background:#fff}',

      /* 输入行 */
      '#' + ID + ' .zx-input{display:flex;gap:8px;justify-content:center;align-items:center;margin:.5rem auto 0;',
      '  width:min(100%,480px);font:13px/1.2 system-ui,sans-serif}',
      '#' + ID + ' .zx-input input{flex:1;min-width:0;font:inherit;padding:7px 12px;border-radius:999px;',
      '  border:1px solid #c9d6e3;background:#fff;color:#1b2b3a}',
      '#' + ID + ' .zx-input input:focus{outline:2px solid #2b6cb0;outline-offset:0}',

      '#' + ID + ' .hint{font-size:12px}',

      /* 手机上：先盖一层，手指滑动照样滚页面；点一下才把操作权交给画布 */
      '#' + ID + ' .zx-mask{position:absolute;inset:0;z-index:2;display:flex;align-items:center;',
      '  justify-content:center;flex-direction:column;gap:.4rem;background:rgba(11,16,23,.55);',
      '  color:#fff;font:14px/1.5 system-ui,sans-serif;text-align:center;padding:12px;',
      '  touch-action:pan-y;cursor:pointer}',
      '#' + ID + ' .zx-mask[hidden]{display:none!important}',
      '#' + ID + ' .zx-mask small{opacity:.75;font-size:12px}'
    ].join('');
    document.head.appendChild(css);
  }

  function build() {
    if (document.getElementById(ID)) return;
    var path = location.pathname;
    if (path !== '/' && path !== '/index.html') return;

    var cam = document.getElementById('duck-camera');
    var anchor = cam && cam.parentNode ? cam : null;
    if (!anchor) {
      anchor = document.querySelector('main');
      if (!anchor) return;
    }

    var t = I18N[lang()] || I18N.zh;
    styleOnce();

    var sec = document.createElement('section');
    sec.id = ID;
    sec.className = 'dc-sec';

    // ---- 小智总开关（SSE 太麻烦，直接问本地服务） ----
    function zxToggle(enabled, done) {
      fetch('/api/zxctl', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: enabled })
      }).then(function (r) { return r.json(); })
        .then(function () { done && done(); })
        .catch(function () { done && done(); });
    }

    fetch('/api/zxctl', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (d && d.enabled === false) {
          sec.innerHTML = '';
          var h = document.createElement('h2');
          h.textContent = t.title;
          sec.appendChild(h);
          var tip = document.createElement('div');
          tip.className = 'hint';
          tip.style.cssText = 'padding:.8rem 0;color:#6b7f93';
          tip.textContent = '小智功能已关闭（省 CPU / 不弹激活窗口）。需要时点下面的「开启小智」按钮。';
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'zx-btn primary';
          btn.textContent = t.onBtn;
          btn.addEventListener('click', function () {
            btn.disabled = true;
            btn.textContent = t.onBusy;
            zxToggle(true, function () { location.reload(); });
          });
          sec.appendChild(tip);
          sec.appendChild(btn);
        } else {
          var off = document.createElement('button');
          off.type = 'button';
          off.className = 'zx-btn';
          off.style.cssText = 'float:right;margin-left:8px';
          off.textContent = t.offBtn;
          off.title = t.offTip;
          off.addEventListener('click', function () {
            if (!confirm(t.offConfirm)) return;
            off.disabled = true;
            off.textContent = t.offBusy;
            zxToggle(false, function () { location.reload(); });
          });
          h2.appendChild(off);
          // 重置小智设备身份（克隆镜像导致「绑不上/串台」时用）
          var rst = document.createElement('button');
          rst.type = 'button';
          rst.className = 'zx-btn';
          rst.style.cssText = 'float:right;margin-left:8px';
          rst.textContent = t.resetBtn;
          rst.title = t.resetTip;
          rst.addEventListener('click', function () {
            if (!confirm(t.resetConfirm)) return;
            rst.disabled = true;
            rst.textContent = t.resetBusy;
            fetch('/api/zx-reset', { method: 'POST' })
              .then(function (r) { return r.json(); })
              .then(function () { location.reload(); })
              .catch(function () { location.reload(); });
          });
          h2.appendChild(rst);

        }
      })
      .catch(function () {});

    var h2 = document.createElement('h2');
    h2.textContent = t.title;

    var wrap = document.createElement('div');
    wrap.className = 'zx-wrap';

    var coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    var localName = coarse ? t.micPhone : t.micPc;   // 手机上叫「手机麦克风」，电脑上叫「电脑麦克风」
    var mask = null;
    if (coarse) {
      mask = document.createElement('div');
      mask.className = 'zx-mask';
      mask.innerHTML = '<div>' + (lang() === 'en' ? 'Tap to operate' : '点一下操作画面') + '</div>' +
                       '<small>' + (lang() === 'en' ? 'Swipe here to scroll the page' : '上下滑动这一块仍是滚动页面') + '</small>';
      mask.addEventListener('click', function () { mask.hidden = true; });
    }

    var frame = document.createElement('iframe');
    frame.title = t.title;
    frame.allow = 'clipboard-read; clipboard-write; fullscreen';
    frame.setAttribute('allowfullscreen', '');
    frame.setAttribute('data-src', '/zx.html');

    var tools = document.createElement('div');
    tools.className = 'zx-tools';

    // 收音状态指示灯：板载收音中 / 本机麦录音中 / 本机麦（未录音）
    var ind = document.createElement('span');
    ind.className = 'zx-ind';
    var indDot = document.createElement('i');
    var indText = document.createElement('span');
    indText.textContent = t.indBoard;
    ind.appendChild(indDot);
    ind.appendChild(indText);
    var indRow = document.createElement('div');
    indRow.className = 'zx-indrow';
    indRow.appendChild(ind);

    // ---- 音量：常驻在状态行里的滑块（不做弹层，避免遮挡画面/按钮，也不会让布局跳） ----
    var volIcon = document.createElement('span');
    volIcon.className = 'zx-volicon';
    volIcon.textContent = '🔊';
    volIcon.title = lang() === 'en' ? 'Volume' : '音量';
    var volRange = document.createElement('input');
    volRange.type = 'range';
    volRange.className = 'zx-volrange';
    volRange.min = 0;
    volRange.max = 100;
    volRange.step = 5;
    volRange.value = 60;
    volRange.title = lang() === 'en' ? 'Volume' : '音量';
    var volPct = document.createElement('span');
    volPct.className = 'zx-volpct';
    volPct.textContent = '--';

    // 自绘轨道（原生 range 的进度条在 0 时也画蓝、100 时又不到头，不好看）
    var volSlider = document.createElement('span');
    volSlider.className = 'zx-slider';
    var volTrack = document.createElement('i');
    volTrack.className = 'zx-track';
    var volFill = document.createElement('i');
    volFill.className = 'zx-fill';
    var volKnob = document.createElement('i');
    volKnob.className = 'zx-knob';
    volTrack.appendChild(volFill);
    volTrack.appendChild(volKnob);
    volSlider.appendChild(volTrack);
    volSlider.appendChild(volRange);

    function setFill(v) {
      v = Math.max(0, Math.min(100, Number(v) || 0));
      volFill.style.width = v + '%';
      volKnob.style.left = v + '%';
    }
    setFill(volRange.value);
    var lastVolTouch = 0;   // 用户刚动过滑块的时间戳（用时间窗，别用布尔标志，触摸时会卡住）

    // 只有“用户 2 秒内没动过”时，才用板子的值覆盖界面
    function paintVol(v) {
      if (Date.now() - lastVolTouch < 2000) return;
      volPct.textContent = (v === null || v === undefined ? '--' : v + '%');
      if (v !== null && v !== undefined) { volRange.value = v; setFill(v); }
    }

    function pushVol(v) {
      v = Math.max(0, Math.min(100, Math.round(v)));
      lastVolTouch = Date.now();
      volRange.value = v;
      setFill(v);
      volPct.textContent = v + '%';     // 标签跟着滑块走，两者永远一致
      try {
        fetch('/zx/volume', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ value: v })
        }).catch(function () {});
      } catch (e) {}
    }

    volRange.addEventListener('input', function () {
      lastVolTouch = Date.now();
      setFill(volRange.value);
      volPct.textContent = volRange.value + '%';
    });
    volRange.addEventListener('change', function () {
      pushVol(parseInt(volRange.value, 10));
    });

    indRow.appendChild(volIcon);
    indRow.appendChild(volSlider);
    indRow.appendChild(volPct);

    function nameOf(dev) {
      return dev === 'phone' ? t.micPhone : t.micPc;
    }

    // 谁在控制「本机麦克风」：正在录音的那台 > 选择本机麦的那台 > 自己
    function whoLocal() {
      return health.client || health.selected || myDev;
    }

    function paintInd() {
      var src = health.source || 'board';
      if (src === 'board') {
        ind.className = 'zx-ind';
        indText.textContent = t.indBoard;
      } else if (health.client) {
        ind.className = 'zx-ind';
        indText.textContent = nameOf(health.client) + ' · ' + t.recOn;
      } else {
        ind.className = 'zx-ind local';
        indText.textContent = nameOf(whoLocal()) + ' · ' + t.recOff;
      }
    }

    function refreshInd() {
      // 不再因为标签页在后台就跳过：手机上切走再切回来时，按钮必须已经是最新状态。
      try {
        fetch('/zx/health', { cache: 'no-store' })
          .then(function (r) { return r.json(); })
          .then(function (d) {
            health.source = d.source || 'board';
            health.client = d.client || null;
            health.selected = d.selected || null;
            health.clients = d.clients || 0;
            health.volume = (d.volume === undefined) ? null : d.volume;
            paintVol(health.volume);
            // 跟随板子：别的设备切了来源 / 开始录音，这边也跟着显示
            if ((Date.now() - lastModeClick) > 3000) paintMode();
            paintInd();
          })
          .catch(function () {});
      } catch (e) {}
    }

    // 来源：板载（默认）/ 电脑麦克风 / 手机麦克风
    // 当前设备用不了的那个置灰：电脑上「手机麦克风」灰，手机上「电脑麦克风」灰
    // 手机/电脑判断：触屏（粗指针）或移动 UA 都算手机；iPad 走 UA
    var mobileUA = /iPhone|iPad|iPod|Android.*Mobile|Mobile Safari/i.test(navigator.userAgent);
    var myDev = (coarse || mobileUA) ? 'phone' : 'pc';
    var seg = document.createElement('div');
    seg.className = 'zx-seg';
    var btnBoard = document.createElement('button');
    btnBoard.type = 'button';
    btnBoard.textContent = t.board;
    var btnPc = document.createElement('button');
    btnPc.type = 'button';
    btnPc.textContent = t.micPc;
    var btnPhone = document.createElement('button');
    btnPhone.type = 'button';
    btnPhone.textContent = t.micPhone;
    seg.appendChild(btnBoard);
    seg.appendChild(btnPc);
    seg.appendChild(btnPhone);

    var mic = document.createElement('button');
    mic.type = 'button';
    mic.className = 'zx-btn primary';
    mic.textContent = t.rec;

    var reload = document.createElement('button');
    reload.type = 'button';
    reload.className = 'zx-btn';
    reload.textContent = t.reload;

    var full = document.createElement('button');
    full.type = 'button';
    full.className = 'zx-btn';
    full.textContent = t.full;

    var micMode = 'board';
    var lastModeClick = 0;
    var health = { source: 'board', client: null, selected: null, clients: 0 };

    function paintMode() {
      var activeLocal = health.source === 'local';
      var cli = health.client;
      var who = whoLocal();
      // 只让「自己这台设备」的本机按钮可点，另一个置灰
      // 不真正禁用（禁用会导致「点不动」的死角），只是把「不是这台设备」的那个标灰，仍可点
      var myBtn = myDev === 'pc' ? btnPc : btnPhone;
      var otherBtn = myDev === 'pc' ? btnPhone : btnPc;
      btnBoard.disabled = false;
      myBtn.disabled = false;
      otherBtn.disabled = false;
      myBtn.className = myBtn.className.replace(/ ?remote/, '');
      otherBtn.className = otherBtn.className.replace(/ ?remote/, '') + ' remote';
      // 高亮 = 板子上的真实状态：谁在用本机麦就亮谁（可能是另一台设备）
      btnBoard.className = (activeLocal ? '' : 'on') + (myDev === 'board' ? '' : '');
      btnPc.className = ((activeLocal && who === 'pc') ? 'on' : '') + (myDev === 'pc' ? '' : ' remote');
      btnPhone.className = ((activeLocal && who === 'phone') ? 'on' : '') + (myDev === 'phone' ? '' : ' remote');
      // 录音按钮：只有「本机麦克风归我这台设备」时才可点。
      // 另一台设备选了/正在用本机麦时，这里必须是灰的（不能抢麦）。
      var mine = (who === myDev);
      mic.disabled = !(activeLocal && mine);
      mic.title = mic.disabled
        ? (lang() === 'en'
            ? 'In use by ' + nameOf(who)
            : '「' + nameOf(who) + '」正在占用，这里不能录音')
        : (lang() === 'en' ? 'Open the recording page' : '打开录音页，用这台设备的麦克风说话');
    }

    function setMode(m, dev) {
      var targetDev = (m === 'local') ? (dev || myDev) : null;
      // 判断「要不要发请求」要看板子的真实状态，不能只看本地意图：
      // 比如手机选了手机麦，电脑再点「电脑麦克风」是接管，必须能发出去。
      if (m === 'board' && health.source === 'board') return;
      if (m === 'local' && health.source === 'local' && whoLocal() === targetDev && !health.client) return;
      lastModeClick = Date.now();
      micMode = m;
      health.source = m;
      health.client = null;
      health.selected = targetDev;
      paintMode();
      paintInd();
      // 通知板子：本机=停板载采集；板载=恢复板载采集
      try {
        fetch('/zx/micmode', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode: m, dev: targetDev || myDev })
        }).catch(function () {});
        setTimeout(refreshInd, 700);
      } catch (e) {}
    }

    btnBoard.addEventListener('click', function () { setMode('board'); });
    btnPc.addEventListener('click', function () { setMode('local', 'pc'); });
    btnPhone.addEventListener('click', function () { setMode('local', 'phone'); });
    paintMode();
    // 注意：这里**绝对不要**在页面加载时 POST {mode:'board'}。
    // 之前就是这一句导致“手机端/电脑端不跟随”：
    //   手机一刷新页面 → 把板子强制切回板载麦 → 电脑上正在用的「电脑麦克风」被顶掉。
    // 现在页面只做“跟随”：每 2 秒拉一次 /zx/health，用 source/client/selected 刷新高亮；
    // 切换来源只由用户点击触发。

    var locked = false;
    function load() {
      if (!frame.getAttribute('src')) frame.src = frame.getAttribute('data-src');
    }

    reload.addEventListener('click', function () {
      frame.src = '/zx.html?t=' + Date.now();
      load();
    });

    full.addEventListener('click', function () {
      var targets = [frame, wrap];
      for (var i = 0; i < targets.length; i++) {
        var el = targets[i];
        var fn = el.requestFullscreen || el.webkitRequestFullscreen;
        if (!fn) continue;
        try {
          var r = fn.call(el);
          if (r && r.catch) r.catch(function () {});
          return;
        } catch (e) {}
      }
    });

    // 录音：浏览器只在顶层 HTTPS 页面给麦克风，所以这里开一个小窗口/新标签
    mic.addEventListener('click', function () {
      // 每次带新的 ?v=，避免手机把「板子重启前」的旧页面从缓存里拿出来
      var url = 'https://' + location.hostname + ':8444/?v=' + Date.now();
      if (mic.disabled) return;
      var target = coarse ? '_blank' : 'duck-zxmic';
      var features = coarse ? '' : 'width=520,height=680';
      var w = null;
      try {
        w = features ? window.open(url, target, features) : window.open(url, target);
      } catch (e) { w = null; }
      if (!w) location.href = url;
    });

    tools.appendChild(seg);
    tools.appendChild(mic);
    tools.appendChild(reload);
    tools.appendChild(full);

    // 输入行：打字 → /zx/type（板子：聚焦输入框 → 粘贴 → 回车）
    var textRow = document.createElement('div');
    textRow.className = 'zx-input';
    var textInput = document.createElement('input');
    textInput.type = 'text';
    textInput.setAttribute('enterkeyhint', 'send');
    textInput.placeholder = t.placeholder;
    var sendText = document.createElement('button');
    sendText.type = 'button';
    sendText.className = 'zx-btn primary';
    sendText.textContent = t.send;

    function doSend() {
      var v = (textInput.value || '').trim();
      if (!v) { textInput.focus(); return; }
      sendText.disabled = true;
      try {
        fetch('/zx/type', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: v })
        }).then(function (r) {
          // 桥没起来时 nginx 会返 502 HTML，直接 r.json() 会报
          // "Unexpected token '<'" —— 这里先判状态码，给出人话提示
          if (!r.ok) {
            throw new Error(lang() === 'en'
              ? ('bridge not ready (HTTP ' + r.status + '), check duck-zxmic')
              : ('语音桥没在运行（HTTP ' + r.status + '），先运行 sudo systemctl start duck-zxmic'));
          }
          return r.json();
        })
          .then(function (d) {
            if (d && d.ok) {
              textInput.value = '';
              textInput.placeholder = t.sent;
            } else {
              alert((lang() === 'en' ? 'Send failed: ' : '发送失败：') + ((d && d.error) || ''));
            }
          })
          .catch(function (e) {
            alert((lang() === 'en' ? 'Send failed: ' : '发送失败：') + (e && e.message ? e.message : e));
          })
          .finally(function () { sendText.disabled = false; });
      } catch (e) {
        sendText.disabled = false;
      }
    }

    sendText.addEventListener('click', doSend);
    textInput.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') { ev.preventDefault(); doSend(); }
    });
    textRow.appendChild(textInput);
    textRow.appendChild(sendText);

    var hint = document.createElement('p');
    hint.className = 'hint';
    hint.textContent = t.hint;

    wrap.appendChild(frame);
    if (mask) wrap.appendChild(mask);
    sec.appendChild(h2);
    sec.appendChild(wrap);
    sec.appendChild(indRow);
    sec.appendChild(tools);
    sec.appendChild(textRow);
    sec.appendChild(hint);

    if (anchor.id === 'duck-camera') anchor.parentNode.insertBefore(sec, anchor.nextSibling);
    else anchor.appendChild(sec);


    // 手机直达：http://<板子IP>:8090/#zx
    if (location.hash === '#zx' || location.hash === '#duck-xiaozhi') {
      var go = function () {
        try { sec.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
        catch (e) { sec.scrollIntoView(); }
      };
      setTimeout(go, 1200);
      window.addEventListener('load', function () { setTimeout(go, 300); });
    }

    // 画布连上后会把真实分辨率发过来，按它调整框的比例（不留黑边）
    window.addEventListener('message', function (ev) {
      var d = ev.data;
      if (!d || d.type !== 'zx:aspect' || !(d.w > 0) || !(d.h > 0)) return;
      wrap.style.aspectRatio = d.w + '/' + d.h;
    });

    // 手机上“锁定画面”：恢复遮罩好滑页面
    if (coarse && mask) {
      var lock = document.createElement('button');
      lock.type = 'button';
      lock.className = 'zx-btn';
      lock.textContent = lang() === 'en' ? 'Lock view' : '锁定画面';
      lock.addEventListener('click', function () { mask.hidden = false; });
      tools.appendChild(lock);
    }

    refreshInd();
    var indTimer = setInterval(refreshInd, 1500);
    document.addEventListener('visibilitychange', function () { refreshInd(); });
    window.addEventListener('focus', function () { refreshInd(); });

    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (entries) {
        for (var i = 0; i < entries.length; i++) {
          if (entries[i].isIntersecting) {
            load();
            io.disconnect();
            break;
          }
        }
      }, { rootMargin: '200px' });
      io.observe(wrap);
    } else {
      load();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', build);
  } else {
    build();
  }
  setTimeout(build, 1500);
})();
