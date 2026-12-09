/*
 * ぶんぶん大行進 — ルール側（描画・音・入力から独立した計算部分）
 * ブラウザでは window.BeeRules、Node では require() で使える。
 *
 * v2: 分かれ道ガチャ（中身の見えない扉）/ 武器ガチャ（必ずどれか取る）/
 *     コンボ＆フィーバー / ハチミツと巣の強化（遊ぶほど少し強くなる）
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
  var SWARM_Y = 520;
  var SCROLL_SPEED = 130;
  var ENEMY_WALK = 40;
  var BULLET_SPEED = 820;
  var BOSS_HOLD_Y = 150;
  var BOSS_SPEED = 16;
  var MAX_DT = 0.05;
  var VISIBLE_TOP = 40;         // 敵の中心がこれより下（＝画面に見えている）でないと攻撃は当たらない
  var SUB_DT = 1 / 120;
  var MAX_COUNT = 999;
  var START_COUNT = 10;
  var DPS_CAP = 200;
  var BLAST_RADIUS = 70;
  var BLAST_RATIO = 0.5;
  var KEY_SPEED = 300;
  var WALL_LEN = 260;
  function meetDist(at) { return at * SCROLL_SPEED / (SCROLL_SPEED + ENEMY_WALK); }          // 分かれ道の壁の長さ（＝入ったら約2秒は抜けられない）
  var LANE_MARGIN = 16;
  var LANES = [[ROAD_L, 129], [129, 231], [231, ROAD_R]];

  // コンボ・フィーバー
  var COMBO_WINDOW = 1.6;      // この秒数撃破が途切れるとコンボ終了
  var FEVER_AT = 25;           // このコンボ数でフィーバー
  var FEVER_BASE = 6;          // フィーバー秒数（強化で延びる）
  var FEVER_MUL = 2;           // フィーバー中の火力・スコア倍率

  // ボス戦
  var BOSS_CD = [3.0, 2.4, 1.8];        // 攻撃の間隔（段階ごと。HPが減るほど速く）
  var BOSS_PATTERN = ['aimed', 'rain', 'aimed', 'summon', 'rain', 'aimed'];
  var RAIN_WARN = 1.1;                  // 針の雨の予告時間
  var RAIN_LOSS = 0.25;                 // 針の雨に当たると数の25%を失う
  var SHOT_LOSS = 0.08;                 // 毒針1本で8%
  var SHOT_SPEED = 230;
  var RAIN_STUN = 1.4, SHOT_STUN = 0.5;  // 当たると群れが散らばって、しばらく撃てない
  var PICKUP_BONUS = 0.2;               // 激怒のたびに落ちる「応援ハチの壺」: 数の20%+10

  var WEAPONS = {
    normal:  { id: 'normal',  name: 'ノーマル',   interval: 0.8, coef: 1.0 },
    machine: { id: 'machine', name: 'マシンガン', interval: 0.1, coef: 1.5 },
    bazooka: { id: 'bazooka', name: 'バズーカ',   interval: 1.5, coef: 1.2 },
    laser:   { id: 'laser',   name: 'レーザー',   interval: 0,   coef: 1.0 }
  };
  var GACHA_WEAPONS = ['machine', 'bazooka', 'laser'];
  var SAME_WEAPON_BONUS = 15;  // 武器ガチャで同じ武器が出たら仲間+15

  var ENEMY_TYPES = { grunt: { r: 13 }, elite: { r: 19 }, giant: { r: 30 }, boss: { r: 54 } };

  // 巣の強化（ハチミツで買う。localStorage に保存）
  var UPGRADES = {
    start: { name: 'はじめの仲間', desc: '開始時の数 +5', max: 6, cost: [40, 90, 160, 260, 400, 600] },
    luck:  { name: 'しあわせの蜜', desc: '？扉の当たりが出やすい', max: 3, cost: [80, 200, 420] },
    fever: { name: 'フィーバー延長', desc: 'フィーバー +1.5秒', max: 3, cost: [60, 160, 340] }
  };

  // ---------- 乱数（種つき。同じ種なら同じ結果＝テストできる） ----------
  function makeRng(seed) {
    var a = (seed >>> 0) || 1;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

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
  function gateLabel(g) { return { '+': '+', '-': '−', 'x': '×', '/': '÷' }[g.op] + g.v; }
  function isGoodGate(g) { return g.op === '+' || g.op === 'x'; }

  function totalDps(weaponId, count) { return WEAPONS[weaponId].coef * Math.min(Math.max(count, 0), DPS_CAP); }
  function laneCount(count) { return Math.min(7, 1 + Math.floor(count / 20)); }
  function shotDamage(weaponId, count) { return totalDps(weaponId, count) * WEAPONS[weaponId].interval; }
  function displayHp(hp) { return Math.max(0, Math.ceil(hp - 1e-9)); }
  function resolveContact(count, hp) {
    var m = Math.min(count, displayHp(hp));
    return { count: count - m, hp: hp - m, removed: m };
  }
  function swarmRadius(count) { return Math.min(46, 10 + Math.sqrt(count) * 2.6); }
  function laneOf(x) { return x < LANES[0][1] ? 0 : x < LANES[1][1] ? 1 : 2; }

  // ---------- ガチャの中身 ----------
  // small / big はステージごとの「+N」の大きさ
  function doorPool(kind, small, big, luck) {
    luck = luck || 0;
    if (kind === 'gold') {
      return [
        { w: 14 + luck * 3, op: 'x', v: 3, tag: 'JACKPOT' },
        { w: 26 + luck * 3, op: 'x', v: 2 },
        { w: 20, op: '+', v: big * 2 },
        { w: Math.max(10, 22 - luck * 4), op: '/', v: 2 },
        { w: Math.max(8, 18 - luck * 3), op: '-', v: big }
      ];
    }
    return [ // mystery
      { w: 30, op: '+', v: small },
      { w: 22 + luck * 4, op: '+', v: big },
      { w: 22 + luck * 3, op: 'x', v: 2 },
      { w: Math.max(8, 16 - luck * 3), op: '-', v: small },
      { w: Math.max(5, 10 - luck * 2), op: '/', v: 2 }
    ];
  }
  function rollPool(pool, r) {
    var sum = 0, i;
    for (i = 0; i < pool.length; i++) sum += pool[i].w;
    var t = r * sum;
    for (i = 0; i < pool.length; i++) { t -= pool[i].w; if (t < 0) return pool[i]; }
    return pool[pool.length - 1];
  }
  function rollWeapon(r) { return GACHA_WEAPONS[Math.min(2, Math.floor(r * 3))]; }

  // ---------- ステージ（敵・扉・カプセルの位置は固定） ----------
  // 扉: 'm' = ？扉, 'g' = ★金扉, [op, v] = 中身の見える安全扉
  var STAGE_DEFS = [
    {
      name: 'ひだまり街道', bossName: '番兵スズメバチ', travel: 8100, small: 10, big: 30,
      hp: { grunt: 3, elite: 30, giant: 150, boss: 650 },
      branches: [
        [700,  [['+', 5], 'm', 'g']],
        [1900, ['m', ['+', 5], 'm']],
        [2900, ['g', 'm', ['+', 7]]],
        [4100, ['m', 'g', 'm']],
        [5200, [['+', 10], 'm', 'g']],
        [6200, ['m', ['+', 15], 'm']],
        [7200, ['g', 'm', ['+', 15]]]
      ],
      weapons: [1350, 4650, 6700, 7750],
      specials: [[2200, 'elite'], [2500, 'elite'], [3300, 'giant'], [3700, 'elite'], [5600, 'elite']]
    },
    {
      name: 'れんげ峠', bossName: '鉄甲スズメバチ', travel: 8300, small: 30, big: 80,
      hp: { grunt: 6, elite: 60, giant: 300, boss: 2300 },
      branches: [
        [700,  ['m', ['+', 10], 'g']],
        [1900, ['g', 'm', ['+', 15]]],
        [2900, [['+', 20], 'g', 'm']],
        [4100, ['m', 'm', 'g']],
        [5200, ['g', ['+', 25], 'm']],
        [6200, ['m', 'g', ['+', 25]]],
        [7300, [['+', 30], 'm', 'g']]
      ],
      weapons: [1350, 4650, 6700, 7750],
      specials: [[2150, 'elite'], [2500, 'elite'], [3250, 'giant'], [3700, 'elite'], [5450, 'giant'], [5800, 'elite']]
    },
    {
      name: 'スズメバチ城', bossName: '女王スズメバチ', travel: 8500, small: 60, big: 150,
      hp: { grunt: 8, elite: 80, giant: 400, boss: 3900 },
      branches: [
        [700,  ['g', ['+', 20], 'm']],
        [1900, ['m', 'g', ['+', 30]]],
        [2900, [['+', 40], 'm', 'g']],
        [4100, ['g', 'm', 'm']],
        [5200, ['m', ['+', 50], 'g']],
        [6200, ['g', 'm', ['+', 50]]],
        [7300, ['m', ['+', 60], 'g']]
      ],
      weapons: [1350, 4650, 6700, 7750],
      specials: [[2150, 'elite'], [2500, 'giant'], [3250, 'elite'], [3700, 'giant'], [5450, 'elite'], [5800, 'giant']]
    }
  ];

  var GRUNT_SPACING = 230;
  var GRUNT_START = 450;

  function buildStage(index) {
    var def = STAGE_DEFS[index];
    var enemies = [];
    var row = 0;
    for (var at = GRUNT_START; at <= def.travel - 250; at += GRUNT_SPACING, row++) {
      var xs;
      switch (row % 6) {
        case 0: xs = [180]; break;
        case 1: xs = [100, 260]; break;
        case 2: xs = [80, 180, 280]; break;
        case 3: xs = [130, 230]; break;
        case 4: xs = [70 + (row * 37) % 220]; break;
        default: xs = [90, 270];
      }
      xs.forEach(function (x) { enemies.push(makeEnemy('grunt', def.hp.grunt, x, at)); });
    }
    // 精鋭・巨大は「群れと出会う地点 m」で指定し、雑魚の列の中に置く。
    // 出会う地点は分かれ道の外（＝左右に避けられる場所）になるよう決めてある。
    def.specials.forEach(function (sp, k) {
      var spAt = Math.round(sp[0] * (SCROLL_SPEED + ENEMY_WALK) / SCROLL_SPEED);
      enemies.push(makeEnemy(sp[1], def.hp[sp[1]], [180, 110, 250][k % 3], spAt));
    });
    enemies.sort(function (a, b) { return a.at - b.at; });
    var bossAt = def.travel + 450;
    var boss = makeEnemy('boss', def.hp.boss, 180, bossAt);
    enemies.push(boss);
    var branches = def.branches.map(function (b, i) {
      return {
        id: i, at: b[0], kind: 'gate', used: false, lane: -1,
        doors: b[1].map(function (d) {
          if (typeof d === 'string') return { kind: d === 'g' ? 'gold' : 'mystery', gate: null };
          return { kind: 'open', gate: { op: d[0], v: d[1] } };
        })
      };
    });
    def.weapons.forEach(function (wat, i) {
      branches.push({ id: 100 + i, at: wat, kind: 'weapon', used: false, lane: -1,
        doors: [{ kind: 'capsule' }, { kind: 'capsule' }, { kind: 'capsule' }] });
    });
    branches.sort(function (a, b) { return a.at - b.at; });
    return { index: index, name: def.name, bossName: def.bossName, travel: def.travel, small: def.small, big: def.big,
      bossAt: bossAt, boss: boss, enemies: enemies, branches: branches };
  }

  var nextEnemyId = 1;
  function makeEnemy(type, hp, x, at) {
    return { id: nextEnemyId++, type: type, hp: hp, maxHp: hp, x: x, at: at, r: ENEMY_TYPES[type].r, alive: true, hitT: 0 };
  }

  // ---------- 巣の強化 ----------
  function defaultMeta() { return { honey: 0, totalHoney: 0, start: 0, luck: 0, fever: 0, bestStage: 0 }; }
  function upgradeCost(meta, key) {
    var u = UPGRADES[key], lv = meta[key] || 0;
    return lv >= u.max ? null : u.cost[lv];
  }
  function buyUpgrade(meta, key) {
    var c = upgradeCost(meta, key);
    if (c == null || meta.honey < c) return false;
    meta.honey -= c; meta[key] = (meta[key] || 0) + 1;
    return true;
  }
  function startCountFor(meta) { return START_COUNT + 5 * ((meta && meta.start) || 0); }
  function feverTimeFor(meta) { return FEVER_BASE + 1.5 * ((meta && meta.fever) || 0); }
  /** 1 回遊んで得られるハチミツ: スコア/40 ＋ 進んだステージのボーナス */
  function honeyFor(score, stagesCleared) { return Math.floor(score / 40) + stagesCleared * 15; }
  function stars(count) { return count >= 200 ? 3 : count >= 60 ? 2 : 1; }

  // ---------- ゲーム状態 ----------
  function newGame(seed, meta) {
    var s = { score: 0, stageIndex: 0, seed: (seed == null ? 12345 : seed) >>> 0, meta: meta || defaultMeta() };
    s.rng = makeRng(s.seed);
    startStage(s, 0, startCountFor(s.meta), 'normal', 0);
    return s;
  }

  function startStage(s, index, count, weapon, score) {
    s.stageIndex = index;
    s.stage = buildStage(index);
    s.count = count; s.weapon = weapon; s.score = score;
    s.stageStart = { count: count, weapon: weapon, score: score };
    s.x = 180; s.dist = 0; s.time = 0; s.fireT = 0; s.bullets = [];
    s.laserOn = weapon === 'laser';
    s.phase = 'play'; s.bossMode = false; s.events = [];
    s.combo = 0; s.comboT = 0; s.maxCombo = s.maxCombo || 0; s.fever = 0;
    s.lockLane = -1;
    s.stun = 0;
    s.bf = { t: 0, cd: 1.5, idx: 0, phase: 1, warn: null, shots: [], pickups: [] };
    if (!s.rng) s.rng = makeRng(s.seed || 1);
    return s;
  }
  function retryStage(s) { var st = s.stageStart; return startStage(s, s.stageIndex, st.count, st.weapon, st.score); }
  function nextStage(s) {
    if (s.stageIndex + 1 >= STAGE_DEFS.length) return s;
    return startStage(s, s.stageIndex + 1, s.count, s.weapon, s.score);
  }
  function progress(s) { return Math.max(0, Math.min(1, s.dist / (s.stage.bossAt - (SWARM_Y - BOSS_HOLD_Y)))); }

  function isVisible(ey) { return ey >= VISIBLE_TOP; }
  function enemyScreenY(s, e) { return SWARM_Y - (e.at - s.dist); }

  /** いま壁の間（分かれ道の中）にいるか。いれば何番目の道か */
  function activeBranch(s) {
    var bs = s.stage.branches;
    for (var i = 0; i < bs.length; i++) {
      var b = bs[i];
      if (s.dist >= b.at - WALL_LEN && s.dist < b.at) return b;
    }
    return null;
  }

  function setTargetX(s, x) {
    var r = swarmRadius(s.count) * 0.6;
    var lo = ROAD_L + r, hi = ROAD_R - r;
    if (s.lockLane >= 0) { lo = LANES[s.lockLane][0] + LANE_MARGIN; hi = LANES[s.lockLane][1] - LANE_MARGIN; }
    s.x = Math.max(lo, Math.min(hi, x));
  }

  function step(s, dt, input) {
    s.events = [];
    if (s.phase !== 'play') return s.events;
    if (!(dt > 0)) return s.events;
    if (dt > MAX_DT) dt = MAX_DT;
    input = input || {};
    setTargetX(s, s.x + (input.dragDx || 0));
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
    var prevDist = s.dist;
    if (!s.bossMode) {
      s.dist += SCROLL_SPEED * dt;
      if (boss && boss.alive && enemyScreenY(s, boss) >= BOSS_HOLD_Y) {
        s.bossMode = true;
        s.dist = boss.at - (SWARM_Y - BOSS_HOLD_Y);
        s.events.push({ type: 'boss' });
      }
    }
    // コンボ・フィーバーの時間
    if (s.comboT > 0) { s.comboT -= dt; if (s.comboT <= 0) { if (s.combo >= 5) s.events.push({ type: 'comboEnd', combo: s.combo }); s.combo = 0; } }
    if (s.fever > 0) { s.fever -= dt; if (s.fever <= 0) { s.fever = 0; s.events.push({ type: 'feverEnd' }); } }
    for (var i = 0; i < st.enemies.length; i++) {
      var e = st.enemies[i];
      if (!e.alive) continue;
      if (e.hitT > 0) e.hitT -= dt;
      if (e.type === 'boss') { if (s.bossMode) e.at -= BOSS_SPEED * dt; }
      else e.at -= ENEMY_WALK * dt;
    }
    if (s.bossMode && boss && boss.alive) updateBossFight(s, dt, boss);
    // 分かれ道: 壁に入ったら道が決まり、抜けるまで出られない
    var ab = activeBranch(s);
    if (ab) {
      if (ab.lane < 0) { ab.lane = laneOf(s.x); s.events.push({ type: 'enterLane', branch: ab, lane: ab.lane }); }
      s.lockLane = ab.lane; setTargetX(s, s.x);
    } else s.lockLane = -1;
    for (i = 0; i < st.branches.length; i++) {
      var b = st.branches[i];
      if (b.used || !(prevDist < b.at && s.dist >= b.at)) continue;
      b.used = true;
      if (b.lane < 0) b.lane = laneOf(s.x);
      var door = b.doors[b.lane];
      if (b.kind === 'weapon') openCapsule(s, b, door);
      else openDoor(s, b, door);
      s.lockLane = -1;
    }
    fire(s, dt);
    moveBullets(s, dt);
    var sr = swarmRadius(s.count);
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
        e.alive = false; e.passed = true;
      }
    }
  }

  function openDoor(s, b, door) {
    var hidden = door.kind !== 'open';
    if (hidden) {
      var pool = doorPool(door.kind, s.stage.small, s.stage.big, s.meta.luck);
      var pick = rollPool(pool, s.rng());
      door.gate = { op: pick.op, v: pick.v };
      door.tag = pick.tag || null;
    }
    // 他の扉の中身も見せる（「あっちなら…！」と思わせる）
    b.doors.forEach(function (d) {
      if (d !== door && !d.gate) {
        var p = rollPool(doorPool(d.kind, s.stage.small, s.stage.big, s.meta.luck), s.rng());
        d.gate = { op: p.op, v: p.v }; d.tag = p.tag || null; d.ghost = true;
      }
    });
    var before = s.count;
    s.count = applyGate(s.count, door.gate);
    s.events.push({ type: 'gate', gate: door.gate, kind: door.kind, tag: door.tag, hidden: hidden,
      before: before, after: s.count, good: s.count >= before, lane: b.lane });
  }

  function openCapsule(s, b, door) {
    var w = rollWeapon(s.rng());
    door.weapon = w;
    b.doors.forEach(function (d) { if (d !== door) { d.weapon = rollWeapon(s.rng()); d.ghost = true; } });
    if (w === s.weapon) {
      var before = s.count;
      s.count = clampCount(s.count + SAME_WEAPON_BONUS);
      s.events.push({ type: 'weaponSame', weapon: w, before: before, after: s.count, lane: b.lane });
    } else {
      s.weapon = w; s.fireT = 0;
      s.events.push({ type: 'weapon', weapon: w, lane: b.lane });
    }
  }

  function lose(s, ratio) {
    // ボスの飛び道具では 0 にならない（0 になるのは接触だけ）
    var n = Math.max(1, Math.ceil(s.count * ratio));
    var before = s.count;
    s.count = Math.max(1, s.count - n);
    return before - s.count;
  }

  function bossPhase(boss) { var r = boss.hp / boss.maxHp; return r > 2 / 3 ? 1 : r > 1 / 3 ? 2 : 3; }

  function updateBossFight(s, dt, boss) {
    var bf = s.bf, by = enemyScreenY(s, boss);
    bf.t += dt;
    // 左右にゆれる（狙いを合わせる必要がある）
    boss.x = 180 + Math.sin(bf.t * (0.55 + bf.phase * 0.2)) * (50 + bf.phase * 15);
    var ph = bossPhase(boss);
    if (ph > bf.phase) {
      bf.phase = ph;
      var lane = Math.floor(s.rng() * 3);
      bf.pickups.push({ x: (LANES[lane][0] + LANES[lane][1]) / 2, y: by + 40, vy: 110 });
      s.events.push({ type: 'bossRage', phase: ph });
    }
    // 予告 → 針の雨
    if (bf.warn) {
      bf.warn.t -= dt;
      if (bf.warn.t <= 0) {
        var L = LANES[bf.warn.lane], sr = swarmRadius(s.count);
        var hit = s.x + sr * 0.3 > L[0] && s.x - sr * 0.3 < L[1];
        if (hit) { s.stun = Math.max(s.stun || 0, RAIN_STUN); s.events.push({ type: 'rainHit', lane: bf.warn.lane, lost: lose(s, RAIN_LOSS) }); }
        else s.events.push({ type: 'dodge', lane: bf.warn.lane });
        s.events.push({ type: 'rain', lane: bf.warn.lane });
        bf.warn = null;
      }
    }
    // 攻撃の選択
    bf.cd -= dt;
    if (bf.cd <= 0 && !bf.warn) {
      bf.cd = BOSS_CD[bf.phase - 1];
      var kind = BOSS_PATTERN[bf.idx++ % BOSS_PATTERN.length];
      if (kind === 'rain') {
        // 群れのいる道を狙うことが多いが、たまに外す
        var target = s.rng() < 0.7 ? laneOf(s.x) : Math.floor(s.rng() * 3);
        bf.warn = { lane: target, t: RAIN_WARN - (bf.phase - 1) * 0.15, max: RAIN_WARN - (bf.phase - 1) * 0.15 };
        s.events.push({ type: 'warn', lane: target });
      } else if (kind === 'aimed') {
        var n = bf.phase >= 3 ? 5 : 3;
        for (var k = 0; k < n; k++) {
          var tx = s.x + (k - (n - 1) / 2) * 42;
          var tTo = (SWARM_Y - by) / SHOT_SPEED;
          bf.shots.push({ x: boss.x, y: by + 30, vx: (tx - boss.x) / tTo, vy: SHOT_SPEED });
        }
        s.events.push({ type: 'bossShot', n: n });
      } else {
        for (var m = 0; m < 3 + bf.phase; m++) {
          var gx = Math.max(ROAD_L + 20, Math.min(ROAD_R - 20, boss.x + (m - (2 + bf.phase) / 2) * 40));
          var g = makeEnemy('grunt', STAGE_DEFS[s.stageIndex].hp.grunt * 2, gx, boss.at - 70 - (m % 2) * 30);
          s.stage.enemies.push(g);
        }
        s.events.push({ type: 'summon' });
      }
    }
    // 毒針
    var sr2 = swarmRadius(s.count), keep = [];
    for (var i = 0; i < bf.shots.length; i++) {
      var sh = bf.shots[i];
      sh.x += sh.vx * dt; sh.y += sh.vy * dt;
      if (Math.abs(sh.y - SWARM_Y) < 12 && Math.abs(sh.x - s.x) < sr2 * 0.7 + 6) {
        s.stun = Math.max(s.stun || 0, SHOT_STUN);
        s.events.push({ type: 'shotHit', x: sh.x, lost: lose(s, SHOT_LOSS) });
        continue;
      }
      if (sh.y < VIEW_H + 20) keep.push(sh);
    }
    bf.shots = keep;
    // 応援ハチの壺
    keep = [];
    for (i = 0; i < bf.pickups.length; i++) {
      var p = bf.pickups[i];
      p.y += p.vy * dt;
      if (Math.abs(p.y - SWARM_Y) < 22 && Math.abs(p.x - s.x) < sr2 + 18) {
        var before = s.count;
        s.count = clampCount(s.count + Math.ceil(s.count * PICKUP_BONUS) + 10);
        s.events.push({ type: 'pickup', x: p.x, gain: s.count - before });
        continue;
      }
      if (p.y < VIEW_H + 30) keep.push(p);
    }
    bf.pickups = keep;
  }

  function killEnemy(s, e, ey) {
    if (!e.alive) return;
    e.alive = false;
    var mul = s.fever > 0 ? FEVER_MUL : 1;
    s.score += e.maxHp * mul;
    s.combo += 1; s.comboT = COMBO_WINDOW;
    if (s.combo > s.maxCombo) s.maxCombo = s.combo;
    s.events.push({ type: 'kill', enemy: e, x: e.x, y: ey, combo: s.combo, mul: mul });
    if (s.fever <= 0 && s.combo > 0 && s.combo % FEVER_AT === 0) {
      s.fever = feverTimeFor(s.meta);
      s.events.push({ type: 'fever', time: s.fever });
    }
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
  function feverMul(s) { return s.fever > 0 ? FEVER_MUL : 1; }

  function fire(s, dt) {
    if (s.stun > 0) { s.stun -= dt; s.laserOn = false; return; }
    var w = WEAPONS[s.weapon];
    var fm = feverMul(s);
    if (s.weapon === 'laser') {
      s.laserOn = true;
      var dps = totalDps('laser', s.count) * fm;
      var hw = laserHalfWidth(s.count) * (fm > 1 ? 1.5 : 1);
      var es = s.stage.enemies;
      for (var i = 0; i < es.length; i++) {
        var e = es[i];
        if (!e.alive) continue;
        var ey = enemyScreenY(s, e);
        if (!isVisible(ey) || ey > SWARM_Y) continue;
        if (Math.abs(e.x - s.x) < e.r + hw) damage(s, e, dps * dt, ey);
      }
      return;
    }
    s.laserOn = false;
    s.fireT += dt;
    while (s.fireT >= w.interval - 1e-9) {
      s.fireT -= w.interval;
      var lanes = laneCount(s.count);
      var per = shotDamage(s.weapon, s.count) * fm / lanes;
      var offs = laneOffsets(lanes);
      for (var k = 0; k < lanes; k++) s.bullets.push({ x: s.x + offs[k], y: SWARM_Y - 18, dmg: per, weapon: s.weapon, fever: fm > 1 });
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
        if (!isVisible(ey)) continue;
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
      if (!isVisible(ey)) continue;
      var dx = e.x - center.x, dy = ey - cy;
      if (Math.sqrt(dx * dx + dy * dy) <= BLAST_RADIUS + e.r) damage(s, e, dmg * BLAST_RATIO, ey);
    }
    s.events.push({ type: 'explode', x: center.x, y: cy, r: BLAST_RADIUS });
  }

  // ---------- 保存（localStorage が無くても落ちない） ----------
  function loadBest(storage) {
    try { var v = parseInt(storage && storage.getItem('bunbun-best'), 10); return isFinite(v) ? v : 0; }
    catch (e) { return 0; }
  }
  function saveBest(storage, score) {
    var best = loadBest(storage);
    if (score > best) {
      try { storage && storage.setItem('bunbun-best', String(score)); } catch (e) { /* 続行 */ }
      return score;
    }
    return best;
  }
  function loadMeta(storage) {
    var m = defaultMeta();
    try {
      var raw = storage && storage.getItem('bunbun-meta');
      if (raw) { var o = JSON.parse(raw); for (var k in m) if (typeof o[k] === 'number' && isFinite(o[k])) m[k] = o[k]; }
    } catch (e) { /* 既定値で続行 */ }
    return m;
  }
  function saveMeta(storage, meta) {
    try { storage && storage.setItem('bunbun-meta', JSON.stringify(meta)); return true; } catch (e) { return false; }
  }

  return {
    VIEW_W: VIEW_W, VISIBLE_TOP: VISIBLE_TOP, isVisible: isVisible, VIEW_H: VIEW_H, ROAD_L: ROAD_L, ROAD_R: ROAD_R, SWARM_Y: SWARM_Y, LANES: LANES, WALL_LEN: WALL_LEN,
    SCROLL_SPEED: SCROLL_SPEED, ENEMY_WALK: ENEMY_WALK, BOSS_HOLD_Y: BOSS_HOLD_Y, BOSS_SPEED: BOSS_SPEED,
    MAX_DT: MAX_DT, MAX_COUNT: MAX_COUNT, START_COUNT: START_COUNT, BLAST_RADIUS: BLAST_RADIUS,
    WEAPONS: WEAPONS, GACHA_WEAPONS: GACHA_WEAPONS, SAME_WEAPON_BONUS: SAME_WEAPON_BONUS,
    ENEMY_TYPES: ENEMY_TYPES, STAGE_DEFS: STAGE_DEFS, GRUNT_SPACING: GRUNT_SPACING, UPGRADES: UPGRADES,
    COMBO_WINDOW: COMBO_WINDOW, RAIN_LOSS: RAIN_LOSS, RAIN_STUN: RAIN_STUN, SHOT_LOSS: SHOT_LOSS, BOSS_CD: BOSS_CD, bossPhase: bossPhase, FEVER_AT: FEVER_AT, FEVER_MUL: FEVER_MUL,
    makeRng: makeRng, meetDist: meetDist, clampCount: clampCount, applyGate: applyGate, gateLabel: gateLabel, isGoodGate: isGoodGate,
    totalDps: totalDps, laneCount: laneCount, shotDamage: shotDamage, displayHp: displayHp, resolveContact: resolveContact,
    swarmRadius: swarmRadius, laserHalfWidth: laserHalfWidth, laneOf: laneOf, doorPool: doorPool, rollPool: rollPool,
    rollWeapon: rollWeapon, buildStage: buildStage, activeBranch: activeBranch, progress: progress,
    newGame: newGame, startStage: startStage, retryStage: retryStage, nextStage: nextStage,
    enemyScreenY: enemyScreenY, setTargetX: setTargetX, step: step, damage: damage,
    defaultMeta: defaultMeta, upgradeCost: upgradeCost, buyUpgrade: buyUpgrade, startCountFor: startCountFor,
    feverTimeFor: feverTimeFor, honeyFor: honeyFor, stars: stars,
    loadBest: loadBest, saveBest: saveBest, loadMeta: loadMeta, saveMeta: saveMeta
  };
});
