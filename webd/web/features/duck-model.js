/* OpenMicroDuck 8090 控制台 · 「3D 模型」区块（2026-11-20）
 *
 * 标定页（/calibrate）「关节」和「摄像头」两个框中间：用 openmicroduck.fbx 转出来的
 * duck.glb 显示整只鸭子，15 个舵机按 10–14 / 20–24 / 30–34 打编号，点编号会定位到
 * 上面「关节」里对应的那一行（控制页的关节表也认，PAGES 里加 '/' 即可）。
 *
 * 性能约定（不能让 8090 打不开、加载慢）：
 *   - 本文件只有 22 KB（gzip 7.6 KB），注入后马上建 DOM，不建 WebGL、不下载模型；
 *   - 模型和渲染引擎（three.js 打包，约 616 KB，gzip 后 157 KB）只在区块滚进
 *     视口前 120px、且页面 load 完、浏览器空闲时才按需加载，首屏完全不受影响；
 *   - 加载前先显示一张 11 KB 的静态海报，慢网络也不白屏；WebGL 不可用就留在海报；
 *   - 离开视口、页面切到后台就停掉渲染循环，不一直烧 GPU；
 *   - 资源带版本号和 immutable 缓存，第二次打开不再下载。
 *
 * 安装：install.sh 把本文件放到 /var/www/duck/duck-model.js，模型资源放到
 *       /var/www/duck/duck-model/，nginx 在 <main> 前注入 <script src=/duck-model.js>。
 */
