/* 効果音: Web Audio でその場で合成する（音声ファイルなし）。最初の操作まで AudioContext を作らない。 */
(function () {
  'use strict';
  let ctx = null, master = null, muted = false, noiseBuf = null;
  const last = {};

  function unlock() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try {
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = muted ? 0 : 0.5;
        master.connect(ctx.destination);
        noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
        const d = noiseBuf.getChannelData(0);
        let s = 12345; // 決まった種の擬似乱数（音の質感用）
        for (let i = 0; i < d.length; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; d[i] = s / 0x3fffffff - 1; }
      } catch (e) { ctx = null; return; }
    }
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
  }

  function throttle(key, sec) {
    if (!ctx) return true;
    const t = ctx.currentTime;
    if (last[key] && t - last[key] < sec) return true;
    last[key] = t; return false;
  }

  function tone(type, f0, f1, dur, vol, delay = 0) {
    if (!ctx || muted) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t);
    if (f1) o.frequency.exponentialRampToValueAtTime(Math.max(f1, 20), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
  }
  function noise(dur, vol, freq, delay = 0) {
    if (!ctx || muted) return;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource(); src.buffer = noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(80, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g); g.connect(master); src.start(t); src.stop(t + dur);
  }

  let laserNode = null;
  function setLaser(on) {
    if (!ctx) return;
    if (on && !muted && !laserNode) {
      const o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sawtooth'; o.frequency.value = 220; o2.type = 'sine'; o2.frequency.value = 7;
      const lfo = ctx.createGain(); lfo.gain.value = 30; o2.connect(lfo); lfo.connect(o.frequency);
      g.gain.value = 0.0; g.gain.linearRampToValueAtTime(0.05, ctx.currentTime + 0.1);
      o.connect(g); g.connect(master); o.start(); o2.start();
      laserNode = { o, o2, g };
    } else if ((!on || muted) && laserNode) {
      const n = laserNode; laserNode = null;
      n.g.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
      setTimeout(() => { try { n.o.stop(); n.o2.stop(); } catch (e) {} }, 200);
    }
  }

  const SFX = {
    unlock,
    get muted() { return muted; },
    setMuted(m) {
      muted = m;
      if (master) master.gain.value = m ? 0 : 0.5;
      if (m) setLaser(false);
    },
    setLaser,
    shot(weapon) {
      if (weapon === 'normal') { if (!throttle('n', 0.05)) tone('square', 880, 440, 0.09, 0.12); }
      else if (weapon === 'machinegun') { if (!throttle('m', 0.07)) { tone('square', 1400, 900, 0.035, 0.06); noise(0.03, 0.05, 4000); } }
      else if (weapon === 'bazooka') { if (!throttle('b', 0.1)) { tone('sawtooth', 160, 60, 0.3, 0.18); noise(0.25, 0.15, 1200); } }
    },
    hit(weapon) { if (weapon === 'bazooka' && !throttle('bh', 0.08)) { noise(0.5, 0.35, 900); tone('sine', 90, 40, 0.4, 0.3); } },
    kill(kind) {
      if (kind === 'boss') { noise(1.2, 0.5, 1500); tone('sawtooth', 300, 40, 1.2, 0.25); return; }
      if (throttle('k', 0.04)) return;
      const big = kind === 'giant' || kind === 'elite';
      tone('triangle', big ? 500 : 900, big ? 120 : 300, big ? 0.25 : 0.12, 0.14); noise(big ? 0.3 : 0.1, 0.1, 2500);
    },
    gate(good) {
      if (good) { tone('sine', 660, 0, 0.1, 0.18); tone('sine', 990, 0, 0.16, 0.18, 0.07); }
      else { tone('sine', 400, 200, 0.25, 0.2); }
    },
    item() { [523, 659, 784, 1046].forEach((f, i) => tone('triangle', f, 0, 0.12, 0.16, i * 0.06)); },
    contact() { if (!throttle('c', 0.08)) tone('square', 140, 70, 0.12, 0.12); },
    boss() { tone('sawtooth', 110, 90, 0.6, 0.2); tone('sawtooth', 116, 92, 0.6, 0.2, 0.3); },
    reelTick() { if (!throttle('rt', 0.06)) tone('square', 1800, 0, 0.025, 0.05); },
    roulette(up) {
      [659, 784, 988, 1318].forEach((f, i) => tone('triangle', f, 0, 0.14, 0.16, i * 0.05));
      if (up) [1318, 1568, 2093].forEach((f, i) => tone('square', f, 0, 0.12, 0.09, 0.25 + i * 0.07));
    },
    mystery(kind) { // jackpot / good / bad
      if (kind === 'jackpot') [523, 659, 784, 1046, 1318, 1568, 2093].forEach((f, i) => tone('square', f, 0, 0.12, 0.1, i * 0.06));
      else if (kind === 'good') { tone('triangle', 784, 0, 0.1, 0.16); tone('triangle', 1175, 0, 0.18, 0.16, 0.08); }
      else { tone('sawtooth', 300, 120, 0.35, 0.12); }
    },
    fork() { tone('sine', 520, 700, 0.12, 0.1); },
    fever() { for (let i = 0; i < 8; i++) tone('square', 600 + i * 120, 0, 0.08, 0.08, i * 0.04); },
    warn() { for (let i = 0; i < 3; i++) tone('sawtooth', 880, 660, 0.12, 0.12, i * 0.16); },
    slam(hit) { noise(0.6, 0.45, 700); tone('sine', hit ? 70 : 110, 35, 0.5, 0.35); },
    chance() { [880, 1175, 1568].forEach((f, i) => tone('triangle', f, 0, 0.12, 0.15, i * 0.07)); },
    enrage() { tone('sawtooth', 90, 60, 0.9, 0.22); tone('sawtooth', 95, 58, 0.9, 0.18, 0.05); noise(0.6, 0.2, 600); },
    sting() { if (!throttle('st', 0.15)) tone('square', 300, 120, 0.1, 0.12); },
    volley() { noise(0.15, 0.12, 3000); },
    buy() { [784, 1046, 1318].forEach((f, i) => tone('triangle', f, 0, 0.1, 0.15, i * 0.05)); },
    over() { [392, 330, 262, 196].forEach((f, i) => tone('triangle', f, 0, 0.3, 0.2, i * 0.18)); },
    clear() { [523, 659, 784, 1046, 1318].forEach((f, i) => tone('square', f, 0, 0.18, 0.12, i * 0.1)); },
  };
  window.SFX = SFX;
})();
