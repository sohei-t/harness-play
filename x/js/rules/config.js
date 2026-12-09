/* js/rules/config.js — BB.config（定数・武器表・敵種表。純データ）
 * 数値の唯一の定義は SPEC.md §4。ここは SPEC と同じ値を持つ。 */
(function (root) {
  'use strict';
  var IS_NODE = typeof module === 'object' && module !== null && typeof module.exports === 'object';
  var BB = IS_NODE ? null : (root.BB = root.BB || {});

  var STEP = 1 / 120;
  var BOSS = { halfHeight: 45, spawnY: -60, stopY: 150, holdTime: 15, advanceSpeed: 30, halfWidthFull: true };
  var SWARM_Y = 540;
  var SWARM_R_MIN = 14;
  var SCROLL_SPEED = 120;

  var config = {
    W: 360, H: 640, STEP: STEP, MAX_FRAME_DT: 0.05, MAX_STEPS_PER_FRAME: 6, EPS: 1e-9,
    ROAD_LEFT: 40, ROAD_RIGHT: 320, ROAD_CENTER: 180,
    SCROLL_SPEED: SCROLL_SPEED, SWARM_Y: SWARM_Y, KEY_SPEED: 300, SWARM_MAX_SPEED: 1440, DRAG_GAIN: 1.0,
    SWARM_R_MIN: SWARM_R_MIN, SWARM_R_MAX: 32, SWARM_R_LOGK: 6,
    START_COUNT: 10, MAX_COUNT: 999, MAX_DRAWN_BEES: 60, FIRE_CAP_COUNT: 200,
    LANE_SPACING: 10, LANE_MAX: 7, LANE_STEP: 20, BULLET_CAP: 256, BULLET_DESPAWN_Y: -20,
    LABEL_OFFSET: 14,
    WEAPONS: {
      normal: { id: 'normal', name: 'ノーマル', interval: 0.8, coef: 1.0, bulletSpeed: 600, bulletRadius: 4,
        blastRadius: 0, pierce: false, beamWidthBase: 0, beamWidthPerLane: 0 },
      machinegun: { id: 'machinegun', name: 'マシンガン', interval: 0.1, coef: 1.5, bulletSpeed: 700, bulletRadius: 3,
        blastRadius: 0, pierce: false, beamWidthBase: 0, beamWidthPerLane: 0 },
      bazooka: { id: 'bazooka', name: 'バズーカ', interval: 1.5, coef: 1.2, bulletSpeed: 420, bulletRadius: 5,
        blastRadius: 48, pierce: false, beamWidthBase: 0, beamWidthPerLane: 0 },
      laser: { id: 'laser', name: 'レーザー', interval: null, coef: 1.0, bulletSpeed: null, bulletRadius: null,
        blastRadius: 0, pierce: true, beamWidthBase: 8, beamWidthPerLane: 4 }
    },
    ENEMY_KINDS: { zako: { radius: 12 }, elite: { radius: 18 }, giant: { radius: 30 } },
    BOSS: BOSS,
    GATE: { height: 40, minN: 1, maxN: 60 },
    ITEM_RADIUS: 18,
    BLAST_RATIO: 0.5,
    GATE_PASS_Y: SWARM_Y,
    T_BOSS_MAX: (SWARM_Y - SWARM_R_MIN - (BOSS.stopY + BOSS.halfHeight)) / BOSS.advanceSpeed +
      (BOSS.stopY - BOSS.spawnY) / SCROLL_SPEED + BOSS.holdTime,
    STAGE_COUNT: 3,
    FORMATION_DT: 0.6, FORMATION_DX: 48, FORMATION_MIN: 4,
    STAGE_TIME_MIN: 60, STAGE_TIME_MAX: 90,
    STORAGE_KEY: 'bunbun-march.v1'
  };

  if (IS_NODE) { module.exports = config; } else { BB.config = config; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
