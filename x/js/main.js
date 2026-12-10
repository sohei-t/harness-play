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
  var selectedDiff = config.DEFAULT_DIFFICULTY;   // タイトルで選んでいる難易度（保存する。初回は「ふつう」）

  var GROUND_COLOR = '#79bd48';
  var ROULETTE = 0.3;                   // P-49: ルーレットが止まってから結果の数字を出す
  var lastKillMult = 1;                 // コンボ倍率の段階が上がった瞬間の音（S-14）用
  var ATTACK_NAMES = { aim: 'ねらい撃ち！', wall: '針のかべ！', sweep: 'なぎ払い！', summon: '子分召喚！' };

  // 種つき乱数の種（ガチャの並び・ボス攻撃の乱数に使う）。ルール側は乱数を作らないので、種を作るのは描画側のここだけ。
  // 「スタート」「次へ」「もう一度」のたびに新しい種を flow に渡す（SPEC §6.24）。
  function newSeed() { return (Math.random() * 4294967296) >>> 0; }

  // ------------------------------------------------------------ 音の状態同期（ARCHITECTURE §5.1）

  function syncAudio(hidden) {
    audio.setLaser(formulas.shouldLaserSound(state, ui.muted, audio.isRunning(), !!hidden));
  }

  // 画面状態が変わったあとの共通処理
  function afterScreenChange() {
    loop.resetTiming();
    ui.setDifficulty(selectedDiff);
    ui.setSavedStars(store ? store.loadStars(selectedDiff) : [0, 0, 0]);
    ui.show(state);
    syncAudio(document.hidden);
  }

  // ------------------------------------------------------------ ボタン・キー

  // タイトルで難易度を選ぶ: 保存し、その難易度のハイスコアと ★ にすぐ切り替える
  function selectDifficulty(id) {
    if (state.screen !== 'title') { return; }   // [v1.2 L1] タイトル以外では難易度を変えない（プレイ中に届いても無視）
    if (!config.DIFFICULTIES[id]) { return; }
    selectedDiff = id;
    if (store) { store.saveDifficulty(id); }
    state.best = store ? store.loadBest(id) : 0;
    afterScreenChange();
  }

  function handleAction(name) {
    if (typeof name === 'string' && name.indexOf('diff:') === 0) { selectDifficulty(name.slice(5)); return; }
    switch (name) {
      case 'start':
        audio.cancelScheduled();   // 前の画面で予約した音（★の音・新記録の音など）を持ち越さない
        state.best = store ? store.loadBest(selectedDiff) : state.best;
        state = flow.startGame(state, newSeed(), selectedDiff);
        fx.clear();
        hud.reset(state);
        lastKillMult = 1;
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
        audio.cancelScheduled();   // 前の画面で予約した音（★の音・新記録の音など）を持ち越さない
        state = flow.nextStage(state, newSeed());
        fx.clear();
        hud.reset(state);
        if (state.screen === 'allClear') {
          store.saveBest(state.difficulty, state.best);
          audio.allClear();   // ステージ 3 のクリア音（stageClear イベントの audio.clear）とは別の音型
        }
        break;
      case 'retry':
        audio.cancelScheduled();   // 前の画面で予約した音（★の音・新記録の音など）を持ち越さない
        state = flow.retry(state, newSeed());
        fx.clear();
        hud.reset(state);
        break;
      case 'title':
        audio.cancelScheduled();   // 前の画面で予約した音（★の音・新記録の音など）を持ち越さない
        state = flow.toTitle(state);
        // 別タブで更新された最高記録もタイトルに反映する（G2 F-03）
        state.best = store.loadBest(selectedDiff);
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
          // クリティカル（V-24・S-18）: 跳ねる数字は 0.15 秒に 1 回まで、音も 0.1 秒に 1 回まで
          if (ev.crit && fx.crit(ev.x, ev.y, ev.fever)) { audio.crit(); }
          break;
        case 'blast':
          fx.explosion(ev.x, ev.y, ev.radius);
          fx.shakeBlast();
          break;
        case 'kill':
          fx.kill(ev);
          audio.kill(ev.kind, ev.combo);
          if (ev.mult > lastKillMult) { audio.comboUp(ev.mult); }
          lastKillMult = ev.mult || 1;
          break;
        case 'gate':
          // 結果の数字はルーレットが止まってから跳ねる（P-49）。ルール上の数は通過した瞬間に変わっている
          if (ev.tier === 'jackpot' || ev.op === 'x2') { fx.popup(ev.x, ev.y - 10, sprites.gateLabel(ev), '#ffe14a', 34, ROULETTE); }
          else if (ev.after >= ev.before) { fx.popup(ev.x, ev.y - 10, sprites.gateLabel(ev), '#b8ff7a', 28, ROULETTE); }
          else { fx.popup(ev.x, ev.y - 10, sprites.gateLabel(ev), '#ff8a7a', 28, ROULETTE); }
          fx.revealGate(ev);       // 3 レーン全部を公開。大当たり・ハズレの演出もこの中でルーレット後に出る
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
        case 'wgate':
          // 武器ガチャ: 3 レーン全部を公開 → 引いた武器名（同じ武器なら「おなじ武器！ +15」）
          fx.revealWGate(ev);
          audio.wgate(ev);
          if (!ev.same) {
            hud.pulseWeapon();
          } else {
            fx.popup(s.swarm.x, config.SWARM_Y - formulas.swarmRadius(ev.after) - 40, '+' + ev.bonus, '#b8ff7a', 26, ROULETTE);
            fx.gainBurst(s.swarm.x, config.SWARM_Y, ev.bonus);
          }
          fx.popup(ev.x, ev.y - 30, sprites.weaponName(ev.weapon), ev.same ? '#b8ff7a' : '#ffffff', 20, ROULETTE);
          break;
        case 'enemyDive':
          // 予兆（止まって震える）の合図。突入の瞬間は軽い火花だけ
          if (ev.phase === 'warn') { audio.diveWarn(); }
          else { fx.diveGo(ev.x, ev.y); }
          break;
        case 'missileWarn':
          audio.missileWarn();
          break;
        case 'missileFire':
          fx.muzzleMissile(ev.x, ev.y);
          audio.missileFire();
          break;
        case 'missileDown':
          fx.missileDown(ev);
          audio.missileDown(ev.combo);
          break;
        case 'missileHit':
          fx.missileHit(s.swarm.x, config.SWARM_Y);
          fx.popup(s.swarm.x, config.SWARM_Y - formulas.swarmRadius(Math.max(1, ev.after)) - 38,
            ev.loss > 0 ? '−' + ev.loss : 'ギリギリ！', '#ff7a5a', 24);
          audio.missileHit();
          break;
        case 'contact':
          fx.contact(s.swarm.x, config.SWARM_Y);
          if (ev.k > 0) { fx.popup(s.swarm.x, config.SWARM_Y - 34, '−' + ev.k, '#ff6a5a', 18); }
          audio.contact();
          break;
        case 'comboBreak':
          lastKillMult = 1;
          if (ev.combo >= 2) {
            fx.popup(config.W - 62, 132, 'コンボ終了 ' + ev.combo, ev.reason === 'sting' ? '#d8a0ff' : (ev.reason === 'missile' ? '#ff8a6a' : '#ffb0a0'), 15);
          }
          break;
        case 'feverStart':
          fx.banner('はちみつフィーバー！', '#ffe14a', 34, 250, 1.4);
          fx.screenFlash('#ffe27a', 0.3, 0.25);
          audio.feverStart();
          break;
        case 'feverEnd':
          fx.popup(config.W / 2, 330, 'フィーバー終了', '#fff3cf', 18);
          audio.feverEnd();
          break;
        case 'bossSpawn':
          hud.showBoss();
          audio.bossWarning();
          break;
        case 'bossBattle':
          hud.bossBattle();
          fx.banner('弱点をねらえ！', '#ffe14a', 26, 338, 1.4);
          break;
        case 'bossAttack':
          fx.banner(ATTACK_NAMES[ev.attack] || '攻撃！', '#ff9a8a', 22, 232, 0.9);
          break;
        case 'bossWarn':
          audio.bossWarn();
          break;
        case 'stingFire':
          audio.stingFire();
          break;
        case 'summon':
          fx.summonBurst(config.ATTACK.summon.xs, ev.y);
          audio.summon();
          break;
        case 'sting':
          fx.stingHit(s.swarm.x, config.SWARM_Y);
          fx.popup(s.swarm.x, config.SWARM_Y - formulas.swarmRadius(Math.max(1, ev.after)) - 38,
            ev.loss > 0 ? '−' + ev.loss : 'ギリギリ！', '#d8a0ff', 24);
          audio.stingHit();
          break;
        case 'bossEnrage':
          fx.screenFlash('#ff2a14', 0.45, 0.2);
          fx.shake(6, 0.4);
          fx.banner('怒り！', '#ff4a3a', 46, 292, 1.3);
          audio.enrage();
          break;
        case 'bossDown':
          fx.shakeBoss();
          break;
        case 'stageClear':
          store.saveBest(s.difficulty, s.best);
          store.saveStars(s.difficulty, ev.stageIndex, ev.stars);
          audio.clear();
          audio.stars(ev.stars, 1.3);   // ★ が 1 つずつ弾むタイミング（css の ★ のアニメーションに合わせる）
          screenChanged = true;
          break;
        case 'gameOver':
          store.saveBest(s.difficulty, s.best);
          ui.setOverInfo(ev);
          audio.gameOver();
          if (ev.newRecord) { audio.newRecord(1.5); }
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
    sprites.drawWarns(ctx, s, vt);          // ボスの攻撃の予告帯（地面）
    sprites.drawMissileWarns(ctx, s, vt);   // ミサイルの予告線（赤い点滅）
    sprites.drawGates(ctx, s, vt);          // 生け垣＋つぼみ（中身は描かない）
    sprites.drawWGates(ctx, s, vt);         // 鋼の柵＋木箱（中身は描かない）
    fx.drawReveals(ctx);                    // 通過後に開いた 3 レーン
    sprites.drawEnemies(ctx, s, vt, fx.flashOf);
    sprites.drawBossWeak(ctx, s, vt);
    sprites.drawBullets(ctx, s);
    sprites.drawStings(ctx, s, vt);
    sprites.drawMissiles(ctx, s, vt);       // 針ミサイル
    fx.drawLaser(ctx, s, vt);
    sprites.drawSwarm(ctx, s, vt);
    fx.drawHurt(ctx, s);
    fx.drawWorldFx(ctx);
    background.drawFront(ctx, scroll, s);
    hud.drawEnemyHp(ctx, s, vt);
    fx.drawPopups(ctx);
    ctx.restore();

    fx.drawFeverEdge(ctx, s, vt);
    fx.drawScreenFlash(ctx);
    hud.draw(ctx, s, vt, dt);
    fx.drawBanners(ctx);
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
    selectedDiff = store.loadDifficulty();
    if (!config.DIFFICULTIES[selectedDiff]) { selectedDiff = config.DEFAULT_DIFFICULTY; }
    state = flow.createInitialState(store.loadBest(selectedDiff));

    canvas.init(document.getElementById('game'), document.getElementById('frame'), document.getElementById('stage'));
    sprites.init();
    background.init();
    canvas.onResize(background.onResize);
    fx.init();
    hud.reset(state);
    audio.init(function () { syncAudio(document.hidden); });
    ui.init(handleAction);
    ui.setDifficulty(selectedDiff);
    ui.setSavedStars(store.loadStars(selectedDiff));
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
