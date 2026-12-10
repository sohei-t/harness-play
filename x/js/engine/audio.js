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
  var lastCritAt = -1;       // クリティカル音は 0.1 秒に 1 回まで（S-18）
  var lastWarnAt = -1;       // 予告・毒針の発射音は同じ瞬間に何本重なっても 1 回にまとめる（同時発音の枠を守る）
  var lastFireAt = -1;
  var lastDiveAt = -1;       // 急降下の予兆の羽音（S-20）は 0.1 秒に 1 回まで
  var lastMWarnAt = -1;      // ミサイルの予告音（S-21）は 0.1 秒に 1 回まで
  var lastMFireAt = -1;      // ミサイルの発射音（S-24）は 0.1 秒に 1 回まで
  var ROULETTE_DELAY = 0.3;  // ガチャの結果の音はルーレット（P-49 の 0.3 秒）が止まってから鳴らす
  var live = [];             // 予約・再生中の短い音のノード（画面遷移で取り消す。L-3）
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

  // 予約した音（未来の時刻に start したもの）を記録しておき、画面遷移で取り消せるようにする（L-3）
  function track(source) {
    var rec = { source: source };
    live.push(rec);
    return rec;
  }
  function untrack(rec) {
    var i = live.indexOf(rec);
    if (i >= 0) { live.splice(i, 1); }
  }

  // 予約済み・再生中の短い音をすべて止める（「次へ」「もう一度」「タイトルへ」「スタート」で前の画面の音を残さない）。
  // 止めたノードの onended で発音枠は戻る。レーザーの持続音は setLaser が別に管理するので触らない
  function cancelScheduled() {
    var list = live;
    live = [];
    for (var i = 0; i < list.length; i++) {
      var src = list[i].source;
      src.onended = null;
      voiceEnd();   // onended を外したので、発音枠はここで戻す
      try { src.stop(0); } catch (e) { /* すでに止まっていれば何もしない */ }
      try { src.disconnect(); } catch (e2) { /* 何もしない */ }
    }
  }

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
    var rec = track(osc);
    osc.onended = function () { untrack(rec); voiceEnd(); };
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
    var rec = track(src);
    src.onended = function () { untrack(rec); voiceEnd(); };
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
  /** S-14: コンボの音程 = 660 Hz × 2^(min(コンボ, 48) / 48)。コンボが伸びるほど高く、最大 1 オクターブ上（SPEC の式は /24 だが説明の「1 オクターブ上」に合わせて /48 にした） */
  function comboPitch(combo) {
    return 660 * Math.pow(2, Math.min(Math.max(0, combo), 48) / 48);
  }

  var kill = safe(function (kind, combo) {
    // コンボ 2 以上のとき、撃破音に短い「ピッ」を重ねる（コンボ 1 では鳴らさない）
    if (combo >= 2 && kind !== 'boss') {
      var f = comboPitch(combo);
      tone('sine', f, f, 0.06, 0.15);
    }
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

  // ---- S-12 ガチャの等級（S-06 の上昇・下降音を等級で鳴らし分ける）----
  // ルーレットの「カチカチ」→ 0.3 秒後に結果の音。大当たりは専用ファンファーレ、当たりは上昇音、ハズレは下降音
  function rouletteTicks() {
    tone('square', 880, 880, 0.03, 0.1, 0, 4200);
    tone('square', 1040, 1040, 0.03, 0.1, 0.1, 4200);
    tone('square', 1240, 1240, 0.03, 0.1, 0.2, 4200);
  }

  function upSound(op, d) {
    if (op === 'x2') {
      tone('triangle', 660, 660, 0.12, 0.32, d);
      tone('triangle', 880, 880, 0.12, 0.32, d + 0.07);
      tone('triangle', 1320, 1320, 0.2, 0.34, d + 0.14);            // ×2 はさらに高い
    } else {
      tone('triangle', 440, 440, 0.1, 0.3, d);
      tone('triangle', 660, 660, 0.16, 0.3, d + 0.07);               // 上昇
    }
  }

  function jackpotFanfare(d) {
    var notes = [523, 659, 784, 1047, 1568];                         // 上昇アルペジオ 5 音・約 0.7 秒
    for (var i = 0; i < notes.length; i++) {
      tone('triangle', notes[i], notes[i], 0.2, 0.34, d + i * 0.1);
      if (i % 2 === 0 || i === 4) { tone('sine', notes[i] * 2, notes[i] * 2, 0.24, 0.16, d + i * 0.1); }
    }
  }

  var gate = safe(function (ev) {
    var tier = ev.tier || (ev.after > ev.before ? 'hit' : 'miss');
    rouletteTicks();
    var d = ROULETTE_DELAY;
    if (tier === 'jackpot') {
      jackpotFanfare(d);
    } else if (tier === 'hit') {
      upSound(ev.op, d);
    } else {
      tone('sawtooth', 520, 190, 0.28, 0.22, d, 2200);              // ハズレの下降
    }
  });

  // S-13 武器ガチャ: 違う武器を引いた = S-10（取得音）／同じ武器（+15）= S-06 の上昇音
  var wgate = safe(function (ev) {
    rouletteTicks();
    var d = ROULETTE_DELAY;
    if (ev && ev.same) {
      upSound('+', d);
      tone('triangle', 880, 880, 0.14, 0.28, d + 0.14);
    } else {
      tone('triangle', 520, 520, 0.08, 0.28, d);
      tone('triangle', 780, 780, 0.08, 0.28, d + 0.06);
      tone('triangle', 1040, 1040, 0.16, 0.3, d + 0.12);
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

  // ---- S-14 コンボの段階（倍率が上がった瞬間のきらめき）----
  var comboUp = safe(function (mult) {
    var base = mult >= 3 ? 1318 : (mult >= 2 ? 1047 : 880);
    tone('sine', base, base, 0.08, 0.2);
    tone('sine', base * 1.5, base * 1.5, 0.14, 0.2, 0.07);
  });

  // ---- S-15 フィーバー ----
  var feverStart = safe(function () {
    var notes = [523, 659, 784, 1047];                                // 開始ジングル（矩形波＋三角波の 4 音・0.6 秒）
    for (var i = 0; i < notes.length; i++) {
      tone('square', notes[i], notes[i], 0.14, 0.12, i * 0.12, 3600);
      tone('triangle', notes[i] * 2, notes[i] * 2, 0.2, 0.26, i * 0.12);
    }
  });

  var feverEnd = safe(function () {
    tone('triangle', 784, 784, 0.12, 0.26);
    tone('triangle', 523, 523, 0.22, 0.26, 0.1);                      // 短い下降 2 音
  });

  // ---- S-16 ボス ----
  var bossWarning = safe(function () {
    for (var i = 0; i < 3; i++) { tone('sawtooth', 110, 98, 0.3, 0.34, i * 0.42, 700); }   // WARNING の低いブザー 3 回
  });

  var bossWarn = safe(function () {
    var t = now();
    if (lastWarnAt >= 0 && t - lastWarnAt < 0.2) { return; }
    lastWarnAt = t;
    tone('square', 880, 880, 0.08, 0.16, 0, 4200);                    // 予告の警告音（880 Hz を 2 回）
    tone('square', 880, 880, 0.08, 0.16, 0.14, 4200);
  });

  var stingFire = safe(function () {
    var t = now();
    if (lastFireAt >= 0 && t - lastFireAt < 0.1) { return; }
    lastFireAt = t;
    noise(0.12, 0.18, 5200, 1600);
  });

  // S-17 毒針の命中: 濁った下降音
  var stingHit = safe(function () {
    tone('sawtooth', 300, 120, 0.2, 0.3, 0, 1800);
    noise(0.1, 0.18, 1600, 300);
  });

  // S-18 クリティカル: 高い金属音。0.1 秒に 1 回まで
  var crit = safe(function () {
    var t = now();
    if (lastCritAt >= 0 && t - lastCritAt < 0.1) { return; }
    lastCritAt = t;
    tone('triangle', 1760, 1760, 0.05, 0.22);
  });

  // S-19 怒り: 低い咆哮
  var enrage = safe(function () {
    tone('sawtooth', 110, 70, 0.5, 0.4, 0, 900);
    noise(0.5, 0.3, 1400, 200);
  });

  var summon = safe(function () {
    tone('triangle', 330, 494, 0.16, 0.24);
    tone('triangle', 494, 659, 0.2, 0.24, 0.12);
  });

  // ステージクリア画面で ★ が 1 つずつ弾むときの音（count 個。start 秒後から 0.3 秒おき。音程は上がっていく）
  var stars = safe(function (count, start) {
    var d0 = start || 0;
    for (var i = 0; i < count; i++) {
      var f = 880 * Math.pow(2, i * 3 / 12);
      tone('triangle', f, f, 0.16, 0.28, d0 + i * 0.3);
      tone('sine', f * 2, f * 2, 0.2, 0.14, d0 + i * 0.3);
    }
  });

  // ゲームオーバー画面で「新記録！」のとき（短い明るい 3 音）
  var newRecord = safe(function (start) {
    var d0 = start || 0;
    tone('triangle', 784, 784, 0.1, 0.28, d0);
    tone('triangle', 988, 988, 0.1, 0.28, d0 + 0.1);
    tone('triangle', 1319, 1319, 0.3, 0.3, d0 + 0.2);
  });

  // ---- v1.2 追加音（S-20〜S-24）----

  // S-20 急降下の予兆: 短い羽音（ノコギリ波 180 Hz に 30 Hz のトレモロ・0.3 秒）。0.1 秒に 1 回まで
  var diveWarn = safe(function () {
    var t = now();
    if (lastDiveAt >= 0 && t - lastDiveAt < 0.1) { return; }
    lastDiveAt = t;
    if (voices + 2 > MAX_VOICES) { return; }
    var dur = 0.3;
    var osc = ctx.createOscillator();
    var g = ctx.createGain();
    var lfo = ctx.createOscillator();
    var depth = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(180, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.16, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(30, t);
    depth.gain.setValueAtTime(0.08, t);          // トレモロの深さ（音量が 30 Hz で揺れる）
    lfo.connect(depth);
    depth.connect(g.gain);
    var f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 1400;
    osc.connect(g);
    g.connect(f);
    f.connect(master);
    voiceStart(); voiceStart();
    var r1 = track(osc);
    var r2 = track(lfo);
    osc.onended = function () { untrack(r1); voiceEnd(); };
    lfo.onended = function () { untrack(r2); voiceEnd(); };
    osc.start(t); osc.stop(t + dur + 0.02);
    lfo.start(t); lfo.stop(t + dur + 0.02);
  });

  // S-21 ミサイルの予告: 短い電子音（矩形波 1320 Hz・0.06 秒）。0.1 秒に 1 回まで
  var missileWarn = safe(function () {
    var t = now();
    if (lastMWarnAt >= 0 && t - lastMWarnAt < 0.1) { return; }
    lastMWarnAt = t;
    tone('square', 1320, 1320, 0.06, 0.14, 0, 5200);
  });

  // S-24 ミサイルの発射: ノイズの「シュッ」＋低めの下降音。0.1 秒に 1 回まで
  var missileFire = safe(function () {
    var t = now();
    if (lastMFireAt >= 0 && t - lastMFireAt < 0.1) { return; }
    lastMFireAt = t;
    noise(0.14, 0.2, 6000, 1200);
    tone('sawtooth', 520, 260, 0.12, 0.14, 0, 2400);
  });

  // S-22 ミサイルの命中: 毒針の命中（S-17）と同じ音型を少し高く（360 → 160 Hz）
  var missileHit = safe(function () {
    tone('sawtooth', 360, 160, 0.2, 0.3, 0, 2000);
    noise(0.1, 0.18, 1800, 360);
  });

  // S-23 ミサイルの撃墜: 高い破裂音（ノイズ 0.05 秒＋三角波 1200 → 1800 Hz）。コンボの「ピッ」（S-14）も重ねる
  var missileDown = safe(function (combo) {
    noise(0.05, 0.3, 5200, 1400);
    tone('triangle', 1200, 1800, 0.08, 0.22);
    if (combo >= 2) {
      var f = comboPitch(combo);
      tone('sine', f, f, 0.06, 0.15);
    }
  });

  var api = {
    init: init, unlock: unlock, tryResume: tryResume, isRunning: isRunning,
    setMuted: setMuted, setLaser: setLaser, cancelScheduled: cancelScheduled,
    shot: shot, kill: kill, contact: contact, gate: gate, wgate: wgate, pick: pick,
    comboPitch: comboPitch, comboUp: comboUp, feverStart: feverStart, feverEnd: feverEnd, bossWarning: bossWarning, bossWarn: bossWarn,
    stingFire: stingFire, stingHit: stingHit, crit: crit, enrage: enrage, summon: summon, diveWarn: diveWarn, missileWarn: missileWarn, missileFire: missileFire, missileHit: missileHit, missileDown: missileDown, stars: stars, newRecord: newRecord, powerUp: powerUp, gameOver: gameOver, clear: clear, allClear: allClear,
    isEnabled: function () { return enabled; }
  };
  if (IS_NODE) { module.exports = api; } else { BB.audio = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
