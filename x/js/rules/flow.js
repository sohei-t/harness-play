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
  var F = dep('formulas', './formulas.js');

  function startSnapshot(difficulty) {
    return {
      stageIndex: 0, count: config.START_COUNT, weapon: 'normal', score: 0, runStars: [0, 0, 0],
      difficulty: F.normalizeDifficulty(difficulty)
    };
  }

  function createInitialState(best) {
    var s = world.createStageState(startSnapshot(), best || 0);
    s.screen = 'title';
    return s;
  }

  /** 種・難易度は呼び出し側（main.js）が決めて渡す。省略時は既定の種（テスト用）・難易度は 'easy'（v1.1 と同じ挙動）。
   *  flow は受け取って createStageState に渡すだけ（難易度は通しプレイの間変わらない） */
  function startGame(state, seed, difficulty) {
    if (state.screen !== 'title') return state;
    return world.createStageState(startSnapshot(difficulty), state.best, undefined, seed);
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

  function nextStage(state, seed) {
    if (state.screen !== 'stageClear') return state;
    if (state.stageIndex < config.STAGE_COUNT - 1) {
      return world.createStageState(
        { stageIndex: state.stageIndex + 1, count: state.count, weapon: state.weapon, score: state.score,
          runStars: state.runStars.slice(), difficulty: state.difficulty }, state.best, undefined, seed);
    }
    var done = withScreen(state, 'allClear');
    done.best = Math.max(state.best, Math.floor(state.score));
    return done;
  }

  /** 「もう一度」: スナップショットの数・武器・スコアに戻し、ガチャは新しい種で引き直す */
  function retry(state, seed) {
    if (state.screen !== 'gameOver') return state;
    return world.createStageState(state.snapshot, state.best, undefined, seed);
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
