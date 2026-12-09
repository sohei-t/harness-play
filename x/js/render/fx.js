/* js/render/fx.js — BB.fx（粒・爆発・跳ねる数字・画面揺れ・被弾点滅・レーザーの光） */
(function (root) {
  'use strict';
  var IS_NODE = typeof module === 'object' && module !== null && typeof module.exports === 'object';
  var BB = IS_NODE ? null : (root.BB = root.BB || {});
  function dep(name, path) { return IS_NODE ? require(path) : BB[name]; }

  var config = dep('config', '../rules/config.js');
  var formulas = dep('formulas', '../rules/formulas.js');
  var poolLib = dep('pool', './pool.js');
  var sprites = dep('sprites', './sprites.js');

  var TAU = Math.PI * 2;

  // 同時上限（SPEC P-51 / P-52 / P-53）
  var CAP_PARTICLES = 300;
  var CAP_POPUPS = 16;
  var CAP_EXPLOSIONS = 8;
  // 1 撃破あたりの破片数（P-55）
  var SHARDS = { zako: 8, elite: 16, giant: 32, boss: 80 };
  var KILL_COLORS = {
    zako: ['#ffb02a', '#2a1604', '#fff0a0'],
    elite: ['#e0312d', '#1a0808', '#ffd07a'],
    giant: ['#6a3a3a', '#e8a820', '#ff6a30'],
    boss: ['#ffc61a', '#3c1c14', '#ff3b1f', '#fff3a0']
  };
  var HIT_FLASH = 0.08;
  // 画面揺れ（P-56）: 振れ幅 px と秒数
  var SHAKE_BLAST = { amp: 3, dur: 0.25 };   // バズーカの爆風
  var SHAKE_BOSS = { amp: 10, dur: 0.6 };    // ボス撃破

  var particles = null;
  var popups = null;
  var explosions = null;
  var flash = null;            // 敵 id → 白点滅の残り秒
  var quality = 1;             // 1 通常 / 0.5 粒を半分に（自動品質調整）
  var rngState = 12345;
  var shakeAmp = 0;
  var shakeTime = 0;
  var shakeDur = 1;
  var shakeX = 0;
  var shakeY = 0;
  var hurt = 0;
  var dtNow = 0;

  function rnd() {
    rngState = (rngState + 0x6D2B79F5) >>> 0;
    var t = rngState;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function init(seed) {
    rngState = (seed || 20260917) >>> 0;
    particles = poolLib.createPool(CAP_PARTICLES, function () {
      return { x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 2, color: '#fff', glow: null, drag: 0, grow: 0 };
    });
    popups = poolLib.createPool(CAP_POPUPS, function () {
      return { x: 0, y: 0, text: '', life: 0, max: 1, color: '#fff', font: '', size: 14, seed: 0 };
    });
    explosions = poolLib.createPool(CAP_EXPLOSIONS, function () {
      return { x: 0, y: 0, radius: 0, life: 0, max: 1 };
    });
    flash = new Map();
    clear();
  }

  function clear() {
    if (particles) { particles.releaseWhere(always); }
    if (popups) { popups.releaseWhere(always); }
    if (explosions) { explosions.releaseWhere(always); }
    if (flash) { flash.clear(); }
    shakeAmp = 0; shakeTime = 0; shakeX = 0; shakeY = 0; hurt = 0;
  }

  function always() { return true; }
  function isDead(o) { return o.life <= 0; }

  function setQuality(q) { quality = q; }

  // ------------------------------------------------------------ 生成

  function spawnParticle(x, y, vx, vy, life, size, color, glow, drag) {
    // 品質を下げたときは使う粒の上限を半分にする（プールの容量そのものは変えない）
    if (quality < 1 && particles.activeCount() >= CAP_PARTICLES * quality) { return null; }
    var p = particles.acquire();
    p.x = x; p.y = y; p.vx = vx; p.vy = vy;
    p.life = life; p.max = life; p.size = size; p.color = color; p.glow = glow; p.drag = drag; p.grow = 0;
    return p;
  }

  function burst(x, y, n, speedMin, speedMax, colors, sizeMin, sizeMax, lifeMin, lifeMax) {
    for (var i = 0; i < n; i++) {
      var a = rnd() * TAU;
      var sp = speedMin + rnd() * (speedMax - speedMin);
      spawnParticle(x, y, Math.cos(a) * sp, Math.sin(a) * sp,
        lifeMin + rnd() * (lifeMax - lifeMin), sizeMin + rnd() * (sizeMax - sizeMin),
        colors[Math.floor(rnd() * colors.length)], null, 3.2);
    }
  }

  function kill(ev) {
    var colors = KILL_COLORS[ev.kind] || KILL_COLORS.zako;
    var n = SHARDS[ev.kind] || 8;
    var big = ev.kind === 'boss' ? 1.6 : (ev.kind === 'giant' ? 1.2 : 1);
    burst(ev.x, ev.y, n, 70 * big, 230 * big, colors, 2, 4.6 * big, 0.45, 0.9);
    // 光る芯
    spawnParticle(ev.x, ev.y, 0, 0, 0.22, ev.kind === 'boss' ? 150 : (ev.kind === 'giant' ? 90 : 46), '#fff', 'gold', 0);
    popup(ev.x, ev.y - 6, '+' + ev.maxHp, '#fff3a0', ev.kind === 'boss' ? 26 : (ev.kind === 'giant' ? 20 : 15));
    if (ev.kind === 'boss') {
      explosion(ev.x, ev.y, 90);
      explosion(ev.x - 80, ev.y + 10, 55);
      explosion(ev.x + 80, ev.y - 6, 55);
    }
  }

  function hit(ev) {
    flash.set(ev.enemyId, HIT_FLASH);
    // レーザーは毎ステップ当たるので、火花は間引く
    if (ev.cause === 'laser') {
      if (rnd() < 0.08) { burst(ev.x + (rnd() - 0.5) * 20, ev.y, 1, 40, 120, ['#aef', '#fff'], 1.6, 2.6, 0.18, 0.3); }
    } else {
      burst(ev.x, ev.y, 3, 50, 150, ['#fff', '#ffe27a'], 1.6, 2.8, 0.15, 0.3);
    }
  }

  // 発射の光は列数に比例して大きくする（Q-08: 数が増えると撃ち出しの光も大きくなる）
  function muzzle(ev) {
    var x = ev.x;
    var y = ev.y;
    var lanes = ev.lanes > 0 ? ev.lanes : 1;
    if (ev.weapon === 'bazooka') {
      spawnParticle(x, y, 0, 0, 0.14, 40 + 6 * lanes, '#fff', 'gold', 0);
      burst(x, y, 6, 60, 180, ['#ffb81c', '#fff0a0'], 2, 3.6, 0.2, 0.4);
    } else if (ev.weapon === 'machinegun') {
      spawnParticle(x, y, 0, 0, 0.06, 17 + 3 * lanes, '#fff', 'white', 0);
    } else {
      spawnParticle(x, y, 0, 0, 0.09, 22 + 6 * lanes, '#fff', 'gold', 0);
    }
  }

  // 列数が増えた瞬間: 群れの周りに広がる金色の光の輪（0.35 秒・直径は群れ半径の 2 倍 → 4 倍）
  var RING_TIME = 0.35;
  function powerRing(x, y, swarmR) {
    var p = spawnParticle(x, y, 0, 0, RING_TIME, swarmR * 2, '#fff', 'gold', 0);
    if (p) { p.grow = (swarmR * 2) / RING_TIME; }
  }

  // ゲートで数が増えたとき、増えた量に比例した粒（最大 24）を群れから出す
  function gainBurst(x, y, gain) {
    var n = Math.min(24, 4 + Math.floor(gain / 5));
    burst(x, y, n, 50, 190, ['#ffe14a', '#ffc61a', '#fff3a0'], 1.8, 3.4, 0.3, 0.6);
    return n;
  }

  function explosion(x, y, radius) {
    var e = explosions.acquire();
    e.x = x; e.y = y; e.radius = radius; e.life = 0.5; e.max = 0.5;
    burst(x, y, 14, 80, 260, ['#ffb81c', '#ff6a1a', '#fff0a0', '#6a3a1a'], 2, 5, 0.35, 0.7);
  }

  function popup(x, y, text, color, size) {
    var p = popups.acquire();
    p.x = x; p.y = y; p.text = text; p.color = color; p.size = size;
    p.life = 0.95; p.max = 0.95;
    p.font = '900 ' + size + 'px ' + sprites.FONT;
    p.seed = rnd() * 6;
  }

  function shake(amp, dur) {
    var cur = shakeTime > 0 ? shakeAmp * (shakeTime / shakeDur) : 0;
    if (amp >= cur) { shakeAmp = amp; shakeDur = dur; shakeTime = dur; }
  }

  function shakeBlast() { shake(SHAKE_BLAST.amp, SHAKE_BLAST.dur); }
  function shakeBoss() { shake(SHAKE_BOSS.amp, SHAKE_BOSS.dur); }

  function contact(x, y) {
    burst(x, y, 10, 60, 200, ['#ff3b30', '#ff9a40', '#fff0c0'], 2, 3.6, 0.25, 0.5);
    hurt = 0.28;
  }

  function flashOf(id) {
    var v = flash.get(id);
    return v === undefined ? 0 : v;
  }

  // ------------------------------------------------------------ 更新

  function updateParticle(p) {
    p.life -= dtNow;
    if (p.grow !== 0) { p.size += p.grow * dtNow; }
    p.x += p.vx * dtNow;
    p.y += p.vy * dtNow;
    if (p.drag > 0) {
      var k = 1 - p.drag * dtNow;
      if (k < 0) { k = 0; }
      p.vx *= k; p.vy *= k;
    }
  }
  function updatePopup(p) { p.life -= dtNow; }
  function updateExplosion(e) { e.life -= dtNow; }
  function decayFlash(v, id, map) {
    var nv = v - dtNow;
    if (nv <= 0) { map.delete(id); } else { map.set(id, nv); }
  }

  function update(dt) {
    dtNow = dt;
    particles.forEachActive(updateParticle);
    particles.releaseWhere(isDead);
    popups.forEachActive(updatePopup);
    popups.releaseWhere(isDead);
    explosions.forEachActive(updateExplosion);
    explosions.releaseWhere(isDead);
    if (flash.size > 0) { flash.forEach(decayFlash); }
    if (hurt > 0) { hurt = Math.max(0, hurt - dt); }
    if (shakeTime > 0) {
      shakeTime = Math.max(0, shakeTime - dt);
      var k = shakeAmp * (shakeTime / shakeDur);
      shakeX = (rnd() - 0.5) * 2 * k;
      shakeY = (rnd() - 0.5) * 2 * k;
    } else {
      shakeX = 0; shakeY = 0;
    }
  }

  // ------------------------------------------------------------ 描画

  var ctxNow = null;

  function drawShard(p) {
    if (p.glow) { return; }
    var a = p.life / p.max * 1.8;
    ctxNow.globalAlpha = a > 1 ? 1 : a;
    ctxNow.strokeStyle = p.color;
    ctxNow.lineWidth = p.size;
    ctxNow.beginPath();
    ctxNow.moveTo(p.x, p.y);
    ctxNow.lineTo(p.x - p.vx * 0.04, p.y - p.vy * 0.04);
    ctxNow.stroke();
  }

  function drawGlowParticle(p) {
    if (!p.glow) { return; }
    var g = sprites.glow(p.glow);
    if (!g) { return; }
    var a = p.life / p.max;
    ctxNow.globalAlpha = a > 1 ? 1 : a;
    var s = p.size;
    ctxNow.drawImage(g.img, p.x - s / 2, p.y - s / 2, s, s);
  }

  function drawExplosion(e) {
    var sp = sprites.explosionSprite();
    if (!sp) { return; }
    var t = 1 - e.life / e.max;
    var ease = 1 - (1 - t) * (1 - t);
    var d = e.radius * 2 * (0.45 + 0.7 * ease);
    ctxNow.globalAlpha = Math.max(0, 1 - t * t * 0.9);
    ctxNow.drawImage(sp.img, e.x - d / 2, e.y - d / 2, d, d);
    // 衝撃波の輪
    ctxNow.globalAlpha = Math.max(0, 0.8 - t);
    ctxNow.strokeStyle = '#ffe9a0';
    ctxNow.lineWidth = 3 * (1 - t) + 0.5;
    ctxNow.beginPath();
    ctxNow.arc(e.x, e.y, e.radius * (0.5 + ease), 0, TAU);
    ctxNow.stroke();
  }

  // 破片（通常合成）→ 光の粒・爆発（加算合成）
  function drawWorldFx(ctx) {
    ctxNow = ctx;
    ctx.lineCap = 'round';
    particles.forEachActive(drawShard);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'lighter';
    explosions.forEachActive(drawExplosion);
    particles.forEachActive(drawGlowParticle);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  function drawPopup(p) {
    var t = p.max - p.life;
    var hop = Math.abs(Math.sin(t * 8 + p.seed)) * 16 * (1 - t / p.max);
    var rise = t * 26;
    var pop = 1 + 0.55 * Math.max(0, 1 - t * 7);
    var a = p.life < 0.3 ? p.life / 0.3 : 1;
    ctxNow.globalAlpha = a;
    ctxNow.save();
    ctxNow.translate(p.x, p.y - rise - hop);
    ctxNow.scale(pop, pop);
    ctxNow.font = p.font;
    ctxNow.lineWidth = 4;
    ctxNow.strokeStyle = 'rgba(40,20,0,0.9)';
    ctxNow.strokeText(p.text, 0, 0);
    ctxNow.fillStyle = p.color;
    ctxNow.fillText(p.text, 0, 0);
    ctxNow.restore();
  }

  function drawPopups(ctx) {
    ctxNow = ctx;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    popups.forEachActive(drawPopup);
    ctx.globalAlpha = 1;
  }

  // レーザーの光線（V-08）。毎コマ laserBeam(state) から幅と位置を求める
  function drawLaser(ctx, state, vt) {
    var b = formulas.laserBeam(state);
    if (!b) { return; }
    var beam = sprites.beam();
    var len = b.yBottom - b.yTop;
    if (len <= 0) { return; }
    if (!beam) {
      ctx.fillStyle = 'rgba(120,230,255,0.8)';
      ctx.fillRect(b.x - b.width / 2, b.yTop, b.width, len);
      return;
    }
    var flick = 0.86 + 0.14 * Math.sin(vt * 70);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.9 * flick;
    ctx.drawImage(beam.glow.img, b.x - b.width * 1.6, b.yTop, b.width * 3.2, len);
    ctx.globalAlpha = flick;
    ctx.drawImage(beam.core.img, b.x - b.width * 0.55, b.yTop, b.width * 1.1, len);
    // 流れる筋
    ctx.beginPath();
    ctx.rect(b.x - b.width, b.yTop, b.width * 2, len);
    ctx.clip();
    ctx.globalAlpha = 0.55;
    var off = (vt * 520) % 128;
    for (var y = b.yTop - off; y < b.yBottom; y += 128) {
      ctx.drawImage(beam.streak.img, b.x - b.width * 0.5, y, b.width, 128);
    }
    ctx.restore();
    // 発射口の光
    var cy = sprites.glow('cyan');
    if (cy) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.9 * flick;
      var d = b.width * 3 + 22;
      ctx.drawImage(cy.img, b.x - d / 2, b.yBottom - d / 2, d, d);
      ctx.restore();
    }
  }

  // 接触したときの赤い光（群れの縮み）
  function drawHurt(ctx, state) {
    if (hurt <= 0) { return; }
    var g = sprites.glow('red');
    if (!g) { return; }
    var R = formulas.swarmRadius(Math.max(1, state.count)) * 3.2;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = Math.min(1, hurt / 0.28) * 0.8;
    ctx.drawImage(g.img, state.swarm.x - R / 2, config.SWARM_Y - R / 2, R, R);
    ctx.restore();
  }

  var api = {
    init: init, clear: clear, setQuality: setQuality, update: update,
    kill: kill, hit: hit, muzzle: muzzle, powerRing: powerRing, gainBurst: gainBurst, explosion: explosion, popup: popup, shake: shake, shakeBlast: shakeBlast, shakeBoss: shakeBoss, contact: contact,
    SHAKE_BLAST: SHAKE_BLAST, SHAKE_BOSS: SHAKE_BOSS,
    flashOf: flashOf,
    shakeX: function () { return shakeX; }, shakeY: function () { return shakeY; },
    drawWorldFx: drawWorldFx, drawPopups: drawPopups, drawLaser: drawLaser, drawHurt: drawHurt,
    counts: function () {
      return { particles: particles.activeCount(), popups: popups.activeCount(), explosions: explosions.activeCount() };
    },
    CAPS: { particles: CAP_PARTICLES, popups: CAP_POPUPS, explosions: CAP_EXPLOSIONS }
  };
  if (IS_NODE) { module.exports = api; } else { BB.fx = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
