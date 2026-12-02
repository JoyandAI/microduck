/* OpenMicroDuck 控制台 —— 导航栏「教程」按钮
 *
 * 在 header 导航栏里、EN/中文 切换按钮的**左边**插入「教程 / Tutorial」，
 * 点一下进入 /tutorial（教程页：GitHub / 官网图文 / B站视频 / 淘宝店铺 四个入口）。
 *
 * 部署（静态版，2026-11-30 起）：本文件放在 /var/www/web/features/tutorial.js，
 *       四个页面（index / calibrate / servo / logs）和 tutorial.html 各加一行
 *       <script src="/features/tutorial.js"></script> 加载。
 *
 * 位置怎么保证：i18n.js 会把 EN/中文 按钮追加到 header 的 <nav> 末尾，
 *       本脚本在它 DOMContentLoaded 之后执行，把 <a> 插到 #duck-lang-btn 前面；
 *       按钮还没出现就等（MutationObserver + 50ms 轮询，最多 4 秒），
 *       4 秒后仍没有 EN/中文 按钮（没装 i18n）就放到导航栏末尾兜底。
 *
 * 中英文：按钮文字跟随 i18n 的语言，和 9 关机按钮、12 鸭子叫同一套判断：
 *       window.__duckLang → localStorage.duckLang → <html lang> → 浏览器语言。
 *       教程页正文是 .only-zh / .only-en 两份，由 <html lang> 控制显隐，
 *       不往 i18n 词典里加词条，所以**不用改 i18n.js**。
 */
(function () {
  'use strict';

  if (window.__duckTutorialLoaded) return;
  window.__duckTutorialLoaded = true;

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

  function isTutorialPage() {
    var p = location.pathname || '/';
    if (p.length > 1) p = p.replace(/\/+$/, '');
    return p === '/tutorial' || p === '/tutorial.html';
  }

  var TUT = isTutorialPage();

  /* 教程页正文有中文/英文两份，靠 <html lang> 显隐。在 head 里就把 lang 定下来，
     中文页面（i18n 中文模式不改 lang）也能立刻显示对的那一份，不会闪。 */
  if (TUT) {
    try { document.documentElement.setAttribute('lang', EN ? 'en' : 'zh-CN'); } catch (e) {}
    try { document.title = EN ? 'Tutorial · OpenMicroDuck' : '教程 · OpenMicroDuck'; } catch (e) {}
  }

  function label() { return EN ? 'Tutorial' : '教程'; }

  function tip() {
    return EN
      ? 'Tutorials: GitHub source, official guide, Bilibili videos, Taobao shop'
      : '教程：GitHub 源码 / 官网图文 / B站视频 / 淘宝店铺';
  }

  function addLink(force) {
    var nav = document.querySelector('header nav') || document.querySelector('nav');
    if (!nav) return false;
    if (document.getElementById('duck-tutorial-btn')) return true;

    var langBtn = document.getElementById('duck-lang-btn');
    if (!langBtn && !force) return false;

    var a = document.createElement('a');
    a.id = 'duck-tutorial-btn';
    a.href = '/tutorial';
    a.textContent = label();
    a.title = tip();
    if (TUT) a.setAttribute('aria-current', 'page');

    if (langBtn && langBtn.parentNode === nav) {
      nav.insertBefore(a, langBtn);          /* 教程 在 EN/中文 左边 */
    } else {
      nav.appendChild(a);                    /* 没装 i18n 时兜底 */
    }
    return true;
  }

  function boot() {
    if (addLink(false)) return;

    /* EN/中文 按钮是 i18n.js 在 DOMContentLoaded 时插的；正常情况这里已经就绪。
       真没等到（i18n 缺失/加载失败）就轮询 4 秒，最后插到导航栏末尾。 */
    var done = false;
    var mo = null;
    var timer = null;
    var tries = 0;

    function stop() {
      done = true;
      if (mo) { mo.disconnect(); mo = null; }
      if (timer) { clearInterval(timer); timer = null; }
    }

    function attempt(force) {
      if (done) return;
      if (addLink(force)) stop();
    }

    if (window.MutationObserver) {
      mo = new MutationObserver(function () { attempt(false); });
      mo.observe(document.documentElement, { childList: true, subtree: true });
    }

    timer = setInterval(function () {
      tries++;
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
