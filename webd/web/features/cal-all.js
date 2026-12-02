/* OpenMicroDuck 标定页 —— 一键设0位（15 路）
 *
 * 作用：在「步骤」栏「进入标定」左边加一个按钮，按一次就把当前 15 路位置全部写成
 *       0 位（编码器中位 2048），等于替用户依次按 15 次「设 0 位」。
 *       不移动关节，只写舵机零点；每一步仍然走原来的 /api/cal/zero。
 *
 * 安装：同目录 install.sh 会把本文件放到 /var/www/duck/cal-all.js，
 *       并让 nginx 在页面 <main> 前注入 <script src=/cal-all.js>。
 *       脚本只会在 /calibrate 页面生效，其它页面直接 return。
 *
 * 中英文：跟随 web中英文切换 模块的语言选择：
 *       window.__duckLang → localStorage.duckLang → <html lang> → 浏览器语言。
 *       按钮、确认框、进度和结果都用当前语言显示，不依赖二次翻译。
 */
(function () {
  'use strict';

  if (window.__duckCalAllLoaded) return;

  /* 只在标定页生效；脚本是全局注入的，其它页面立即退出 */
  if (!/^\/calibrate\/?$/.test(location.pathname)) return;
  window.__duckCalAllLoaded = true;

  var BTN_ID = 'cal-all-zero';
  var STYLE_ID = 'cal-all-style';

  var busy = false;
  var stopped = false;
  var progress = { done: 0, current: 0, total: 0 };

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

  /* 关节名用于进度提示；优先用 i18n.js 的词典，缺失时用这份兜底 */
  var JOINT_EN = {
    '左髋偏航': 'Left hip yaw',
    '左髋滚转': 'Left hip roll',
    '左髋俯仰': 'Left hip pitch',
    '左膝': 'Left knee',
    '左踝': 'Left ankle',
    '颈俯仰': 'Neck pitch',
    '头俯仰': 'Head pitch',
    '头偏航': 'Head yaw',
    '头滚转': 'Head roll',
    '嘴': 'Mouth',
    '右髋偏航': 'Right hip yaw',
    '右髋滚转': 'Right hip roll',
    '右髋俯仰': 'Right hip pitch',
    '右膝': 'Right knee',
    '右踝': 'Right ankle'
  };

  function tr(zh, en) {
    return EN ? en : zh;
  }

  function fmt(s, vars) {
    return String(s).replace(/\{(\w+)\}/g, function (_, key) {
      return vars && vars[key] != null ? String(vars[key]) : '';
    });
  }

  function T(key, vars) {
    var table = {
      button: ['一键设0位', 'Set all zeros'],
      buttonBusy: ['设0位中 {done}/{total}', 'Setting zeros {done}/{total}'],
      buttonBusyWait: ['设0位中…', 'Setting zeros…'],
      title: [
        '把当前 15 路位置一次写成 0 位（中位 2048）；也可以逐行点「设 0 位」',
        'Write all 15 current positions as zero (centre 2048); row-by-row Set zero also works'
      ],
      confirm: [
        '把当前 {total} 路位置都写成 0 位（中位 2048）？\n\n' +
          '不会移动关节。请先确认机器人已经摆到机械零位，再点“确定”。',
        'Write all {total} current positions as zero (centre 2048)?\n\n' +
          'No joint moves. Make sure the robot is at its mechanical zero pose before you press OK.'
      ],
      notConnected: [
        '还没有连接串口。请先点上面的“连接”，再一键设0位。',
        'The serial port is not connected. Press Connect above, then set all zeros.'
      ],
      running: [
        '正在设0位 {done}/{total}：{name}…',
        'Setting zeros {done}/{total}: {name}…'
      ],
      done: [
        '一键设0位完成：{total} 路都写成了 0 位（2048）。',
        'All {total} joints are now zeroed at centre 2048.'
      ],
      partial: [
        '已设0位 {done}/{total} 路；{name}（ID {id}）失败：{err}',
        'Zeroed {done}/{total} joints; {name} (ID {id}) failed: {err}'
      ],
      noJoints: [
        '没有读到关节列表，无法一键设0位。',
        'Could not read the joint list; nothing was zeroed.'
      ],
      busy: [
        '一键设0位正在进行，请稍候。',
        'Setting all zeros is already running.'
      ],
      stopped: [
        '已停止：完成 {done}/{total} 路。',
        'Stopped: {done}/{total} joints done.'
      ],
      timeout: ['请求超时', 'Request timed out.']
    };
    var pair = table[key] || [key, key];
    return fmt(pair[EN ? 1 : 0], vars);
  }

  function say(text, kind) {
    var el = document.getElementById('message');
    if (!el) return;
    el.textContent = text;
    el.className = 'msg' + (kind ? ' ' + kind : '');
  }

  function linkOk() {
    var el = document.getElementById('link');
    if (!el) return false;
    if (el.classList.contains('ok')) return true;
    var text = (el.textContent || '').replace(/^\s+|\s+$/g, '');
    return text.indexOf('已连接') === 0 || /^Connected\b/.test(text);
  }

  function errText(e) {
    var msg = e && e.message ? String(e.message) : String(e || '');
    if (e && e.name === 'AbortError') msg = T('timeout');
    if (!EN) return msg;

    if (msg.indexOf('还没有连接串口') >= 0 || msg.indexOf('串口未连接') >= 0) {
      return 'The serial port is not connected yet.';
    }
    if (msg.indexOf('串口已断开') >= 0) return 'The serial port is disconnected.';
    if (msg.indexOf('不是这只鸭子的关节') >= 0) return 'That is not a joint of this robot.';
    if (msg.indexOf('串口已') >= 0 && (msg.indexOf('占用') >= 0 || msg.indexOf('打开') >= 0)) {
      return 'The serial port is already in use.';
    }

    if (window.__duckTr) {
      var translated = window.__duckTr(msg);
      if (translated && !/[\u4e00-\u9fff]/.test(translated)) return translated;
    }
    return msg;
  }

  function postJson(path, body, timeoutMs) {
    var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, timeoutMs || 10000) : null;
    return fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctl ? ctl.signal : undefined
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok || data.ok === false) {
          throw new Error((data && data.error) || ('HTTP ' + res.status));
        }
        return data;
      });
    }).finally(function () {
      if (timer) clearTimeout(timer);
    });
  }

  function loadJoints() {
    return fetch('/api/meta', { cache: 'no-store' })
      .then(function (res) { return res.json(); })
      .then(function (meta) {
        var list = (meta && meta.joints) || [];
        var out = list.map(function (joint, i) {
          var idx = joint.index != null ? Number(joint.index) : i;
          if (!isFinite(idx)) idx = i;
          return {
            id: Number(joint.id),
            label: String(joint.label || ''),
            index: idx
          };
        }).filter(function (joint) { return isFinite(joint.id); });
        if (!out.length) throw new Error('empty joints');
        return out;
      })
      .catch(function () {
        /* /api/meta 读不到时，退回到页面里已经渲染好的行 */
        var out = [];
        var buttons = document.querySelectorAll('#joints [data-zero]');
        for (var i = 0; i < buttons.length; i++) {
          var btn = buttons[i];
          var idx = Number(btn.getAttribute('data-zero'));
          if (!isFinite(idx)) idx = i;
          var row = btn.closest ? btn.closest('.cal-row') : document.getElementById('row' + idx);
          var nameEl = row ? row.querySelector('.cal-meta b') : null;
          var spans = row ? row.querySelectorAll('.cal-meta span') : [];
          var idText = spans.length > 1 ? spans[1].textContent : '';
          var match = /(\d+)/.exec(idText);
          out.push({
            id: match ? Number(match[1]) : NaN,
            label: nameEl ? nameEl.textContent : ('ID ' + (match ? match[1] : '?')),
            index: idx
          });
        }
        return out.filter(function (joint) { return isFinite(joint.id); });
      });
  }

  function jointName(joint) {
    if (!EN) return joint.label;
    if (window.__duckTr) {
      var translated = window.__duckTr(joint.label);
      if (translated && !/[\u4e00-\u9fff]/.test(translated)) return translated;
    }
    return JOINT_EN[joint.label] || joint.label;
  }

  function rowFor(joint) {
    var byIndex = document.getElementById('row' + joint.index);
    if (byIndex) return byIndex;
    var rows = document.querySelectorAll('#joints .cal-row');
    for (var i = 0; i < rows.length; i++) {
      if ((rows[i].textContent || '').indexOf('ID ' + joint.id) >= 0) return rows[i];
    }
    return null;
  }

  function markDone(joint, position) {
    var row = rowFor(joint);
    if (row) row.classList.add('done');

    var raw = (row && row.querySelector('.cal-meta span[id^="raw"]')) || document.getElementById('raw' + joint.index);
    if (raw) raw.textContent = tr('编码器 ', 'Encoder ') + position;

    var slider = (row && row.querySelector('input[type="range"]')) || document.getElementById('sl' + joint.index);
    if (slider && document.activeElement !== slider) slider.value = String(position);

    var value = (row && row.querySelector('output')) || document.getElementById('val' + joint.index);
    if (value) value.textContent = String(position);
  }

  function render() {
    var button = document.getElementById(BTN_ID);
    if (!button) return;
    button.disabled = busy;
    if (busy) {
      button.textContent = progress.total
        ? T('buttonBusy', { done: progress.current || progress.done, total: progress.total })
        : T('buttonBusyWait');
    } else {
      button.textContent = T('button');
    }
    button.setAttribute('aria-busy', busy ? 'true' : 'false');
    button.title = T('title');
  }

  function installStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent =
      '.cal-all-btn{font-weight:400;padding:.45rem 1rem;white-space:nowrap}' +
      '.cal-all-btn[aria-busy="true"]{opacity:.75}';
    (document.head || document.documentElement).appendChild(style);
  }

  function buildButton() {
    var start = document.getElementById('start');
    if (!start || !start.parentNode) return false;
    var row = start.parentNode;
    var button = document.getElementById(BTN_ID);
    if (button) {
      if (button.parentNode !== row || button.nextSibling !== start) row.insertBefore(button, start);
      return true;
    }

    button = document.createElement('button');
    button.type = 'button';
    button.id = BTN_ID;
    button.className = 'cal-all-btn';
    button.textContent = T('button');
    button.title = T('title');
    button.addEventListener('click', onClick);
    row.insertBefore(button, start);
    return true;
  }

  async function onClick() {
    if (busy) {
      say(T('busy'), 'bad');
      return;
    }
    if (!linkOk()) {
      say(T('notConnected'), 'bad');
      var connect = document.getElementById('connect');
      if (connect) {
        try { connect.focus(); } catch (e) {}
      }
      return;
    }

    var count = document.querySelectorAll('#joints [data-zero]').length;
    if (!window.confirm(T('confirm', { total: count || 15 }))) return;

    busy = true;
    stopped = false;
    progress = { done: 0, current: 1, total: count };
    render();

    var list = [];
    try {
      list = await loadJoints();
    } catch (e) {
      list = [];
    }
    if (!list.length) {
      busy = false;
      render();
      say(T('noJoints'), 'bad');
      return;
    }

    progress.total = list.length;
    for (var i = 0; i < list.length; i++) {
      if (stopped) break;
      var joint = list[i];
      progress.current = i + 1;
      render();
      say(T('running', { done: i + 1, total: list.length, name: jointName(joint) }));

      try {
        var data = await postJson('/api/cal/zero', { id: joint.id }, 10000);
        var position = data && data.position != null ? data.position : 2048;
        markDone(joint, position);
        progress.done = i + 1;
      } catch (e) {
        busy = false;
        render();
        say(T('partial', {
          done: i,
          total: list.length,
          name: jointName(joint),
          id: joint.id,
          err: errText(e)
        }), 'bad');
        return;
      }
    }

    busy = false;
    if (stopped) {
      render();
      say(T('stopped', { done: progress.done, total: list.length }), 'bad');
      return;
    }
    progress.done = list.length;
    render();
    say(T('done', { total: list.length }), 'ok');
  }

  function install() {
    if (!document.getElementById('joints')) return false;
    installStyle();
    if (!buildButton()) return false;
    render();
    return true;
  }

  function boot() {
    if (install()) return;
    var tries = 0;
    var timer = setInterval(function () {
      tries++;
      if (install() || tries >= 75) clearInterval(timer);
    }, 200);
  }

  window.addEventListener('pagehide', function () {
    stopped = true;
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
