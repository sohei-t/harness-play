/* js/engine/loop.js — BB.loop（rAF ＋ 固定ステップ ＋ visibilitychange） */
(function (root) {
  'use strict';
  var IS_NODE = typeof module === 'object' && module !== null && typeof module.exports === 'object';
  var BB = IS_NODE ? null : (root.BB = root.BB || {});
  function dep(name, path) { return IS_NODE ? require(path) : BB[name]; }

  var clockLib = dep('clock', '../rules/clock.js');
  var world = dep('world', '../rules/world.js');
  var flow = dep('flow', '../rules/flow.js');

  var host = null;
  var prevTime = null;
  var clock = null;
  var raf = null;
  var PERF_WINDOW = 60;
  var perfSum = 0;
  var perfCount = 0;

  function now() {
    return (typeof performance !== 'undefined' && performance.now) ? performance.now() : 0;
  }

  // 停止していた時間を経過に含めない（一時停止・タブ復帰・画面遷移のあと）
  function resetTiming() {
    prevTime = null;
    clock = clockLib.createClock();
    if (BB && BB.input) { BB.input.resetDrag(); }
  }

  function onFrame(t) {
    raf = requestAnimationFrame(onFrame);
    var w0 = now();
    var dtSec = (prevTime === null) ? 0 : (t - prevTime) / 1000;
    prevTime = t;
    var r = clockLib.advance(clock, dtSec);
    clock = r.clock;
    var state = host.getState();
    // 入力は「実際に固定ステップを進めるコマ」でだけ読む。getInput() は解放後の目標を 1 回で消費するため、
    // ステップ 0 のコマで読むと短いドラッグが捨てられる（G3 F-01）。playing 以外の画面では読まない
    // （溜まった入力は resetTiming → resetDrag で捨てる）。
    var input = (r.steps > 0 && state.screen === 'playing') ? BB.input.getInput() : null;
    for (var i = 0; i < r.steps; i++) {
      if (state.screen !== 'playing') { break; }
      var events = world.step(state, input);
      if (events.length > 0) { host.dispatch(events, state); }
      state = host.getState();
    }
    host.render(state, Math.min(Math.max(dtSec, 0), 0.05));
    host.syncAudio(document.hidden);

    // 自動品質調整: 直近 60 コマの平均処理時間を渡す
    perfSum += now() - w0;
    perfCount++;
    if (perfCount >= PERF_WINDOW) {
      if (host.onPerf) { host.onPerf(perfSum / perfCount); }
      perfSum = 0;
      perfCount = 0;
    }
  }

  function onVisibility() {
    if (document.hidden) {
      // 非表示中は rAF が止まるので、その場で一時停止と音の停止を済ませる
      var s = flow.onHidden(host.getState());
      host.setState(s);
      resetTiming();
      host.syncScreen();
      host.syncAudio(true);
    } else {
      resetTiming();
      if (host.resumeAudio) { host.resumeAudio(); }
      host.syncAudio(false);
    }
  }

  function start(h) {
    host = h;
    resetTiming();
    document.addEventListener('visibilitychange', onVisibility);
    raf = requestAnimationFrame(onFrame);
  }

  var api = { start: start, resetTiming: resetTiming };
  if (IS_NODE) { module.exports = api; } else { BB.loop = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
