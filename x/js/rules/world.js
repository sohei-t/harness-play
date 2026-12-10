/* js/rules/world.js — BB.world（1 ステージのシミュレーション。step() は SPEC §9 の手順 1〜9 の順） */
(function (root) {
  'use strict';
  var IS_NODE = typeof module === 'object' && module !== null && typeof module.exports === 'object';
  var BB = IS_NODE ? null : (root.BB = root.BB || {});
  function dep(name, path) { return IS_NODE ? require(path) : BB[name]; }

  var config = dep('config', './config.js');
  var F = dep('formulas', './formulas.js');
  var stages = dep('stages', './stages.js');
  var rng = dep('rng', './rng.js');

  var STEP = config.STEP;
  var EPS = config.EPS;
  var SY = config.SWARM_Y;
  var SCROLL_DY = config.SCROLL_SPEED * STEP;
  var HIT_FLASH = 0.08;
  var DEFAULT_BOSS = { weakPeriod: 6, attackInterval: 2.4, attacks: [] };   // stage.boss が無い合成ステージ用（攻撃なし）

  function bossDef(state) { return state.stage.boss || DEFAULT_BOSS; }

  // ---------------------------------------------------------------- 生成

  function createStageState(snapshot, best, stageDef, seed) {
    var stage = stageDef || stages.STAGES[snapshot.stageIndex];
    var runStars = Array.isArray(snapshot.runStars) && snapshot.runStars.length === 3 ? snapshot.runStars.slice() : [0, 0, 0];
    return {
      screen: 'playing',
      stageIndex: snapshot.stageIndex,
      stage: stage,
      t: 0,
      stepCount: 0,
      count: snapshot.count,
      weapon: snapshot.weapon,
      fireTimer: 0,
      score: snapshot.score,
      best: best || 0,
      swarm: { x: config.ROAD_CENTER, prevX: config.ROAD_CENTER },
      enemies: [],
      gates: [],
      wgates: [],
      bullets: [],
      stings: [],
      warns: [],
      difficulty: F.normalizeDifficulty(snapshot.difficulty),
      missiles: [],
      missileWarns: [],
      rng: rng.normalizeSeed(seed),
      combo: 0,
      comboTimer: 0,
      maxCombo: 0,
      gauge: 0,
      feverTime: 0,
      jackpots: 0,
      runStars: runStars,
      laserOn: false,
      spawnCursor: 0,
      bossKilled: false,
      bossSpawned: false,
      nextId: 1,
      entityId: 1,
      snapshot: {
        stageIndex: snapshot.stageIndex, count: snapshot.count, weapon: snapshot.weapon, score: snapshot.score,
        runStars: runStars.slice(), difficulty: F.normalizeDifficulty(snapshot.difficulty)
      },
      lastStageBonus: 0,
      lastStars: 0
    };
  }

  /** 敵を置く。蜂の動きの新フィールドは既定で「まっすぐ・撃たない」（乱数は引かない）。opts（テスト用）で上書きできる */
  function spawnEnemy(state, kind, x, y, opts) {
    var r = config.ENEMY_KINDS[kind].radius;
    var hp = state.stage.hp[kind];
    var e = {
      id: state.nextId++, kind: kind, x: x, y: y, prevX: x, prevY: y, radius: r, halfHeight: null,
      hp: hp, maxHp: hp, bossPhase: null, phaseTime: 0, hitFlash: 0,
      spawnT: state.t, attackTimer: 0, attackIndex: 0, enraged: false, summoned: false,
      baseX: x, motion: 'straight', phase: 0, diveY: null, diveState: null, diveTimer: 0, vx: 0, vy: 0,
      shooter: false, missileTimer: 0, missilesLeft: 0
    };
    if (opts) {
      if (opts.motion !== undefined) e.motion = opts.motion;
      if (opts.phase !== undefined) e.phase = opts.phase;
      if (opts.shooter !== undefined) e.shooter = !!opts.shooter;
      if (e.motion === 'dive') { e.diveY = F.diveYOf(e.phase); e.diveState = 'cruise'; }
      if (e.shooter) { e.missileTimer = config.MISSILE.firstDelay; e.missilesLeft = kind === 'zako' ? config.MISSILE.zakoShots : -1; }
    }
    state.enemies.push(e);
    return e;
  }

  /** ステージデータ由来の道中の敵に、出現時に動きの型・位相（・ミサイル係）を決める（SPEC §6.24 の 1b。かんたんは何もしない＝乱数を引かない） */
  function assignMotion(state, e) {
    var D = config.DIFFICULTIES[state.difficulty];
    if (!D.motion) return;
    var r = rng.rngInt(state.rng, 100);
    state.rng = r.seed;
    var p = rng.rngNext(state.rng);
    state.rng = p.seed;
    e.motion = F.motionFromRoll(e.kind, r.value);
    e.phase = p.value;
    if (e.motion === 'dive') { e.diveY = F.diveYOf(e.phase); e.diveState = 'cruise'; }
    if (D.missiles) {
      if (e.kind === 'zako') {
        var m = rng.rngInt(state.rng, 100);
        state.rng = m.seed;
        e.shooter = m.value < config.MISSILE.zakoRate;
      } else {
        e.shooter = true;
      }
      if (e.shooter) {
        e.missileTimer = config.MISSILE.firstDelay;
        e.missilesLeft = e.kind === 'zako' ? config.MISSILE.zakoShots : -1;
      }
    }
  }

  function spawnBoss(state) {
    var hp = state.stage.hp.boss;
    var e = {
      id: state.nextId++, kind: 'boss', x: config.ROAD_CENTER, y: config.BOSS.spawnY,
      prevX: config.ROAD_CENTER, prevY: config.BOSS.spawnY, radius: null, halfHeight: config.BOSS.halfHeight,
      hp: hp, maxHp: hp, bossPhase: 'enter', phaseTime: 0, hitFlash: 0,
      spawnT: state.t, attackTimer: 0, attackIndex: 0, enraged: false, summoned: false
    };
    state.enemies.push(e);
    state.bossSpawned = true;
    return e;
  }

  /** 花ゲートの組を置く。lanes は 3 つ（シャッフルしない。添字 = レーン 0 左・1 中・2 右） */
  function spawnGate(state, lanes, y) {
    var g = {
      id: state.entityId++, y: y, prevY: y,
      lanes: lanes.map(function (o) { return { op: o.op, n: o.n }; }), resolved: false
    };
    state.gates.push(g);
    return g;
  }

  /** 武器ガチャゲートの組を置く。lanes は武器 id 3 つ（シャッフルしない） */
  function spawnWGate(state, lanes, y) {
    var w = { id: state.entityId++, y: y, prevY: y, lanes: lanes.slice(), resolved: false };
    state.wgates.push(w);
    return w;
  }

  function spawnSting(state, x, y) {
    var st = { id: state.entityId++, x: x, y: y, prevX: x, prevY: y, radius: config.STING.radius };
    state.stings.push(st);
    return st;
  }

  function swarmRadiusOf(state) { return F.swarmRadius(state.count); }

  // ---------------------------------------------------------------- 内部補助

  function removeFrom(arr, obj) {
    var i = arr.indexOf(obj);
    if (i >= 0) arr.splice(i, 1);
  }

  /** 撃破（弾・爆風・光線・接触で共通）: 敵を消し、コンボ +1・スコア（最大 HP ＋ コンボボーナス）・ゲージ加算・kill（ボスなら bossDown も） */
  function killEnemy(state, e, cause, events) {
    removeFrom(state.enemies, e);
    state.combo += 1;
    state.comboTimer = config.COMBO_WINDOW;
    if (state.combo > state.maxCombo) state.maxCombo = state.combo;
    // ボスの撃破にはコンボボーナスを付けない（倍率 1。最大 7,600 点が一度に入りスコアを支配するため。SPEC §6.25）
    var mult = e.kind === 'boss' ? 1 : F.comboMult(state.combo);
    var bonus = e.kind === 'boss' ? 0 : F.comboBonus(e.maxHp, state.combo);
    var points = F.addScore(e.maxHp + bonus, state.difficulty);
    state.score += points;
    if (!(state.feverTime > 0)) state.gauge = Math.min(config.GAUGE.max, state.gauge + F.gaugeGain(e.kind));
    events.push({
      type: 'kill', enemyId: e.id, kind: e.kind, maxHp: e.maxHp, x: e.x, y: e.y, cause: cause,
      combo: state.combo, mult: mult, bonus: bonus, points: points, gauge: state.gauge, summoned: !!e.summoned
    });
    if (e.kind === 'boss') {
      state.bossKilled = true;
      events.push({ type: 'bossDown', enemyId: e.id, x: e.x, y: e.y });
    }
  }

  /** 弾・爆風・光線のダメージ（hit イベント → 怒り → 撃破）。dmg は fm・cm を掛けた後の値 */
  function damageEnemy(state, e, dmg, cause, crit, events) {
    e.hp -= dmg;
    e.hitFlash = HIT_FLASH;
    events.push({ type: 'hit', enemyId: e.id, damage: dmg, x: e.x, y: e.y, cause: cause, crit: crit, fever: state.feverTime > 0 });
    if (e.hp <= 0) {
      killEnemy(state, e, cause, events);
    } else if (e.kind === 'boss' && !e.enraged && e.hp <= e.maxHp * config.ATTACK.enrageRatio + config.EPS) {
      e.enraged = true;
      events.push({ type: 'bossEnrage', enemyId: e.id });
    }
  }

  function normalizeInput(input) {
    var inp = input || {};
    var tx = (typeof inp.targetX === 'number' && isFinite(inp.targetX)) ? inp.targetX : null;
    var ax = (inp.axis === -1 || inp.axis === 1) ? inp.axis : 0;
    return { targetX: tx, axis: ax };
  }

  // ---------------------------------------------------------------- 手順 3: 移動

  function moveEntities(state, events) {
    var i, e;
    var enemies = state.enemies;
    for (i = enemies.length - 1; i >= 0; i--) {
      e = enemies[i];
      e.prevX = e.x; e.prevY = e.y;
      if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - STEP);
      if (e.kind === 'boss') {
        if (e.bossPhase === 'enter') {
          e.y += SCROLL_DY;
          if (e.y >= config.BOSS.stopY) {
            e.y = config.BOSS.stopY;
            e.bossPhase = 'battle';
            e.phaseTime = 0;
            e.attackTimer = config.ATTACK.firstDelay;
            e.attackIndex = 0;
            events.push({ type: 'bossBattle', enemyId: e.id });
          }
        } else if (e.bossPhase === 'battle') {
          e.phaseTime += STEP;
          if (e.phaseTime >= config.BOSS.battleTime - EPS) { e.bossPhase = 'advance'; e.phaseTime = 0; }
        } else {
          e.phaseTime += STEP;
          e.y += config.BOSS.advanceSpeed * STEP;
        }
      } else {
        moveRoadEnemy(state, e, events);
        if (e.y - e.radius > config.H) enemies.splice(i, 1);
      }
    }
    moveGateList(state.gates);
    moveGateList(state.wgates);
  }

  /** 道中の敵 1 体の移動（SPEC §6.30・§6.31）。straight は v1.1 と同じ式。蜂の動きの横位置は出現からの経過 τ の関数 */
  function moveRoadEnemy(state, e, events) {
    if (e.motion === 'straight') { e.y += SCROLL_DY; return; }
    var lo = config.ROAD_LEFT + e.radius, hi = config.ROAD_RIGHT - e.radius;
    var tau = state.t - e.spawnT;
    var x;
    if (e.motion === 'dive') {
      if (e.diveState === 'cruise') {
        e.y += SCROLL_DY;
        x = e.baseX + F.motionOffset(e.kind, 'dive', tau, e.phase);
        e.x = x < lo ? lo : (x > hi ? hi : x);
        if (e.y >= e.diveY) {
          e.y = e.diveY;
          e.diveState = 'warn';
          e.diveTimer = config.DIVE.warnTime;
          events.push({ type: 'enemyDive', enemyId: e.id, phase: 'warn', x: e.x, y: e.y });
        }
      } else if (e.diveState === 'warn') {
        e.diveTimer -= STEP;
        if (e.diveTimer <= EPS) {
          var dx = state.swarm.x - e.x, dy = SY - e.y;
          var len = Math.sqrt(dx * dx + dy * dy);
          e.vx = dx / len * config.DIVE.speed;
          e.vy = dy / len * config.DIVE.speed;
          e.diveState = 'dive';
          events.push({ type: 'enemyDive', enemyId: e.id, phase: 'go', x: e.x, y: e.y, targetX: state.swarm.x });
        }
      } else {
        x = e.x + e.vx * STEP;
        e.x = x < lo ? lo : (x > hi ? hi : x);
        e.y += e.vy * STEP;
      }
      return;
    }
    e.y += SCROLL_DY;
    x = e.baseX + F.motionOffset(e.kind, e.motion, tau, e.phase);
    e.x = x < lo ? lo : (x > hi ? hi : x);
  }

  function moveGateList(list) {
    for (var i = list.length - 1; i >= 0; i--) {
      var g = list[i];
      g.prevY = g.y;
      g.y += SCROLL_DY;
      if (g.resolved || g.y - config.GATE.height > config.H) list.splice(i, 1);
    }
  }

  // ---------------------------------------------------------------- 手順 3b: ボスの攻撃（SPEC §6.28）

  function findBoss(state) {
    for (var i = 0; i < state.enemies.length; i++) if (state.enemies[i].kind === 'boss') return state.enemies[i];
    return null;
  }

  function columnWarn(state, c, warnFrom, fireAt, attack) {
    var A = config.ATTACK;
    var x0 = config.ROAD_LEFT + A.columnWidth * c;
    var w = {
      id: state.entityId++, attack: attack, x0: x0, x1: x0 + A.columnWidth,
      xs: A.columnStingOffsets.map(function (o) { return x0 + o; }),
      warnFrom: warnFrom, fireAt: fireAt, announced: false
    };
    state.warns.push(w);
    return w;
  }

  /** 攻撃の開始: 予告を作り（wall・sweep は乱数を 1 回引く）、bossAttack を積む（手順 3b ①） */
  function startBossAttack(state, attack, events) {
    var A = config.ATTACK;
    var boss = findBoss(state);
    var ev = { type: 'bossAttack', attack: attack, index: boss ? boss.attackIndex : 0 };
    var t = state.t;
    var r, c, j;
    if (attack === 'aim') {
      var sx = state.swarm.x;
      state.warns.push({
        id: state.entityId++, attack: 'aim', x0: sx - A.aim.halfWidth, x1: sx + A.aim.halfWidth, xs: [sx],
        warnFrom: t, fireAt: t + A.aim.warn, announced: false
      });
    } else if (attack === 'wall') {
      r = rng.rngInt(state.rng, A.columns);
      state.rng = r.seed;
      ev.safeCol = r.value;
      for (c = 0; c < A.columns; c++) if (c !== r.value) columnWarn(state, c, t, t + A.wall.warn, 'wall');
    } else if (attack === 'sweep') {
      r = rng.rngInt(state.rng, 2);
      state.rng = r.seed;
      ev.dir = r.value;
      for (j = 0; j < A.columns; j++) {
        c = r.value === 0 ? j : A.columns - 1 - j;
        columnWarn(state, c, t + A.sweep.gap * j, t + A.sweep.warn + A.sweep.gap * j, 'sweep');
      }
    } else if (attack === 'summon') {
      state.warns.push({
        id: state.entityId++, attack: 'summon', x0: config.ROAD_LEFT, x1: config.ROAD_RIGHT, xs: [],
        warnFrom: t, fireAt: t + A.summon.delay, announced: false
      });
    }
    events.push(ev);
  }

  function processWarns(state, boss, events) {
    var t = state.t;
    for (var i = 0; i < state.warns.length; i++) {
      var w = state.warns[i];
      if (!w.announced && w.warnFrom <= t + EPS) {
        w.announced = true;
        events.push({ type: 'bossWarn', warnId: w.id, attack: w.attack, x0: w.x0, x1: w.x1, xs: w.xs.slice(), fireAt: w.fireAt });
      }
    }
    for (var k = 0; k < state.warns.length;) {
      var f = state.warns[k];
      if (f.announced && f.fireAt <= t + EPS) {
        state.warns.splice(k, 1);
        var by = boss ? boss.y : config.BOSS.stopY;
        if (f.attack === 'summon') {
          var ids = [];
          var sy = by + config.BOSS.halfHeight + config.ENEMY_KINDS.zako.radius;
          for (var m = 0; m < config.ATTACK.summon.xs.length; m++) {
            var z = spawnEnemy(state, 'zako', config.ATTACK.summon.xs[m], sy);
            z.summoned = true;
            ids.push(z.id);
          }
          events.push({ type: 'summon', enemyIds: ids, y: sy });
        } else {
          var sy2 = by + config.BOSS.halfHeight;
          for (var q = 0; q < f.xs.length; q++) spawnSting(state, f.xs[q], sy2);
          events.push({ type: 'stingFire', warnId: f.id, xs: f.xs.slice(), y: sy2 });
        }
      } else {
        k++;
      }
    }
  }

  function bossAttackStep(state, events) {
    var boss = findBoss(state);
    if (boss !== null && (boss.bossPhase === 'battle' || boss.bossPhase === 'advance')) {
      var bd = bossDef(state);
      // 突進（advance）に入ったら新しい攻撃は始めない（予告済みの攻撃と飛んでいる毒針はそのまま進む）。
      // 近づいたボスの毒針は落下が見えず理不尽なので、突進そのものを最後の脅威にする（Phase 7 L-4）
      if (boss.bossPhase === 'battle') boss.attackTimer -= STEP;
      if (boss.bossPhase === 'battle' && boss.attackTimer <= EPS && bd.attacks.length > 0) {
        startBossAttack(state, bd.attacks[boss.attackIndex % bd.attacks.length], events);
        boss.attackIndex += 1;
        boss.attackTimer += bd.attackInterval * (boss.enraged ? config.ATTACK.enrageIntervalMult : 1);
      }
      processWarns(state, boss, events);
    }
    var st = state.stings;
    for (var i = st.length - 1; i >= 0; i--) {
      var s = st[i];
      s.prevX = s.x; s.prevY = s.y;
      s.y += config.STING.speed * STEP;
      if (s.y - s.radius > config.H) st.splice(i, 1);
    }
  }

  // ---------------------------------------------------------------- 手順 3c: 針ミサイル（SPEC §6.32。むずかしいのみ。ほかでは配列が常に空）

  function missileStep(state, events) {
    var M = config.MISSILE;
    var t = state.t;
    var i, e;
    // [v1.2 L5] ボスが出たら、道中の撃ち手は新しい予告を始めない（飛行中・予告済みのものはそのまま。SPEC §6.32）
    if (config.DIFFICULTIES[state.difficulty].missiles && !state.bossSpawned) {
      // ① 予告の開始（出現順＝id 昇順）
      for (i = 0; i < state.enemies.length; i++) {
        e = state.enemies[i];
        if (!e.shooter || e.diveState === 'warn' || e.diveState === 'dive') continue;
        e.missileTimer -= STEP;
        if (e.missileTimer <= EPS && e.missilesLeft !== 0 && e.y >= M.minY && e.y <= M.maxY) {
          var w = { id: state.entityId++, shooterId: e.id, x: state.swarm.x, y: SY, warnFrom: t, fireAt: t + M.warn };
          state.missileWarns.push(w);
          events.push({ type: 'missileWarn', warnId: w.id, shooterId: e.id, x: w.x, fireAt: w.fireAt });
          if (e.kind !== 'zako') e.missileTimer += M.interval[e.kind];   // 雑魚は 1 回だけ（missilesLeft が 0 になる）
          if (e.missilesLeft > 0) e.missilesLeft -= 1;
        }
      }
    }
    // ② 予告の処理（作成順）: 時刻が来たら撃ち手が生きていれば発射、いなければ消すだけ
    for (var k = 0; k < state.missileWarns.length;) {
      var f = state.missileWarns[k];
      if (f.fireAt <= t + EPS) {
        state.missileWarns.splice(k, 1);
        var shooter = null;
        for (var q = 0; q < state.enemies.length; q++) if (state.enemies[q].id === f.shooterId) { shooter = state.enemies[q]; break; }
        if (shooter !== null) {
          var my = shooter.y + shooter.radius;
          // 撃ち手の位置から、予告開始時点の群れの位置 (f.x, f.y) へ向かう等速の直線（以後向きを変えない）
          var mx = shooter.x;
          var ddx = f.x - mx, ddy = f.y - my;
          var len = Math.sqrt(ddx * ddx + ddy * ddy);
          if (len < 1e-6) { ddx = 0; ddy = 1; len = 1; }
          var m = {
            id: state.entityId++, warnId: f.id, x: mx, y: my, prevX: mx, prevY: my, radius: M.radius,
            vx: ddx / len * M.speed, vy: ddy / len * M.speed
          };
          state.missiles.push(m);
          events.push({ type: 'missileFire', warnId: f.id, missileId: m.id, x: m.x, y: m.y, vx: m.vx, vy: m.vy });
        }
      } else {
        k++;
      }
    }
    // ③ 移動（このステップに作ったものも動かす）
    var ms = state.missiles;
    for (var j = ms.length - 1; j >= 0; j--) {
      var mm = ms[j];
      mm.prevX = mm.x; mm.prevY = mm.y;
      mm.x += mm.vx * STEP;
      mm.y += mm.vy * STEP;
      if (mm.y - mm.radius > config.H || mm.x < -40 || mm.x > config.W + 40) ms.splice(j, 1);
    }
  }

  /** ミサイルの撃墜（弾・爆風・光線で共通）: 消す・コンボ +1・スコア（基礎点＋コンボボーナス → 倍率）・ゲージ +1・missileDown */
  function downMissile(state, m, cause, events) {
    removeFrom(state.missiles, m);
    state.combo += 1;
    state.comboTimer = config.COMBO_WINDOW;
    if (state.combo > state.maxCombo) state.maxCombo = state.combo;
    var points = F.addScore(F.missileBase(state.stageIndex, state.combo), state.difficulty);
    state.score += points;
    if (!(state.feverTime > 0)) state.gauge = Math.min(config.GAUGE.max, state.gauge + config.MISSILE.gauge);
    events.push({
      type: 'missileDown', missileId: m.id, x: m.x, y: m.y, cause: cause, combo: state.combo, points: points, gauge: state.gauge
    });
  }

  // ---------------------------------------------------------------- 手順 4: 発射

  function fireWeapon(state, events) {
    var w = config.WEAPONS[state.weapon];
    if (w.interval === null) { state.laserOn = true; return; }
    state.laserOn = false;
    if (state.fireTimer <= EPS) {
      var n = state.count;
      var offs = F.laneOffsets(n);
      var dmg = F.bulletDamage(state.weapon, n);
      var y0 = SY - F.swarmRadius(n);
      for (var i = 0; i < offs.length; i++) {
        if (state.bullets.length >= config.BULLET_CAP) break;
        var bx = state.swarm.x + offs[i];
        state.bullets.push({
          x: bx, y: y0, prevX: bx, prevY: y0, vy: -w.bulletSpeed, radius: w.bulletRadius, damage: dmg, weapon: state.weapon
        });
      }
      state.fireTimer += w.interval;
      events.push({ type: 'shot', weapon: state.weapon, lanes: offs.length, x: state.swarm.x, y: y0 });
    }
    state.fireTimer -= STEP;
  }

  // ---------------------------------------------------------------- 手順 5: 弾の移動と命中・レーザー

  function sweepBulletEnemy(b, e) {
    if (e.kind === 'boss') return F.sweptCircleHitsBoss(b.prevX, b.prevY, b.x, b.y, b.radius, e.prevY, e.y);
    return F.sweptCircleHitsCircle(b.prevX, b.prevY, b.x, b.y, b.radius, e.prevX, e.prevY, e.x, e.y, e.radius);
  }

  function moveBullets(state, events, fm, weak) {
    var bullets = state.bullets;
    var w0 = 0; // 生き残る弾を前へ詰める書き込み位置（配列は作り直さない）
    for (var i = 0; i < bullets.length; i++) {
      var b = bullets[i];
      b.prevX = b.x; b.prevY = b.y;
      b.y += b.vy * STEP;
      // 最初に触れる敵: s 最小、同じなら y が大きい方、さらに同じなら id が小さい方
      var target = null, bestS = Infinity;
      for (var j = 0; j < state.enemies.length; j++) {
        var e = state.enemies[j];
        var r = sweepBulletEnemy(b, e);
        if (!r.hit) continue;
        if (target === null || r.s < bestS - EPS ||
          (Math.abs(r.s - bestS) <= EPS && (e.y > target.y + EPS || (Math.abs(e.y - target.y) <= EPS && e.id < target.id)))) {
          target = e; bestS = r.s;
        }
      }
      // 針ミサイル（s 最小。同じ s なら移動後の y が大きい方、さらに同じなら敵が先 → id 昇順）
      var mTarget = null, mS = Infinity;
      for (var mi = 0; mi < state.missiles.length; mi++) {
        var mm = state.missiles[mi];
        var mr = F.sweptCircleHitsCircle(b.prevX, b.prevY, b.x, b.y, b.radius, mm.prevX, mm.prevY, mm.x, mm.y, mm.radius);
        if (!mr.hit) continue;
        if (mTarget === null || mr.s < mS - EPS ||
          (Math.abs(mr.s - mS) <= EPS && (mm.y > mTarget.y + EPS || (Math.abs(mm.y - mTarget.y) <= EPS && mm.id < mTarget.id)))) {
          mTarget = mm; mS = mr.s;
        }
      }
      var missileFirst = mTarget !== null && (target === null || mS < bestS - EPS ||
        (Math.abs(mS - bestS) <= EPS && mTarget.y > target.y + EPS));
      if (target === null && mTarget === null) {
        if (b.y >= config.BULLET_DESPAWN_Y) bullets[w0++] = b;
        continue;
      }
      var hitS = missileFirst ? mS : bestS;
      var px = b.prevX + hitS * (b.x - b.prevX);
      var py = b.prevY + hitS * (b.y - b.prevY);
      var w = config.WEAPONS[b.weapon];
      if (missileFirst) {
        downMissile(state, mTarget, 'bullet', events);
      } else {
        var crit = target.kind === 'boss' && F.isCritX(px, weak);
        damageEnemy(state, target, b.damage * fm * (crit ? config.CRIT_MULT : 1), 'bullet', crit, events);
      }
      if (w.blastRadius > 0) {
        events.push({ type: 'blast', x: px, y: py, radius: w.blastRadius });
        var list = state.enemies.slice();
        for (var k = 0; k < list.length; k++) {
          var o = list[k];
          if (o === target && !missileFirst) continue;
          if (F.distanceToEnemy(px, py, o) <= w.blastRadius + EPS) {
            damageEnemy(state, o, config.BLAST_RATIO * b.damage * fm, 'blast', false, events);
          }
        }
        var mlist = state.missiles.slice();
        for (var q = 0; q < mlist.length; q++) {
          var om = mlist[q];
          var ddx = px - om.x, ddy = py - om.y;
          if (Math.max(0, Math.sqrt(ddx * ddx + ddy * ddy) - om.radius) <= w.blastRadius + EPS) downMissile(state, om, 'blast', events);
        }
      }
    }
    bullets.length = w0;
  }

  function applyLaser(state, events, fm, weak) {
    var beam = F.laserBeam(state);
    if (beam === null) return;
    var dmg = F.bulletDamage('laser', state.count);
    var list = state.enemies.slice();
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (F.enemyOverlapsBand(e, beam.x, beam.width, beam.yTop, beam.yBottom)) {
        var crit = e.kind === 'boss' && F.beamCrit(beam, weak);
        damageEnemy(state, e, dmg * fm * (crit ? config.CRIT_MULT : 1), 'laser', crit, events);
      }
    }
    var ml = state.missiles.slice();
    for (var j = 0; j < ml.length; j++) {
      var m = ml[j];
      if (F.circleOverlapsBand(m.x, m.y, m.radius, beam.x, beam.width, beam.yTop, beam.yBottom)) downMissile(state, m, 'laser', events);
    }
  }

  // ---------------------------------------------------------------- 手順 6: 花ゲート（ガチャ）

  function addGaugeJackpot(state) {
    if (!(state.feverTime > 0)) state.gauge = Math.min(config.GAUGE.max, state.gauge + config.GAUGE.jackpot);
  }

  function processGates(state, events) {
    var gates = state.gates;
    for (var i = 0; i < gates.length; i++) {
      var g = gates[i];
      if (g.resolved) continue;
      if (!(g.prevY < config.GATE_PASS_Y && config.GATE_PASS_Y <= g.y)) continue;
      var lane = F.laneOf(state.swarm.x);
      var chosen = g.lanes[lane];
      var before = state.count;
      var allLanes = g.lanes.map(function (o) {
        return { op: o.op, n: o.n, tier: F.gateTier(o), after: F.applyGate(before, o) };
      });
      var after = allLanes[lane].after;
      var tier = allLanes[lane].tier;
      state.count = after;
      g.resolved = true;
      if (tier === 'jackpot') {
        state.jackpots += 1;
        addGaugeJackpot(state);
      }
      events.push({
        type: 'gate', lane: lane, op: chosen.op, n: chosen.n, tier: tier, before: before, after: after,
        lanes: allLanes, x: config.LANE_CENTERS[lane], y: g.y, gauge: state.gauge
      });
      state.swarm.x = F.clampSwarmX(state.swarm.x, state.count);
    }
    for (var j = gates.length - 1; j >= 0; j--) if (gates[j].resolved) gates.splice(j, 1);
  }

  // ---------------------------------------------------------------- 手順 7: 武器ガチャゲート

  function processWGates(state, events) {
    var list = state.wgates;
    for (var i = 0; i < list.length; i++) {
      var g = list[i];
      if (g.resolved) continue;
      if (!(g.prevY < config.GATE_PASS_Y && config.GATE_PASS_Y <= g.y)) continue;
      var lane = F.laneOf(state.swarm.x);
      var w = g.lanes[lane];
      var prevWeapon = state.weapon;
      var before = state.count;
      var same = w === prevWeapon;
      var bonus = 0;
      if (same) {
        state.count = Math.min(config.MAX_COUNT, state.count + config.SAME_WEAPON_BONUS);
        bonus = config.SAME_WEAPON_BONUS;
      } else {
        state.weapon = w;
        state.fireTimer = 0;
        if (prevWeapon === 'laser') state.laserOn = false;
      }
      g.resolved = true;
      events.push({
        type: 'wgate', lane: lane, weapon: w, prevWeapon: prevWeapon, same: same, bonus: bonus,
        before: before, after: state.count, lanes: g.lanes.slice(), x: config.LANE_CENTERS[lane], y: g.y
      });
      state.swarm.x = F.clampSwarmX(state.swarm.x, state.count);
    }
    for (var j = list.length - 1; j >= 0; j--) if (list[j].resolved) list.splice(j, 1);
  }

  // ---------------------------------------------------------------- 手順 7b: 毒針の命中

  function processStings(state, events) {
    var core = F.stingCoreRadius();
    var hits = [];
    for (var i = 0; i < state.stings.length; i++) {
      var st = state.stings[i];
      var r = F.sweptCircleHitsCircle(state.swarm.prevX, SY, state.swarm.x, SY, core, st.prevX, st.prevY, st.x, st.y, st.radius);
      if (r.hit) hits.push({ st: st, s: r.s });
    }
    if (hits.length === 0) return;
    hits.sort(function (a, b) { return (a.s - b.s) || (a.st.id - b.st.id); });
    for (var k = 0; k < hits.length; k++) {
      var sting = hits[k].st;
      var before = state.count;
      var res = F.stingLoss(before);
      state.count = res.after;
      removeFrom(state.stings, sting);
      events.push({ type: 'sting', x: sting.x, y: sting.y, loss: res.loss, before: before, after: res.after });
      if (state.combo > 0) {
        events.push({ type: 'comboBreak', combo: state.combo, reason: 'sting' });
        state.combo = 0;
        state.comboTimer = 0;
      }
    }
    state.swarm.x = F.clampSwarmX(state.swarm.x, state.count);
  }

  // ---------------------------------------------------------------- 手順 7c: 針ミサイルの命中（SPEC §6.32）

  function processMissiles(state, events) {
    if (state.missiles.length === 0) return;
    var core = F.stingCoreRadius();
    var hits = [];
    for (var i = 0; i < state.missiles.length; i++) {
      var m = state.missiles[i];
      var r = F.sweptCircleHitsCircle(state.swarm.prevX, SY, state.swarm.x, SY, core, m.prevX, m.prevY, m.x, m.y, m.radius);
      if (r.hit) hits.push({ m: m, s: r.s });
    }
    if (hits.length === 0) return;
    hits.sort(function (a, b) { return (a.s - b.s) || (a.m.id - b.m.id); });
    for (var k = 0; k < hits.length; k++) {
      var ms = hits[k].m;
      var before = state.count;
      var res = F.missileLoss(before);
      state.count = res.after;
      removeFrom(state.missiles, ms);
      events.push({ type: 'missileHit', x: ms.x, y: ms.y, loss: res.loss, before: before, after: res.after });
      if (state.combo > 0) {
        events.push({ type: 'comboBreak', combo: state.combo, reason: 'missile' });
        state.combo = 0;
        state.comboTimer = 0;
      }
    }
    state.swarm.x = F.clampSwarmX(state.swarm.x, state.count);
  }

  // ---------------------------------------------------------------- 手順 8: 接触

  function processContacts(state, events) {
    var rs = F.swarmRadius(state.count);
    var cands = [];
    for (var i = 0; i < state.enemies.length; i++) {
      var e = state.enemies[i];
      var r;
      if (e.kind === 'boss') {
        r = F.sweptCircleHitsBoss(state.swarm.prevX, SY, state.swarm.x, SY, rs, e.prevY, e.y);
      } else {
        r = F.sweptCircleHitsCircle(state.swarm.prevX, SY, state.swarm.x, SY, rs, e.prevX, e.prevY, e.x, e.y, e.radius);
      }
      if (r.hit) cands.push({ e: e, s: r.s });
    }
    cands.sort(function (a, b) { return (a.s - b.s) || (a.e.id - b.e.id); });
    for (var k = 0; k < cands.length; k++) {
      if (state.count <= 0) break;
      var en = cands[k].e;
      var res = F.contact(state.count, en.hp);
      state.count = res.count;
      en.hp = res.hp;
      events.push({ type: 'contact', enemyId: en.id, k: res.k, countAfter: res.count, hpAfter: res.hp });
      if (res.killed) killEnemy(state, en, 'contact', events);
    }
    state.swarm.x = F.clampSwarmX(state.swarm.x, state.count);
  }

  // ---------------------------------------------------------------- 手順 9a: タイマー（フィーバー・コンボ）

  function stepTimers(state, events) {
    if (state.feverTime > 0) {
      state.feverTime -= STEP;
      if (state.feverTime <= EPS) {
        state.feverTime = 0;
        state.gauge = 0;
        events.push({ type: 'feverEnd' });
      }
    }
    if (state.combo > 0) {
      state.comboTimer -= STEP;
      if (state.comboTimer <= EPS) {
        events.push({ type: 'comboBreak', combo: state.combo, reason: 'timeout' });
        state.combo = 0;
        state.comboTimer = 0;
      }
    }
    if (state.feverTime === 0 && state.gauge >= config.GAUGE.max) {
      state.feverTime = config.FEVER.time;
      events.push({ type: 'feverStart', duration: config.FEVER.time });
    }
  }

  // ---------------------------------------------------------------- step

  function step(state, input) {
    if (state.screen !== 'playing') return [];
    var events = [];
    var inp = normalizeInput(input);

    // 1. 入力
    var sw = state.swarm;
    sw.prevX = sw.x;
    if (inp.targetX !== null) {
      var lim = config.SWARM_MAX_SPEED * STEP;
      var d = inp.targetX - sw.x;
      sw.x += d < -lim ? -lim : (d > lim ? lim : d);
    } else {
      sw.x += inp.axis * config.KEY_SPEED * STEP;
    }
    sw.x = F.clampSwarmX(sw.x, state.count);

    // 2. 時刻と出現（ゲート・武器ガチャゲートは出現の時点で pool をシャッフルしてレーンに割り当てる）
    state.stepCount += 1;
    state.t = state.stepCount * STEP;
    var stage = state.stage;
    if (!state.bossSpawned) {
      while (state.spawnCursor < stage.spawns.length && stage.spawns[state.spawnCursor].t <= state.t + EPS) {
        var sp = stage.spawns[state.spawnCursor++];
        if (sp.type === 'enemy') {
          assignMotion(state, spawnEnemy(state, sp.kind, sp.x, -config.ENEMY_KINDS[sp.kind].radius));
        } else if (sp.type === 'gate' || sp.type === 'wgate') {
          var sh = rng.rngShuffle(state.rng, sp.pool);
          state.rng = sh.seed;
          if (sp.type === 'gate') spawnGate(state, sh.array, -20);
          else spawnWGate(state, sh.array, -20);
        }
      }
      if (state.t + EPS >= stage.bossTime) {
        var boss = spawnBoss(state);
        events.push({ type: 'bossSpawn', enemyId: boss.id });
      }
    }

    // 3. 移動、3b. ボスの攻撃
    moveEntities(state, events);
    bossAttackStep(state, events);
    missileStep(state, events);

    // 4. 発射
    fireWeapon(state, events);

    // 5. 弾の移動と命中、レーザー（フィーバー倍率 fm は手順 9a でしか変わらないのでこの手順の間は一定）
    var fm = state.feverTime > 0 ? config.FEVER.mult : 1;
    var weak = F.bossWeak(state);
    moveBullets(state, events, fm, weak);
    applyLaser(state, events, fm, weak);

    if (!state.bossKilled) {
      processGates(state, events);    // 6
      processWGates(state, events);   // 7
      processStings(state, events);   // 7b
      processMissiles(state, events); // 7c
      processContacts(state, events); // 8
    }

    // 9a. タイマー
    stepTimers(state, events);

    // 9b / 9c. 判定とスコア
    if (state.count <= 0) {
      var bestBefore = state.best;
      var sc = F.displayScore(state.score);
      state.count = 0;
      state.screen = 'gameOver';
      state.best = Math.max(state.best, sc);
      events.push({
        type: 'gameOver', stageIndex: state.stageIndex, score: sc,
        newRecord: sc > bestBefore, toBest: Math.max(0, bestBefore - sc)
      });
    } else if (state.bossKilled) {
      var bonus = F.addScore(F.stageBonus(state.count), state.difficulty);
      state.score += bonus;
      state.lastStageBonus = bonus;
      var so = F.starsOf(stage, state.count, state.maxCombo);
      state.runStars[state.stageIndex] = so.stars;
      state.lastStars = so.stars;
      state.screen = 'stageClear';
      state.best = Math.max(state.best, F.displayScore(state.score));
      events.push({
        type: 'stageClear', stageIndex: state.stageIndex, bonus: bonus, points: bonus, count: state.count,
        stars: so.stars, missions: so.missions, maxCombo: state.maxCombo, jackpots: state.jackpots
      });
    }
    return events;
  }

  var api = {
    createStageState: createStageState, step: step, spawnEnemy: spawnEnemy, spawnBoss: spawnBoss,
    spawnGate: spawnGate, spawnWGate: spawnWGate, spawnSting: spawnSting, startBossAttack: startBossAttack,
    swarmRadiusOf: swarmRadiusOf
  };
  if (IS_NODE) { module.exports = api; } else { BB.world = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
