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
  var BOSS_BANNER_TIME = 2.2;

  var lastLanes = 1;
  var badgePulse = 0;
  var weaponPulse = 0;
  var bossBanner = 0;
  var lastScreen = null;
  var labelBuf = [];         // 敵 HP 数字の置き場所の持ち回しバッファ（毎コマ作り直さない）

  function font(weight, size) { return weight + ' ' + size + 'px ' + sprites.FONT; }

  function reset(state) {
    lastLanes = formulas.lanes(Math.max(1, state.count));
    badgePulse = 0;
    weaponPulse = 0;
    bossBanner = 0;
  }

  function pulseWeapon() { weaponPulse = 0.6; }
  function showBoss() { bossBanner = BOSS_BANNER_TIME; }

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
          ctx.fillStyle = ratio > 0.3 ? '#ff6a3a' : '#ffd23a';
          ctx.fill();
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

  function drawBanners(ctx, state, dt) {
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
    if (bossBanner > 0) {
      if (state.screen === 'playing') { bossBanner = Math.max(0, bossBanner - dt); }
      var bt = BOSS_BANNER_TIME - bossBanner;
      var ba = Math.min(1, bt / 0.2, bossBanner / 0.5);
      var blink = (Math.floor(bt * 6) % 2) ? 1 : 0.65;
      var s = 1 + 0.25 * Math.max(0, 1 - bt * 4);
      ctx.save();
      ctx.globalAlpha = Math.max(0, ba) * blink;
      ctx.translate(config.W / 2, 300);
      ctx.scale(s, s);
      outlinedText(ctx, 'BOSS', 0, 0, 54, '#ff3b30');
      outlinedText(ctx, 'スズメバチの女王があらわれた', 0, 42, 15, '#fff3cf');
      ctx.restore();
    }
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
    drawBanners(ctx, state, step);
  }

  var api = {
    reset: reset, draw: draw, drawEnemyHp: drawEnemyHp,
    pulseWeapon: pulseWeapon, showBoss: showBoss
  };
  if (IS_NODE) { module.exports = api; } else { BB.hud = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