(function () {
  'use strict';

  if (window.__duckModel3d) return;
  window.__duckModel3d = true;

  /* 控制台整页铺满：≥1080 px 时「控制 / 标定 / 舵机 / 日志」四个页面都按窗口宽度显示，
     不再只有标定页宽、其它页居中 1080——否则切页面时标题、导航和按钮会左右跳。
     在脚本执行时（<main> 还没解析）就把 <style> 挂上去，首屏直接铺满，不会先居中再变宽。
     <1080（手机/平板）媒体查询不生效，main 还是原来的 1080 以内。 */
  (function installWideCss() {
    if (document.getElementById('duck-wide-style')) return;
    var st = document.createElement('style');
    st.id = 'duck-wide-style';
    st.textContent = '@media (min-width:1080px){main,main.logs-page{max-width:none;width:100%}}';
    (document.head || document.documentElement).appendChild(st);
  })();

  var BASE = '/duck-model';
  var VER = '?v=6';
  var ENGINE_URL = BASE + '/three-viewer.js' + VER;
  var MODEL_URL = BASE + '/duck.glb' + VER;
  var POSTER_URL = BASE + '/duck-poster.webp' + VER;
  /* 放在哪个页面：标定页 /calibrate。想同时放到控制页，把 '/' 也加进来。 */
  var PAGES = ['/calibrate'];
  /* 给排错用：控制台里 window.__duckModelVersion 能看出来浏览器跑的是哪版 */
  window.__duckModelVersion = '2026-11-23d';

  /* 舵机编号 → 模型上的位置（模型已归一化：中心在原点，最长边 = 1）
   * [x, y, z, id, 编号偏置x, 偏置y, 偏置z]：偏置让编号待在对应零件的外侧，
   * 转视角时跟着零件走，不会挤成一团。
   * 11/21/23/32/33/34 的偏置是照着默认视角调过的：编号落在外壳外面，
   * 不会压在模型上（11/21 原来正好压在舵机方块上）。 */
  var ANCHORS = [
    [-0.08242, -0.05289, 0.06612, 10, 0, 0, 0.16],
    [-0.05401, -0.19116, 0.06612, 11, 0, -0.12, 0.001],
    [-0.08999, -0.16275, 0.2025, 12, 0, 0, 0.16],
    [-0.19711, -0.21768, 0.20818, 13, 0, 0, 0.16],
    [-0.19711, -0.37678, 0.18924, 14, 0, 0, 0.16],
    [-0.08242, -0.05289, -0.06647, 20, 0, 0, -0.177],
    [-0.05401, -0.19116, -0.06647, 21, 0, -0.128, 0.002],
    [-0.08999, -0.16275, -0.20853, 22, 0, 0, -0.183],
    [-0.19711, -0.21768, -0.20853, 23, 0, -0.07, -0.26],
    [-0.19711, -0.37678, -0.18959, 24, 0, 0, -0.237],
    [0.02176, 0.05478, -0.00017, 30, 0, -0.02, -0.15],
    [0.02176, 0.18737, -0.00017, 31, 0, 0.04, -0.15],
    [0.02176, 0.34152, 0.02824, 32, 0, 0.185, 0.17],
    [-0.10098, 0.34152, 0.02824, 33, -0.13, 0.09, 0.10],
    [0.05055, 0.35288, -0.09677, 34, 0.13, 0.06, -0.21]
  ];
  var COLOR = {
    right: ['#2b6cb0', '#6db3ea'],
    left: ['#1f8a5b', '#52c08c'],
    head: ['#d97706', '#f0a33c']
  };

  function chainOf(id) {
    return id >= 30 ? 'head' : id >= 20 ? 'left' : 'right';
  }

  /* ---------------- 语言 ---------------- */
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
  var EN = detectLang() === 'en';
  function tr(zh, en) {
    return EN ? en : zh;
  }

  var T = {
    title: tr('3D 模型', '3D model'),
    labelsHide: tr('隐藏标签', 'Hide labels'),
    labelsShow: tr('显示标签', 'Show labels'),
    labelsTitle: tr('把 15 个舵机编号都收起来，只看模型', 'Hide all 15 servo tags to see the model'),
    labelsTitleShow: tr('把 15 个舵机编号显示出来', 'Show all 15 servo tags'),
    xray: tr('透视', 'X-ray'),
    solid: tr('实体', 'Solid'),
    spin: tr('自转', 'Spin'),
    spinOff: tr('停转', 'Stop'),
    reset: tr('重置', 'Reset'),
    legend: tr('舵机编号', 'Servo numbers'),
    right: tr('右腿 10–14', 'Right leg 10–14'),
    left: tr('左腿 20–24', 'Left leg 20–24'),
    head: tr('头颈 30–34', 'Head 30–34'),
    tip: tr(
      '拖动可以转视角，滚轮或双指缩放。点数字会跳到「关节」里对应的那一行；点右上角「隐藏标签」可以收起全部数字，再看模型。',
      'Drag to orbit, scroll or pinch to zoom. Tap a number to jump to that joint row; "Hide labels" hides all tags.'
    ),
    load: tr('3D 加载中…', 'Loading 3D…'),
    load3d: tr('加载 3D', 'Load 3D'),
    save: tr('开了省流量，点这里再加载 3D', 'Data saver is on — tap to load 3D'),
    fail: tr('3D 没加载出来', '3D failed to load'),
    retry: tr('重试', 'Retry'),
    nogl: tr('这台设备的浏览器不支持 WebGL，先看静态图。', 'This browser has no WebGL; showing the still image.'),
    aria: tr('3D 模型，可拖动旋转', '3D model, drag to rotate')
  };

  var root = null;
  var stage = null;
  var layer = null;
  var poster = null;
  var statusBox = null;
  var statusText = null;
  var retryBtn = null;
  var badges = {};
  var viewer = null;
  var state = 'idle'; // idle | loading | ready | failed
  var xray = false; // 默认实体：模型用的是 FBX 原色，半透明外壳会把它盖灰
  var spinning = false;
  var labelsOn = true;
  var selectedId = null;
  try {
    if (localStorage.getItem('duck3dLabels') === '0') labelsOn = false;
  } catch (e) {}
  var engineTimer = 0;
  var visIO = null;

  function css() {
    var style = document.createElement('style');
    style.id = 'duck-model-style';
    style.textContent = [
      '#duck-model .dm-head{display:flex;align-items:center;gap:.5rem;flex-wrap:wrap;margin-bottom:.7rem}',
      '#duck-model .dm-head h2{margin:0;flex:1;font-size:.95rem}',
      '#duck-model .dm-tools{display:flex;gap:.35rem;flex-wrap:wrap}',
      '#duck-model .dm-tools button{font-size:12px;padding:.18rem .62rem;border-radius:7px;line-height:1.5}',
      '#duck-model .dm-tools button[aria-pressed="true"]{border-color:var(--accent,#1b6cb5);color:var(--accent,#1b6cb5);',
      'background:color-mix(in srgb,var(--accent,#1b6cb5) 12%,var(--card,#f7fbff))}',
      '#duck-model .dm-body{display:grid;grid-template-columns:minmax(0,1fr) 208px;gap:.85rem;align-items:stretch}',
      '.dm-stage{position:relative;height:420px;border-radius:10px;border:1px solid var(--line,#d7e2ee);overflow:hidden;',
      'background:radial-gradient(115% 85% at 50% 34%,#ffffff 0%,#eff5fc 52%,#e3ecf7 100%);',
      'touch-action:pan-y;user-select:none;-webkit-user-select:none}',
      '.dm-stage::before{content:"";position:absolute;inset:0;pointer-events:none;opacity:.5;',
      'background-image:radial-gradient(circle,rgba(20,32,51,.11) 1px,transparent 1.1px);background-size:22px 22px}',
      '.dm-stage::after{content:"";position:absolute;inset:0;pointer-events:none;border-radius:10px;',
      'box-shadow:inset 0 0 42px 10px rgba(20,32,51,.055)}',
      '.dm-canvas{position:absolute;inset:0;width:100%;height:100%;display:block}',
      '.dm-poster{position:absolute;top:0;left:50%;height:100%;width:auto;transform:translateX(-50%);',
      'pointer-events:none;transition:opacity .28s ease}',
      '.dm-stage.dm-ready .dm-poster{opacity:0}',
      '.dm-labels{position:absolute;inset:0;pointer-events:none;z-index:2;transition:opacity .25s}',
      '.dm-labels.dm-off,.dm-labels.dm-hide{opacity:0}',
      '.dm-labels.dm-hide .dm-badge{pointer-events:none}',
      '.dm-badge{position:absolute;left:0;top:0;width:22px;height:22px;border-radius:50%;',
      'border:2px solid var(--c,#2b6cb0);background:var(--card,#f7fbff);',
      'color:var(--c,#2b6cb0);font:700 10.5px/18px "Segoe UI",sans-serif;text-align:center;',
      'padding:0;cursor:pointer;pointer-events:auto;box-shadow:0 1px 4px rgba(15,30,50,.32);',
      'transition:opacity .2s;will-change:transform;z-index:2;',
      'transform:translate(var(--tx,0px),var(--ty,0px)) scale(var(--s,1))}',
      '.dm-badge:hover,.dm-badge:focus-visible{--s:1.18}',
      '.dm-badge.dm-sel{--s:1.16;background:var(--c,#2b6cb0);color:#fff;border-color:#fff;',
      'box-shadow:0 0 0 2px var(--c,#2b6cb0),0 0 0 5px color-mix(in srgb,var(--c,#2b6cb0) 22%,transparent),',
      '0 2px 10px rgba(15,30,50,.45)}',
      '.dm-lead.dm-sel{opacity:1;height:2px}',
      '.dm-dot.dm-sel{opacity:1;box-shadow:0 0 0 3px color-mix(in srgb,var(--c,#2b6cb0) 32%,transparent)}',
      /* 选中一颗时，其余编号/引线/圆点淡下去，层次分明 */
      '.dm-labels.dm-has-sel .dm-badge{opacity:.32}',
      '.dm-labels.dm-has-sel .dm-badge.dm-sel,.dm-labels.dm-has-sel .dm-badge:hover{opacity:1}',
      '.dm-labels.dm-has-sel .dm-lead{opacity:.16;transition:opacity .2s}',
      '.dm-labels.dm-has-sel .dm-lead.dm-sel{opacity:1}',
      '.dm-labels.dm-has-sel .dm-dot{opacity:.18;transition:opacity .2s}',
      '.dm-labels.dm-has-sel .dm-dot.dm-sel{opacity:1}',
      '.dm-badge.dm-back{opacity:.42}',
      '.dm-lead{position:absolute;left:0;top:0;height:1px;transform-origin:0 50%;pointer-events:none;opacity:.6;',
      'background:var(--c,#2b6cb0);z-index:1}',
      '.dm-dot{position:absolute;left:0;top:0;width:5px;height:5px;margin:-2.5px 0 0 -2.5px;border-radius:50%;',
      'pointer-events:none;opacity:.85;background:var(--c,#2b6cb0);z-index:1}',
      '.dm-status{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);z-index:3;',
      'display:none;align-items:center;gap:.5rem;padding:.45rem .85rem;border-radius:99px;',
      'background:color-mix(in srgb,var(--card,#f7fbff) 88%,transparent);border:1px solid var(--line,#d7e2ee);',
      'font-size:13px;color:var(--muted,#5a6d82);backdrop-filter:blur(4px)}',
      '.dm-status.dm-on{display:flex}',
      '.dm-status.dm-fail{flex-direction:column;border-radius:12px;padding:.7rem .9rem;text-align:center;color:var(--ink,#142033)}',
      '.dm-status.dm-fail .dm-retry{margin-top:.4rem}',
      '.dm-status.dm-fail .dm-spin{display:none}',
      '.dm-spin{width:13px;height:13px;border-radius:50%;border:2px solid color-mix(in srgb,var(--accent,#1b6cb5) 30%,transparent);',
      'border-top-color:var(--accent,#1b6cb5);animation:dm-spin .8s linear infinite}',
      '@keyframes dm-spin{to{transform:rotate(360deg)}}',
      '.dm-side{display:flex;flex-direction:column;gap:.55rem;font-size:13px;color:var(--muted,#5a6d82);min-width:0}',
      '.dm-side h3{margin:0;font-size:12px;font-weight:600;color:var(--muted,#5a6d82)}',
      '.dm-legend{list-style:none;margin:0;padding:0;display:grid;gap:.32rem}',
      '.dm-legend li{display:flex;align-items:center;gap:.45rem;color:var(--ink,#142033)}',
      '.dm-legend i{width:10px;height:10px;border-radius:3px;background:var(--c,#888);flex:none}',
      '.dm-tip{margin:0;line-height:1.55}',
      '.dm-tip b{color:var(--ink,#142033);font-weight:600}',
      'tr.dm-hit>td{background:color-mix(in srgb,var(--accent,#1b6cb5) 16%,transparent)}',
      'tr.dm-hit>td:first-child{box-shadow:inset 3px 0 0 var(--accent,#1b6cb5)}',
      '.cal-row.dm-hit{background:color-mix(in srgb,var(--accent,#1b6cb5) 16%,var(--card,#f7fbff));',
      'box-shadow:inset 3px 0 0 var(--accent,#1b6cb5)}',
      /* 宽屏：模型在左、标定列表在右；窄屏还是上下堆叠 */
      '.dm-split{display:grid;grid-template-columns:1fr;gap:1rem;align-items:start}',
      '@media (min-width:1080px){',
      /* 电脑端整页铺满：不再把 main 卡在 1560 px，2560 屏上也不会左右空一大片；
         手机端（<1080）完全不受影响，还是 1080 以内居中。 */
      'main.dm-wide{max-width:none;width:100%}',
      '.dm-split{grid-template-columns:minmax(0,0.84fr) minmax(0,1.16fr)}',
      '.dm-split>.dm-joint-sec{order:2;min-width:0}',
      '.dm-split>#duck-model{order:1;position:sticky;top:10px;align-self:start;min-width:0}',
      '.dm-split #duck-model .dm-body{grid-template-columns:1fr}',
      /* 大屏上模型跟着长高，不然 2K/4K 会变成一条很扁的长条 */
      '.dm-split .dm-stage{height:clamp(420px,58vh,760px)}',
      '.dm-split .dm-side{flex-direction:row;flex-wrap:wrap;align-items:center;gap:.35rem .9rem}',
      '.dm-split .dm-side h3{display:none}',
      '.dm-split .dm-legend{display:flex;gap:.9rem}',
      '.dm-split .dm-tip{width:100%}',
      '}',
      '@media (max-width:800px){',
      '#duck-model .dm-body{grid-template-columns:1fr}',
      '.dm-stage{height:330px}',
      '.dm-side{flex-direction:row;flex-wrap:wrap;align-items:center;gap:.4rem 1rem}',
      '.dm-side h3{display:none}',
      '.dm-legend{display:flex;gap:.9rem}',
      '.dm-tip{width:100%}',
      '}',
      '@media (max-width:420px){.dm-stage{height:290px}}',
      '@media (prefers-color-scheme:dark){',
      '.dm-stage{background:radial-gradient(115% 85% at 50% 34%,#1b2a3a 0%,#111d29 55%,#0b141d 100%)}',
      '.dm-stage::before{opacity:.35;background-image:radial-gradient(circle,rgba(230,238,248,.14) 1px,transparent 1.1px)}',
      '.dm-stage::after{box-shadow:inset 0 0 42px 10px rgba(0,0,0,.35)}',
      '.dm-badge{border-color:var(--cd,#6db3ea);color:var(--cd,#6db3ea)}',
      '.dm-lead,.dm-dot{background:var(--cd,#6db3ea)}',
      '.dm-legend i{background:var(--cd,#888)}',
      '}'
    ].join('\n');
    document.head.appendChild(style);
  }

  function build() {
    root = document.createElement('section');
    root.id = 'duck-model';
    root.innerHTML = [
      '<div class="dm-head">',
      '<h2>' + T.title + '</h2>',
      '<div class="dm-tools">',
      '<button type="button" id="dm-labels-toggle" aria-pressed="true">' + T.labelsHide + '</button>',
      '<button type="button" id="dm-xray" aria-pressed="' + (xray ? 'true' : 'false') + '">' +
        (xray ? T.xray : T.solid) + '</button>',
      '<button type="button" id="dm-spin" aria-pressed="false">' + T.spin + '</button>',
      '<button type="button" id="dm-reset">' + T.reset + '</button>',
      '</div></div>',
      '<div class="dm-body">',
      '<div class="dm-stage" id="dm-stage" aria-label="' + T.aria + '">',
      '<img class="dm-poster" id="dm-poster" src="' + POSTER_URL + '" alt="" width="795" height="420" ',
      'loading="lazy" decoding="async">',
      '<div class="dm-labels dm-off" id="dm-labels"></div>',
      '<div class="dm-status" id="dm-status"><i class="dm-spin"></i><span id="dm-status-text">' + T.load + '</span>',
      '<button type="button" class="dm-retry" id="dm-retry" style="display:none">' + T.retry + '</button></div>',
      '</div>',
      '<aside class="dm-side">',
      '<h3>' + T.legend + '</h3>',
      '<ul class="dm-legend">',
      '<li><i style="--c:' + COLOR.right[0] + ';--cd:' + COLOR.right[1] + '"></i>' + T.right + '</li>',
      '<li><i style="--c:' + COLOR.left[0] + ';--cd:' + COLOR.left[1] + '"></i>' + T.left + '</li>',
      '<li><i style="--c:' + COLOR.head[0] + ';--cd:' + COLOR.head[1] + '"></i>' + T.head + '</li>',
      '</ul>',
      '<p class="dm-tip">' + T.tip + '</p>',
      '</aside>',
      '</div>'
    ].join('');
    stage = root.querySelector('#dm-stage');
    layer = root.querySelector('#dm-labels');
    poster = root.querySelector('#dm-poster');
    statusBox = root.querySelector('#dm-status');
    statusText = root.querySelector('#dm-status-text');
    retryBtn = root.querySelector('#dm-retry');

    ANCHORS.forEach(function (a) {
      var id = a[3];
      var c = COLOR[chainOf(id)];
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'dm-badge';
      b.id = 'dm-badge-' + id;
      b.textContent = String(id);
      b.style.setProperty('--c', c[0]);
      b.style.setProperty('--cd', c[1]);
      b.setAttribute('aria-label', 'ID ' + id);
      b.addEventListener('click', function () {
        pick(id);
      });
      b.addEventListener('pointerenter', function () {
        var row = findRow(id);
        if (row && row.children[0]) b.title = row.children[0].textContent.trim() + ' · ID ' + id;
      });
      layer.appendChild(b);
      var lead = document.createElement('i');
      lead.className = 'dm-lead';
      lead.style.setProperty('--c', c[0]);
      lead.style.setProperty('--cd', c[1]);
      layer.appendChild(lead);
      var dot = document.createElement('i');
      dot.className = 'dm-dot';
      dot.style.setProperty('--c', c[0]);
      dot.style.setProperty('--cd', c[1]);
      layer.appendChild(dot);
      badges[id] = { btn: b, lead: lead, dot: dot };
    });

    root.querySelector('#dm-labels-toggle').addEventListener('click', function () {
      labelsOn = !labelsOn;
      applyLabels();
      try {
        localStorage.setItem('duck3dLabels', labelsOn ? '1' : '0');
      } catch (e) {}
    });
    root.querySelector('#dm-xray').addEventListener('click', function () {
      xray = !xray;
      this.textContent = xray ? T.xray : T.solid;
      this.setAttribute('aria-pressed', xray ? 'true' : 'false');
      if (viewer) viewer.setXray(xray);
    });
    root.querySelector('#dm-spin').addEventListener('click', function () {
      spinning = !spinning;
      this.textContent = spinning ? T.spinOff : T.spin;
      this.setAttribute('aria-pressed', spinning ? 'true' : 'false');
      if (viewer) viewer.setAutoRotate(spinning);
    });
    root.querySelector('#dm-reset').addEventListener('click', function () {
      if (viewer) viewer.reset();
    });
    retryBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      retry();
    });
    applyLabels();

    var main = document.querySelector('main');
    var cam = document.getElementById('duck-camera');
    if (cam && cam.parentNode === main) main.insertBefore(root, cam);
    else main.appendChild(root);

    /* 电脑端（宽屏）把「关节」和 3D 摆成左右两栏：模型在左、标定列表在右，
       边看模型边调；窄屏还是上下堆叠（模型在下，和以前一样）。 */
    var joints = document.getElementById('joints');
    var jsec = joints && joints.closest ? joints.closest('section') : null;
    if (jsec && jsec.parentNode === main) {
      main.classList.add('dm-wide');
      var wrap = document.createElement('div');
      wrap.className = 'dm-split';
      wrap.id = 'duck-split';
      main.insertBefore(wrap, jsec);
      jsec.classList.add('dm-joint-sec');
      wrap.appendChild(jsec);
      wrap.appendChild(root);
    }
  }

  /* 「隐藏标签 / 显示标签」按钮：收起或显示 15 个数字标签（连同引线和小圆点） */
  function applyLabels() {
    if (layer) layer.classList.toggle('dm-hide', !labelsOn);
    var btn = root && root.querySelector('#dm-labels-toggle');
    if (btn) {
      btn.textContent = labelsOn ? T.labelsHide : T.labelsShow;
      btn.setAttribute('aria-pressed', labelsOn ? 'true' : 'false');
      btn.title = labelsOn ? T.labelsTitle : T.labelsTitleShow;
    }
  }

  /* 编号对应的「关节」行：标定页是 .cal-row（ID 在第二个 span 里），
   * 控制页是 #joints 表（ID 在第二列）。两种都认。 */
  function findRow(id) {
    var want = String(id);
    var rows = document.querySelectorAll('#joints .cal-row');
    for (var i = 0; i < rows.length; i++) {
      var spans = rows[i].querySelectorAll('span');
      for (var k = 0; k < spans.length; k++) {
        if (spans[k].textContent.replace(/\s/g, '') === 'ID' + want) return rows[i];
      }
    }
    rows = document.querySelectorAll('#joints tr');
    for (i = 0; i < rows.length; i++) {
      var cell = rows[i].children[1];
      if (cell && cell.textContent.replace(/\s/g, '') === want) return rows[i];
    }
    return null;
  }

  /* 点编号：选中它（自己高亮），滚到「关节」里对应的那一行并保持高亮；再点同一个取消 */
  function pick(id) {
    selectedId = selectedId === id ? null : id;
    applySelection();
    if (selectedId === null) return;
    if (viewer) viewer.flash(id);
    var hit = findRow(id);
    if (!hit) return;
    var nameEl = hit.querySelector('b') || hit.children[0];
    var name = nameEl ? nameEl.textContent : '';
    revealRow(hit);
    if (name) {
      var b = badges[id] && badges[id].btn;
      if (b) b.title = name + ' · ID ' + id;
    }
  }

  /* 行已经在视口里就别滚（点 20–24 时整页往上跳最烦人）；要滚也只滚最小的一段，
   * 让那一行刚好露出来，不把它硬拉到屏幕中间。 */
  function revealRow(hit) {
    var r = hit.getBoundingClientRect();
    var vh = window.innerHeight || document.documentElement.clientHeight || 800;
    var pad = 16;
    var delta = 0;
    if (r.top < pad) delta = r.top - pad - 8;
    else if (r.bottom > vh - pad) delta = r.bottom - (vh - pad) + 8;
    if (!delta) return;
    /* 差得远（比如手机端列表在上面老远）就直接居中，免得只露出半行 */
    if (Math.abs(delta) > vh * 0.5) delta = (r.top + r.height / 2) - vh / 2;
    try {
      window.scrollBy({ top: delta, behavior: 'smooth' });
    } catch (e) {
      window.scrollBy(0, delta);
    }
  }

  /* 把「选中」状态同步到编号和「关节」行上 */
  function applySelection() {
    var id;
    if (layer) layer.classList.toggle('dm-has-sel', selectedId !== null);
    for (id in badges) {
      if (!Object.prototype.hasOwnProperty.call(badges, id)) continue;
      var on = String(id) === String(selectedId);
      badges[id].btn.classList.toggle('dm-sel', on);
      badges[id].lead.classList.toggle('dm-sel', on);
      badges[id].dot.classList.toggle('dm-sel', on);
      badges[id].btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    var rows = document.querySelectorAll('#joints .cal-row, #joints tr');
    for (var i = 0; i < rows.length; i++) rows[i].classList.remove('dm-hit');
    if (selectedId === null) return;
    var hit = findRow(selectedId);
    if (hit) {
      hit.classList.add('dm-hit');
      clearTimeout(hit._dmTimer);
    }
  }

  /* 把 15 个编号摆在锚点旁边：
   *   1) 每个编号的落点 = 锚点 + 模型空间里的一小段偏置（见 ANCHORS 第 5–7 列），
   *      偏置保证了「编号在零件外侧」，转视角时跟着零件走，不会满屏乱跳；
   *   2) 编号之间互相排开，避免重叠。
   * 想微调某个编号离模型远近，就改它那几个偏置；默认视角下的落点写在
   * code/tools/README.md 里，改完可以照着重算。 */
  function layout(pts) {
    if (!stage || !pts) return;
    var W = stage.clientWidth;
    var H = stage.clientHeight;
    if (!W || !H) return;
    var items = [];
    var i;
    for (i = 0; i < pts.length; i++) {
      var p = pts[i];
      items.push({ id: p.id, ax: p.ax, ay: p.ay, bx: p.x, by: p.y, x: p.x, y: p.y, front: p.front });
    }
    function clamp(it) {
      it.x = Math.max(15, Math.min(W - 15, it.x));
      it.y = Math.max(14, Math.min(H - 14, it.y));
    }
    var R = 25;
    function relax(passes, spring) {
      for (var pass = 0; pass < passes; pass++) {
        if (spring) {
          for (i = 0; i < items.length; i++) {
            items[i].x += (items[i].bx - items[i].x) * spring;
            items[i].y += (items[i].by - items[i].y) * spring;
            clamp(items[i]);
          }
        }
        for (i = 0; i < items.length; i++) {
          for (var j = i + 1; j < items.length; j++) {
            var a = items[i];
            var b = items[j];
            var vx = b.x - a.x;
            var vy = b.y - a.y;
            var dist = Math.sqrt(vx * vx + vy * vy);
            if (dist > R || dist < 0.01) continue;
            var push = (R - dist) * 0.5;
            vx /= dist;
            vy /= dist;
            a.x -= vx * push;
            a.y -= vy * push;
            b.x += vx * push;
            b.y += vy * push;
          }
        }
        for (i = 0; i < items.length; i++) clamp(items[i]);
      }
    }
    relax(36, 0);
    // 左右成对的编号（10/20、11/21、12/22、13/23、14/24）拉平到同一条水平线：
    // 透视会让 ±z 的一对投影出差几像素，画面上看着就不对称了
    var PAIRS = [[10, 20], [11, 21], [12, 22], [13, 23], [14, 24]];
    var byId = {};
    for (i = 0; i < items.length; i++) byId[items[i].id] = items[i];
    for (var pi = 0; pi < PAIRS.length; pi++) {
      var pl = byId[PAIRS[pi][0]];
      var pr = byId[PAIRS[pi][1]];
      if (!pl || !pr) continue;
      var midY = (pl.y + pr.y) / 2;
      pl.y = midY;
      pr.y = midY;
      clamp(pl);
      clamp(pr);
    }
    for (i = 0; i < items.length; i++) {
      var e = items[i];
      var el = badges[e.id];
      if (!el) continue;
      var lx = e.x - e.ax;
      var ly = e.y - e.ay;
      var len = Math.sqrt(lx * lx + ly * ly) || 1;
      el.btn.style.setProperty('--tx', (e.x - 11).toFixed(1) + 'px');
      el.btn.style.setProperty('--ty', (e.y - 11).toFixed(1) + 'px');
      var ang = Math.atan2(ly, lx);
      var startPx = 7;
      var endPx = Math.max(startPx, len - 11);
      el.lead.style.transform = 'translate(' + (e.ax + Math.cos(ang) * startPx).toFixed(1) + 'px,' +
        (e.ay + Math.sin(ang) * startPx).toFixed(1) + 'px) rotate(' + ang.toFixed(3) + 'rad)';
      el.lead.style.width = (endPx - startPx).toFixed(1) + 'px';
      el.dot.style.transform = 'translate(' + e.ax.toFixed(1) + 'px,' + e.ay.toFixed(1) + 'px)';
    }
    if (layer && layer.classList.contains('dm-off')) layer.classList.remove('dm-off');
  }

  function setStatus(kind) {
    if (!statusBox) return;
    if (kind === 'loading') {
      statusBox.className = 'dm-status dm-on';
      statusText.textContent = T.load;
      retryBtn.style.display = 'none';
    } else if (kind === 'save') {
      statusBox.className = 'dm-status dm-on dm-fail';
      statusText.textContent = T.save;
      retryBtn.textContent = T.load3d;
      retryBtn.style.display = '';
    } else if (kind === 'fail') {
      statusBox.className = 'dm-status dm-on dm-fail';
      statusText.textContent = T.fail;
      retryBtn.textContent = T.retry;
      retryBtn.style.display = '';
    } else if (kind === 'nogl') {
      statusBox.className = 'dm-status dm-on dm-fail';
      statusText.textContent = T.nogl;
      retryBtn.style.display = 'none';
    } else {
      statusBox.className = 'dm-status';
    }
  }

  function start() {
    if (state === 'loading' || state === 'ready') return;
    state = 'loading';
    setStatus('loading');
    if (window.Duck3D) {
      makeViewer();
      return;
    }
    var s = document.createElement('script');
    s.src = ENGINE_URL;
    s.async = true;
    s.onload = function () {
      if (!window.Duck3D) {
        fail();
        return;
      }
      makeViewer();
    };
    s.onerror = fail;
    document.head.appendChild(s);
    clearTimeout(engineTimer);
    engineTimer = setTimeout(function () {
      if (state !== 'ready') fail();
    }, 25000);
  }

  function makeViewer() {
    viewer = window.Duck3D.create(stage, {
      url: MODEL_URL,
      anchors: ANCHORS,
      onAnchors: layout,
      onReady: function () {
        state = 'ready';
        setStatus('off');
        stage.classList.add('dm-ready');
        viewer.setXray(xray);
        viewer.start();
        window.__duckModelReady = true;
      },
      onError: function (why) {
        if (why === 'webgl') {
          state = 'failed';
          setStatus('nogl');
        } else {
          fail();
        }
      }
    });
    if (!viewer) {
      state = 'failed';
      setStatus('nogl');
      return;
    }
    window.__duckViewer = viewer;
    viewer.start();
    setStatus('loading');
    // 滚出视野就停渲染，别一直烧 GPU
    if ('IntersectionObserver' in window) {
      visIO = new IntersectionObserver(function (entries) {
        for (var i = 0; i < entries.length; i++) {
          if (entries[i].isIntersecting) {
            if (state === 'ready') viewer.start();
          } else {
            viewer.stop();
          }
        }
      }, { rootMargin: '180px 0px' });
      visIO.observe(stage);
    }
  }

  function fail() {
    if (state === 'ready') return;
    state = 'failed';
    setStatus('fail');
    if (viewer) {
      try {
        viewer.stop();
      } catch (e) {}
    }
  }

  function retry() {
    if (state === 'loading') return;
    if (visIO) {
      try {
        visIO.disconnect();
      } catch (e) {}
      visIO = null;
    }
    if (viewer) {
      try {
        viewer.dispose();
      } catch (e) {}
      viewer = null;
    }
    state = 'idle';
    setStatus('loading');
    start();
  }

  function init() {
    var path = location.pathname.replace(/\/+$/, '') || '/';
    if (PAGES.indexOf(path) < 0) return;
    var main = document.querySelector('main');
    if (!main || document.getElementById('duck-model')) return;
    css();
    build();
    var conn = navigator.connection || navigator.mozConnection || {};
    if (conn.saveData) {
      // 开了省流量：先给海报，点一下才下载 3D
      setStatus('save');
      return;
    }
    var scheduled = false;
    function schedule() {
      if (scheduled) return;
      scheduled = true;
      var go = function () {
        start();
      };
      var afterLoad = function () {
        if ('requestIdleCallback' in window) requestIdleCallback(go, { timeout: 2500 });
        else setTimeout(go, 80);
      };
      if (document.readyState === 'complete') afterLoad();
      else window.addEventListener('load', afterLoad, { once: true });
    }
    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (entries) {
        for (var i = 0; i < entries.length; i++) {
          if (entries[i].isIntersecting) {
            io.disconnect();
            schedule();
            break;
          }
        }
      }, { rootMargin: '120px 0px' });
      io.observe(root);
    } else {
      schedule();
    }
    document.addEventListener('visibilitychange', function () {
      if (!viewer) return;
      if (document.hidden) viewer.stop();
      else if (state === 'ready') viewer.start();
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
