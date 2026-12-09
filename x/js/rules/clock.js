/* js/rules/clock.js — BB.clock（固定ステップのアキュムレータ。純関数） */
(function (root) {
  'use strict';
  var IS_NODE = typeof module === 'object' && module !== null && typeof module.exports === 'object';
  var BB = IS_NODE ? null : (root.BB = root.BB || {});
  function dep(name, path) { return IS_NODE ? require(path) : BB[name]; }

  var config = dep('config', './config.js');

  function createClock() { return { acc: 0 }; }

  /** 実経過 dtSec（秒）を 1 コマ最大 MAX_FRAME_DT で頭打ちにして足し、進めるステップ数を返す（引数は変更しない） */
  function advance(clock, dtSec) {
    var dt = Math.min(Math.max(+dtSec || 0, 0), config.MAX_FRAME_DT);
    var acc = clock.acc + dt;
    var steps = Math.floor((acc + config.EPS) / config.STEP);
    if (steps > config.MAX_STEPS_PER_FRAME) steps = config.MAX_STEPS_PER_FRAME;
    acc -= steps * config.STEP;
    if (acc < 0) acc = 0;
    return { clock: { acc: acc }, steps: steps };
  }

  var api = { createClock: createClock, advance: advance };
  if (IS_NODE) { module.exports = api; } else { BB.clock = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
