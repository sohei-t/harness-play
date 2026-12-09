/* js/engine/storage.js — BB.storage（localStorage アダプタ。注入式・Node でも require 可） */
(function (root) {
  'use strict';
  var IS_NODE = typeof module === 'object' && module !== null && typeof module.exports === 'object';
  var BB = IS_NODE ? null : (root.BB = root.BB || {});

  var KEY = 'bunbun-march.v1'; // SPEC §6.17 [固定]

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

  /** getBackend() は {getItem, setItem} を返す関数。例外はすべて握りつぶし、メモリ上の値で続行する */
  function createStore(getBackend) {
    var mem = 0;
    var memStars = [0, 0, 0];

    // 永続値を読む（読めなければ空）
    function readRaw() {
      try {
        return getBackend().getItem(KEY);
      } catch (e) {
        return null;
      }
    }

    function mergedStars(raw) {
      var p = parseStars(raw);
      return [Math.max(p[0], memStars[0]), Math.max(p[1], memStars[1]), Math.max(p[2], memStars[2])];
    }

    function loadBest() {
      var v = parseBest(readRaw());
      return v > mem ? v : mem;
    }

    function loadStars() { return mergedStars(readRaw()); }

    // 常に best と stars の両方を書く（片方の保存でもう片方を消さない）。
    // 保存直前に永続値を読み直して max を取る（別タブの記録を下げない。G2 F-03）
    function write(bestIn, starsIn) {
      var raw = readRaw();
      var b = Math.max(parseBest(raw), mem, bestIn);
      var st = mergedStars(raw);
      for (var i = 0; i < 3; i++) if (starsIn[i] > st[i]) st[i] = starsIn[i];
      mem = b;
      memStars = st;
      try {
        getBackend().setItem(KEY, JSON.stringify({ best: b, stars: st }));
      } catch (e) {
        // 書き込み失敗時はメモリ上の値を保持する
      }
    }

    function saveBest(n) {
      var v = (typeof n === 'number' && isFinite(n) && n > 0) ? Math.floor(n) : 0;
      write(v, [0, 0, 0]);
    }

    /** stageIndex（0〜2）の ★ を max(保存済み, 今回) で保存する（下げない） */
    function saveStars(stageIndex, stars) {
      var st = [0, 0, 0];
      var v = (typeof stars === 'number' && isFinite(stars)) ? Math.floor(stars) : 0;
      if (stageIndex === 0 || stageIndex === 1 || stageIndex === 2) st[stageIndex] = Math.min(3, Math.max(0, v));
      write(0, st);
    }

    return { loadBest: loadBest, saveBest: saveBest, loadStars: loadStars, saveStars: saveStars };
  }

  var api = { parseBest: parseBest, parseStars: parseStars, createStore: createStore, KEY: KEY };
  if (IS_NODE) { module.exports = api; } else { BB.storage = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
