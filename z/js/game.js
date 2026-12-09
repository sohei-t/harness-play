/* 入力・画面遷移・ループ。ルール側 (BZ) を 1 コマずつ進め、Render と SFX に渡す。 */
(function () {
  'use strict';
  const BZ = window.BZ, Render = window.Render, SFX = window.SFX;
  const $ = id => document.getElementById(id);
  const canvas = $('game'), ctx = canvas.getContext('2d'), frame = $('frame');

  let storage = null;
  try { storage = window.localStorage; } catch (e) { storage = null; }

  let state = 'title'; // title | play | paused | clear | allclear | over
  let run = null, world = null;
  let targetX = BZ.MID;
  const keys = { left: false, right: false };
  let scale = 1;

  // ---- 画面サイズ（高精細対応） ----
  function resize() {
    const r = frame.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = Math.round(r.width * dpr);
    canvas.height = Math.round(r.height * dpr);
    if (r.width <= 0 || r.height <= 0) return;
    scale = r.width / BZ.W;
    ctx.setTransform(canvas.width / BZ.W, 0, 0, canvas.height / BZ.H, 0, 0);
  }
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, 200));
  resize();

  // ---- 画面遷移 ----
  const screens = { title: $('scrTitle'), paused: $('scrPause'), clear: $('scrClear'), allclear: $('scrAll'), over: $('scrOver') };
  function show(name) {
    state = name;
    for (const k in screens) screens[k].hidden = k !== name;
    $('hud').hidden = !(name === 'play' || name === 'paused');
    if (name !== 'play') SFX.setLaser(false);
    if (name === 'title') $('bestScore').textContent = BZ.loadBest(storage);
  }

  function startStage(r) {
    run = r;
    world = BZ.createWorld(run);
    targetX = world.x;
    drag = null;
    Render.reset();
    show('play');
  }

  function finish(kind) {
    BZ.saveBest(storage, world.score);
    const best = BZ.loadBest(storage);
    if (kind === 'over') {
      $('overInfo').textContent = `ステージ ${world.stageIndex + 1}　スコア ${world.score}\n最高記録 ${best}\n「もう一度」でステージ開始時の ${run.startCount} 匹・${BZ.WEAPONS[run.startWeapon].name}から`;
      setTimeout(() => show('over'), 900);
    } else if (world.stageIndex >= BZ.STAGES.length - 1) {
      $('allInfo').textContent = `残った仲間 ${world.count} 匹\nスコア ${world.score}\n最高記録 ${best}`;
      setTimeout(() => show('allclear'), 1200);
    } else {
      $('clearTitle').textContent = `ステージ ${world.stageIndex + 1} クリア！`;
      $('clearInfo').textContent = `残った仲間 ${world.count} 匹（ボーナス +${BZ.clearBonus(world.count)}）\n武器 ${BZ.WEAPONS[world.weapon].name}\nスコア ${world.score}`;
      setTimeout(() => show('clear'), 1200);
    }
    state = 'ending';
    $('hud').hidden = true;
    SFX.setLaser(false);
  }

  function pause() { if (state === 'play') { drag = null; show('paused'); } }
  function resume() { if (state === 'paused') { show('play'); last = performance.now(); } }

  // ---- ボタン ----
  const on = (id, fn) => $(id).addEventListener('click', e => { e.stopPropagation(); SFX.unlock(); e.currentTarget.blur(); fn(); });
  on('btnStart', () => startStage(BZ.createRun()));
  on('btnPause', () => (state === 'play' ? pause() : resume()));
  on('btnResume', resume);
  on('btnRetryP', () => startStage(BZ.restartStage(run)));
  on('btnTitleP', () => show('title'));
  on('btnNext', () => startStage(BZ.nextRun(world)));
  on('btnRetry', () => startStage(BZ.restartStage(run)));
  on('btnTitleO', () => show('title'));
  on('btnAgainAll', () => show('title'));
  on('btnMute', () => {
    SFX.setMuted(!SFX.muted);
    $('btnMute').textContent = SFX.muted ? '🔇' : '🔊';
    $('btnMute').setAttribute('aria-label', SFX.muted ? '音を出す' : '音を消す');
  });

  // ---- 入力: 画面のどこをドラッグしても相対的に左右へ動く ----
  let drag = null;
  frame.addEventListener('pointerdown', e => {
    SFX.unlock();
    if (e.target.closest('button')) return;
    if (state !== 'play' || !world) return;
    drag = { id: e.pointerId, px: e.clientX, sx: targetX };
    try { frame.setPointerCapture(e.pointerId); } catch (err) {}
    e.preventDefault();
  });
  frame.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id || state !== 'play') return;
    targetX = drag.sx + (e.clientX - drag.px) / scale * 1.25;
    targetX = Math.max(BZ.ROAD_L, Math.min(BZ.ROAD_R, targetX));
    e.preventDefault();
  });
  const endDrag = e => { if (drag && e.pointerId === drag.id) drag = null; };
  frame.addEventListener('pointerup', endDrag);
  frame.addEventListener('pointercancel', endDrag);
  frame.addEventListener('lostpointercapture', endDrag);
  // iOS Safari のピンチ・ダブルタップ拡大・引っ張り更新を止める
  for (const t of ['touchstart', 'touchmove']) {
    document.addEventListener(t, e => { if (!e.target.closest('button')) e.preventDefault(); }, { passive: false });
  }
  document.addEventListener('gesturestart', e => e.preventDefault());
  document.addEventListener('dblclick', e => e.preventDefault());

  window.addEventListener('keydown', e => {
    SFX.unlock();
    const k = e.key;
    if (k === 'ArrowLeft' || k === 'a' || k === 'A') keys.left = true;
    else if (k === 'ArrowRight' || k === 'd' || k === 'D') keys.right = true;
    else if (k === 'p' || k === 'P') { state === 'play' ? pause() : resume(); }
    else if ((k === 'Enter' || k === ' ') && state === 'title') startStage(BZ.createRun());
    else return;
    e.preventDefault();
  });
  window.addEventListener('keyup', e => {
    const k = e.key;
    if (k === 'ArrowLeft' || k === 'a' || k === 'A') keys.left = false;
    if (k === 'ArrowRight' || k === 'd' || k === 'D') keys.right = false;
  });
  window.addEventListener('blur', () => { keys.left = keys.right = false; });

  // タブが裏に回ったら自動で一時停止
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); else SFX.unlock(); });

  // ---- ループ ----
  let last = performance.now();
  function loop(now) {
    const raw = (now - last) / 1000;
    last = now;
    const dt = Math.min(Math.max(raw, 0), BZ.MAX_DT); // 1 コマ最大 50ms

    if (state === 'play' && world) {
      const dir = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
      if (dir) targetX = Math.max(BZ.ROAD_L, Math.min(BZ.ROAD_R, targetX + dir * 340 * dt));
      const ev = BZ.stepWorld(world, dt, { x: targetX });
      handleEvents(ev);
      SFX.setLaser(world.laserOn && world.status === 'play');
    }
    if (state !== 'paused') Render.update(dt, world);
    Render.draw(ctx, state === 'title' ? null : world);
    requestAnimationFrame(loop);
  }

  function handleEvents(ev) {
    Render.onEvents(ev);
    for (const e of ev) {
      if (e.type === 'shot') SFX.shot(e.weapon);
      else if (e.type === 'hit') SFX.hit(e.weapon);
      else if (e.type === 'kill') SFX.kill(e.kind);
      else if (e.type === 'gate') SFX.gate(e.good);
      else if (e.type === 'item') SFX.item();
      else if (e.type === 'contact') SFX.contact();
      else if (e.type === 'boss') SFX.boss();
      else if (e.type === 'over') { SFX.over(); finish('over'); }
      else if (e.type === 'clear') { SFX.clear(); finish('clear'); }
    }
  }

  show('title');
  requestAnimationFrame(loop);

  // 動作確認用の窓口（ゲームの動作には使わない）
  window.__game = { get world() { return world; }, get state() { return state; }, startStage };
})();
