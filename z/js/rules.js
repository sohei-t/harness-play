/* ぶんぶん大行進 — ルール側（描画・音・入力に依存しない計算部分）
 * ブラウザでは window.BZ、Node では module.exports として使う。乱数は使わない。 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BZ = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---- 定数 ----
  const W = 360, H = 640;
  const ROAD_L = 28, ROAD_R = 332, MID = 180;
  const SWARM_Y = 530;
  const SCROLL = 100;          // 道が流れる速さ px/s
  const SPAWN_Y = -40;
  const MAX_DT = 0.05;
  const MAX_COUNT = 999;
  const DPS_CAP = 200;
  const BULLET_SPEED = 720;
  const LASER_HALF = 14;
  const MOVE_SPEED = 900;      // 群れの横移動の最大速度 px/s

  const WEAPONS = {
    normal:     { name: 'ノーマル',   interval: 0.8, coef: 1.0 },
    machinegun: { name: 'マシンガン', interval: 0.1, coef: 1.5 },
    bazooka:    { name: 'バズーカ',   interval: 1.5, coef: 1.2, blastRadius: 70, blastRatio: 0.5 },
    laser:      { name: 'レーザー',   interval: 0,   coef: 1.0, continuous: true },
  };

  const ENEMY_TYPES = {
    minion: { name: '雑魚', hp: 4,   r: 12, speed: 30 },
    elite:  { name: '精鋭', hp: 40,  r: 17, speed: 22 },
    giant:  { name: '巨大', hp: 200, r: 30, speed: 14 },
    boss:   { name: 'ボス', hp: 0,   r: 58, speed: 0 },
  };

  // ---- 純粋な計算 ----
  const clampCount = n => Math.max(0, Math.min(MAX_COUNT, Math.floor(n)));
  const dps = (count, weapon) => WEAPONS[weapon].coef * Math.min(Math.max(count, 0), DPS_CAP);
  const laneCount = count => Math.min(7, 1 + Math.floor(Math.max(count, 0) / 20));
  const shotDamage = (count, weapon) => dps(count, weapon) * WEAPONS[weapon].interval;
  const laserDamage = (count, dt) => dps(count, 'laser') * dt;
  const displayHp = hp => Math.max(0, Math.ceil(hp - 1e-9));
  const swarmRadius = count => 10 + Math.sqrt(Math.min(Math.max(count, 1), 60)) * 3;

  function applyGate(count, gate) {
    let n = count;
    if (gate.op === 'add') n = count + gate.n;
    else if (gate.op === 'sub') n = count - gate.n;
    else if (gate.op === 'mul') n = count * gate.n;
    else if (gate.op === 'div') n = Math.floor(count / gate.n);
    return Math.max(1, clampCount(n));
  }
  function gateLabel(g) {
    return { add: '+', sub: '−', mul: '×', div: '÷' }[g.op] + g.n;
  }
  const isGoodGate = g => g.op === 'add' || g.op === 'mul';

  function collide(count, enemyHp) {
    const k = Math.min(count, displayHp(enemyHp));
    return { count: count - k, enemyHp: Math.max(0, displayHp(enemyHp) - k) };
  }

  function applyBlast(enemies, hitEnemy, dmg, radius) {
    const hits = [];
    for (const e of enemies) {
      if (e === hitEnemy || e.hp <= 0) continue;
      const dx = e.x - hitEnemy.x, dy = e.y - hitEnemy.y;
      if (dx * dx + dy * dy <= radius * radius) { e.hp -= dmg * WEAPONS.bazooka.blastRatio; hits.push(e); }
    }
    return hits;
  }

  function laserHits(enemies, x, swarmY) {
    return enemies.filter(e => e.y < swarmY && e.y + (e.r || 0) > -10 && Math.abs(e.x - x) < (e.r || 0) + LASER_HALF);
  }

  const clearBonus = count => count * 10;

  const BEST_KEY = 'bunbun-parade-best';
  function loadBest(storage) {
    try { const v = storage && parseInt(storage.getItem(BEST_KEY), 10); return Number.isFinite(v) ? v : 0; }
    catch (e) { return 0; }
  }
  function saveBest(storage, v) {
    try { if (storage && v > loadBest(storage)) storage.setItem(BEST_KEY, String(v)); } catch (e) { /* 無視 */ }
  }

  // ---- ステージ（固定配置。決まった式で並べるだけで乱数は使わない） ----
  const G = (op, n) => ({ op, n });
  function buildStage(cfg) {
    const enemies = [];
    const special = {};
    for (const [t, type] of cfg.specials) special[t.toFixed(1)] = type;
    let k = 0;
    for (let t = 1; t <= cfg.length - 2 + 1e-9; t = Math.round((t + cfg.minionGap) * 10) / 10) {
      // 3 体ずつ同じ列で縦に並び、列は決まった順で左右にずれる
      const col = Math.floor(k / 3);
      const x = ROAD_L + 34 + ((col * 103) % (ROAD_R - ROAD_L - 68));
      const type = special[t.toFixed(1)] || 'minion';
      enemies.push({ t, x, type });
      k++;
    }
    return {
      name: cfg.name, length: cfg.length, hpScale: cfg.hpScale,
      bossHp: cfg.bossHp, bossCreep: cfg.bossCreep,
      gates: cfg.gates.map(([t, l, r]) => ({ t, left: l, right: r })),
      items: cfg.items.map(([t, x, weapon]) => ({ t, x, weapon })),
      enemies,
    };
  }

  const STAGES = [
    buildStage({
      name: 'ひだまり花畑', length: 60, hpScale: 1, minionGap: 1.0, bossHp: 600, bossCreep: 16,
      gates: [[4, G('add', 10), G('sub', 5)], [12, G('div', 2), G('mul', 2)], [20, G('add', 15), G('sub', 10)],
        [28, G('sub', 15), G('add', 20)], [36, G('mul', 2), G('div', 2)], [44, G('add', 25), G('sub', 20)],
        [52, G('div', 2), G('add', 30)]],
      items: [[8, 100, 'machinegun'], [40, 260, 'bazooka']],
      specials: [[15, 'elite'], [27, 'elite'], [33, 'giant'], [46, 'elite']],
    }),
    buildStage({
      name: 'ゆうやけ果樹園', length: 64, hpScale: 1.5, minionGap: 0.9, bossHp: 1800, bossCreep: 16,
      gates: [[4, G('mul', 2), G('sub', 20)], [12, G('add', 30), G('div', 2)], [20, G('sub', 30), G('add', 25)],
        [28, G('mul', 2), G('sub', 40)], [36, G('div', 2), G('add', 40)], [44, G('add', 30), G('sub', 50)],
        [52, G('sub', 40), G('mul', 2)], [58, G('add', 40), G('div', 2)]],
      items: [[8, 260, 'laser'], [48, 100, 'machinegun']],
      specials: [[10.9, 'elite'], [22.6, 'elite'], [31.6, 'giant'], [40.6, 'elite'], [49.6, 'elite']],
    }),
    buildStage({
      name: 'よぞらの蜜蔵', length: 66, hpScale: 2, minionGap: 0.8, bossHp: 4000, bossCreep: 16,
      gates: [[4, G('add', 40), G('div', 2)], [12, G('sub', 60), G('mul', 2)], [20, G('mul', 2), G('sub', 80)],
        [28, G('div', 2), G('add', 60)], [36, G('add', 50), G('sub', 100)], [44, G('sub', 80), G('mul', 2)],
        [52, G('mul', 2), G('div', 2)], [60, G('add', 80), G('sub', 120)]],
      items: [[8, 100, 'bazooka'], [24, 260, 'laser'], [40, 180, 'machinegun']],
      specials: [[9.8, 'elite'], [20.2, 'elite'], [30.6, 'giant'], [42.6, 'elite'], [55.4, 'giant']],
    }),
  ];

  function validateStage(s) {
    const err = [];
    if (s.gates.length < 6) err.push('花ゲート 6 組未満');
    if (s.items.length < 2) err.push('武器アイテム 2 個未満');
    const cnt = ty => s.enemies.filter(e => e.type === ty).length;
    if (cnt('elite') < 3) err.push('精鋭 3 体未満');
    if (cnt('giant') < 1) err.push('巨大 1 体未満');
    if (!(s.bossHp > ENEMY_TYPES.giant.hp)) err.push('ボス HP が巨大以下');
    if (s.length < 50 || s.length > 75) err.push('道中の長さが範囲外');
    const ts = s.enemies.map(e => e.t).sort((a, b) => a - b);
    if (ts[0] > 3) err.push('開始 3 秒以内に敵がいない');
    for (let i = 1; i < ts.length; i++) if (ts[i] - ts[i - 1] >= 3) err.push(`敵の列が ${ts[i - 1]}s で途切れる`);
    if (s.length - ts[ts.length - 1] >= 3) err.push('ボス前に敵の列が途切れる');
    return err;
  }

  // ---- ラン（ステージをまたぐ持ち越し情報） ----
  function createRun() {
    return { stageIndex: 0, startCount: 10, startWeapon: 'normal', startScore: 0 };
  }
  const restartStage = run => ({ ...run });
  function nextRun(world) {
    return { stageIndex: world.stageIndex + 1, startCount: world.count, startWeapon: world.weapon, startScore: world.score };
  }

  function makeEnemy(type, x, y, hpScale = 1, bossHp = 0) {
    const T = ENEMY_TYPES[type];
    const hp = type === 'boss' ? bossHp : T.hp * hpScale;
    return { type, x, y, r: T.r, hp, maxHp: hp, flash: 0 };
  }

  function createWorld(run) {
    const stage = STAGES[run.stageIndex];
    return {
      stageIndex: run.stageIndex, stage, time: 0,
      x: MID, count: run.startCount, weapon: run.startWeapon, score: run.startScore,
      enemies: [], bullets: [], gates: [], items: [],
      ei: 0, gi: 0, ii: 0, bossSpawned: false, boss: null,
      fireTimer: 0.2, laserOn: false, status: 'play',
    };
  }

  // ---- 1 コマ進める。演出用のイベント配列を返す ----
  function stepWorld(w, dtIn, input) {
    const ev = [];
    if (w.status !== 'play') return ev;
    const dt = Math.min(Math.max(dtIn, 0), MAX_DT);
    const s = w.stage;
    w.time += dt;

    // 出現
    while (w.ei < s.enemies.length && s.enemies[w.ei].t <= w.time) {
      const d = s.enemies[w.ei++];
      w.enemies.push(makeEnemy(d.type, d.x, SPAWN_Y, s.hpScale));
    }
    while (w.gi < s.gates.length && s.gates[w.gi].t <= w.time) {
      const g = s.gates[w.gi++];
      w.gates.push({ y: SPAWN_Y, left: g.left, right: g.right, used: false });
    }
    while (w.ii < s.items.length && s.items[w.ii].t <= w.time) {
      const it = s.items[w.ii++];
      w.items.push({ x: it.x, y: SPAWN_Y, weapon: it.weapon, taken: false });
    }
    if (!w.bossSpawned && w.time >= s.length) {
      w.bossSpawned = true;
      w.boss = makeEnemy('boss', MID, -80, 1, s.bossHp);
      w.enemies.push(w.boss);
      ev.push({ type: 'boss' });
    }

    // 群れの移動（道の外に出ない）
    const sr = swarmRadius(w.count);
    const tx = Math.max(ROAD_L + sr, Math.min(ROAD_R - sr, input && Number.isFinite(input.x) ? input.x : w.x));
    const maxMove = MOVE_SPEED * dt;
    w.x += Math.max(-maxMove, Math.min(maxMove, tx - w.x));

    // 物の移動
    for (const g of w.gates) g.prevY = g.y, g.y += SCROLL * dt;
    for (const it of w.items) it.prevY = it.y, it.y += SCROLL * dt;
    for (const e of w.enemies) {
      e.flash = Math.max(0, e.flash - dt);
      if (e.type === 'boss') {
        e.y += (e.y < 150 ? SCROLL : s.bossCreep) * dt;
        const bm = 45 * dt; // ボスは群れのほうへゆっくり寄ってくる
        e.x += Math.max(-bm, Math.min(bm, w.x - e.x));
      } else e.y += (SCROLL + ENEMY_TYPES[e.type].speed) * dt;
    }

    // ゲート: 群れの高さを横切った瞬間に、群れのいる側だけ効く
    for (const g of w.gates) {
      if (g.used || !(g.prevY < SWARM_Y && g.y >= SWARM_Y)) continue;
      g.used = true;
      const side = w.x < MID ? 'left' : 'right';
      const gate = g[side];
      const before = w.count;
      w.count = applyGate(w.count, gate);
      g.chosen = side;
      ev.push({ type: 'gate', x: side === 'left' ? (ROAD_L + MID) / 2 : (MID + ROAD_R) / 2, y: SWARM_Y,
        text: gateLabel(gate), good: isGoodGate(gate), delta: w.count - before });
    }
    // 武器アイテム
    for (const it of w.items) {
      if (it.taken || !(it.prevY < SWARM_Y + 18 && it.y >= SWARM_Y - 18)) continue;
      if (Math.abs(it.x - w.x) > sr + 18) continue;
      if (it.weapon !== w.weapon) {
        it.taken = true;
        w.weapon = it.weapon;
        w.fireTimer = Math.min(w.fireTimer, 0.15);
        ev.push({ type: 'item', weapon: it.weapon, x: it.x, y: it.y });
      }
    }

    // 射撃
    const Wp = WEAPONS[w.weapon];
    w.laserOn = !!Wp.continuous;
    if (Wp.continuous) {
      const dmg = laserDamage(w.count, dt);
      for (const e of laserHits(w.enemies, w.x, SWARM_Y)) { e.hp -= dmg; e.flash = 0.06; }
      w.fireTimer = 0;
    } else {
      w.fireTimer -= dt;
      while (w.fireTimer <= 0) {
        w.fireTimer += Wp.interval;
        const lanes = laneCount(w.count);
        const per = shotDamage(w.count, w.weapon) / lanes;
        const spread = Math.min(sr * 2, 8 + lanes * 8);
        for (let i = 0; i < lanes; i++) {
          const ox = lanes === 1 ? 0 : -spread / 2 + (spread * i) / (lanes - 1);
          w.bullets.push({ x: w.x + ox, y: SWARM_Y - sr, dmg: per, weapon: w.weapon });
        }
        ev.push({ type: 'shot', weapon: w.weapon });
      }
    }

    // 弾の当たり（通り道全体で判定するのですり抜けない）
    const keep = [];
    for (const b of w.bullets) {
      const y0 = b.y;
      b.y -= BULLET_SPEED * dt;
      let hit = null, bestY = -Infinity;
      for (const e of w.enemies) {
        if (e.hp <= 0 || e.y + e.r < 0) continue; // 画面より上の敵には当たらない
        if (Math.abs(e.x - b.x) > e.r + 3) continue;
        if (e.y + e.r < b.y || e.y - e.r > y0) continue;
        if (e.y > bestY) { bestY = e.y; hit = e; }
      }
      if (hit) {
        hit.hp -= b.dmg; hit.flash = 0.08;
        ev.push({ type: 'hit', x: b.x, y: hit.y + hit.r * 0.6, weapon: b.weapon });
        if (b.weapon === 'bazooka') {
          applyBlast(w.enemies, hit, b.dmg, WEAPONS.bazooka.blastRadius).forEach(e => { e.flash = 0.08; });
          ev.push({ type: 'blast', x: hit.x, y: hit.y, r: WEAPONS.bazooka.blastRadius });
        }
      } else if (b.y > -20) keep.push(b);
    }
    w.bullets = keep;

    // 群れとの接触（相打ち）
    for (const e of w.enemies) {
      if (e.hp <= 0) continue;
      const touch = e.type === 'boss'
        ? e.y + e.r * 0.8 >= SWARM_Y - sr
        : Math.abs(e.y - SWARM_Y) < e.r + sr * 0.8 && Math.abs(e.x - w.x) < e.r + sr * 0.8;
      if (!touch) continue;
      const r = collide(w.count, e.hp);
      const lost = w.count - r.count;
      w.count = r.count;
      e.hp = r.enemyHp;
      e.flash = 0.1;
      ev.push({ type: 'contact', x: e.x, y: e.y, n: lost });
      if (w.count <= 0) break;
    }

    // 撃破と画面外
    const alive = [];
    for (const e of w.enemies) {
      if (e.hp <= 0) {
        w.score += Math.round(e.maxHp);
        ev.push({ type: 'kill', x: e.x, y: e.y, kind: e.type, r: e.r, hp: Math.round(e.maxHp) });
        continue;
      }
      if (e.y - e.r > H + 20) continue;
      alive.push(e);
    }
    w.enemies = alive;
    w.gates = w.gates.filter(g => g.y < H + 60);
    w.items = w.items.filter(i => !i.taken && i.y < H + 40);

    if (w.count <= 0) {
      w.count = 0; w.status = 'over';
      ev.push({ type: 'over' });
    } else if (w.boss && w.boss.hp <= 0) {
      w.status = 'clear';
      w.score += clearBonus(w.count);
      ev.push({ type: 'clear', bonus: clearBonus(w.count) });
    }
    return ev;
  }

  return {
    W, H, ROAD_L, ROAD_R, MID, SWARM_Y, SCROLL, MAX_DT, MAX_COUNT, LASER_HALF,
    WEAPONS, ENEMY_TYPES, STAGES,
    dps, laneCount, shotDamage, laserDamage, displayHp, swarmRadius,
    applyGate, gateLabel, isGoodGate, collide, applyBlast, laserHits,
    clearBonus, loadBest, saveBest,
    buildStage, validateStage, createRun, restartStage, nextRun,
    makeEnemy, createWorld, stepWorld,
  };
});
