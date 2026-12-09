/* js/rules/formulas.js — BB.formulas（火力・列数・ゲート・接触・当たり判定・数の補助。すべて純関数） */
(function (root) {
  'use strict';
  var IS_NODE = typeof module === 'object' && module !== null && typeof module.exports === 'object';
  var BB = IS_NODE ? null : (root.BB = root.BB || {});
  function dep(name, path) { return IS_NODE ? require(path) : BB[name]; }

  var config = dep('config', './config.js');

  var EPS = config.EPS;
  var INF = Infinity;

  // ---------------------------------------------------------------- 火力（SPEC §6.6, §6.7）

  /** 1 秒あたりの総ダメージ。fm はフィーバー倍率（省略時 1。SPEC §6.6） */
  function dps(weaponId, n, fm) {
    if (!(n > 0)) return 0;
    return config.WEAPONS[weaponId].coef * Math.min(n, config.FIRE_CAP_COUNT) * (fm === undefined ? 1 : fm);
  }

  function lanes(n) {
    return Math.min(config.LANE_MAX, 1 + Math.floor(n / config.LANE_STEP));
  }

  /** 弾系: 1 回の発射の合計。レーザー: 1 ステップ・線上の 1 体あたり */
  function shotDamage(weaponId, n) {
    var w = config.WEAPONS[weaponId];
    if (w.interval === null) return dps(weaponId, n) * config.STEP;
    return dps(weaponId, n) * w.interval;
  }

  /** 弾系: 列で等分。レーザー: 割らない */
  function bulletDamage(weaponId, n) {
    var w = config.WEAPONS[weaponId];
    if (w.interval === null) return shotDamage(weaponId, n);
    return shotDamage(weaponId, n) / lanes(n);
  }

  function laneOffsets(n) {
    var L = lanes(n);
    var out = [];
    for (var i = 0; i < L; i++) out.push((i - (L - 1) / 2) * config.LANE_SPACING);
    return out;
  }

  function beamWidth(n) {
    var w = config.WEAPONS.laser;
    return w.beamWidthBase + w.beamWidthPerLane * (lanes(n) - 1);
  }

  // ---------------------------------------------------------------- 群れ・数

  function swarmRadius(n) {
    var m = n < 1 ? 1 : n;
    return Math.min(config.SWARM_R_MAX, config.SWARM_R_MIN + config.SWARM_R_LOGK * Math.log10(m));
  }

  function clampSwarmX(x, n) {
    var r = swarmRadius(n);
    var lo = config.ROAD_LEFT + r;
    var hi = config.ROAD_RIGHT - r;
    return x < lo ? lo : (x > hi ? hi : x);
  }

  function clampCount(n) { return Math.min(config.MAX_COUNT, n); }

  function drawCount(n) { return Math.min(n, config.MAX_DRAWN_BEES); }

  /** ゲートの 5 式（増加は 999 で切り捨て、減少は 1 で止める） */
  function applyGate(n, gate) {
    switch (gate.op) {
      case '+': return clampCount(n + gate.n);
      case 'x2': return clampCount(n * 2);
      case 'x3': return clampCount(n * 3);
      case '-': return Math.max(1, n - gate.n);
      case '/2': return Math.max(1, Math.floor(n / 2));
      default: return n;
    }
  }

  function displayHp(hp) {
    if (!(hp > 0)) return 0;
    var c = Math.ceil(hp - EPS);
    return c < 1 ? 1 : c;
  }

  function displayScore(score) { return Math.floor(score); }

  function stageBonus(n) { return n * 10; }

  /** 相打ち: min(数, 表示 HP) を双方から同時に引く。
   *  表示 HP（displayHp）と引く量 k は同じ丸め規則。残りが EPS 以下なら撃破（接触は 1 回で決着。G2 F-02） */
  function contact(n, hp) {
    var k = Math.min(n, displayHp(hp));
    var left = hp - k;
    return { k: k, count: n - k, hp: left, killed: left <= EPS };
  }

  // ---------------------------------------------------------------- 当たり判定

  function circleOverlapsCircle(ax, ay, ar, bx, by, br) {
    var dx = ax - bx, dy = ay - by, r = ar + br;
    return dx * dx + dy * dy <= r * r + EPS;
  }

  /** 相対位置 d0 + s * v (s ∈ [0,1]) が半径 R の円に最初に入る s。入らなければ Infinity */
  function firstEntry(d0x, d0y, vx, vy, R) {
    var c = d0x * d0x + d0y * d0y - R * R;
    if (c <= EPS) return 0;
    var a = vx * vx + vy * vy;
    if (a < 1e-18) return INF;
    var b = d0x * vx + d0y * vy;
    if (b >= 0) return INF; // 離れていく
    var disc = b * b - a * c;
    if (disc < -1e-9 * Math.max(1, b * b)) return INF;
    var s = (-b - Math.sqrt(disc > 0 ? disc : 0)) / a;
    if (s > 1 + EPS) return INF;
    return s < 0 ? 0 : (s > 1 ? 1 : s);
  }

  /** 円 A（a0→a1, ra）と円 B（b0→b1, rb）が 1 ステップ中に触れるか（SPEC §6.10） */
  function sweptCircleHitsCircle(a0x, a0y, a1x, a1y, ra, b0x, b0y, b1x, b1y, rb) {
    var s = firstEntry(a0x - b0x, a0y - b0y, (a1x - a0x) - (b1x - b0x), (a1y - a0y) - (b1y - b0y), ra + rb);
    return s === INF ? { hit: false, s: INF } : { hit: true, s: s };
  }

  /** 線分 p(s) = p0 + s*v が軸平行の箱 [x0,x1]×[y0,y1] に最初に入る s（スラブ法）。入らなければ Infinity */
  function firstEntryBox(px, py, vx, vy, x0, x1, y0, y1) {
    var tmin = 0, tmax = 1;
    if (Math.abs(vx) < 1e-12) {
      if (px < x0 - EPS || px > x1 + EPS) return INF;
    } else {
      var ta = (x0 - px) / vx, tb = (x1 - px) / vx;
      if (ta > tb) { var tt = ta; ta = tb; tb = tt; }
      if (ta > tmin) tmin = ta;
      if (tb < tmax) tmax = tb;
      if (tmin > tmax + EPS) return INF;
    }
    if (Math.abs(vy) < 1e-12) {
      if (py < y0 - EPS || py > y1 + EPS) return INF;
    } else {
      var ua = (y0 - py) / vy, ub = (y1 - py) / vy;
      if (ua > ub) { var uu = ua; ua = ub; ub = uu; }
      if (ua > tmin) tmin = ua;
      if (ub < tmax) tmax = ub;
      if (tmin > tmax + EPS) return INF;
    }
    return tmin < 0 ? 0 : tmin;
  }

  /** 円（c0→c1, 半径 r）が、中心 (ROAD_CENTER, y) が boss0y→boss1y と動くボスの矩形に 1 ステップ中に触れるか */
  function sweptCircleHitsBoss(c0x, c0y, c1x, c1y, r, boss0y, boss1y) {
    var hw = (config.ROAD_RIGHT - config.ROAD_LEFT) / 2;
    var hh = config.BOSS.halfHeight;
    // 相対線分 e(s) = (c0 - boss0) + s * ((c1 - c0) - (0, boss1 - boss0))
    var px = c0x - config.ROAD_CENTER, py = c0y - boss0y;
    var vx = c1x - c0x, vy = (c1y - c0y) - (boss1y - boss0y);
    // 矩形を r だけ膨らませた形（角が丸い）= 2 つの箱 + 4 つの角の円の和集合。最初に入る s は各形の最小
    var best = firstEntryBox(px, py, vx, vy, -hw - r, hw + r, -hh, hh);
    var s2 = firstEntryBox(px, py, vx, vy, -hw, hw, -hh - r, hh + r);
    if (s2 < best) best = s2;
    for (var i = 0; i < 4; i++) {
      var cx = (i & 1) ? hw : -hw;
      var cy = (i & 2) ? hh : -hh;
      var s3 = firstEntry(px - cx, py - cy, vx, vy, r);
      if (s3 < best) best = s3;
    }
    return best === INF ? { hit: false, s: INF } : { hit: true, s: best };
  }

  /** 点から軸平行の矩形までの最短距離（内部は 0） */
  function distToRect(px, py, x0, x1, y0, y1) {
    var dx = px < x0 ? x0 - px : (px > x1 ? px - x1 : 0);
    var dy = py < y0 ? y0 - py : (py > y1 ? py - y1 : 0);
    return Math.sqrt(dx * dx + dy * dy);
  }

  function circleOverlapsBoss(cx, cy, cr, bossY) {
    var hh = config.BOSS.halfHeight;
    return distToRect(cx, cy, config.ROAD_LEFT, config.ROAD_RIGHT, bossY - hh, bossY + hh) <= cr + EPS;
  }

  /** 点 (px,py) から敵の当たり形状までの最短距離（円: 中心距離 − 半径、ボス: 矩形まで） */
  function distanceToEnemy(px, py, enemy) {
    if (enemy.kind === 'boss') {
      var hh = enemy.halfHeight || config.BOSS.halfHeight;
      return distToRect(px, py, config.ROAD_LEFT, config.ROAD_RIGHT, enemy.y - hh, enemy.y + hh);
    }
    var dx = px - enemy.x, dy = py - enemy.y;
    return Math.max(0, Math.sqrt(dx * dx + dy * dy) - enemy.radius);
  }

  /** 敵の当たり形状が縦の帯 x∈[cx−w/2, cx+w/2], y∈[yTop, yBottom] と重なるか（レーザー） */
  function enemyOverlapsBand(enemy, cx, width, yTop, yBottom) {
    var bx0 = cx - width / 2, bx1 = cx + width / 2;
    if (enemy.kind === 'boss') {
      var hh = enemy.halfHeight || config.BOSS.halfHeight;
      return config.ROAD_LEFT <= bx1 + EPS && config.ROAD_RIGHT >= bx0 - EPS &&
        enemy.y - hh <= yBottom + EPS && enemy.y + hh >= yTop - EPS;
    }
    return distToRect(enemy.x, enemy.y, bx0, bx1, yTop, yBottom) <= enemy.radius + EPS;
  }

  /** レーザーの帯。照射中でなければ null。ダメージ判定と描画が同じ関数を使う */
  function laserBeam(state) {
    if (!(state.laserOn && state.weapon === 'laser')) return null;
    return {
      x: state.swarm.x,
      width: beamWidth(state.count),
      yTop: 0,
      yBottom: config.SWARM_Y - swarmRadius(state.count)
    };
  }

  // ---------------------------------------------------------------- v1.1: ガチャ・コンボ・ボス戦の純関数

  /** 群れの x → レーン 0（左）・1（中）・2（右）。境界ちょうどは右側（P-45） */
  function laneOf(x) {
    if (x < config.LANE_BOUNDS[0]) return 0;
    if (x < config.LANE_BOUNDS[1]) return 1;
    return 2;
  }

  /** 花ゲートの等級（SPEC §6.8）: 大当たり = ×3 か +N（N ≥ 80）、当たり = その他の +N・×2、ハズレ = −N・÷2 */
  function gateTier(gateOp) {
    switch (gateOp.op) {
      case 'x3': return 'jackpot';
      case '+': return gateOp.n >= config.JACKPOT_N ? 'jackpot' : 'hit';
      case 'x2': return 'hit';
      default: return 'miss';
    }
  }

  var TIER_RANK = { jackpot: 0, hit: 1, miss: 2 };
  var OP_RANK = { x3: 0, x2: 1, '+': 2, '-': 3, '/2': 4 };

  /** 札の並び（良い順。描画専用）: 等級 → ×3 → ×2 → +N（大きい順）→ −N（小さい順）→ ÷2。同じ値は pool の順。引数は変えない */
  function boardOrder(pool) {
    return pool.map(function (g, i) { return { g: g, i: i }; }).sort(function (a, b) {
      var ta = TIER_RANK[gateTier(a.g)], tb = TIER_RANK[gateTier(b.g)];
      if (ta !== tb) return ta - tb;
      var oa = OP_RANK[a.g.op], ob = OP_RANK[b.g.op];
      if (oa !== ob) return oa - ob;
      if (a.g.op === '+' && a.g.n !== b.g.n) return b.g.n - a.g.n;
      if (a.g.op === '-' && a.g.n !== b.g.n) return a.g.n - b.g.n;
      return a.i - b.i;
    }).map(function (o) { return o.g; });
  }

  /** コンボ倍率（P-82） */
  function comboMult(combo) {
    var t = config.COMBO_TABLE;
    for (var i = 0; i < t.length; i++) if (combo >= t[i][0] && t[i][0] > 0) return t[i][1];
    return 1;
  }

  /** コンボボーナス: floor(最大 HP × (倍率 − 1))。整数 */
  function comboBonus(maxHp, combo) {
    return Math.floor(maxHp * (comboMult(combo) - 1) + EPS);
  }

  /** ゲージの加算量（P-83） */
  function gaugeGain(kind) {
    return config.GAUGE[kind] || 0;
  }

  /** 毒針の損失（P-74）: loss = max(1, ceil(n × 0.15))、after = max(1, n − loss)。戻りの loss は実際に減った量 */
  function stingLoss(n) {
    var l = Math.max(1, Math.ceil(n * config.STING.lossRate - EPS));
    var after = Math.max(1, n - l);
    return { loss: n - after, after: after };
  }

  /** 弱点の x（SPEC §6.28） */
  function weakPointX(elapsed, period) {
    return config.WEAK.center + config.WEAK.amplitude * Math.sin(2 * Math.PI * elapsed / period);
  }

  /** 生存中のボスの弱点。ボスがいなければ null（描画・ダメージ・ボットが共用） */
  function bossWeak(state) {
    for (var i = 0; i < state.enemies.length; i++) {
      var e = state.enemies[i];
      if (e.kind === 'boss' && e.spawnT !== null && e.spawnT !== undefined) {
        var period = (state.stage.boss && state.stage.boss.weakPeriod) || 6;
        return { x: weakPointX(state.t - e.spawnT, period), halfWidth: config.WEAK.halfWidth };
      }
    }
    return null;
  }

  function isCritX(x, weak) {
    return weak !== null && Math.abs(x - weak.x) <= weak.halfWidth + EPS;
  }

  function beamCrit(beam, weak) {
    return weak !== null && beam !== null && Math.abs(beam.x - weak.x) <= weak.halfWidth + beam.width / 2 + EPS;
  }

  /** クリア時の ★（SPEC §6.27）。missions = [クリア, 数, 最大コンボ] */
  function starsOf(stage, count, maxCombo) {
    var m = [true, count >= stage.stars.count, maxCombo >= stage.stars.combo];
    return { stars: m.filter(Boolean).length, missions: m };
  }

  /** ボスの HP の予算（C-15）: 数 200・最弱の武器・クリティカルなし・フィーバーなしで、バトルと突進の間に倒しきれる量 */
  function bossBudget() {
    var minCoef = Infinity;
    Object.keys(config.WEAPONS).forEach(function (k) { minCoef = Math.min(minCoef, config.WEAPONS[k].coef); });
    var B = config.BOSS;
    var advance = (config.SWARM_Y - config.SWARM_R_MIN - (B.stopY + B.halfHeight)) / B.advanceSpeed;
    return config.BOSS_BUDGET_RATIO * config.FIRE_CAP_COUNT * minCoef * (B.battleTime + advance);
  }

  /** 毒針の当たり判定に使う群れの半径（芯の半径。群れの最小半径と同じで数に依らない。P-77） */
  function stingCoreRadius() { return config.STING.core; }

  /** レーザー持続音を鳴らすべきか（状態同期。SPEC §6.19 S-04） */
  function shouldLaserSound(state, muted, audioRunning, hidden) {
    return !hidden && state.screen === 'playing' && state.laserOn === true && !muted && !!audioRunning;
  }

  var api = {
    dps: dps, lanes: lanes, shotDamage: shotDamage, bulletDamage: bulletDamage, laneOffsets: laneOffsets,
    beamWidth: beamWidth, swarmRadius: swarmRadius, clampSwarmX: clampSwarmX, applyGate: applyGate,
    contact: contact, displayHp: displayHp, displayScore: displayScore, stageBonus: stageBonus,
    clampCount: clampCount, drawCount: drawCount, circleOverlapsCircle: circleOverlapsCircle,
    sweptCircleHitsCircle: sweptCircleHitsCircle, sweptCircleHitsBoss: sweptCircleHitsBoss,
    circleOverlapsBoss: circleOverlapsBoss, distanceToEnemy: distanceToEnemy,
    enemyOverlapsBand: enemyOverlapsBand, laserBeam: laserBeam, shouldLaserSound: shouldLaserSound,
    laneOf: laneOf, gateTier: gateTier, boardOrder: boardOrder, comboMult: comboMult, comboBonus: comboBonus,
    gaugeGain: gaugeGain, stingLoss: stingLoss, weakPointX: weakPointX, bossWeak: bossWeak, isCritX: isCritX,
    beamCrit: beamCrit, starsOf: starsOf, bossBudget: bossBudget, stingCoreRadius: stingCoreRadius
  };
  if (IS_NODE) { module.exports = api; } else { BB.formulas = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
