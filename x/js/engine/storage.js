/* js/engine/storage.js — BB.storage（localStorage アダプタ。注入式・Node でも require 可） */
(function (root) {
  'use strict';
  var IS_NODE = typeof module === 'object' && module !== null && typeof module.exports === 'object';
  var BB = IS_NODE ? null : (root.BB = root.BB || {});

  var KEY = 'bunbun-march.v2';          // SPEC §6.33 [固定]（v1.2 の新キー）
  var LEGACY_KEY = 'bunbun-march.v1';   // v1.1 のキー。読むだけ（書かない・消さない）
  var DIFFS = ['easy', 'normal', 'hard'];
  var DEFAULT_DIFF = 'normal';          // 初回・壊れたときの選択（P-104）

  /** 保存文字列 → 最高記録（0 以上の整数）。壊れた値・非数・負・非有限はすべて 0 */
  function parseBest(raw) {
    try {
      if (typeof raw !== 'string') return 0;
      var o = JSON.parse(raw);
      if (o === null || typeof o !== 'object' || Array.isArray(o)) return 0;
      var b = o.best;
      if (typeof b !== 'number' || !isFinite(b) || b < 0) return 0;
      return Math.floor(b);
    } catch (e) {
      return 0;
    }
  }

  /** 保存文字列 → ステージごとの最高 ★（長さ 3・各 0〜3 の整数）。旧形式・壊れた値は [0, 0, 0] か要素ごとに 0（SPEC §6.17） */
  function parseStars(raw) {
    var out = [0, 0, 0];
    try {
      if (typeof raw !== 'string') return out;
      var o = JSON.parse(raw);
      if (o === null || typeof o !== 'object' || Array.isArray(o)) return out;
      var a = o.stars;
      if (!Array.isArray(a) || a.length !== 3) return out;
      for (var i = 0; i < 3; i++) {
        var v = a[i];
        if (typeof v !== 'number' || !isFinite(v)) continue;
        v = Math.floor(v);
        if (v >= 0 && v <= 3) out[i] = v;
      }
      return out;
    } catch (e) {
      return [0, 0, 0];
    }
  }

  function isDiff(d) { return typeof d === 'string' && DIFFS.indexOf(d) >= 0; }

  function emptySave() {
    return { v: 2, difficulty: DEFAULT_DIFF, best: { easy: 0, normal: 0, hard: 0 }, stars: { easy: [0, 0, 0], normal: [0, 0, 0], hard: [0, 0, 0] } };
  }

  /** 新キーの値（文字列）と旧キーの値（文字列か null）→ 保存データ全体。純関数・例外を出さない（SPEC §6.33）。
   *  1. rawV2 が JSON オブジェクトなら項目ごとに検証（無効な項目だけ既定値）。v は見ない。
   *  2. rawV2 が無い（null/文字列でない）ときだけ rawV1 を v1.1 の規則で読み、「かんたん」の記録にする。
   *  3. rawV2 が文字列だが壊れている（JSON 不正・オブジェクトでない）ときは旧キーに戻らず全部既定値。 */
  function parseSave(rawV2, rawV1) {
    var out = emptySave();
    if (typeof rawV2 !== 'string') {
      if (typeof rawV1 === 'string') {
        out.best.easy = parseBest(rawV1);
        out.stars.easy = parseStars(rawV1);
      }
      return out;
    }
    var o;
    try { o = JSON.parse(rawV2); } catch (e) { return out; }
    if (o === null || typeof o !== 'object' || Array.isArray(o)) return out;
    if (isDiff(o.difficulty)) out.difficulty = o.difficulty;
    for (var i = 0; i < DIFFS.length; i++) {
      var d = DIFFS[i];
      if (o.best !== null && typeof o.best === 'object' && !Array.isArray(o.best)) {
        out.best[d] = parseBest(JSON.stringify({ best: o.best[d] }));
      }
      if (o.stars !== null && typeof o.stars === 'object' && !Array.isArray(o.stars)) {
        out.stars[d] = parseStars(JSON.stringify({ stars: o.stars[d] }));
      }
    }
    return out;
  }

  function cloneSave(sv) {
    return {
      v: 2, difficulty: sv.difficulty,
      best: { easy: sv.best.easy, normal: sv.best.normal, hard: sv.best.hard },
      stars: { easy: sv.stars.easy.slice(), normal: sv.stars.normal.slice(), hard: sv.stars.hard.slice() }
    };
  }

  /** getBackend() は {getItem, setItem} を返す関数。例外はすべて握りつぶし、メモリ上の値で続行する。
   *  旧キーは「新キーが無いとき」にだけ読み、引き継いだ値は最初の保存（書き込み）で新キーに入る（読み込みだけでは書かない） */
  function createStore(getBackend) {
    var mem = emptySave();   // これまでに見た最大値（保存できなくてもメモリ上で保つ）

    function readKey(key) {
      try {
        var v = getBackend().getItem(key);
        return typeof v === 'string' ? v : null;
      } catch (e) {
        return null;
      }
    }

    // 永続値（新キー。無ければ旧キーからの引き継ぎ）を読んでメモリ上の値と max を取った保存データを返す
    function snapshot() {
      var rawV2 = readKey(KEY);
      var persisted = parseSave(rawV2, rawV2 === null ? readKey(LEGACY_KEY) : null);
      var out = cloneSave(persisted);
      for (var i = 0; i < DIFFS.length; i++) {
        var d = DIFFS[i];
        if (mem.best[d] > out.best[d]) out.best[d] = mem.best[d];
        for (var k = 0; k < 3; k++) if (mem.stars[d][k] > out.stars[d][k]) out.stars[d][k] = mem.stars[d][k];
      }
      // 保存先から読めないとき（書き込み失敗など）は、メモリ上の saveDifficulty 済みの値を使う
      if (mem.difficultySet && rawV2 === null) out.difficulty = mem.difficulty;
      return out;
    }

    function commit(sv) {
      mem.best = sv.best; mem.stars = sv.stars;
      try {
        getBackend().setItem(KEY, JSON.stringify({ v: 2, difficulty: sv.difficulty, best: sv.best, stars: sv.stars }));
      } catch (e) {
        // 書き込み失敗時はメモリ上の値を保持する
      }
    }

    function loadAll() { return cloneSave(snapshot()); }
    function loadBest(diff) { return isDiff(diff) ? snapshot().best[diff] : 0; }
    function loadStars(diff) { return isDiff(diff) ? snapshot().stars[diff].slice() : [0, 0, 0]; }
    function loadDifficulty() { return snapshot().difficulty; }

    function saveBest(diff, n) {
      if (!isDiff(diff)) return;
      var v = (typeof n === 'number' && isFinite(n) && n > 0) ? Math.floor(n) : 0;
      var sv = snapshot();
      if (v > sv.best[diff]) sv.best[diff] = v;
      commit(sv);
    }

    /** stageIndex（0〜2）の ★ を max(保存済み, 今回) で保存する（下げない。他の難易度・best は変えない） */
    function saveStars(diff, stageIndex, stars) {
      if (!isDiff(diff)) return;
      var sv = snapshot();
      var v = (typeof stars === 'number' && isFinite(stars)) ? Math.min(3, Math.max(0, Math.floor(stars))) : 0;
      if ((stageIndex === 0 || stageIndex === 1 || stageIndex === 2) && v > sv.stars[diff][stageIndex]) sv.stars[diff][stageIndex] = v;
      commit(sv);
    }

    /** 選択中の難易度を保存する。無効な値は保存しない */
    function saveDifficulty(diff) {
      if (!isDiff(diff)) return;
      var sv = snapshot();
      sv.difficulty = diff;
      mem.difficulty = diff;
      mem.difficultySet = true;
      commit(sv);
    }

    return {
      loadAll: loadAll, loadBest: loadBest, saveBest: saveBest, loadStars: loadStars, saveStars: saveStars,
      loadDifficulty: loadDifficulty, saveDifficulty: saveDifficulty
    };
  }

  var api = {
    parseBest: parseBest, parseStars: parseStars, parseSave: parseSave, createStore: createStore,
    KEY: KEY, LEGACY_KEY: LEGACY_KEY
  };
  if (IS_NODE) { module.exports = api; } else { BB.storage = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
