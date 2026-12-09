/* js/render/background.js — BB.background（V-01: 視差 3 層以上。タイルを 1 回だけ焼き、2 回の drawImage でスクロール） */
(function (root) {
  'use strict';
  var IS_NODE = typeof module === 'object' && module !== null && typeof module.exports === 'object';
  var BB = IS_NODE ? null : (root.BB = root.BB || {});
  function dep(name, path) { return IS_NODE ? require(path) : BB[name]; }

  var config = dep('config', '../rules/config.js');

  var TAU = Math.PI * 2;
  var W = config.W;
  var H = config.H;
  var BS = 1.5;                 // 地面・花畑タイルの焼き込み倍率（実描画倍率に合わせる。init / リサイズで更新）
  var BS_MIN = 1;
  var BS_MAX = 2;               // メモリ上限: 360x640x2^2x4B ≒ 3.7MB/枚 × 6 枚
  var rebakeTimer = null;
  var ROAD_L = config.ROAD_LEFT;
  var ROAD_R = config.ROAD_RIGHT;

  // 視差の速さ（地面 = 1.0 × スクロール速度）
  var SPEED_GROUND = 1.0;
  var SPEED_FLOWERS = 0.6;
  var SPEED_FRONT = 1.4;

  var THEME_INDEX = { rapeseed: 0, sunflower: 1, lavender: 2 };
  var THEMES = [
    // 菜の花畑
    { grassA: '#8fd05a', grassB: '#6db33f', tuft: '#4f9a2c', road: '#ddbf8e', roadEdge: '#a4783c', pebble: '#b58f58',
      flowers: ['#ffe14a', '#fff08a', '#ffd000'], center: '#e0a000', leaf: '#3f8f2c', big: false, haze: 'rgba(255,240,170,0.10)' },
    // ひまわり畑
    { grassA: '#a0c850', grassB: '#7fa83a', tuft: '#5c8a2a', road: '#cfa064', roadEdge: '#8a5a24', pebble: '#a07840',
      flowers: ['#ffb400', '#ffcc22', '#ff9a00'], center: '#5a3410', leaf: '#3a7a22', big: true, haze: 'rgba(255,190,80,0.10)' },
    // ラベンダー畑（夕方）
    { grassA: '#86b46c', grassB: '#689a58', tuft: '#4a7e44', road: '#d2b49a', roadEdge: '#8a6a58', pebble: '#a88a74',
      flowers: ['#b79aef', '#9a7ad8', '#d2b8ff'], center: '#6a4a9a', leaf: '#3a6e48', big: false, haze: 'rgba(200,150,230,0.14)' }
  ];

  var tiles = [];   // テーマごとの { ground, flowers }
  var front = null;
  var vignette = null;
  var ready = false;

  function rng(seed) {
    var s = seed >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      var t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function mkTile(w, h, scale) {
    var c = document.createElement('canvas');
    c.width = Math.ceil(w * scale);
    c.height = Math.ceil(h * scale);
    var g = c.getContext('2d');
    g.scale(scale, scale);
    return { c: c, g: g };
  }

  // 縦にループするタイルなので、端をまたぐ図形は上下にずらして 3 回描く
  function wrap3(fn, y, r) {
    fn(y);
    if (y < r) { fn(y + H); }
    if (y > H - r) { fn(y - H); }
  }

  function flower(g, x, y, r, petal, center, nPetals) {
    g.fillStyle = petal;
    for (var i = 0; i < nPetals; i++) {
      var a = TAU / nPetals * i;
      g.beginPath();
      g.ellipse(x + Math.cos(a) * r * 0.62, y + Math.sin(a) * r * 0.62, r * 0.46, r * 0.3, a, 0, TAU);
      g.fill();
    }
    g.fillStyle = center;
    g.beginPath();
    g.arc(x, y, r * 0.38, 0, TAU);
    g.fill();
  }

  function buildGround(t, seed) {
    var r = rng(seed);
    var tile = mkTile(W, H, BS);
    var g = tile.g;
    var i;
    // 草地
    var gr = g.createLinearGradient(0, 0, W, 0);
    gr.addColorStop(0, t.grassB);
    gr.addColorStop(0.5, t.grassA);
    gr.addColorStop(1, t.grassB);
    g.fillStyle = gr;
    g.fillRect(0, 0, W, H);
    for (i = 0; i < 150; i++) {
      var tx = r() * W;
      var ty = r() * H;
      var tc = r() < 0.5 ? t.tuft : t.grassA;
      wrap3(function (yy) {
        g.fillStyle = tc;
        g.globalAlpha = 0.5;
        g.beginPath();
        g.ellipse(tx, yy, 3 + r() * 3, 1.4 + r(), 0, 0, TAU);
        g.fill();
        g.globalAlpha = 1;
      }, ty, 8);
    }
    // 道
    g.fillStyle = t.road;
    g.fillRect(ROAD_L, 0, ROAD_R - ROAD_L, H);
    // 道のほんのり明暗
    var rg = g.createLinearGradient(ROAD_L, 0, ROAD_R, 0);
    rg.addColorStop(0, 'rgba(90,50,10,0.18)');
    rg.addColorStop(0.2, 'rgba(255,255,255,0.0)');
    rg.addColorStop(0.8, 'rgba(255,255,255,0.0)');
    rg.addColorStop(1, 'rgba(90,50,10,0.18)');
    g.fillStyle = rg;
    g.fillRect(ROAD_L, 0, ROAD_R - ROAD_L, H);
    // はちみつ色の六角タイル模様（縦にぴったりループする半径）
    var rows = 20;
    var hr = H / (1.5 * rows);
    var hw = Math.sqrt(3) * hr;
    g.lineWidth = 1.2;
    for (var j = 0; j <= rows; j++) {
      var cy = j * 1.5 * hr;
      var off = (j % 2) * hw / 2;
      for (var cx = ROAD_L - hw + off; cx < ROAD_R + hw; cx += hw) {
        if (cx < ROAD_L + hw * 0.4 || cx > ROAD_R - hw * 0.4) { continue; }
        g.beginPath();
        for (var k = 0; k < 6; k++) {
          var a = Math.PI / 3 * k + Math.PI / 6;
          var px = cx + Math.cos(a) * hr * 0.94;
          var py = cy + Math.sin(a) * hr * 0.94;
          if (k === 0) { g.moveTo(px, py); } else { g.lineTo(px, py); }
        }
        g.closePath();
        var v = r();
        if (v < 0.25) { g.fillStyle = 'rgba(255,255,255,0.10)'; g.fill(); }
        else if (v < 0.4) { g.fillStyle = 'rgba(120,70,10,0.08)'; g.fill(); }
        g.strokeStyle = 'rgba(120,76,20,0.16)';
        g.stroke();
      }
    }
    // 小石
    for (i = 0; i < 70; i++) {
      var sx = ROAD_L + 8 + r() * (ROAD_R - ROAD_L - 16);
      var sy = r() * H;
      wrap3(function (yy) {
        g.fillStyle = t.pebble;
        g.globalAlpha = 0.5;
        g.beginPath();
        g.ellipse(sx, yy, 1.5 + r() * 2.2, 1 + r() * 1.3, r() * 3, 0, TAU);
        g.fill();
        g.globalAlpha = 1;
      }, sy, 6);
    }
    // 道の縁（土手）
    var edgeL = g.createLinearGradient(ROAD_L - 8, 0, ROAD_L + 3, 0);
    edgeL.addColorStop(0, 'rgba(60,30,0,0)');
    edgeL.addColorStop(1, 'rgba(60,30,0,0.4)');
    g.fillStyle = edgeL;
    g.fillRect(ROAD_L - 8, 0, 11, H);
    var edgeR = g.createLinearGradient(ROAD_R - 3, 0, ROAD_R + 8, 0);
    edgeR.addColorStop(0, 'rgba(60,30,0,0.4)');
    edgeR.addColorStop(1, 'rgba(60,30,0,0)');
    g.fillStyle = edgeR;
    g.fillRect(ROAD_R - 3, 0, 11, H);
    g.fillStyle = t.roadEdge;
    g.fillRect(ROAD_L - 2, 0, 3, H);
    g.fillRect(ROAD_R - 1, 0, 3, H);
    return tile.c;
  }

  function buildFlowers(t, seed) {
    var r = rng(seed);
    var tile = mkTile(W, H, BS);
    var g = tile.g;
    var side;
    var i;
    for (side = 0; side < 2; side++) {
      // 茂み（葉）
      for (i = 0; i < 46; i++) {
        var lx = side === 0 ? r() * 50 - 4 : W - r() * 50 + 4;
        var ly = r() * H;
        var lr = 5 + r() * 6;
        wrap3(function (yy) {
          g.fillStyle = t.leaf;
          g.globalAlpha = 0.75;
          g.beginPath();
          g.ellipse(lx, yy, lr, lr * 0.7, r() * 3, 0, TAU);
          g.fill();
          g.globalAlpha = 1;
        }, ly, 14);
      }
      // 花
      var n = t.big ? 22 : 56;
      for (i = 0; i < n; i++) {
        var fx = side === 0 ? r() * 44 : W - r() * 44;
        var fy = r() * H;
        var fr = t.big ? 9 + r() * 6 : 4 + r() * 5;
        var pc = t.flowers[Math.floor(r() * t.flowers.length)];
        wrap3(function (yy) {
          // 影を少しずらして立体感を出す
          g.fillStyle = 'rgba(40,20,0,0.22)';
          g.beginPath();
          g.ellipse(fx + 2, yy + 3, fr * 0.9, fr * 0.6, 0, 0, TAU);
          g.fill();
          flower(g, fx, yy, fr, pc, t.center, t.big ? 12 : 6);
        }, fy, 18);
      }
    }
    // 道際の落ち影
    var sl = g.createLinearGradient(0, 0, 50, 0);
    sl.addColorStop(0, 'rgba(0,0,0,0)');
    sl.addColorStop(1, 'rgba(40,20,0,0.18)');
    g.fillStyle = sl;
    g.fillRect(0, 0, 50, H);
    var sr = g.createLinearGradient(W - 50, 0, W, 0);
    sr.addColorStop(0, 'rgba(40,20,0,0.18)');
    sr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = sr;
    g.fillRect(W - 50, 0, 50, H);
    return tile.c;
  }

  function buildFront(seed) {
    var r = rng(seed);
    var tile = mkTile(W, H, 1);
    var g = tile.g;
    var i;
    // 雲（半透明）
    for (i = 0; i < 7; i++) {
      var cx = r() * W;
      var cy = r() * H;
      var cr = 26 + r() * 30;
      wrap3(function (yy) {
        for (var k = 0; k < 5; k++) {
          var gx = cx + (k - 2) * cr * 0.55;
          var gy = yy + Math.sin(k * 1.7) * cr * 0.22;
          var rg = g.createRadialGradient(gx, gy, 0, gx, gy, cr * 0.8);
          rg.addColorStop(0, 'rgba(255,255,255,0.20)');
          rg.addColorStop(1, 'rgba(255,255,255,0)');
          g.fillStyle = rg;
          g.beginPath();
          g.arc(gx, gy, cr * 0.8, 0, TAU);
          g.fill();
        }
      }, cy, cr * 1.8);
    }
    // 光の粒（花粉）
    for (i = 0; i < 46; i++) {
      var px = r() * W;
      var py = r() * H;
      var pr = 1 + r() * 2.2;
      wrap3(function (yy) {
        var pg = g.createRadialGradient(px, yy, 0, px, yy, pr * 2.6);
        pg.addColorStop(0, 'rgba(255,250,200,0.85)');
        pg.addColorStop(1, 'rgba(255,230,120,0)');
        g.fillStyle = pg;
        g.beginPath();
        g.arc(px, yy, pr * 2.6, 0, TAU);
        g.fill();
      }, py, 8);
    }
    return tile.c;
  }

  function buildVignette() {
    var tile = mkTile(W, H, 1);
    var g = tile.g;
    var rg = g.createRadialGradient(W / 2, H / 2, H * 0.28, W / 2, H / 2, H * 0.74);
    rg.addColorStop(0, 'rgba(30,14,0,0)');
    rg.addColorStop(1, 'rgba(30,14,0,0.38)');
    g.fillStyle = rg;
    g.fillRect(0, 0, W, H);
    return tile.c;
  }

  // 実際の描画倍率（CSS サイズ ÷ 論理サイズ × min(DPR, P-57)）。0.25 刻みに丸めて無駄な作り直しを避ける
  function targetScale() {
    var cv = (typeof window !== 'undefined' && window.BB && window.BB.canvas) || (IS_NODE ? safeRequireCanvas() : null);
    var k = cv && cv.bakeScale ? cv.bakeScale() : 1.5;
    if (!(k > 0)) { k = 1.5; }
    return Math.min(BS_MAX, Math.max(BS_MIN, Math.ceil(k * 4) / 4));
  }
  function safeRequireCanvas() { try { return require('./canvas.js'); } catch (e) { return null; } }

  function bakeAll() {
    var nt = [];
    for (var i = 0; i < THEMES.length; i++) {
      nt.push({ ground: buildGround(THEMES[i], 101 + i * 17), flowers: buildFlowers(THEMES[i], 733 + i * 31) });
    }
    tiles = nt;   // 全部焼けてから差し替える（失敗しても古いタイルで描き続ける）
  }

  function init() {
    try {
      BS = targetScale();
      bakeAll();
      front = buildFront(4242);
      vignette = buildVignette();
      ready = true;
    } catch (e) {
      ready = false;
      if (typeof console !== 'undefined') { console.warn('background: 事前描画に失敗したので単色で描きます'); }
    }
  }

  // リサイズ後に倍率が変わったときだけ、落ち着いてから 1 回焼き直す（プレイ中の毎コマ生成はしない）
  function onResize() {
    if (!ready) { return; }
    if (rebakeTimer !== null) { clearTimeout(rebakeTimer); }
    rebakeTimer = setTimeout(function () {
      rebakeTimer = null;
      var k = targetScale();
      if (k === BS) { return; }
      var old = BS;
      try { BS = k; bakeAll(); } catch (e) { BS = old; }
    }, 300);
  }

  function themeOf(state) {
    var key = state.stage && state.stage.theme;
    if (key !== undefined && THEME_INDEX[key] !== undefined) { return THEME_INDEX[key]; }
    return (state.stageIndex || 0) % THEMES.length;
  }

  function scrollTile(ctx, img, offset) {
    var y = offset % H;
    if (y < 0) { y += H; }
    ctx.drawImage(img, 0, y - H, W, H + 1);
    ctx.drawImage(img, 0, y, W, H);
  }

  // 地面（1.0×）と花畑（0.6×）。scroll = 地面が進んだ距離(px)
  function drawBack(ctx, scroll, state) {
    if (!ready) {
      ctx.fillStyle = '#6db33f';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#ddbf8e';
      ctx.fillRect(ROAD_L, 0, ROAD_R - ROAD_L, H);
      return;
    }
    var t = tiles[themeOf(state)];
    scrollTile(ctx, t.ground, scroll * SPEED_GROUND);
    scrollTile(ctx, t.flowers, scroll * SPEED_FLOWERS);
  }

  // 最前面（1.4×、半透明の雲と光の粒）とふちの暗がり
  function drawFront(ctx, scroll, state) {
    if (!ready) { return; }
    scrollTile(ctx, front, scroll * SPEED_FRONT);
    ctx.drawImage(vignette, 0, 0, W, H);
    var haze = THEMES[themeOf(state)].haze;
    ctx.fillStyle = haze;
    ctx.fillRect(0, 0, W, H);
  }

  var api = {
    init: init, onResize: onResize, drawBack: drawBack, drawFront: drawFront,
    SPEEDS: { ground: SPEED_GROUND, flowers: SPEED_FLOWERS, front: SPEED_FRONT }
  };
  if (IS_NODE) { module.exports = api; } else { BB.background = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
