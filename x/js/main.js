/* js/main.js — 配線（起動・ボタン → flow・イベント → 演出と音・最高記録の保存・描画の順序） */
(function (root) {
  'use strict';
  var IS_NODE = typeof module === 'object' && module !== null && typeof module.exports === 'object';
  var BB = IS_NODE ? null : (root.BB = root.BB || {});
  function dep(name, path) { return IS_NODE ? require(path) : BB[name]; }

  var config = dep('config', './rules/config.js');
  var formulas = dep('formulas', './rules/formulas.js');
  var flow = dep('flow', './rules/flow.js');
  var storage = dep('storage', './engine/storage.js');
  var input = dep('input', './engine/input.js');
  var audio = dep('audio', './engine/audio.js');
  var loop = dep('loop', './engine/loop.js');
  var canvas = dep('canvas', './render/canvas.js');
  var background = dep('background', './render/background.js');
  var sprites = dep('sprites', './render/sprites.js');
  var fx = dep('fx', './render/fx.js');
  var hud = dep('hud', './render/hud.js');
  var ui = dep('ui', './ui.js');

  var state = null;
  var store = null;
  var vt = 0;                 // 見た目用の時間（羽ばたき・ゆれ）。一時停止中は止まる
  var warned = false;
  var quality = 1;

  var GROUND_COLOR = '#79bd48';

  // ------------------------------------------------------------ 音の状態同期（ARCHITECTURE §5.1）

  function syncAudio(hidden) {
    audio.setLaser(formulas.shouldLaserSound(state, ui.muted, audio.isRunning(), !!hidden));
  }

  // 画面状態が変わったあとの共通処理
  function afterScreenChange() {
    loop.resetTiming();
    ui.show(state);
    syncAudio(document.hidden);
  }

  // ------------------------------------------------------------ ボタン・キー

  function handleAction(name) {
    switch (name) {
      case 'start':
        state = flow.startGame(state);
        fx.clear();
        hud.reset(state);
        break;
      case 'pause':
        state = flow.pause(state);
        break;
      case 'resume':
        state = flow.resume(state);
        break;
      case 'mute':
        ui.setMuted(!ui.muted);
        audio.setMuted(ui.muted);
        syncAudio(document.hidden);
        return;
      case 'next':
        state = flow.nextStage(state);
        fx.clear();
        hud.reset(state);
        if (state.screen === 'allClear') {
          store.saveBest(state.best);
          audio.allClear();   // ステージ 3 のクリア音（stageClear イベントの audio.clear）とは別の音型
        }
        break;
      case 'retry':
        state = flow.retry(state);
        fx.clear();
        hud.reset(state);
        break;
      case 'title':
        state = flow.toTitle(state);
        // 別タブで更新された最高記録もタイトルに反映する（G2 F-03）
        state.best = Math.max(state.best, store.loadBest());
        fx.clear();
        break;
      default:
        return;
    }
    afterScreenChange();
  }

  function onTogglePause() {
    var before = state.screen;
    state = flow.togglePause(state);
    if (state.screen !== before) { afterScreenChange(); }
  }

  // ------------------------------------------------------------ ルール側イベント → 演出・音

  function dispatch(events, s) {
    var screenChanged = false;
    for (var i = 0; i < events.length; i++) {
      var ev = events[i];
      switch (ev.type) {
        case 'shot':
          fx.muzzle(ev);
          audio.shot(ev.weapon);
          break;
        case 'hit':
          fx.hit(ev);
          break;
        case 'blast':
          fx.explosion(ev.x, ev.y, ev.radius);
          fx.shakeBlast();
          break;
        case 'kill':
          fx.kill(ev);
          audio.kill(ev.kind);
          break;
        case 'gate':
          if (ev.op === 'x2') { fx.popup(ev.x, ev.y - 10, sprites.gateLabel(ev), '#ffe14a', 34); }
          else if (ev.after >= ev.before) { fx.popup(ev.x, ev.y - 10, sprites.gateLabel(ev), '#b8ff7a', 28); }
          else { fx.popup(ev.x, ev.y - 10, sprites.gateLabel(ev), '#ff8a7a', 28); }
          audio.gate(ev);
          // 列数が増えたら「火力 UP」: 跳ねる数字・光の輪・チャイム。式は変えず見た目と音だけ（Q-08）
          if (ev.after > ev.before) {
            var gx = s.swarm.x;
            var gr = formulas.swarmRadius(ev.after);
            fx.gainBurst(gx, config.SWARM_Y, ev.after - ev.before);
            var l0 = formulas.lanes(ev.before);
            var l1 = formulas.lanes(ev.after);
            if (l1 > l0) {
              fx.popup(gx, config.SWARM_Y - gr - 60, '火力 UP ×' + l1 + ' 列', '#ffd23a', 22);
              fx.powerRing(gx, config.SWARM_Y, gr);
              audio.powerUp();
            }
          }
          break;
        case 'weaponPick':
          hud.pulseWeapon();
          audio.pick();
          fx.popup(ev.x, ev.y - 24, sprites.weaponName(ev.weapon), '#ffffff', 18);
          break;
        case 'contact':
          fx.contact(s.swarm.x, config.SWARM_Y);
          if (ev.k > 0) { fx.popup(s.swarm.x, config.SWARM_Y - 34, '−' + ev.k, '#ff6a5a', 18); }
          audio.contact();
          break;
        case 'bossSpawn':
          hud.showBoss();
          break;
        case 'bossDown':
          fx.shakeBoss();
          break;
        case 'stageClear':
          store.saveBest(s.best);
          audio.clear();
          screenChanged = true;
          break;
        case 'gameOver':
          store.saveBest(s.best);
          audio.gameOver();
          screenChanged = true;
          break;
        default:
          break;
      }
    }
    if (screenChanged) { afterScreenChange(); }
  }

  // ------------------------------------------------------------ 描画

  function renderFrame(s, dt) {
    var ctx = canvas.getCtx();
    var screen = s.screen;
    if (screen !== 'paused') { fx.update(dt); }
    if (screen === 'playing' || screen === 'title') { vt += dt; }
    var scroll = (screen === 'title') ? vt * 40 : s.stepCount * config.STEP * config.SCROLL_SPEED;

    canvas.resetTransform();
    // 画面揺れで端が見えても汚れないよう、先に地面色で塗る
    ctx.fillStyle = GROUND_COLOR;
    ctx.fillRect(0, 0, config.W, config.H);

    ctx.save();
    ctx.translate(fx.shakeX(), fx.shakeY());
    background.drawBack(ctx, scroll, s);
    sprites.drawGates(ctx, s);
    sprites.drawItems(ctx, s, vt);
    sprites.drawEnemies(ctx, s, vt, fx.flashOf);
    sprites.drawBullets(ctx, s);
    fx.drawLaser(ctx, s, vt);
    sprites.drawSwarm(ctx, s, vt);
    fx.drawHurt(ctx, s);
    fx.drawWorldFx(ctx);
    background.drawFront(ctx, scroll, s);
    hud.drawEnemyHp(ctx, s, vt);
    fx.drawPopups(ctx);
    ctx.restore();

    hud.draw(ctx, s, vt, dt);
  }

  function render(s, dt) {
    try {
      renderFrame(s, dt);
      warned = false;
    } catch (e) {
      // 描画に失敗したコマは諦めて次のコマで再試行（rAF は止めない）
      try { canvas.recover(); } catch (e2) { /* 何もしない */ }
      if (!warned) {
        warned = true;
        if (typeof console !== 'undefined') { console.warn('render: ' + (e && e.message)); }
      }
    }
  }

  // 直近 60 コマの平均処理時間が長いとき、粒の上限を半分にする（自動品質調整）
  function onPerf(avgMs) {
    var q = quality;
    if (avgMs > 12) { q = 0.5; } else if (avgMs < 9) { q = 1; }
    if (q !== quality) {
      quality = q;
      fx.setQuality(q);
    }
  }

  // ------------------------------------------------------------ 起動

  function boot() {
    store = storage.createStore(function () { return window.localStorage; });
    state = flow.createInitialState(store.loadBest());

    canvas.init(document.getElementById('game'), document.getElementById('frame'), document.getElementById('stage'));
    sprites.init();
    background.init();
    canvas.onResize(background.onResize);
    fx.init();
    hud.reset(state);
    audio.init(function () { syncAudio(document.hidden); });
    ui.init(handleAction);
    input.init({
      getSwarmX: function () { return state.swarm.x; },
      getCssWidth: canvas.cssWidth,
      isPlaying: function () { return state.screen === 'playing'; },
      onTogglePause: onTogglePause
    });
    ui.show(state);

    loop.start({
      getState: function () { return state; },
      setState: function (s) { state = s; },
      dispatch: dispatch,
      render: render,
      syncAudio: syncAudio,
      syncScreen: function () { ui.show(state); },
      resumeAudio: audio.tryResume,
      onPerf: onPerf
    });
  }

  var api = { boot: boot, syncAudio: syncAudio, getState: function () { return state; } };
  if (IS_NODE) { module.exports = api; } else { BB.main = api; boot(); }
})(typeof globalThis !== 'undefined' ? globalThis : this);
