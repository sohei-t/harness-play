/* js/engine/input.js — BB.input（Pointer / キーボード → Input） */
(function (root) {
  'use strict';
  var IS_NODE = typeof module === 'object' && module !== null && typeof module.exports === 'object';
  var BB = IS_NODE ? null : (root.BB = root.BB || {});
  function dep(name, path) { return IS_NODE ? require(path) : BB[name]; }

  var config = dep('config', '../rules/config.js');

  var host = { getSwarmX: null, getCssWidth: null, isPlaying: null, onTogglePause: null };

  // 毎コマ同じオブジェクトを返す（割り当てを出さない）
  var out = { targetX: null, axis: 0 };

  var dragging = false;
  var pointerId = null;
  var startFingerX = 0;
  var startSwarmX = 0;
  var curFingerX = 0;
  // 解放時の座標を含む最後の目標位置。ルール側が 1 回消費する（getInput が返したらクリア）まで保持する（G2 F-01）
  var pendingTarget = null;
  var keyLeft = false;
  var keyRight = false;

  function currentTarget() {
    var w = host.getCssWidth ? host.getCssWidth() : config.W;
    if (!(w > 0)) { w = config.W; }
    return startSwarmX + (curFingerX - startFingerX) * (config.W / w) * config.DRAG_GAIN;
  }

  function swarmX() { return host.getSwarmX ? host.getSwarmX() : config.ROAD_CENTER; }

  function onPointerDown(e) {
    var t = e.target;
    // ボタン上の押下はドラッグを始めない（M-05）
    if (t && t.closest && t.closest('button')) { return; }
    if (e.pointerType === 'mouse' && e.button !== 0) { return; }
    if (dragging) { return; }
    pendingTarget = null;
    dragging = true;
    pointerId = e.pointerId;
    startFingerX = e.clientX;
    curFingerX = e.clientX;
    startSwarmX = swarmX();
    try {
      if (t && t.setPointerCapture) { t.setPointerCapture(e.pointerId); }
    } catch (err) { /* 取れなくても動く */ }
  }

  function onPointerMove(e) {
    if (!dragging || e.pointerId !== pointerId) { return; }
    curFingerX = e.clientX;
  }

  // 指を離した: 解放時の座標までの目標位置を 1 回分だけ残す
  function onPointerUp(e) {
    if (!dragging || e.pointerId !== pointerId) { return; }
    curFingerX = e.clientX;
    pendingTarget = currentTarget();
    dragging = false;
    pointerId = null;
  }

  // 中断（pointercancel・ポインターキャプチャ喪失）: ドラッグ状態を解除し、残りの目標は捨てる
  function onPointerCancel(e) {
    if (!dragging || e.pointerId !== pointerId) { return; }
    dragging = false;
    pointerId = null;
    pendingTarget = null;
  }

  function keyDir(e) {
    var c = e.code;
    var k = e.key;
    if (c === 'ArrowLeft' || c === 'KeyA' || k === 'ArrowLeft' || k === 'a' || k === 'A') { return -1; }
    if (c === 'ArrowRight' || c === 'KeyD' || k === 'ArrowRight' || k === 'd' || k === 'D') { return 1; }
    return 0;
  }

  function isPauseKey(e) {
    return e.code === 'KeyP' || e.key === 'p' || e.key === 'P';
  }

  function onKeyDown(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) { return; }
    var d = keyDir(e);
    if (d !== 0) {
      if (d < 0) { keyLeft = true; } else { keyRight = true; }
      if (host.isPlaying && host.isPlaying()) { e.preventDefault(); }
      return;
    }
    if (isPauseKey(e)) {
      if (!e.repeat && host.onTogglePause) { host.onTogglePause(); }
    }
  }

  function onKeyUp(e) {
    var d = keyDir(e);
    if (d < 0) { keyLeft = false; } else if (d > 0) { keyRight = false; }
  }

  function clearKeys() { keyLeft = false; keyRight = false; }

  function init(h) {
    host.getSwarmX = h.getSwarmX;
    host.getCssWidth = h.getCssWidth;
    host.isPlaying = h.isPlaying;
    host.onTogglePause = h.onTogglePause;

    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('pointermove', onPointerMove);
    document.addEventListener('pointerup', onPointerUp);
    document.addEventListener('pointercancel', onPointerCancel);
    document.addEventListener('lostpointercapture', onPointerCancel);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearKeys);

    // ページが動かないようにする保険（M-01 / M-02）
    document.addEventListener('touchmove', function (e) { e.preventDefault(); }, { passive: false });
    document.addEventListener('dblclick', function (e) { e.preventDefault(); });
    document.addEventListener('gesturestart', function (e) { e.preventDefault(); });
    document.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  }

  // 画面遷移・一時停止・タブ復帰のあと: ドラッグ状態を解除する（指は離して取り直す）
  function resetDrag() {
    dragging = false;
    pointerId = null;
    pendingTarget = null;
  }

  function getInput() {
    var tx = null;
    if (dragging) {
      tx = currentTarget();
      pendingTarget = null;
    } else if (pendingTarget !== null) {
      tx = pendingTarget;
      pendingTarget = null;
    }
    out.targetX = tx;
    out.axis = (keyRight ? 1 : 0) - (keyLeft ? 1 : 0);
    return out;
  }

  var api = { init: init, getInput: getInput, resetDrag: resetDrag, clearKeys: clearKeys };
  if (IS_NODE) { module.exports = api; } else { BB.input = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
