/* js/render/pool.js — BB.pool（固定長プール。演出の粒・跳ねる数字・爆発の同時上限。Node でも require 可） */
(function (root) {
  'use strict';
  var IS_NODE = typeof module === 'object' && module !== null && typeof module.exports === 'object';
  var BB = IS_NODE ? null : (root.BB = root.BB || {});

  /**
   * createPool(capacity, factory)
   *  - acquire(): 空きがあれば再利用、新規は capacity まで factory で作り、満杯なら最も古い要素を再利用して返す
   *  - releaseWhere(pred): pred(obj) が真の有効要素を解放
   *  - forEachActive(fn): 有効な要素だけ回す
   *  - activeCount(): 有効な要素数（常に capacity 以下）
   */
  function createPool(capacity, factory) {
    var items = [];
    var active = [];
    var seq = [];
    var counter = 0;
    var activeN = 0;

    function acquire() {
      var i, idx = -1;
      for (i = 0; i < items.length; i++) {
        if (!active[i]) { idx = i; break; }
      }
      if (idx < 0) {
        if (items.length < capacity) {
          idx = items.length;
          items.push(factory());
          active.push(false);
          seq.push(0);
        } else {
          idx = 0;
          for (i = 1; i < items.length; i++) {
            if (seq[i] < seq[idx]) idx = i;
          }
          activeN -= 1; // 再利用で一旦解放扱いにして下で数え直す
          active[idx] = false;
        }
      }
      active[idx] = true;
      activeN += 1;
      counter += 1;
      seq[idx] = counter;
      return items[idx];
    }

    function releaseWhere(pred) {
      for (var i = 0; i < items.length; i++) {
        if (active[i] && pred(items[i])) { active[i] = false; activeN -= 1; }
      }
    }

    function forEachActive(fn) {
      for (var i = 0; i < items.length; i++) {
        if (active[i]) fn(items[i], i);
      }
    }

    function activeCount() { return activeN; }

    return { acquire: acquire, releaseWhere: releaseWhere, forEachActive: forEachActive, activeCount: activeCount, capacity: capacity };
  }

  var api = { createPool: createPool };
  if (IS_NODE) { module.exports = api; } else { BB.pool = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
