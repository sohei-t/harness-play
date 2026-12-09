/* js/rules/world.js — BB.world（1 ステージのシミュレーション。step() は SPEC §9 の手順 1〜9 の順） */
(function (root) {
  'use strict';
  var IS_NODE = typeof module === 'object' && module !== null && typeof module.exports === 'object';
  var BB = IS_NODE ? null : (root.BB = root.BB || {});
  function dep(name, path) { return IS_NODE ? require(path) : BB[name]; }

  var config = dep('config', './config.js');
  var F = dep('formulas', './formulas.js');
  var stages = dep('stages', './stages.js');

  var STEP = config.STEP;
  var EPS = config.EPS;
  var SY = config.SWARM_Y;
  var SCROLL_DY = config.SCROLL_SPEED * STEP;
  var HIT_FLASH = 0.08;

  // ---------------------------------------------------------------- 生成

  function createStageState(snapshot, best, stageDef) {
    var stage = stageDef || stages.STAGES[snapshot.stageIndex];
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
      items: [],
      bullets: [],
      laserOn: false,
      spawnCursor: 0,
      bossKilled: false,
      bossSpawned: false,
      nextId: 1,
      entityId: 1,
      snapshot: { stageIndex: snapshot.stageIndex, count: snapshot.count, weapon: snapshot.weapon, score: snapshot.score },
      lastStageBonus: 0
    };
  }

  function spawnEnemy(state, kind, x, y) {
    var r = config.ENEMY_KINDS[kind].radius;
    var hp = state.stage.hp[kind];
    var e = {
      id: state.nextId++, kind: kind, x: x, y: y, prevX: x, prevY: y, radius: r, halfHeight: null,
      hp: hp, maxHp: hp, bossPhase: null, phaseTime: 0, hitFlash: 0
    };
    state.enemies.push(e);
    return e;
  }

  function spawnBoss(state) {
    var hp = state.stage.hp.boss;
    var e = {
      id: state.nextId++, kind: 'boss', x: config.ROAD_CENTER, y: config.BOSS.spawnY,
      prevX: config.ROAD_CENTER, prevY: config.BOSS.spawnY, radius: null, halfHeight: config.BOSS.halfHeight,
      hp: hp, maxHp: hp, bossPhase: 'enter', phaseTime: 0, hitFlash: 0
    };
    state.enemies.push(e);
    state.bossSpawned = true;
    return e;
  }

  function spawnGate(state, left, right, y) {
    var g = {
      id: state.entityId++, y: y, prevY: y,
      left: { op: left.op, n: left.n }, right: { op: right.op, n: right.n }, resolved: false
    };
    state.gates.push(g);
    return g;
  }

  function spawnItem(state, weaponId, x, y) {
    var it = { id: state.entityId++, x: x, y: y, prevX: x, prevY: y, weapon: weaponId };
    state.items.push(it);
    return it;
  }

  function swarmRadiusOf(state) { return F.swarmRadius(state.count); }

  // ---------------------------------------------------------------- 内部補助

  function removeFrom(arr, obj) {
    var i = arr.indexOf(obj);
    if (i >= 0) arr.splice(i, 1);
  }

  /** 撃破: 敵を消し、スコアに最大 HP を加え、kill（ボスなら bossDown も）を出す */
  function killEnemy(state, e, cause, events) {
    removeFrom(state.enemies, e);
    state.score += e.maxHp;
    events.push({ type: 'kill', enemyId: e.id, kind: e.kind, maxHp: e.maxHp, x: e.x, y: e.y, cause: cause });
    if (e.kind === 'boss') {
      state.bossKilled = true;
      events.push({ type: 'bossDown', enemyId: e.id, x: e.x, y: e.y });
    }
  }

  /** 弾・爆風・光線のダメージ（hit イベント → 撃破） */
  function damageEnemy(state, e, dmg, cause, events) {
    e.hp -= dmg;
    e.hitFlash = HIT_FLASH;
    events.push({ type: 'hit', enemyId: e.id, damage: dmg, x: e.x, y: e.y, cause: cause });
    if (e.hp <= 0) killEnemy(state, e, cause, events);
  }

  function normalizeInput(input) {
    var inp = input || {};
    var tx = (typeof inp.targetX === 'number' && isFinite(inp.targetX)) ? inp.targetX : null;
    var ax = (inp.axis === -1 || inp.axis === 1) ? inp.axis : 0;
    return { targetX: tx, axis: ax };
  }

  // ---------------------------------------------------------------- 手順 3: 移動

  function moveEntities(state) {
    var i, e;
    var enemies = state.enemies;
    for (i = enemies.length - 1; i >= 0; i--) {
      e = enemies[i];
      e.prevX = e.x; e.prevY = e.y;
      if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - STEP);
      if (e.kind === 'boss') {
        if (e.bossPhase === 'enter') {
          e.y += SCROLL_DY;
          if (e.y >= config.BOSS.stopY) { e.y = config.BOSS.stopY; e.bossPhase = 'hold'; e.phaseTime = 0; }
        } else if (e.bossPhase === 'hold') {
          e.phaseTime += STEP;
          if (e.phaseTime >= config.BOSS.holdTime - EPS) { e.bossPhase = 'advance'; e.phaseTime = 0; }
        } else {
          e.phaseTime += STEP;
          e.y += config.BOSS.advanceSpeed * STEP;
        }
      } else {
        e.y += SCROLL_DY;
        if (e.y - e.radius > config.H) enemies.splice(i, 1);
      }
    }
    var gates = state.gates;
    for (i = gates.length - 1; i >= 0; i--) {
      var g = gates[i];
      g.prevY = g.y;
      g.y += SCROLL_DY;
      if (g.resolved || g.y - config.GATE.height > config.H) gates.splice(i, 1);
    }
    var items = state.items;
    for (i = items.length - 1; i >= 0; i--) {
      var it = items[i];
      it.prevX = it.x; it.prevY = it.y;
      it.y += SCROLL_DY;
      if (it.y - config.ITEM_RADIUS > config.H) items.splice(i, 1);
    }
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

  function moveBullets(state, events) {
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
      if (target === null) {
        if (b.y >= config.BULLET_DESPAWN_Y) bullets[w0++] = b;
        continue;
      }
      var px = b.prevX + bestS * (b.x - b.prevX);
      var py = b.prevY + bestS * (b.y - b.prevY);
      damageEnemy(state, target, b.damage, 'bullet', events);
      var w = config.WEAPONS[b.weapon];
      if (w.blastRadius > 0) {
        events.push({ type: 'blast', x: px, y: py, radius: w.blastRadius });
        var list = state.enemies.slice();
        for (var k = 0; k < list.length; k++) {
          var o = list[k];
          if (o === target) continue;
          if (F.distanceToEnemy(px, py, o) <= w.blastRadius + EPS) {
            damageEnemy(state, o, config.BLAST_RATIO * b.damage, 'blast', events);
          }
        }
      }
    }
    bullets.length = w0;
  }

  function applyLaser(state, events) {
    var beam = F.laserBeam(state);
    if (beam === null) return;
    var dmg = F.bulletDamage('laser', state.count);
    var list = state.enemies.slice();
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (F.enemyOverlapsBand(e, beam.x, beam.width, beam.yTop, beam.yBottom)) {
        damageEnemy(state, e, dmg, 'laser', events);
      }
    }
  }

  // ---------------------------------------------------------------- 手順 6: ゲート

  function processGates(state, events) {
    var gates = state.gates;
    for (var i = 0; i < gates.length; i++) {
      var g = gates[i];
      if (g.resolved) continue;
      if (!(g.prevY < config.GATE_PASS_Y && config.GATE_PASS_Y <= g.y)) continue;
      var left = state.swarm.x < config.ROAD_CENTER;
      var chosen = left ? g.left : g.right;
      var other = left ? g.right : g.left;
      var before = state.count;
      var after = F.applyGate(before, chosen);
      state.count = after;
      g.resolved = true;
      events.push({
        type: 'gate', side: left ? 'left' : 'right', op: chosen.op, n: chosen.n, before: before, after: after,
        otherAfter: F.applyGate(before, other), x: left ? 110 : 250, y: g.y
      });
      state.swarm.x = F.clampSwarmX(state.swarm.x, state.count);
    }
    // 同じ組の 2 枚とも、そのステップで消える
    for (var j = gates.length - 1; j >= 0; j--) if (gates[j].resolved) gates.splice(j, 1);
  }

  // ---------------------------------------------------------------- 手順 7: 武器アイテム

  function processItems(state, events) {
    var rs = F.swarmRadius(state.count);
    var hits = [];
    for (var i = 0; i < state.items.length; i++) {
      var it = state.items[i];
      var r = F.sweptCircleHitsCircle(state.swarm.prevX, SY, state.swarm.x, SY, rs,
        it.prevX, it.prevY, it.x, it.y, config.ITEM_RADIUS);
      if (r.hit) hits.push({ it: it, s: r.s });
    }
    hits.sort(function (a, b) { return (a.s - b.s) || (a.it.id - b.it.id); });
    for (var k = 0; k < hits.length; k++) {
      var item = hits[k].it;
      if (item.weapon === state.weapon) continue; // 同じ武器は何も起きない（アイテムも消えない）
      var wasLaser = state.weapon === 'laser';
      state.weapon = item.weapon;
      state.fireTimer = 0;
      if (wasLaser) state.laserOn = false;
      removeFrom(state.items, item);
      events.push({ type: 'weaponPick', weapon: item.weapon, x: item.x, y: item.y });
    }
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

    // 2. 時刻と出現
    state.stepCount += 1;
    state.t = state.stepCount * STEP;
    var stage = state.stage;
    if (!state.bossSpawned) {
      while (state.spawnCursor < stage.spawns.length && stage.spawns[state.spawnCursor].t <= state.t + EPS) {
        var sp = stage.spawns[state.spawnCursor++];
        if (sp.type === 'enemy') spawnEnemy(state, sp.kind, sp.x, -config.ENEMY_KINDS[sp.kind].radius);
        else if (sp.type === 'gate') spawnGate(state, sp.left, sp.right, -20);
        else if (sp.type === 'item') spawnItem(state, sp.weapon, sp.x, -18);
      }
      if (state.t + EPS >= stage.bossTime) {
        var boss = spawnBoss(state);
        events.push({ type: 'bossSpawn', enemyId: boss.id });
      }
    }

    // 3. 移動
    moveEntities(state);

    // 4. 発射
    fireWeapon(state, events);

    // 5. 弾の移動と命中、レーザー
    moveBullets(state, events);
    applyLaser(state, events);

    if (!state.bossKilled) {
      processGates(state, events);   // 6
      processItems(state, events);   // 7
      processContacts(state, events); // 8
    }

    // 9. 判定とスコア
    if (state.count <= 0) {
      state.count = 0;
      state.screen = 'gameOver';
      state.best = Math.max(state.best, F.displayScore(state.score));
      events.push({ type: 'gameOver', stageIndex: state.stageIndex });
    } else if (state.bossKilled) {
      var bonus = F.stageBonus(state.count);
      state.score += bonus;
      state.lastStageBonus = bonus;
      state.screen = 'stageClear';
      state.best = Math.max(state.best, F.displayScore(state.score));
      events.push({ type: 'stageClear', stageIndex: state.stageIndex, bonus: bonus, count: state.count });
    }
    return events;
  }

  var api = {
    createStageState: createStageState, step: step, spawnEnemy: spawnEnemy, spawnBoss: spawnBoss,
    spawnGate: spawnGate, spawnItem: spawnItem, swarmRadiusOf: swarmRadiusOf
  };
  if (IS_NODE) { module.exports = api; } else { BB.world = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
