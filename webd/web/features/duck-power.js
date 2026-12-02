/* OpenMicroDuck 控制台 —— 导航栏关机按钮
 *
 * 在 header 的导航栏里、EN/中文 切换按钮右边加一个「关机 / Power off」按钮。
 * 点按钮只打开确认框，再点「确认关机」才会执行；确认后请求板子上的
 * duck-powerd，由它以 root 身份执行 systemctl poweroff（等价于 sudo poweroff）。
 *
 * 安装：同目录 install.sh 会把本文件放到 /var/www/duck/duck-power.js，
 *       并让 nginx 在 <main> 前注入 <script src=/duck-power.js>。
 *       四个页面都有导航栏，所以四个页面都会出现这个按钮。
 *
 * 中英文：跟随 7 的 EN/中文 设置：
 *       window.__duckLang → localStorage.duckLang → <html lang> → 浏览器语言。
 */
(function () {
  'use strict';

  if (window.__duckPowerLoaded) return;
  window.__duckPowerLoaded = true;

  var CONFIRM_WORD = 'POWEROFF';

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
    button: ['关机', 'Power off'],
    buttonTitle: ['关闭开发板电源', 'Power off the board'],
    modalTitle: ['确认关机', 'Confirm power off'],
    modalBody: [
      '这一步会执行 sudo poweroff，关闭开发板。请先停止机器人动作并保存数据；如果正在标定，也会立即中断。',
      'This runs sudo poweroff and shuts down the board. Stop the robot and save your work first; an ongoing calibration will also be interrupted.'
    ],
    modalWarn: [
      '如果机器人正在站立，断电后会倒下，请先让它坐下或扶住。',
      'If the robot is standing, it will fall when power is cut; sit it down or hold it first.'
    ],
    modalHint: [
      '点「确认关机」后立即执行，页面会断开。',
      'Press Power off to shut down immediately; this page will disconnect.'
    ],
    cancel: ['取消', 'Cancel'],
    confirm: ['确认关机', 'Power off'],
    powering: ['正在关机…', 'Powering off…'],
    sent: [
      '命令已发送。开发板电源灯熄灭后即可断电；下次使用需要重新上电。',
      'Command sent. Wait for the power LED to go out; power the board on again to use it.'
    ],
    fail: ['关机请求失败：', 'Power-off request failed: '],
    lost: [
      '连接中断，开发板可能正在关机。请看电源灯确认。',
      'Connection lost. The board may be powering off; check the power LED.'
    ],
    close: ['关闭', 'Close']
  };

  function T(key) {
    var pair = TXT[key] || [key, key];
    return pair[EN ? 1 : 0];
  }

  function installStyle() {
    if (document.getElementById('duck-power-style')) return;
    var style = document.createElement('style');
    style.id = 'duck-power-style';
    style.textContent =
      'header nav{flex-wrap:wrap}' +
      '.duck-power-btn{font:inherit;color:var(--danger);background:var(--card);' +
      'border:1px solid color-mix(in srgb,var(--danger) 45%,var(--line));border-radius:8px;' +
      'padding:.35rem .7rem;box-shadow:var(--shadow);cursor:pointer;white-space:nowrap;font-weight:600}' +
      '.duck-power-btn:hover{background:color-mix(in srgb,var(--danger) 9%,var(--card));' +
      'filter:brightness(1.03)}' +
      '.duck-power-mask{position:fixed;inset:0;z-index:10000;background:rgba(0,0,0,.55);' +
      'display:flex;align-items:center;justify-content:center;padding:1rem}' +
      '.duck-power-dialog{width:min(31rem,100%);background:var(--card);color:var(--ink);' +
      'border:1px solid var(--line);border-radius:12px;padding:1rem 1.1rem;' +
      'box-shadow:0 12px 40px rgba(0,0,0,.35)}' +
      '.duck-power-dialog h2{margin:0 0 .55rem;font-size:1.15rem}' +
      '.duck-power-dialog p{margin:.35rem 0;font-size:14px;line-height:1.5}' +
      '.duck-power-warn{color:var(--danger)}' +
      '.duck-power-hint{margin:.8rem 0 0;color:var(--muted);font-size:13px}' +
      '.duck-power-status{min-height:1.4em;margin:.5rem 0 0;font-size:13px}' +
      '.duck-power-status.bad{color:var(--danger)}' +
      '.duck-power-status.ok{color:var(--ok)}' +
      '.duck-power-actions{display:flex;gap:.5rem;justify-content:flex-end;margin-top:.9rem}' +
      '.duck-power-confirm{background:var(--danger);color:#fff;border-color:transparent;font-weight:600}' +
      '@media(max-width:720px){header nav{flex:1 1 100%;flex-wrap:wrap}}' +
      '@media(max-width:640px){.duck-power-actions{flex-direction:column}' +
      '.duck-power-actions button{width:100%}}';
    (document.head || document.documentElement).appendChild(style);
  }

  function buildButton(force) {
    if (document.getElementById('duck-power-btn')) return true;
    var nav = document.querySelector('header nav') || document.querySelector('nav');
    if (!nav) return false;
    var langButton = document.getElementById('duck-lang-btn');
    if (!langButton && !force) return false;

    installStyle();

    var button = document.createElement('button');
    button.type = 'button';
    button.id = 'duck-power-btn';
    button.className = 'duck-power-btn';
    button.textContent = T('button');
    button.title = T('buttonTitle');
    button.setAttribute('aria-label', T('buttonTitle'));
    button.addEventListener('click', openDialog);

    if (langButton && langButton.parentNode === nav) {
      nav.insertBefore(button, langButton.nextSibling);
    } else {
      nav.appendChild(button);
    }
    return true;
  }

  function postShutdown() {
    return fetch('/api/power/shutdown', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-duck-power': '1'
      },
      body: JSON.stringify({ confirm: CONFIRM_WORD })
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok || data.ok === false) {
          var err = new Error((data && data.error) || ('HTTP ' + res.status));
          err.http = true;
          throw err;
        }
        return data;
      });
    });
  }

  function openDialog() {
    if (document.getElementById('duck-power-mask')) return;

    var overlay = document.createElement('div');
    overlay.id = 'duck-power-mask';
    overlay.className = 'duck-power-mask';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'duck-power-dialog-title');

    var dialog = document.createElement('div');
    dialog.className = 'duck-power-dialog';

    var title = document.createElement('h2');
    title.id = 'duck-power-dialog-title';
    title.textContent = T('modalTitle');

    var body = document.createElement('p');
    body.textContent = T('modalBody');

    var warn = document.createElement('p');
    warn.className = 'duck-power-warn';
    warn.textContent = T('modalWarn');

    var hint = document.createElement('p');
    hint.className = 'duck-power-hint';
    hint.textContent = T('modalHint');

    var status = document.createElement('p');
    status.className = 'duck-power-status';
    status.setAttribute('aria-live', 'polite');

    var actions = document.createElement('div');
    actions.className = 'duck-power-actions';

    var cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.id = 'duck-power-cancel';
    cancel.className = 'duck-power-cancel';
    cancel.textContent = T('cancel');

    var confirm = document.createElement('button');
    confirm.type = 'button';
    confirm.id = 'duck-power-confirm';
    confirm.className = 'duck-power-confirm';
    confirm.textContent = T('confirm');

    var busy = false;

    function close() {
      if (busy) return;
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
      overlay.remove();
    }

    function onKey(ev) {
      if (ev.key === 'Escape') close();
    }

    function submit() {
      if (busy) return;

      busy = true;
      cancel.disabled = true;
      confirm.disabled = true;
      status.className = 'duck-power-status';
      status.textContent = T('powering');

      postShutdown().then(function () {
        status.className = 'duck-power-status ok';
        status.textContent = T('sent');
        cancel.textContent = T('close');
        cancel.disabled = true;
        /* 板子一般几秒内就断了；如果没断，至少让用户能关掉这个框 */
        setTimeout(function () {
          busy = false;
          cancel.textContent = T('close');
          cancel.disabled = false;
        }, 5000);
      }).catch(function (err) {
        if (err && err.http) {
          status.className = 'duck-power-status bad';
          status.textContent = T('fail') + (err.message || '');
          busy = false;
          cancel.disabled = false;
          confirm.disabled = false;
        } else {
          status.className = 'duck-power-status bad';
          status.textContent = T('lost');
          busy = false;
          confirm.disabled = true;
          cancel.textContent = T('close');
          cancel.disabled = false;
        }
      });
    }

    cancel.addEventListener('click', close);
    confirm.addEventListener('click', submit);
    overlay.addEventListener('click', function (ev) {
      if (ev.target === overlay) close();
    });
    dialog.addEventListener('click', function (ev) { ev.stopPropagation(); });

    actions.appendChild(cancel);
    actions.appendChild(confirm);
    dialog.appendChild(title);
    dialog.appendChild(body);
    dialog.appendChild(warn);
    dialog.appendChild(hint);
    dialog.appendChild(status);
    dialog.appendChild(actions);
    overlay.appendChild(dialog);
    document.body.appendChild(overlay);
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKey);
    /* 默认焦点放在“取消”上，避免回车直接关机 */
    setTimeout(function () { cancel.focus(); }, 0);
  }

  function boot() {
    if (buildButton(false)) return;

    /* 导航栏是页面自己的 JS 渲染出来的：用 MutationObserver 一出现就插，
       再配合 50ms 轮询兜底。这样刷新后「关机」几乎立刻可见，
       不再像旧版那样要等最多 2 秒。 */
    var done = false;
    var mo = null;
    var timer = null;

    function stop() {
      done = true;
      if (mo) { mo.disconnect(); mo = null; }
      if (timer) { clearInterval(timer); timer = null; }
    }

    function attempt(force) {
      if (done) return;
      if (buildButton(force)) stop();
    }

    if (window.MutationObserver) {
      mo = new MutationObserver(function () { attempt(false); });
      mo.observe(document.documentElement, { childList: true, subtree: true });
    }

    var tries = 0;
    timer = setInterval(function () {
      tries++;
      /* 等 i18n.js 把 EN/中文 按钮插进导航栏；最多等 4 秒，之后插到导航栏末尾 */
      attempt(tries >= 80);
      if (tries >= 80) stop();
    }, 50);

    attempt(false);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
