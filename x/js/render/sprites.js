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
  // フィーバー中の金色のミツバチ（V-19）。羽の色は通常版と変える
  var PAL_BEE_GOLD = {
    hi: '#ffffff', mid: '#ffe14a', lo: '#d08a00', stripe: '#5a3a00', line: '#7a4a00',
    thorax0: '#ffd070', thorax1: '#b87a1a', head: '#6a4410', eye: '#2a1a00', glint: '#ffffff',
    wing: 'rgba(255,250,215,0.82)', wingLine: 'rgba(220,170,60,0.95)', friendly: true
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

  function buildBeeFrames(pal) {
    var frames = [];
    for (var f = 0; f < WING_FRAMES; f++) {
      var m = mk(28, 28);
      drawInsect(m.g, pal || PAL_BEE, f);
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
    var rage = [];
    var rageFlash = [];
    for (var f = 0; f < WING_FRAMES; f++) {
      var m = mk(280, 104);
      drawBoss(m.g, f);
      var s = finish(m, 140, 52);
      normal.push(s);
      flash.push(whiteCopy(s));
      // 怒りの版（V-25）: 同じ絵に赤を重ねて体色を赤く寄せる（描いた部分にだけ乗る）
      var mr = mk(280, 104);
      drawBoss(mr.g, f);
      mr.g.globalCompositeOperation = 'source-atop';
      mr.g.fillStyle = 'rgba(255,30,0,0.46)';
      mr.g.fillRect(0, 0, 280, 104);
      mr.g.fillStyle = 'rgba(120,0,0,0.22)';
      mr.g.fillRect(0, 0, 280, 104);
      var sr = finish(mr, 140, 52);
      rage.push(sr);
      rageFlash.push(whiteCopy(sr));
    }
    return { normal: normal, flash: flash, rage: rage, rageFlash: rageFlash };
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
    if (gate.op === 'x3') { return '×3'; }
    return '÷2';
  }

  // ------------------------------------------------------------ ガチャのパネル・生け垣・柵（V-16・V-17）
  // 通過するまで中身は見せない。つぼみ（花ゲート）と鋼の木箱（武器ガチャゲート）は「？」だけの 1 枚絵（中身で絵を変えない）

  var PANEL_W = 86;      // 1 レーンのパネルの幅（レーン幅 280/3 ≈ 93.3 から両側 3.5px の隙間）
  var PANEL_H = 40;
  var BUD_PAD_TOP = 12;  // つぼみの飾りが板の上にはみ出す高さ

  function rrect(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }

  function questionMark(g, cx, cy, size, fill, edge) {
    g.font = '900 ' + size + 'px ' + FONT;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.lineWidth = size * 0.2;
    g.strokeStyle = edge;
    g.strokeText('？', cx, cy);
    g.fillStyle = fill;
    g.fillText('？', cx, cy);
  }

  // つぼみのパネル: 葉で包んだ板の上にふくらんだつぼみ、真ん中に大きな「？」
  function buildBud() {
    var m = mk(PANEL_W + 6, PANEL_H + BUD_PAD_TOP + 4);
    var g = m.g;
    var ox = 3;
    var oy = BUD_PAD_TOP;
    var cx = ox + PANEL_W / 2;
    rrect(g, ox, oy, PANEL_W, PANEL_H, 11);
    g.fillStyle = linear(g, 0, oy, 0, oy + PANEL_H, [0, '#a6e86e', 1, '#3b9a38']);
    g.fill();
    g.save();
    g.clip();
    g.strokeStyle = 'rgba(255,255,255,0.2)';
    g.lineWidth = 1.1;
    for (var h = 0; h < 5; h++) { hex(g, ox + 12 + h * 15.5, oy + (h % 2 ? 14 : 28), 9); g.stroke(); }
    // 中央で重なる 2 枚の葉（つぼみを包んでいる）
    ellipse(g, cx - 17, oy + 21, 26, 11, 0.5);
    g.fillStyle = 'rgba(40,120,50,0.5)';
    g.fill();
    ellipse(g, cx + 17, oy + 21, 26, 11, -0.5);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.22)';
    g.fillRect(ox, oy, PANEL_W, 9);
    g.restore();
    rrect(g, ox, oy, PANEL_W, PANEL_H, 11);
    g.lineWidth = 3;
    g.strokeStyle = '#1f5a1c';
    g.stroke();
    // 上辺のつぼみ（まだ開いていない花）
    var buds = [[ox + 14, oy + 1, 5.2], [cx, oy - 3, 7.4], [ox + PANEL_W - 14, oy + 1, 5.2]];
    for (var i = 0; i < buds.length; i++) {
      var bx = buds[i][0];
      var by = buds[i][1];
      var br = buds[i][2];
      ellipse(g, bx, by - br * 0.4, br * 0.78, br * 1.25);
      g.fillStyle = radial(g, bx - br * 0.25, by - br, 0.5, bx, by - br * 0.4, br * 1.3, [0, '#ffd3e0', 0.55, '#ff6f91', 1, '#c8305a']);
      g.fill();
      g.lineWidth = 1.4;
      g.strokeStyle = '#7a1838';
      g.stroke();
      g.beginPath();
      g.moveTo(bx - br * 0.9, by + br * 0.7);
      g.quadraticCurveTo(bx, by - br * 0.1, bx + br * 0.9, by + br * 0.7);
      g.fillStyle = '#3b9a38';
      g.fill();
      g.strokeStyle = '#1f5a1c';
      g.stroke();
    }
    questionMark(g, cx, oy + PANEL_H / 2 + 1, 30, '#fff3a8', '#7a3a00');
    return finish(m, m.w / 2, oy + PANEL_H / 2);
  }

  // 鋼色の木箱: 灰青の板に鋲・斜めの補強材・黄黒の縁取り、真ん中に「？」
  function buildCrate() {
    var m = mk(PANEL_W + 6, PANEL_H + 6);
    var g = m.g;
    var ox = 3;
    var oy = 3;
    var cx = ox + PANEL_W / 2;
    rrect(g, ox, oy, PANEL_W, PANEL_H, 5);
    g.fillStyle = linear(g, 0, oy, 0, oy + PANEL_H, [0, '#c4d3e0', 0.5, '#8aa0b4', 1, '#5b7388']);
    g.fill();
    g.save();
    g.clip();
    g.strokeStyle = 'rgba(38,52,63,0.5)';
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(ox, oy + 13); g.lineTo(ox + PANEL_W, oy + 13);
    g.moveTo(ox, oy + 27); g.lineTo(ox + PANEL_W, oy + 27);
    g.moveTo(ox + 4, oy + PANEL_H - 3); g.lineTo(ox + PANEL_W * 0.46, oy + 3);
    g.moveTo(ox + PANEL_W - 4, oy + PANEL_H - 3); g.lineTo(ox + PANEL_W * 0.54, oy + 3);
    g.stroke();
    // 下の黄黒の注意縞
    g.fillStyle = '#26343f';
    g.fillRect(ox, oy + PANEL_H - 6, PANEL_W, 6);
    g.fillStyle = '#f2c14a';
    for (var x = -6; x < PANEL_W; x += 12) {
      g.beginPath();
      g.moveTo(ox + x, oy + PANEL_H);
      g.lineTo(ox + x + 6, oy + PANEL_H);
      g.lineTo(ox + x + 12, oy + PANEL_H - 6);
      g.lineTo(ox + x + 6, oy + PANEL_H - 6);
      g.closePath();
      g.fill();
    }
    g.fillStyle = 'rgba(255,255,255,0.28)';
    g.fillRect(ox, oy, PANEL_W, 5);
    g.restore();
    rrect(g, ox, oy, PANEL_W, PANEL_H, 5);
    g.lineWidth = 3;
    g.strokeStyle = '#26343f';
    g.stroke();
    var rivets = [[ox + 7, oy + 7], [ox + PANEL_W - 7, oy + 7], [ox + 7, oy + PANEL_H - 11], [ox + PANEL_W - 7, oy + PANEL_H - 11]];
    for (var i = 0; i < rivets.length; i++) {
      g.beginPath();
      g.arc(rivets[i][0], rivets[i][1], 2.6, 0, TAU);
      g.fillStyle = radial(g, rivets[i][0] - 0.8, rivets[i][1] - 0.8, 0.3, rivets[i][0], rivets[i][1], 2.8, [0, '#ffffff', 1, '#7d93a8']);
      g.fill();
      g.lineWidth = 1;
      g.strokeStyle = '#26343f';
      g.stroke();
    }
    questionMark(g, cx, oy + 18, 28, '#ffffff', '#26343f');
    return finish(m, m.w / 2, oy + PANEL_H / 2);
  }

  // 生け垣の仕切り（道を 3 本に分ける。上端が錨・下へ 90px。V-16, P-48）
  var HEDGE_LEN = 90;
  function buildHedge() {
    var m = mk(24, HEDGE_LEN + 10);
    var g = m.g;
    var y;
    // 影
    ellipse(g, 15, HEDGE_LEN / 2 + 8, 7, HEDGE_LEN / 2 + 2);
    g.fillStyle = 'rgba(20,40,10,0.22)';
    g.fill();
    for (y = 5; y <= HEDGE_LEN + 2; y += 6) {
      var wob = Math.sin(y * 0.9) * 1.4;
      g.beginPath();
      g.arc(12 + wob, y, 8.2 - (y > HEDGE_LEN - 14 ? (y - (HEDGE_LEN - 14)) * 0.35 : 0), 0, TAU);
      g.fillStyle = '#2f7a2a';
      g.fill();
    }
    for (y = 5; y <= HEDGE_LEN - 4; y += 6) {
      var wob2 = Math.sin(y * 1.3 + 1) * 1.8;
      g.beginPath();
      g.arc(10.5 + wob2, y - 1.5, 5.6, 0, TAU);
      g.fillStyle = (y / 6 | 0) % 2 ? '#5fb340' : '#79c752';
      g.fill();
    }
    var fl = [[12, 14, '#ffffff'], [9, 40, '#ff9ec4'], [14, 66, '#ffffff'], [10, 86, '#ffd23f']];
    for (var i = 0; i < fl.length; i++) { flower(g, fl[i][0], fl[i][1], 3.6, fl[i][2], '#ffb000'); }
    return finish(m, 12, 0);
  }

  // 鋼の柵（武器ガチャの仕切り。上端が錨・下へ 90px）
  function buildFence() {
    var m = mk(24, HEDGE_LEN + 10);
    var g = m.g;
    ellipse(g, 15, HEDGE_LEN / 2 + 6, 6, HEDGE_LEN / 2);
    g.fillStyle = 'rgba(20,24,30,0.28)';
    g.fill();
    rrect(g, 7, 0, 10, HEDGE_LEN, 4);
    g.fillStyle = linear(g, 7, 0, 17, 0, [0, '#e4edf5', 0.5, '#9db1c4', 1, '#5b7388']);
    g.fill();
    g.lineWidth = 2;
    g.strokeStyle = '#26343f';
    g.stroke();
    g.fillStyle = '#f2c14a';
    for (var y = 6; y < HEDGE_LEN - 8; y += 18) {
      g.fillRect(7, y, 10, 5);
      g.beginPath();
      g.arc(12, y + 2.5, 1.4, 0, TAU);
      g.fillStyle = '#26343f';
      g.fill();
      g.fillStyle = '#f2c14a';
    }
    return finish(m, 12, 0);
  }

  // ------------------------------------------------------------ 毒針・縁の光

  function buildSting() {
    var m = mk(26, 54);
    var g = m.g;
    g.beginPath();
    g.moveTo(13, 52);
    g.lineTo(21, 15);
    g.quadraticCurveTo(21, 3, 13, 2);
    g.quadraticCurveTo(5, 3, 5, 15);
    g.closePath();
    g.fillStyle = linear(g, 4, 0, 22, 0, [0, '#5a1590', 0.45, '#e8b0ff', 1, '#4a1078']);
    g.fill();
    g.lineWidth = 1.6;
    g.strokeStyle = '#2a0848';
    g.stroke();
    g.beginPath();
    g.moveTo(13, 6); g.lineTo(13, 40);
    g.lineWidth = 1.4;
    g.strokeStyle = 'rgba(255,255,255,0.7)';
    g.stroke();
    g.fillStyle = '#c070ff';
    g.beginPath(); g.arc(13, 10, 3, 0, TAU); g.fill();
    return finish(m, 13, 26);
  }

  // 画面の縁だけが光る絵（中央は透明）。180x320 を 2 倍に引き伸ばして使う（ぼけた光で良い）
  function buildEdgeGlow(rgb) {
    var m = mk(180, 320);
    var g = m.g;
    var w = 34;
    var c0 = 'rgba(' + rgb + ',0.95)';
    var c1 = 'rgba(' + rgb + ',0)';
    g.fillStyle = linear(g, 0, 0, w, 0, [0, c0, 1, c1]); g.fillRect(0, 0, w, 320);
    g.fillStyle = linear(g, 180, 0, 180 - w, 0, [0, c0, 1, c1]); g.fillRect(180 - w, 0, w, 320);
    g.fillStyle = linear(g, 0, 0, 0, w, [0, c0, 1, c1]); g.fillRect(0, 0, 180, w);
    g.fillStyle = linear(g, 0, 320, 0, 320 - w, [0, c0, 1, c1]); g.fillRect(0, 320 - w, 180, w);
    return finish(m);
  }

  // ------------------------------------------------------------ 初期化

  function init() {
    try {
      var dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
      SS = Math.min(3, Math.max(2, Math.ceil(dpr)));
      S.bee = buildBeeFrames(PAL_BEE);
      S.beeGold = buildBeeFrames(PAL_BEE_GOLD);
      S.zako = buildEnemyFrames(PAL_ZAKO, 1.15);
      S.elite = buildEnemyFrames(PAL_ELITE, 1.7);
      S.giant = buildEnemyFrames(PAL_GIANT, 2.7);
      S.boss = buildBoss();
      S.shadow = buildShadow();
      S.glow = {
        white: buildGlow('rgba(255,255,255,1)', 'rgba(255,255,255,0.5)', 'rgba(255,255,255,0.12)', 'rgba(255,255,255,0)'),
        gold: buildGlow('rgba(255,250,200,1)', 'rgba(255,200,60,0.55)', 'rgba(255,150,0,0.14)', 'rgba(255,140,0,0)'),
        cyan: buildGlow('rgba(240,255,255,1)', 'rgba(90,220,255,0.55)', 'rgba(30,150,255,0.14)', 'rgba(30,140,255,0)'),
        red: buildGlow('rgba(255,230,220,1)', 'rgba(255,70,50,0.55)', 'rgba(200,20,10,0.14)', 'rgba(200,10,0,0)'),
        purple: buildGlow('rgba(250,232,255,1)', 'rgba(190,90,255,0.55)', 'rgba(120,30,200,0.14)', 'rgba(100,20,180,0)')
      };
      S.edgeGold = buildEdgeGlow('255,198,26');
      S.bud = buildBud();
      S.crate = buildCrate();
      S.hedge = buildHedge();
      S.fence = buildFence();
      S.sting = buildSting();
      S.explosion = buildExplosion();
      S.beam = buildBeam();
      S.bullets = {
        normal: buildBullet('normal', false), normalGold: buildBullet('normal', true),
        machinegun: buildBullet('machinegun', false), machinegunGold: buildBullet('machinegun', true),
        bazooka: buildBullet('bazooka', false), bazookaGold: buildBullet('bazooka', true)
      };
      S.icons = {};
      ['normal', 'machinegun', 'bazooka', 'laser'].forEach(function (w) { S.icons[w] = buildIcon(w); });
      ready = true;
    } catch (e) {
      ready = false;
      if (typeof console !== 'undefined') { console.warn('sprites: 事前描画に失敗したので直接描画に切り替えます'); }
    }
  }

  // ------------------------------------------------------------ 描画

  // ------------------------------------------------------------ ガチャのゲートの描画（V-16・V-17）
  // 通過前のパネルは中身を一切描かない（つぼみ・木箱の「？」の絵だけ。3 本とも見た目は完全に同一。v1.2 で中身の一覧札は廃止）

  var TILT_MAX = 0.5;          // 蜂の動きで体を傾ける上限（ラジアン）

  function bounds() { return config.LANE_BOUNDS; }

  function drawDividers(ctx, list, strip) {
    for (var i = 0; i < list.length; i++) {
      var gp = list[i];
      if (gp.resolved) { continue; }
      var bd = bounds();
      for (var b = 0; b < 2; b++) {
        ctx.drawImage(strip.img, bd[b] - strip.cx, gp.y - 2, strip.w, strip.h);
      }
    }
  }

  function drawPanels(ctx, list, sprite, vt, bob) {
    for (var i = 0; i < list.length; i++) {
      var gp = list[i];
      if (gp.resolved) { continue; }
      for (var k = 0; k < 3; k++) {
        var cx = config.LANE_CENTERS[k];
        var dy = Math.sin(vt * 3.2 + gp.id * 1.3 + k * 0.9) * bob;
        ctx.drawImage(sprite.img, cx - sprite.cx, gp.y - sprite.cy + dy, sprite.w, sprite.h);
      }
    }
  }

  function drawPanelsFallback(ctx, list, color) {
    for (var i = 0; i < list.length; i++) {
      if (list[i].resolved) { continue; }
      ctx.fillStyle = color;
      for (var k = 0; k < 3; k++) { ctx.fillRect(config.LANE_CENTERS[k] - PANEL_W / 2, list[i].y - PANEL_H / 2, PANEL_W, PANEL_H); }
    }
  }

  // 花ゲート: 生け垣の仕切り＋つぼみのパネル（中身は描かない）
  function drawGates(ctx, state, vt) {
    var list = state.gates;
    if (list.length === 0) { return; }
    if (!ready || !S.bud) { drawPanelsFallback(ctx, list, '#4c9a3a'); return; }
    drawDividers(ctx, list, S.hedge);
    drawPanels(ctx, list, S.bud, vt, 1.6);
    // 「？」のきらめき（どのレーンも同じ。中身のヒントにはしない）
    var gl = S.glow && S.glow.gold;
    if (gl) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.12 + 0.1 * Math.sin(vt * 4);
      for (var i = 0; i < list.length; i++) {
        if (list[i].resolved) { continue; }
        for (var k = 0; k < 3; k++) { ctx.drawImage(gl.img, config.LANE_CENTERS[k] - 38, list[i].y - 36, 76, 72); }
      }
      ctx.restore();
    }
  }

  // 武器ガチャゲート: 鋼の柵の仕切り＋木箱のパネル（中身は描かない）
  function drawWGates(ctx, state, vt) {
    var list = state.wgates;
    if (list.length === 0) { return; }
    if (!ready || !S.crate) { drawPanelsFallback(ctx, list, '#8aa0b4'); return; }
    drawDividers(ctx, list, S.fence);
    drawPanels(ctx, list, S.crate, vt, 0.8);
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
    return e.bossPhase === 'battle' ? Math.sin(vt * 1.5) * 6 : 0;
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
      var raged = e.kind === 'boss' && e.enraged && set.rage;
      if (raged) {
        // 怒りのボス: 背後に赤い光を脈打たせ、赤い版の絵に切り替える（V-25）
        var rg = S.glow.red;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.4 + 0.2 * Math.sin(vt * 9);
        ctx.drawImage(rg.img, e.x - 170, e.y - 80, 340, 160);
        ctx.restore();
      }
      var spr = (white ? (raged ? set.rageFlash : set.flash) : (raged ? set.rage : set.normal))[frame];
      if (e.kind === 'boss') { blit(ctx, spr, e.x + bossSway(e, vt), e.y); continue; }
      drawRoadEnemy(ctx, e, spr, state, vt);
    }
  }

  function blitRot(ctx, s, x, y, ang) {
    if (!ang) { blit(ctx, s, x, y); return; }
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.drawImage(s.img, -s.cx, -s.cy, s.w, s.h);
    ctx.restore();
  }

  // 蜂の動きの進行方向への傾き（ラジアン。下向きの蜂が進む向きへ頭を振る）。まっすぐ前進の敵は 0
  // 速度は動きの式の数値微分（状態を持たない）。急降下中は e.vx・e.vy をそのまま使う
  function enemyTilt(e, state) {
    var m = e.motion;
    if (!m || m === 'straight') { return 0; }
    var vx = 0;
    var vy = config.SCROLL_SPEED;
    if (m === 'dive') {
      if (e.diveState === 'dive') { vx = e.vx || 0; vy = e.vy || vy; }
      else if (e.diveState === 'warn') { return 0; }
      else { vx = diffOffset(e, state); }
    } else {
      vx = diffOffset(e, state);
    }
    var a = Math.atan2(-vx, vy);
    return a > TILT_MAX ? TILT_MAX : (a < -TILT_MAX ? -TILT_MAX : a);
  }

  function diffOffset(e, state) {
    var tau = state.t - (e.spawnT || 0);
    var h = 0.02;
    var kind = e.kind;
    var motion = e.motion;
    return (formulas.motionOffset(kind, motion, tau + h, e.phase || 0) - formulas.motionOffset(kind, motion, tau - h, e.phase || 0)) / (2 * h);
  }

  // 道中の敵 1 体: 傾き・急降下の予兆（震え＋「！」＋赤い光）・突入中の残像
  function drawRoadEnemy(ctx, e, spr, state, vt) {
    var x = e.x;
    var y = e.y;
    var ang = enemyTilt(e, state);
    if (e.diveState === 'warn') {
      // 震え（描画だけ。ルール上の位置は止まっている）: 振幅 3 px・30 Hz
      x += Math.sin(vt * 2 * Math.PI * 30) * 3;
      var g = S.glow && S.glow.red;
      if (g) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.45 + 0.35 * Math.sin(vt * 30);
        ctx.drawImage(g.img, x - e.radius * 2.2, y - e.radius * 2.2, e.radius * 4.4, e.radius * 4.4);
        ctx.restore();
      }
    } else if (e.diveState === 'dive') {
      // 残像: 来た道に向かって薄い複製を 3 つ
      var sp = Math.sqrt((e.vx || 0) * (e.vx || 0) + (e.vy || 0) * (e.vy || 0)) || 1;
      var ux = (e.vx || 0) / sp;
      var uy = (e.vy || 0) / sp;
      ctx.save();
      for (var k = 3; k >= 1; k--) {
        ctx.globalAlpha = 0.14 * (4 - k);
        blitRot(ctx, spr, x - ux * k * 14, y - uy * k * 14, ang);
      }
      ctx.restore();
    }
    blitRot(ctx, spr, x, y, ang);
    if (e.diveState === 'warn') {
      var bob = Math.sin(vt * 24) * 2;
      var ty = y - e.radius - 16 + bob;
      ctx.save();
      ctx.font = '900 ' + Math.round(20 + Math.min(10, e.radius * 0.3)) + 'px ' + FONT;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(70,0,0,0.92)';
      ctx.strokeText('！', e.x, ty);
      ctx.fillStyle = (Math.floor(vt * 16) % 2) ? '#fff0b0' : '#ff5a3a';
      ctx.fillText('！', e.x, ty);
      ctx.restore();
    }
  }

  // ------------------------------------------------------------ 針ミサイル（むずかしいのみ。配列は常に空でも安全）

  // 予告線: 撃ち手の位置から狙い（群れの位置）へ向かう赤い点滅の線。撃ち手がいなければ描かない
  function drawMissileWarns(ctx, state, vt) {
    var list = state.missileWarns;
    if (!list || list.length === 0) { return; }
    for (var i = 0; i < list.length; i++) {
      var w = list[i];
      var sh = null;
      for (var j = 0; j < state.enemies.length; j++) { if (state.enemies[j].id === w.shooterId) { sh = state.enemies[j]; break; } }
      if (!sh) { continue; }
      var dur = w.fireAt - w.warnFrom;
      var p = dur > 0 ? Math.max(0, Math.min(1, (state.t - w.warnFrom) / dur)) : 1;
      var blink = 0.5 + 0.5 * Math.sin(vt * (12 + 26 * p));
      var x0 = sh.x;
      var y0 = sh.y + sh.radius;
      var x1 = w.x;
      var y1 = (w.y !== undefined) ? w.y : config.SWARM_Y;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.setLineDash([10, 8]);
      ctx.lineDashOffset = -vt * 90;
      ctx.globalAlpha = 0.3 + 0.35 * p + 0.3 * blink;
      ctx.strokeStyle = '#ff2a1a';
      ctx.lineWidth = 2 + 2 * p;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
      ctx.setLineDash([]);
      // 狙いの印（二重の輪）
      ctx.globalAlpha = 0.5 + 0.4 * blink;
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(x1, y1, 9 + 7 * (1 - p), 0, TAU); ctx.stroke();
      ctx.beginPath(); ctx.arc(x1, y1, 3, 0, TAU); ctx.fillStyle = '#ffd0c0'; ctx.fill();
      // 撃ち手の砲口の光
      ctx.globalAlpha = 0.4 + 0.5 * p;
      ctx.fillStyle = '#ff7a50';
      ctx.beginPath(); ctx.arc(x0, y0, 4 + 5 * p, 0, TAU); ctx.fill();
      ctx.restore();
    }
  }

  // ミサイル本体: 赤い針（進行方向に尖る）・白い先端・煙の尾。向きは前コマの位置から現在位置への向き
  function drawMissiles(ctx, state, vt) {
    var list = state.missiles;
    if (!list || list.length === 0) { return; }
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      var dx = (m.vx !== undefined) ? m.vx : (m.x - (m.prevX === undefined ? m.x : m.prevX));
      var dy = (m.vy !== undefined) ? m.vy : (m.y - (m.prevY === undefined ? m.y : m.prevY));
      if (Math.abs(dx) + Math.abs(dy) < 1e-6) { dx = 0; dy = 1; }
      var ang = Math.atan2(dy, dx) - Math.PI / 2;   // 図形は「下向き」を基準に描く
      ctx.save();
      ctx.translate(m.x, m.y);
      ctx.rotate(ang);
      // 煙の尾（後ろ = 図形の上側）
      for (var k = 1; k <= 4; k++) {
        ctx.globalAlpha = 0.34 - k * 0.07;
        ctx.fillStyle = k < 3 ? '#ffb070' : '#c9c2bc';
        ctx.beginPath();
        ctx.arc(Math.sin(vt * 30 + k * 2) * 1.4, -9 - k * 7, 4.5 - k * 0.5 + k * 0.6, 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      // 炎
      ctx.fillStyle = (Math.floor(vt * 24 + i) % 2) ? '#ffe27a' : '#ff8a2a';
      ctx.beginPath(); ctx.moveTo(-3, -9); ctx.lineTo(0, -17 - 3 * Math.sin(vt * 40 + i)); ctx.lineTo(3, -9); ctx.closePath(); ctx.fill();
      // 本体（針）
      ctx.beginPath();
      ctx.moveTo(0, 12); ctx.lineTo(5, -2); ctx.lineTo(4, -10); ctx.lineTo(-4, -10); ctx.lineTo(-5, -2);
      ctx.closePath();
      ctx.fillStyle = '#d6281e';
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = '#3a0808';
      ctx.lineJoin = 'round';
      ctx.stroke();
      // 先端と羽根
      ctx.fillStyle = '#fff0d0';
      ctx.beginPath(); ctx.moveTo(0, 12); ctx.lineTo(2.4, 4); ctx.lineTo(-2.4, 4); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#7a1010';
      ctx.beginPath(); ctx.moveTo(-4, -10); ctx.lineTo(-8, -13); ctx.lineTo(-4, -4); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(4, -10); ctx.lineTo(8, -13); ctx.lineTo(4, -4); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    // 赤い光（点滅）
    var gl = S.glow && S.glow.red;
    if (gl) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.45 + 0.2 * Math.sin(vt * 24);
      for (var q = 0; q < list.length; q++) { ctx.drawImage(gl.img, list[q].x - 20, list[q].y - 20, 40, 40); }
      ctx.restore();
    }
  }

  function drawBullets(ctx, state) {
    var bl = state.bullets;
    var fever = state.feverTime > 0;
    var gold = fever || state.count >= config.FIRE_CAP_COUNT;
    if (!S.bullets) { return; }
    for (var i = 0; i < bl.length; i++) {
      var b = bl[i];
      var s = S.bullets[gold ? b.weapon + 'Gold' : b.weapon];
      if (!s) { continue; }
      // フィーバー中は弾を金色・描画半径 1.5 倍にする（判定は変えない。V-19）
      if (fever) { blitScaled(ctx, s, b.x, b.y, 1.5); } else { blit(ctx, s, b.x, b.y); }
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
    var fever = state.feverTime > 0 && S.beeGold;
    if (fever) {
      // フィーバー中: 群れが金色に輝く（脈打つ光＋金色のミツバチ。V-19）
      var fh = Math.max(R * 3.8, 110);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.5 + 0.18 * Math.sin(vt * 11);
      ctx.drawImage(S.glow.gold.img, cx - fh / 2, cy - fh / 2, fh, fh);
      ctx.restore();
    }
    var beeSet = fever ? S.beeGold : S.bee;
    var size = beeSize(m, R) * (fever ? 1.14 : 1);
    var half = size / 2;
    var spread = R * 0.82;
    for (var i = 0; i < m; i++) {
      var rr = Math.sqrt((i + 0.5) / m);
      var a = i * GOLDEN;
      var x = cx + Math.cos(a) * rr * spread + Math.sin(vt * 5 + i * 1.7) * 1.3;
      var y = cy + Math.sin(a) * rr * spread + Math.cos(vt * 4.3 + i * 2.1) * 1.3;
      var f = (Math.floor(vt * 24 + i * 0.37) % WING_FRAMES + WING_FRAMES) % WING_FRAMES;
      var s = beeSet[f];
      ctx.drawImage(s.img, x - half, y - half, size, size);
    }
  }

  // ------------------------------------------------------------ ボス戦の描画（V-21〜V-23）

  function findBoss(state) {
    for (var i = 0; i < state.enemies.length; i++) { if (state.enemies[i].kind === 'boss') { return state.enemies[i]; } }
    return null;
  }

  // 攻撃の予告（V-22）: 赤い帯。時間が経つほど濃くなり、ボスの足元から下へ「充填」が伸びて、足元に届いた時が発射
  function drawWarns(ctx, state, vt) {
    var warns = state.warns;
    if (!warns || warns.length === 0) { return; }
    var boss = findBoss(state);
    var top = boss ? boss.y + config.BOSS.halfHeight : 195;
    var bottom = config.H;
    var h = bottom - top;
    if (h <= 0) { return; }
    ctx.save();
    for (var i = 0; i < warns.length; i++) {
      var w = warns[i];
      if (!w.announced) { continue; }
      var dur = w.fireAt - w.warnFrom;
      var p = dur > 0 ? Math.max(0, Math.min(1, (state.t - w.warnFrom) / dur)) : 1;
      var blink = 0.5 + 0.5 * Math.sin(vt * (9 + 22 * p));
      if (w.attack === 'summon') {
        // 子分召喚: ボスの下に「召喚」と、出てくる位置の輪
        ctx.globalAlpha = 0.5 + 0.5 * blink;
        ctx.strokeStyle = '#d8a0ff';
        ctx.lineWidth = 3;
        var xs = config.ATTACK.summon.xs;
        for (var q = 0; q < xs.length; q++) {
          ctx.beginPath();
          ctx.arc(xs[q], top + 14, 5 + 9 * p, 0, TAU);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
        ctx.font = '900 20px ' + FONT;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 5;
        ctx.strokeStyle = 'rgba(30,0,50,0.9)';
        ctx.strokeText('召喚', config.W / 2, top + 40);
        ctx.fillStyle = blink > 0.5 ? '#f0d0ff' : '#c080ff';
        ctx.fillText('召喚', config.W / 2, top + 40);
        continue;
      }
      var x0 = w.x0;
      var bw = w.x1 - w.x0;
      ctx.globalAlpha = 0.15 + 0.3 * p;
      ctx.fillStyle = '#ff1e14';
      ctx.fillRect(x0, top, bw, h);
      // 充填: 帯の中を上から下へ、発射の瞬間に足元へ届く（予告時間の残りが見える）
      ctx.globalAlpha = 0.28 + 0.2 * blink;
      ctx.fillStyle = '#ff5a3a';
      ctx.fillRect(x0, top, bw, h * p);
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = '#fff0d0';
      ctx.fillRect(x0, top + h * p - 1.5, bw, 3);
      // 縁
      ctx.globalAlpha = 0.55 + 0.4 * blink;
      ctx.strokeStyle = '#ffd0c0';
      ctx.lineWidth = 2;
      ctx.strokeRect(x0 + 1, top, bw - 2, h);
      // 足元の「！」
      ctx.globalAlpha = 0.7 + 0.3 * blink;
      ctx.font = '900 ' + (bw >= 60 ? 24 : 18) + 'px ' + FONT;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(60,0,0,0.9)';
      ctx.strokeText('！', x0 + bw / 2, bottom - 26);
      ctx.fillStyle = '#ffe0d0';
      ctx.fillText('！', x0 + bw / 2, bottom - 26);
    }
    ctx.restore();
  }

  // 毒針（V-23）: 紫の長細い針と紫の光
  function drawStings(ctx, state, vt) {
    var list = state.stings;
    if (!list || list.length === 0 || !ready || !S.sting) { return; }
    var i;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.55 + 0.15 * Math.sin(vt * 20);
    for (i = 0; i < list.length; i++) { ctx.drawImage(S.glow.purple.img, list[i].x - 24, list[i].y - 30, 48, 60); }
    ctx.restore();
    for (i = 0; i < list.length; i++) { blit(ctx, S.sting, list[i].x, list[i].y); }
  }

  // 弱点（V-21）: ボスの下側に光る核（半幅は当たり判定と同じ）と、その真下の狙い目の帯
  function drawBossWeak(ctx, state, vt) {
    var weak = formulas.bossWeak(state);
    if (!weak) { return; }
    var boss = findBoss(state);
    if (!boss || boss.y < -30) { return; }
    var bottom = boss.y + config.BOSS.halfHeight;
    var cy = bottom - 8;
    var pulse = 0.78 + 0.22 * Math.sin(vt * 8);
    var hw = weak.halfWidth;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // 狙い目の帯（弱点の x の真下。弾がここを通ると当たりが 2 倍）
    ctx.globalAlpha = 0.07 + 0.03 * Math.sin(vt * 6);
    ctx.fillStyle = '#ffe27a';
    ctx.fillRect(weak.x - hw, bottom, hw * 2, config.H - bottom);
    var gl = S.glow && S.glow.gold;
    if (gl) {
      var d = hw * 3.4 * pulse;
      ctx.globalAlpha = 0.95;
      ctx.drawImage(gl.img, weak.x - d / 2, cy - d / 2, d, d);
    }
    var wh = S.glow && S.glow.white;
    if (wh) {
      var d2 = hw * 1.5 * pulse;
      ctx.globalAlpha = 0.9;
      ctx.drawImage(wh.img, weak.x - d2 / 2, cy - d2 / 2, d2, d2);
    }
    ctx.restore();
    // 照準の輪（常に見やすいよう通常合成）
    ctx.save();
    ctx.globalAlpha = 0.95;
    ctx.strokeStyle = '#fff3a0';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(weak.x, cy, hw * (0.8 + 0.12 * Math.sin(vt * 8)), 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = '#ff7a1a';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(weak.x - hw - 5, cy); ctx.lineTo(weak.x - hw * 0.45, cy);
    ctx.moveTo(weak.x + hw * 0.45, cy); ctx.lineTo(weak.x + hw + 5, cy);
    ctx.moveTo(weak.x, cy - hw - 5); ctx.lineTo(weak.x, cy - hw * 0.45);
    ctx.stroke();
    ctx.restore();
  }

  function icon(weapon) { return (S.icons && S.icons[weapon]) || null; }

  var api = {
    init: init, blit: blit, blitScaled: blitScaled,
    drawGates: drawGates, drawWGates: drawWGates, bossSway: bossSway,
    drawMissileWarns: drawMissileWarns, drawMissiles: drawMissiles, enemyTilt: enemyTilt,
    drawWarns: drawWarns, drawStings: drawStings, drawBossWeak: drawBossWeak, drawEnemies: drawEnemies,
    drawBullets: drawBullets, drawSwarm: drawSwarm, gateLabel: gateLabel,
    icon: icon, weaponName: weaponName,
    glow: function (name) { return S.glow && S.glow[name]; },
    edgeGold: function () { return S.edgeGold; },
    explosionSprite: function () { return S.explosion; },
    beam: function () { return S.beam; },
    isReady: function () { return ready; },
    WING_FRAMES: WING_FRAMES,
    FONT: FONT
  };
  if (IS_NODE) { module.exports = api; } else { BB.sprites = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
