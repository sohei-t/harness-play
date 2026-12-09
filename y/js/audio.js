/* Web Audio で合成する効果音（音声ファイルなし）。最初の操作まで AudioContext を作らない。 */
(function () {
  'use strict';
  var ctx = null, master = null, muted = false, noiseBuf = null, laser = null;
  var lastShot = 0;

  function unlock() {
    if (!ctx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try {
        ctx = new AC();
        master = ctx.createGain(); master.gain.value = muted ? 0 : 0.5; master.connect(ctx.destination);
        noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.6, ctx.sampleRate);
        var d = noiseBuf.getChannelData(0);
        for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      } catch (e) { ctx = null; return; }
    }
    if (ctx.state === 'suspended') { try { ctx.resume(); } catch (e) {} }
  }

  function ready() { return ctx && ctx.state === 'running' && !muted; }

  function tone(f, dur, type, vol, f2, delay) {
    if (!ready()) return;
    var t = ctx.currentTime + (delay || 0);
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol || 0.2, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
  }

  function noise(dur, vol, freq, q) {
    if (!ready()) return;
    var t = ctx.currentTime;
    var s = ctx.createBufferSource(); s.buffer = noiseBuf;
    var f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(freq || 1200, t);
    f.frequency.exponentialRampToValueAtTime(60, t + dur); f.Q.value = q || 1;
    var g = ctx.createGain(); g.gain.setValueAtTime(vol || 0.3, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(master); s.start(t); s.stop(t + dur);
  }

  var SFX = {
    shoot: function (w) {
      if (!ready()) return;
      var now = ctx.currentTime;
      if (w === 'machine') { if (now - lastShot < 0.07) return; lastShot = now; tone(900, 0.05, 'square', 0.05, 500); return; }
      if (w === 'bazooka') { tone(160, 0.25, 'sawtooth', 0.18, 50); noise(0.25, 0.15, 800); return; }
      tone(660, 0.1, 'triangle', 0.12, 1200);
    },
    hit: function () { tone(1400, 0.03, 'square', 0.025, 900); },
    kill: function (type) {
      if (type === 'boss') { noise(1.2, 0.5, 2000); tone(120, 1.0, 'sawtooth', 0.25, 30); return; }
      var big = type === 'giant' ? 2 : type === 'elite' ? 1.4 : 1;
      if (type === 'grunt' && ctx && ctx.currentTime - (SFX._k || 0) < 0.04) return;
      SFX._k = ctx && ctx.currentTime;
      noise(0.15 * big, 0.12 * big, 2400 / big); tone(500 / big, 0.12 * big, 'triangle', 0.08, 120);
    },
    explode: function () { noise(0.5, 0.45, 1500); tone(90, 0.4, 'sine', 0.3, 35); },
    gate: function (good) {
      if (good) { tone(660, 0.1, 'sine', 0.18); tone(880, 0.1, 'sine', 0.18, null, 0.08); tone(1320, 0.18, 'sine', 0.18, null, 0.16); }
      else { tone(400, 0.25, 'sawtooth', 0.12, 150); }
    },
    weapon: function () { [523, 659, 784, 1047].forEach(function (f, i) { tone(f, 0.12, 'square', 0.08, null, i * 0.06); }); },
    contact: function () { tone(220, 0.08, 'square', 0.06, 110); },
    gameover: function () { [392, 330, 262, 196].forEach(function (f, i) { tone(f, 0.35, 'triangle', 0.2, f * 0.97, i * 0.25); }); },
    lock: function () { tone(300, 0.08, 'square', 0.1, 600); tone(600, 0.1, 'square', 0.08, null, 0.06); },
    tick: function (k) { tone(900 + k * 900, 0.03, 'square', 0.05); },
    reveal: function () { tone(1568, 0.25, 'triangle', 0.1); },
    jackpot: function () {
      [523, 659, 784, 1047, 1319, 1568, 2093].forEach(function (f, i) { tone(f, 0.18, 'square', 0.09, null, i * 0.05); });
      [1047, 1319, 1568].forEach(function (f) { tone(f, 0.8, 'triangle', 0.08, null, 0.4); });
      noise(0.6, 0.15, 6000);
    },
    fever: function () { [392, 523, 659, 784, 1047].forEach(function (f, i) { tone(f, 0.14, 'sawtooth', 0.07, null, i * 0.06); }); },
    combo: function (c) { tone(880 + Math.min(c, 100) * 8, 0.1, 'triangle', 0.1); },
    boss: function () { tone(110, 0.6, 'sawtooth', 0.15, 80); tone(116, 0.6, 'sawtooth', 0.12, 82, 0.3); },
    buy: function () { [784, 1047, 1319].forEach(function (f, i) { tone(f, 0.12, 'triangle', 0.12, null, i * 0.07); }); },
    warn: function () { tone(880, 0.12, 'square', 0.1); tone(880, 0.12, 'square', 0.1, null, 0.2); tone(880, 0.12, 'square', 0.1, null, 0.4); },
    rain: function () { noise(0.35, 0.3, 4000, 2); },
    ouch: function () { tone(300, 0.2, 'sawtooth', 0.15, 90); },
    dodge: function () { tone(1046, 0.08, 'sine', 0.12); tone(1568, 0.12, 'sine', 0.12, null, 0.07); },
    bossShot: function () { tone(500, 0.15, 'sawtooth', 0.08, 200); },
    summon: function () { tone(200, 0.3, 'square', 0.08, 400); },
    rage: function () { tone(80, 0.8, 'sawtooth', 0.22, 40); noise(0.6, 0.3, 900); },
    clear: function () { [523, 659, 784, 659, 784, 1047].forEach(function (f, i) { tone(f, 0.2, 'square', 0.1, null, i * 0.12); tone(f / 2, 0.2, 'triangle', 0.12, null, i * 0.12); }); }
  };

  function setLaser(on) {
    if (!ctx) return;
    if (on && !laser && !muted) {
      try {
        var o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'sawtooth'; o.frequency.value = 110; o2.type = 'sine'; o2.frequency.value = 7;
        var lg = ctx.createGain(); lg.gain.value = 30; o2.connect(lg); lg.connect(o.frequency);
        var f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 3;
        g.gain.value = 0.0001; g.gain.exponentialRampToValueAtTime(0.06, ctx.currentTime + 0.1);
        o.connect(f); f.connect(g); g.connect(master); o.start(); o2.start();
        laser = { o: o, o2: o2, g: g };
      } catch (e) { laser = null; }
    } else if ((!on || muted) && laser) {
      var l = laser; laser = null;
      try { l.g.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.03); l.o.stop(ctx.currentTime + 0.15); l.o2.stop(ctx.currentTime + 0.15); } catch (e) {}
    }
  }

  window.BeeAudio = {
    unlock: unlock,
    play: function (name, arg) { try { SFX[name] && SFX[name](arg); } catch (e) {} },
    setLaser: setLaser,
    isMuted: function () { return muted; },
    setMuted: function (m) {
      muted = m;
      if (master) master.gain.value = m ? 0 : 0.5;
      if (m) setLaser(false);
    }
  };
})();
