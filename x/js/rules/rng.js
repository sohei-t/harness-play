/* js/rules/rng.js — BB.rng（種つき疑似乱数。mulberry32。すべて純関数。SPEC §6.24）
 * 状態は 32bit 符号なし整数の seed ひとつ。引くたびに戻り値の seed を呼び出し側が書き戻す。 */
(function (root) {
  'use strict';
  var IS_NODE = typeof module === 'object' && module !== null && typeof module.exports === 'object';
  var BB = IS_NODE ? null : (root.BB = root.BB || {});
  function dep(name, path) { return IS_NODE ? require(path) : BB[name]; }

  var config = dep('config', './config.js');

  /** mulberry32。seed は 32bit 符号なし整数。戻り値の seed が次の状態、value ∈ [0, 1) */
  function rngNext(seed) {
    var a = (seed + 0x6D2B79F5) >>> 0;
    var t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return { seed: a, value: ((t ^ (t >>> 14)) >>> 0) / 4294967296 };
  }

  /** 0〜n−1 の整数 */
  function rngInt(seed, n) {
    var r = rngNext(seed);
    return { seed: r.seed, value: Math.floor(r.value * n) };
  }

  /** Fisher–Yates（末尾から）。引数の配列は変えず、新しい配列を返す。長さ L なら L − 1 回引く */
  function rngShuffle(seed, arr) {
    var a = arr.slice();
    var s = seed;
    for (var i = a.length - 1; i >= 1; i--) {
      var r = rngInt(s, i + 1);
      s = r.seed;
      var j = r.value;
      var x = a[i]; a[i] = a[j]; a[j] = x;
    }
    return { seed: s, array: a };
  }

  /** 種の正規化: 有限の数なら (Math.floor(seed) >>> 0)、それ以外（省略・NaN 等）は既定の種 */
  function normalizeSeed(seed) {
    if (typeof seed === 'number' && isFinite(seed)) return Math.floor(seed) >>> 0;
    return config.DEFAULT_SEED;
  }

  var api = { rngNext: rngNext, rngInt: rngInt, rngShuffle: rngShuffle, normalizeSeed: normalizeSeed };
  if (IS_NODE) { module.exports = api; } else { BB.rng = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
