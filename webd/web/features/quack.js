/* OpenMicroDuck 控制页 —— 「鸭子叫」两个按钮（v2，2026-11-26）
 *
 * 和蓝牙手柄一致：一个「短叫」（1 声）、一个「连叫」（3 声）。
 * 点按钮 POST /api/quack?kind=short|long → nginx 反代到 duck-quackd:8093
 * → 服务优先调用 robotctl quack（和手柄同一个声音引擎、同一个音色）。
 * 中英文跟随现有切换；只在有 data-skill="ground_pick" 的控制页出现。
 */
(function () {
  'use strict';

  if (window.__duckQuackLoaded) return;
  window.__duckQuackLoaded = true;

  var BTNS = [
    { id: 'duck-quack-btn-short', kind: 'short', zh: '短叫', en: 'Quack' },
    { id: 'duck-quack-btn-long', kind: 'long', zh: '长叫', en: 'Wheee' }
  ];

  function isEn() {
    if (window.__duckLang === 'en') return true;
    if (window.__duckLang === 'zh') return false;
    try {
      var saved = localStorage.getItem('duckLang');
      if (saved === 'en') return true;
      if (saved === 'zh') return false;
    } catch (e) {}
    var lang = (document.documentElement.getAttribute('lang') || '').toLowerCase();
    if (lang.indexOf('en') === 0) return true;
    if (lang.indexOf('zh') === 0) return false;
    return !/^zh/i.test(navigator.language || '');
  }

  function addHint() {
    var pick = document.querySelector('[data-skill="ground_pick"]');
    if (!pick || !pick.closest) return;
    var section = pick.closest('section');
    if (!section) return;
    var hint = section.querySelector('p.hint');
    if (!hint) return;
    var span = document.getElementById('duck-quack-hint');
    if (!span) {
      span = document.createElement('span');
      span.id = 'duck-quack-hint';
      hint.appendChild(span);
    }
    var text = isEn()
      ? ' "Quack" = RT chirp (opens the beak once); "Wheee" = LT long call (beak opens and the head bows right away, then slowly back at the halfway point). Sound plays without Start walking; the servo gesture needs it.'
      : ' 「短叫」= 手柄 RT 的那声叫（张一下嘴）；「长叫」= 手柄 LT 的 wheee（一开口就张嘴+低头，到一半再慢慢回）。放声音不需要「开始行走」，要看舵机动作需要。';
    if (span.textContent !== text) span.textContent = text;
  }

  function makeBtn(spec) {
    var pick = document.querySelector('[data-skill="ground_pick"]');
    if (!pick || !pick.parentNode) return;
    var btn = document.getElementById(spec.id);
    if (!btn) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.id = spec.id;
      btn.setAttribute('data-duck-quack', spec.kind);
      btn.addEventListener('click', function () { onClick(spec); });
    }
    btn.textContent = isEn() ? spec.en : spec.zh;
    btn.title = isEn()
      ? (spec.kind === 'short' ? 'RT quack (short chirp)' : 'LT wheee (long)')
      : (spec.kind === 'short' ? '短叫：手柄 RT 的那声' : '长叫：手柄 LT 的 wheee');
    return btn;
  }

  function addButtons() {
    addStyle();
    var pick = document.querySelector('[data-skill="ground_pick"]');
    if (!pick || !pick.parentNode) return;
    var anchor = pick;
    for (var i = 0; i < BTNS.length; i++) {
      var btn = makeBtn(BTNS[i]);
      if (btn && !btn.parentNode) {
        pick.parentNode.insertBefore(btn, anchor.nextSibling);
        anchor = btn;
      }
    }
    addHint();
  }

  var STYLE_ID = 'duck-quack-style';

  function addStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent =
      '#duck-quack-btn-short,#duck-quack-btn-long{white-space:nowrap;' +
      'transition:opacity .15s ease;text-align:center}' +
      '#duck-quack-btn-short.is-busy,#duck-quack-btn-long.is-busy{opacity:.55;cursor:progress}';
    (document.head || document.documentElement).appendChild(st);
  }

  /* 叫声配套动作（robotd 的 robot.mouth / robot.head）。
   * 都走 app.js 暴露的同一个 /ws；没连上/没开电机（driving）时静默失败，不影响叫声。
   *
   * 短叫：张嘴 → 这一声放完 → 闭嘴。
   * 长叫：一开口就张嘴；到一半（约 1.7 s）头俯仰平滑转到 -1.00（图2），
   *       再慢慢回到 0.00（图3 / 起始位置）；叫完闭嘴。
   * 所有动作都是 30 Hz 缓动插值，不是一下跳过去。
   * 兜底：接口卡住 / 页面切走也会把嘴合上、头放回滑杆位置。 */
  var mouthOpenSeq = 0;
  var mouthFallback = 0;

  function mouthSend(open) {
    var rpc = window.__duckRpc;
    if (typeof rpc !== 'function') return false;
    try {
      rpc('robot.mouth', { open: open }, true).catch(function () {});
      return true;
    } catch (e) {
      return false;
    }
  }

  function mouthOpen(fallbackMs) {
    mouthOpenSeq++;
    mouthSend(1);
    clearTimeout(mouthFallback);
    var seq = mouthOpenSeq;
    mouthFallback = setTimeout(function () {
      if (seq === mouthOpenSeq) mouthSend(0);
    }, fallbackMs || 2000);
    return seq;
  }

  function mouthClose(seq) {
    if (seq !== undefined && seq !== mouthOpenSeq) return;   // 又点了一次，以新的一次为准
    clearTimeout(mouthFallback);
    mouthFallback = 0;
    mouthSend(0);
  }

  /* ---------------- 长叫：低头 + 张嘴 ---------------- */
  var LONG_HEAD_PITCH = -1.00;   /* 图2：头俯仰 -1.00（滑杆最左） */
  var LONG_HALF_MS = 1700;       /* 长叫实测 3.4~3.5 s，一半 */
  var HEAD_MOVE_MS = 300;        /* 一开始和张嘴一起低头，300 ms 转到位 */
  var HEAD_BACK_MS = 1650;       /* 到一半后慢慢回 0.00，约 1.65 s */
  var longBackTimer = 0, longHeadStart = 0, longIv = 0, longBase = null, longLastHead = null, longMouth = 0;
  var longFallbackTimer = 0;   // longEnd 的兜底定时器：连点时长叫会重新开始，旧兜底必须取消

  function headNow() {
    function v(id) { var el = document.getElementById(id); return el ? Number(el.value) : 0; }
    return { neck_pitch: v('neck'), head_pitch: v('head-pitch'), head_yaw: v('head-yaw'), head_roll: v('head-roll') };
  }

  function headSend(o) {
    longLastHead = o;
    var rpc = window.__duckRpc;
    if (typeof rpc !== 'function') return;
    try { rpc('robot.head', o, true).catch(function () {}); } catch (e) {}
  }

  function headLerp(a, b, k) {
    return {
      neck_pitch: a.neck_pitch + (b.neck_pitch - a.neck_pitch) * k,
      head_pitch: a.head_pitch + (b.head_pitch - a.head_pitch) * k,
      head_yaw: a.head_yaw + (b.head_yaw - a.head_yaw) * k,
      head_roll: a.head_roll + (b.head_roll - a.head_roll) * k
    };
  }

  function headAnim(from, to, ms, done, easeOut) {
    clearInterval(longIv);
    var t0 = Date.now();
    longIv = setInterval(function () {
      var t = Math.min(1, (Date.now() - t0) / ms);
      var k = easeOut
        ? (1 - (1 - t) * (1 - t))                     /* ease-out：一开始就走，和张嘴同步 */
        : (0.5 - 0.5 * Math.cos(Math.PI * t));        /* ease in-out：两头慢、中间快 */
      headSend(headLerp(from, to, k));
      if (t >= 1) {
        clearInterval(longIv);
        longIv = 0;
        headSend(to);
        if (typeof done === 'function') done();
      }
    }, 33);
  }

  function longStart(startDelay) {
    var delay = (typeof startDelay === 'number' && startDelay > 0) ? startDelay : 0;
    if (!longBase) longBase = headNow();
    clearInterval(longIv);
    longIv = 0;
    clearTimeout(longBackTimer);
    longBackTimer = 0;
    clearTimeout(longHeadStart);
    longHeadStart = 0;
    clearTimeout(longFallbackTimer);
    longFallbackTimer = 0;
    longMouth = mouthOpen(LONG_HALF_MS + 2600);       /* 长叫期间一直张着嘴 */
    var base = longBase;
    var target = {
      neck_pitch: base.neck_pitch,
      head_pitch: LONG_HEAD_PITCH,
      head_yaw: base.head_yaw,
      head_roll: base.head_roll
    };
    /* 需要暂停 padd 时等约 100 ms 再低头（否则开头几帧被手柄冲掉）；
       没有手柄时 delay=0，低头和张嘴同一刻开始。300 ms 到位；到一半（1.7 s）才开始慢慢回 */
    longHeadStart = setTimeout(function () {
      headAnim(longLastHead || base, target, HEAD_MOVE_MS, function () {
        longBackTimer = setTimeout(function () {
          headAnim(target, base, HEAD_BACK_MS, function () {
            headSend(headNow());                       /* 回到用户当前滑杆位置（图3 = 0.00） */
            longBase = null;
          });
        }, Math.max(0, LONG_HALF_MS - HEAD_MOVE_MS - delay));
      }, true);
    }, delay);
  }

  function longEnd() {
    setTimeout(function () { mouthClose(longMouth); }, 60);
    /* 兜底：长叫全程 0.3s 低头 + 1.4s 保持 + 1.65s 回位 ≈ 3.4s，兜底必须 ≥ 3.8s，否则会把还在下压/保持的头强行拉回 */
    clearTimeout(longFallbackTimer);
    longFallbackTimer = setTimeout(function () {
      if (longBase) {
        clearInterval(longIv);
        longIv = 0;
        clearTimeout(longBackTimer);
        longBackTimer = 0;
        headSend(headNow());
        longBase = null;
      }
      mouthClose(longMouth);
    }, 3800);
  }

  /* 给横屏遥控页（landscape.js）复用：open() 返回序号，close(seq) 只关最新那一次 */
  window.__duckMouth = { open: mouthOpen, close: mouthClose };
  window.__duckLong = { start: longStart, end: longEnd };

  function mouthResetOnLoad() {
    if (typeof window.__duckRpc !== 'function') return;
    mouthSend(0);
  }
  setTimeout(mouthResetOnLoad, 800);
  setTimeout(mouthResetOnLoad, 2500);
  addEventListener('pagehide', function () {
    mouthSend(0);
    if (longBase) headSend(headNow());
  });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) mouthSend(0);
  });

  /* 手柄是否连着。连着时「手柄优先」：页面只出声，嘴/头交给手柄扳机，
     不再去暂停 padd（否则页面一叫，手柄会僵 1~3.9 秒）。 */
  function padConnected() {
    if (!window.fetch) return Promise.resolve(false);
    return fetch('/api/pad', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) { return !!(d && d.connected); })
      .catch(function () { return false; });
  }

  /* 手柄状态常驻缓存：点击时不再等 /api/pad 那 40~50 ms，嘴能立刻动。 */
  var padCache = false;
  function refreshPadCache() {
    padConnected().then(function (v) { padCache = v; }).catch(function () {});
  }
  setTimeout(refreshPadCache, 60);
  setInterval(refreshPadCache, 3000);

  /* 页面上的「手柄优先」开关，存在 localStorage；默认开 = 有手柄时页面只出声。 */
  /* 固定「手柄优先」：有手柄连着时页面只出声，嘴/头交给手柄。
     以前这里有个勾选框能在「两边都做动作」之间切，但那个模式会和 padd 打架
     （手柄输入冻结、出现张嘴多次/低头一半这类组合动作），已去掉。 */
  function padPriorityOn() { return true; }

  function onClick(spec) {
    var btn = document.getElementById(spec.id);
    if (!btn) return;
    var en = isEn();
    var seq = 0;
    var mouthHold = 0;
    var isLong = spec.kind === 'long';
    /* 这一声还在播时再点直接忽略：避免第二声排队后声音和嘴对不上，
       长叫更会「抬头到一半又下来」。 */
    if (btn.classList.contains('is-busy')) return;
    // 只加 is-busy（变灰），文字完全不动 —— 播放完自动恢复
    btn.classList.add('is-busy');

    function startPageGesture(pauseNeeded) {
      if (isLong) longStart(pauseNeeded ? 120 : 0);
      else seq = mouthOpen();
      mouthHold = setInterval(function () { mouthSend(1); }, 120);
    }

    function done() {
      btn.classList.remove('is-busy');
      if (mouthHold) clearInterval(mouthHold);
    }

    function postQuack(pp) {
      var url = '/api/quack?kind=' + encodeURIComponent(spec.kind) + (pp ? '&pp=1' : '');
      fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}'
      })
        .then(function (r) {
          return r.json().catch(function () { return {}; }).then(function (data) {
            if (!r.ok || data.ok === false) {
              throw new Error(data.error || ('HTTP ' + r.status));
            }
          });
        })
        .catch(function (e) {
          alert((en ? 'Quack failed: ' : '鸭子叫失败：') + e.message);
        })
        .finally(function () {
          done();
          if (isLong) longEnd();
          else setTimeout(function () { mouthClose(seq); }, 80);
        });
    }

    var pp = padPriorityOn();
    var hasPad = padCache === true;
    if (hasPad && pp) {
      /* 手柄优先：只出声，不做嘴/头动作 */
      var url = '/api/quack?kind=' + encodeURIComponent(spec.kind) + '&pp=1';
      fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
        .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); })
        .catch(function (e) { alert((en ? 'Quack failed: ' : '鸭子叫失败：') + e.message); })
        .finally(done);
      return;
    }

    /* 先发请求让声音尽快开始；实测 paplay + PipeWire 要 300~450 ms 才出声，
       所以嘴等 350 ms 再动 —— 这样「张开」和「听见叫」基本同一刻。 */
    postQuack(pp);
    setTimeout(function () { startPageGesture(hasPad); }, 350);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', addButtons);
  } else {
    addButtons();
  }
  setTimeout(addButtons, 400);
  setTimeout(addButtons, 1600);
})();
