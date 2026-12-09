/* js/render/canvas.js — BB.canvas（DPR・リサイズ・論理座標） */
(function (root) {
  'use strict';
  var IS_NODE = typeof module === 'object' && module !== null && typeof module.exports === 'object';
  var BB = IS_NODE ? null : (root.BB = root.BB || {});
  function dep(name, path) { return IS_NODE ? require(path) : BB[name]; }

  var config = dep('config', '../rules/config.js');
  var layout = dep('layout', '../rules/layout.js');

  var W = config.W;
  var H = config.H;

  var canvasEl = null;
  var frameEl = null;
  var stageEl = null;
  var ctx = null;
  var cssW = W;
  var cssH = H;
  var ratio = 1;
  var listeners = [];

  function resize() {
    if (!canvasEl || !stageEl) { return; }
    var vw = stageEl.clientWidth;
    var vh = stageEl.clientHeight;
    var size = layout.fitSize(vw, vh);
    if (!size || size.w < 1 || size.h < 1) { return; }
    var dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
    ratio = layout.pixelRatio(dpr);
    cssW = size.w;
    cssH = size.h;
    frameEl.style.width = size.w + 'px';
    frameEl.style.height = size.h + 'px';
    frameEl.style.setProperty('--u', (size.w / W) + 'px');
    canvasEl.style.width = size.w + 'px';
    canvasEl.style.height = size.h + 'px';
    canvasEl.width = Math.max(1, Math.round(size.w * ratio));
    canvasEl.height = Math.max(1, Math.round(size.h * ratio));
    // 論理座標（360x640）→ 実画素。リサイズ後は毎回かけ直す
    ctx.setTransform(canvasEl.width / W, 0, 0, canvasEl.height / H, 0, 0);
    ctx.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in ctx) { ctx.imageSmoothingQuality = 'high'; }
    for (var i = 0; i < listeners.length; i++) { listeners[i](size); }
  }

  // 毎コマ先頭で呼ぶ。前コマの例外などで状態が残っても基準へ戻す
  function resetTransform() {
    if (!ctx || !canvasEl) { return; }
    ctx.setTransform(canvasEl.width / W, 0, 0, canvasEl.height / H, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  // 描画例外のあと。canvas.width の再代入で save/clip を含む状態を全部初期化する
  function recover() {
    if (!ctx || !canvasEl) { return; }
    canvasEl.width = canvasEl.width;
    ctx.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in ctx) { ctx.imageSmoothingQuality = 'high'; }
    resetTransform();
  }

  // オフスクリーンを焼く倍率 = 実際の描画倍率（CSS サイズ ÷ 論理サイズ × min(DPR, P-57)）
  function bakeScale() { return (cssW / W) * ratio; }

  function init(canvas, frame, stage) {
    canvasEl = canvas;
    frameEl = frame;
    stageEl = stage;
    ctx = canvas.getContext('2d', { alpha: false });
    resize();
    window.addEventListener('resize', resize);
    window.addEventListener('orientationchange', function () {
      resize();
      // 回転直後は寸法が確定していないブラウザがあるので少し遅れてもう一度
      window.setTimeout(resize, 200);
    });
    if (window.visualViewport) { window.visualViewport.addEventListener('resize', resize); }
    return ctx;
  }

  function onResize(fn) { listeners.push(fn); }
  function getCtx() { return ctx; }
  function cssWidth() { return cssW; }
  function cssHeight() { return cssH; }
  function pixelRatioNow() { return ratio; }

  var api = {
    init: init, resize: resize, onResize: onResize, getCtx: getCtx,
    resetTransform: resetTransform, recover: recover, bakeScale: bakeScale,
    cssWidth: cssWidth, cssHeight: cssHeight, pixelRatio: pixelRatioNow
  };
  if (IS_NODE) { module.exports = api; } else { BB.canvas = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
