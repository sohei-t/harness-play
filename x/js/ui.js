/* js/ui.js — BB.ui（DOM オーバーレイとボタン。文言は textContent だけで設定） */
(function (root) {
  'use strict';
  var IS_NODE = typeof module === 'object' && module !== null && typeof module.exports === 'object';
  var BB = IS_NODE ? null : (root.BB = root.BB || {});
  function dep(name, path) { return IS_NODE ? require(path) : BB[name]; }

  var formulas = dep('formulas', './rules/formulas.js');

  var els = {};
  var handler = null;
  var lastScreen = null;
  var muted = false;

  // 画面状態 → [表示するオーバーレイ, 主ボタン]
  var SCREENS = {
    title: ['screen-title', 'btn-start'],
    paused: ['screen-paused', 'btn-resume'],
    stageClear: ['screen-clear', 'btn-next'],
    allClear: ['screen-allclear', 'btn-title-clear'],
    gameOver: ['screen-over', 'btn-retry']
  };
  var OVERLAY_IDS = ['screen-title', 'screen-paused', 'screen-clear', 'screen-allclear', 'screen-over'];
  var ACTIONS = {
    'btn-start': 'start', 'btn-pause': 'pause', 'btn-resume': 'resume', 'btn-mute': 'mute',
    'btn-next': 'next', 'btn-retry': 'retry', 'btn-title-clear': 'title', 'btn-title-over': 'title'
  };

  function $(id) { return document.getElementById(id); }

  function init(onAction) {
    handler = onAction;
    var ids = OVERLAY_IDS.concat(Object.keys(ACTIONS), [
      'best-title', 'clear-title', 'clear-bonus', 'clear-score',
      'allclear-score', 'allclear-best', 'over-score', 'over-best'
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
    setMuted(false);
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
    setText('best-title', best);
    setText('clear-title', 'ステージ ' + (state.stageIndex + 1) + ' クリア');
    setText('clear-bonus', '+' + fmt(state.lastStageBonus || 0));
    setText('clear-score', score);
    setText('allclear-score', score);
    setText('allclear-best', best);
    setText('over-score', score);
    setText('over-best', best);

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
    init: init, show: show, setMuted: setMuted,
    isMuted: function () { return muted; }
  };
  Object.defineProperty(api, 'muted', { get: function () { return muted; } });
  if (IS_NODE) { module.exports = api; } else { BB.ui = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
