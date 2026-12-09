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

  /** getBackend() は {getItem, setItem} を返す関数。例外はすべて握りつぶし、メモリ上の値で続行する */
  function createStore(getBackend) {
    var mem = 0;

    // 永続値を読む（読めなければ 0）
    function readPersisted() {
      try {
        return parseBest(getBackend().getItem(KEY));
      } catch (e) {
        return 0;
      }
    }

    function loadBest() {
      var v = readPersisted();
      return v > mem ? v : mem;
    }

    // 保存直前に永続値を読み直し、max(永続値, 引数, メモリ値) を書く（別タブの記録を下げない。G2 F-03）
    function saveBest(n) {
      var v = (typeof n === 'number' && isFinite(n) && n > 0) ? Math.floor(n) : 0;
      var p = readPersisted();
      if (p > v) { v = p; }
      if (mem > v) { v = mem; }
      mem = v;
      try {
        var be = getBackend();
        be.setItem(KEY, JSON.stringify({ best: v }));
      } catch (e) {
        // 書き込み失敗時はメモリ上の値を保持する
      }
    }

    return { loadBest: loadBest, saveBest: saveBest };
  }

  var api = { parseBest: parseBest, createStore: createStore, KEY: KEY };
  if (IS_NODE) { module.exports = api; } else { BB.storage = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
