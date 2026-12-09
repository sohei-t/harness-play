/* js/engine/audio.js — BB.audio（Web Audio の合成だけ。音声ファイルは使わない。S-01〜S-08） */
(function (root) {
  'use strict';
  var IS_NODE = typeof module === 'object' && module !== null && typeof module.exports === 'object';
  var BB = IS_NODE ? null : (root.BB = root.BB || {});

  var MAX_VOICES = 12;       // 同時発音上限（P-58）
  var MASTER_GAIN = 0.5;

  var ctx = null;            // 最初の操作で作る
  var master = null;
  var noiseBuf = null;
  var enabled = true;        // 非対応・失敗なら false にして無音で続ける
  var muted = false;
  var voices = 0;
  var mgToggle = 0;          // マシンガンは 2 発に 1 回だけ鳴らす
  var laser = null;          // 持続音のノード { osc, osc2, gain }
  var stateListener = null;
  var unlockBound = false;

  function Ctor() {
    return (typeof window !== 'undefined') ? (window.AudioContext || window.webkitAudioContext) : null;
  }

  function isRunning() { return !!(ctx && ctx.state === 'running'); }

  function now() { return ctx.currentTime; }

  // 最初の pointerdown / keydown（iOS 向けに touchend / click も）で作成・resume する
  function unlock() {
    if (!enabled) { return; }
    try {
      if (!ctx) {
        var C = Ctor();
        if (!C) { enabled = false; return; }
        ctx = new C();
        master = ctx.createGain();
        master.gain.value = muted ? 0 : MASTER_GAIN;
        master.connect(ctx.destination);
        noiseBuf = makeNoise();
        ctx.onstatechange = function () { if (stateListener) { stateListener(); } };
      }
      if (ctx.state !== 'running') {
        var p = ctx.resume();
        if (p && p.then) {
          p.then(function () { if (stateListener) { stateListener(); } }, function () { /* 許可されなければ無音のまま */ });
        }
      }
    } catch (e) {
      enabled = false;
    }
    if (stateListener) { stateListener(); }
  }

  function init(onStateChange) {
    stateListener = onStateChange || null;
    if (unlockBound) { return; }
    unlockBound = true;
    ['pointerdown', 'keydown', 'touchend', 'click'].forEach(function (name) {
      document.addEventListener(name, unlock, { passive: true });
    });
  }

  // タブに戻ったあとなど、止まっていたら再開を試みる（作成済みのときだけ）
  function tryResume() {
    if (!ctx || !enabled) { return; }
    try {
      if (ctx.state !== 'running') {
        var p = ctx.resume();
        if (p && p.then) { p.then(function () { if (stateListener) { stateListener(); } }, function () {}); }
      }
    } catch (e) { /* 何もしない */ }
  }

  function makeNoise() {
    var len = Math.floor(ctx.sampleRate * 1.0);
    var buf = ctx.createBuffer(1, len, ctx.sampleRate);
    var d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) { d[i] = Math.random() * 2 - 1; }
    return buf;
  }

  function ready() { return enabled && ctx && master && isRunning() && !muted; }

  function voiceStart() { voices++; }
  function voiceEnd() { voices = Math.max(0, voices - 1); }

  // 単音: type 波形、f0 → f1 へ周波数を動かす、dur 秒、音量 vol、delay 秒後に開始
  // priority が true の音（ゲームオーバー・クリアの音型）は上限の判定を飛ばして必ず鳴らす。枠には数える。
  // 1 回の呼び出しで最大 11 音と有限なので、P-58 の趣旨（音が無限に積み上がらない）は守れる（Q-04）
  function tone(type, f0, f1, dur, vol, delay, filterHz, priority) {
    if (!priority && voices >= MAX_VOICES) { return; }
    var t0 = now() + (delay || 0);
    var osc = ctx.createOscillator();
    var g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t0);
    if (f1 && f1 !== f0) { osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur); }
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    var out = g;
    osc.connect(g);
    if (filterHz) {
      var f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = filterHz;
      g.connect(f);
      out = f;
    }
    out.connect(master);
    voiceStart();
    osc.onended = function () { voiceEnd(); };
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  // ノイズ: lowpass の開始・終了周波数、長さ、音量
  function noise(dur, vol, fromHz, toHz, delay, filterType, priority) {
    if (!priority && voices >= MAX_VOICES) { return; }
    var t0 = now() + (delay || 0);
    var src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    var f = ctx.createBiquadFilter();
    f.type = filterType || 'lowpass';
    f.frequency.setValueAtTime(fromHz, t0);
    f.frequency.exponentialRampToValueAtTime(Math.max(40, toHz), t0 + dur);
    var g = ctx.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f);
    f.connect(g);
    g.connect(master);
    voiceStart();
    src.onended = function () { voiceEnd(); };
    // ノイズ元は 1.0 秒。開始位置 + 長さが 1.0 を超えて途切れないようにする（Q-12）
    src.start(t0, Math.random() * Math.max(0, 1.0 - dur));
    src.stop(t0 + dur + 0.02);
  }

  function safe(fn) {
    return function () {
      if (!ready()) { return; }
      try { fn.apply(null, arguments); } catch (e) { enabled = false; }
    };
  }

  // ---- S-01〜S-03 発射 ----
  var shot = safe(function (weapon) {
    if (weapon === 'normal') {
      tone('sine', 720, 480, 0.09, 0.34);                         // ポッ
    } else if (weapon === 'machinegun') {
      mgToggle ^= 1;
      if (mgToggle) { tone('square', 1900, 1300, 0.03, 0.18, 0, 5200); }   // 2 発に 1 回のクリック
    } else if (weapon === 'bazooka') {
      tone('sine', 190, 55, 0.4, 0.55);                           // 低い下降
      noise(0.3, 0.32, 1800, 200);
    }
  });

  // ---- S-05 撃破（種類で長さが違う）----
  var kill = safe(function (kind) {
    if (kind === 'boss') {
      noise(1.0, 0.62, 3200, 90);
      tone('sine', 130, 38, 0.9, 0.6);
      noise(0.5, 0.4, 5000, 400, 0.15);
    } else if (kind === 'giant') {
      noise(0.42, 0.5, 2600, 140);
      tone('sine', 150, 55, 0.3, 0.4);
    } else if (kind === 'elite') {
      noise(0.24, 0.42, 3000, 220);
    } else {
      noise(0.11, 0.34, 3600, 500);
    }
  });

  // ---- 接触（S-05 の短い版）----
  var contact = safe(function () {
    noise(0.07, 0.3, 2400, 400);
    tone('triangle', 240, 140, 0.08, 0.2);
  });

  // ---- S-06 ゲート ----
  var gate = safe(function (ev) {
    var up = ev.after > ev.before;
    if (!up) {
      tone('sawtooth', 520, 190, 0.28, 0.22, 0, 2200);          // 下降
      return;
    }
    if (ev.op === 'x2') {
      tone('triangle', 660, 660, 0.12, 0.32);
      tone('triangle', 880, 880, 0.12, 0.32, 0.07);
      tone('triangle', 1320, 1320, 0.2, 0.34, 0.14);            // ×2 はさらに高い
    } else {
      tone('triangle', 440, 440, 0.1, 0.3);
      tone('triangle', 660, 660, 0.16, 0.3, 0.07);               // 上昇
    }
  });

  // 武器取得（S-06 の上昇音を流用）
  var pick = safe(function () {
    tone('triangle', 520, 520, 0.08, 0.28);
    tone('triangle', 780, 780, 0.08, 0.28, 0.06);
    tone('triangle', 1040, 1040, 0.16, 0.3, 0.12);
  });

  // 列数が増えた（火力 UP）ときの上昇チャイム。武器取得(pick 520→1040)より高い 784→1047→1568、正弦波
  var powerUp = safe(function () {
    tone('sine', 784, 784, 0.1, 0.3);
    tone('sine', 1047, 1047, 0.1, 0.3, 0.06);
    tone('sine', 1568, 1568, 0.22, 0.32, 0.12);
  });

  // ---- S-07 ゲームオーバー（下降する音型）----
  var gameOver = safe(function () {
    var notes = [392, 330, 262, 196];
    for (var i = 0; i < notes.length; i++) {
      tone('triangle', notes[i], notes[i] * 0.97, 0.3, 0.38, i * 0.22, 2400, true);
    }
    tone('sawtooth', 98, 65, 0.7, 0.2, 0.7, 700, true);
  });

  // ---- S-08 クリア（明るいファンファーレ）----
  var clear = safe(function () {
    var notes = [523, 659, 784, 1047];
    for (var i = 0; i < notes.length; i++) {
      tone('square', notes[i], notes[i], 0.16, 0.16, i * 0.12, 3600, true);
      tone('triangle', notes[i], notes[i], 0.2, 0.3, i * 0.12, 0, true);
    }
    var t = 0.5;
    tone('square', 1047, 1047, 0.5, 0.14, t, 3600, true);
    tone('triangle', 784, 784, 0.5, 0.26, t, 0, true);
    tone('triangle', 1319, 1319, 0.5, 0.24, t, 0, true);
  });

  // ---- 全クリア（S-08 を 1 オクターブ上げ、終わりの和音を 0.9 秒に延ばした別の音型）----
  // ステージ 3 のクリア音（clear）と全クリア画面へ進む音（allClear）は別（同じ音が続けて 2 回鳴らない）
  var allClear = safe(function () {
    var notes = [1047, 1319, 1568, 2093];
    for (var i = 0; i < notes.length; i++) {
      tone('square', notes[i], notes[i], 0.16, 0.12, i * 0.12, 5200, true);
      tone('triangle', notes[i], notes[i], 0.2, 0.28, i * 0.12, 0, true);
    }
    var t = 0.5;
    tone('square', 2093, 2093, 0.9, 0.1, t, 5200, true);
    tone('triangle', 1568, 1568, 0.9, 0.24, t, 0, true);
    tone('triangle', 2637, 2637, 0.9, 0.22, t, 0, true);
  });

  // ---- S-04 レーザー: 状態同期の持続音（ノコギリ波＋ローパス）----
  // 持続音も発音枠（P-58）に計上する。解放は 1 回だけ（G2 F-07）
  function laserRelease(l) {
    if (l && l.counted) { l.counted = false; voiceEnd(); }
  }

  function laserStop() {
    if (!laser) { return; }
    var l = laser;
    laser = null;
    laserRelease(l);
    try {
      var t = ctx.currentTime;
      l.gain.gain.cancelScheduledValues(t);
      l.gain.gain.setValueAtTime(l.gain.gain.value, t);
      l.gain.gain.linearRampToValueAtTime(0, t + 0.04);
      l.osc.stop(t + 0.06);
      l.osc2.stop(t + 0.06);
      l.lfo.stop(t + 0.06);
    } catch (e) { /* すでに止まっていれば何もしない */ }
  }

  function laserStart() {
    if (laser) { return; }
    if (voices >= MAX_VOICES) { return; }   // 枠が空くまで始めない（setLaser が毎コマ再試行する）
    var t = ctx.currentTime;
    var osc = ctx.createOscillator();
    var osc2 = ctx.createOscillator();
    var lfo = ctx.createOscillator();
    var lfoGain = ctx.createGain();
    var filter = ctx.createBiquadFilter();
    var g = ctx.createGain();
    osc.type = 'sawtooth';
    osc2.type = 'sawtooth';
    osc.frequency.value = 150;
    osc2.frequency.value = 153;
    lfo.type = 'sine';
    lfo.frequency.value = 7;
    lfoGain.gain.value = 260;
    filter.type = 'lowpass';
    filter.frequency.value = 900;
    filter.Q.value = 4;
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);
    osc.connect(filter);
    osc2.connect(filter);
    filter.connect(g);
    g.connect(master);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.2, t + 0.05);
    osc.start(t);
    osc2.start(t);
    lfo.start(t);
    laser = { osc: osc, osc2: osc2, lfo: lfo, gain: g, counted: true };
    voiceStart();
  }

  // 今と同じなら何もしない
  function setLaser(on) {
    try {
      if (on && ready()) {
        if (!laser) { laserStart(); }
      } else if (laser) {
        laserStop();
      }
    } catch (e) {
      enabled = false;
      laserRelease(laser);
      laser = null;
    }
  }

  // ミュート（マスター Gain を 0 に。再生中の音も止まる）
  function setMuted(m) {
    muted = !!m;
    if (!ctx || !master) { return; }
    try {
      var t = ctx.currentTime;
      master.gain.cancelScheduledValues(t);
      master.gain.setValueAtTime(muted ? 0 : MASTER_GAIN, t);
    } catch (e) { /* 無音で続行 */ }
    if (muted) { laserStop(); }
  }

  var api = {
    init: init, unlock: unlock, tryResume: tryResume, isRunning: isRunning,
    setMuted: setMuted, setLaser: setLaser,
    shot: shot, kill: kill, contact: contact, gate: gate, pick: pick, powerUp: powerUp, gameOver: gameOver, clear: clear, allClear: allClear,
    isEnabled: function () { return enabled; }
  };
  if (IS_NODE) { module.exports = api; } else { BB.audio = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
