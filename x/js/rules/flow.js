/* js/rules/flow.js — BB.flow（画面状態機械・スナップショット・やり直し・持ち越し）
 * すべて (state) → GameState。呼び出し側は常に戻り値を使う。有効な遷移は新しい状態オブジェクト（浅いコピー）を返し、
 * 引数は変更しない（G2 F-10）。無効な状態で呼ばれたら引数をそのまま返す。world.step だけは状態を破壊的に進める。 */
(function (root) {
  'use strict';
  var IS_NODE = typeof module === 'object' && module !== null && typeof module.exports === 'object';
  var BB = IS_NODE ? null : (root.BB = root.BB || {});
  function dep(name, path) { return IS_NODE ? require(path) : BB[name]; }

  var config = dep('config', './config.js');
  var world = dep('world', './world.js');

  function startSnapshot() {
    return { stageIndex: 0, count: config.START_COUNT, weapon: 'normal', score: 0 };
  }

  function createInitialState(best) {
    var s = world.createStageState(startSnapshot(), best || 0);
    s.screen = 'title';
    return s;
  }

  function startGame(state) {
    if (state.screen !== 'title') return state;
    return world.createStageState(startSnapshot(), state.best);
  }

  /** 浅いコピーに screen だけ差し替えた新しい状態（引数は変えない） */
  function withScreen(state, screen) {
    var s = Object.assign({}, state);
    s.screen = screen;
    return s;
  }

  function pause(state) {
    if (state.screen !== 'playing') return state;
    return withScreen(state, 'paused');
  }

  function resume(state) {
    if (state.screen !== 'paused') return state;
    return withScreen(state, 'playing');
  }

  function togglePause(state) {
    if (state.screen === 'playing') return pause(state);
    if (state.screen === 'paused') return resume(state);
    return state;
  }

  function onHidden(state) {
    return state.screen === 'playing' ? pause(state) : state;
  }

  function nextStage(state) {
    if (state.screen !== 'stageClear') return state;
    if (state.stageIndex < config.STAGE_COUNT - 1) {
      return world.createStageState(
        { stageIndex: state.stageIndex + 1, count: state.count, weapon: state.weapon, score: state.score }, state.best);
    }
    var done = withScreen(state, 'allClear');
    done.best = Math.max(state.best, Math.floor(state.score));
    return done;
  }

  function retry(state) {
    if (state.screen !== 'gameOver') return state;
    return world.createStageState(state.snapshot, state.best);
  }

  function toTitle(state) {
    if (state.screen !== 'allClear' && state.screen !== 'gameOver') return state;
    return createInitialState(state.best);
  }

  var api = {
    createInitialState: createInitialState, startGame: startGame, pause: pause, resume: resume,
    togglePause: togglePause, onHidden: onHidden, nextStage: nextStage, retry: retry, toTitle: toTitle
  };
  if (IS_NODE) { module.exports = api; } else { BB.flow = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
