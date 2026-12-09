/* js/rules/layout.js — BB.layout（画面サイズ計算。純関数） */
(function (root) {
  'use strict';
  var IS_NODE = typeof module === 'object' && module !== null && typeof module.exports === 'object';
  var BB = IS_NODE ? null : (root.BB = root.BB || {});
  function dep(name, path) { return IS_NODE ? require(path) : BB[name]; }

  var config = dep('config', './config.js');
  var formulas = dep('formulas', './formulas.js');
  var DPR_MAX = 3; // P-57

  /** 表示領域 (vw, vh) に 9:16 を収める CSS サイズ */
  function fitSize(vw, vh) {
    var w = Math.floor(Math.min(vw, vh * 9 / 16));
    var h = Math.round(w * 16 / 9);
    return { w: w, h: h };
  }

  /** devicePixelRatio を上限 3 で頭打ち（未定義・0 は 1） */
  function pixelRatio(dpr) {
    return Math.min(dpr || 1, DPR_MAX);
  }

  // ---- 上部 HUD の配置（G2 F-05）。すべて論理座標（360×640）の矩形 {x, y, w, h}
  var BUTTON_CSS = 48;      // 右上ボタン 1 個の最小 CSS 幅（css/style.css の .icon-btn min-width）
  var BUTTON_GAP = 6;       // ボタン間と右・上の余白（論理 px。css は --u × 6）
  var CHIP = { x: 10, y: 8, w: 112, h: 34, pulse: 1.18 };  // 武器チップ（取得直後は 1.18 倍まで広がる）
  var SCORE_W = 80;         // スコア数字の最大幅の見積り（22px で 6 桁ぶん）
  var SCORE_H = 40;
  var GAP = 4;              // 矩形どうしの最小の隙間

  function overlaps(a, b) {
    return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  }

  /**
   * 上部 HUD の矩形を返す純関数。cssWidth は Canvas の CSS 幅。
   * - buttons: 右上のボタン 2 個（CSS 固定の大きさなので、画面が小さいほど論理座標では大きい）
   * - weapon: 武器チップ（取得直後に広がった最大の範囲）
   * - stage: ステージ名（maxW = 描いてよい最大幅。fillText の maxWidth に渡す）
   * - score: スコア（right = 右揃えの基準 x、labelY / valueY = 2 行の中心 y）
   * stacked = true のとき、スコアはボタンの下の別の行に置く（横持ちなど幅が狭い時）
   */
  function hudLayout(cssWidth) {
    var u = (cssWidth > 0 ? cssWidth : config.W) / config.W;
    var bw = 2 * BUTTON_CSS / u + BUTTON_GAP;
    var buttons = { x: config.W - BUTTON_GAP - bw, y: BUTTON_GAP, w: bw, h: BUTTON_CSS / u };
    var weapon = { x: CHIP.x, y: CHIP.y, w: CHIP.w * CHIP.pulse, h: CHIP.h * CHIP.pulse };
    var stageMax = Math.max(40, buttons.x - GAP - 12);
    var stage = { x: 12, y: 50, w: stageMax, h: 14 };

    var right = Math.min(240, buttons.x - GAP - 2);
    var score = { x: right - SCORE_W, y: 6, w: SCORE_W, h: SCORE_H };
    var stacked = overlaps(score, weapon) || overlaps(score, buttons) || score.x < weapon.x + weapon.w + GAP;
    if (stacked) {
      right = config.W - BUTTON_GAP;
      score = { x: right - SCORE_W, y: buttons.y + buttons.h + GAP * 2, w: SCORE_W, h: SCORE_H };
    }
    score.right = right;
    score.labelY = score.y + 8;
    score.valueY = score.y + 27;
    return { u: u, stacked: stacked, buttons: buttons, weapon: weapon, stage: stage, score: score };
  }

  // ---- 敵の残り HP 数字の置き場所（G2 F-06）
  // 雑魚は体の中央、精鋭・巨大は体の上（半径の外）。ボスは hud.js が専用位置に描くので対象外。
  // それでも近接する敵どうしで数字の範囲が重なれば、あとから置く方を上へずらす（置く順は 巨大 → 精鋭 → 雑魚）。
  var HP_SIZE = { zako: 12, elite: 16, giant: 22 };
  var HP_ORDER = ['giant', 'elite', 'zako'];

  /** 数字の矩形の見積り（太字・縁取り込み）。w は桁数から、h は文字サイズから */
  function hpLabelSize(kind, text) {
    var size = HP_SIZE[kind];
    return { size: size, w: text.length * size * 0.66 + 6, h: size + 5 };
  }

  /**
   * enemies（ボス以外の描画対象。y < -30 は除く）の数字の位置を buf[0..返り値-1] に書く（buf は呼び出し側が持ち回す。
   * 要素は {i, x, y, size, w, h}。x, y は中心）。buf の要素が足りなければここで 1 度だけ作る（毎コマの新規生成は無い）。
   */
  function placeHpLabels(enemies, buf) {
    var n = 0;
    for (var o = 0; o < HP_ORDER.length; o++) {
      var kind = HP_ORDER[o];
      for (var i = 0; i < enemies.length; i++) {
        var e = enemies[i];
        if (e.kind !== kind || e.y < -30) { continue; }
        var text = String(formulas.displayHp(e.hp));
        var d = hpLabelSize(kind, text);
        var cy = kind === 'zako' ? e.y + 1 : e.y - e.radius - d.h / 2;
        for (var tries = 0; tries < 8; tries++) {
          var hit = -1;
          for (var k = 0; k < n; k++) {
            var b = buf[k];
            if (Math.abs(e.x - b.x) * 2 < d.w + b.w && Math.abs(cy - b.y) * 2 < d.h + b.h) { hit = k; break; }
          }
          if (hit < 0) { break; }
          cy = buf[hit].y - (buf[hit].h + d.h) / 2 - 1;   // 重なった相手の上へ
        }
        if (n >= buf.length) { buf.push({ i: 0, x: 0, y: 0, size: 0, w: 0, h: 0, text: '' }); }
        var slot = buf[n++];
        slot.i = i; slot.x = e.x; slot.y = cy; slot.size = d.size; slot.w = d.w; slot.h = d.h; slot.text = text;
      }
    }
    return n;
  }

  var api = { fitSize: fitSize, pixelRatio: pixelRatio, hudLayout: hudLayout, placeHpLabels: placeHpLabels };
  if (IS_NODE) { module.exports = api; } else { BB.layout = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
