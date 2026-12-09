/* 描画と演出。ルール側の状態（world）とイベントを受け取って Canvas に描くだけ。 */
(function () {
  'use strict';
  const BZ = window.BZ;
  const { W, H, ROAD_L, ROAD_R, MID, SWARM_Y } = BZ;
  const MAX_PARTICLES = 300, MAX_FLOATERS = 30, MAX_BLASTS = 12, MAX_DRAWN_BEES = 60;
  const GOLDEN = Math.PI * (3 - Math.sqrt(5));

  const fx = { particles: [], floaters: [], blasts: [], shake: 0, flash: 0, flashColor: '255,250,220', scroll: 0, t: 0, swarmCount: 10, bump: 0, banner: null, comboPop: 0, slams: [] };

  function reset() {
    fx.particles.length = 0; fx.floaters.length = 0; fx.blasts.length = 0; fx.slams.length = 0;
    fx.shake = 0; fx.flash = 0; fx.bump = 0; fx.banner = null; fx.comboPop = 0;
  }
  // 画面中央にどーんと出す大きな文字
  function banner(text, color, sub, life = 1.4) { fx.banner = { text, color, sub: sub || '', life, max: life }; }
  function flash(a, color) { fx.flash = Math.max(fx.flash, a); fx.flashColor = color || '255,250,220'; }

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
        if (e.combo >= 5) fx.comboPop = 1;
        if (e.kind === 'boss') { fx.shake = 18; flash(0.7, '255,250,220'); banner('女王撃破！', '#ffd23f', '', 1.6); }
        else if (e.kind === 'giant') fx.shake = Math.max(fx.shake, 5);
      } else if (e.type === 'gate') {
        floater(e.x, e.y - 50, e.text, e.good ? '#9dffb0' : '#ff9d9d', true);
        floater(MID, SWARM_Y - 70, (e.delta >= 0 ? '+' : '') + e.delta, e.good ? '#c9ffd3' : '#ffc9c9', false);
        burst(e.x, e.y - 20, e.jackpot ? 40 : 14, e.good ? '#8dffb0' : '#ff8d8d', e.jackpot ? 240 : 140, 3);
        fx.bump = 1;
        if (e.mystery) {
          floater(e.otherX, e.y - 40, e.otherText, 'rgba(255,255,255,.6)', false);
          if (e.jackpot) { banner('大当たり！', '#ffd23f', e.text); flash(0.45, '255,230,120'); burst(e.x, e.y - 20, 30, '#ffd23f', 260, 4); }
          else if (e.good && !e.regret) banner('アタリ！', '#9dffb0', e.text, 1.0);
          else if (e.regret) banner(e.good ? 'おしい…' : 'ハズレ…', e.good ? '#c9ffd3' : '#ff9d9d', 'となりは ' + e.otherText, 1.1);
          else banner('セーフ！', '#9dffb0', 'となりは ' + e.otherText, 1.0);
        }
      } else if (e.type === 'roulette') {
        const c = WEAPON_COLOR[e.weapon];
        burst(e.x, e.y, 30, c, 200, 3.5);
        flash(0.3, '255,255,255');
        if (e.up) banner(BZ.WEAPONS[e.weapon].name + ' Lv' + e.level + '！', c, 'レベルアップ！ 火力アップ');
        else banner(BZ.WEAPONS[e.weapon].name + '！', c, e.level > 1 ? 'Lv' + e.level : '武器ゲット', 1.1);
      } else if (e.type === 'fever') {
        banner('フィーバー！', '#ff7ae0', '連射＆火力 1.5 倍', 1.6);
        flash(0.35, '255,140,230');
      } else if (e.type === 'warn') {
        fx.shake = Math.max(fx.shake, 3);
      } else if (e.type === 'slam') {
        fx.shake = 14;
        fx.slams.push({ x: e.x, y: e.y, life: 0.5 });
        burst(e.x, e.y + 30, 24, '#c9a57a', 220, 4);
        if (e.hit) flash(0.4, '255,80,60');
      } else if (e.type === 'chance') {
        banner('チャンス！', '#7cf3ff', 'ボスが目を回した！ ダメージ 2 倍', 1.3);
      } else if (e.type === 'enrage') {
        banner('女王が怒った！', '#ff5a3d', '攻撃が激しくなる', 1.4);
        flash(0.35, '255,60,40'); fx.shake = 10;
      } else if (e.type === 'berserk') {
        banner('最後の突進！', '#ff5a3d', '押し切れ！', 1.4);
      } else if (e.type === 'boss') {
        banner('女王スズメバチ', '#ffd23f', '突撃は横によけろ！', 1.8);
      } else if (e.type === 'contact') {
        floater(e.x, e.y, '−' + e.n, '#ff8080', !!e.sting);
        burst(e.x, e.y, 6, '#ffd23f', 100, 2.5);
        fx.shake = Math.max(fx.shake, e.sting ? 6 : 3);
        if (e.sting) flash(0.18, '255,80,60');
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
    fx.comboPop = Math.max(0, fx.comboPop - dt * 4);
    if (fx.banner) { fx.banner.life -= dt; if (fx.banner.life <= 0) fx.banner = null; }
    for (const sl of fx.slams) sl.life -= dt;
    fx.slams = fx.slams.filter(sl => sl.life > 0);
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
    if (e.type === 'boss' && e.stun > 0) { // 目を回している
      for (let i = 0; i < 3; i++) {
        const a = fx.t * 5 + i * 2.1;
        ctx.fillStyle = '#fff36b'; ctx.font = '900 16px system-ui, sans-serif';
        ctx.fillText('★', e.x + Math.cos(a) * r * 0.7, e.y - r * 1.6 + Math.sin(a) * 8);
      }
    }
  }

  // ボス専用: 怒りのオーラ・突撃の予告線
  function drawBossFx(ctx, world, e) {
    if (e.enraged) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(e.x, e.y, e.r * 0.5, e.x, e.y, e.r * 1.9);
      g.addColorStop(0, 'rgba(255,60,20,0)'); g.addColorStop(0.6, `rgba(255,60,20,${0.25 + 0.15 * Math.sin(fx.t * 10)})`); g.addColorStop(1, 'rgba(255,60,20,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(e.x, e.y, e.r * 1.9, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    if (e.phase === 'aim') {
      const k = 1 - e.aimT / e.aimMax;
      const locked = e.aimT <= e.aimMax * 0.45;
      const hw = e.r * 0.75;
      const blink = locked ? (Math.sin(fx.t * 40) > 0 ? 0.42 : 0.2) : 0.12 + k * 0.15;
      ctx.fillStyle = `rgba(255,40,30,${blink})`;
      ctx.fillRect(e.aimX - hw, e.y, hw * 2, H - e.y);
      ctx.strokeStyle = `rgba(255,120,100,${0.5 + k * 0.5})`; ctx.lineWidth = 2; ctx.setLineDash([10, 8]);
      ctx.strokeRect(e.aimX - hw, e.y, hw * 2, H - e.y); ctx.setLineDash([]);
      ctx.font = '900 34px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(60,0,0,.8)';
      ctx.strokeText('！', e.aimX, SWARM_Y - 90); ctx.fillStyle = '#ff4d3d'; ctx.fillText('！', e.aimX, SWARM_Y - 90);
    }
    if (e.phase === 'charge') { // 残像
      ctx.fillStyle = 'rgba(255,120,60,.25)';
      for (let i = 1; i <= 3; i++) { ctx.beginPath(); ctx.ellipse(e.x, e.y - i * 26, e.r * 0.6, e.r * 0.9, 0, 0, Math.PI * 2); ctx.fill(); }
    }
  }

  function drawStings(ctx, world) {
    for (const st of world.stings) {
      const a = Math.atan2(st.vy, st.vx);
      ctx.save(); ctx.translate(st.x, st.y); ctx.rotate(a);
      ctx.fillStyle = 'rgba(255,80,40,.35)'; ctx.beginPath(); ctx.ellipse(-8, 0, 12, 4, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#2a0a00'; ctx.strokeStyle = '#ff9a5a'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(10, 0); ctx.lineTo(-6, -4); ctx.lineTo(-6, 4); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.restore();
    }
  }

  function drawBossBar(ctx, e) {
    const x0 = 24, bw = W - 48, y = 84, frac = Math.max(0, e.hp / e.maxHp);
    ctx.fillStyle = 'rgba(20,5,0,.65)'; ctx.beginPath(); roundRect(ctx, x0 - 4, y - 18, bw + 8, 34, 8); ctx.fill();
    ctx.font = '900 11px system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillStyle = e.enraged ? '#ff8a6a' : '#ffe9a8';
    const st = e.stun > 0 ? '　チャンス！ダメージ2倍' : e.phase === 'berserk' ? '　最後の突進' : e.enraged ? '　激怒' : '';
    ctx.fillText('女王スズメバチ' + st, x0 + 2, y - 8);
    ctx.textAlign = 'right'; ctx.fillStyle = '#fff'; ctx.fillText(BZ.displayHp(e.hp) + ' / ' + e.maxHp, x0 + bw - 2, y - 8);
    ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(x0, y, bw, 10);
    const g = ctx.createLinearGradient(x0, 0, x0 + bw, 0);
    g.addColorStop(0, '#ff3d2e'); g.addColorStop(1, e.enraged ? '#ff9a3d' : '#ffd23f');
    ctx.fillStyle = e.stun > 0 ? '#7cf3ff' : g; ctx.fillRect(x0, y, bw * frac, 10);
    ctx.fillStyle = 'rgba(255,255,255,.7)'; ctx.fillRect(x0 + bw * 0.5 - 1, y, 2, 10); // 怒りのライン
    ctx.strokeStyle = '#fff3c4'; ctx.lineWidth = 1.5; ctx.strokeRect(x0, y, bw, 10);
  }

  function drawMystery(ctx, g) {
    const halfW = (ROAD_R - ROAD_L) / 2;
    // 分かれ道の生け垣（ゲートの手前に伸びる。ここに入ると反対側へ渡れない）
    if (!g.used) {
      const y0 = g.y + 20, y1 = g.y + BZ.FORK_LEN;
      ctx.fillStyle = '#3f7a2a'; ctx.beginPath(); roundRect(ctx, MID - 7, y0, 14, y1 - y0, 7); ctx.fill();
      for (let yy = y0 + 6; yy < y1; yy += 12) drawFlower(ctx, MID, yy, 4, '#ff9de2', fx.t + yy);
    }
    for (const side of ['left', 'right']) {
      const x0 = side === 'left' ? ROAD_L + 4 : MID + 10;
      const w = halfW - 14, h = 50, y = g.y - h / 2;
      if (g.used) {
        // くぐった後は両方の中身を見せる
        const a = Math.max(0, 1 - (g.y - SWARM_Y) / 70);
        if (a <= 0) continue;
        const gate = g[side], good = BZ.isGoodGate(gate), mine = g.chosen === side;
        ctx.globalAlpha = a * (mine ? 1 : 0.55);
        ctx.fillStyle = good ? 'rgba(80,200,130,.6)' : 'rgba(200,60,80,.6)';
        ctx.beginPath(); roundRect(ctx, x0, y, w, h, 12); ctx.fill();
        ctx.font = '900 22px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = '#fff'; ctx.fillText(BZ.gateLabel(gate), x0 + w / 2, g.y + 2);
        ctx.globalAlpha = 1;
        continue;
      }
      const lockedHere = g.lock === side;
      const pulse = 0.5 + 0.5 * Math.sin(fx.t * 6 + (side === 'left' ? 0 : 1.5));
      const grad = ctx.createLinearGradient(x0, y, x0 + w, y + h);
      grad.addColorStop(0, `rgba(170,110,255,${0.55 + pulse * 0.2})`); grad.addColorStop(1, `rgba(255,170,60,${0.55 + (1 - pulse) * 0.2})`);
      ctx.fillStyle = grad;
      ctx.beginPath(); roundRect(ctx, x0, y, w, h, 12); ctx.fill();
      ctx.strokeStyle = lockedHere ? '#fff' : '#ffe9a8'; ctx.lineWidth = lockedHere ? 4 : 2.5; ctx.stroke();
      // きらきら
      for (let i = 0; i < 3; i++) {
        const sx = x0 + hash(i + g.y * 0.01 | 0) * w, sy = y + ((fx.t * 30 + i * 17) % h);
        ctx.fillStyle = 'rgba(255,255,255,.8)'; ctx.fillRect(sx, sy, 2, 2);
      }
      const shake = lockedHere ? Math.sin(fx.t * 50) * 2 : 0;
      ctx.font = '900 30px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(40,10,60,.8)';
      ctx.strokeText('？', x0 + w / 2 + shake, g.y + 2); ctx.fillStyle = '#fff'; ctx.fillText('？', x0 + w / 2 + shake, g.y + 2);
    }
  }

  function drawRoulette(ctx, r, world) {
    const y = r.y, h = 58;
    const shown = r.used ? r.result : BZ.reelWeapon(r, world.time);
    const a = r.used ? Math.max(0, 1 - (r.y - SWARM_Y) / 60) : 1;
    if (a <= 0) return;
    ctx.globalAlpha = a;
    const c = WEAPON_COLOR[shown];
    ctx.fillStyle = 'rgba(30,15,40,.75)'; ctx.beginPath(); roundRect(ctx, ROAD_L + 2, y - h / 2, ROAD_R - ROAD_L - 4, h, 14); ctx.fill();
    ctx.strokeStyle = c; ctx.lineWidth = 3; ctx.stroke();
    // 電球
    for (let i = 0; i < 14; i++) {
      const on = (Math.floor(fx.t * 10) + i) % 2 === 0;
      ctx.fillStyle = on ? '#fff36b' : 'rgba(255,240,150,.25)';
      ctx.beginPath(); ctx.arc(ROAD_L + 14 + i * ((ROAD_R - ROAD_L - 28) / 13), y - h / 2 + 1, 2.6, 0, Math.PI * 2); ctx.fill();
    }
    ctx.font = '800 10px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffe9a8'; ctx.fillText(r.used ? 'ゲット！' : '武器ルーレット（必ずくぐる）', MID, y - 16);
    // 絵柄の窓
    ctx.fillStyle = '#120818'; ctx.beginPath(); roundRect(ctx, MID - 70, y - 8, 140, 30, 8); ctx.fill();
    ctx.strokeStyle = c; ctx.lineWidth = 2; ctx.stroke();
    ctx.font = '900 17px system-ui, sans-serif'; ctx.fillStyle = c;
    const lv = world.levels[shown];
    const tag = shown === world.weapon ? (lv < BZ.MAX_LEVEL ? ' ▲Lv' + (lv + 1) : ' MAX') : '';
    ctx.fillText(WEAPON_ICON[shown] + ' ' + BZ.WEAPONS[shown].name + tag, MID, y + 7);
    ctx.globalAlpha = 1;
  }

  function drawGate(ctx, g) {
    if (g.mystery) return drawMystery(ctx, g);
    const halfW = (ROAD_R - ROAD_L) / 2;
    for (const side of ['left', 'right']) {
      if (g.used) continue; // くぐった組は消える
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
    ctx.fillText(`${WEAPON_ICON[world.weapon]} ${BZ.WEAPONS[world.weapon].name} Lv${world.levels[world.weapon]}`, pad + 12, H - pad - 17);
    // コンボ
    if (world.combo >= 3) {
      const m = BZ.comboMult(world.combo);
      const sc = 1 + fx.comboPop * 0.25;
      ctx.save(); ctx.translate(W - 20, H - pad - 40); ctx.scale(sc, sc);
      ctx.textAlign = 'right'; ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(30,10,0,.85)';
      ctx.font = '900 22px system-ui, sans-serif';
      ctx.strokeText(world.combo + ' コンボ', 0, 0); ctx.fillStyle = world.fever > 0 ? '#ff9af0' : '#ffd23f'; ctx.fillText(world.combo + ' コンボ', 0, 0);
      ctx.font = '800 12px system-ui, sans-serif';
      const nextF = BZ.FEVER_EVERY - (world.combo % BZ.FEVER_EVERY);
      const sub = `スコア×${m.toFixed(2)}  フィーバーまで${nextF}`;
      ctx.strokeText(sub, 0, 20); ctx.fillStyle = '#fff'; ctx.fillText(sub, 0, 20);
      // 残り時間のゲージ
      ctx.fillStyle = 'rgba(0,0,0,.4)'; ctx.fillRect(-120, 30, 120, 4);
      ctx.fillStyle = '#ffd23f'; ctx.fillRect(-120 * world.comboT / BZ.COMBO_TIME, 30, 120 * world.comboT / BZ.COMBO_TIME, 4);
      ctx.restore();
    }
    // フィーバー中は画面のふちが光る
    if (world.fever > 0) {
      const a = 0.35 + 0.25 * Math.sin(fx.t * 12);
      ctx.strokeStyle = `hsla(${(fx.t * 300) % 360},100%,65%,${a})`; ctx.lineWidth = 10; ctx.strokeRect(5, 5, W - 10, H - 10);
      ctx.font = '900 14px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#ff9af0';
      ctx.fillText(`FEVER ${world.fever.toFixed(1)}`, MID, H - 18);
    }
    if (world.boss && world.boss.hp > 0) drawBossBar(ctx, world.boss);
    // 大きな文字
    if (fx.banner) {
      const b = fx.banner, k = 1 - b.life / b.max;
      const sc = k < 0.12 ? 0.5 + k / 0.12 * 0.7 : 1.2 - Math.min(0.2, (k - 0.12) * 2);
      ctx.save(); ctx.translate(MID, 250); ctx.scale(sc, sc); ctx.globalAlpha = Math.min(1, b.life * 3);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = '900 34px system-ui, sans-serif'; ctx.lineWidth = 7; ctx.strokeStyle = 'rgba(30,10,0,.9)';
      ctx.strokeText(b.text, 0, 0); ctx.fillStyle = b.color; ctx.fillText(b.text, 0, 0);
      if (b.sub) { ctx.font = '800 14px system-ui, sans-serif'; ctx.lineWidth = 4; ctx.strokeText(b.sub, 0, 32); ctx.fillStyle = '#fff'; ctx.fillText(b.sub, 0, 32); }
      ctx.restore();
    }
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
      for (const r of world.roulettes) drawRoulette(ctx, r, world);
      for (const it of world.items) drawItem(ctx, it);
      if (world.boss && world.boss.hp > 0) drawBossFx(ctx, world, world.boss);
      drawBullets(ctx, world);
      const es = world.enemies.slice().sort((a, b) => a.y - b.y);
      for (const e of es) drawHornet(ctx, e);
      drawStings(ctx, world);
      for (const sl of fx.slams) {
        ctx.strokeStyle = `rgba(255,220,180,${sl.life * 2})`; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.ellipse(sl.x, sl.y + 30, (0.5 - sl.life) * 260 + 20, (0.5 - sl.life) * 60 + 6, 0, 0, Math.PI * 2); ctx.stroke();
      }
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
    if (fx.flash > 0) { ctx.fillStyle = `rgba(${fx.flashColor},${Math.min(0.7, fx.flash)})`; ctx.fillRect(0, 0, W, H); }
    if (world) drawHud(ctx, world);
  }

  window.Render = { draw, update, onEvents, reset, fx, banner, LIMITS: { MAX_PARTICLES, MAX_FLOATERS, MAX_DRAWN_BEES } };
})();
