/* OpenMicroDuck 标定页 —— 一键设0位 + 改名 + 小字 + 按钮颜色（v10，2026-11-19）
 *
 * 目标布局（步骤栏）：
 *   [一键设0位] [进入标定] [试摆站姿] [退出]
 *
 * 改名：
 *   开始标定       → 进入标定    （Enter calibration）
 *   运行到默认位置 → 试摆站姿    （Try stance）
 *   一键中位校准   → 一键设0位   （Set all zeros，8 创建，11 只负责文案/顺序）
 *
 * 同时：
 *   1) 去掉「保存为默认站姿」相关的说明（按钮由 10 删）；
 *   2) 按钮下面小字分别介绍四个键，并加“使用流程”；
 *   3) 进入标定保留主题蓝（和「连接」同色）；一键设0位/试摆/退出浅灰，
 *      一键设0位不再加粗；
 *   4) 顶部警告补“离开前：退出 → 断开 → sudo systemctl start robotd”。
 *
 * 中英文跟随中英文切换模块；DOMContentLoaded 后再补 400 ms / 1600 ms 两次。
 */
(function () {
  'use strict';

  if (window.__duckCalRenameLoaded) return;
  if (!/^\/calibrate\/?$/.test(location.pathname)) return;
  window.__duckCalRenameLoaded = true;

  /* 首次绘制前就隐藏 Steps 里的旧长提示：它包含已删掉的“保存为默认站姿”，
     而且 13 在小字里已经讲全。旧提示不隐藏的话，刷新时会先出现再被删，闪一下。 */
  var prehide = document.createElement('style');
  prehide.id = 'duck-hint-prehide';
  prehide.textContent = 'section:has(#start) p.hint:not(#cal-rename-note){display:none!important}';
  (document.head || document.documentElement).appendChild(prehide);

  var NOTE_ID = 'cal-rename-note';

  var T = {
    zh: {
      oneKey: '一键设0位',
      start: '进入标定',
      home: '试摆站姿',
      oneKeyTitle: '把当前 15 路位置一次写成 0 位（中位 2048）；也可以逐行点「设 0 位」',
      startTitle: '上力矩，15 路全部到 2048（0°）；不写 0 位',
      homeTitle: '按 robotd.toml 里的 policy.home 摆出站姿；0 位准了这个姿势才准；不保存站姿',
      exitTitle: '卸力矩，关节变松（增益恢复 KP 32 / KD 40）；已写入的 0 位不会被清掉',
      oneKeyLine: '一键设0位：把当前 15 路位置一次写成 0 位（编码器中位 2048），不移动关节；' +
                  '也可以逐行点「设 0 位」。',
      enterLine: '进入标定：上力矩，15 路先到 2048（0°）；不写 0 位。',
      tryLine: '试摆站姿：按 <code>robotd.toml</code> 里的 <code>policy.home</code> 摆出站姿；' +
               '0 位准了这个姿势才准；不保存站姿。' +
               '<strong>试摆后不要按「一键设0位」/「设 0 位」</strong>（会把站姿写成 0 位）。',
      exitLine: '退出：卸力矩，关节变松（增益恢复 KP 32 / KD 40）；已写入的 0 位不会被清掉。',
      sliderLine: '拖动滑条只改这一路，范围是编码器 0–4095；绿色表示这次打开页面后已经设过。',
      flowLine: '使用流程：按标准图摆正 → 一键设0位 → 进入标定 → 按标准图微调 → ' +
                '调哪个就设哪个的 0 位（都调过也可一键设0位） → 试摆站姿 → 观察站得正不正 → 退出。',
      serialHint: '停 robotd 后如果「连接」没反应：先点「断开」再点「连接」。'
    },
    en: {
      oneKey: 'Set all zeros',
      start: 'Enter calibration',
      home: 'Try stance',
      oneKeyTitle: 'Write all 15 current positions as zero (centre 2048); row-by-row Set zero also works',
      startTitle: 'Torque on, all 15 joints to 2048 (0°); no zero is written',
      homeTitle: 'Move to policy.home in robotd.toml; only accurate once the zero is set; nothing is saved',
      exitTitle: 'Releases torque, so the joints go loose (gains return to KP 32 / KD 40); zeros already written are not cleared',
      oneKeyLine: 'Set all zeros: write all 15 current positions as zero (centre 2048) in one go; ' +
                  'no joint moves; row-by-row Set zero also works.',
      enterLine: 'Enter calibration: torque on, all 15 joints to 2048 (0°); no zero is written.',
      tryLine: 'Try stance: move to <code>policy.home</code> in <code>robotd.toml</code>; ' +
               'only accurate once the zero is set; nothing is saved. ' +
               '<strong>After trying the stance, do not press Set all zeros / Set zero</strong> — ' +
               'that makes the stance the new zero.',
      exitLine: 'Exit: releases torque, so the joints go loose (gains return to KP 32 / KD 40); ' +
                'zeros already written to the servos are not cleared.',
      sliderLine: 'Dragging a slider changes only that joint, in encoder units 0–4095; ' +
                  'green means it was already set since this page was opened.',
      flowLine: 'Flow: pose to the standard image → Set all zeros → Enter calibration → ' +
                'fine-tune to the standard image → set zero on each joint you adjusted ' +
                '(or Set all zeros again) → Try stance → check the pose → Exit.',
      serialHint: 'If Connect does nothing after stopping robotd: press Disconnect, then Connect again.'
    }
  };

  function isEn() {
    var lang = (document.documentElement.getAttribute('lang') || '').toLowerCase();
    return lang.indexOf('en') === 0;
  }

  function setButton(el, zh, en, re) {
    if (!el) return;
    var text = (el.textContent || '').replace(/^\s+|\s+$/g, '');
    if (!re.test(text)) return;
    var want = isEn() ? en : zh;
    if (el.textContent !== want) el.textContent = want;
  }

  function renameButtons() {
    var en = isEn();
    var start = document.getElementById('start');
    var home = document.getElementById('home-all');
    var one = document.getElementById('cal-all-zero');

    setButton(start, T.zh.start, T.en.start,
      /^(开始标定|进入标定|Start calibration|Enter calibration)$/);
    setButton(home, T.zh.home, T.en.home,
      /^(运行到默认位置|试摆站姿|Go to default pose|Try stance)$/);
    setButton(one, T.zh.oneKey, T.en.oneKey,
      /^(一键中位校准|一键设0位|Calibrate all centers|Set all zeros)$/);

    if (one) one.title = en ? T.en.oneKeyTitle : T.zh.oneKeyTitle;
    if (start) start.title = en ? T.en.startTitle : T.zh.startTitle;
    if (home) home.title = en ? T.en.homeTitle : T.zh.homeTitle;

    var exit = document.getElementById('exit');
    if (exit) exit.title = en ? T.en.exitTitle : T.zh.exitTitle;
  }

  /* 一键设0位放在进入标定左边；9 已经会插，这里再兜一次 */
  function orderButtons() {
    var one = document.getElementById('cal-all-zero');
    var start = document.getElementById('start');
    if (!one || !start || !start.parentNode) return;
    var row = start.parentNode;
    if (one.parentNode !== row || one.nextSibling !== start) {
      row.insertBefore(one, start);
    }
  }

  /* 顶部那条静态提示：只换按钮名 */
  function fixMessage() {
    var msg = document.getElementById('message');
    if (!msg) return;
    var text = msg.textContent || '';
    if (text.indexOf('开始标定会把增益') >= 0) {
      msg.textContent = text.replace('开始标定会把增益', '进入标定会把增益');
    } else if (text.indexOf('Calibration sets KP=32') >= 0) {
      msg.textContent = text.replace('Calibration sets KP=32', 'Enter calibration sets KP=32');
    }
  }

  /* hint 里替换按钮名，保留 <code> 标签 */
  function fixHint() {
    var hints = document.querySelectorAll('p.hint, .hint');
    var en = isEn();
    for (var i = 0; i < hints.length; i++) {
      if (hints[i].id === NOTE_ID) continue;
      var walker = document.createTreeWalker(hints[i], 4 /* SHOW_TEXT */, null);
      var node;
      while ((node = walker.nextNode())) {
        var value = node.nodeValue;
        if (!value) continue;
        var out = value
          .replace(/运行到默认位置/g, en ? 'Try stance' : '试摆站姿')
          .replace(/Go to default pose/g, en ? 'Try stance' : '试摆站姿')
          .replace(/一键中位校准/g, en ? 'Set all zeros' : '一键设0位')
          .replace(/Calibrate all centers/g, en ? 'Set all zeros' : '一键设0位');
        if (out !== value) node.nodeValue = out;
      }
    }
  }

  /* 四个键的小字：分开介绍 + 使用流程（离开顺序只在顶部写一次） */
  function buildNote() {
    var t = isEn() ? T.en : T.zh;
    return [
      t.oneKeyLine,
      t.enterLine,
      t.tryLine,
      t.exitLine,
      t.sliderLine,
      t.flowLine
    ].join('<br>');
  }

  function addNote() {
    var start = document.getElementById('start');
    if (!start) return;
    var section = start.closest ? start.closest('section') : null;
    if (!section) return;

    var html = buildNote();
    var note = document.getElementById(NOTE_ID);
    if (note) {
      if (note.innerHTML !== html) note.innerHTML = html;
      dropOldHints(section);
      return;
    }

    note = document.createElement('p');
    note.id = NOTE_ID;
    note.className = 'hint';
    note.innerHTML = html;

    var hint = section.querySelector('p.hint');
    if (hint && hint.parentNode === section) section.insertBefore(note, hint);
    else section.appendChild(note);
    dropOldHints(section);
  }

  /* 删掉 Steps 里除新小字以外的长提示（旧提示里有已删除的“保存为默认站姿”） */
  function dropOldHints(section) {
    var hints = section.querySelectorAll('p.hint');
    for (var i = 0; i < hints.length; i++) {
      if (hints[i].id !== NOTE_ID && hints[i].parentNode) {
        hints[i].parentNode.removeChild(hints[i]);
      }
    }
  }

  /* 串口行右侧提示：停 robotd 后连接没反应，先断开再连接 */
  function addSerialHint() {
    var connect = document.getElementById('connect');
    if (!connect || !connect.parentNode) return;
    if (!document.getElementById('duck-serial-hint-style')) {
      var style = document.createElement('style');
      style.id = 'duck-serial-hint-style';
      style.textContent =
        '.duck-serial-row{flex-wrap:wrap}' +
        '.duck-serial-hint{margin-left:auto;color:var(--muted);font-size:12px;' +
        'line-height:1.35;max-width:24rem;text-align:right}' +
        '@media(max-width:720px){.duck-serial-hint{margin-left:0;max-width:none;' +
        'text-align:left;flex-basis:100%;padding-top:.2rem}}';
      (document.head || document.documentElement).appendChild(style);
    }
    connect.parentNode.classList.add('duck-serial-row');
    var hint = document.getElementById('duck-serial-hint');
    if (!hint) {
      hint = document.createElement('span');
      hint.id = 'duck-serial-hint';
      hint.className = 'duck-serial-hint';
      connect.parentNode.appendChild(hint);
    }
    var text = isEn() ? T.en.serialHint : T.zh.serialHint;
    if (hint.textContent !== text) hint.textContent = text;
  }

  /* 只把一键设0位/试摆/退出做成浅灰；进入标定保留主题蓝（和连接同色） */
  function uniformButtons() {
    if (!document.getElementById('duck-btn-uniform-style')) {
      var style = document.createElement('style');
      style.id = 'duck-btn-uniform-style';
      style.textContent =
        '#cal-all-zero,#home-all,#exit{background:transparent;color:var(--muted);' +
        'border:1px solid var(--line)}' +
        '#cal-all-zero:hover,#home-all:hover,#exit:hover{' +
        'background:color-mix(in srgb,var(--muted) 8%,var(--card))}';
      (document.head || document.documentElement).appendChild(style);
    }

    /* 清掉 v3 留下的分组样式/分隔线 */
    var old = document.getElementById('duck-btn-group-style');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var sep = document.getElementById('duck-btn-sep');
    if (sep && sep.parentNode) sep.parentNode.removeChild(sep);
  }

  /* 顶部警告末尾：退出 → 断开 → start robotd，否则控制页起立没反应 */
  function fixLeaveHint() {
    var warn = document.querySelector('p.warn');
    if (!warn) return;
    var html = isEn()
      ? '<br><strong>Before leaving this page:</strong> press <strong>Exit</strong> to release torque, ' +
        'then <strong>Disconnect</strong> to release the serial port, then run ' +
        '<code>sudo systemctl start robotd</code>; otherwise <strong>Stand up</strong> ' +
        'on the control page will not respond.'
      : '<br><strong>离开本页前：</strong>先点「退出」卸力矩，再点「断开」释放串口，' +
        '最后在终端执行 <code>sudo systemctl start robotd</code>；' +
        '否则回控制页点「起立」会没有反应。';
    var span = document.getElementById('duck-leave-hint');
    if (!span) {
      span = document.createElement('span');
      span.id = 'duck-leave-hint';
      warn.appendChild(span);
    }
    if (span.innerHTML !== html) span.innerHTML = html;
  }

  function apply() {
    uniformButtons();
    orderButtons();
    renameButtons();
    fixMessage();
    fixHint();
    fixLeaveHint();
    addSerialHint();
    addNote();
  }

  function start() {
    apply();
    setTimeout(apply, 400);
    setTimeout(apply, 1600);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
