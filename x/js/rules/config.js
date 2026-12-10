/* js/rules/config.js — BB.config（定数・武器表・敵種表。純データ）
 * 数値の唯一の定義は SPEC.md §4。ここは SPEC と同じ値を持つ。 */
(function (root) {
  'use strict';
  var IS_NODE = typeof module === 'object' && module !== null && typeof module.exports === 'object';
  var BB = IS_NODE ? null : (root.BB = root.BB || {});

  var STEP = 1 / 120;
  var BOSS = { halfHeight: 45, spawnY: -60, stopY: 150, battleTime: 18, advanceSpeed: 40, halfWidthFull: true };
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
    GATE: { height: 40, minN: 1, maxN: 150 },
    BLAST_RATIO: 0.5,
    // ---- v1.1（SPEC §4.5・§4.7〜§4.9）
    LANE_BOUNDS: [40 + 280 / 3, 40 + 560 / 3], LANE_CENTERS: [40 + 280 / 6, 180, 40 + 5 * 280 / 6],   // P-45
    JACKPOT_N: 80, SAME_WEAPON_BONUS: 15,                                                             // P-46, P-47
    WEAK: { halfWidth: 18, center: 180, amplitude: 90 }, CRIT_MULT: 2,                                // P-61, P-62, P-64
    ATTACK: {
      firstDelay: 1.0, enrageRatio: 0.5, enrageIntervalMult: 0.7,                                     // P-65, P-67
      aim: { warn: 0.8, halfWidth: 30 }, wall: { warn: 1.0 },                                         // P-69, P-71
      sweep: { warn: 0.8, gap: 0.35 }, summon: { delay: 0.6, xs: [68, 124, 180, 236, 292] },          // P-72, P-73
      columnWidth: 70, columns: 4, columnStingOffsets: [26, 44]                                   // P-70
    },
    STING: { radius: 12, speed: 480, lossRate: 0.15, core: 14 },                                      // P-68, P-74, P-77（芯の半径）
    BOSS_BUDGET_RATIO: 0.8,                                                                           // P-75
    COMBO_WINDOW: 2.5, COMBO_TABLE: [[50, 3], [25, 2], [10, 1.5], [0, 1]],                            // P-81, P-82
    GAUGE: { max: 100, zako: 1, elite: 8, giant: 20, boss: 0, jackpot: 25 },                          // P-83
    FEVER: { time: 6, mult: 2 },                                                                      // P-84
    // ---- v1.2（SPEC §4.10〜§4.12。data_models §13.1）
    DIFFICULTIES: {                                                                                   // P-101〜P-103
      easy: { id: 'easy', label: 'かんたん', scoreTenths: 10, motion: false, missiles: false },
      normal: { id: 'normal', label: 'ふつう', scoreTenths: 13, motion: true, missiles: false },
      hard: { id: 'hard', label: 'むずかしい', scoreTenths: 16, motion: true, missiles: true }
    },
    DIFFICULTY_ORDER: ['easy', 'normal', 'hard'],
    DEFAULT_DIFFICULTY: 'normal',                                                                     // P-104（画面の初回既定）
    RULES_DEFAULT_DIFFICULTY: 'easy',                                                                 // ルール側で省略・無効のとき（I-40）
    MOTION: {
      sway: { amp: 28, period: 1.6 }, zigzag: { amp: 36, period: 1.2 },                               // P-111, P-112
      giantSway: { amp: 16, period: 2.4 }, cruise: { amp: 20, period: 1.6 },                          // P-113, P-114
      weights: { zako: [45, 80], elite: [30, 50] }                                                    // P-115
    },
    DIVE: { yBase: 170, yRange: 100, warnTime: 0.5, speed: 300 },                                     // P-121〜P-123
    MISSILE: {
      zakoRate: 25, firstDelay: 0.5, interval: { elite: 1.6, giant: 1.2 }, zakoShots: 1,              // P-131〜P-133（v1.2 強化後）
      minY: 40, maxY: 360, warn: 0.7, speed: 270, radius: 6, lossRate: 0.20,                          // P-133〜P-137
      score: [10, 20, 30], gauge: 1                                                                   // P-138
    },
    GATE_PASS_Y: SWARM_Y,
    T_BOSS_MAX: (SWARM_Y - SWARM_R_MIN - (BOSS.stopY + BOSS.halfHeight)) / BOSS.advanceSpeed +
      (BOSS.stopY - BOSS.spawnY) / SCROLL_SPEED + BOSS.battleTime,
    STAGE_COUNT: 3,
    FORMATION_DT: 0.6, FORMATION_DX: 48, FORMATION_MIN: 4,
    STAGE_TIME_MIN: 60, STAGE_TIME_MAX: 90,
    STORAGE_KEY: 'bunbun-march.v2', LEGACY_STORAGE_KEY: 'bunbun-march.v1',                            // v1.2: 新キー（旧キーは読むだけ。SPEC §6.33）
    DEFAULT_SEED: 1, BOT_STAGE_SEED_STEP: 1000
  };

  if (IS_NODE) { module.exports = config; } else { BB.config = config; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
