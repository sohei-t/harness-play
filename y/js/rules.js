/*
 * ぶんぶん大行進 — ルール側（描画・音・入力から独立した計算部分）
 * ブラウザでは window.BeeRules、Node では require() で使える。
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BeeRules = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- 定数 ----------
  var VIEW_W = 360, VIEW_H = 640;
  var ROAD_L = 28, ROAD_R = 332;
  var SWARM_Y = 520;             // 群れの画面上の y（固定）
  var SCROLL_SPEED = 130;        // 道が流れる速さ（単位/秒）
  var ENEMY_WALK = 40;           // 敵が自分から迫ってくる速さ
  var BULLET_SPEED = 820;
  var BOSS_HOLD_Y = 150;         // ボスがここまで来たら道のスクロールが止まる
  var BOSS_SPEED = 16;           // その後ボスが群れへ迫る速さ
  var MAX_DT = 0.05;             // 1コマの最大経過時間
  var SUB_DT = 1 / 120;          // 内部の刻み
  var MAX_COUNT = 999;
  var START_COUNT = 10;
  var DPS_CAP = 200;
  var BLAST_RADIUS = 70;
  var BLAST_RATIO = 0.5;
  var KEY_SPEED = 300;

  var WEAPONS = {
    normal:  { id: 'normal',  name: 'ノーマル',   interval: 0.8, coef: 1.0 },
    machine: { id: 'machine', name: 'マシンガン', interval: 0.1, coef: 1.5 },
    bazooka: { id: 'bazooka', name: 'バズーカ',   interval: 1.5, coef: 1.2 },
    laser:   { id: 'laser',   name: 'レーザー',   interval: 0,   coef: 1.0 }
  };

  var ENEMY_TYPES = {
    grunt: { r: 13 },
    elite: { r: 19 },
    giant: { r: 30 },
    boss:  { r: 54 }
  };

  // ---------- 純粋な計算 ----------
  function clampCount(n) { n = Math.floor(n); return n > MAX_COUNT ? MAX_COUNT : n; }

  function applyGate(count, gate) {
    var n;
    switch (gate.op) {
      case '+': n = count + gate.v; break;
      case '-': n = count - gate.v; break;
      case 'x': n = count * gate.v; break;
      case '/': n = Math.floor(count / gate.v); break;
      default: n = count;
    }
    n = Math.floor(n);
    if (n < 1) n = 1;
    if (n > MAX_COUNT) n = MAX_COUNT;
    return n;
  }

  function gateLabel(g) {
    return { '+': '+', '-': '−', 'x': '×', '/': '÷' }[g.op] + g.v;
  }

  function totalDps(weaponId, count) {
    return WEAPONS[weaponId].coef * Math.min(Math.max(count, 0), DPS_CAP);
  }
  function laneCount(count) { return Math.min(7, 1 + Math.floor(count / 20)); }
  function shotDamage(weaponId, count) {
    return totalDps(weaponId, count) * WEAPONS[weaponId].interval;
  }
  function displayHp(hp) { return Math.max(0, Math.ceil(hp - 1e-9)); }

  /** 相打ち: 数と敵の表示HPの少ないほうを双方から引く */
  function resolveContact(count, hp) {
    var m = Math.min(count, displayHp(hp));
    return { count: count - m, hp: hp - m, removed: m };
  }

  function swarmRadius(count) { return Math.min(46, 10 + Math.sqrt(count) * 2.6); }

  // ---------- ステージ（固定配置） ----------
  function G(op, v) { return { op: op, v: v }; }

  var STAGE_DEFS = [
    {
      name: 'ひだまり街道', travel: 8100,
      hp: { grunt: 4, elite: 40, giant: 200, boss: 1400 },
      gates: [
        [700,  G('+', 10), G('-', 5)],
        [1800, G('/', 2), G('x', 2)],
        [2900, G('+', 20), G('-', 10)],
        [4000, G('x', 2), G('-', 15)],
        [5100, G('/', 2), G('+', 30)],
        [6200, G('x', 2), G('/', 2)],
        [7200, G('-', 20), G('+', 40)]
      ],
      items: [[1250, 90, 'machine'], [4550, 270, 'bazooka']],
      specials: [[2300, 'elite'], [3400, 'elite'], [4800, 'giant'], [5700, 'elite'], [6800, 'elite']]
    },
    {
      name: 'れんげ峠', travel: 8300,
      hp: { grunt: 8, elite: 80, giant: 400, boss: 3200 },
      gates: [
        [700,  G('x', 2), G('-', 30)],
        [1800, G('-', 40), G('+', 40)],
        [2900, G('/', 2), G('x', 2)],
        [4000, G('+', 50), G('/', 2)],
        [5100, G('-', 60), G('x', 2)],
        [6200, G('x', 2), G('-', 80)],
        [7300, G('/', 2), G('+', 60)]
      ],
      items: [[1250, 270, 'laser'], [4550, 90, 'machine']],
      specials: [[2300, 'elite'], [3400, 'giant'], [4800, 'elite'], [5700, 'elite'], [6700, 'giant'], [7700, 'elite']]
    },
    {
      name: 'スズメバチ城', travel: 8500,
      hp: { grunt: 12, elite: 120, giant: 600, boss: 4200 },
      gates: [
        [700,  G('-', 50), G('+', 50)],
        [1800, G('x', 2), G('/', 2)],
        [2900, G('/', 2), G('+', 80)],
        [4000, G('+', 100), G('-', 100)],
        [5100, G('x', 2), G('-', 120)],
        [6200, G('-', 150), G('x', 2)],
        [7300, G('+', 120), G('/', 2)]
      ],
      items: [[1250, 90, 'bazooka'], [4550, 270, 'laser']],
      specials: [[2300, 'elite'], [3400, 'giant'], [4700, 'elite'], [5700, 'giant'], [6700, 'elite'], [7800, 'elite']]
    }
  ];

  var GRUNT_SPACING = 230;      // 雑魚の行の間隔（接近速度170で約1.35秒）
  var GRUNT_START = 450;

  /** ステージの配置を作る（乱数なし・常に同じ結果） */
  function buildStage(index) {
    var def = STAGE_DEFS[index];
    var enemies = [];
    var specials = def.specials.map(function (s) { return { at: s[0], type: s[1], used: false }; });
    var row = 0;
    for (var at = GRUNT_START; at <= def.travel - 250; at += GRUNT_SPACING, row++) {
      // 決まったパターンで 1〜3 匹の横並び
      var pattern = row % 6;
      var xs;
      switch (pattern) {
        case 0: xs = [180]; break;
        case 1: xs = [100, 260]; break;
        case 2: xs = [80, 180, 280]; break;
        case 3: xs = [130, 230]; break;
        case 4: xs = [70 + (row * 37) % 220]; break;
        default: xs = [90, 270];
      }
      // 精鋭・巨大をこの行に混ぜる
      var sp = null;
      for (var k = 0; k < specials.length; k++) {
        if (!specials[k].used && specials[k].at <= at) { sp = specials[k]; sp.used = true; break; }
      }
      xs.forEach(function (x, i) {
        var type = (sp && i === Math.floor(xs.length / 2)) ? sp.type : 'grunt';
        enemies.push(makeEnemy(type, def.hp[type], x, at));
      });
    }
    var bossAt = def.travel + 450;
    var boss = makeEnemy('boss', def.hp.boss, 180, bossAt);
    enemies.push(boss);
    var gates = def.gates.map(function (g, i) {
      return { id: i, at: g[0], left: g[1], right: g[2], used: false, chosen: null };
    });
    var items = def.items.map(function (it, i) {
      return { id: i, at: it[0], x: it[1], weapon: it[2], taken: false };
    });
    return { index: index, name: def.name, travel: def.travel, bossAt: bossAt, boss: boss, enemies: enemies, gates: gates, items: items };
  }

  var nextEnemyId = 1;
  function makeEnemy(type, hp, x, at) {
    return { id: nextEnemyId++, type: type, hp: hp, maxHp: hp, x: x, at: at, r: ENEMY_TYPES[type].r, alive: true, hitT: 0 };
  }

  // ---------- ゲーム状態 ----------
  function newGame() {
    var s = { score: 0, stageIndex: 0 };
    startStage(s, 0, START_COUNT, 'normal', 0);
    return s;
  }

  function startStage(s, index, count, weapon, score) {
    s.stageIndex = index;
    s.stage = buildStage(index);
    s.count = count;
    s.weapon = weapon;
    s.score = score;
    s.stageStart = { count: count, weapon: weapon, score: score };
    s.x = 180;
    s.dist = 0;
    s.time = 0;
    s.fireT = 0;
    s.bullets = [];
    s.laserOn = weapon === 'laser';
    s.phase = 'play';     // play | clear | gameover | allclear
    s.bossMode = false;
    s.events = [];
    return s;
  }

  function retryStage(s) {
    var st = s.stageStart;
    return startStage(s, s.stageIndex, st.count, st.weapon, st.score);
  }

  function nextStage(s) {
    if (s.stageIndex + 1 >= STAGE_DEFS.length) return s;
    return startStage(s, s.stageIndex + 1, s.count, s.weapon, s.score);
  }

  function enemyScreenY(s, e) { return SWARM_Y - (e.at - s.dist); }

  function setTargetX(s, x) {
    var r = swarmRadius(s.count) * 0.6;
    s.x = Math.max(ROAD_L + r, Math.min(ROAD_R - r, x));
  }

  /**
   * 1 コマ進める。input = { move: -1|0|1（キー）, dragDx: 数値（論理px） }
   * 戻り値: このコマで起きた出来事の配列（効果音・演出用）
   */
  function step(s, dt, input) {
    s.events = [];
    if (s.phase !== 'play') return s.events;
    if (!(dt > 0)) return s.events;
    if (dt > MAX_DT) dt = MAX_DT;
    input = input || {};
    // 入力（ドラッグはコマ全体で一度だけ反映）
    var nx = s.x + (input.dragDx || 0);
    setTargetX(s, nx);
    var n = Math.ceil(dt / SUB_DT - 1e-9);
    var h = dt / n;
    for (var i = 0; i < n && s.phase === 'play'; i++) {
      if (input.move) setTargetX(s, s.x + input.move * KEY_SPEED * h);
      subStep(s, h);
    }
    return s.events;
  }

  function subStep(s, dt) {
    var st = s.stage;
    s.time += dt;
    var boss = st.boss;
    // 道の前進（ボスが定位置に来たら止まる）
    var prevDist = s.dist;
    if (!s.bossMode) {
      s.dist += SCROLL_SPEED * dt;
      if (boss && boss.alive && enemyScreenY(s, boss) >= BOSS_HOLD_Y) {
        s.bossMode = true;
        s.dist = boss.at - (SWARM_Y - BOSS_HOLD_Y);
      }
    }
    // 敵の移動
    for (var i = 0; i < st.enemies.length; i++) {
      var e = st.enemies[i];
      if (!e.alive) continue;
      if (e.hitT > 0) e.hitT -= dt;
      if (e.type === 'boss') { if (s.bossMode) e.at -= BOSS_SPEED * dt; }
      else e.at -= ENEMY_WALK * dt;
    }
    // ゲート
    for (i = 0; i < st.gates.length; i++) {
      var g = st.gates[i];
      if (g.used) continue;
      if (prevDist < g.at && s.dist >= g.at) {
        g.used = true;
        g.chosen = s.x < VIEW_W / 2 ? 'left' : 'right';
        var gate = g[g.chosen];
        var before = s.count;
        s.count = applyGate(s.count, gate);
        s.events.push({ type: 'gate', gate: gate, side: g.chosen, before: before, after: s.count, good: s.count >= before });
      }
    }
    // 武器アイテム
    var sr = swarmRadius(s.count);
    for (i = 0; i < st.items.length; i++) {
      var it = st.items[i];
      if (it.taken) continue;
      if (prevDist < it.at && s.dist >= it.at) {
        if (Math.abs(it.x - s.x) < 22 + sr) {
          it.taken = true;
          if (s.weapon !== it.weapon) {
            s.weapon = it.weapon; s.fireT = 0;
            s.events.push({ type: 'weapon', weapon: it.weapon });
          }
        } else {
          it.taken = true; it.missed = true;
        }
      }
    }
    // 射撃
    fire(s, dt);
    moveBullets(s, dt);
    // 接触（相打ち）
    for (i = 0; i < st.enemies.length; i++) {
      e = st.enemies[i];
      if (!e.alive) continue;
      var ey = enemyScreenY(s, e);
      if (Math.abs(ey - SWARM_Y) < e.r + sr * 0.5 && Math.abs(e.x - s.x) < e.r + sr * 0.8) {
        var res = resolveContact(s.count, e.hp);
        s.count = res.count; e.hp = res.hp;
        s.events.push({ type: 'contact', removed: res.removed, x: e.x, y: ey });
        if (displayHp(e.hp) <= 0) killEnemy(s, e, ey);
        if (s.count <= 0) {
          s.count = 0; s.phase = 'gameover';
          s.events.push({ type: 'gameover' });
          return;
        }
        sr = swarmRadius(s.count);
      } else if (ey > VIEW_H + 60) {
        e.alive = false; e.passed = true; // 横をすり抜けた敵は画面外へ
      }
    }
  }

  function killEnemy(s, e, ey) {
    if (!e.alive) return;
    e.alive = false;
    s.score += e.maxHp;
    s.events.push({ type: 'kill', enemy: e, x: e.x, y: ey });
    if (e.type === 'boss') {
      s.score += s.count * 10;
      var last = s.stageIndex + 1 >= STAGE_DEFS.length;
      s.phase = last ? 'allclear' : 'clear';
      s.events.push({ type: 'clear', all: last });
    }
  }

  function damage(s, e, amount, ey) {
    if (!e.alive) return;
    e.hp -= amount;
    e.hitT = 0.08;
    if (displayHp(e.hp) <= 0) killEnemy(s, e, ey);
  }

  function laneOffsets(lanes) {
    var out = [];
    for (var i = 0; i < lanes; i++) out.push((i - (lanes - 1) / 2) * 9);
    return out;
  }

  function fire(s, dt) {
    var w = WEAPONS[s.weapon];
    if (s.weapon === 'laser') {
      s.laserOn = true;
      var dps = totalDps('laser', s.count);
      var hw = laserHalfWidth(s.count);
      var es = s.stage.enemies;
      for (var i = 0; i < es.length; i++) {
        var e = es[i];
        if (!e.alive) continue;
        var ey = enemyScreenY(s, e);
        if (ey < -e.r || ey > SWARM_Y) continue;
        if (Math.abs(e.x - s.x) < e.r + hw) damage(s, e, dps * dt, ey);
      }
      return;
    }
    s.laserOn = false;
    s.fireT += dt;
    while (s.fireT >= w.interval - 1e-9) {
      s.fireT -= w.interval;
      var lanes = laneCount(s.count);
      var per = shotDamage(s.weapon, s.count) / lanes;
      var offs = laneOffsets(lanes);
      for (var k = 0; k < lanes; k++) {
        s.bullets.push({ x: s.x + offs[k], y: SWARM_Y - 18, dmg: per, weapon: s.weapon });
      }
      s.events.push({ type: 'shoot', weapon: s.weapon, lanes: lanes });
    }
  }

  function laserHalfWidth(count) { return 3 + laneCount(count) * 3; }

  function moveBullets(s, dt) {
    var es = s.stage.enemies;
    var keep = [];
    for (var b = 0; b < s.bullets.length; b++) {
      var bl = s.bullets[b];
      var y0 = bl.y;
      bl.y -= BULLET_SPEED * dt;
      var hit = null, hitY = 0, best = -Infinity;
      for (var i = 0; i < es.length; i++) {
        var e = es[i];
        if (!e.alive) continue;
        var ey = enemyScreenY(s, e);
        if (ey < -e.r) continue;
        if (Math.abs(e.x - bl.x) < e.r + 4 && bl.y <= ey + e.r && y0 >= ey - e.r) {
          if (ey > best) { best = ey; hit = e; hitY = ey; }
        }
      }
      if (hit) {
        damage(s, hit, bl.dmg, hitY);
        s.events.push({ type: 'hit', x: bl.x, y: hitY + hit.r * 0.5, weapon: bl.weapon });
        if (bl.weapon === 'bazooka') explode(s, hit, bl.dmg, hitY);
        continue;
      }
      if (bl.y > -30) keep.push(bl);
    }
    s.bullets = keep;
  }

  function explode(s, center, dmg, cy) {
    var es = s.stage.enemies;
    for (var i = 0; i < es.length; i++) {
      var e = es[i];
      if (e === center || !e.alive) continue;
      var ey = enemyScreenY(s, e);
      var dx = e.x - center.x, dy = ey - cy;
      if (Math.sqrt(dx * dx + dy * dy) <= BLAST_RADIUS + e.r) damage(s, e, dmg * BLAST_RATIO, ey);
    }
    s.events.push({ type: 'explode', x: center.x, y: cy, r: BLAST_RADIUS });
  }

  // ---------- スコア保存（localStorage が無くても落ちない） ----------
  function loadBest(storage) {
    try { var v = parseInt(storage && storage.getItem('bunbun-best'), 10); return isFinite(v) ? v : 0; }
    catch (e) { return 0; }
  }
  function saveBest(storage, score) {
    var best = loadBest(storage);
    if (score > best) {
      try { storage && storage.setItem('bunbun-best', String(score)); } catch (e) { /* 保存できなくても続行 */ }
      return score;
    }
    return best;
  }

  return {
    VIEW_W: VIEW_W, VIEW_H: VIEW_H, ROAD_L: ROAD_L, ROAD_R: ROAD_R, SWARM_Y: SWARM_Y,
    SCROLL_SPEED: SCROLL_SPEED, ENEMY_WALK: ENEMY_WALK, BOSS_HOLD_Y: BOSS_HOLD_Y, BOSS_SPEED: BOSS_SPEED,
    MAX_DT: MAX_DT, MAX_COUNT: MAX_COUNT, START_COUNT: START_COUNT, BLAST_RADIUS: BLAST_RADIUS,
    WEAPONS: WEAPONS, ENEMY_TYPES: ENEMY_TYPES, STAGE_DEFS: STAGE_DEFS, GRUNT_SPACING: GRUNT_SPACING,
    clampCount: clampCount, applyGate: applyGate, gateLabel: gateLabel, totalDps: totalDps,
    laneCount: laneCount, shotDamage: shotDamage, displayHp: displayHp, resolveContact: resolveContact,
    swarmRadius: swarmRadius, laserHalfWidth: laserHalfWidth, buildStage: buildStage,
    newGame: newGame, startStage: startStage, retryStage: retryStage, nextStage: nextStage,
    enemyScreenY: enemyScreenY, setTargetX: setTargetX, step: step, damage: damage,
    loadBest: loadBest, saveBest: saveBest
  };
});
