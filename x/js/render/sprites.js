/* js/render/sprites.js — BB.sprites（ミツバチ・敵・ゲート・アイテム・弾を起動時にオフスクリーンへ焼き、描画は drawImage のみ） */
(function (root) {
  'use strict';
  var IS_NODE = typeof module === 'object' && module !== null && typeof module.exports === 'object';
  var BB = IS_NODE ? null : (root.BB = root.BB || {});
  function dep(name, path) { return IS_NODE ? require(path) : BB[name]; }

  var config = dep('config', '../rules/config.js');
  var formulas = dep('formulas', '../rules/formulas.js');

  var TAU = Math.PI * 2;
  var SS = 2;            // 焼き込みの解像度倍率（論理 px の何倍で焼くか）
  var WING_FRAMES = 4;   // 羽ばたきのコマ数（V-02）
  var WING_ANGLE = [0.55, 1.0, 1.45, 1.0];
  var GOLDEN = 2.399963229728653;
  var FONT = '"Hiragino Maru Gothic ProN","Hiragino Sans","Yu Gothic UI","Meiryo","Noto Sans JP",system-ui,sans-serif';

  var ready = false;
  var S = {};            // 焼いたスプライト置き場

  // ------------------------------------------------------------ 小道具

  function mk(w, h) {
    var c = document.createElement('canvas');
    c.width = Math.ceil(w * SS);
    c.height = Math.ceil(h * SS);
    var g = c.getContext('2d');
    g.scale(SS, SS);
    return { c: c, g: g, w: w, h: h };
  }

  function finish(m, cx, cy) {
    return { img: m.c, w: m.w, h: m.h, cx: (cx === undefined ? m.w / 2 : cx), cy: (cy === undefined ? m.h / 2 : cy) };
  }

  function blit(ctx, s, x, y) {
    ctx.drawImage(s.img, x - s.cx, y - s.cy, s.w, s.h);
  }

  function blitScaled(ctx, s, x, y, k) {
    ctx.drawImage(s.img, x - s.cx * k, y - s.cy * k, s.w * k, s.h * k);
  }

  // 白く塗りつぶした被弾点滅用の複製（V-05）
  function whiteCopy(s) {
    var c = document.createElement('canvas');
    c.width = s.img.width;
    c.height = s.img.height;
    var g = c.getContext('2d');
    g.drawImage(s.img, 0, 0);
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = 'rgba(255,255,255,0.88)';
    g.fillRect(0, 0, c.width, c.height);
    return { img: c, w: s.w, h: s.h, cx: s.cx, cy: s.cy };
  }

  function radial(g, x0, y0, r0, x1, y1, r1, stops) {
    var gr = g.createRadialGradient(x0, y0, r0, x1, y1, r1);
    for (var i = 0; i < stops.length; i += 2) { gr.addColorStop(stops[i], stops[i + 1]); }
    return gr;
  }

  function linear(g, x0, y0, x1, y1, stops) {
    var gr = g.createLinearGradient(x0, y0, x1, y1);
    for (var i = 0; i < stops.length; i += 2) { gr.addColorStop(stops[i], stops[i + 1]); }
    return gr;
  }

  function ellipse(g, x, y, rx, ry, rot) {
    g.beginPath();
    g.ellipse(x, y, rx, ry, rot || 0, 0, TAU);
  }

  function hex(g, x, y, r) {
    g.beginPath();
    for (var i = 0; i < 6; i++) {
      var a = Math.PI / 3 * i + Math.PI / 6;
      var px = x + Math.cos(a) * r;
      var py = y + Math.sin(a) * r;
      if (i === 0) { g.moveTo(px, py); } else { g.lineTo(px, py); }
    }
    g.closePath();
  }

  function flower(g, x, y, r, petal, center) {
    g.fillStyle = petal;
    for (var i = 0; i < 5; i++) {
      var a = TAU / 5 * i - Math.PI / 2;
      g.beginPath();
      g.arc(x + Math.cos(a) * r * 0.62, y + Math.sin(a) * r * 0.62, r * 0.5, 0, TAU);
      g.fill();
    }
    g.fillStyle = center;
    g.beginPath();
    g.arc(x, y, r * 0.36, 0, TAU);
    g.fill();
  }

  // ------------------------------------------------------------ 昆虫（ミツバチ・スズメバチ共通。頭が上、箱は 28x28）

  var PAL_BEE = {
    hi: '#fff0a0', mid: '#ffbe1a', lo: '#a85a00', stripe: '#2a1604', line: '#3a2008',
    thorax0: '#c98a3a', thorax1: '#7a4a14', head: '#33200c', eye: '#14100a', glint: '#ffffff',
    wing: 'rgba(235,248,255,0.78)', wingLine: 'rgba(120,160,200,0.9)', friendly: true
  };
  var PAL_ZAKO = {
    hi: '#ffe27a', mid: '#ff9a1f', lo: '#a33c00', stripe: '#1d0f06', line: '#2a1206',
    thorax0: '#7a4418', thorax1: '#3a1c08', head: '#e0560a', eye: '#e00000', glint: '#ffd0d0',
    wing: 'rgba(90,70,70,0.42)', wingLine: 'rgba(40,20,20,0.7)', mandibles: true, angry: true
  };
  var PAL_ELITE = {
    hi: '#ff9a88', mid: '#e0312d', lo: '#6a0c12', stripe: '#1a0808', line: '#220808',
    thorax0: '#8a1c1c', thorax1: '#3a0a0a', head: '#5a0f10', eye: '#ffe14a', glint: '#ffffff',
    wing: 'rgba(120,60,60,0.45)', wingLine: 'rgba(50,10,10,0.75)', mandibles: true, angry: true, spikes: '#f2c14a'
  };
  var PAL_GIANT = {
    hi: '#a88a7a', mid: '#4e2c2c', lo: '#160a0c', stripe: '#e8a820', line: '#0e0606',
    thorax0: '#4a2a2a', thorax1: '#180c0c', head: '#8a1c10', eye: '#ff3b1f', glint: '#ffe0b0',
    wing: 'rgba(130,80,90,0.5)', wingLine: 'rgba(30,10,20,0.8)', mandibles: true, angry: true, spikes: '#e8a820', horns: '#f4d8a0', wings4: true
  };

  // 左右一対の羽。angle は羽ばたきのコマで変わる開き角、len は付け根から羽の中心まで
  function drawWingPair(g, p, px, py, len, rx, ry, angle) {
    for (var side = -1; side <= 1; side += 2) {
      var dx = side * Math.sin(angle);
      var dy = Math.cos(angle);
      ellipse(g, px + dx * len, py + dy * len, rx, ry, Math.atan2(dy, dx));
      g.fillStyle = p.wing;
      g.fill();
      g.lineWidth = 0.6;
      g.strokeStyle = p.wingLine;
      g.stroke();
      // 翅脈
      g.beginPath();
      g.moveTo(px + dx * 1.5, py + dy * 1.5);
      g.lineTo(px + dx * (len + 5.9), py + dy * (len + 5.9));
      g.lineWidth = 0.5;
      g.stroke();
    }
  }

  function drawInsect(g, p, phase) {
    var a = WING_ANGLE[phase];
    var px = 14;
    var py = 12.6;
    var side;
    var i;
    // 羽（胴の後ろ）。巨大だけ二対目（4 枚羽。SPEC §6.9）を一対目の後ろに描き、羽ばたきの各コマに反映する（G2 F-09）
    if (p.wings4) { drawWingPair(g, p, px, py + 2.4, 5.8, 6.2, 2.9, a * 0.7 + 0.35); }
    drawWingPair(g, p, px, py, 6.6, 7.2, 3.3, a);
    // 脚（左右 3 本ずつ）
    g.strokeStyle = p.line;
    g.lineWidth = 0.8;
    for (side = -1; side <= 1; side += 2) {
      for (var k = 0; k < 3; k++) {
        g.beginPath();
        g.moveTo(14 + side * 2.6, 11 + k * 2.2);
        g.lineTo(14 + side * 6.4, 9.6 + k * 3.6);
        g.stroke();
      }
    }
    // 地面の影（V-04。ミツバチは焼き込み。敵は別スプライトで描く）
    if (p.friendly) {
      ellipse(g, 17.4, 21.4, 6.2, 3.6);
      g.fillStyle = 'rgba(30,18,4,0.26)';
      g.fill();
    }
    // 腹（グラデーション＝V-03）
    ellipse(g, 14, 18.2, 4.7, 6.7);
    g.fillStyle = radial(g, 12.2, 15.2, 0.6, 14, 18.2, 8.2, [0, p.hi, 0.45, p.mid, 1, p.lo]);
    g.fill();
    g.save();
    ellipse(g, 14, 18.2, 4.7, 6.7);
    g.clip();
    g.fillStyle = p.stripe;
    g.fillRect(8, 15.2, 12, 2);
    g.fillRect(8, 19.0, 12, 2.2);
    g.fillRect(8, 23.0, 12, 2);
    g.restore();
    ellipse(g, 14, 18.2, 4.7, 6.7);
    g.lineWidth = 0.7;
    g.strokeStyle = p.line;
    g.stroke();
    // 針
    g.beginPath();
    g.moveTo(14, 25.8);
    g.lineTo(12.9, 24);
    g.lineTo(15.1, 24);
    g.closePath();
    g.fillStyle = p.line;
    g.fill();
    // とげ（精鋭・巨大）
    if (p.spikes) {
      g.fillStyle = p.spikes;
      var sp = [[9.4, 16.4, -1], [9.6, 20.8, -1], [18.6, 16.4, 1], [18.4, 20.8, 1]];
      for (i = 0; i < sp.length; i++) {
        g.beginPath();
        g.moveTo(sp[i][0], sp[i][1] - 1.6);
        g.lineTo(sp[i][0] + sp[i][2] * 3.2, sp[i][1] + 0.6);
        g.lineTo(sp[i][0], sp[i][1] + 1.8);
        g.closePath();
        g.fill();
      }
    }
    // 胸（ふわふわの茶）
    g.beginPath();
    g.arc(14, 11.8, 3.8, 0, TAU);
    g.fillStyle = radial(g, 13, 10.6, 0.4, 14, 11.8, 4.2, [0, p.thorax0, 1, p.thorax1]);
    g.fill();
    // 頭
    g.beginPath();
    g.arc(14, 7.5, 3.0, 0, TAU);
    g.fillStyle = p.head;
    g.fill();
    // 触角
    g.strokeStyle = p.line;
    g.lineWidth = 0.7;
    g.beginPath();
    g.moveTo(13, 5.2); g.quadraticCurveTo(11.6, 3.2, 10.6, 2.6);
    g.moveTo(15, 5.2); g.quadraticCurveTo(16.4, 3.2, 17.4, 2.6);
    g.stroke();
    // 目
    var er = p.friendly ? 1.25 : 1.1;
    g.fillStyle = p.eye;
    g.beginPath(); g.arc(12.5, 7.0, er, 0, TAU); g.fill();
    g.beginPath(); g.arc(15.5, 7.0, er, 0, TAU); g.fill();
    g.fillStyle = p.glint;
    g.beginPath(); g.arc(12.1, 6.5, 0.4, 0, TAU); g.fill();
    g.beginPath(); g.arc(15.1, 6.5, 0.4, 0, TAU); g.fill();
    if (p.angry) {
      g.strokeStyle = p.line;
      g.lineWidth = 0.9;
      g.beginPath();
      g.moveTo(11.0, 5.4); g.lineTo(13.4, 6.4);
      g.moveTo(17.0, 5.4); g.lineTo(14.6, 6.4);
      g.stroke();
    }
    if (p.mandibles) {
      g.fillStyle = p.line;
      g.beginPath();
      g.moveTo(12.4, 9.4); g.lineTo(11.2, 11.6); g.lineTo(13.4, 10.2); g.closePath(); g.fill();
      g.beginPath();
      g.moveTo(15.6, 9.4); g.lineTo(16.8, 11.6); g.lineTo(14.6, 10.2); g.closePath(); g.fill();
    }
    if (p.horns) {
      g.fillStyle = p.horns;
      g.strokeStyle = p.line;
      g.lineWidth = 0.4;
      g.beginPath();
      g.moveTo(12.0, 5.8); g.quadraticCurveTo(9.2, 3.6, 9.4, 0.6); g.lineTo(13.0, 5.0); g.closePath(); g.fill(); g.stroke();
      g.beginPath();
      g.moveTo(16.0, 5.8); g.quadraticCurveTo(18.8, 3.6, 18.6, 0.6); g.lineTo(15.0, 5.0); g.closePath(); g.fill(); g.stroke();
    }
  }

  function buildBeeFrames() {
    var frames = [];
    for (var f = 0; f < WING_FRAMES; f++) {
      var m = mk(28, 28);
      drawInsect(m.g, PAL_BEE, f);
      frames.push(finish(m));
    }
    return frames;
  }

  // 敵は進行方向（下）を向く。pal・倍率・コマごとに通常版と白点滅版を作る
  function buildEnemyFrames(pal, scale) {
    var size = 28 * scale;
    var normal = [];
    var flash = [];
    for (var f = 0; f < WING_FRAMES; f++) {
      var m = mk(size, size);
      m.g.scale(scale, scale);
      m.g.translate(14, 14);
      m.g.rotate(Math.PI);
      m.g.translate(-14, -14);
      drawInsect(m.g, pal, f);
      var s = finish(m);
      normal.push(s);
      flash.push(whiteCopy(s));
    }
    return { normal: normal, flash: flash };
  }

  // ------------------------------------------------------------ ボス（道幅いっぱいの女王スズメバチ。箱 280x104、頭が下）

  function drawBoss(g, phase) {
    var f = [-0.26, -0.04, 0.2, -0.04][phase];
    var side;
    var i;
    // 脚
    g.strokeStyle = '#1a0a08';
    g.lineWidth = 3;
    for (side = -1; side <= 1; side += 2) {
      for (i = 0; i < 3; i++) {
        g.beginPath();
        g.moveTo(140 + side * 18, 50 + i * 7);
        g.quadraticCurveTo(140 + side * 44, 44 + i * 12, 140 + side * (58 + i * 4), 62 + i * 12);
        g.stroke();
      }
    }
    // 羽（大小 2 対）
    for (side = -1; side <= 1; side += 2) {
      g.save();
      g.translate(140 + side * 20, 40);
      g.rotate(side * (0.1 + f));
      ellipse(g, side * 62, 0, 60, 19);
      g.fillStyle = 'rgba(196,208,228,0.55)';
      g.fill();
      g.lineWidth = 2;
      g.strokeStyle = 'rgba(60,40,70,0.65)';
      g.stroke();
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(side * 6, 0); g.lineTo(side * 112, -4);
      g.moveTo(side * 6, 4); g.lineTo(side * 100, 9);
      g.moveTo(side * 40, -14); g.lineTo(side * 52, 12);
      g.stroke();
      ellipse(g, side * 46, 17, 42, 11, side * 0.1);
      g.fillStyle = 'rgba(196,208,228,0.38)';
      g.fill();
      g.stroke();
      g.restore();
    }
    // 腹（上）
    ellipse(g, 140, 28, 42, 26);
    g.fillStyle = radial(g, 126, 18, 4, 140, 28, 48, [0, '#8a4a30', 0.5, '#3c1c14', 1, '#180a08']);
    g.fill();
    g.save();
    ellipse(g, 140, 28, 42, 26);
    g.clip();
    g.fillStyle = '#f0b020';
    g.fillRect(90, 16, 100, 7);
    g.fillRect(90, 31, 100, 8);
    g.fillRect(90, 46, 100, 8);
    g.fillStyle = 'rgba(255,255,255,0.12)';
    g.fillRect(90, 4, 100, 5);
    g.restore();
    ellipse(g, 140, 28, 42, 26);
    g.lineWidth = 2.4;
    g.strokeStyle = '#120808';
    g.stroke();
    // とげ
    g.fillStyle = '#f4d070';
    for (side = -1; side <= 1; side += 2) {
      for (i = 0; i < 3; i++) {
        g.beginPath();
        g.moveTo(140 + side * (36 - i * 2), 16 + i * 11);
        g.lineTo(140 + side * (52 - i * 2), 20 + i * 11);
        g.lineTo(140 + side * (38 - i * 2), 26 + i * 11);
        g.closePath();
        g.fill();
      }
    }
    // 胸
    ellipse(g, 140, 58, 27, 16);
    g.fillStyle = radial(g, 132, 52, 2, 140, 58, 30, [0, '#8a4028', 1, '#2c120c']);
    g.fill();
    g.lineWidth = 2;
    g.strokeStyle = '#120808';
    g.stroke();
    // 頭（下）
    ellipse(g, 140, 80, 25, 18);
    g.fillStyle = radial(g, 132, 72, 3, 140, 80, 28, [0, '#e0502a', 0.6, '#a02010', 1, '#4c0a08']);
    g.fill();
    g.stroke();
    // 大あご
    g.fillStyle = '#1a0a08';
    for (side = -1; side <= 1; side += 2) {
      g.beginPath();
      g.moveTo(140 + side * 7, 92);
      g.quadraticCurveTo(140 + side * 22, 98, 140 + side * 10, 103);
      g.quadraticCurveTo(140 + side * 14, 97, 140 + side * 3, 94);
      g.closePath();
      g.fill();
    }
    // 目
    for (side = -1; side <= 1; side += 2) {
      ellipse(g, 140 + side * 13, 77, 8.5, 6.2, side * 0.45);
      g.fillStyle = radial(g, 140 + side * 14, 75, 0.5, 140 + side * 13, 77, 9, [0, '#fff0a0', 0.4, '#ff3a1a', 1, '#6a0606']);
      g.fill();
      g.lineWidth = 1.6;
      g.strokeStyle = '#120808';
      g.stroke();
      g.beginPath();
      g.moveTo(140 + side * 4, 68);
      g.lineTo(140 + side * 22, 73);
      g.lineWidth = 3.2;
      g.stroke();
    }
    // 触角
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(134, 64); g.quadraticCurveTo(122, 56, 112, 58);
    g.moveTo(146, 64); g.quadraticCurveTo(158, 56, 168, 58);
    g.stroke();
    // 王冠
    g.beginPath();
    g.moveTo(122, 68);
    g.lineTo(124, 52); g.lineTo(131, 61); g.lineTo(140, 47); g.lineTo(149, 61); g.lineTo(156, 52); g.lineTo(158, 68);
    g.closePath();
    g.fillStyle = linear(g, 0, 47, 0, 68, [0, '#fff3a0', 0.5, '#ffc61a', 1, '#c07a00']);
    g.fill();
    g.lineWidth = 2;
    g.strokeStyle = '#5a3400';
    g.stroke();
    g.fillStyle = '#e03030';
    g.beginPath(); g.arc(140, 62, 3, 0, TAU); g.fill();
  }

  function buildBoss() {
    var normal = [];
    var flash = [];
    for (var f = 0; f < WING_FRAMES; f++) {
      var m = mk(280, 104);
      drawBoss(m.g, f);
      var s = finish(m, 140, 52);
      normal.push(s);
      flash.push(whiteCopy(s));
    }
    return { normal: normal, flash: flash };
  }

  // ------------------------------------------------------------ 影・光

  function buildShadow() {
    var m = mk(64, 32);
    m.g.save();
    m.g.translate(32, 16);
    m.g.scale(1, 0.5);
    m.g.fillStyle = radial(m.g, 0, 0, 2, 0, 0, 32, [0, 'rgba(20,10,0,0.42)', 0.7, 'rgba(20,10,0,0.22)', 1, 'rgba(20,10,0,0)']);
    m.g.beginPath();
    m.g.arc(0, 0, 32, 0, TAU);
    m.g.fill();
    m.g.restore();
    return finish(m);
  }

  function buildGlow(r, g0, g1, g2) {
    var m = mk(32, 32);
    m.g.fillStyle = radial(m.g, 16, 16, 0, 16, 16, 16, [0, r, 0.35, g0, 0.7, g1, 1, g2]);
    m.g.fillRect(0, 0, 32, 32);
    return finish(m);
  }

  function buildExplosion() {
    var m = mk(128, 128);
    m.g.fillStyle = radial(m.g, 64, 64, 0, 64, 64, 64,
      [0, 'rgba(255,250,214,1)', 0.18, 'rgba(255,214,96,0.96)', 0.45, 'rgba(255,128,24,0.62)', 0.75, 'rgba(190,50,10,0.22)', 1, 'rgba(120,20,0,0)']);
    m.g.fillRect(0, 0, 128, 128);
    return finish(m);
  }

  function buildBeam() {
    // 横方向の断面だけを焼き、縦に引き伸ばして使う
    var glow = mk(64, 8);
    glow.g.fillStyle = linear(glow.g, 0, 0, 64, 0,
      [0, 'rgba(60,200,255,0)', 0.25, 'rgba(60,200,255,0.28)', 0.5, 'rgba(190,250,255,0.85)', 0.75, 'rgba(60,200,255,0.28)', 1, 'rgba(60,200,255,0)']);
    glow.g.fillRect(0, 0, 64, 8);
    var core = mk(32, 8);
    core.g.fillStyle = linear(core.g, 0, 0, 32, 0,
      [0, 'rgba(255,255,255,0)', 0.3, 'rgba(255,255,255,0.8)', 0.5, 'rgba(255,255,255,1)', 0.7, 'rgba(255,255,255,0.8)', 1, 'rgba(255,255,255,0)']);
    core.g.fillRect(0, 0, 32, 8);
    // 流れる筋
    var st = mk(32, 128);
    st.g.fillStyle = linear(st.g, 0, 0, 32, 0,
      [0, 'rgba(255,255,255,0)', 0.5, 'rgba(255,255,255,0.55)', 1, 'rgba(255,255,255,0)']);
    for (var y = 0; y < 128; y += 32) {
      st.g.fillRect(0, y + 4, 32, 6);
      st.g.fillRect(0, y + 20, 32, 2);
    }
    return { glow: finish(glow), core: finish(core), streak: finish(st) };
  }

  // ------------------------------------------------------------ 弾（V-13）

  function buildBullet(kind, gold) {
    var m;
    var g;
    if (kind === 'normal') {
      // 丸い黄色の針弾
      m = mk(14, 26); g = m.g;
      if (gold) {
        g.fillStyle = radial(g, 7, 13, 0, 7, 13, 7, [0, 'rgba(255,230,120,0.55)', 1, 'rgba(255,200,40,0)']);
        g.fillRect(0, 0, 14, 26);
      }
      g.beginPath();
      g.moveTo(7, 1.5); g.quadraticCurveTo(11.2, 9, 10.2, 16); g.quadraticCurveTo(7, 25, 3.8, 16); g.quadraticCurveTo(2.8, 9, 7, 1.5);
      g.fillStyle = gold
        ? linear(g, 3, 0, 11, 0, [0, '#d49a10', 0.45, '#fff8c8', 1, '#d49a10'])
        : linear(g, 3, 0, 11, 0, [0, '#e29a00', 0.45, '#fff2a0', 1, '#e29a00']);
      g.fill();
      g.lineWidth = 0.8;
      g.strokeStyle = gold ? '#8a5a00' : '#a86400';
      g.stroke();
      return finish(m);
    }
    if (kind === 'machinegun') {
      // 細く短い白黄の弾
      m = mk(10, 22); g = m.g;
      if (gold) {
        g.fillStyle = radial(g, 5, 11, 0, 5, 11, 5, [0, 'rgba(255,230,120,0.5)', 1, 'rgba(255,200,40,0)']);
        g.fillRect(0, 0, 10, 22);
      }
      g.beginPath();
      g.moveTo(5, 1.5); g.lineTo(6.8, 6); g.lineTo(6.2, 19); g.lineTo(3.8, 19); g.lineTo(3.2, 6); g.closePath();
      g.fillStyle = gold ? '#ffe36a' : linear(g, 0, 1, 0, 19, [0, '#ffffff', 1, '#ffe98a']);
      g.fill();
      return finish(m);
    }
    // バズーカ: 大きな花粉玉
    m = mk(34, 34); g = m.g;
    g.fillStyle = radial(g, 17, 17, 4, 17, 17, 17, [0, gold ? 'rgba(255,240,150,0.7)' : 'rgba(255,200,80,0.55)', 1, 'rgba(255,160,20,0)']);
    g.fillRect(0, 0, 34, 34);
    var pr = 10;
    for (var i = 0; i < 9; i++) {
      var a = TAU / 9 * i;
      g.beginPath();
      g.arc(17 + Math.cos(a) * pr, 17 + Math.sin(a) * pr, 3, 0, TAU);
      g.fillStyle = gold ? '#ffd84a' : '#f0a010';
      g.fill();
    }
    g.beginPath();
    g.arc(17, 17, 9.4, 0, TAU);
    g.fillStyle = radial(g, 14, 14, 1, 17, 17, 10, [0, '#fffbe0', 0.5, gold ? '#ffd84a' : '#ffb81c', 1, gold ? '#c88a00' : '#b8560a']);
    g.fill();
    g.lineWidth = 1.2;
    g.strokeStyle = gold ? '#8a5a00' : '#6a3006';
    g.stroke();
    return finish(m);
  }

  // ------------------------------------------------------------ 武器アイコン・アイテム

  var WEAPON_NAMES = { normal: 'ノーマル', machinegun: 'マシンガン', bazooka: 'バズーカ', laser: 'レーザー' };

  function weaponName(id) {
    var w = config.WEAPONS && config.WEAPONS[id];
    return (w && w.name) || WEAPON_NAMES[id] || id;
  }

  function drawMedallion(g, cx, cy, r, weapon) {
    // 外側の花びら
    g.fillStyle = '#fff6d6';
    for (var i = 0; i < 8; i++) {
      var a = TAU / 8 * i;
      g.beginPath();
      g.arc(cx + Math.cos(a) * (r + 1), cy + Math.sin(a) * (r + 1), r * 0.36, 0, TAU);
      g.fill();
    }
    g.beginPath();
    g.arc(cx, cy, r, 0, TAU);
    g.fillStyle = radial(g, cx - r * 0.3, cy - r * 0.4, 1, cx, cy, r, [0, '#ffffff', 0.5, '#ffe9a0', 1, '#ffbe1a']);
    g.fill();
    g.lineWidth = 2.4;
    g.strokeStyle = '#3a2208';
    g.stroke();
    g.save();
    g.translate(cx, cy);
    var k = r / 17;
    g.scale(k, k);
    if (weapon === 'normal') {
      g.beginPath();
      g.moveTo(0, -10); g.quadraticCurveTo(5.4, -2, 4.4, 5); g.quadraticCurveTo(0, 11, -4.4, 5); g.quadraticCurveTo(-5.4, -2, 0, -10);
      g.fillStyle = '#ffd23f'; g.fill();
      g.lineWidth = 1.6; g.strokeStyle = '#7a4a00'; g.stroke();
    } else if (weapon === 'machinegun') {
      var xs = [-6.5, 0, 6.5];
      var ys = [1, -2, 1];
      for (var j = 0; j < 3; j++) {
        g.beginPath();
        g.moveTo(xs[j], ys[j] - 8); g.lineTo(xs[j] + 2.2, ys[j] - 3); g.lineTo(xs[j] + 1.8, ys[j] + 7); g.lineTo(xs[j] - 1.8, ys[j] + 7); g.lineTo(xs[j] - 2.2, ys[j] - 3);
        g.closePath();
        g.fillStyle = '#ffffff'; g.fill();
        g.lineWidth = 1.4; g.strokeStyle = '#a07000'; g.stroke();
      }
    } else if (weapon === 'bazooka') {
      for (var q = 0; q < 8; q++) {
        var aa = TAU / 8 * q;
        g.beginPath();
        g.arc(Math.cos(aa) * 8.6, Math.sin(aa) * 8.6, 2.8, 0, TAU);
        g.fillStyle = '#e08a10'; g.fill();
      }
      g.beginPath();
      g.arc(0, 0, 8, 0, TAU);
      g.fillStyle = radial(g, -2, -3, 1, 0, 0, 9, [0, '#fff6c0', 0.5, '#ffb81c', 1, '#b8560a']);
      g.fill();
      g.lineWidth = 1.6; g.strokeStyle = '#6a3006'; g.stroke();
    } else {
      g.fillStyle = 'rgba(70,200,255,0.4)';
      g.fillRect(-5.5, -11, 11, 22);
      g.fillStyle = '#7fe6ff';
      g.fillRect(-3, -12, 6, 24);
      g.fillStyle = '#ffffff';
      g.fillRect(-1.1, -12, 2.2, 24);
      g.strokeStyle = '#1478a0';
      g.lineWidth = 1.2;
      g.beginPath(); g.moveTo(-8, 0); g.lineTo(8, 0); g.moveTo(-5, -6); g.lineTo(5, 6); g.moveTo(5, -6); g.lineTo(-5, 6);
      g.stroke();
    }
    g.restore();
  }

  function buildItem(weapon) {
    var m = mk(92, 72);
    var g = m.g;
    drawMedallion(g, 46, 26, 19, weapon);
    var name = weaponName(weapon);
    g.font = '800 12px ' + FONT;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    var tw = Math.ceil(g.measureText(name).width) + 14;
    var x0 = 46 - tw / 2;
    g.beginPath();
    g.moveTo(x0 + 8, 49);
    g.arcTo(x0 + tw, 49, x0 + tw, 65, 8);
    g.arcTo(x0 + tw, 65, x0, 65, 8);
    g.arcTo(x0, 65, x0, 49, 8);
    g.arcTo(x0, 49, x0 + tw, 49, 8);
    g.closePath();
    g.fillStyle = '#3a2208';
    g.fill();
    g.lineWidth = 1.5;
    g.strokeStyle = '#ffc61a';
    g.stroke();
    g.fillStyle = '#fff3cf';
    g.fillText(name, 46, 57.5);
    return finish(m, 46, 26);
  }

  function buildIcon(weapon) {
    var m = mk(40, 40);
    drawMedallion(m.g, 20, 20, 15, weapon);
    return finish(m);
  }

  // ------------------------------------------------------------ ゲート（花ゲート）

  function gateLabel(gate) {
    if (gate.op === '+') { return '+' + gate.n; }
    if (gate.op === '-') { return '−' + gate.n; }
    if (gate.op === 'x2') { return '×2'; }
    return '÷2';
  }

  function gateKey(gate) { return gate.op + '|' + (gate.n === null || gate.n === undefined ? '' : gate.n); }

  function gatePanelPath(g) {
    g.beginPath();
    g.moveTo(15, 9);
    g.arcTo(137, 9, 137, 49, 12);
    g.arcTo(137, 49, 3, 49, 12);
    g.arcTo(3, 49, 3, 9, 12);
    g.arcTo(3, 9, 137, 9, 12);
    g.closePath();
  }

  function buildGate(gate) {
    var m = mk(140, 52);
    var g = m.g;
    var kind = (gate.op === 'x2') ? 'gold' : (gate.op === '+' ? 'good' : 'bad');
    var c0 = { good: '#b8f27a', gold: '#fff08a', bad: '#ff9a9a' }[kind];
    var c1 = { good: '#3ea63a', gold: '#ffa800', bad: '#d6283a' }[kind];
    var edge = { good: '#1f5a1c', gold: '#7a4a00', bad: '#6a0f1c' }[kind];
    // 板
    gatePanelPath(g);
    g.fillStyle = linear(g, 0, 9, 0, 49, [0, c0, 1, c1]);
    g.fill();
    g.save();
    g.clip();
    g.strokeStyle = 'rgba(255,255,255,0.22)';
    g.lineWidth = 1.2;
    for (var h = 0; h < 5; h++) { hex(g, 22 + h * 24, h % 2 ? 22 : 36, 12); g.stroke(); }
    g.fillStyle = 'rgba(255,255,255,0.25)';
    g.fillRect(0, 9, 140, 12);
    g.restore();
    g.lineWidth = 3;
    g.strokeStyle = edge;
    gatePanelPath(g);
    g.stroke();
    // 上辺の花
    var petals = kind === 'bad'
      ? ['#8a7aa0', '#d8d0e0', '#6a5a80', '#b8a8c8']
      : ['#ff6f91', '#ffffff', '#ffd23f', '#ff9ec4'];
    for (var i = 0; i < 7; i++) {
      flower(g, 12 + i * 19, 9 + ((i % 2) ? 0 : -2), 6.6, petals[i % 4], kind === 'bad' ? '#4a3a5a' : '#ffb000');
    }
    // 文字
    var label = gateLabel(gate);
    g.font = '900 28px ' + FONT;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.lineWidth = 6;
    g.strokeStyle = edge;
    g.strokeText(label, 70, 30);
    g.fillStyle = '#ffffff';
    g.fillText(label, 70, 30);
    if (kind === 'gold') {
      g.fillStyle = '#fffbe0';
      var st = [[22, 26, 4], [118, 32, 5], [34, 40, 3], [108, 20, 3]];
      for (var s = 0; s < st.length; s++) {
        var x = st[s][0];
        var y = st[s][1];
        var r = st[s][2];
        g.beginPath();
        g.moveTo(x, y - r * 1.6); g.lineTo(x + r * 0.5, y - r * 0.5);
        g.lineTo(x + r * 1.6, y); g.lineTo(x + r * 0.5, y + r * 0.5);
        g.lineTo(x, y + r * 1.6); g.lineTo(x - r * 0.5, y + r * 0.5);
        g.lineTo(x - r * 1.6, y); g.lineTo(x - r * 0.5, y - r * 0.5);
        g.closePath();
        g.fill();
      }
    }
    return finish(m, 70, 29);
  }

  function gateSprite(gate) {
    var id = gateKey(gate);
    var s = S.gates[id];
    if (!s) { s = buildGate(gate); S.gates[id] = s; }
    return s;
  }

  // ------------------------------------------------------------ 初期化

  function init() {
    try {
      var dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
      SS = Math.min(3, Math.max(2, Math.ceil(dpr)));
      S.bee = buildBeeFrames();
      S.zako = buildEnemyFrames(PAL_ZAKO, 1.15);
      S.elite = buildEnemyFrames(PAL_ELITE, 1.7);
      S.giant = buildEnemyFrames(PAL_GIANT, 2.7);
      S.boss = buildBoss();
      S.shadow = buildShadow();
      S.glow = {
        white: buildGlow('rgba(255,255,255,1)', 'rgba(255,255,255,0.5)', 'rgba(255,255,255,0.12)', 'rgba(255,255,255,0)'),
        gold: buildGlow('rgba(255,250,200,1)', 'rgba(255,200,60,0.55)', 'rgba(255,150,0,0.14)', 'rgba(255,140,0,0)'),
        cyan: buildGlow('rgba(240,255,255,1)', 'rgba(90,220,255,0.55)', 'rgba(30,150,255,0.14)', 'rgba(30,140,255,0)'),
        red: buildGlow('rgba(255,230,220,1)', 'rgba(255,70,50,0.55)', 'rgba(200,20,10,0.14)', 'rgba(200,10,0,0)')
      };
      S.explosion = buildExplosion();
      S.beam = buildBeam();
      S.bullets = {
        normal: buildBullet('normal', false), normalGold: buildBullet('normal', true),
        machinegun: buildBullet('machinegun', false), machinegunGold: buildBullet('machinegun', true),
        bazooka: buildBullet('bazooka', false), bazookaGold: buildBullet('bazooka', true)
      };
      S.items = {};
      S.icons = {};
      ['normal', 'machinegun', 'bazooka', 'laser'].forEach(function (w) {
        S.items[w] = buildItem(w);
        S.icons[w] = buildIcon(w);
      });
      S.gates = {};
      // ステージに出るゲートは先に焼いておく（初回表示でカクつかないように）
      var stages = BB && BB.stages && BB.stages.STAGES;
      if (stages) {
        stages.forEach(function (st) {
          st.spawns.forEach(function (sp) {
            if (sp.type === 'gate') { gateSprite(sp.left); gateSprite(sp.right); }
          });
        });
      }
      ready = true;
    } catch (e) {
      ready = false;
      if (typeof console !== 'undefined') { console.warn('sprites: 事前描画に失敗したので直接描画に切り替えます'); }
    }
  }

  // ------------------------------------------------------------ 描画

  function drawGates(ctx, state) {
    var gates = state.gates;
    var half = 70;
    for (var i = 0; i < gates.length; i++) {
      var gp = gates[i];
      if (gp.resolved) { continue; }
      if (ready) {
        blit(ctx, gateSprite(gp.left), config.ROAD_LEFT + half, gp.y);
        blit(ctx, gateSprite(gp.right), config.ROAD_CENTER + half, gp.y);
      } else {
        ctx.fillStyle = '#4c9a3a';
        ctx.fillRect(config.ROAD_LEFT + 3, gp.y - 20, 134, 40);
        ctx.fillStyle = '#d6283a';
        ctx.fillRect(config.ROAD_CENTER + 3, gp.y - 20, 134, 40);
      }
    }
  }

  function drawItems(ctx, state, vt) {
    var items = state.items;
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      var bob = Math.sin(vt * 3.2 + it.id * 1.3) * 2.6;
      if (ready) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.55 + 0.25 * Math.sin(vt * 4 + it.id);
        ctx.drawImage(S.glow.gold.img, it.x - 34, it.y + bob - 34, 68, 68);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
        blit(ctx, S.items[it.weapon] || S.items.normal, it.x, it.y + bob);
      } else {
        ctx.fillStyle = '#ffc61a';
        ctx.beginPath();
        ctx.arc(it.x, it.y, config.ITEM_RADIUS, 0, TAU);
        ctx.fill();
      }
    }
  }

  // 被弾の白点滅（V-05）。0.08 秒白く光り、次に光れるのは開始から 0.16 秒後。
  // レーザーのように毎ステップ当たり続けても「白 0.08 秒・通常 0.08 秒」の明滅になる
  var FLASH_ON = 0.08;
  var FLASH_PERIOD = 0.16;
  var flashState = new Map();   // 敵 id → { since: 直近の点灯開始 vt, seen: 最後に見たコマ }
  var flashFrame = 0;

  function flashing(id, raw, vt) {
    var f = flashState.get(id);
    if (f && vt < f.since) { f.since = -1e9; }   // vt が巻き戻った（やり直し）
    if (raw) {
      if (!f) { f = { since: vt, seen: flashFrame }; flashState.set(id, f); }
      else if (vt - f.since >= FLASH_PERIOD) { f.since = vt; }
      f.seen = flashFrame;
    }
    return !!f && (vt - f.since) < FLASH_ON;
  }

  function sweepFlash(vt) {
    if (flashState.size === 0) { return; }
    flashState.forEach(function (f, id, m) {
      if (flashFrame - f.seen > 30 || vt - f.since > 2) { m.delete(id); }
    });
  }

  // ボス待機中の見た目の左右の揺れ（描画だけ。当たり形状は動かない）
  function bossSway(e, vt) {
    return e.bossPhase === 'hold' ? Math.sin(vt * 1.5) * 6 : 0;
  }

  function drawEnemies(ctx, state, vt, flashOf) {
    var en = state.enemies;
    var i;
    var e;
    flashFrame++;
    if ((flashFrame & 15) === 0) { sweepFlash(vt); }
    // 影を先にまとめて描く（V-04）
    if (ready) {
      for (i = 0; i < en.length; i++) {
        e = en[i];
        if (e.kind === 'boss') {
          ctx.globalAlpha = 0.9;
          ctx.drawImage(S.shadow.img, 70 + bossSway(e, vt), e.y - 10, 250, 80);
          ctx.globalAlpha = 1;
        } else {
          var r = e.radius;
          ctx.drawImage(S.shadow.img, e.x - r + r * 0.45, e.y + r * 0.35, r * 2.1, r * 1.1);
        }
      }
    }
    for (i = 0; i < en.length; i++) {
      e = en[i];
      if (!ready) {
        ctx.fillStyle = e.kind === 'boss' ? '#6a1008' : '#d6283a';
        if (e.kind === 'boss') { ctx.fillRect(config.ROAD_LEFT, e.y - 45, config.ROAD_RIGHT - config.ROAD_LEFT, 90); }
        else { ctx.beginPath(); ctx.arc(e.x, e.y, e.radius, 0, TAU); ctx.fill(); }
        continue;
      }
      var set = S[e.kind];
      if (!set) { continue; }
      var frame = (Math.floor(vt * 18 + e.id * 0.7) % WING_FRAMES + WING_FRAMES) % WING_FRAMES;
      var white = flashing(e.id, (flashOf(e.id) > 0) || (e.hitFlash > 0), vt);
      blit(ctx, (white ? set.flash : set.normal)[frame], e.x + (e.kind === 'boss' ? bossSway(e, vt) : 0), e.y);
    }
  }

  function drawBullets(ctx, state) {
    var bl = state.bullets;
    var gold = state.count >= config.FIRE_CAP_COUNT;
    if (!S.bullets) { return; }
    for (var i = 0; i < bl.length; i++) {
      var b = bl[i];
      var s = S.bullets[gold ? b.weapon + 'Gold' : b.weapon];
      if (s) { blit(ctx, s, b.x, b.y); }
    }
  }

  function beeSize(m, R) {
    var d = Math.sqrt(Math.PI * R * R * 0.67 / Math.max(1, m));
    return Math.min(19, Math.max(11, d * 1.5));
  }

  function drawSwarm(ctx, state, vt) {
    var n = state.count;
    var m = formulas.drawCount(n);
    if (m <= 0) { return; }
    var R = formulas.swarmRadius(n);
    var cx = state.swarm.x;
    var cy = config.SWARM_Y;
    if (!ready) {
      ctx.fillStyle = '#ffc61a';
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, TAU);
      ctx.fill();
      return;
    }
    // 群れ全体の影
    ctx.drawImage(S.shadow.img, cx - R * 1.2 + R * 0.3, cy + R * 0.2, R * 2.4, R * 1.5);
    // 数 > 60 は描く匹数が増えないので、群れの下に log10(数) に比例した金色の光を敷いて「大群」を伝える（Q-18）
    if (n > config.MAX_DRAWN_BEES && S.glow && S.glow.gold) {
      var lg = Math.log10(n);
      var halo = 60 * lg;                                  // 61→107px、999→180px
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.min(0.5, 0.25 + 0.25 * (lg - 1.78) / 1.22);
      ctx.drawImage(S.glow.gold.img, cx - halo / 2, cy - halo / 2, halo, halo);
      ctx.restore();
    }
    var size = beeSize(m, R);
    var half = size / 2;
    var spread = R * 0.82;
    for (var i = 0; i < m; i++) {
      var rr = Math.sqrt((i + 0.5) / m);
      var a = i * GOLDEN;
      var x = cx + Math.cos(a) * rr * spread + Math.sin(vt * 5 + i * 1.7) * 1.3;
      var y = cy + Math.sin(a) * rr * spread + Math.cos(vt * 4.3 + i * 2.1) * 1.3;
      var f = (Math.floor(vt * 24 + i * 0.37) % WING_FRAMES + WING_FRAMES) % WING_FRAMES;
      var s = S.bee[f];
      ctx.drawImage(s.img, x - half, y - half, size, size);
    }
  }

  function icon(weapon) { return (S.icons && S.icons[weapon]) || null; }

  var api = {
    init: init, blit: blit, blitScaled: blitScaled,
    drawGates: drawGates, drawItems: drawItems, bossSway: bossSway, drawEnemies: drawEnemies,
    drawBullets: drawBullets, drawSwarm: drawSwarm, gateLabel: gateLabel,
    icon: icon, weaponName: weaponName,
    glow: function (name) { return S.glow && S.glow[name]; },
    explosionSprite: function () { return S.explosion; },
    beam: function () { return S.beam; },
    isReady: function () { return ready; },
    WING_FRAMES: WING_FRAMES,
    FONT: FONT
  };
  if (IS_NODE) { module.exports = api; } else { BB.sprites = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
