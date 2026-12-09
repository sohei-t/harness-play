/* ぶんぶん大行進 — 描画・入力・画面遷移（ルール計算は rules.js） */
(function () {
  'use strict';
  var R = window.BeeRules, A = window.BeeAudio;
  var W = R.VIEW_W, H = R.VIEW_H, SY = R.SWARM_Y;
  var stageEl = document.getElementById('stage');
  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');
  var overlay = document.getElementById('overlay'), panel = document.getElementById('panel');
  var btnPause = document.getElementById('btnPause'), btnMute = document.getElementById('btnMute');

  var storage = null;
  try { storage = window.localStorage; } catch (e) { storage = null; }

  var MAX_DRAW_BEES = 60, MAX_PARTICLES = 260, MAX_TEXTS = 32;
  var cssScale = 1, dpr = 1;
  var screen = 'title';           // title | play | paused | clear | gameover | allclear
  var meta = R.loadMeta(storage);
  var game = R.newGame(1, meta);
  var best = R.loadBest(storage);
  var bannerText = '', bannerColor = '#ffd23a', tickT = 0, lastEndHtml = '', honeyGot = 0;
  function banner(text, color, t) { bannerText = text; bannerColor = color || '#ffd23a'; bannerT = t || 1.6; }
  var particles = [], texts = [], rings = [];
  var shake = 0, clock = 0, scrollVis = 0, hintT = 0, bannerT = 0;
  var isTouch = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;

  // ---------- 画面サイズ（9:16 を窓に収める、高精細対応） ----------
  function resize() {
    var vw = window.innerWidth, vh = window.innerHeight;
    var w = Math.min(vw, vh * 9 / 16), h = w * 16 / 9;
    stageEl.style.width = w + 'px'; stageEl.style.height = h + 'px';
    dpr = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    cssScale = w / W;
    buildSprites();
    buildTiles();
  }

  // ---------- スプライト（事前に描いて使い回す＝軽くするため） ----------
  var sprites = {};
  function makeCanvas(w, h) {
    var c = document.createElement('canvas');
    var k = cssScale * dpr;
    c.width = Math.ceil(w * k); c.height = Math.ceil(h * k);
    var g = c.getContext('2d'); g.scale(k, k);
    return { c: c, g: g, w: w, h: h };
  }

  function drawBee(g, cx, cy, s, wing, white) {
    // 羽（後ろ）
    var wl = 0.45 + 0.55 * Math.abs(Math.sin(wing));
    g.fillStyle = white ? '#fff' : 'rgba(225,245,255,0.75)';
    g.strokeStyle = white ? '#fff' : 'rgba(120,170,200,0.8)'; g.lineWidth = 0.6;
    [-1, 1].forEach(function (sd) {
      g.beginPath(); g.ellipse(cx + sd * s * 0.55, cy - s * 0.1, s * 0.55, s * 0.3 * wl, sd * -0.5, 0, Math.PI * 2); g.fill(); g.stroke();
    });
    // 体
    var grd = g.createRadialGradient(cx - s * 0.25, cy - s * 0.3, s * 0.1, cx, cy, s);
    if (white) { grd.addColorStop(0, '#fff'); grd.addColorStop(1, '#fff'); }
    else { grd.addColorStop(0, '#fff6b0'); grd.addColorStop(0.5, '#ffc81e'); grd.addColorStop(1, '#c97a00'); }
    g.fillStyle = grd;
    g.beginPath(); g.ellipse(cx, cy, s * 0.55, s * 0.75, 0, 0, Math.PI * 2); g.fill();
    if (!white) {
      g.save(); g.beginPath(); g.ellipse(cx, cy, s * 0.55, s * 0.75, 0, 0, Math.PI * 2); g.clip();
      g.fillStyle = '#3a2208';
      g.fillRect(cx - s, cy - s * 0.05, s * 2, s * 0.2); g.fillRect(cx - s, cy + s * 0.35, s * 2, s * 0.18);
      g.restore();
      // 頭・目
      g.fillStyle = '#3a2208'; g.beginPath(); g.arc(cx, cy - s * 0.68, s * 0.3, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#fff'; g.beginPath(); g.arc(cx - s * 0.11, cy - s * 0.74, s * 0.08, 0, 7); g.arc(cx + s * 0.11, cy - s * 0.74, s * 0.08, 0, 7); g.fill();
    }
  }

  var ENEMY_LOOK = {
    grunt: { s: 13, body: ['#ffd0a0', '#ff8a1e', '#9a3a00'], stripe: '#2a1204', wing: 'rgba(255,230,210,0.7)' },
    elite: { s: 19, body: ['#ffb0d8', '#d02a6a', '#5a0628'], stripe: '#1a0410', wing: 'rgba(255,200,230,0.7)', horns: true },
    giant: { s: 30, body: ['#c8b0ff', '#6a3ad8', '#22105a'], stripe: '#0e0626', wing: 'rgba(210,200,255,0.7)', horns: true, armor: true },
    boss:  { s: 54, body: ['#ffe080', '#b81414', '#3a0000'], stripe: '#160000', wing: 'rgba(255,220,200,0.75)', horns: true, armor: true, crown: true }
  };

  function drawWasp(g, cx, cy, look, wing, white) {
    var s = look.s;
    var wl = 0.4 + 0.6 * Math.abs(Math.sin(wing));
    g.fillStyle = white ? '#fff' : look.wing; g.strokeStyle = white ? '#fff' : 'rgba(80,40,40,0.5)'; g.lineWidth = 1;
    [-1, 1].forEach(function (sd) {
      g.beginPath(); g.ellipse(cx + sd * s * 0.75, cy + s * 0.05, s * 0.7, s * 0.32 * wl + 0.5, sd * 0.45, 0, 7); g.fill(); g.stroke();
    });
    // 腹（下向き＝群れのほうへ針）
    var grd = g.createRadialGradient(cx - s * 0.2, cy - s * 0.1, s * 0.1, cx, cy + s * 0.2, s * 0.9);
    grd.addColorStop(0, white ? '#fff' : look.body[0]); grd.addColorStop(0.55, white ? '#fff' : look.body[1]); grd.addColorStop(1, white ? '#fff' : look.body[2]);
    g.fillStyle = grd;
    g.beginPath(); g.moveTo(cx, cy + s * 1.0);
    g.bezierCurveTo(cx + s * 0.7, cy + s * 0.5, cx + s * 0.6, cy - s * 0.4, cx, cy - s * 0.45);
    g.bezierCurveTo(cx - s * 0.6, cy - s * 0.4, cx - s * 0.7, cy + s * 0.5, cx, cy + s * 1.0); g.fill();
    if (!white) {
      g.save(); g.clip(); g.fillStyle = look.stripe;
      for (var k = 0; k < 3; k++) g.fillRect(cx - s, cy - s * 0.05 + k * s * 0.3, s * 2, s * 0.12);
      g.restore();
      if (look.armor) { g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = s * 0.06; g.beginPath(); g.arc(cx, cy + s * 0.1, s * 0.4, Math.PI * 1.15, Math.PI * 1.85); g.stroke(); }
    }
    // 頭
    var hg = g.createRadialGradient(cx - s * 0.1, cy - s * 0.75, s * 0.05, cx, cy - s * 0.6, s * 0.45);
    hg.addColorStop(0, white ? '#fff' : look.body[0]); hg.addColorStop(1, white ? '#fff' : look.body[2]);
    g.fillStyle = hg; g.beginPath(); g.arc(cx, cy - s * 0.62, s * 0.36, 0, 7); g.fill();
    if (!white) {
      g.fillStyle = '#111'; g.beginPath();
      g.ellipse(cx - s * 0.16, cy - s * 0.58, s * 0.1, s * 0.14, 0.3, 0, 7); g.ellipse(cx + s * 0.16, cy - s * 0.58, s * 0.1, s * 0.14, -0.3, 0, 7); g.fill();
      g.fillStyle = '#ff3030'; g.beginPath(); g.arc(cx - s * 0.15, cy - s * 0.56, s * 0.04, 0, 7); g.arc(cx + s * 0.15, cy - s * 0.56, s * 0.04, 0, 7); g.fill();
      if (look.horns) {
        g.strokeStyle = look.stripe; g.lineWidth = Math.max(1.2, s * 0.07); g.lineCap = 'round';
        g.beginPath(); g.moveTo(cx - s * 0.15, cy - s * 0.92); g.quadraticCurveTo(cx - s * 0.35, cy - s * 1.25, cx - s * 0.5, cy - s * 1.15);
        g.moveTo(cx + s * 0.15, cy - s * 0.92); g.quadraticCurveTo(cx + s * 0.35, cy - s * 1.25, cx + s * 0.5, cy - s * 1.15); g.stroke();
      }
      if (look.crown) {
        g.fillStyle = '#ffd700'; g.strokeStyle = '#8a5a00'; g.lineWidth = 1.5; g.beginPath();
        var cy2 = cy - s * 0.98, cw = s * 0.42;
        g.moveTo(cx - cw, cy2); g.lineTo(cx - cw, cy2 - s * 0.25); g.lineTo(cx - cw * 0.5, cy2 - s * 0.12); g.lineTo(cx, cy2 - s * 0.32);
        g.lineTo(cx + cw * 0.5, cy2 - s * 0.12); g.lineTo(cx + cw, cy2 - s * 0.25); g.lineTo(cx + cw, cy2); g.closePath(); g.fill(); g.stroke();
      }
      // 針
      g.fillStyle = '#222'; g.beginPath(); g.moveTo(cx - s * 0.08, cy + s * 0.95); g.lineTo(cx, cy + s * 1.2); g.lineTo(cx + s * 0.08, cy + s * 0.95); g.fill();
    }
  }

  var FRAMES = 4;
  function buildSprites() {
    sprites = { bee: [], beeW: [], enemy: {} };
    for (var f = 0; f < FRAMES; f++) {
      var ph = f / FRAMES * Math.PI;
      var b = makeCanvas(24, 24); drawBee(b.g, 12, 13, 9, ph, false); sprites.bee.push(b);
      Object.keys(ENEMY_LOOK).forEach(function (t) {
        var L = ENEMY_LOOK[t], sz = L.s * 3.2;
        sprites.enemy[t] = sprites.enemy[t] || { n: [], w: [] };
        var c1 = makeCanvas(sz, sz); drawWasp(c1.g, sz / 2, sz / 2, L, ph, false); sprites.enemy[t].n.push(c1);
        var c2 = makeCanvas(sz, sz); drawWasp(c2.g, sz / 2, sz / 2, L, ph, true); sprites.enemy[t].w.push(c2);
      });
    }
  }
  function blit(sp, x, y) { ctx.drawImage(sp.c, x - sp.w / 2, y - sp.h / 2, sp.w, sp.h); }

  // ---------- 背景タイル（3 層） ----------
  var tiles = {};
  function hash(i) { var x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
  function buildTiles() {
    // 層1: 遠くの花畑（ゆっくり）
    var m = makeCanvas(W, H), g = m.g;
    var gr = g.createLinearGradient(0, 0, W, 0);
    gr.addColorStop(0, '#5f9e3a'); gr.addColorStop(0.5, '#7bbd45'); gr.addColorStop(1, '#5f9e3a');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    var cols = ['#ff8fb5', '#fff1a0', '#ffffff', '#c9a0ff', '#ffb65a'];
    for (var i = 0; i < 260; i++) {
      var x = hash(i) * W, y = hash(i + 999) * H, r = 1.5 + hash(i + 77) * 2.5;
      g.fillStyle = 'rgba(40,90,20,0.35)'; g.beginPath(); g.arc(x + 1, y + 1.5, r * 1.6, 0, 7); g.fill();
      g.fillStyle = cols[i % cols.length]; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
      if (r > 3) { g.fillStyle = '#ffcc00'; g.beginPath(); g.arc(x, y, r * 0.4, 0, 7); g.fill(); }
    }
    tiles.meadow = m;
    // 層2: 道（地面と同じ速さ）
    var rd = makeCanvas(W, H); g = rd.g;
    var L = R.ROAD_L, Rr = R.ROAD_R;
    var rg = g.createLinearGradient(L, 0, Rr, 0);
    rg.addColorStop(0, '#b98a4e'); rg.addColorStop(0.15, '#e2bf84'); rg.addColorStop(0.85, '#e2bf84'); rg.addColorStop(1, '#b98a4e');
    g.fillStyle = rg; g.fillRect(L, 0, Rr - L, H);
    for (i = 0; i < 120; i++) {
      x = L + 8 + hash(i + 3000) * (Rr - L - 16); y = hash(i + 4000) * H;
      g.fillStyle = 'rgba(120,80,30,' + (0.15 + hash(i + 50) * 0.2) + ')';
      g.beginPath(); g.ellipse(x, y, 2 + hash(i + 7) * 5, 1.5 + hash(i + 8) * 3, 0, 0, 7); g.fill();
    }
    for (y = 0; y < H; y += 80) { g.fillStyle = 'rgba(255,240,200,0.35)'; g.fillRect(W / 2 - 3, y, 6, 36); }
    // 道のふちの花（地面の速さ）
    for (i = 0; i < 40; i++) {
      [L - 4, Rr + 4].forEach(function (ex, sIdx) {
        var yy = (i / 40) * H + hash(i + sIdx * 50) * 8;
        g.fillStyle = 'rgba(0,0,0,0.2)'; g.beginPath(); g.arc(ex + 1, yy + 2, 7, 0, 7); g.fill();
        g.fillStyle = cols[(i + sIdx) % cols.length];
        for (var p = 0; p < 5; p++) { var a = p / 5 * Math.PI * 2; g.beginPath(); g.arc(ex + Math.cos(a) * 4, yy + Math.sin(a) * 4, 3.2, 0, 7); g.fill(); }
        g.fillStyle = '#ffb000'; g.beginPath(); g.arc(ex, yy, 2.4, 0, 7); g.fill();
      });
    }
    tiles.road = rd;
    // 層3: 手前の光と雲の影（速い）
    var fr = makeCanvas(W, H); g = fr.g;
    for (i = 0; i < 4; i++) {
      x = hash(i + 600) * W; y = hash(i + 700) * H;
      var cg = g.createRadialGradient(x, y, 0, x, y, 90);
      cg.addColorStop(0, 'rgba(20,40,10,0.16)'); cg.addColorStop(1, 'rgba(20,40,10,0)');
      g.fillStyle = cg; g.beginPath(); g.ellipse(x, y, 110, 70, 0.3, 0, 7); g.fill();
    }
    for (i = 0; i < 26; i++) {
      x = hash(i + 800) * W; y = hash(i + 900) * H; var rr = 1 + hash(i + 1000) * 2.5;
      var pg = g.createRadialGradient(x, y, 0, x, y, rr * 3);
      pg.addColorStop(0, 'rgba(255,255,220,0.9)'); pg.addColorStop(1, 'rgba(255,255,200,0)');
      g.fillStyle = pg; g.beginPath(); g.arc(x, y, rr * 3, 0, 7); g.fill();
    }
    tiles.front = fr;
  }
  function drawTile(t, off) {
    var y = ((off % H) + H) % H;
    ctx.drawImage(t.c, 0, y - H, W, H); ctx.drawImage(t.c, 0, y, W, H);
  }

  // ---------- 演出 ----------
  function addParticle(p) { if (particles.length < MAX_PARTICLES) particles.push(p); }
  function burst(x, y, n, colors, speed, size) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, v = speed * (0.3 + Math.random() * 0.7);
      addParticle({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.5 + Math.random() * 0.5, max: 1, size: size * (0.5 + Math.random()), color: colors[i % colors.length], rot: Math.random() * 6, vr: (Math.random() - 0.5) * 12 });
    }
  }
  function addText(x, y, str, color, size) {
    if (texts.length >= MAX_TEXTS) texts.shift();
    texts.push({ x: x, y: y, str: str, color: color, size: size || 18, t: 0 });
  }

  var DEBRIS = {
    grunt: ['#ff8a1e', '#2a1204', '#ffe0b0'], elite: ['#d02a6a', '#1a0410', '#ffb0d8'],
    giant: ['#6a3ad8', '#0e0626', '#c8b0ff'], boss: ['#b81414', '#ffd700', '#160000', '#ffe080']
  };

  function handleEvents(evs) {
    for (var i = 0; i < evs.length; i++) {
      var e = evs[i];
      switch (e.type) {
        case 'shoot': A.play('shoot', e.weapon); break;
        case 'hit':
          A.play('hit');
          burst(e.x, e.y, e.weapon === 'machine' ? 1 : 3, ['#fff7a0', '#ffffff'], 90, 2); break;
        case 'explode':
          A.play('explode'); shake = Math.max(shake, 7);
          rings.push({ x: e.x, y: e.y, r: 8, max: e.r, t: 0 });
          burst(e.x, e.y, 16, ['#ffef80', '#ff9a20', '#ff4a10', '#5a3a2a'], 220, 4); break;
        case 'kill':
          var t = e.enemy.type;
          A.play('kill', t);
          var n = { grunt: 8, elite: 16, giant: 26, boss: 80 }[t];
          burst(e.x, e.y, n, DEBRIS[t], t === 'boss' ? 360 : 180, t === 'boss' ? 7 : 3.5);
          addText(e.x, e.y - 10, '+' + (e.enemy.maxHp * e.mul) + (e.mul > 1 ? '×2' : ''), e.mul > 1 ? '#ffb030' : '#fff3a0', t === 'grunt' ? 13 : t === 'boss' ? 30 : 18);
          if (e.combo % 10 === 0) { addText(W - 70, 150, e.combo + ' COMBO!', '#ffe14a', 22); A.play('combo', e.combo); }
          if (t === 'boss') { shake = 22; rings.push({ x: e.x, y: e.y, r: 10, max: 220, t: 0 }); }
          break;
        case 'enterLane': A.play('lock'); break;
        case 'gate':
          var diff = e.after - e.before;
          var lx = [78, 180, 282][e.lane];
          if (e.tag === 'JACKPOT') {
            A.play('jackpot'); shake = 14; banner('JACKPOT!! ×3', '#ffe14a', 2);
            burst(lx, SY - 60, 60, ['#ffe14a', '#ff5ab0', '#5ae0ff', '#ffffff', '#8aff7a'], 320, 4);
          } else if (e.good) {
            A.play('gate', true);
            if (e.hidden) { A.play('reveal', true); if (e.gate.op === 'x') banner('当たり！ ' + R.gateLabel(e.gate), '#8dffb0', 1.2); }
          } else {
            A.play('gate', false); shake = Math.max(shake, 6);
            if (e.hidden) banner('ハズレ… ' + R.gateLabel(e.gate), '#ff8a8a', 1.1);
          }
          addText(game.x, SY - 40, (diff >= 0 ? '+' : '') + diff, e.good ? '#8dffb0' : '#ff7a7a', 32);
          burst(game.x, SY - 10, 14, e.good ? ['#9affb8', '#fff', '#ffe066'] : ['#ff7070', '#552222'], 160, 3);
          break;
        case 'weapon':
          A.play('weapon');
          banner(R.WEAPONS[e.weapon].name + ' GET!', WEAPON_COLOR[e.weapon], 1.4);
          burst(game.x, SY, 26, [WEAPON_COLOR[e.weapon], '#fff', '#ffe066'], 220, 3); break;
        case 'weaponSame':
          A.play('weapon');
          banner('同じ武器 → 仲間+' + (e.after - e.before), '#8dffb0', 1.4);
          addText(game.x, SY - 40, '+' + (e.after - e.before), '#8dffb0', 30); break;
        case 'fever':
          A.play('fever'); banner('FEVER!! 火力×2', '#ffb030', 1.8); shake = Math.max(shake, 8);
          burst(game.x, SY - 20, 40, ['#ffe14a', '#ff9a2a', '#fff'], 260, 3.5); break;
        case 'boss': banner(game.stage.bossName + ' 出現！', '#ff6a6a', 2); A.play('boss'); break;
        case 'warn': A.play('warn'); break;
        case 'rain':
          shake = Math.max(shake, 6);
          var RL = R.LANES[e.lane];
          for (var q = 0; q < 26; q++) addParticle({ x: RL[0] + Math.random() * (RL[1] - RL[0]), y: SY - 80 + Math.random() * 120, vx: 0, vy: 300, life: 0.25, size: 3, color: '#2a0a0a', rot: 1.57, vr: 0 });
          A.play('rain'); break;
        case 'rainHit':
          shake = 12; A.play('ouch');
          addText(game.x, SY - 30, '-' + e.lost, '#ff5a5a', 30); addText(game.x, SY - 70, 'ひるんだ！', '#ffb0b0', 18);
          burst(game.x, SY, 24, ['#ffc81e', '#3a2208', '#ff5a5a'], 240, 3); break;
        case 'dodge': A.play('dodge'); addText(game.x, SY - 50, '回避！', '#8dffb0', 22); break;
        case 'bossShot': A.play('bossShot'); break;
        case 'shotHit': A.play('ouch'); shake = Math.max(shake, 5); addText(e.x, SY - 30, '-' + e.lost, '#ff5a5a', 20); burst(e.x, SY, 8, ['#ffc81e', '#5a1010'], 160, 3); break;
        case 'summon': A.play('summon'); addText(game.stage.boss.x, R.enemyScreenY(game, game.stage.boss) + 70, '手下を呼んだ！', '#ffd0a0', 14); break;
        case 'bossRage':
          shake = 16; A.play('rage');
          banner(e.phase === 2 ? 'ボス激怒！' : '最終形態！', '#ff5a3a', 1.8);
          addText(W / 2, 290, '攻撃が速くなった！', '#ffb0a0', 16);
          addText(W / 2, 330, '🍯 応援ハチの壺を拾え！', '#ffe14a', 16); break;
        case 'pickup':
          A.play('weapon'); addText(game.x, SY - 50, '応援 +' + e.gain, '#8dffb0', 28);
          burst(game.x, SY - 10, 30, ['#ffe14a', '#fff', '#ffb000'], 220, 3.5); break;
        case 'contact':
          A.play('contact');
          if (e.removed > 0) addText(game.x + (Math.random() - 0.5) * 30, SY - 20, '-' + e.removed, '#ff5a5a', 16);
          break;
        case 'clear': A.play('clear'); break;
        case 'gameover': A.play('gameover'); shake = 10; burst(game.x, SY, 30, ['#ffc81e', '#3a2208'], 200, 3); break;
      }
    }
  }

  function updateFx(dt) {
    for (var i = particles.length - 1; i >= 0; i--) {
      var p = particles[i];
      p.life -= dt; if (p.life <= 0) { particles.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.96; p.vy = p.vy * 0.96 + 120 * dt; p.rot += p.vr * dt;
    }
    for (i = texts.length - 1; i >= 0; i--) { texts[i].t += dt; if (texts[i].t > 1.1) texts.splice(i, 1); }
    for (i = rings.length - 1; i >= 0; i--) { rings[i].t += dt; if (rings[i].t > 0.45) rings.splice(i, 1); }
    shake = Math.max(0, shake - dt * 30);
  }

  // ---------- 描画 ----------
  function gateColor(g) { return (g.op === '+' || g.op === 'x') ? ['#5fe08a', '#1f9a4a', '#0b5a28'] : ['#ff8a8a', '#d23a3a', '#6a1010']; }

  function drawGatePanel(g, x0, x1, y, alpha, chosen) {
    var c = gateColor(g), h = 50;
    ctx.save(); ctx.globalAlpha = alpha;
    // 影
    ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.beginPath(); ctx.ellipse((x0 + x1) / 2, y + h / 2 + 6, (x1 - x0) / 2, 6, 0, 0, 7); ctx.fill();
    var gr = ctx.createLinearGradient(0, y - h / 2, 0, y + h / 2);
    gr.addColorStop(0, c[0]); gr.addColorStop(1, c[1]);
    ctx.fillStyle = gr; ctx.globalAlpha = alpha * 0.72;
    roundRect(x0 + 6, y - h / 2, x1 - x0 - 12, h, 12); ctx.fill();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = c[2]; ctx.lineWidth = 3; roundRect(x0 + 6, y - h / 2, x1 - x0 - 12, h, 12); ctx.stroke();
    // 両端の花の柱
    [x0 + 6, x1 - 6].forEach(function (px) {
      for (var k = 0; k < 5; k++) {
        var a = k / 5 * Math.PI * 2 + clock;
        ctx.fillStyle = c[0]; ctx.beginPath(); ctx.arc(px + Math.cos(a) * 6, y - h / 2 + Math.sin(a) * 6, 4.5, 0, 7); ctx.fill();
      }
      ctx.fillStyle = '#ffd23a'; ctx.beginPath(); ctx.arc(px, y - h / 2, 3.5, 0, 7); ctx.fill();
    });
    ctx.font = 'bold 30px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 5; ctx.strokeStyle = c[2]; ctx.strokeText(R.gateLabel(g), (x0 + x1) / 2, y + 2);
    ctx.fillStyle = '#fff'; ctx.fillText(R.gateLabel(g), (x0 + x1) / 2, y + 2);
    if (chosen) { ctx.globalAlpha = alpha * 0.5; ctx.fillStyle = '#fff'; roundRect(x0 + 6, y - h / 2, x1 - x0 - 12, h, 12); ctx.fill(); }
    ctx.restore();
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  var WEAPON_COLOR = { normal: '#ffe14a', machine: '#ff9a2a', bazooka: '#9a6aff', laser: '#3ad8ff' };
  var WEAPON_ICON = { normal: '●', machine: '⋮', bazooka: '◉', laser: '|' };

  var MYSTERY_COLORS = ['#c89aff', '#7a3ad8', '#3a1470'], GOLD_COLORS = ['#fff3a0', '#f5b800', '#8a5a00'];
  function rouletteLabels(b, d) {
    var st = game.stage;
    if (d.kind === 'capsule') return R.GACHA_WEAPONS.map(function (w) { return R.WEAPONS[w].name; });
    var pool = R.doorPool(d.kind, st.small, st.big, meta.luck);
    return pool.map(function (p) { return R.gateLabel(p); });
  }

  function drawHedge(x, yTop, yBot) {
    yTop = Math.max(-20, yTop); yBot = Math.min(H + 20, yBot);
    if (yBot <= yTop) return;
    ctx.fillStyle = 'rgba(30,50,10,0.3)'; ctx.fillRect(x - 5, yTop + 6, 16, yBot - yTop);
    var g = ctx.createLinearGradient(x - 8, 0, x + 8, 0);
    g.addColorStop(0, '#2f7a24'); g.addColorStop(0.5, '#5fc04a'); g.addColorStop(1, '#2a6a1e');
    ctx.fillStyle = g; roundRect(x - 8, yTop, 16, yBot - yTop, 8); ctx.fill();
    for (var yy = yTop + 10; yy < yBot - 4; yy += 22) {
      ctx.fillStyle = ['#ff8fb5', '#fff1a0', '#ffffff'][Math.floor(yy / 22) % 3];
      ctx.beginPath(); ctx.arc(x + ((yy / 22) % 2 ? 3 : -3), yy, 3, 0, 7); ctx.fill();
    }
  }

  function drawDoor(b, d, idx, y, alpha) {
    var lane = R.LANES[idx], x0 = lane[0] + 5, x1 = lane[1] - 5, cx = (x0 + x1) / 2, h = 54;
    var chosen = b.lane === idx, revealed = b.used;
    ctx.save(); ctx.globalAlpha = alpha;
    var cols, label, sub = '';
    if (d.kind === 'capsule') {
      if (revealed) { label = R.WEAPONS[d.weapon].name; cols = [WEAPON_COLOR[d.weapon], '#5a3a10', '#2a1a04']; }
      else if (chosen) { var L = rouletteLabels(b, d); label = L[Math.floor(clock * 14) % L.length]; cols = ['#ffffff', '#5ac8ff', '#10406a']; }
      else { label = '？'; cols = ['#e0f6ff', '#5ac8ff', '#10406a']; sub = '武器'; }
    } else if (revealed || d.kind === 'open') {
      label = R.gateLabel(d.gate); cols = gateColor(d.gate);
      if (d.tag === 'JACKPOT') cols = GOLD_COLORS;
    } else if (chosen) {
      var L2 = rouletteLabels(b, d); label = L2[Math.floor(clock * 16) % L2.length];
      cols = d.kind === 'gold' ? GOLD_COLORS : MYSTERY_COLORS;
    } else {
      label = d.kind === 'gold' ? '★？' : '？'; cols = d.kind === 'gold' ? GOLD_COLORS : MYSTERY_COLORS;
      sub = d.kind === 'gold' ? '大当たり or 大ハズレ' : 'なにが出る？';
    }
    if (revealed && !chosen) ctx.globalAlpha = alpha * 0.45;
    var pulse = chosen && !revealed ? 1 + Math.sin(clock * 18) * 0.04 : 1;
    ctx.translate(cx, y); ctx.scale(pulse, pulse);
    ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.beginPath(); ctx.ellipse(0, h / 2 + 6, (x1 - x0) / 2, 6, 0, 0, 7); ctx.fill();
    var gr = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
    gr.addColorStop(0, cols[0]); gr.addColorStop(1, cols[1]);
    ctx.fillStyle = gr; roundRect(-(x1 - x0) / 2, -h / 2, x1 - x0, h, 12); ctx.fill();
    ctx.strokeStyle = cols[2]; ctx.lineWidth = chosen ? 4 : 3; ctx.stroke();
    if ((d.kind === 'gold' || d.kind === 'mystery') && !revealed) {
      // きらめき
      var sx = Math.sin(clock * 3 + idx) * (x1 - x0) * 0.4;
      var sh = ctx.createLinearGradient(sx - 20, 0, sx + 20, 0);
      sh.addColorStop(0, 'rgba(255,255,255,0)'); sh.addColorStop(0.5, 'rgba(255,255,255,0.55)'); sh.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = sh; roundRect(-(x1 - x0) / 2, -h / 2, x1 - x0, h, 12); ctx.fill();
    }
    var fs = label.length > 4 ? 17 : 28;
    ctx.font = 'bold ' + fs + 'px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 5; ctx.strokeStyle = cols[2]; ctx.strokeText(label, 0, sub ? -4 : 2);
    ctx.fillStyle = '#fff'; ctx.fillText(label, 0, sub ? -4 : 2);
    if (sub) { ctx.font = 'bold 9px sans-serif'; ctx.lineWidth = 3; ctx.strokeText(sub, 0, 17); ctx.fillText(sub, 0, 17); }
    if (revealed && chosen) { ctx.globalAlpha = alpha * (0.4 + 0.3 * Math.sin(clock * 20)); ctx.fillStyle = '#fff'; roundRect(-(x1 - x0) / 2, -h / 2, x1 - x0, h, 12); ctx.fill(); }
    ctx.restore();
    if (d.kind === 'gold' && !revealed && Math.random() < 0.15) addParticle({ x: x0 + Math.random() * (x1 - x0), y: y - h / 2 + Math.random() * h, vx: 0, vy: -30, life: 0.5, size: 2.5, color: '#fff3a0', rot: 0, vr: 3 });
  }

  function drawBranch(b) {
    var y = SY - (b.at - game.dist);
    if (y < -60 || y - R.WALL_LEN > H + 40) return;
    var fade = b.used ? Math.max(0, 1 - (game.dist - b.at) / 220) : 1;
    // 分かれ道の壁（扉より手前＝下側に伸びる）
    drawHedge(R.LANES[0][1], y, y + R.WALL_LEN);
    drawHedge(R.LANES[1][1], y, y + R.WALL_LEN);
    if (fade <= 0) return;
    for (var i = 0; i < 3; i++) drawDoor(b, b.doors[i], i, y, fade);
    if (b.used && fade > 0.3) {
      // 他の扉の中身も見せる
      ctx.save(); ctx.globalAlpha = fade; ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#fff';
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(40,20,0,0.8)';
      ctx.strokeText('ほかの扉の中身', W / 2, y - 38); ctx.fillText('ほかの扉の中身', W / 2, y - 38); ctx.restore();
    }
  }

  function drawEnemy(e, y) {
    var L = ENEMY_LOOK[e.type], sp = sprites.enemy[e.type];
    var f = Math.floor(clock * 22 + e.id) % FRAMES;
    var bob = Math.sin(clock * 5 + e.id) * 2;
    // 地面の影
    ctx.fillStyle = 'rgba(30,20,0,0.28)'; ctx.beginPath(); ctx.ellipse(e.x + L.s * 0.3, y + L.s * 1.1, L.s * 0.8, L.s * 0.28, 0, 0, 7); ctx.fill();
    blit(sp.n[f], e.x, y + bob);
    if (e.hitT > 0) { ctx.globalAlpha = e.type === 'boss' ? 0.4 : 0.7; blit(sp.w[f], e.x, y + bob); ctx.globalAlpha = 1; }
    // HP
    var hp = R.displayHp(e.hp);
    var fs = e.type === 'grunt' ? 12 : e.type === 'boss' ? 20 : 15;
    ctx.font = 'bold ' + fs + 'px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    var ty = y - L.s * 1.3 - 6 + bob;
    ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(40,10,0,0.9)'; ctx.strokeText(hp, e.x, ty);
    ctx.fillStyle = e.type === 'grunt' ? '#fff' : e.type === 'elite' ? '#ffd0e8' : e.type === 'giant' ? '#e0d4ff' : '#ffe680';
    ctx.fillText(hp, e.x, ty);
  }

  var formation = [];
  function beeOffsets(n, rad) {
    var key = n + ':' + Math.round(rad);
    if (formation.key === key) return formation;
    var out = [];
    for (var i = 0; i < n; i++) {
      var rr = rad * Math.sqrt((i + 0.5) / n), a = i * 2.39996;
      out.push([Math.cos(a) * rr, Math.sin(a) * rr * 0.75]);
    }
    out.key = key; formation = out; return out;
  }

  function drawBossFight() {
    var bf = game.bf;
    if (!game.bossMode || !bf) return;
    if (bf.warn) {
      var L = R.LANES[bf.warn.lane], k = 1 - bf.warn.t / bf.warn.max;
      var a = 0.18 + 0.22 * Math.abs(Math.sin(clock * (10 + k * 20)));
      ctx.fillStyle = 'rgba(255,40,40,' + a + ')'; ctx.fillRect(L[0], 0, L[1] - L[0], H);
      ctx.strokeStyle = 'rgba(255,80,80,0.9)'; ctx.lineWidth = 3; ctx.setLineDash([10, 8]);
      ctx.strokeRect(L[0] + 2, 2, L[1] - L[0] - 4, H - 4); ctx.setLineDash([]);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = 'bold 30px sans-serif';
      ctx.lineWidth = 5; ctx.strokeStyle = '#4a0000'; var cx2 = (L[0] + L[1]) / 2;
      ctx.strokeText('！', cx2, SY - 120); ctx.fillStyle = '#ffe14a'; ctx.fillText('！', cx2, SY - 120);
      ctx.font = 'bold 12px sans-serif'; ctx.lineWidth = 3; ctx.strokeText('針の雨', cx2, SY - 92); ctx.fillStyle = '#fff'; ctx.fillText('針の雨', cx2, SY - 92);
      ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.fillRect(L[0] + 10, SY - 80, L[1] - L[0] - 20, 5);
      ctx.fillStyle = '#ff5a3a'; ctx.fillRect(L[0] + 10, SY - 80, (L[1] - L[0] - 20) * k, 5);
    }
    // 毒針
    for (var i = 0; i < bf.shots.length; i++) {
      var sh = bf.shots[i], ang = Math.atan2(sh.vy, sh.vx);
      ctx.save(); ctx.translate(sh.x, sh.y); ctx.rotate(ang - Math.PI / 2);
      var g = ctx.createRadialGradient(0, 0, 1, 0, 0, 14); g.addColorStop(0, 'rgba(255,60,120,0.6)'); g.addColorStop(1, 'rgba(255,60,120,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 14, 0, 7); ctx.fill();
      ctx.fillStyle = '#3a0a1a'; ctx.beginPath(); ctx.moveTo(0, 12); ctx.lineTo(-4, -8); ctx.lineTo(4, -8); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ff6ab0'; ctx.fillRect(-1, -6, 2, 8);
      ctx.restore();
    }
    // 応援ハチの壺
    for (i = 0; i < bf.pickups.length; i++) {
      var p = bf.pickups[i], bob = Math.sin(clock * 8) * 3;
      var pg = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, 34); pg.addColorStop(0, 'rgba(255,230,80,0.8)'); pg.addColorStop(1, 'rgba(255,200,0,0)');
      ctx.fillStyle = pg; ctx.beginPath(); ctx.arc(p.x, p.y, 34, 0, 7); ctx.fill();
      ctx.fillStyle = '#c87a10'; ctx.beginPath(); ctx.ellipse(p.x, p.y + bob, 14, 15, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#ffd23a'; ctx.beginPath(); ctx.ellipse(p.x - 4, p.y - 4 + bob, 5, 6, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#7a4a10'; ctx.fillRect(p.x - 10, p.y - 15 + bob, 20, 5);
      ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'center'; ctx.lineWidth = 3; ctx.strokeStyle = '#3a1a00';
      ctx.strokeText('応援', p.x, p.y + 27 + bob); ctx.fillStyle = '#fff'; ctx.fillText('応援', p.x, p.y + 27 + bob);
    }
  }

  function drawFeverGlow() {
    var rad = R.swarmRadius(game.count) + 30;
    var g = ctx.createRadialGradient(game.x, SY, 4, game.x, SY, rad);
    g.addColorStop(0, 'rgba(255,220,80,0.7)'); g.addColorStop(1, 'rgba(255,160,0,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(game.x, SY, rad, 0, 7); ctx.fill();
  }

  function drawSwarm() {
    var n = Math.min(game.count, MAX_DRAW_BEES);
    if (n <= 0) return;
    var rad = R.swarmRadius(game.count);
    var offs = beeOffsets(n, rad);
    // 影（群れ全体）
    ctx.fillStyle = 'rgba(40,25,0,0.22)';
    ctx.beginPath(); ctx.ellipse(game.x + 6, SY + rad * 0.75 + 12, rad + 8, rad * 0.35 + 5, 0, 0, 7); ctx.fill();
    for (var i = 0; i < n; i++) {
      var o = offs[i];
      var amp = game.stun > 0 ? 7 : 2;
      var jx = Math.sin(clock * (game.stun > 0 ? 14 : 3) + i * 1.7) * amp, jy = Math.cos(clock * 2.6 + i * 2.3) * amp;
      var bx = game.x + o[0] + jx, by = SY + o[1] + jy;
      ctx.fillStyle = 'rgba(40,25,0,0.25)'; ctx.beginPath(); ctx.ellipse(bx + 4, by + 10, 5, 2, 0, 0, 7); ctx.fill();
      blit(sprites.bee[Math.floor(clock * 30 + i) % FRAMES], bx, by);
    }
  }

  function drawBullets() {
    var bs = game.bullets;
    for (var i = 0; i < bs.length; i++) {
      var b = bs[i];
      if (b.weapon === 'machine') {
        ctx.strokeStyle = '#ffb03a'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x, b.y + 12); ctx.stroke();
        ctx.fillStyle = '#fff'; ctx.fillRect(b.x - 1, b.y, 2, 4);
      } else if (b.weapon === 'bazooka') {
        ctx.fillStyle = 'rgba(255,160,60,0.5)'; ctx.beginPath(); ctx.ellipse(b.x, b.y + 14, 4, 12, 0, 0, 7); ctx.fill();
        var g = ctx.createRadialGradient(b.x - 2, b.y - 2, 1, b.x, b.y, 8);
        g.addColorStop(0, '#e8d8ff'); g.addColorStop(0.5, '#8a5ae0'); g.addColorStop(1, '#2a1060');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(b.x, b.y, 7, 0, 7); ctx.fill();
      } else {
        var gg = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, 8);
        gg.addColorStop(0, '#ffffff'); gg.addColorStop(0.4, '#ffe14a'); gg.addColorStop(1, 'rgba(255,200,0,0)');
        ctx.fillStyle = gg; ctx.beginPath(); ctx.arc(b.x, b.y, 8, 0, 7); ctx.fill();
      }
    }
    if (game.laserOn && game.phase === 'play') {
      var hw = R.laserHalfWidth(game.count), fl = 1 + Math.sin(clock * 50) * 0.15;
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      var lg = ctx.createLinearGradient(game.x - hw * 2.5, 0, game.x + hw * 2.5, 0);
      lg.addColorStop(0, 'rgba(0,180,255,0)'); lg.addColorStop(0.5, 'rgba(60,200,255,0.55)'); lg.addColorStop(1, 'rgba(0,180,255,0)');
      ctx.fillStyle = lg; ctx.fillRect(game.x - hw * 2.5 * fl, 0, hw * 5 * fl, SY - 14);
      ctx.fillStyle = 'rgba(220,250,255,0.9)'; ctx.fillRect(game.x - hw * 0.35 * fl, 0, hw * 0.7 * fl, SY - 14);
      var og = ctx.createRadialGradient(game.x, SY - 16, 0, game.x, SY - 16, 22);
      og.addColorStop(0, 'rgba(255,255,255,0.9)'); og.addColorStop(1, 'rgba(60,200,255,0)');
      ctx.fillStyle = og; ctx.beginPath(); ctx.arc(game.x, SY - 16, 22, 0, 7); ctx.fill();
      ctx.restore();
      if (Math.random() < 0.5) addParticle({ x: game.x + (Math.random() - 0.5) * hw * 2, y: Math.random() * SY, vx: (Math.random() - 0.5) * 40, vy: -60, life: 0.3, size: 2, color: '#bff4ff', rot: 0, vr: 0 });
    }
  }

  function drawFx() {
    for (var i = 0; i < rings.length; i++) {
      var r = rings[i], k = r.t / 0.45;
      ctx.strokeStyle = 'rgba(255,200,80,' + (1 - k) + ')'; ctx.lineWidth = 6 * (1 - k) + 1;
      ctx.beginPath(); ctx.arc(r.x, r.y, r.r + (r.max - r.r) * k, 0, 7); ctx.stroke();
      if (k < 0.4) { ctx.fillStyle = 'rgba(255,240,180,' + (0.5 - k) + ')'; ctx.beginPath(); ctx.arc(r.x, r.y, r.max * k * 1.5, 0, 7); ctx.fill(); }
    }
    for (i = 0; i < particles.length; i++) {
      var p = particles[i];
      ctx.globalAlpha = Math.min(1, p.life * 2); ctx.fillStyle = p.color;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.7); ctx.restore();
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (i = 0; i < texts.length; i++) {
      var t = texts[i];
      var bounce = t.t < 0.25 ? 1 + Math.sin(t.t / 0.25 * Math.PI) * 0.5 : 1;
      ctx.globalAlpha = Math.max(0, 1 - Math.max(0, t.t - 0.6) / 0.5);
      ctx.font = 'bold ' + Math.round(t.size * bounce) + 'px sans-serif';
      var ty = t.y - t.t * 40 - (t.t < 0.25 ? Math.sin(t.t / 0.25 * Math.PI) * 12 : 0);
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(40,20,0,0.85)'; ctx.strokeText(t.str, t.x, ty);
      ctx.fillStyle = t.color; ctx.fillText(t.str, t.x, ty);
    }
    ctx.globalAlpha = 1;
  }

  function drawHud() {
    var st = game.stage;
    // 上部の帯
    var hg = ctx.createLinearGradient(0, 0, 0, 64);
    hg.addColorStop(0, 'rgba(40,24,4,0.7)'); hg.addColorStop(1, 'rgba(40,24,4,0)');
    ctx.fillStyle = hg; ctx.fillRect(0, 0, W, 64);
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.font = 'bold 13px sans-serif'; ctx.fillStyle = '#ffe9a8';
    ctx.fillText('STAGE ' + (game.stageIndex + 1) + '  ' + st.name, 12, 10);
    ctx.font = 'bold 18px sans-serif'; ctx.fillStyle = '#fff';
    ctx.fillText('SCORE ' + game.score, 12, 28);
    // 進み具合
    var prog = Math.min(1, game.dist / (st.bossAt - (SY - R.BOSS_HOLD_Y)));
    ctx.fillStyle = 'rgba(0,0,0,0.35)'; roundRect(12, 52, 200, 6, 3); ctx.fill();
    ctx.fillStyle = '#ffcc33'; roundRect(12, 52, 200 * prog, 6, 3); ctx.fill();
    ctx.font = '11px sans-serif'; ctx.fillStyle = '#ffe9a8'; ctx.fillText('👑', 205, 47);
    // ボスの HP バー（名前・形態の区切りつき）
    var boss = st.boss;
    if (game.bossMode && boss.alive) {
      var k = Math.max(0, boss.hp / boss.maxHp), bx0 = 12, bw = 226;
      ctx.fillStyle = 'rgba(0,0,0,0.55)'; roundRect(bx0, 68, bw, 13, 6); ctx.fill();
      var bg = ctx.createLinearGradient(bx0, 0, bx0 + bw, 0); bg.addColorStop(0, '#ff3a3a'); bg.addColorStop(1, '#ffb03a');
      ctx.fillStyle = bg; roundRect(bx0, 68, Math.max(0, bw * k), 13, 6); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.fillRect(bx0 + bw / 3, 68, 2, 13); ctx.fillRect(bx0 + bw * 2 / 3, 68, 2, 13);
      ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.font = 'bold 11px sans-serif'; ctx.fillStyle = '#fff';
      ctx.fillText('👑 ' + st.bossName + '　' + ['', '', '激怒', '最終形態'][game.bf.phase], bx0, 84);
    }
    // 数（群れの下）
    var rad = R.swarmRadius(game.count);
    var cy = SY + rad * 0.75 + 30;
    var label = String(game.count);
    ctx.font = 'bold 22px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    var tw = ctx.measureText(label).width + 34;
    ctx.fillStyle = 'rgba(60,36,4,0.8)'; roundRect(game.x - tw / 2, cy - 15, tw, 30, 15); ctx.fill();
    ctx.strokeStyle = '#ffd23a'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#ffd23a'; ctx.font = '14px sans-serif'; ctx.fillText('🐝', game.x - tw / 2 + 14, cy + 1);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 22px sans-serif'; ctx.fillText(label, game.x + 8, cy + 1);
    if (game.stun > 0) {
      ctx.textAlign = 'center'; ctx.font = 'bold 13px sans-serif'; ctx.lineWidth = 3; ctx.strokeStyle = '#3a0000';
      ctx.strokeText('ひるみ中…撃てない', game.x, SY - rad - 18); ctx.fillStyle = '#ffb0b0'; ctx.fillText('ひるみ中…撃てない', game.x, SY - rad - 18);
    }
    // 武器（左下）
    var w = R.WEAPONS[game.weapon];
    ctx.fillStyle = 'rgba(40,24,4,0.75)'; roundRect(10, H - 46, 170, 34, 12); ctx.fill();
    ctx.strokeStyle = WEAPON_COLOR[game.weapon]; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.textAlign = 'left'; ctx.fillStyle = WEAPON_COLOR[game.weapon]; ctx.font = 'bold 16px sans-serif';
    ctx.fillText(WEAPON_ICON[game.weapon], 20, H - 28);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 15px sans-serif'; ctx.fillText(w.name, 38, H - 29);
    ctx.fillStyle = '#ffe9a8'; ctx.font = '11px sans-serif';
    ctx.fillText('×' + game.count + 'の力', 118, H - 28);
    // 操作ヒント
    if (hintT > 0) {
      ctx.globalAlpha = Math.min(1, hintT);
      ctx.fillStyle = 'rgba(40,24,4,0.7)'; roundRect(24, 378, W - 48, 66, 14); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.font = 'bold 14px sans-serif';
      ctx.fillText(isTouch ? '👆 画面のどこでも 左右にスライド！' : 'ドラッグ または ← → / A D キーで移動', W / 2, 400);
      ctx.font = '12px sans-serif'; ctx.fillText('分かれ道は入ったら最後。どの扉にする？', W / 2, 432);
      ctx.globalAlpha = 1;
    }
    if (bannerT > 0) {
      var bt = bannerT, pop = bt > 1.3 ? 1 + (bt - 1.3) * 1.2 : 1;
      ctx.save(); ctx.globalAlpha = Math.min(1, bt * 1.5);
      ctx.translate(W / 2, 250); ctx.scale(pop, pop);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      var bs = bannerText.length > 9 ? 26 : 34;
      ctx.font = 'bold ' + bs + 'px sans-serif'; ctx.lineWidth = 7; ctx.strokeStyle = '#3a1a00';
      ctx.strokeText(bannerText, 0, 0); ctx.fillStyle = bannerColor; ctx.fillText(bannerText, 0, 0);
      ctx.restore();
    }
    // コンボとフィーバー（右上）
    var cx = W - 62, cyy = 92;
    if (game.fever > 0) {
      ctx.fillStyle = 'rgba(255,170,0,' + (0.18 + 0.1 * Math.sin(clock * 10)) + ')';
      ctx.fillRect(0, 0, 8, H); ctx.fillRect(W - 8, 0, 8, H);
      ctx.textAlign = 'center'; ctx.font = 'bold 16px sans-serif'; ctx.lineWidth = 4; ctx.strokeStyle = '#5a2a00';
      ctx.strokeText('FEVER ×2', cx, cyy - 18); ctx.fillStyle = '#ffb030'; ctx.fillText('FEVER ×2', cx, cyy - 18);
      var fk = game.fever / R.feverTimeFor(meta);
      ctx.fillStyle = 'rgba(0,0,0,0.4)'; roundRect(cx - 40, cyy - 6, 80, 7, 3); ctx.fill();
      ctx.fillStyle = '#ffb030'; roundRect(cx - 40, cyy - 6, 80 * fk, 7, 3); ctx.fill();
    } else {
      // 次のフィーバーまで
      var nk = (game.combo % R.FEVER_AT) / R.FEVER_AT;
      ctx.fillStyle = 'rgba(0,0,0,0.35)'; roundRect(cx - 40, cyy - 6, 80, 7, 3); ctx.fill();
      ctx.fillStyle = '#ffd23a'; roundRect(cx - 40, cyy - 6, 80 * nk, 7, 3); ctx.fill();
      ctx.textAlign = 'center'; ctx.font = 'bold 10px sans-serif'; ctx.fillStyle = '#fff';
      ctx.fillText('フィーバーまで', cx, cyy - 14);
    }
    if (game.combo >= 3) {
      var cs = 1 + Math.max(0, game.comboT - (R.COMBO_WINDOW - 0.15)) * 3;
      ctx.save(); ctx.translate(cx, cyy + 26); ctx.scale(cs, cs);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = 'bold 26px sans-serif'; ctx.lineWidth = 5; ctx.strokeStyle = '#3a1a00';
      ctx.strokeText(game.combo, 0, 0); ctx.fillStyle = game.combo >= 20 ? '#ff7a3a' : '#ffe14a'; ctx.fillText(game.combo, 0, 0);
      ctx.font = 'bold 11px sans-serif'; ctx.lineWidth = 3; ctx.strokeText('COMBO', 0, 18); ctx.fillStyle = '#fff'; ctx.fillText('COMBO', 0, 18);
      ctx.restore();
      ctx.fillStyle = 'rgba(255,255,255,0.7)'; roundRect(cx - 24, cyy + 50, 48 * Math.max(0, game.comboT / R.COMBO_WINDOW), 3, 1.5); ctx.fill();
    }
  }

  function render() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    var k = cssScale * dpr;
    var sx = shake > 0 ? (Math.random() - 0.5) * shake : 0, sy = shake > 0 ? (Math.random() - 0.5) * shake : 0;
    ctx.setTransform(k, 0, 0, k, sx * k, sy * k);
    // 背景 3 層
    drawTile(tiles.meadow, scrollVis * 0.45);
    drawTile(tiles.road, scrollVis);
    var st = game.stage, i, y;
    for (i = 0; i < st.branches.length; i++) drawBranch(st.branches[i]);
    // 敵（奥から手前へ）
    for (i = 0; i < st.enemies.length; i++) {
      var e = st.enemies[i];
      if (!e.alive) continue;
      y = R.enemyScreenY(game, e);
      if (y < -e.r * 3 || y > H + e.r * 2) continue;
      drawEnemy(e, y);
    }
    drawBossFight();
    drawBullets();
    if (game.fever > 0) drawFeverGlow();
    drawSwarm();
    drawFx();
    // 手前の光（速い層）
    drawTile(tiles.front, scrollVis * 1.6);
    ctx.setTransform(k, 0, 0, k, 0, 0);
    drawHud();
  }

  // ---------- 入力 ----------
  var keys = {}, dragAcc = 0, dragging = false, lastPX = 0, pointerId = null;
  window.addEventListener('keydown', function (e) {
    A.unlock();
    var k = e.key;
    if (k === 'ArrowLeft' || k === 'a' || k === 'A') keys.left = true;
    if (k === 'ArrowRight' || k === 'd' || k === 'D') keys.right = true;
    if (k === 'p' || k === 'P') togglePause();
    if (k === 'ArrowLeft' || k === 'ArrowRight' || k === ' ') e.preventDefault();
  });
  window.addEventListener('keyup', function (e) {
    var k = e.key;
    if (k === 'ArrowLeft' || k === 'a' || k === 'A') keys.left = false;
    if (k === 'ArrowRight' || k === 'd' || k === 'D') keys.right = false;
  });
  window.addEventListener('blur', function () { keys = {}; });

  // 画面のどこをドラッグしても左右に動く（群れを直接つかまなくてよい）
  document.addEventListener('pointerdown', function (e) {
    A.unlock();
    if (e.target.closest && e.target.closest('button')) return;
    if (screen !== 'play') return;
    dragging = true; pointerId = e.pointerId; lastPX = e.clientX;
    e.preventDefault();
  }, { passive: false });
  document.addEventListener('pointermove', function (e) {
    if (!dragging || e.pointerId !== pointerId) return;
    dragAcc += (e.clientX - lastPX) / cssScale * 1.15;
    lastPX = e.clientX;
    e.preventDefault();
  }, { passive: false });
  function endDrag(e) { if (e.pointerId === pointerId) { dragging = false; pointerId = null; } }
  document.addEventListener('pointerup', endDrag);
  document.addEventListener('pointercancel', endDrag);
  // スクロール・拡大・引っ張り更新・ダブルタップ拡大を止める
  ['touchstart', 'touchmove'].forEach(function (t) {
    document.addEventListener(t, function (e) {
      if (e.target.closest && (e.target.closest('button') || e.target.closest('.panel'))) return;
      e.preventDefault();
    }, { passive: false });
  });
  ['gesturestart', 'gesturechange', 'dblclick', 'contextmenu'].forEach(function (t) {
    document.addEventListener(t, function (e) { e.preventDefault(); }, { passive: false });
  });

  // ---------- 画面遷移 ----------
  function setOverlay(html) {
    if (html == null) { overlay.classList.remove('show'); panel.innerHTML = ''; return; }
    panel.innerHTML = html; overlay.classList.add('show');
    panel.style.animation = 'none'; void panel.offsetWidth; panel.style.animation = '';
    panel.querySelectorAll('[data-act]').forEach(function (b) {
      b.addEventListener('click', function () { A.unlock(); act(b.getAttribute('data-act')); });
    });
  }

  function helpHtml() {
    return '<div class="help">' +
      (isTouch ? '👆 <b>画面のどこでも左右にスライド</b>して群れを動かす<br>' : '🖱 <b>ドラッグ</b> か <b>← → / A D</b> キーで左右に移動<br>') +
      '🚪 道が3つに分かれる！ 入ったら抜けられない<br>' +
      '　<b>数字の扉</b>＝確実 / <b>？扉</b>＝運だめし / <b>★？扉</b>＝大当たりか大ハズレ<br>' +
      '💊 武器カプセルはどれか1つ必ず取る（中身はお楽しみ）<br>' +
      '🔥 連続で倒すとコンボ → 25でフィーバー（火力・得点2倍）<br>' +
      '🍯 遊ぶたびにハチミツ → 巣を強化して再挑戦' +
      (isTouch ? '' : '<br>⏸ P キーで一時停止') + '</div>';
  }

  function canBuyAny() {
    return Object.keys(R.UPGRADES).some(function (k) { var c = R.upgradeCost(meta, k); return c != null && meta.honey >= c; });
  }

  function showTitle() {
    screen = 'title'; best = R.loadBest(storage);
    setOverlay('<div class="beeLogo">🐝🐝🐝</div><h1>ぶんぶん大行進</h1><p style="margin:0 0 4px;font-size:12px;color:#8a4b00">素の Opus5.5 作成バージョン</p>' +
      '<p>ミツバチの群れを育てて<br>スズメバチ軍団を押し切れ！</p>' + helpHtml() +
      '<p class="big">最高記録: ' + best + '</p>' +
      '<button class="btn" data-act="start">スタート</button>' +
      '<button class="btn sub" data-act="shop">🍯 巣の強化（' + meta.honey + '）' + (canBuyAny() ? ' <span class="badge">NEW</span>' : '') + '</button>');
  }

  function showShop() {
    var prev = screen; screen = 'shop';
    var rows = Object.keys(R.UPGRADES).map(function (k) {
      var u = R.UPGRADES[k], lv = meta[k] || 0, c = R.upgradeCost(meta, k);
      var dots = ''; for (var i = 0; i < u.max; i++) dots += i < lv ? '●' : '○';
      var btn = c == null ? '<button class="buy" disabled>MAX</button>'
        : '<button class="buy" data-act="buy:' + k + '"' + (meta.honey < c ? ' disabled' : '') + '>🍯' + c + '</button>';
      return '<div class="upg"><div><b>' + u.name + '</b><br><small>' + u.desc + '</small><br><span class="dots">' + dots + '</span></div>' + btn + '</div>';
    }).join('');
    setOverlay('<h2>🍯 巣の強化</h2><p class="big">ハチミツ: ' + meta.honey + '</p>' + rows +
      '<p style="font-size:12px">ハチミツは スコア÷40 ＋ クリアしたステージ×15 もらえる</p>' +
      '<button class="btn sub" data-act="back">もどる</button>');
    showShop.prev = prev === 'shop' ? showShop.prev : prev;
  }

  function act(a) {
    if (a === 'start') {
      game = R.newGame((Date.now() ^ (Math.random() * 1e9)) >>> 0, meta);
      // 確認用: URL の末尾に #boss でボス直前から始まる
      if (location.hash.indexOf('#boss') === 0) { var bi = (+location.hash.slice(5) || 1) - 1; R.startStage(game, bi, 150, 'machine', 0); game.dist = game.stage.bossAt - 900; }
      beginPlay();
    }
    else if (a === 'resume') { screen = 'play'; setOverlay(null); }
    else if (a === 'retry') { R.retryStage(game); beginPlay(); }
    else if (a === 'next') { R.nextStage(game); beginPlay(); }
    else if (a === 'title') { showTitle(); }
    else if (a === 'shop') { showShop(); }
    else if (a.indexOf('buy:') === 0) { if (R.buyUpgrade(meta, a.slice(4))) { R.saveMeta(storage, meta); A.play('buy'); } showShop(); }
    else if (a === 'back') {
      if (showShop.prev === 'title') showTitle();
      else { screen = showShop.prev; setOverlay(lastEndHtml.replace(/<span class="badge">.*?<\/span>/, '')); }
    }
  }

  function beginPlay() {
    screen = 'play'; setOverlay(null);
    particles = []; texts = []; rings = []; shake = 0; dragAcc = 0;
    hintT = game.stageIndex === 0 ? 5 : 0;
    banner('STAGE ' + (game.stageIndex + 1), '#ffd23a', 1.8);
  }

  function togglePause() {
    if (screen === 'play') {
      screen = 'paused'; A.setLaser(false);
      setOverlay('<h2>一時停止中</h2><p>ひと休み🍯</p>' + helpHtml() +
        '<button class="btn" data-act="resume">再開</button><button class="btn sub" data-act="retry">このステージをやり直す</button>' +
        '<button class="btn sub" data-act="title">タイトルへ</button>');
    } else if (screen === 'paused') act('resume');
  }
  btnPause.addEventListener('click', function () { A.unlock(); togglePause(); });
  btnMute.addEventListener('click', function () {
    A.unlock(); A.setMuted(!A.isMuted()); btnMute.textContent = A.isMuted() ? '🔇' : '🔊';
  });
  document.addEventListener('visibilitychange', function () { if (document.hidden && screen === 'play') togglePause(); });

  function awardHoney(cleared) {
    var h = R.honeyFor(Math.max(0, game.score - game.stageStart.score), cleared ? 1 : 0);
    meta.honey += h; meta.totalHoney += h;
    if (cleared) meta.bestStage = Math.max(meta.bestStage, game.stageIndex + 1);
    R.saveMeta(storage, meta);
    return h;
  }

  function onPhaseEnd() {
    A.setLaser(false);
    best = R.saveBest(storage, game.score);
    var cleared = game.phase !== 'gameover';
    honeyGot = awardHoney(cleared);
    var newBest = game.score >= best && game.score > 0;
    var sc = '<p class="big">スコア: ' + game.score + (newBest ? ' <span class="badge">最高記録!</span>' : '') + '</p>' +
      '<p>最高記録: ' + best + '　最大コンボ: ' + game.maxCombo + '</p>' +
      '<p class="honey">🍯 ハチミツ +' + honeyGot + '（合計 ' + meta.honey + '）</p>';
    var shopBtn = '<button class="btn sub" data-act="shop">🍯 巣の強化' + (canBuyAny() ? ' <span class="badge">強化できる!</span>' : '') + '</button>';
    var html;
    if (game.phase === 'clear') {
      screen = 'clear';
      var st = R.stars(game.count), stars = '★★★'.slice(0, st) + '☆☆☆'.slice(0, 3 - st);
      html = '<h2>🌼 ステージクリア！</h2><p class="stars">' + stars + '</p><p>のこった仲間 <b>' + game.count + '</b> 匹<br>武器: ' + R.WEAPONS[game.weapon].name + '（次へ持ち越し）</p>' + sc +
        '<button class="btn" data-act="next">次のステージへ</button>' + shopBtn;
    } else if (game.phase === 'allclear') {
      screen = 'allclear';
      html = '<div class="beeLogo">👑🐝</div><h2>全ステージ制覇！</h2><p>スズメバチ城は陥落した！<br>のこった仲間 <b>' + game.count + '</b> 匹</p>' + sc +
        '<p style="font-size:12px">？扉や★扉にもっと挑んで、ハイスコアを狙おう！</p>' +
        '<button class="btn" data-act="title">タイトルへ</button>';
    } else {
      screen = 'gameover';
      var pr = R.progress(game), pct = Math.round(pr * 100);
      var near = game.bossMode ? 'ボスの残りHP <b>' + R.displayHp(game.stage.boss.hp) + '</b>…あと少し！' : 'ボスまで あと <b>' + (100 - pct) + '%</b>';
      html = '<h2>😵 ゲームオーバー</h2><p>' + near + '</p><div class="bar"><i style="width:' + pct + '%"></i></div>' +
        '<p style="font-size:12px">やり直すと ' + game.stageStart.count + ' 匹・' + R.WEAPONS[game.stageStart.weapon].name + 'から（扉の中身は毎回かわる）</p>' + sc +
        '<button class="btn" data-act="retry">もう一度！</button>' + shopBtn + '<button class="btn sub" data-act="title">タイトルへ</button>';
    }
    lastEndHtml = html;
    setOverlay(html);
  }

  // ---------- ループ ----------
  var last = performance.now(), endDelay = 0;
  function frame(now) {
    var dt = Math.min(R.MAX_DT, Math.max(0, (now - last) / 1000));
    last = now;
    clock += dt;
    if (screen === 'play') {
      var move = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
      var prevDist = game.dist;
      if (game.phase === 'play') {
        var evs = R.step(game, dt, { move: move, dragDx: dragAcc });
        dragAcc = 0;
        handleEvents(evs);
        scrollVis += game.dist - prevDist;
        // 分かれ道の中ではルーレットの音
        var ab = R.activeBranch(game);
        if (ab && ab.lane >= 0 && !ab.used) {
          tickT -= dt;
          if (tickT <= 0) { var k2 = (game.dist - (ab.at - R.WALL_LEN)) / R.WALL_LEN; tickT = 0.12 - k2 * 0.07; A.play('tick', k2); }
        }
        A.setLaser(game.laserOn && game.phase === 'play');
        if (game.phase !== 'play') endDelay = game.phase === 'gameover' ? 1.0 : 1.4;
      } else {
        endDelay -= dt;
        if (endDelay <= 0) onPhaseEnd();
      }
      hintT = Math.max(0, hintT - dt); bannerT = Math.max(0, bannerT - dt);
      updateFx(dt);
    } else if (screen === 'title') {
      scrollVis += 40 * dt;
      A.setLaser(false);
    }
    render();
    requestAnimationFrame(frame);
  }

  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', function () { setTimeout(resize, 200); });
  resize();
  showTitle();
  requestAnimationFrame(function (t) { last = t; frame(t); });
})();
