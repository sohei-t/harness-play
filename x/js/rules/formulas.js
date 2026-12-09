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

  function dps(weaponId, n) {
    if (!(n > 0)) return 0;
    return config.WEAPONS[weaponId].coef * Math.min(n, config.FIRE_CAP_COUNT);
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

  /** ゲートの 4 式（増加は 999 で切り捨て、減少は 1 で止める） */
  function applyGate(n, gate) {
    switch (gate.op) {
      case '+': return clampCount(n + gate.n);
      case 'x2': return clampCount(n * 2);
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
    enemyOverlapsBand: enemyOverlapsBand, laserBeam: laserBeam, shouldLaserSound: shouldLaserSound
  };
  if (IS_NODE) { module.exports = api; } else { BB.formulas = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
