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
  const FORK_LEN = 95;         // ？ゲートの手前で道が分かれる長さ（ここに入ると反対側へ渡れない）
  const REEL_STEP = 0.14;      // 武器ルーレットの絵柄が切り替わる間隔（秒）
  const MAX_LEVEL = 3;
  const COMBO_TIME = 3.0;      // この秒数のうちに次を倒すとコンボが続く
  const FEVER_EVERY = 25;      // コンボがこの数に届くたびにフィーバー
  const FEVER_TIME = 6;
  const BOSS_HOVER_Y = 150;
  const BOSS_BERSERK = 45;     // ボス戦がこの秒数を超えるとボスが突っ込んでくる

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

  // ---- 中毒性まわり（コンボ・武器レベル・はちみつショップ） ----
  const levelMult = lv => 1 + 0.35 * (Math.max(1, Math.min(MAX_LEVEL, lv)) - 1);
  const comboMult = combo => 1 + Math.min(2, Math.floor(Math.max(0, combo) / 10) * 0.25);
  const honeyFor = score => Math.floor(Math.max(0, score) / 60);

  const UPGRADES = {
    troops: { name: 'はじめの仲間 +5', max: 5, cost: lv => 30 + lv * 30 },
    power:  { name: '針の強さ +10%',   max: 5, cost: lv => 40 + lv * 40 },
    luck:   { name: 'ガチャ運アップ',   max: 3, cost: lv => 60 + lv * 60 },
  };
  const META_KEY = 'bunbun-parade-meta';
  const emptyMeta = () => ({ honey: 0, troops: 0, power: 0, luck: 0 });
  function loadMeta(storage) {
    const m = emptyMeta();
    try {
      const raw = storage && storage.getItem(META_KEY);
      const o = raw ? JSON.parse(raw) : null;
      if (o && typeof o === 'object') for (const k in m) {
        const v = Math.floor(Number(o[k]));
        if (Number.isFinite(v) && v >= 0) m[k] = k === 'honey' ? v : Math.min(v, UPGRADES[k].max);
      }
    } catch (e) { /* 壊れていたら最初から */ }
    return m;
  }
  function saveMeta(storage, meta) {
    try { if (storage) storage.setItem(META_KEY, JSON.stringify(meta)); } catch (e) { /* 無視 */ }
  }
  function buyUpgrade(meta, key) {
    const U = UPGRADES[key];
    if (!U || meta[key] >= U.max) return null;
    const c = U.cost(meta[key]);
    if (meta.honey < c) return null;
    return { ...meta, honey: meta.honey - c, [key]: meta[key] + 1 };
  }

  // ---- 決まった種から作る擬似乱数（ガチャ用。種が同じなら結果も同じ） ----
  function rand(w) {
    let t = (w.seed = (w.seed + 0x6D2B79F5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  // ？ゲートの中身を引く。基本は当たり 1 枚＋ハズレ 1 枚、まれに両方当たり
  function rollMystery(w) {
    // 数は今の匹数に合わせて決める（序盤でも終盤でも同じくらいの重さになる）
    const luck = w.luck || 0, c = Math.max(10, w.count), harsh = w.stageIndex > 0;
    const num = (lo, hi) => Math.max(5, Math.round(c * (lo + rand(w) * (hi - lo)) / 5) * 5);
    const good = () => { const r = rand(w); return r < 0.1 + luck * 0.05 ? G('mul', 3) : r < 0.4 ? G('mul', 2) : G('add', num(0.5, 1.0)); };
    const bad = () => {
      const r = rand(w);
      if (!harsh) return G('sub', num(0.15, 0.3)); // 最初のステージのハズレは軽め
      return r < 0.1 ? G('div', 3) : r < 0.35 ? G('div', 2) : G('sub', num(0.25, 0.5));
    };
    const pair = rand(w) < 0.12 + luck * 0.06 ? [good(), good()] : [good(), bad()];
    if (rand(w) < 0.5) pair.reverse();
    return { left: pair[0], right: pair[1] };
  }
  function reelWeapon(r, time) { return r.order[Math.floor(time / REEL_STEP) % r.order.length]; }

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
      gates: cfg.gates.map(([t, l, r]) => (l === '?' ? { t, mystery: true } : { t, left: l, right: r })),
      items: (cfg.items || []).map(([t, x, weapon]) => ({ t, x, weapon })),
      roulettes: (cfg.roulettes || []).map(t => ({ t })),
      enemies,
    };
  }

  const STAGES = [
    buildStage({
      name: 'ひだまり花畑', length: 60, hpScale: 1, minionGap: 1.0, bossHp: 600, bossCreep: 16,
      gates: [[4, G('add', 10), G('sub', 5)], [12, '?'], [20, G('add', 15), G('sub', 10)],
        [28, '?'], [36, G('mul', 2), G('div', 2)], [44, '?'],
        [52, G('div', 2), G('add', 30)]],
      roulettes: [8, 40],
      specials: [[15, 'elite'], [27, 'elite'], [33, 'elite'], [47, 'giant']],
    }),
    buildStage({
      name: 'ゆうやけ果樹園', length: 64, hpScale: 1.5, minionGap: 0.9, bossHp: 1800, bossCreep: 16,
      gates: [[4, G('mul', 2), G('sub', 20)], [12, '?'], [20, G('sub', 30), G('add', 25)],
        [28, '?'], [36, G('div', 2), G('add', 40)], [44, '?'],
        [52, G('sub', 40), G('mul', 2)], [58, '?']],
      roulettes: [8, 32, 48],
      specials: [[10.9, 'elite'], [22.6, 'elite'], [31.6, 'giant'], [40.6, 'elite'], [49.6, 'elite']],
    }),
    buildStage({
      name: 'よぞらの蜜蔵', length: 66, hpScale: 2, minionGap: 0.8, bossHp: 3000, bossCreep: 16,
      gates: [[4, G('add', 40), G('div', 2)], [12, '?'], [20, G('mul', 2), G('sub', 80)],
        [28, '?'], [36, G('add', 50), G('sub', 100)], [44, '?'],
        [52, G('mul', 2), G('div', 2)], [60, '?']],
      roulettes: [8, 24, 40],
      specials: [[9.8, 'elite'], [20.2, 'elite'], [30.6, 'giant'], [42.6, 'elite'], [55.4, 'giant']],
    }),
  ];

  function validateStage(s) {
    const err = [];
    if (s.gates.length < 6) err.push('花ゲート 6 組未満');
    if (s.items.length + s.roulettes.length < 2) err.push('武器アイテム 2 個未満');
    if (!s.gates.some(g => g.mystery)) err.push('？ゲートがない');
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
  const baseLevels = () => ({ normal: 1, machinegun: 1, bazooka: 1, laser: 1 });
  function createRun(meta, seed) {
    const m = meta || emptyMeta();
    return {
      stageIndex: 0, startCount: 10 + 5 * (m.troops || 0), startWeapon: 'normal', startScore: 0,
      startLevels: baseLevels(), power: 1 + 0.1 * (m.power || 0), luck: m.luck || 0,
      seed: Number.isFinite(seed) ? seed | 0 : 12345,
    };
  }
  const restartStage = (run, seed) => ({ ...run, startLevels: { ...run.startLevels }, seed: Number.isFinite(seed) ? seed | 0 : run.seed });
  function nextRun(world) {
    return {
      stageIndex: world.stageIndex + 1, startCount: world.count, startWeapon: world.weapon, startScore: world.score,
      startLevels: { ...world.levels }, power: world.power, luck: world.luck, seed: (world.seed ^ 0x9e3779b9) | 0,
    };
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
      levels: { ...baseLevels(), ...(run.startLevels || {}) },
      power: run.power || 1, luck: run.luck || 0, seed: Number.isFinite(run.seed) ? run.seed : 12345,
      enemies: [], bullets: [], gates: [], items: [], roulettes: [], stings: [],
      ei: 0, gi: 0, ii: 0, ri: 0, bossSpawned: false, boss: null, bossTime: 0,
      combo: 0, comboT: 0, maxCombo: 0, fever: 0, kills: 0,
      fireTimer: 0.2, laserOn: false, status: 'play',
    };
  }

  // ---- ボスの行動（突撃・針の雨・手下呼び・怒り・最後の突進） ----
  const BOSS_PATTERN = ['volley', 'charge', 'volley', 'summon', 'charge'];
  function stingLoss(count) { return Math.max(1, Math.ceil(count * 0.04)); }
  function slamLoss(count) { return Math.ceil(count * 0.2) + 5; }

  function stepBoss(w, e, dt, ev) {
    const s = w.stage;
    w.bossTime += dt;
    if (!e.enraged && e.hp <= e.maxHp * 0.5) {
      e.enraged = true;
      ev.push({ type: 'enrage', x: e.x, y: e.y });
    }
    if (e.phase !== 'berserk' && w.bossTime >= BOSS_BERSERK && (e.phase === 'idle' || e.phase === 'stun')) {
      e.phase = 'berserk';
      ev.push({ type: 'berserk' });
    }
    e.stun = Math.max(0, (e.stun || 0) - dt);
    const sway = (tx, sp) => { const m = sp * dt; e.x += Math.max(-m, Math.min(m, tx - e.x)); };
    const clampX = x => Math.max(ROAD_L + e.r * 0.6, Math.min(ROAD_R - e.r * 0.6, x));
    switch (e.phase) {
      case 'enter':
        e.y += SCROLL * 1.4 * dt;
        if (e.y >= BOSS_HOVER_Y) { e.y = BOSS_HOVER_Y; e.phase = 'idle'; e.atkT = 1.6; }
        break;
      case 'idle': {
        sway(clampX(w.x + Math.sin(w.bossTime * 1.3) * 60), e.enraged ? 90 : 60);
        e.y += (BOSS_HOVER_Y + Math.sin(w.bossTime * 2) * 8 - e.y) * Math.min(1, dt * 4);
        e.atkT -= dt;
        if (e.atkT > 0) break;
        const kind = BOSS_PATTERN[e.pat++ % BOSS_PATTERN.length];
        if (kind === 'volley') {
          const n = e.enraged ? 7 : 5, sp = e.enraged ? 250 : 210;
          const base = Math.atan2(SWARM_Y - e.y, w.x - e.x);
          for (let i = 0; i < n; i++) {
            const a = base + (i - (n - 1) / 2) * 0.16;
            w.stings.push({ x: e.x, y: e.y + e.r * 0.8, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp });
          }
          ev.push({ type: 'bossAtk', kind: 'volley', x: e.x, y: e.y });
          e.atkT = e.enraged ? 1.7 : 2.6;
        } else if (kind === 'charge') {
          e.phase = 'aim'; e.aimT = e.enraged ? 0.8 : 1.1; e.aimMax = e.aimT; e.aimX = clampX(w.x);
          ev.push({ type: 'warn', x: e.aimX });
        } else {
          const n = e.enraged ? 5 : 4;
          for (let i = 0; i < n; i++) {
            const x = ROAD_L + 40 + (ROAD_R - ROAD_L - 80) * (i / (n - 1));
            w.enemies.push(makeEnemy('minion', x, e.y + 10, s.hpScale * 1.5));
          }
          ev.push({ type: 'bossAtk', kind: 'summon', x: e.x, y: e.y });
          e.atkT = e.enraged ? 1.6 : 2.4;
        }
        break;
      }
      case 'aim':
        e.aimT -= dt;
        // 前半は狙いを合わせ、後半は狙いを固定（ここで逃げれば避けられる）
        if (e.aimT > e.aimMax * 0.45) e.aimX = clampX(e.aimX + Math.max(-200 * dt, Math.min(200 * dt, w.x - e.aimX)));
        sway(e.aimX, 260);
        e.y -= 20 * dt;
        if (e.aimT <= 0) { e.phase = 'charge'; e.x = e.aimX; }
        break;
      case 'charge': {
        e.y += 620 * dt;
        const sr = swarmRadius(w.count);
        if (e.y >= SWARM_Y - sr - e.r * 0.4) {
          if (Math.abs(w.x - e.x) < e.r * 0.75 + sr * 0.5) {
            const lost = Math.min(w.count, slamLoss(w.count));
            w.count -= lost;
            ev.push({ type: 'contact', x: w.x, y: SWARM_Y, n: lost });
            ev.push({ type: 'slam', x: e.x, y: e.y, hit: true });
            e.phase = 'return';
          } else {
            e.phase = 'stun'; e.stun = 1.8;
            ev.push({ type: 'slam', x: e.x, y: e.y, hit: false });
            ev.push({ type: 'chance', x: e.x, y: e.y });
          }
        }
        break;
      }
      case 'stun':
        if (e.stun <= 0) e.phase = 'return';
        break;
      case 'return':
        e.y -= 300 * dt;
        if (e.y <= BOSS_HOVER_Y) { e.y = BOSS_HOVER_Y; e.phase = 'idle'; e.atkT = e.enraged ? 1.0 : 1.6; }
        break;
      case 'berserk':
        sway(clampX(w.x), 45);
        e.y += s.bossCreep * 2 * dt;
        break;
    }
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
      if (g.mystery) w.gates.push({ y: SPAWN_Y, ...rollMystery(w), mystery: true, used: false });
      else w.gates.push({ y: SPAWN_Y, left: g.left, right: g.right, used: false });
    }
    while (w.ii < s.items.length && s.items[w.ii].t <= w.time) {
      const it = s.items[w.ii++];
      w.items.push({ x: it.x, y: SPAWN_Y, weapon: it.weapon, taken: false });
    }
    while (w.ri < s.roulettes.length && s.roulettes[w.ri].t <= w.time) {
      w.ri++;
      const order = Object.keys(WEAPONS);
      for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rand(w) * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
      w.roulettes.push({ y: SPAWN_Y, order, used: false });
    }
    if (!w.bossSpawned && w.time >= s.length) {
      w.bossSpawned = true;
      w.boss = makeEnemy('boss', MID, -80, 1, s.bossHp);
      Object.assign(w.boss, { phase: 'enter', atkT: 0, pat: 0, stun: 0, enraged: false });
      w.enemies.push(w.boss);
      ev.push({ type: 'boss' });
    }

    // 群れの移動（道の外に出ない。？ゲートの分かれ道に入ったら反対側へ渡れない）
    const sr = swarmRadius(w.count);
    let tx = Math.max(ROAD_L + sr, Math.min(ROAD_R - sr, input && Number.isFinite(input.x) ? input.x : w.x));
    for (const g of w.gates) {
      if (!g.mystery || g.used || g.y < SWARM_Y - FORK_LEN || g.y >= SWARM_Y) continue;
      if (!g.lock) { g.lock = w.x < MID ? 'left' : 'right'; ev.push({ type: 'fork', side: g.lock }); }
      tx = g.lock === 'left' ? Math.min(tx, MID - 10) : Math.max(tx, MID + 10);
    }
    const maxMove = MOVE_SPEED * dt;
    w.x += Math.max(-maxMove, Math.min(maxMove, tx - w.x));

    // 物の移動
    for (const g of w.gates) g.prevY = g.y, g.y += SCROLL * dt;
    for (const it of w.items) it.prevY = it.y, it.y += SCROLL * dt;
    for (const r of w.roulettes) r.prevY = r.y, r.y += SCROLL * dt;
    for (const e of w.enemies) {
      e.flash = Math.max(0, e.flash - dt);
      if (e.type === 'boss') stepBoss(w, e, dt, ev);
      else e.y += (SCROLL + ENEMY_TYPES[e.type].speed) * dt;
    }

    // ゲート: 群れの高さを横切った瞬間に、群れのいる側だけ効く
    for (const g of w.gates) {
      if (g.used || !(g.prevY < SWARM_Y && g.y >= SWARM_Y)) continue;
      g.used = true;
      const side = g.lock || (w.x < MID ? 'left' : 'right');
      const other = side === 'left' ? 'right' : 'left';
      const gate = g[side];
      const before = w.count;
      w.count = applyGate(w.count, gate);
      g.chosen = side;
      // 選ばなかった側の中身も見せる（惜しい！の気持ちを作る）
      const missed = applyGate(before, g[other]);
      ev.push({ type: 'gate', x: side === 'left' ? (ROAD_L + MID) / 2 : (MID + ROAD_R) / 2, y: SWARM_Y,
        text: gateLabel(gate), good: isGoodGate(gate), delta: w.count - before, mystery: !!g.mystery,
        jackpot: gate.op === 'mul' && gate.n >= 3,
        otherX: other === 'left' ? (ROAD_L + MID) / 2 : (MID + ROAD_R) / 2, otherText: gateLabel(g[other]),
        regret: missed > w.count });
    }
    // 武器ルーレット: 道幅いっぱいなので必ずくぐる。くぐった瞬間の絵柄が当たり
    for (const r of w.roulettes) {
      if (r.used || !(r.prevY < SWARM_Y && r.y >= SWARM_Y)) continue;
      r.used = true;
      const wp = reelWeapon(r, w.time);
      r.result = wp;
      let up = false;
      if (wp === w.weapon) {
        if (w.levels[wp] < MAX_LEVEL) { w.levels[wp]++; up = true; }
      } else { w.weapon = wp; w.fireTimer = Math.min(w.fireTimer, 0.15); }
      ev.push({ type: 'roulette', weapon: wp, level: w.levels[wp], up, x: w.x, y: SWARM_Y - 40 });
    }
    // 武器アイテム（固定配置のもの）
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

    // コンボとフィーバーの時間
    if (w.comboT > 0) { w.comboT -= dt; if (w.comboT <= 0) { w.comboT = 0; w.combo = 0; } }
    if (w.fever > 0) w.fever = Math.max(0, w.fever - dt);

    // 射撃（武器レベル・ショップ強化・フィーバーで倍率がかかる）
    const Wp = WEAPONS[w.weapon];
    const mult = w.power * levelMult(w.levels[w.weapon]) * (w.fever > 0 ? 1.5 : 1);
    const bossMult = e => (e.type === 'boss' && e.stun > 0 ? 2 : 1);
    w.laserOn = !!Wp.continuous;
    if (Wp.continuous) {
      const dmg = laserDamage(w.count, dt) * mult;
      for (const e of laserHits(w.enemies, w.x, SWARM_Y)) { e.hp -= dmg * bossMult(e); e.flash = 0.06; }
      w.fireTimer = 0;
    } else {
      w.fireTimer -= dt;
      const interval = Wp.interval * (w.fever > 0 ? 0.6 : 1);
      while (w.fireTimer <= 0) {
        w.fireTimer += interval;
        const lanes = laneCount(w.count);
        const per = shotDamage(w.count, w.weapon) * mult / lanes;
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
        hit.hp -= b.dmg * bossMult(hit); hit.flash = 0.08;
        ev.push({ type: 'hit', x: b.x, y: hit.y + hit.r * 0.6, weapon: b.weapon, crit: bossMult(hit) > 1 });
        if (b.weapon === 'bazooka') {
          applyBlast(w.enemies, hit, b.dmg, WEAPONS.bazooka.blastRadius).forEach(e => { e.flash = 0.08; });
          ev.push({ type: 'blast', x: hit.x, y: hit.y, r: WEAPONS.bazooka.blastRadius });
        }
      } else if (b.y > -20) keep.push(b);
    }
    w.bullets = keep;

    // ボスの針
    const keepS = [];
    for (const st of w.stings) {
      st.x += st.vx * dt; st.y += st.vy * dt;
      const dx = st.x - w.x, dy = st.y - SWARM_Y, rr = sr * 0.85 + 5;
      if (dx * dx + dy * dy < rr * rr && w.count > 0) {
        const lost = Math.min(w.count, stingLoss(w.count));
        w.count -= lost;
        ev.push({ type: 'contact', x: st.x, y: st.y, n: lost, sting: true });
        continue;
      }
      if (st.y < H + 20 && st.x > -20 && st.x < W + 20) keepS.push(st);
    }
    w.stings = keepS;

    // 群れとの接触（相打ち）。ボスは最後の突進のときだけ道幅いっぱいでぶつかる
    for (const e of w.enemies) {
      if (e.hp <= 0 || w.count <= 0) continue;
      let touch;
      if (e.type === 'boss') touch = e.phase === 'berserk' && e.y + e.r * 0.8 >= SWARM_Y - sr;
      else touch = Math.abs(e.y - SWARM_Y) < e.r + sr * 0.8 && Math.abs(e.x - w.x) < e.r + sr * 0.8;
      if (!touch) continue;
      const r = collide(w.count, e.hp);
      const lost = w.count - r.count;
      w.count = r.count;
      e.hp = r.enemyHp;
      e.flash = 0.1;
      ev.push({ type: 'contact', x: e.x, y: e.y, n: lost });
    }

    // 撃破と画面外（撃破はコンボを伸ばし、コンボ倍率でスコアが増える）
    const alive = [];
    for (const e of w.enemies) {
      if (e.hp <= 0) {
        const m = comboMult(w.combo);
        w.combo++; w.comboT = COMBO_TIME; w.kills++;
        if (w.combo > w.maxCombo) w.maxCombo = w.combo;
        const pts = Math.round(e.maxHp * m);
        w.score += pts;
        ev.push({ type: 'kill', x: e.x, y: e.y, kind: e.type, r: e.r, hp: pts, combo: w.combo });
        if (w.combo % FEVER_EVERY === 0) { w.fever = FEVER_TIME; ev.push({ type: 'fever' }); }
        continue;
      }
      if (e.y - e.r > H + 20) continue;
      alive.push(e);
    }
    w.enemies = alive;
    w.gates = w.gates.filter(g => g.y < H + 60);
    w.items = w.items.filter(i => !i.taken && i.y < H + 40);
    w.roulettes = w.roulettes.filter(r => r.y < H + 60);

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
    FORK_LEN, REEL_STEP, MAX_LEVEL, COMBO_TIME, FEVER_EVERY, FEVER_TIME, BOSS_BERSERK, BOSS_HOVER_Y,
    WEAPONS, ENEMY_TYPES, STAGES, UPGRADES,
    levelMult, comboMult, honeyFor, loadMeta, saveMeta, buyUpgrade, emptyMeta, rollMystery, reelWeapon, stingLoss, slamLoss,
    dps, laneCount, shotDamage, laserDamage, displayHp, swarmRadius,
    applyGate, gateLabel, isGoodGate, collide, applyBlast, laserHits,
    clearBonus, loadBest, saveBest,
    buildStage, validateStage, createRun, restartStage, nextRun,
    makeEnemy, createWorld, stepWorld,
  };
});
