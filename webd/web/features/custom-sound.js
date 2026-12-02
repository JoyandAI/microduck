/* OpenMicroDuck 控制页 —— 「自定义叫声」区块（20）
 *
 * 在「技能」区块下面加一块：
 *   - 添加 WAV（可多选，上传多个）
 *   - 列表里单选一个（radio，永远只有一个选中）
 *   - 播放按钮把选中的那个完整播完；播放中按钮禁用，播完自动恢复
 *   - 每个音频可删除（正在播放的不能删）
 *
 * 后端：duck-soundd（127.0.0.1:6097），nginx 反代 /api/sounds*。
 * 播放走 /opt/duck-quack/play-quack.sh —— 和 12 章鸭子叫同一条 PipeWire 链路，
 * 不改音量、不换 sink、不抢音频设备；短叫 / 长叫、蓝牙找 IP 的叫、小智语音、
 * 横屏短叫 / 长叫、开机叫都不受影响。
 *
 * 中英文跟随控制台（window.__duckLang / localStorage.duckLang / <html lang>），
 * 和 quack.js、duck-power.js 同一套判断；切语言会整页 reload，重新渲染即可。
 */
(function () {
  'use strict';

  if (window.__duckSoundLoaded) return;
  window.__duckSoundLoaded = true;

  var API = '/api/sounds';
  var KEY = 'duckSoundPick';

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

  var EN = isEn();
  var T = EN ? {
    title: 'Custom sounds',
    note: 'WAV only. Upload several, select one and press Play; playback finishes the whole file.',
    add: 'Add WAV',
    play: 'Play',
    playingBtn: 'Playing…',
    empty: 'No custom sounds yet. Click “Add WAV” to upload.',
    uploading: 'Uploading',
    uploadOk: 'Uploaded {n} file(s).',
    uploadPart: 'Uploaded {done}/{total}',
    uploadFail: 'Upload failed: ',
    onlyWav: 'Only .wav files are accepted.',
    starting: 'Starting…',
    playing: 'Playing',
    done: 'Playback finished.',
    playFail: 'Play failed: ',
    loadFail: 'Cannot load sounds: ',
    delete: 'Delete',
    confirmDelete: 'Delete “{name}”?',
    deleted: 'Deleted.',
    deleteFail: 'Delete failed: '
  } : {
    title: '自定义叫声',
    note: '只支持 WAV。可以上传多个，选一个播放；播放会完整播完。',
    add: '添加 WAV',
    play: '播放',
    playingBtn: '播放中…',
    empty: '还没有自定义叫声，点「添加 WAV」上传。',
    uploading: '上传中',
    uploadOk: '已上传 {n} 个。',
    uploadPart: '已上传 {done}/{total}',
    uploadFail: '上传失败：',
    onlyWav: '只支持 .wav 文件。',
    starting: '正在开始…',
    playing: '正在播放',
    done: '播放完成。',
    playFail: '播放失败：',
    loadFail: '读取音频列表失败：',
    delete: '删除',
    confirmDelete: '删除「{name}」？',
    deleted: '已删除。',
    deleteFail: '删除失败： '
  };

  var selected = null;
  var playing = null;
  var uploading = false;
  var pollTimer = null;

  function $(id) { return document.getElementById(id); }

  function fmtDur(sec) {
    if (!sec || sec <= 0) return '--:--';
    var total = Math.round(sec);
    return Math.floor(total / 60) + ':' + ('0' + (total % 60)).slice(-2);
  }

  function fmtSize(bytes) {
    if (!bytes) return '0 KB';
    if (bytes >= 1024 * 1024) return (bytes / 1024 / 1024).toFixed(1) + ' MB';
    return Math.max(1, Math.round(bytes / 1024)) + ' KB';
  }

  function setStatus(text, kind) {
    var el = $('dcs-status');
    if (!el) return;
    el.textContent = text || '';
    el.className = 'dcs-status' + (kind ? ' ' + kind : '');
  }

  function apiJson(res) {
    return res.json().catch(function () { return {}; }).then(function (data) {
      if (!res.ok || data.ok === false) {
        throw new Error((data && data.error) || ('HTTP ' + res.status));
      }
      return data;
    });
  }

  function readSaved() {
    try { return localStorage.getItem(KEY) || ''; } catch (e) { return ''; }
  }

  function saveSelected(name) {
    try { localStorage.setItem(KEY, name || ''); } catch (e) {}
  }

  /* ---------------- 列表 ---------------- */

  function markSelected() {
    var items = document.querySelectorAll('#duck-custom-sound .dcs-item');
    for (var i = 0; i < items.length; i++) {
      var radio = items[i].querySelector('input[type="radio"]');
      if (radio) radio.checked = (items[i].getAttribute('data-name') === selected);
    }
  }

  function markPlaying(name) {
    var items = document.querySelectorAll('#duck-custom-sound .dcs-item');
    for (var i = 0; i < items.length; i++) {
      var on = !!name && items[i].getAttribute('data-name') === name;
      items[i].classList.toggle('is-playing', on);
    }
  }

  function updateButtons() {
    var playBtn = $('dcs-play');
    if (playBtn) {
      playBtn.disabled = !selected || !!playing || uploading;
      playBtn.textContent = playing ? T.playingBtn : T.play;
    }
    var dels = document.querySelectorAll('#duck-custom-sound .dcs-del');
    for (var i = 0; i < dels.length; i++) dels[i].disabled = !!playing || uploading;
  }

  function select(name) {
    selected = name;
    saveSelected(name);
    markSelected();
    updateButtons();
  }

  function row(item) {
    var div = document.createElement('div');
    div.className = 'dcs-item';
    div.setAttribute('data-name', item.name);

    var label = document.createElement('label');
    label.className = 'dcs-pick';
    var radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'ducksound-pick';
    radio.value = item.name;
    radio.setAttribute('aria-label', item.name);
    radio.addEventListener('change', function () { select(item.name); });
    label.appendChild(radio);

    var nm = document.createElement('span');
    nm.className = 'dcs-name';
    nm.textContent = item.name;
    nm.title = item.name;

    var meta = document.createElement('span');
    meta.className = 'dcs-meta';
    meta.textContent = fmtDur(item.duration) + ' · ' + fmtSize(item.size);

    var del = document.createElement('button');
    del.type = 'button';
    del.className = 'dcs-del';
    del.textContent = T.delete;
    del.addEventListener('click', function () { remove(item.name, del); });

    div.appendChild(label);
    div.appendChild(nm);
    div.appendChild(meta);
    div.appendChild(del);

    /* 整行都能点选，不用非得点那个小圆圈；点「删除」不切换选中 */
    div.addEventListener('click', function (ev) {
      var t = ev.target;
      if (t && t.closest && t.closest('button')) return;
      if (t && t.tagName === 'INPUT') return;   /* 圆圈自己会触发 change */
      select(item.name);
    });
    return div;
  }

  function render(items) {
    var list = $('dcs-list');
    if (!list) return;
    list.textContent = '';
    var count = $('dcs-count');
    if (count) count.textContent = String(items.length);

    if (!items.length) {
      var empty = document.createElement('div');
      empty.className = 'dcs-empty';
      empty.textContent = T.empty;
      list.appendChild(empty);
      selected = null;
      markPlaying(null);
      updateButtons();
      return;
    }

    var names = items.map(function (it) { return it.name; });
    if (!selected || names.indexOf(selected) < 0) {
      var saved = readSaved();
      selected = (saved && names.indexOf(saved) >= 0) ? saved : names[0];
      saveSelected(selected);
    }
    for (var i = 0; i < items.length; i++) list.appendChild(row(items[i]));
    markSelected();
    markPlaying(playing);
    updateButtons();
  }

  function refresh() {
    return fetch(API, { cache: 'no-store' })
      .then(apiJson)
      .then(function (data) { render(data.sounds || []); })
      .catch(function (e) { setStatus(T.loadFail + e.message, 'bad'); });
  }

  /* ---------------- 上传 ---------------- */

  function uploadFiles(fileList) {
    var files = Array.prototype.slice.call(fileList || []);
    var wavs = files.filter(function (f) { return /\.wav$/i.test(f.name || ''); });
    if (!wavs.length) {
      setStatus(T.onlyWav, 'bad');
      return;
    }
    if (uploading) return;
    uploading = true;
    updateButtons();

    var total = wavs.length;
    var done = 0;
    var failed = 0;
    var lastName = null;
    var lastErr = '';

    setStatus(T.uploading + ' 0/' + total, '');

    function step() {
      if (!wavs.length) {
        uploading = false;
        if (lastName) {
          selected = lastName;
          saveSelected(lastName);
        }
        if (failed) {
          setStatus(T.uploadPart.replace('{done}', done).replace('{total}', total) +
            '，' + T.uploadFail + lastErr, 'bad');
        } else {
          setStatus(T.uploadOk.replace('{n}', done), 'ok');
        }
        updateButtons();
        refresh();
        return;
      }

      var file = wavs.shift();
      var n = done + failed + 1;
      setStatus(T.uploading + ' ' + n + '/' + total + '：' + file.name, '');

      fetch(API + '?name=' + encodeURIComponent(file.name), {
        method: 'POST',
        headers: { 'Content-Type': 'audio/wav' },
        body: file
      }).then(apiJson).then(function (data) {
        done += 1;
        lastName = data.name || file.name;
      }).catch(function (e) {
        failed += 1;
        lastErr = e.message || String(e);
      }).then(step, step);
    }

    step();
  }

  /* ---------------- 播放 / 状态 ---------------- */

  function stopPoll() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  function startPoll() {
    stopPoll();
    pollTimer = setInterval(function () {
      fetch(API + '/state', { cache: 'no-store' }).then(apiJson).then(function (data) {
        if (data.playing) {
          playing = data.playing;
          markPlaying(playing);
          setStatus(T.playing + ' ' + fmtDur(data.elapsed) + ' / ' + fmtDur(data.duration), '');
          updateButtons();
          return;
        }
        stopPoll();
        if (!playing) return;
        var was = playing;
        playing = null;
        markPlaying(null);
        updateButtons();
        if (data.error) setStatus(T.playFail + data.error, 'bad');
        else setStatus(was ? T.done : '', 'ok');
      }).catch(function () {
        /* 网络抖一下不打断轮询 */
      });
    }, 400);
  }

  function play() {
    if (!selected || playing || uploading) return;
    var name = selected;
    setStatus(T.starting, '');
    fetch(API + '/play', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: name })
    }).then(apiJson).then(function (data) {
      playing = data.name || name;
      markPlaying(playing);
      updateButtons();
      setStatus(T.playing + ' ' + playing, '');
      startPoll();
    }).catch(function (e) {
      playing = null;
      setStatus(T.playFail + e.message, 'bad');
      updateButtons();
    });
  }

  function remove(name, btn) {
    if (playing || uploading) return;
    if (!window.confirm(T.confirmDelete.replace('{name}', name))) return;
    if (btn) btn.disabled = true;
    fetch(API + '?name=' + encodeURIComponent(name), { method: 'DELETE' })
      .then(apiJson)
      .then(function () {
        if (selected === name) selected = null;
        setStatus(T.deleted, 'ok');
        refresh();
      })
      .catch(function (e) {
        if (btn) btn.disabled = false;
        setStatus(T.deleteFail + e.message, 'bad');
      });
  }

  function checkState() {
    fetch(API + '/state', { cache: 'no-store' }).then(apiJson).then(function (data) {
      if (!data.playing) return;
      playing = data.playing;
      markPlaying(playing);
      updateButtons();
      setStatus(T.playing + ' ' + fmtDur(data.elapsed) + ' / ' + fmtDur(data.duration), '');
      startPoll();
    }).catch(function () {});
  }

  /* ---------------- 样式 / 建 UI ---------------- */

  function installStyle() {
    if ($('duck-custom-sound-style')) return;
    var st = document.createElement('style');
    st.id = 'duck-custom-sound-style';
    st.textContent =
      '#duck-custom-sound h2{display:flex;align-items:center;gap:.5rem;flex-wrap:wrap}' +
      '#duck-custom-sound .dcs-row{display:flex;align-items:center;gap:.45rem;flex-wrap:wrap;margin-top:.7rem}' +
      '#duck-custom-sound .dcs-status{font-size:13px;color:var(--muted);min-height:1.2em}' +
      '#duck-custom-sound .dcs-status.ok{color:var(--ok)}' +
      '#duck-custom-sound .dcs-status.bad{color:var(--danger)}' +
      '#duck-custom-sound .dcs-list{display:grid;gap:.35rem;margin-top:.6rem}' +
      '#duck-custom-sound .dcs-empty{color:var(--muted);font-size:13px;padding:.35rem 0}' +
      '#duck-custom-sound .dcs-item{display:flex;align-items:center;gap:.55rem;min-width:0;' +
      'padding:.4rem .55rem;border:1px solid var(--line);border-radius:8px;background:var(--card);cursor:pointer}' +
      '#duck-custom-sound .dcs-item:hover{border-color:color-mix(in srgb,var(--accent) 35%,var(--line))}' +
      '#duck-custom-sound .dcs-item.is-playing{border-color:var(--accent);' +
      'background:color-mix(in srgb,var(--accent) 8%,var(--card))}' +
      '#duck-custom-sound .dcs-pick{display:flex;align-items:center;gap:.45rem;flex:0 0 auto}' +
      '#duck-custom-sound .dcs-name{flex:1 1 auto;min-width:0;font-size:14px;overflow:hidden;' +
      'text-overflow:ellipsis;white-space:nowrap}' +
      '#duck-custom-sound .dcs-meta{flex:0 0 auto;font-size:12px;color:var(--muted);white-space:nowrap}' +
      '#duck-custom-sound .dcs-del{flex:0 0 auto;padding:.18rem .5rem;font-size:12px;color:var(--danger);' +
      'border-color:color-mix(in srgb,var(--danger) 35%,var(--line));background:var(--card);box-shadow:none}' +
      '#duck-custom-sound .dcs-del:disabled{opacity:.4;cursor:not-allowed}' +
      '@media (max-width:640px){#duck-custom-sound .dcs-meta{display:none}}';
    (document.head || document.documentElement).appendChild(st);
  }

  function build() {
    var pick = document.querySelector('[data-skill="ground_pick"]');
    if (!pick) return true;                 /* 不是控制页，什么都不做 */
    var skills = pick.closest ? pick.closest('section') : null;
    if (!skills || !skills.parentNode) return false;
    if ($('duck-custom-sound')) return true;

    installStyle();

    var sec = document.createElement('section');
    sec.id = 'duck-custom-sound';
    sec.innerHTML =
      '<h2>' + T.title + ' <span class="pill" id="dcs-count">0</span></h2>' +
      '<p class="hint">' + T.note + '</p>' +
      '<div class="dcs-row">' +
      '<button type="button" class="primary" id="dcs-add">' + T.add + '</button>' +
      '<input type="file" id="dcs-file" accept=".wav,audio/wav,audio/x-wav" multiple hidden>' +
      '<button type="button" id="dcs-play" disabled>' + T.play + '</button>' +
      '<span class="dcs-status" id="dcs-status" role="status" aria-live="polite"></span>' +
      '</div>' +
      '<div class="dcs-list" id="dcs-list"></div>';

    skills.parentNode.insertBefore(sec, skills.nextSibling);

    var addBtn = $('dcs-add');
    var fileInput = $('dcs-file');
    addBtn.addEventListener('click', function () { fileInput.click(); });
    fileInput.addEventListener('change', function () {
      uploadFiles(fileInput.files);
      fileInput.value = '';
    });
    $('dcs-play').addEventListener('click', play);

    refresh().then(checkState);
    return true;
  }

  function boot() {
    if (build()) return;
    var tries = 0;
    var timer = setInterval(function () {
      tries += 1;
      if (build() || tries >= 20) clearInterval(timer);
    }, 250);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
