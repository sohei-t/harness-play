/* js/ui.js — BB.ui（DOM オーバーレイとボタン。文言は textContent だけで設定） */
(function (root) {
  'use strict';
  var IS_NODE = typeof module === 'object' && module !== null && typeof module.exports === 'object';
  var BB = IS_NODE ? null : (root.BB = root.BB || {});
  function dep(name, path) { return IS_NODE ? require(path) : BB[name]; }

  var formulas = dep('formulas', './rules/formulas.js');
  var config = dep('config', './rules/config.js');

  var els = {};
  var handler = null;
  var lastScreen = null;
  var muted = false;
  var savedStars = [0, 0, 0];   // 保存済みのステージごとの最高 ★（タイトルの「あつめた★ n / 9」）
  var difficulty = 'normal';    // タイトルで選んでいる難易度（main が setDifficulty で渡す）
  var overInfo = null;          // gameOver イベントの内容（「ハイスコアまであと N 点」「新記録！」）

  // 画面状態 → [表示するオーバーレイ, 主ボタン]
  var SCREENS = {
    title: ['screen-title', 'btn-start'],
    paused: ['screen-paused', 'btn-resume'],
    stageClear: ['screen-clear', 'btn-next'],
    allClear: ['screen-allclear', 'btn-title-clear'],
    gameOver: ['screen-over', 'btn-retry']
  };
  var DIFF_DESC = {
    easy: '敵はまっすぐ進むだけ。はじめてでも安心。',
    normal: '敵が蜂のようにゆらゆら蛇行。ときどき体当たり！',
    hard: 'さらにミサイル攻撃！ 予告の赤い線を見て、よけるか弾で撃ち落とそう。'
  };
  var DIFF_ORDER = ['easy', 'normal', 'hard'];
  var OVERLAY_IDS = ['screen-title', 'screen-paused', 'screen-clear', 'screen-allclear', 'screen-over'];
  var ACTIONS = {
    'btn-start': 'start', 'btn-pause': 'pause', 'btn-resume': 'resume', 'btn-mute': 'mute',
    'btn-diff-easy': 'diff:easy', 'btn-diff-normal': 'diff:normal', 'btn-diff-hard': 'diff:hard',
    'btn-next': 'next', 'btn-retry': 'retry', 'btn-title-clear': 'title', 'btn-title-over': 'title'
  };

  function $(id) { return document.getElementById(id); }

  function init(onAction) {
    handler = onAction;
    var ids = OVERLAY_IDS.concat(Object.keys(ACTIONS), [
      'best-title', 'stars-title', 'clear-title', 'clear-bonus', 'clear-score', 'clear-combo', 'clear-jackpots',
      'clear-star-0', 'clear-star-1', 'clear-star-2', 'mission-0', 'mission-1', 'mission-2',
      'allclear-score', 'allclear-best', 'allclear-stars', 'allclear-s0', 'allclear-s1', 'allclear-s2',
      'over-score', 'over-best', 'over-gap', 'diff-group', 'diff-desc', 'clear-diff', 'allclear-diff', 'over-diff'
    ]);
    for (var i = 0; i < ids.length; i++) { els[ids[i]] = $(ids[i]); }
    Object.keys(ACTIONS).forEach(function (id) {
      var b = els[id];
      if (!b) { return; }
      b.addEventListener('click', function (e) {
        e.preventDefault();
        if (handler) { handler(ACTIONS[id]); }
      });
    });
    var group = els['diff-group'];
    if (group && group.addEventListener) {
      // ラジオグループ相当: ← → ↑ ↓ で選択を移す・Home / End で先頭 / 末尾へ（選んだものにフォーカスも移る）
      group.addEventListener('keydown', function (e) {
        var k = e.key;
        var step = (k === 'ArrowRight' || k === 'ArrowDown') ? 1 : ((k === 'ArrowLeft' || k === 'ArrowUp') ? -1 : 0);
        var jump = k === 'Home' ? 0 : (k === 'End' ? DIFF_ORDER.length - 1 : -1);   // [v1.2 L2] Home / End で先頭・末尾へ
        if (!step && jump < 0) { return; }
        e.preventDefault();
        var i = DIFF_ORDER.indexOf(difficulty);
        var next = jump >= 0 ? DIFF_ORDER[jump] : DIFF_ORDER[(i + step + DIFF_ORDER.length) % DIFF_ORDER.length];
        if (handler) { handler('diff:' + next); }
        var nb = els['btn-diff-' + next];
        if (nb && nb.focus) { try { nb.focus({ preventScroll: true }); } catch (err) { /* 何もしない */ } }
      });
    }
    setMuted(false);
  }

  function diffLabel(id) {
    var d = config.DIFFICULTIES && config.DIFFICULTIES[id];
    return d ? d.label + ' ×' + (d.scoreTenths / 10) : '';
  }

  // タイトルの難易度ボタン（aria-checked・tabindex を roving に）と一言説明
  function setDifficulty(id) {
    if (DIFF_ORDER.indexOf(id) < 0) { return; }
    difficulty = id;
    for (var i = 0; i < DIFF_ORDER.length; i++) {
      var b = els['btn-diff-' + DIFF_ORDER[i]];
      if (!b) { continue; }
      var on = DIFF_ORDER[i] === id;
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      b.setAttribute('tabindex', on ? '0' : '-1');
      if (b.classList) { b.classList.toggle('on', on); }
    }
    setText('diff-desc', DIFF_DESC[id]);
  }

  function setText(id, text) {
    var e = els[id];
    if (e && e.textContent !== text) { e.textContent = text; }
  }

  function setMuted(m) {
    muted = !!m;
    var b = els['btn-mute'];
    if (!b) { return; }
    b.setAttribute('aria-pressed', muted ? 'true' : 'false');
    b.setAttribute('aria-label', muted ? '音を出す' : '音を消す');
  }

  function fmt(n) { return String(n); }

  function starText(n) {
    var k = Math.max(0, Math.min(3, Math.floor(n) || 0));
    return '★★★'.slice(0, k) + '☆☆☆'.slice(0, 3 - k);
  }

  function sum(a) {
    var t = 0;
    for (var i = 0; i < a.length; i++) { t += a[i] || 0; }
    return t;
  }

  // 保存済みの ★（main が storage から読んで渡す）
  function setSavedStars(a) {
    savedStars = (a && a.length === 3) ? [a[0] | 0, a[1] | 0, a[2] | 0] : [0, 0, 0];
  }

  // gameOver イベントの内容（newRecord / toBest）。ゲームオーバー画面の文言に使う
  function setOverInfo(ev) {
    overInfo = ev ? { newRecord: !!ev.newRecord, toBest: Math.max(0, ev.toBest | 0) } : null;
  }

  function overGapText() {
    if (!overInfo) { return ''; }
    if (overInfo.newRecord) { return '新記録！'; }
    if (overInfo.toBest > 0) { return 'ハイスコアまであと ' + overInfo.toBest + ' 点'; }
    return 'ハイスコアと同点';
  }

  // ステージクリア画面: ★（獲得が 1 つずつ弾む）・3 つのミッションの達成状況・最大コンボ・大当たり回数
  function fillClear(state) {
    var st = state.stage || {};
    var need = st.stars || { count: 0, combo: 0 };
    var so = formulas.starsOf({ stars: need }, state.count, state.maxCombo || 0);
    var stars = state.lastStars | 0;
    for (var i = 0; i < 3; i++) {
      var star = els['clear-star-' + i];
      if (star) {
        var on = i < stars;
        setText('clear-star-' + i, on ? '★' : '☆');
        star.classList.toggle('on', on);
      }
    }
    var texts = [
      'ステージをクリア',
      '数 ' + need.count + ' 以上でクリア（今回 ' + state.count + '）',
      '最大コンボ ' + need.combo + ' 以上（今回 ' + (state.maxCombo || 0) + '）'
    ];
    for (var m = 0; m < 3; m++) {
      var li = els['mission-' + m];
      if (!li) { continue; }
      var done = !!so.missions[m];
      li.classList.toggle('done', done);
      var kids = li.children;
      if (kids && kids[0] && kids[0].textContent !== (done ? '✓' : '□')) { kids[0].textContent = done ? '✓' : '□'; }
      if (kids && kids[1] && kids[1].textContent !== texts[m]) { kids[1].textContent = texts[m]; }
    }
    setText('clear-combo', fmt(state.maxCombo || 0));
    setText('clear-jackpots', fmt(state.jackpots || 0));
  }

  function fillAllClear(state) {
    var rs = state.runStars || [0, 0, 0];
    setText('allclear-stars', sum(rs) + ' / 9');
    for (var i = 0; i < 3; i++) { setText('allclear-s' + i, starText(rs[i])); }
  }

  // 現在の GameState に合わせてオーバーレイ・ボタン・文言を整える
  function show(state) {
    var screen = state.screen;
    var changed = screen !== lastScreen;
    lastScreen = screen;
    for (var i = 0; i < OVERLAY_IDS.length; i++) {
      var o = els[OVERLAY_IDS[i]];
      if (o) { o.hidden = !(SCREENS[screen] && SCREENS[screen][0] === OVERLAY_IDS[i]); }
    }
    if (els['btn-pause']) { els['btn-pause'].hidden = (screen !== 'playing'); }

    var score = fmt(formulas.displayScore(state.score));
    var best = fmt(formulas.displayScore(state.best));
    var playDiff = (screen === 'title') ? difficulty : (state.difficulty || difficulty);
    setText('best-title', best);
    setText('clear-diff', diffLabel(playDiff));
    setText('allclear-diff', diffLabel(playDiff));
    setText('over-diff', diffLabel(playDiff));
    setText('stars-title', fmt(sum(savedStars)));
    setText('clear-title', 'ステージ ' + (state.stageIndex + 1) + ' クリア');
    setText('clear-bonus', '+' + fmt(state.lastStageBonus || 0));
    setText('clear-score', score);
    setText('allclear-score', score);
    setText('allclear-best', best);
    setText('over-score', score);
    setText('over-best', best);
    if (screen === 'stageClear') { fillClear(state); }
    if (screen === 'allClear') { fillAllClear(state); }
    if (screen === 'gameOver' && els['over-gap']) {
      var gap = overGapText();
      els['over-gap'].hidden = !gap;
      els['over-gap'].classList.toggle('record', !!(overInfo && overInfo.newRecord));
      setText('over-gap', gap);
    }

    if (changed && SCREENS[screen]) {
      var main = els[SCREENS[screen][1]];
      if (main && main.focus) {
        try { main.focus({ preventScroll: true }); } catch (e) { /* フォーカスできなくても進める */ }
      }
    }
    if (changed && screen === 'playing' && document.activeElement && document.activeElement.blur) {
      // プレイ中にボタンへフォーカスが残ると Space/Enter で誤操作するので外す
      document.activeElement.blur();
    }
  }

  var api = {
    init: init, show: show, setDifficulty: setDifficulty, setMuted: setMuted, setSavedStars: setSavedStars, setOverInfo: setOverInfo,
    isMuted: function () { return muted; },
    getDifficulty: function () { return difficulty; }
  };
  Object.defineProperty(api, 'muted', { get: function () { return muted; } });
  if (IS_NODE) { module.exports = api; } else { BB.ui = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
