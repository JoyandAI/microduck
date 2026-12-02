/* OpenMicroDuck 标定页 —— 去掉「保存为默认站姿」按钮（v1，2026-11-19）
 *
 * 做法：脚本在 <head> 里先注入一条 CSS，把 #save-home 直接隐藏（避免闪一下），
 *       DOM 就绪后再把按钮从页面里删掉。按钮的 onclick 由 webd 的
 *       calibrate.js 绑定，删掉按钮就不会再触发 /api/cal/home。
 *
 * 不碰 0 位、不碰 policy.home、不改其它按钮。
 * 中英文都生效；只是去掉一个按钮，不需要翻译。
 */
(function () {
  'use strict';

  if (window.__duckRemoveSaveLoaded) return;

  /* 只在标定页生效 */
  if (!/^\/calibrate\/?$/.test(location.pathname)) return;
  window.__duckRemoveSaveLoaded = true;

  /* 先隐藏，避免页面渲染出来又消失 */
  var style = document.createElement('style');
  style.id = 'duck-remove-save-style';
  style.textContent = '#save-home{display:none!important}';
  (document.head || document.documentElement).appendChild(style);

  function removeSave() {
    var btn = document.getElementById('save-home');
    if (btn) {
      /* 只隐藏，不删 DOM：webd 的 calibrate.js 还会给 #save-home 绑 onclick，
         删掉会变成 null.onclick 报错。display:none 已经看不见也点不到。 */
      btn.style.display = 'none';
      btn.setAttribute('aria-hidden', 'true');
      btn.disabled = true;
      btn.tabIndex = -1;
    }
    window.__duckSaveRemoved = true;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', removeSave);
  } else {
    removeSave();
  }
  /* 防止 webd/别的脚本后插；13 的 400ms/1600ms 也会跑，但不会再加回来 */
  setTimeout(removeSave, 400);
  setTimeout(removeSave, 1600);
})();
