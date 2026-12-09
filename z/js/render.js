/* 描画と演出。ルール側の状態（world）とイベントを受け取って Canvas に描くだけ。 */
(function () {
  'use strict';
  const BZ = window.BZ;
  const { W, H, ROAD_L, ROAD_R, MID, SWARM_Y } = BZ;
  const MAX_PARTICLES = 300, MAX_FLOATERS = 30, MAX_BLASTS = 12, MAX_DRAWN_BEES = 60;
  const GOLDEN = Math.PI * (3 - Math.sqrt(5));

  const fx = { particles: [], floaters: [], blasts: [], shake: 0, flash: 0, scroll: 0, t: 0, swarmCount: 10, bump: 0 };

  function reset() {
    fx.particles.length = 0; fx.floaters.length = 0; fx.blasts.length = 0;
    fx.shake = 0; fx.flash = 0; fx.bump = 0;
  }

  const PALETTE = {
    minion: { body: ['#ffb347', '#e0671b'], stripe: '#2a1300', wing: 'rgba(230,240,255,.55)' },
    elite: { body: ['#ff6b6b', '#a3121e'], stripe: '#1c0306', wing: 'rgba(255,220,220,.55)' },
    giant: { body: ['#c58cff', '#5a1a9e'], stripe: '#14002b', wing: 'rgba(230,210,255,.55)' },
    boss: { body: ['#ff7a3d', '#6b0c0c'], stripe: '#180000', wing: 'rgba(255,200,160,.5)' },
  };
  const WEAPON_COLOR = { normal: '#ffe14d', machinegun: '#7cf3ff', bazooka: '#ff8a3d', laser: '#ff5cf0' };
  const WEAPON_ICON = { normal: '●', machinegun: '≡', bazooka: '◆', laser: '┃' };

  function addParticle(p) {
    if (fx.particles.length >= MAX_PARTICLES) fx.particles.shift();
    fx.particles.push(p);
  }
  function burst(x, y, n, color, speed, size) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = speed * (0.4 + Math.random() * 0.8);
      addParticle({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 20, life: 0.5 + Math.random() * 0.5, max: 1, size: size * (0.5 + Math.random()), color, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 12, shard: Math.random() < 0.5 });
    }
  }
  function floater(x, y, text, color, big) {
    if (fx.floaters.length >= MAX_FLOATERS) fx.floaters.shift();
    fx.floaters.push({ x, y, text, color, life: 1.1, big: !!big });
  }

  // ルール側のイベントを演出に変換
  function onEvents(events) {
    for (const e of events) {
      if (e.type === 'hit' && e.weapon !== 'bazooka') {
        if (fx.particles.length < MAX_PARTICLES - 20) burst(e.x, e.y, 2, WEAPON_COLOR[e.weapon], 60, 2);
      } else if (e.type === 'blast') {
        if (fx.blasts.length >= MAX_BLASTS) fx.blasts.shift();
        fx.blasts.push({ x: e.x, y: e.y, r: e.r, life: 0.45 });
        burst(e.x, e.y, 10, '#ffb13d', 160, 3);
        fx.shake = Math.max(fx.shake, 6);
      } else if (e.type === 'kill') {
        const pal = PALETTE[e.kind];
        const n = e.kind === 'boss' ? 60 : e.kind === 'giant' ? 28 : e.kind === 'elite' ? 16 : 7;
        burst(e.x, e.y, n, pal.body[0], e.kind === 'boss' ? 260 : 140, e.kind === 'minion' ? 3 : 5);
        burst(e.x, e.y, Math.ceil(n / 3), pal.stripe, 120, 3);
        floater(e.x, e.y - e.r, '+' + e.hp, '#fff2a8', e.kind !== 'minion');
        if (e.kind === 'boss') { fx.shake = 16; fx.flash = 0.6; }
        else if (e.kind === 'giant') fx.shake = Math.max(fx.shake, 5);
      } else if (e.type === 'gate') {
        floater(e.x, e.y - 50, e.text, e.good ? '#9dffb0' : '#ff9d9d', true);
        floater(MID, SWARM_Y - 70, (e.delta >= 0 ? '+' : '') + e.delta, e.good ? '#c9ffd3' : '#ffc9c9', false);
        burst(e.x, e.y - 20, 14, e.good ? '#8dffb0' : '#ff8d8d', 140, 3);
        fx.bump = 1;
      } else if (e.type === 'contact') {
        floater(e.x, e.y, '−' + e.n, '#ff8080', false);
        burst(e.x, e.y, 6, '#ffd23f', 100, 2.5);
        fx.shake = Math.max(fx.shake, 3);
      } else if (e.type === 'item') {
        floater(e.x, e.y - 30, BZ.WEAPONS[e.weapon].name + '！', WEAPON_COLOR[e.weapon], true);
        burst(e.x, e.y, 20, WEAPON_COLOR[e.weapon], 160, 3);
      }
    }
  }

  function update(dt, world) {
    fx.t += dt;
    fx.scroll += BZ.SCROLL * dt;
    fx.shake = Math.max(0, fx.shake - dt * 30);
    fx.flash = Math.max(0, fx.flash - dt);
    fx.bump = Math.max(0, fx.bump - dt * 3);
    if (world) fx.swarmCount = world.count;
    for (const p of fx.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 260 * dt; p.vx *= 0.98; p.rot += p.vr * dt; p.life -= dt; }
    fx.particles = fx.particles.filter(p => p.life > 0);
    for (const f of fx.floaters) { f.y -= 45 * dt; f.life -= dt; }
    fx.floaters = fx.floaters.filter(f => f.life > 0);
    for (const b of fx.blasts) b.life -= dt;
    fx.blasts = fx.blasts.filter(b => b.life > 0);
  }

  // ---- 背景（速さの違う 3 層 + 道） ----
  function hash(n) { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); }

  function drawBackground(ctx, theme) {
    const sc = fx.scroll;
    // 層 1: 遠くの地面（ゆっくり）
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, theme.sky[0]); g.addColorStop(1, theme.sky[1]);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const off1 = (sc * 0.35) % 80;
    ctx.fillStyle = theme.far;
    for (let y = -80; y < H + 80; y += 80) {
      for (let i = 0; i < 4; i++) {
        const k = Math.floor((y - off1) / 80) * 7 + i;
        ctx.globalAlpha = 0.35;
        ctx.beginPath(); ctx.ellipse(hash(k) * W, y + off1 + hash(k + 3) * 40, 40 + hash(k + 1) * 50, 14 + hash(k + 2) * 12, 0, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;

    // 道
    const rg = ctx.createLinearGradient(ROAD_L, 0, ROAD_R, 0);
    rg.addColorStop(0, theme.road[0]); rg.addColorStop(0.5, theme.road[1]); rg.addColorStop(1, theme.road[0]);
    ctx.fillStyle = rg; ctx.fillRect(ROAD_L, 0, ROAD_R - ROAD_L, H);
    // 道の模様（道と同じ速さ）
    const off2 = sc % 48;
    ctx.fillStyle = 'rgba(0,0,0,.06)';
    for (let y = -48; y < H + 48; y += 48) ctx.fillRect(MID - 2, y + off2, 4, 22);

    // 層 2: 道ばたの花畑（道と同じ速さ）
    const off3 = sc % 36;
    for (let y = -36; y < H + 36; y += 36) {
      const k = Math.floor((y - off3) / 36);
      for (const side of [0, 1]) {
        const x = side ? ROAD_R + 4 + hash(k * 3 + side) * 20 : 4 + hash(k * 5 + side) * 20;
        const c = theme.flowers[Math.floor(hash(k + side * 9) * theme.flowers.length)];
        drawFlower(ctx, x, y + off3, 5 + hash(k + side) * 3, c, sc * 0.01 + k);
      }
    }
    // 道のふち
    ctx.fillStyle = 'rgba(40,25,0,.25)';
    ctx.fillRect(ROAD_L - 3, 0, 3, H); ctx.fillRect(ROAD_R, 0, 3, H);

    // 層 3 は前景（光の粒・雲の影）として最後に描く
  }
  function drawForeground(ctx, theme) {
    const sc = fx.scroll;
    const off = (sc * 1.7) % 220;
    for (let y = -220; y < H + 220; y += 220) {
      const k = Math.floor((y - off) / 220);
      ctx.fillStyle = theme.cloud;
      ctx.beginPath(); ctx.ellipse(hash(k) * W, y + off, 90, 40, 0.3, 0, Math.PI * 2); ctx.fill();
    }
    const off2 = (sc * 2.2) % 120;
    for (let y = -120; y < H + 120; y += 120) {
      for (let i = 0; i < 3; i++) {
        const k = Math.floor((y - off2) / 120) * 5 + i;
        const x = hash(k * 1.3) * W, yy = y + off2 + hash(k) * 100;
        const a = 0.25 + 0.25 * Math.sin(fx.t * 3 + k);
        ctx.fillStyle = `rgba(255,250,200,${a})`;
        ctx.beginPath(); ctx.arc(x, yy, 1.5 + hash(k + 2) * 2, 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  function drawFlower(ctx, x, y, r, color, rot) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
    ctx.fillStyle = color;
    for (let i = 0; i < 5; i++) { ctx.rotate(Math.PI * 2 / 5); ctx.beginPath(); ctx.ellipse(r * 0.7, 0, r * 0.6, r * 0.35, 0, 0, Math.PI * 2); ctx.fill(); }
    ctx.fillStyle = '#ffde59'; ctx.beginPath(); ctx.arc(0, 0, r * 0.35, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  // ---- キャラクター ----
  function shadow(ctx, x, y, rx) {
    ctx.fillStyle = 'rgba(0,0,0,.22)';
    ctx.beginPath(); ctx.ellipse(x + rx * 0.35, y + rx * 0.9, rx, rx * 0.4, 0, 0, Math.PI * 2); ctx.fill();
  }

  function drawBee(ctx, x, y, s, phase) {
    const flap = Math.sin(fx.t * 38 + phase);
    // 羽
    ctx.fillStyle = 'rgba(235,245,255,.7)';
    ctx.beginPath(); ctx.ellipse(x - s * 0.55, y - s * 0.55, s * 0.55, s * (0.2 + 0.25 * Math.abs(flap)), -0.5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(x + s * 0.55, y - s * 0.55, s * 0.55, s * (0.2 + 0.25 * Math.abs(flap)), 0.5, 0, Math.PI * 2); ctx.fill();
    // 胴
    const g = ctx.createRadialGradient(x - s * 0.3, y - s * 0.4, s * 0.1, x, y, s);
    g.addColorStop(0, '#fff6a0'); g.addColorStop(0.5, '#ffcc1f'); g.addColorStop(1, '#c98100');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.ellipse(x, y, s * 0.62, s * 0.85, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2b1800';
    ctx.fillRect(x - s * 0.58, y - s * 0.05, s * 1.16, s * 0.2);
    ctx.fillRect(x - s * 0.5, y + s * 0.35, s * 1.0, s * 0.18);
    // 目
    ctx.fillStyle = '#2b1800';
    ctx.beginPath(); ctx.arc(x - s * 0.22, y - s * 0.52, s * 0.12, 0, Math.PI * 2); ctx.arc(x + s * 0.22, y - s * 0.52, s * 0.12, 0, Math.PI * 2); ctx.fill();
  }

  function beePositions(count, cx, cy, sr) {
    const n = Math.min(count, MAX_DRAWN_BEES);
    const pts = [];
    for (let i = 0; i < n; i++) {
      const rr = n === 1 ? 0 : (sr - 6) * Math.sqrt((i + 0.5) / n);
      const a = i * GOLDEN + fx.t * 0.6;
      pts.push([cx + Math.cos(a) * rr + Math.sin(fx.t * 5 + i) * 1.5, cy + Math.sin(a) * rr * 0.75 + Math.cos(fx.t * 6 + i * 2) * 1.5, i]);
    }
    pts.sort((a, b) => a[1] - b[1]);
    return pts;
  }

  function drawSwarm(ctx, world) {
    const sr = BZ.swarmRadius(world.count);
    const s = Math.max(5.2, 8 - Math.min(world.count, 60) / 20);
    shadow(ctx, world.x, SWARM_Y, sr * 0.9);
    const pts = beePositions(world.count, world.x, SWARM_Y, sr);
    for (const [x, y, i] of pts) drawBee(ctx, x, y, s, i * 1.7);
    // 数（群れの近く）
    const sc = 1 + fx.bump * 0.4;
    ctx.save(); ctx.translate(world.x, SWARM_Y + sr + 18); ctx.scale(sc, sc);
    ctx.font = '900 22px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 5; ctx.strokeStyle = '#3a2000'; ctx.strokeText(world.count, 0, 0);
    ctx.fillStyle = '#fff'; ctx.fillText(world.count, 0, 0);
    ctx.restore();
  }

  function drawHornet(ctx, e) {
    const pal = PALETTE[e.type];
    const r = e.r;
    const flap = Math.abs(Math.sin(fx.t * (e.type === 'boss' ? 14 : 30) + e.x));
    shadow(ctx, e.x, e.y, r * 0.9);
    ctx.save(); ctx.translate(e.x, e.y);
    // 羽
    ctx.fillStyle = pal.wing;
    ctx.beginPath(); ctx.ellipse(-r * 0.85, -r * 0.25, r * 0.8, r * (0.2 + 0.3 * flap), 0.4, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(r * 0.85, -r * 0.25, r * 0.8, r * (0.2 + 0.3 * flap), -0.4, 0, Math.PI * 2); ctx.fill();
    // 胴（下向きに攻めてくる）
    const g = ctx.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.1, 0, 0, r * 1.1);
    g.addColorStop(0, '#fff0d0'); g.addColorStop(0.35, pal.body[0]); g.addColorStop(1, pal.body[1]);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.ellipse(0, 0, r * 0.68, r, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = pal.stripe;
    for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.ellipse(0, -r * 0.25 + i * r * 0.32, r * 0.64 * (1 - Math.abs(i) * 0.15), r * 0.08, 0, 0, Math.PI * 2); ctx.fill(); }
    // 針（下）
    ctx.beginPath(); ctx.moveTo(-r * 0.15, r * 0.9); ctx.lineTo(0, r * 1.3); ctx.lineTo(r * 0.15, r * 0.9); ctx.fill();
    // 頭と目（上）
    ctx.fillStyle = pal.body[1];
    ctx.beginPath(); ctx.arc(0, -r * 0.95, r * 0.38, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = e.type === 'minion' ? '#2a1300' : '#ffe14d';
    ctx.beginPath(); ctx.arc(-r * 0.15, -r * 0.95, r * 0.1, 0, Math.PI * 2); ctx.arc(r * 0.15, -r * 0.95, r * 0.1, 0, Math.PI * 2); ctx.fill();
    // 種類ごとの形の違い
    if (e.type === 'elite') { // 角
      ctx.strokeStyle = pal.stripe; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(-r * 0.2, -r * 1.25); ctx.lineTo(-r * 0.45, -r * 1.65); ctx.moveTo(r * 0.2, -r * 1.25); ctx.lineTo(r * 0.45, -r * 1.65); ctx.stroke();
    } else if (e.type === 'giant') { // 鎧のトゲ
      ctx.fillStyle = '#e8d6ff';
      for (const sx of [-1, 1]) { ctx.beginPath(); ctx.moveTo(sx * r * 0.6, -r * 0.2); ctx.lineTo(sx * r * 0.95, -r * 0.05); ctx.lineTo(sx * r * 0.62, r * 0.15); ctx.fill(); }
    } else if (e.type === 'boss') { // 王冠
      ctx.fillStyle = '#ffd23f'; ctx.strokeStyle = '#7a4a00'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-r * 0.35, -r * 1.2); ctx.lineTo(-r * 0.35, -r * 1.55); ctx.lineTo(-r * 0.17, -r * 1.35); ctx.lineTo(0, -r * 1.65); ctx.lineTo(r * 0.17, -r * 1.35); ctx.lineTo(r * 0.35, -r * 1.55); ctx.lineTo(r * 0.35, -r * 1.2); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    // 被弾の点滅
    if (e.flash > 0) {
      ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = 'rgba(255,255,255,.65)';
      ctx.beginPath(); ctx.ellipse(0, 0, r * 0.7, r, 0, 0, Math.PI * 2); ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.restore();
    // 残り HP
    const hp = BZ.displayHp(e.hp);
    const fs = e.type === 'boss' ? 22 : e.type === 'giant' ? 16 : e.type === 'elite' ? 13 : 11;
    ctx.font = `900 ${fs}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(30,10,0,.9)';
    const ty = e.y + r * 0.1;
    ctx.strokeText(hp, e.x, ty); ctx.fillStyle = '#fff'; ctx.fillText(hp, e.x, ty);
    if (e.type === 'boss') {
      const bw = 200, frac = Math.max(0, e.hp / e.maxHp);
      ctx.fillStyle = 'rgba(0,0,0,.5)'; ctx.fillRect(MID - bw / 2, 58, bw, 10);
      ctx.fillStyle = '#ff4d3d'; ctx.fillRect(MID - bw / 2, 58, bw * frac, 10);
      ctx.strokeStyle = '#fff3c4'; ctx.lineWidth = 1.5; ctx.strokeRect(MID - bw / 2, 58, bw, 10);
    }
  }

  function drawGate(ctx, g) {
    const halfW = (ROAD_R - ROAD_L) / 2;
    for (const side of ['left', 'right']) {
      if (g.used && g.chosen !== side) continue; // くぐらなかった側は消える
      if (g.used) continue;
      const gate = g[side];
      const x0 = side === 'left' ? ROAD_L + 4 : MID + 4;
      const good = BZ.isGoodGate(gate);
      const w = halfW - 8, h = 46, y = g.y - h / 2;
      const grad = ctx.createLinearGradient(0, y, 0, y + h);
      grad.addColorStop(0, good ? 'rgba(120,255,190,.55)' : 'rgba(255,120,120,.55)');
      grad.addColorStop(1, good ? 'rgba(40,180,120,.35)' : 'rgba(180,40,60,.35)');
      ctx.fillStyle = grad;
      ctx.beginPath(); roundRect(ctx, x0, y, w, h, 12); ctx.fill();
      ctx.strokeStyle = good ? '#c8ffe0' : '#ffd0d0'; ctx.lineWidth = 2.5; ctx.stroke();
      // 花の飾り
      for (let i = 0; i < 4; i++) drawFlower(ctx, x0 + 10 + i * (w - 20) / 3, y, 5, good ? '#ff9de2' : '#b0a0ff', fx.t + i);
      ctx.font = '900 24px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(20,20,20,.7)';
      const label = BZ.gateLabel(gate);
      ctx.strokeText(label, x0 + w / 2, g.y + 3); ctx.fillStyle = '#fff'; ctx.fillText(label, x0 + w / 2, g.y + 3);
    }
  }

  function drawItem(ctx, it) {
    const c = WEAPON_COLOR[it.weapon];
    const bob = Math.sin(fx.t * 4 + it.x) * 3;
    shadow(ctx, it.x, it.y + 4, 14);
    ctx.save(); ctx.translate(it.x, it.y + bob);
    const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 30);
    glow.addColorStop(0, c); glow.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(0, 0, 30, 0, Math.PI * 2); ctx.fill();
    ctx.rotate(fx.t * 1.5);
    ctx.fillStyle = '#2b1800'; ctx.strokeStyle = c; ctx.lineWidth = 3;
    ctx.beginPath(); for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; ctx.lineTo(Math.cos(a) * 17, Math.sin(a) * 17); } ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.rotate(-fx.t * 1.5);
    ctx.fillStyle = c; ctx.font = '900 16px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(WEAPON_ICON[it.weapon], 0, 1);
    ctx.restore();
    ctx.font = '800 11px system-ui, sans-serif'; ctx.fillStyle = '#fff'; ctx.textAlign = 'center';
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.7)';
    const nm = BZ.WEAPONS[it.weapon].name;
    ctx.strokeText(nm, it.x, it.y + 30); ctx.fillText(nm, it.x, it.y + 30);
  }

  function drawBullets(ctx, world) {
    for (const b of world.bullets) {
      const c = WEAPON_COLOR[b.weapon];
      if (b.weapon === 'normal') {
        const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, 7);
        g.addColorStop(0, '#fff'); g.addColorStop(0.5, c); g.addColorStop(1, 'rgba(255,200,0,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(b.x, b.y, 7, 0, Math.PI * 2); ctx.fill();
      } else if (b.weapon === 'machinegun') {
        ctx.strokeStyle = c; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x, b.y + 14); ctx.stroke();
      } else if (b.weapon === 'bazooka') {
        ctx.fillStyle = 'rgba(255,160,60,.35)'; ctx.beginPath(); ctx.ellipse(b.x, b.y + 16, 4, 12, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#5a3a1a'; ctx.beginPath(); ctx.ellipse(b.x, b.y, 5, 9, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = c; ctx.beginPath(); ctx.arc(b.x, b.y - 6, 4, 0, Math.PI * 2); ctx.fill();
      }
    }
    if (world.laserOn && world.status === 'play') {
      const lanes = BZ.laneCount(world.count);
      const w = 6 + lanes * 3;
      const top = 0, bottom = SWARM_Y - BZ.swarmRadius(world.count);
      const flick = 0.85 + Math.sin(fx.t * 50) * 0.15;
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createLinearGradient(world.x - w * 2, 0, world.x + w * 2, 0);
      g.addColorStop(0, 'rgba(255,60,230,0)'); g.addColorStop(0.35, `rgba(255,60,230,${0.45 * flick})`);
      g.addColorStop(0.5, `rgba(255,255,255,${0.95 * flick})`); g.addColorStop(0.65, `rgba(255,60,230,${0.45 * flick})`); g.addColorStop(1, 'rgba(255,60,230,0)');
      ctx.fillStyle = g; ctx.fillRect(world.x - w * 2, top, w * 4, bottom - top);
      ctx.fillStyle = `rgba(255,200,250,${0.6 * flick})`;
      ctx.beginPath(); ctx.arc(world.x, bottom, w * 1.2, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }

  function drawEffects(ctx) {
    for (const b of fx.blasts) {
      const k = 1 - b.life / 0.45;
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.r * (0.4 + k * 0.6));
      g.addColorStop(0, `rgba(255,255,200,${0.9 * (1 - k)})`); g.addColorStop(0.5, `rgba(255,140,40,${0.7 * (1 - k)})`); g.addColorStop(1, 'rgba(255,60,0,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(b.x, b.y, b.r * (0.4 + k * 0.6), 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      ctx.strokeStyle = `rgba(255,220,150,${1 - k})`; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r * k, 0, Math.PI * 2); ctx.stroke();
    }
    for (const p of fx.particles) {
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 2));
      ctx.fillStyle = p.color;
      if (p.shard) { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillRect(-p.size, -p.size / 2, p.size * 2, p.size); ctx.restore(); }
      else { ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill(); }
    }
    ctx.globalAlpha = 1;
    for (const f of fx.floaters) {
      const k = 1 - f.life / 1.1;
      const sc = (f.big ? 1.4 : 1) * (k < 0.15 ? 0.6 + k / 0.15 * 0.6 : 1.2 - Math.min(0.2, (k - 0.15)));
      ctx.save(); ctx.translate(f.x, f.y); ctx.scale(sc, sc);
      ctx.globalAlpha = Math.min(1, f.life * 2);
      ctx.font = '900 18px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(30,10,0,.85)'; ctx.strokeText(f.text, 0, 0);
      ctx.fillStyle = f.color; ctx.fillText(f.text, 0, 0);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  function drawHud(ctx, world) {
    const pad = 10;
    ctx.fillStyle = 'rgba(40,25,5,.55)';
    ctx.beginPath(); roundRect(ctx, pad, pad, 196, 50, 12); ctx.fill();
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffe9a8'; ctx.font = '800 12px system-ui, sans-serif';
    ctx.fillText(`ステージ ${world.stageIndex + 1}  ${world.stage.name}`, pad + 10, pad + 15);
    ctx.fillStyle = '#fff'; ctx.font = '900 16px system-ui, sans-serif';
    ctx.fillText(`スコア ${world.score}`, pad + 10, pad + 35);
    // 現在の武器
    const c = WEAPON_COLOR[world.weapon];
    ctx.fillStyle = 'rgba(40,25,5,.6)';
    ctx.beginPath(); roundRect(ctx, pad, H - pad - 34, 150, 34, 12); ctx.fill();
    ctx.strokeStyle = c; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = c; ctx.font = '900 15px system-ui, sans-serif';
    ctx.fillText(`${WEAPON_ICON[world.weapon]} ${BZ.WEAPONS[world.weapon].name}`, pad + 12, H - pad - 17);
    // 進み具合
    const prog = Math.min(1, world.time / world.stage.length);
    ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(W - 14, 74, 5, 200);
    ctx.fillStyle = '#ffd23f'; ctx.fillRect(W - 14, 74 + 200 * (1 - prog), 5, 200 * prog);
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  const THEMES = [
    { sky: ['#7fbf4d', '#5f9e35'], far: '#4c8a2b', road: ['#d9b77a', '#ecd49e'], flowers: ['#ff8fc8', '#fff', '#ffd23f', '#b98cff'], cloud: 'rgba(255,255,255,.10)' },
    { sky: ['#c9873e', '#8f5a2a'], far: '#7a4a20', road: ['#d8a56a', '#f0c58b'], flowers: ['#ff6b6b', '#ffb347', '#fff1c4'], cloud: 'rgba(255,200,140,.12)' },
    { sky: ['#2b2f5e', '#1a1c3a'], far: '#3c3f78', road: ['#5a5480', '#7a74a6'], flowers: ['#9de0ff', '#ffe27a', '#d0a0ff'], cloud: 'rgba(180,200,255,.10)' },
  ];

  function draw(ctx, world) {
    const theme = THEMES[world ? world.stageIndex : 0];
    ctx.save();
    if (fx.shake > 0) ctx.translate((Math.random() - 0.5) * fx.shake, (Math.random() - 0.5) * fx.shake);
    drawBackground(ctx, theme);
    if (world) {
      for (const g of world.gates) drawGate(ctx, g);
      for (const it of world.items) drawItem(ctx, it);
      drawBullets(ctx, world);
      const es = world.enemies.slice().sort((a, b) => a.y - b.y);
      for (const e of es) drawHornet(ctx, e);
      if (world.count > 0) drawSwarm(ctx, world);
      drawEffects(ctx);
    } else {
      // タイトル用: 群れだけ飛ばす
      const pts = beePositions(30, MID, 470, BZ.swarmRadius(30));
      shadow(ctx, MID, 470, 26);
      for (const [x, y, i] of pts) drawBee(ctx, x, y, 7, i);
    }
    drawForeground(ctx, theme);
    ctx.restore();
    if (fx.flash > 0) { ctx.fillStyle = `rgba(255,250,220,${fx.flash})`; ctx.fillRect(0, 0, W, H); }
    if (world) drawHud(ctx, world);
  }

  window.Render = { draw, update, onEvents, reset, fx, LIMITS: { MAX_PARTICLES, MAX_FLOATERS, MAX_DRAWN_BEES } };
})();
