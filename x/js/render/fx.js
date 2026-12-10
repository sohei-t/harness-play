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
  // v1.1 の演出（描画側だけのデータ。SPEC §6.18 V-16〜V-27・data_models §12）
  var CAP_BANNERS = 3;        // 画面中央の大きな見出し（大当たり！・フィーバー！・怒り！ など）
  var CAP_REVEALS = 2;        // ガチャの公開演出
  var ROULETTE_TIME = 0.3;    // P-49
  var REVEAL_TIME = 0.8;      // 3 レーンを見せてから消すまで
  var CONFETTI_MAX = 40;      // V-16
  var CRIT_COOLDOWN = 0.15;   // V-24: クリティカルの跳ねる数字は 0.15 秒に 1 回まで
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
  var banners = null;
  var reveals = null;
  var flash = null;            // 敵 id → 白点滅の残り秒
  var quality = 1;             // 1 通常 / 0.5 粒を半分に（自動品質調整）
  var rngState = 12345;
  var shakeAmp = 0;
  var shakeTime = 0;
  var shakeDur = 1;
  var shakeX = 0;
  var shakeY = 0;
  var hurt = 0;
  var stingHurt = 0;           // 毒針を受けた群れの紫の点滅（残り秒）
  var dtNow = 0;
  var scrFlash = { color: '#ffffff', a0: 0, life: 0, max: 1 };   // 画面全体のフラッシュ（大当たり白・怒り・被弾 赤）
  var edgeA = 0;               // フィーバーの縁の光の強さ（0〜1 でなめらかに出入りする）
  var critCool = 0;
  var pend = { t: -1, kind: '', text: '', same: false };   // ルーレットが止まった瞬間に出す演出（大当たり・ハズレ・武器名）
  var DQ_N = 6;                // ボス撃破の時間差の爆発（V-26）の待ち行列
  var dq = [];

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
      return { x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 2, color: '#fff', glow: null, drag: 0, grow: 0, shape: 0, rot: 0, vr: 0 };
    });
    popups = poolLib.createPool(CAP_POPUPS, function () {
      return { x: 0, y: 0, text: '', life: 0, max: 1, color: '#fff', font: '', size: 14, seed: 0, delay: 0 };
    });
    explosions = poolLib.createPool(CAP_EXPLOSIONS, function () {
      return { x: 0, y: 0, radius: 0, life: 0, max: 1 };
    });
    banners = poolLib.createPool(CAP_BANNERS, function () {
      return { text: '', color: '#fff', size: 40, y: 280, life: 0, max: 1, delay: 0 };
    });
    reveals = poolLib.createPool(CAP_REVEALS, function () {
      return { kind: 0, lane: 0, y: 0, age: 0, life: 0, max: 1, texts: ['', '', ''], tiers: ['', '', ''], weapons: ['', '', ''], same: false };
    });
    dq = [];
    for (var qi = 0; qi < DQ_N; qi++) { dq.push({ t: -1, x: 0, y: 0, r: 0 }); }
    flash = new Map();
    clear();
  }

  function clear() {
    if (particles) { particles.releaseWhere(always); }
    if (popups) { popups.releaseWhere(always); }
    if (explosions) { explosions.releaseWhere(always); }
    if (banners) { banners.releaseWhere(always); }
    if (reveals) { reveals.releaseWhere(always); }
    if (flash) { flash.clear(); }
    shakeAmp = 0; shakeTime = 0; shakeX = 0; shakeY = 0; hurt = 0; stingHurt = 0;
    scrFlash.life = 0; edgeA = 0; critCool = 0; pend.t = -1;
    for (var qi = 0; qi < dq.length; qi++) { dq[qi].t = -1; }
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
    p.shape = 0; p.rot = 0; p.vr = 0;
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
    popup(ev.x, ev.y - 6, '+' + (ev.points !== undefined ? ev.points : ev.maxHp), '#fff3a0', ev.kind === 'boss' ? 26 : (ev.kind === 'giant' ? 20 : 15));
    if (ev.kind === 'boss') {
      explosion(ev.x, ev.y, 90);
      explosion(ev.x - 80, ev.y + 10, 55);
      explosion(ev.x + 80, ev.y - 6, 55);
      bossBlast(ev.x, ev.y);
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

  // delay 秒あとから跳ね始める（ガチャのルーレットが止まってから結果の数字を出すため）
  function popup(x, y, text, color, size, delay) {
    var p = popups.acquire();
    p.x = x; p.y = y; p.text = text; p.color = color; p.size = size; p.delay = delay || 0;
    p.life = 0.95; p.max = 0.95;
    p.font = '900 ' + size + 'px ' + sprites.FONT;
    p.seed = rnd() * 6;
  }

  // ------------------------------------------------------------ v1.1 の演出

  // 画面の見出し（大当たり！・フィーバー！ など）。dur 秒で消える。弾んで出る
  function banner(text, color, size, y, dur, delay) {
    var b = banners.acquire();
    b.text = text; b.color = color; b.size = size; b.y = y; b.life = dur; b.max = dur; b.delay = delay || 0;
    return b;
  }

  // 画面全体のフラッシュ（白: 大当たり 0.15 秒・不透明度 0.5 以下／赤: 怒り 0.2 秒・被弾）
  function screenFlash(color, alpha, dur) {
    scrFlash.color = color; scrFlash.a0 = alpha; scrFlash.life = dur; scrFlash.max = dur;
  }

  // 紙吹雪（粒 P-51 の中で最大 40 個）
  var CONFETTI_COLORS = ['#ffd23a', '#ff6f91', '#7be05a', '#5ab8ff', '#ffffff', '#ff9a2a'];
  function confetti(n) {
    var cnt = Math.min(CONFETTI_MAX, n);
    for (var i = 0; i < cnt; i++) {
      var p = spawnParticle(16 + rnd() * 328, -8 - rnd() * 60, (rnd() - 0.5) * 90, 90 + rnd() * 150,
        1.7 + rnd() * 0.9, 5 + rnd() * 4, CONFETTI_COLORS[Math.floor(rnd() * CONFETTI_COLORS.length)], null, 0.3);
      if (p) { p.shape = 1; p.rot = rnd() * TAU; p.vr = (rnd() - 0.5) * 14; }
    }
  }

  function revealCommon(ev, kind) {
    var r = reveals.acquire();
    r.kind = kind; r.lane = ev.lane; r.y = ev.y; r.age = 0; r.life = REVEAL_TIME; r.max = REVEAL_TIME; r.same = !!ev.same;
    return r;
  }

  // 花ゲートの公開（イベントの lanes は 3 レーン全部の中身）。入ったレーンはルーレット風に回ってから止まる
  function revealGate(ev) {
    var r = revealCommon(ev, 0);
    for (var i = 0; i < 3; i++) {
      r.texts[i] = sprites.gateLabel(ev.lanes[i]);
      r.tiers[i] = ev.lanes[i].tier;
      r.weapons[i] = '';
    }
    // 結果の周りに光の粒
    var lane = ev.lane;
    var cx = config.LANE_CENTERS[lane];
    pend.t = (ev.tier === 'jackpot' || ev.tier === 'miss') ? ROULETTE_TIME : -1;
    pend.kind = ev.tier;
    if (ev.tier === 'jackpot') {
      burst(cx, ev.y, 18, 90, 280, ['#ffe14a', '#fff3a0', '#ffffff', '#ffb02a'], 2, 4.4, 0.45, 0.9);
      spawnParticle(cx, ev.y, 0, 0, 0.3, 150, '#fff', 'gold', 0);
    } else if (ev.tier === 'hit') {
      burst(cx, ev.y, 8, 60, 170, ['#b8ff7a', '#ffffff'], 1.8, 3.4, 0.3, 0.6);
    } else {
      burst(cx, ev.y, 6, 40, 120, ['#8a4a4a', '#5a3030', '#ff8a7a'], 2, 3.6, 0.3, 0.6);
    }
    return r;
  }

  function revealWGate(ev) {
    var r = revealCommon(ev, 1);
    for (var i = 0; i < 3; i++) {
      r.weapons[i] = ev.lanes[i];
      r.texts[i] = sprites.weaponName(ev.lanes[i]);
      r.tiers[i] = 'weapon';
    }
    var cx = config.LANE_CENTERS[ev.lane];
    pend.t = ROULETTE_TIME; pend.kind = 'wgate'; pend.same = !!ev.same;
    pend.text = ev.same ? 'おなじ武器！ +' + ev.bonus : sprites.weaponName(ev.weapon) + '！';
    burst(cx, ev.y, 12, 70, 200, ev.same ? ['#ffe14a', '#ffffff'] : ['#bfe8ff', '#ffffff', '#ffe14a'], 2, 3.8, 0.35, 0.7);
    return r;
  }

  // ボス撃破の大爆発（V-26）: 時間差で 5 つ重ねる（爆発 P-53 の中。足りなければ古いものを再利用）
  function bossBlast(x, y) {
    var offs = [[-70, 6, 50], [64, -8, 54], [-34, 26, 46], [40, 24, 58], [0, 0, 80]];
    for (var i = 0; i < offs.length && i < dq.length; i++) {
      var q = dq[i];
      q.t = 0.12 + 0.13 * i; q.x = x + offs[i][0]; q.y = y + offs[i][1]; q.r = offs[i][2];
    }
  }

  // クリティカル（V-24）: 跳ねる数字は 0.15 秒に 1 回まで。出したときだけ true
  function crit(x, y, fever) {
    if (critCool > 0) { return false; }
    critCool = CRIT_COOLDOWN;
    burst(x, y, 4, 70, 190, ['#fff3a0', '#ffd23a', '#ffffff'], 1.8, 3.2, 0.18, 0.34);
    popup(x, y - 16, fever ? 'CRITICAL ×4' : 'CRITICAL ×2', '#ffe14a', 20);
    return true;
  }

  // 毒針を受けた（V-23）: 群れが紫に点滅・赤いフラッシュ・揺れ
  function stingHit(x, y) {
    burst(x, y, 12, 70, 220, ['#c070ff', '#e8b0ff', '#6a1fa0', '#ffffff'], 2, 4, 0.3, 0.6);
    stingHurt = 0.4;
    screenFlash('#ff2a14', 0.32, 0.22);
    shake(5, 0.3);
  }

  // ミサイルを撃ち落とした: 小さな爆発・「+点」（倍率後の points）・火花
  function missileDown(ev) {
    burst(ev.x, ev.y, 12, 70, 220, ['#ff7a3a', '#ffd23a', '#fff0c0', '#d8d0c8'], 2, 4, 0.3, 0.6);
    spawnParticle(ev.x, ev.y, 0, 0, 0.2, 52, '#fff', 'gold', 0);
    popup(ev.x, ev.y - 8, '+' + (ev.points | 0), '#ffd8a0', 17);
  }

  // 急降下の突入: 赤い火花
  function diveGo(x, y) {
    burst(x, y, 6, 50, 160, ['#ff6a3a', '#ffd0a0', '#ffffff'], 1.6, 3.2, 0.2, 0.4);
  }

  // ミサイル発射: 砲口の赤い光
  function muzzleMissile(x, y) {
    spawnParticle(x, y, 0, 0, 0.12, 30, '#fff', 'red', 0);
    burst(x, y, 4, 40, 130, ['#ffb070', '#ffffff'], 1.6, 3, 0.15, 0.3);
  }

  // ミサイルを受けた: 毒針と同じ「赤いフラッシュ＋揺れ」。群れが赤く点滅し、「−N」は main が出す
  function missileHit(x, y) {
    burst(x, y, 14, 70, 230, ['#ff3b30', '#ff9a40', '#fff0c0', '#ffffff'], 2, 4, 0.3, 0.6);
    hurt = 0.34;
    screenFlash('#ff2a14', 0.32, 0.22);
    shake(5, 0.3);
  }

  // 召喚の合図: 出る位置に紫の光の粒
  function summonBurst(xs, y) {
    for (var i = 0; i < xs.length; i++) {
      burst(xs[i], y, 6, 40, 150, ['#d8a0ff', '#8a40d0', '#ffffff'], 2, 3.6, 0.3, 0.6);
    }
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
    if (p.shape === 1) { p.rot += p.vr * dtNow; }
    if (p.grow !== 0) { p.size += p.grow * dtNow; }
    p.x += p.vx * dtNow;
    p.y += p.vy * dtNow;
    if (p.drag > 0) {
      var k = 1 - p.drag * dtNow;
      if (k < 0) { k = 0; }
      p.vx *= k; p.vy *= k;
    }
  }
  // ルーレットが止まった瞬間の演出（V-16・V-17）
  function firePending() {
    if (pend.kind === 'jackpot') {
      screenFlash('#ffffff', 0.45, 0.15);
      confetti(CONFETTI_MAX);
      banner('大当たり！', '#ffe14a', 46, 250, 1.3);
      shake(3, 0.3);
    } else if (pend.kind === 'miss') {
      shake(2.5, 0.22);
    } else if (pend.kind === 'wgate') {
      banner(pend.text, pend.same ? '#b8ff7a' : '#ffffff', 30, 250, 1.2);
    }
    pend.t = -1;
  }

  function updatePopup(p) {
    if (p.delay > 0) { p.delay -= dtNow; return; }
    p.life -= dtNow;
  }
  function updateReveal(r) {
    r.age += dtNow;
    r.life -= dtNow;
    r.y += config.SCROLL_SPEED * dtNow;      // 道と一緒に後ろへ流れていく
  }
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
    if (stingHurt > 0) { stingHurt = Math.max(0, stingHurt - dt); }
    if (critCool > 0) { critCool = Math.max(0, critCool - dt); }
    if (scrFlash.life > 0) { scrFlash.life = Math.max(0, scrFlash.life - dt); }
    if (pend.t >= 0) {
      pend.t -= dt;
      if (pend.t < 0) { firePending(); }
    }
    banners.forEachActive(updatePopup);
    banners.releaseWhere(isDead);
    reveals.forEachActive(updateReveal);
    reveals.releaseWhere(isDead);
    for (var qi = 0; qi < dq.length; qi++) {
      var q = dq[qi];
      if (q.t >= 0) {
        q.t -= dt;
        if (q.t < 0) { explosion(q.x, q.y, q.r); q.t = -1; }
      }
    }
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

  function drawConfetti(p) {
    var a = p.life / p.max * 1.8;
    ctxNow.globalAlpha = a > 1 ? 1 : a;
    ctxNow.save();
    ctxNow.translate(p.x + Math.sin(p.life * 9 + p.rot) * 6, p.y);
    ctxNow.rotate(p.rot);
    ctxNow.fillStyle = p.color;
    ctxNow.fillRect(-p.size / 2, -p.size * 0.3, p.size, p.size * 0.6);
    ctxNow.restore();
  }

  function drawShard(p) {
    if (p.glow) { return; }
    if (p.shape === 1) { drawConfetti(p); return; }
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
    if (p.delay > 0) { return; }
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

  // ------------------------------------------------------------ ガチャの公開（V-16・V-17）

  var TIER_STYLE = {
    jackpot: { bg: '#ffd23a', edge: '#7a4a00', text: '#fffbe0', stroke: '#8a4a00' },
    hit: { bg: '#9ee86a', edge: '#1f5a1c', text: '#ffffff', stroke: '#1f5a1c' },
    miss: { bg: '#e86a6a', edge: '#6a0f1c', text: '#ffffff', stroke: '#6a0f1c' },
    weapon: { bg: '#c4d3e0', edge: '#26343f', text: '#26343f', stroke: '#ffffff' }
  };
  var ROLL = { bg: '#fff0b0', edge: '#7a4a00', text: '#7a3a00', stroke: '#ffffff' };
  var PANEL_W = 86;
  var PANEL_H = 40;

  function rr(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function mod3(n) { return ((n % 3) + 3) % 3; }

  // パネルの中身 1 つ（文字、または武器アイコン＋名前）。oy は縦のずれ
  function drawRevealContent(ctx, r, idx, oy, st) {
    if (r.kind === 1) {
      var ic = sprites.icon(r.weapons[idx]);
      if (ic) { ctx.drawImage(ic.img, -13, -19 + oy, 26, 26); }
      ctx.font = '900 11px ' + sprites.FONT;
      ctx.lineWidth = 3;
      ctx.strokeStyle = st.stroke;
      ctx.strokeText(r.texts[idx], 0, 12 + oy, PANEL_W - 8);
      ctx.fillStyle = st.text;
      ctx.fillText(r.texts[idx], 0, 12 + oy, PANEL_W - 8);
    } else {
      ctx.font = '900 27px ' + sprites.FONT;
      ctx.lineWidth = 6;
      ctx.strokeStyle = st.stroke;
      ctx.strokeText(r.texts[idx], 0, 1 + oy, PANEL_W - 8);
      ctx.fillStyle = st.text;
      ctx.fillText(r.texts[idx], 0, 1 + oy, PANEL_W - 8);
    }
  }

  function drawRevealLane(ctx, r, lane) {
    var age = r.age;
    var chosen = lane === r.lane;
    var rolling = chosen && age < ROULETTE_TIME;
    var tier = r.tiers[lane];
    var st = rolling ? ROLL : (TIER_STYLE[tier] || TIER_STYLE.hit);
    var open = Math.min(1, age / 0.14);
    var bs = 1;
    if (chosen && !rolling) {
      var u = Math.min(1, (age - ROULETTE_TIME) / 0.32);
      bs = 1 + 0.42 * (1 - u) * Math.cos(u * 12);
    }
    var fade = r.life < 0.2 ? Math.max(0, r.life / 0.2) : 1;
    var dim = !chosen && age > ROULETTE_TIME;
    ctx.save();
    ctx.translate(config.LANE_CENTERS[lane], r.y);
    ctx.scale(bs, Math.max(0.03, bs * open));
    ctx.globalAlpha = fade * (dim ? 0.62 : 1);
    rr(ctx, -PANEL_W / 2, -PANEL_H / 2, PANEL_W, PANEL_H, 9);
    ctx.fillStyle = st.bg;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = st.edge;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    if (rolling) {
      // ルーレット: 3 つの中身が上へ流れ、最後に自分のレーンの中身で止まる
      var ph = age / ROULETTE_TIME;
      var e = 1 - (1 - ph) * (1 - ph) * (1 - ph);
      var K = 7;
      var pos = e * K;
      var k0 = Math.floor(pos);
      var f = pos - k0;
      ctx.save();
      rr(ctx, -PANEL_W / 2 + 2, -PANEL_H / 2 + 2, PANEL_W - 4, PANEL_H - 4, 7);
      ctx.clip();
      drawRevealContent(ctx, r, mod3(lane + k0 - K), -f * PANEL_H, st);
      drawRevealContent(ctx, r, mod3(lane + k0 + 1 - K), (1 - f) * PANEL_H, st);
      ctx.restore();
    } else {
      drawRevealContent(ctx, r, lane, 0, st);
    }
    if (dim) {
      rr(ctx, -PANEL_W / 2, -PANEL_H / 2, PANEL_W, PANEL_H, 9);
      ctx.fillStyle = 'rgba(25,12,0,0.42)';
      ctx.fill();
    }
    ctx.restore();
  }

  function drawReveal(r) {
    var ctx = ctxNow;
    var lane;
    for (lane = 0; lane < 3; lane++) { drawRevealLane(ctx, r, lane); }
    // 入ったレーンの結果が出た直後の光
    if (r.age > ROULETTE_TIME && r.age < ROULETTE_TIME + 0.4) {
      var k = 1 - (r.age - ROULETTE_TIME) / 0.4;
      var g = sprites.glow(r.tiers[r.lane] === 'jackpot' || r.kind === 1 ? 'gold' : (r.tiers[r.lane] === 'miss' ? 'red' : 'white'));
      if (g) {
        var d = 150;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.8 * k;
        ctx.drawImage(g.img, config.LANE_CENTERS[r.lane] - d / 2, r.y - d / 2, d, d);
        ctx.restore();
      }
    }
  }

  function drawReveals(ctx) {
    ctxNow = ctx;
    reveals.forEachActive(drawReveal);
    ctx.globalAlpha = 1;
  }

  // 見出し（大当たり！など）。弾んで出て、最後に薄くなる
  function drawBanner(b) {
    if (b.delay > 0) { return; }
    var age = b.max - b.life;
    var pop = 1 + 0.7 * Math.max(0, 1 - age * 5);
    var a = Math.min(1, b.life / 0.25, age / 0.04 + 0.2);
    ctxNow.globalAlpha = Math.max(0, a);
    ctxNow.save();
    ctxNow.translate(config.W / 2, b.y - Math.min(14, age * 14));
    ctxNow.scale(pop, pop);
    ctxNow.font = '900 ' + b.size + 'px ' + sprites.FONT;
    ctxNow.lineWidth = Math.max(4, b.size * 0.2);
    ctxNow.strokeStyle = 'rgba(40,14,0,0.92)';
    ctxNow.strokeText(b.text, 0, 0, config.W - 20);
    ctxNow.fillStyle = b.color;
    ctxNow.fillText(b.text, 0, 0, config.W - 20);
    ctxNow.restore();
  }

  function drawBanners(ctx) {
    ctxNow = ctx;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    banners.forEachActive(drawBanner);
    ctx.globalAlpha = 1;
  }

  // 画面全体のフラッシュ
  function drawScreenFlash(ctx) {
    if (scrFlash.life <= 0) { return; }
    ctx.save();
    ctx.globalAlpha = Math.min(1, scrFlash.a0 * (scrFlash.life / scrFlash.max));
    ctx.fillStyle = scrFlash.color;
    ctx.fillRect(0, 0, config.W, config.H);
    ctx.restore();
  }

  // フィーバー中の画面の縁の金色の光（加算合成・脈動。終わり際 1 秒は点滅）
  function drawFeverEdge(ctx, state, vt) {
    var on = state.feverTime > 0;
    edgeA += ((on ? 1 : 0) - edgeA) * Math.min(1, dtNow * 9);
    if (edgeA < 0.02) { return; }
    var g = sprites.edgeGold();
    if (!g) { return; }
    var pulse = 0.72 + 0.28 * Math.sin(vt * 9);
    if (on && state.feverTime < 1) { pulse *= (Math.floor(vt * 8) % 2) ? 1 : 0.45; }
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = Math.min(1, edgeA * pulse);
    ctx.drawImage(g.img, 0, 0, config.W, config.H);
    ctx.restore();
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
    if (hurt <= 0 && stingHurt <= 0) { return; }
    var R = formulas.swarmRadius(Math.max(1, state.count)) * 3.2;
    var g;
    if (hurt > 0) {
      g = sprites.glow('red');
      if (g) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = Math.min(1, hurt / 0.28) * 0.8;
        ctx.drawImage(g.img, state.swarm.x - R / 2, config.SWARM_Y - R / 2, R, R);
        ctx.restore();
      }
    }
    if (stingHurt > 0) {
      // 毒針: 紫に素早く点滅する
      g = sprites.glow('purple');
      if (g) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = Math.min(1, stingHurt / 0.4) * (0.55 + 0.45 * (Math.floor(stingHurt * 30) % 2));
        ctx.drawImage(g.img, state.swarm.x - R * 0.7, config.SWARM_Y - R * 0.7, R * 1.4, R * 1.4);
        ctx.restore();
      }
    }
  }

  var api = {
    init: init, clear: clear, setQuality: setQuality, update: update,
    banner: banner, screenFlash: screenFlash, confetti: confetti, revealGate: revealGate, revealWGate: revealWGate,
    bossBlast: bossBlast, crit: crit, stingHit: stingHit, missileDown: missileDown, missileHit: missileHit, diveGo: diveGo, muzzleMissile: muzzleMissile, summonBurst: summonBurst,
    drawReveals: drawReveals, drawBanners: drawBanners, drawScreenFlash: drawScreenFlash, drawFeverEdge: drawFeverEdge,
    kill: kill, hit: hit, muzzle: muzzle, powerRing: powerRing, gainBurst: gainBurst, explosion: explosion, popup: popup, shake: shake, shakeBlast: shakeBlast, shakeBoss: shakeBoss, contact: contact,
    SHAKE_BLAST: SHAKE_BLAST, SHAKE_BOSS: SHAKE_BOSS,
    flashOf: flashOf,
    shakeX: function () { return shakeX; }, shakeY: function () { return shakeY; },
    drawWorldFx: drawWorldFx, drawPopups: drawPopups, drawLaser: drawLaser, drawHurt: drawHurt,
    counts: function () {
      return {
        particles: particles.activeCount(), popups: popups.activeCount(), explosions: explosions.activeCount(),
        banners: banners.activeCount(), reveals: reveals.activeCount()
      };
    },
    // 公開演出の参照（テスト・描画の確認用）。active な公開演出の数と、各レーンの中身
    revealList: function () {
      var out = [];
      reveals.forEachActive(function (r) {
        out.push({ kind: r.kind, lane: r.lane, texts: r.texts.slice(), tiers: r.tiers.slice(), weapons: r.weapons.slice(), same: r.same, age: r.age });
      });
      return out;
    },
    flashState: function () { return { life: scrFlash.life, alpha: scrFlash.a0, color: scrFlash.color }; },
    CAPS: { particles: CAP_PARTICLES, popups: CAP_POPUPS, explosions: CAP_EXPLOSIONS, banners: CAP_BANNERS, reveals: CAP_REVEALS, confetti: CONFETTI_MAX }
  };
  if (IS_NODE) { module.exports = api; } else { BB.fx = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
