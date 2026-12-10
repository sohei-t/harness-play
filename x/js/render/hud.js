/* js/render/hud.js — BB.hud（数・武器・スコア・ステージ・敵 HP 数字・バナー。数バッジの拡大と金色表示） */
(function (root) {
  'use strict';
  var IS_NODE = typeof module === 'object' && module !== null && typeof module.exports === 'object';
  var BB = IS_NODE ? null : (root.BB = root.BB || {});
  function dep(name, path) { return IS_NODE ? require(path) : BB[name]; }

  var config = dep('config', '../rules/config.js');
  var formulas = dep('formulas', '../rules/formulas.js');
  var sprites = dep('sprites', './sprites.js');
  var canvas = dep('canvas', './canvas.js');
  var layout = dep('layout', '../rules/layout.js');

  var TAU = Math.PI * 2;
  var PULSE_TIME = 0.45;
  var BANNER_TIME = 2.6;
  var WARNING_TIME = 1.5;       // V-20: ボス登場の WARNING の帯の長さ
  var COMBO_POP_TIME = 0.22;    // V-18: コンボが増えた瞬間の拡大
  // V-18: 倍率ごとの色（白 → 黄 → 橙 → 赤紫）
  var COMBO_COLORS = { 1: '#ffffff', 1.5: '#ffe14a', 2: '#ff9a2a', 3: '#ff4a9a' };

  var lastLanes = 1;
  var badgePulse = 0;
  var weaponPulse = 0;
  var warning = 0;              // WARNING の帯の残り秒（0 なら出さない）
  var weakShown = false;        // bossBattle を受けた（HP バーの弱点の位置表示を出す）
  var comboPop = 0;
  var multPop = 0;
  var lastCombo = 0;
  var lastMult = 1;
  var feverPop = 0;             // ゲージ満タン→フィーバー開始の弾み
  var lastFever = false;
  var lastScreen = null;
  var labelBuf = [];         // 敵 HP 数字の置き場所の持ち回しバッファ（毎コマ作り直さない）

  function font(weight, size) { return weight + ' ' + size + 'px ' + sprites.FONT; }

  function reset(state) {
    lastLanes = formulas.lanes(Math.max(1, state.count));
    badgePulse = 0;
    weaponPulse = 0;
    warning = 0;
    weakShown = false;
    comboPop = 0; multPop = 0; lastCombo = 0; lastMult = 1;
    feverPop = 0; lastFever = false;
  }

  function pulseWeapon() { weaponPulse = 0.6; }
  function showBoss() { warning = WARNING_TIME; weakShown = false; }
  function bossBattle() { weakShown = true; }

  function outlinedText(ctx, text, x, y, size, fill, align, maxW) {
    ctx.font = font(900, size);
    ctx.textAlign = align || 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(3, size * 0.24);
    ctx.strokeStyle = 'rgba(30,14,0,0.92)';
    if (maxW > 0) {
      ctx.strokeText(text, x, y, maxW);
      ctx.fillStyle = fill;
      ctx.fillText(text, x, y, maxW);
    } else {
      ctx.strokeText(text, x, y);
      ctx.fillStyle = fill;
      ctx.fillText(text, x, y);
    }
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // ------------------------------------------------------------ 群れの数

  function drawCount(ctx, state, dt) {
    var n = state.count;
    if (n < 1) { return; }
    var lanes = formulas.lanes(n);
    if (lanes > lastLanes) { badgePulse = PULSE_TIME; }
    lastLanes = lanes;
    if (badgePulse > 0) { badgePulse = Math.max(0, badgePulse - dt); }
    var k = badgePulse / PULSE_TIME;
    var scale = 1 + 0.75 * k * k;
    var gold = n >= config.FIRE_CAP_COUNT;
    var r = formulas.swarmRadius(n);
    var text = String(n);
    ctx.font = font(900, 22);
    var w = Math.ceil(ctx.measureText(text).width) + 22;
    var h = 28;
    var cx = Math.min(config.W - w / 2 - 4, Math.max(w / 2 + 4, state.swarm.x));
    var cy = config.SWARM_Y - r - config.LABEL_OFFSET - 4;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    roundRect(ctx, -w / 2, -h / 2, w, h, 14);
    ctx.fillStyle = badgePulse > 0 ? 'rgba(255,200,40,0.96)' : 'rgba(58,34,8,0.88)';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = gold ? '#ffe36a' : '#ffc61a';
    ctx.stroke();
    ctx.font = font(900, 22);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = badgePulse > 0 ? '#3a2208' : (gold ? '#ffe36a' : '#fff3cf');
    ctx.fillText(text, 0, 1);
    ctx.restore();
  }

  // ------------------------------------------------------------ 上部の表示

  var DIFF_COLORS = { easy: ['#b8ff7a', '#16400f'], normal: ['#ffe14a', '#4a2c00'], hard: ['#ff8a7a', '#4a0808'] };

  function drawDifficultyChip(ctx, state) {
    var d = config.DIFFICULTIES && config.DIFFICULTIES[state.difficulty];
    if (!d) { return; }
    var c = DIFF_COLORS[d.id] || DIFF_COLORS.normal;
    var text = d.label + '  ×' + (d.scoreTenths / 10);
    ctx.save();
    ctx.font = font(900, 11);
    var w = Math.ceil(ctx.measureText(text).width) + 16;
    roundRect(ctx, 12, 66, w, 17, 8.5);
    ctx.fillStyle = c[0];
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(30,14,0,0.9)';
    ctx.stroke();
    ctx.fillStyle = c[1];
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 20, 75);
    ctx.restore();
  }

  function drawTop(ctx, state, vt, dt) {
    // 武器チップ（左上）
    if (weaponPulse > 0) { weaponPulse = Math.max(0, weaponPulse - dt); }
    var wk = weaponPulse / 0.6;
    var name = sprites.weaponName(state.weapon);
    ctx.save();
    ctx.translate(10, 8);
    var sc = 1 + 0.18 * wk;
    ctx.scale(sc, sc);
    roundRect(ctx, 0, 0, 112, 34, 17);
    ctx.fillStyle = wk > 0 ? 'rgba(255,214,70,0.96)' : 'rgba(58,34,8,0.86)';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#ffc61a';
    ctx.stroke();
    var ic = sprites.icon(state.weapon);
    if (ic) { ctx.drawImage(ic.img, -1, -3, 40, 40); }
    ctx.font = font(900, 14);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = wk > 0 ? '#3a2208' : '#fff3cf';
    ctx.fillText(name, 40, 18);
    ctx.restore();

    // 配置は layout.hudLayout（ボタン・武器チップ・ステージ名・スコアが重ならない。幅が狭ければスコアを別の行へ）
    var L = layout.hudLayout(canvas.cssWidth());

    // ステージ名（武器チップの下。右上ボタンにかからない幅に収める）
    var sn = state.stage && state.stage.name ? state.stage.name : '';
    outlinedText(ctx, 'ステージ ' + (state.stageIndex + 1) + (sn ? '  ' + sn : ''), 12, 56, 12, '#fff3cf', 'left', L.stage.w);

    // 難易度（ステージ名の下の小さな札。色は かんたん=緑・ふつう=黄・むずかしい=赤）
    drawDifficultyChip(ctx, state);

    // スコア
    outlinedText(ctx, 'SCORE', L.score.right, L.score.labelY, 10, '#ffd96a', 'right');
    outlinedText(ctx, String(formulas.displayScore(state.score)), L.score.right, L.score.valueY, 22, '#ffffff', 'right', L.score.w);
  }

  // ------------------------------------------------------------ 敵の HP 数字

  function drawEnemyHp(ctx, state, vt) {
    var en = state.enemies;
    for (var i = 0; i < en.length; i++) {
      var e = en[i];
      if (e.y < -30) { continue; }
      if (e.kind === 'boss') {
        var v = formulas.displayHp(e.hp);
        // 数字は毎コマ直接描く（画像を作らない＝プレイ中にキャンバスを生成しない・どの DPR でも鮮明）
        outlinedText(ctx, String(v), e.x + sprites.bossSway(e, vt || 0), e.y + 6, 30, '#fff3a0');
        // HP バー
        var ratio = Math.max(0, Math.min(1, e.hp / e.maxHp));
        var bx = 56;
        var bw = 248;
        var by = e.y + 52;
        roundRect(ctx, bx, by, bw, 10, 5);
        ctx.fillStyle = 'rgba(30,14,0,0.8)';
        ctx.fill();
        if (ratio > 0) {
          roundRect(ctx, bx + 1.5, by + 1.5, Math.max(6, (bw - 3) * ratio), 7, 3.5);
          ctx.fillStyle = e.enraged ? '#ff2a1a' : (ratio > 0.3 ? '#ff6a3a' : '#ffd23a');
          ctx.fill();
        }
        // 怒りの目盛り（HP が半分になると怒る）
        ctx.fillStyle = 'rgba(255,255,255,0.8)';
        ctx.fillRect(bx + bw * 0.5 - 1, by - 2, 2, 14);
        // 弱点の位置（V-21）: HP バーの下の小さな三角。ボスの体の光る核と同じ x を指す
        var weak = weakShown ? formulas.bossWeak(state) : null;
        if (weak) {
          var tx = weak.x;
          var ty = by + 14;
          ctx.beginPath();
          ctx.moveTo(tx, ty);
          ctx.lineTo(tx - 7, ty + 11);
          ctx.lineTo(tx + 7, ty + 11);
          ctx.closePath();
          ctx.fillStyle = '#ffe14a';
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = 'rgba(60,30,0,0.95)';
          ctx.stroke();
        }
        continue;
      }
    }
    // 雑魚・精鋭・巨大: 置き場所は layout.placeHpLabels（種類ごとの位置＋重なれば上へずらす）
    var m = layout.placeHpLabels(en, labelBuf);
    for (var k = 0; k < m; k++) {
      var lb = labelBuf[k];
      outlinedText(ctx, lb.text, lb.x, lb.y, lb.size, '#ffffff');
    }
  }

  // ------------------------------------------------------------ バナー

  function drawBanners(ctx, state, dt, vt) {
    if (state.screen === 'playing' && state.t < BANNER_TIME && state.stageIndex >= 0) {
      var t = state.t;
      var a = Math.min(1, t / 0.3, (BANNER_TIME - t) / 0.5);
      if (a > 0) {
        var slide = (1 - Math.min(1, t / 0.35));
        ctx.save();
        ctx.globalAlpha = a;
        ctx.translate(-slide * 60, 0);
        outlinedText(ctx, 'ステージ ' + (state.stageIndex + 1), config.W / 2, 238, 38, '#ffc61a');
        var sn = state.stage && state.stage.name ? state.stage.name : '';
        if (sn) { outlinedText(ctx, sn, config.W / 2, 278, 20, '#fff3cf'); }
        ctx.restore();
      }
    }
    if (warning > 0) {
      if (state.screen === 'playing') { warning = Math.max(0, warning - dt); }
      drawWarning(ctx, WARNING_TIME - warning, warning, vt);
    }
  }

  // V-20: 画面中央の赤い帯と点滅する「WARNING」（1.5 秒）。黄黒の注意縞つき
  function drawWarning(ctx, age, left, vt) {
    var inK = Math.min(1, age / 0.18);
    var outK = Math.min(1, left / 0.2);
    var a = Math.max(0, Math.min(inK, outK));
    var blink = (Math.floor(age * 6) % 2) ? 1 : 0.55;
    var cy = 292;
    var bh = 86;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.fillStyle = 'rgba(120,0,0,0.82)';
    ctx.fillRect(0, cy - bh / 2 * inK, config.W, bh * inK);
    ctx.fillStyle = '#f2c14a';
    var off = (vt * 40) % 24;
    ctx.beginPath();
    for (var k = -1; k < 17; k++) {
      var x = k * 24 + off;
      ctx.moveTo(x, cy - bh / 2); ctx.lineTo(x + 12, cy - bh / 2); ctx.lineTo(x + 4, cy - bh / 2 + 8); ctx.lineTo(x - 8, cy - bh / 2 + 8);
      ctx.moveTo(x, cy + bh / 2); ctx.lineTo(x + 12, cy + bh / 2); ctx.lineTo(x + 4, cy + bh / 2 - 8); ctx.lineTo(x - 8, cy + bh / 2 - 8);
    }
    ctx.fill();
    ctx.globalAlpha = a * blink;
    var s2 = 1 + 0.3 * Math.max(0, 1 - age * 5);
    ctx.translate(config.W / 2, cy - 8);
    ctx.scale(s2, s2);
    outlinedText(ctx, 'WARNING', 0, 0, 46, '#ffe14a');
    ctx.restore();
    ctx.save();
    ctx.globalAlpha = a;
    outlinedText(ctx, 'スズメバチの女王があらわれた', config.W / 2, cy + 26, 15, '#fff3cf');
    ctx.restore();
  }

  // ------------------------------------------------------------ コンボ（V-18）

  function drawCombo(ctx, state, dt) {
    var combo = state.combo || 0;
    var mult = formulas.comboMult(combo);
    if (combo > lastCombo) { comboPop = COMBO_POP_TIME; }
    if (mult > lastMult && combo > 0) { multPop = 0.5; }
    lastCombo = combo;
    lastMult = combo > 0 ? mult : 1;
    if (comboPop > 0) { comboPop = Math.max(0, comboPop - dt); }
    if (multPop > 0) { multPop = Math.max(0, multPop - dt); }
    if (combo < 2) { return; }
    var L = layout.hudLayout(canvas.cssWidth());
    var top = (L.stacked ? L.score.y + L.score.h : L.buttons.y + L.buttons.h) + 10;
    var size = 18 + Math.min(16, Math.floor(combo / 5));
    var color = COMBO_COLORS[mult] || '#ffffff';
    var k = comboPop / COMBO_POP_TIME;
    var sc = 1 + 0.4 * k * k + 0.25 * (multPop / 0.5);
    var xr = config.W - 10;
    var ns = size + 12;
    ctx.save();
    ctx.translate(xr, top + ns * 0.5);
    ctx.scale(sc, sc);
    outlinedText(ctx, String(combo), 0, 0, ns, color, 'right');
    ctx.restore();
    outlinedText(ctx, 'COMBO', xr, top + ns + 7, 11, color, 'right');
    // 倍率
    var rowY = top + ns + 28;
    ctx.save();
    ctx.translate(xr, rowY);
    var ms = 1 + 0.5 * (multPop / 0.5);
    ctx.scale(ms, ms);
    outlinedText(ctx, '×' + mult, 0, 0, 20, color, 'right');
    ctx.restore();
    // 残り時間のバー（0 になるとコンボが切れる）
    var left = Math.max(0, Math.min(1, state.comboTimer / config.COMBO_WINDOW));
    var bw = 84;
    var by = rowY + 17;
    var urgent = left < 0.3;
    roundRect(ctx, xr - bw, by, bw, 6, 3);
    ctx.fillStyle = 'rgba(30,14,0,0.75)';
    ctx.fill();
    if (left > 0) {
      roundRect(ctx, xr - bw + 1, by + 1, Math.max(4, (bw - 2) * left), 4, 2);
      ctx.fillStyle = urgent ? ((Math.floor(state.t * 10) % 2) ? '#ff3b30' : '#ffb0a0') : color;
      ctx.fill();
    }
  }

  // ------------------------------------------------------------ フィーバーゲージ（V-19）

  function drawFever(ctx, state, vt, dt) {
    var fever = state.feverTime > 0;
    if (fever && !lastFever) { feverPop = 0.5; }
    lastFever = fever;
    if (feverPop > 0) { feverPop = Math.max(0, feverPop - dt); }
    var max = config.GAUGE.max;
    var ratio = fever ? state.feverTime / config.FEVER.time : Math.min(1, state.gauge / max);
    var near = !fever && ratio >= 0.85;
    var bx = 70;
    var bw = 220;
    var by = 612;
    var bh = 14;
    var beat = near ? 0.5 + 0.5 * Math.sin(vt * 12) : 0;
    // 見出し
    var label = fever ? 'はちみつフィーバー！' : (near ? 'もうすぐフィーバー！' : 'ハニーゲージ');
    var pop = 1 + 0.4 * (feverPop / 0.5) + (near ? 0.06 * beat : 0);
    ctx.save();
    ctx.translate(config.W / 2, by - 9);
    ctx.scale(pop, pop);
    outlinedText(ctx, label, 0, 0, 12, fever ? '#ffe14a' : (near ? '#fff3a0' : '#ffd96a'));
    ctx.restore();
    // 枠
    roundRect(ctx, bx, by, bw, bh, 7);
    ctx.fillStyle = 'rgba(30,14,0,0.82)';
    ctx.fill();
    if (ratio > 0) {
      roundRect(ctx, bx + 2, by + 2, Math.max(8, (bw - 4) * ratio), bh - 4, 5);
      ctx.fillStyle = fever ? ((Math.floor(vt * 12) % 2) ? '#ffe14a' : '#fff3a0') : (near ? '#ffd23a' : '#ffb81c');
      ctx.fill();
    }
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = near || fever ? '#fff3a0' : '#ffc61a';
    roundRect(ctx, bx, by, bw, bh, 7);
    ctx.stroke();
    // 満タン間近の脈動する光
    if (near || fever) {
      var gl = sprites.glow('gold');
      if (gl) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = fever ? 0.5 : 0.25 + 0.4 * beat;
        ctx.drawImage(gl.img, bx - 18, by - 16, bw + 36, bh + 32);
        ctx.restore();
      }
    }
    // はちみつのしずく
    ctx.save();
    ctx.translate(bx - 14, by + bh / 2);
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.quadraticCurveTo(8, 0, 6, 4);
    ctx.quadraticCurveTo(0, 11, -6, 4);
    ctx.quadraticCurveTo(-8, 0, 0, -9);
    ctx.fillStyle = '#ffc61a';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#3a2208';
    ctx.stroke();
    ctx.restore();
  }

  function draw(ctx, state, vt, dt) {
    var screen = state.screen;
    if (screen !== lastScreen) {
      if (screen === 'playing' && lastScreen !== 'paused') { reset(state); }
      lastScreen = screen;
    }
    if (screen === 'title' || screen === 'allClear') { return; }
    var step = screen === 'playing' ? dt : 0;
    if (screen === 'playing' || screen === 'paused') { drawCount(ctx, state, step); }
    drawTop(ctx, state, vt, step);
    drawCombo(ctx, state, step);
    drawFever(ctx, state, vt, step);
    drawBanners(ctx, state, step, vt);
  }

  var api = {
    reset: reset, draw: draw, drawEnemyHp: drawEnemyHp,
    pulseWeapon: pulseWeapon, showBoss: showBoss, bossBattle: bossBattle,
    comboState: function () { return { combo: lastCombo, mult: lastMult, pop: comboPop }; }
  };
  if (IS_NODE) { module.exports = api; } else { BB.hud = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
