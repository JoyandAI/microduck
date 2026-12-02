/* TOF 8×8 深度图 —— 8090 控制页「摄像头」框上方的一个独立框
 *
 * 数据来源：板子上的 tofd.service 独占 I2C 采 VL53L5CX（15 Hz），我们不去抢 I2C，
 * 而是由 tof8x8d.py 订阅 /run/tofd/tof.sock，再在本机 6091 暴露 /frame JSON；
 * 本脚本轮询 /tof/frame（nginx 反代）把 64 个格子画出来。
 *
 * 只改 DOM：摄像头框在才插（其它页面不动）。
 */
(function () {
  'use strict';

  var ID = 'duck-tof';
  var FRAME_URL = '/tof/frame';
  var POLL_MS = 200;           // 5 Hz 刷新，够顺滑又不费 CPU
  var VALID = { 5: 1, 9: 1 };  // VL53L5CX：status 5/9 才算有效目标

  var T = {
    zh: {
      title: 'TOF 8×8 距离',
      unit: 'cm',
      wait: '等待数据…',
      noSock: '没有连上 tofd（检查 tofd.service 是否在跑）',
      sensor: '传感器',
      fps: '帧率'
    },
    en: {
      title: 'TOF 8×8 depth',
      unit: 'cm',
      wait: 'waiting for data…',
      noSock: 'not connected to tofd (is tofd.service running?)',
      sensor: 'sensor',
      fps: 'fps'
    }
  };

  function lang() {
    try {
      var v = localStorage.getItem('duckLang');
      if (v === 'en' || v === 'zh') return v;
    } catch (e) {}
    return 'zh';   // 这个产品默认中文；en 由 duckLang 切换
  }

  function styleOnce() {
    if (document.getElementById(ID + '-css')) return;
    var css = document.createElement('style');
    css.id = ID + '-css';
    css.textContent = [
      '#' + ID + '{margin-top:1rem}',
      '#' + ID + ' .tof-head{display:flex;align-items:baseline;gap:.6rem;flex-wrap:wrap;margin:0 0 .5rem}',
      '#' + ID + ' .tof-meta{margin-left:auto;font:12px/1.2 system-ui,sans-serif;color:#6b7c93;display:flex;gap:.8rem;align-items:center}',
      '#' + ID + ' .tof-dot{width:8px;height:8px;border-radius:50%;background:#94a3b8;display:inline-block}',
      '#' + ID + ' .tof-dot.ok{background:#22c55e}',
      '#' + ID + ' .tof-dot.stale{background:#f59e0b}',
      '#' + ID + ' .tof-grid{display:grid;grid-template-columns:repeat(8,1fr);gap:4px;',
      '  width:min(100%,480px);margin:0 auto}',
      '#' + ID + ' .tof-cell{position:relative;aspect-ratio:1/1;border-radius:6px;background:#24303c;',
      '  display:flex;align-items:center;justify-content:center;color:#e8eef6;',
      '  font:600 clamp(9px,2.4vw,13px)/1 system-ui,sans-serif;letter-spacing:-.3px;',
      '  transition:background .12s linear}',
      '#' + ID + ' .tof-cell.invalid{color:#7f8ea3;font-weight:400}',
      '#' + ID + ' .tof-legend{display:flex;gap:.8rem;justify-content:center;margin:.5rem 0 0;',
      '  font:11px/1 system-ui,sans-serif;color:#6b7c93;flex-wrap:wrap}',
      '#' + ID + ' .tof-legend i{width:10px;height:10px;border-radius:3px;display:inline-block;margin-right:4px;vertical-align:-1px}',
      '#' + ID + ' .tof-note{font-size:12px;color:#6b7c93;margin:.5rem 0 0;text-align:center}',
      '#' + ID + ' .tof-cell.stale{opacity:.30;filter:grayscale(1)}',
      '#' + ID + ' .tof-note.warn{color:#c0392b}'
    ].join('');
    document.head.appendChild(css);
  }

  // 距离 → 颜色（近红远蓝），无效格子深灰
  function colorFor(mm) {
    if (mm < 300) return '#e5533d';
    if (mm < 600) return '#ef8a3c';
    if (mm < 1000) return '#d9a83c';
    if (mm < 2000) return '#4f9d69';
    return '#3f7fb5';
  }

  function build() {
    if (document.getElementById(ID)) return;
    // 只要页面上有摄像头框就插在它上面（标定/舵机/日志页的摄像头框会被 1摄像头 的脚本移除，
    // 所以那些页面自然不会出现本模块）
    var cam = document.getElementById('duck-camera');
    if (!cam || !cam.parentNode) return;

    var t = T[lang()] || T.zh;
    styleOnce();

    var sec = document.createElement('section');
    sec.id = ID;
    sec.className = 'dc-sec';

    var head = document.createElement('div');
    head.className = 'tof-head';
    var h2 = document.createElement('h2');
    h2.textContent = t.title;
    h2.style.margin = '0';
    var meta = document.createElement('div');
    meta.className = 'tof-meta';
    var dot = document.createElement('span');
    dot.className = 'tof-dot';
    var metaText = document.createElement('span');
    metaText.textContent = t.wait;
    meta.appendChild(dot);
    meta.appendChild(metaText);
    head.appendChild(h2);
    head.appendChild(meta);

    var grid = document.createElement('div');
    grid.className = 'tof-grid';
    var cells = [];
    for (var i = 0; i < 64; i++) {
      var c = document.createElement('div');
      c.className = 'tof-cell invalid';
      c.textContent = '—';
      grid.appendChild(c);
      cells.push(c);
    }

    var legend = document.createElement('div');
    legend.className = 'tof-legend';
    legend.innerHTML =
      '<span><i style="background:#e5533d"></i>&lt;30' + t.unit + '</span>' +
      '<span><i style="background:#ef8a3c"></i>30~60</span>' +
      '<span><i style="background:#d9a83c"></i>60~100</span>' +
      '<span><i style="background:#4f9d69"></i>100~200</span>' +
      '<span><i style="background:#3f7fb5"></i>&gt;200' + t.unit + '</span>' +
      '<span><i style="background:#24303c"></i>—</span>';

    var note = document.createElement('p');
    note.className = 'tof-note';
    note.textContent = '';

    sec.appendChild(head);
    sec.appendChild(grid);
    sec.appendChild(legend);
    sec.appendChild(note);

    // 放在摄像头框上面
    cam.parentNode.insertBefore(sec, cam);

    var lastSeq = -1;
    var lastGood = 0;

    function render(d) {
      var ds = d.d || [];
      var ss = d.s || [];
      var rows = d.rows || 8, cols = d.cols || 8;
      for (var i = 0; i < cells.length; i++) {
        var cell = cells[i];
        var mm = ds[i];
        var st = ss[i];
        // 有效性按「距离」判断：实测这颗传感器的 status 用 0/4/5/13 混合编码，
        // 官方例程假设的 5/9 在这里不成立（真值格子的 status 可能是 4 或 13），
        // 所以只排除「太近的无效读数」（正前方无目标时常报 4~14mm）。
        // 有读数就显示（≥20mm）；远距离噪声（20~50mm 的串扰）也照实显示，
        // 因为「什么都不显示」比「显示小数字」更难判断传感器是否在工作。
        var ok = (typeof mm === 'number') && mm >= 20 && mm <= 4000;
        if (!ok) {
          cell.className = 'tof-cell invalid';
          cell.textContent = '—';
          cell.title = 'status=' + st + ' raw=' + mm + 'mm';
          cell.style.background = '';
          continue;
        }
        var cm = Math.round(mm / 10);          // 统一用 cm 整数显示（8×8 最大约 4 m = 400）
        cell.className = 'tof-cell';
        cell.textContent = String(cm);
        cell.title = Math.round(mm) + ' mm（' + cm + ' cm）';
        cell.style.background = colorFor(mm);
      }

      // 头部状态
      var age = d.age_ms;
      dot.className = 'tof-dot ' + (d.ok && age !== null && age < 600 ? 'ok' : (d.ok ? 'stale' : ''));
      var bits = [];
      if (d.sensor) bits.push(t.sensor + ' ' + d.sensor);
      if (d.hz) bits.push(Math.round(d.hz) + 'Hz');
      if (typeof d.fps === 'number' && d.fps > 0) bits.push(d.fps.toFixed(0) + ' ' + t.fps);
      if (age !== null && typeof age === 'number') bits.push(age + 'ms');
      metaText.textContent = bits.length ? bits.join(' · ') : t.wait;
      metaText.style.color = (age !== null && age > 3000) ? '#c0392b' : '';
      note.textContent = d.ok ? '' : (d.error && /连接|closed|refused|No such/i.test(d.error) ? t.noSock : (d.error || t.wait));
    }

    // 传感器掉线时 seq 不再变化：把最后一批格子灰显，并明确提示“数据已超时”，
    // 避免面板一直停在旧数字上（看起来像卡住）。
    function markStale(d, ageMs) {
      for (var i = 0; i < cells.length; i++) {
        cells[i].className = 'tof-cell stale';
      }
      dot.className = 'tof-dot';
      var s = Math.round(ageMs / 1000);
      metaText.textContent = '数据已超时 ' + s + 's';
      metaText.style.color = '#c0392b';
      note.className = 'tof-note warn';
      note.textContent = (d && d.error) ? ('传感器失联：' + d.error + '（检查 /dev/i2c-3，断电重启可恢复）')
                                        : '传感器失联（检查 /dev/i2c-3，断电重启可恢复）';
    }

    function clearStale() {
      metaText.style.color = '';
      note.className = 'tof-note';
      note.textContent = '';
    }

    function poll() {
      fetch(FRAME_URL, { cache: 'no-store' })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          var age = d ? d.age_ms : null;
          if (d && typeof age === 'number' && (age > 3000 || !d.ok)) {
            markStale(d, age);
            return;
          }
          clearStale();
          if (d && d.seq !== lastSeq) { lastSeq = d.seq; render(d); }
          if (d && d.ok) lastGood = Date.now();
          else if (Date.now() - lastGood > 2000) {
            dot.className = 'tof-dot';
            metaText.textContent = d && d.error ? d.error : t.wait;
            note.textContent = t.noSock;
          }
        })
        .catch(function () {
          dot.className = 'tof-dot';
          metaText.textContent = t.noSock;
        });
    }

    poll();
    setInterval(poll, POLL_MS);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) poll(); });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', build);
  } else {
    build();
  }
  setTimeout(build, 1500);
})();
