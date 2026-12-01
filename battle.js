// 삼국 정벌 v3 — 전술 전투 (헥스) + 일기토 화면. window.Battle.open(cfg) → Promise<result>
(() => {
  'use strict';
  const MAX_ROUND = 10;
  const T = {
    plain: { n: '평지', cost: 1, def: 1.0 },
    forest: { n: '숲', cost: 2, def: 1.25 },
    mount: { n: '산', cost: 3, def: 1.45 },
    river: { n: '강', cost: 2, def: 0.8 },
    castle: { n: '성', cost: 1, def: 1.35 },
  };
  const $ = (id) => document.getElementById(id);
  const wait = (ms) => new Promise((r) => setTimeout(r, B && B.fast ? 0 : ms));
  let B = null;

  // ── generic soldier portrait (pixel art drawn on a canvas, per kingdom colour) ──
  const soldierCache = {};
  function soldier(color) {
    if (soldierCache[color]) return soldierCache[color];
    const cv = document.createElement('canvas'); cv.width = 32; cv.height = 32;
    const g = cv.getContext('2d');
    const P = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
    P(0, 0, 32, 32, '#1b2a3a'); for (let y = 0; y < 32; y += 2) for (let x = (y / 2) % 2; x < 32; x += 2) if ((x * 7 + y * 3) % 5 === 0) P(x, y, 1, 1, '#24384c');
    P(9, 22, 14, 10, color); P(7, 25, 18, 7, color); P(9, 22, 14, 2, '#00000055'); P(14, 24, 4, 8, '#d8c890'); // armour + collar
    P(11, 11, 10, 11, '#e0b48a'); P(11, 19, 10, 3, '#c89870'); // face
    P(13, 15, 2, 2, '#1a1a1a'); P(18, 15, 2, 2, '#1a1a1a'); P(14, 19, 4, 1, '#7a4a30');
    P(9, 6, 14, 6, '#5a5a62'); P(8, 10, 16, 2, '#3a3a42'); P(15, 2, 2, 4, color); P(14, 1, 4, 2, color); // helmet + plume
    P(9, 6, 14, 1, '#8a8a96');
    P(26, 4, 2, 28, '#7a5a3a'); P(25, 1, 4, 4, '#c0c8d0'); // spear
    return (soldierCache[color] = cv.toDataURL());
  }
  const pimg = (g) => g.img || (g.portrait ? `portraits/${g.portrait}.png` : soldier(g.color || '#888'));

  // ── grid ──
  const nbr = (c, r) => (r & 1 ? [[1, 0], [-1, 0], [1, -1], [0, -1], [1, 1], [0, 1]] : [[1, 0], [-1, 0], [0, -1], [-1, -1], [0, 1], [-1, 1]])
    .map(([dc, dr]) => [c + dc, r + dr]).filter(([x, y]) => x >= 0 && y >= 0 && x < B.C && y < B.Rw);
  const cube = (c, r) => { const x = c - (r - (r & 1)) / 2; return [x, r, -x - r]; };
  const hdist = (a, b) => { const p = cube(a.c, a.r), q = cube(b.c, b.r); return Math.max(Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1]), Math.abs(p[2] - q[2])); };
  const key = (c, r) => c + ',' + r;

  function genTerrain(rng) {
    const { C, Rw } = B;
    const g = Array.from({ length: Rw }, () => Array(C).fill('plain'));
    const blob = (type, n, c0, c1, r0, r1) => {
      for (let i = 0; i < n; i++) {
        const c = c0 + Math.floor(rng() * (c1 - c0 + 1)), r = r0 + Math.floor(rng() * (r1 - r0 + 1));
        g[r][c] = type; for (const [x, y] of nbr(c, r)) if (rng() < 0.55) g[y][x] = type;
      }
    };
    if (B.portrait) {
      blob('forest', 4, 0, C - 1, 2, Rw - 3); blob('mount', 2, 0, C - 1, 3, Rw - 4);
      if (rng() < 0.7) { let r = 5 + Math.floor(rng() * 2); for (let c = 0; c < C; c++) { g[r][c] = 'river'; if (c % 2 && rng() < 0.5) r = Math.max(4, Math.min(7, r + (rng() < 0.5 ? -1 : 1))); } }
    } else {
      blob('forest', 4, 1, C - 2, 0, Rw - 1); blob('mount', 2, 3, C - 3, 0, Rw - 1);
      if (rng() < 0.7) { let c = 4 + Math.floor(rng() * 3); for (let r = 0; r < Rw; r++) { g[r][c] = 'river'; if (r % 2 && rng() < 0.5) c = Math.max(3, Math.min(7, c + (rng() < 0.5 ? -1 : 1))); } }
    }
    return g;
  }

  // ── layout + pixel terrain ──
  function layout() {
    const field = $('bField'), cv = $('bCv');
    const W = field.clientWidth, H = field.clientHeight;
    const R = Math.max(12, Math.min(W / (B.C + 0.5) / Math.sqrt(3), (H - 4) / (1.5 * (B.Rw - 1) + 2)));
    const w = Math.sqrt(3) * R;
    const cw = Math.ceil(w * (B.C + 0.5)), ch = Math.ceil(R * (1.5 * (B.Rw - 1) + 2));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = cw * dpr; cv.height = ch * dpr; cv.style.width = cw + 'px'; cv.style.height = ch + 'px';
    return { R, w, cw, ch, dpr };
  }
  const center = (c, r) => ({ x: B.L.w * (c + 0.5 * (r & 1)) + B.L.w / 2, y: r * 1.5 * B.L.R + B.L.R });
  function hexAt(x, y) {
    let best = null, bd = 1e9;
    for (let r = 0; r < B.Rw; r++) for (let c = 0; c < B.C; c++) { const p = center(c, r), d = (p.x - x) ** 2 + (p.y - y) ** 2; if (d < bd) { bd = d; best = { c, r }; } }
    return bd <= (B.L.R * 1.05) ** 2 ? best : null;
  }
  function hash(a, b, s) { let h = (a * 374761393 + b * 668265263 + s * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
  const PAL = { plain: ['#b8743a', '#a8642e', '#c98a46', '#6f9a3a', '#5c8a2e'], forest: ['#2e6a2a', '#245a22', '#3a7a30'], mount: ['#a8642e', '#b8743a', '#8a5a2e'], river: ['#2f63e0', '#3a72f0', '#2858c8'], castle: ['#8c8c8c', '#9c9c9c', '#7a7a7a'] };
  function hexPath(g, c, r, s = 1) {
    const p = center(c, r), R = B.L.R * s; g.beginPath();
    for (let i = 0; i < 6; i++) { const a = Math.PI / 180 * (60 * i - 30); const x = p.x + R * Math.cos(a), y = p.y + R * Math.sin(a); i ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.closePath();
  }
  function paintTerrain() {
    const { cw, ch, R } = B.L;
    const off = document.createElement('canvas'); off.width = cw; off.height = ch;
    const g = off.getContext('2d'), px = Math.max(3, Math.round(R / 6)); B.L.px = px;
    g.fillStyle = '#000'; g.fillRect(0, 0, cw, ch);
    for (let y = 0; y < ch; y += px) for (let x = 0; x < cw; x += px) {
      const h = hexAt(x + px / 2, y + px / 2); if (!h) continue;
      const t = B.ter[h.r][h.c], pal = PAL[t], n = hash(x / px | 0, y / px | 0, B.seed);
      let col = pal[Math.floor(n * pal.length)];
      if (t === 'plain') col = n < 0.55 ? pal[n < 0.3 ? 0 : 1] : n < 0.8 ? pal[2] : pal[n < 0.9 ? 3 : 4];
      if (t === 'river' && n > 0.93) col = '#e8f0ff';
      if (t === 'castle') { const bx = (x / px) | 0, by = (y / px) | 0; col = (by % 3 === 0 || (bx + (by / 3 | 0) * 2) % 4 === 0) ? '#5c5c5c' : pal[Math.floor(n * 3)]; }
      g.fillStyle = col; g.fillRect(x, y, px, px);
    }
    const blk = (x, y, c) => { g.fillStyle = c; g.fillRect(Math.round(x / px) * px, Math.round(y / px) * px, px, px); };
    for (let r = 0; r < B.Rw; r++) for (let c = 0; c < B.C; c++) {
      const t = B.ter[r][c], p = center(c, r);
      if (t === 'forest') for (const [dx, dy] of [[-0.45, 0.1], [0.4, 0.15], [0, -0.35]]) {
        const tx = p.x + dx * R, ty = p.y + dy * R;
        for (let i = 0; i < 4; i++) for (let j = -i; j <= i; j++) blk(tx + j * px, ty + (i - 2) * px, i === 0 ? '#7ccf5a' : j < 0 ? '#5fb04a' : '#3f8a34');
        blk(tx, ty + 2 * px, '#5a3a1a');
      } else if (t === 'mount') { for (let i = 0; i < 6; i++) for (let j = -i; j <= i; j++) blk(p.x + j * px, p.y + (i - 3.2) * px, i < 2 ? '#f4f8ff' : j < 0 ? '#c8d4e8' : '#7a8aa8'); }
      else if (t === 'castle') { for (let j = -3; j <= 3; j++) { blk(p.x + j * px, p.y - 3 * px, j % 2 ? '#d8d8d8' : '#3a3a3a'); blk(p.x + j * px, p.y - 2 * px, '#d8d8d8'); } blk(p.x, p.y + px, '#2a1a0a'); blk(p.x, p.y + 2 * px, '#2a1a0a'); }
    }
    g.strokeStyle = 'rgba(0,0,0,.3)'; g.lineWidth = 1;
    for (let r = 0; r < B.Rw; r++) for (let c = 0; c < B.C; c++) { hexPath(g, c, r); g.stroke(); }
    B.terrain = off;
  }

  // ── units ──
  const unitAt = (c, r) => B.units.find((u) => u.c === c && u.r === r && u.t > 0);
  const sideGen = (side) => B[side].gen;
  const power = (u) => u.t * (0.6 + sideGen(u.side).lead / 125) * u.mor;
  const alive = (s) => B.units.filter((u) => u.side === s && u.t > 0);
  const sum = (s) => alive(s).reduce((a, u) => a + u.t, 0);
  function makeUnits(side, troops, spots) {
    const total = Math.max(5, troops * 10), k = Math.max(1, Math.min(4, Math.ceil(troops / 5)));
    const share = k === 1 ? [1] : [0.4, ...Array(k - 1).fill(0.6 / (k - 1))];
    return share.map((sh, i) => ({ id: side + i, side, c: spots[i][0], r: spots[i][1], t: Math.max(3, Math.round(total * sh)), gen: i === 0, mor: 1, moved: false, acted: false }));
  }
  const canAct = (u) => u.side === B.pside && u.t > 0 && !u.acted && !B.busy && !B.over;

  function draw() {
    const cv = $('bCv'), g = cv.getContext('2d'), { dpr, R } = B.L, now = performance.now();
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.imageSmoothingEnabled = false;
    g.drawImage(B.terrain, 0, 0);
    const pulse = 0.5 + 0.5 * Math.sin(now / 160);
    if (B.sel) {
      for (const k of B.reach.keys()) { const [c, r] = k.split(',').map(Number); hexPath(g, c, r, 0.9); g.fillStyle = 'rgba(255,255,255,.25)'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke(); }
    }
    // attackable enemies: pulsing red outline (selected unit, else any unit that can still act)
    const tg = B.sel ? B.targets : [];
    for (const e of tg) { hexPath(g, e.c, e.r, 0.92); g.fillStyle = `rgba(255,40,40,${0.18 + 0.2 * pulse})`; g.fill(); g.strokeStyle = '#ff3a3a'; g.lineWidth = 2 + 2 * pulse; g.stroke(); }
    if (B.bad && now < B.bad.until) { const p = center(B.bad.c, B.bad.r); g.save(); g.translate(Math.sin(now / 25) * 4, 0); hexPath(g, B.bad.c, B.bad.r, 0.9); g.strokeStyle = '#ff3a3a'; g.lineWidth = 3; g.stroke(); g.restore(); void p; }
    for (const u of B.units) {
      if (u.t <= 0) continue;
      const p = center(u.c, u.r), s = Math.round(R * 1.3), fh = Math.round(s * 0.72);
      let ox = 0; if (u.hit && now < u.hit) ox = Math.sin(now / 18) * 4;
      const x = Math.round(p.x - s / 2 + ox), y = Math.round(p.y - fh * 0.95);
      const enemy = u.side !== B.pside;
      g.fillStyle = enemy ? '#ff2a2a' : '#000'; g.fillRect(x - 3, y - 3, s + 6, fh + 6);
      g.fillStyle = '#000'; g.fillRect(x - 1, y - 1, s + 2, fh + 2);
      g.fillStyle = B.colors[u.side]; g.fillRect(x, y, s, fh);
      g.fillStyle = 'rgba(255,255,255,.8)'; g.fillRect(x, y, s, 2); g.fillRect(x, y, 2, fh);
      if (u.gen) { g.fillStyle = '#ffd84a'; g.font = `${Math.round(fh * 0.7)}px Galmuri11, monospace`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('將', x + s / 2, y + fh / 2 + 1); }
      if (u.hit && now < u.hit) { g.fillStyle = `rgba(255,255,255,${(u.hit - now) / 300})`; g.fillRect(x, y, s, fh); }
      const label = String(u.t), fs = Math.max(12, Math.round(R * 0.55));
      g.font = `${fs}px Galmuri11, monospace`; g.textAlign = 'center'; g.textBaseline = 'middle';
      const tw = g.measureText(label).width + 8;
      g.fillStyle = '#000'; g.fillRect(p.x - tw / 2 + ox, p.y + R * 0.2, tw, fs + 3);
      g.fillStyle = u.acted && !enemy ? '#888' : '#fff'; g.fillText(label, p.x + ox, p.y + R * 0.2 + fs / 2 + 2);
      if (canAct(u)) { g.fillStyle = '#7dff8a'; g.beginPath(); g.arc(x + s + 2, y - 1, Math.max(4, R * 0.18), 0, 7); g.fill(); g.strokeStyle = '#000'; g.lineWidth = 1.5; g.stroke(); }
      if (B.sel === u) { hexPath(g, u.c, u.r, 0.96); g.strokeStyle = (now / 250 | 0) % 2 ? '#fff' : '#ffd84a'; g.lineWidth = 3; g.stroke(); }
    }
    for (const f of B.fx) {
      const k = (now - f.t0) / 900; if (k > 1) continue;
      const p = center(f.c, f.r);
      g.font = `${Math.round(Math.max(24, R * 1.05))}px Galmuri11, monospace`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.lineWidth = 4; g.strokeStyle = '#000'; g.strokeText(f.txt, p.x, p.y - R * (0.6 + k * 0.8));
      g.fillStyle = f.col; g.fillText(f.txt, p.x, p.y - R * (0.6 + k * 0.8));
    }
    B.fx = B.fx.filter((f) => now - f.t0 < 900);
  }
  let raf = 0;
  const loop = () => { if (!B) return; draw(); raf = requestAnimationFrame(loop); };

  // ── rules ──
  function reach(u) {
    const m = new Map(), q = [[u.c, u.r, 3]]; m.set(key(u.c, u.r), 3);
    while (q.length) {
      const [c, r, mp] = q.shift();
      for (const [x, y] of nbr(c, r)) {
        if (unitAt(x, y)) continue;
        const left = mp - T[B.ter[y][x]].cost;
        if (left < 0 && mp !== 3) continue;
        const lv = Math.max(left, 0);
        if ((m.get(key(x, y)) ?? -1) >= lv) continue;
        m.set(key(x, y), lv); if (left > 0) q.push([x, y, lv]);
      }
    }
    m.delete(key(u.c, u.r));
    return m;
  }
  const enemiesNear = (u) => nbr(u.c, u.r).map(([x, y]) => unitAt(x, y)).filter((o) => o && o.side !== u.side);
  function strike(a, d) {
    const pa = power(a), pd = power(d) * T[B.ter[d.r][d.c]].def * (B.ter[d.r][d.c] === 'castle' ? 1 + 0.15 * B.fort : 1);
    const ga = sideGen(a.side), gd = sideGen(d.side);
    let dmg = Math.max(1, Math.round(0.42 * pa * (pa / (pa + pd)) * (0.8 + 0.4 * B.rng()) * (1 + ga.war / 400)));
    let back = Math.max(0, Math.round(0.24 * pd * (pd / (pa + pd)) * (0.8 + 0.4 * B.rng()) * (0.8 + gd.int / 250)));
    if (B.ter[a.r][a.c] === 'river') dmg = Math.round(dmg * 0.8);
    dmg = Math.min(dmg, d.t); back = Math.min(back, a.t);
    d.t -= dmg; a.t -= back; a.acted = true; a.moved = true;
    const now = performance.now();
    d.hit = now + 300; if (back) a.hit = now + 300;
    B.fx.push({ c: d.c, r: d.r, txt: '-' + dmg, col: '#ffef5a', t0: now });
    if (back) B.fx.push({ c: a.c, r: a.r, txt: '-' + back, col: '#ff9a7a', t0: now + 120 });
    log(`${unitName(a)} → ${unitName(d)} -${dmg}${back ? ` (반격 -${back})` : ''}`);
    strip();
    checkOver();
  }
  const unitName = (u) => (u.gen ? sideGen(u.side).name : B[u.side].fname + ' 부대');

  function checkOver() {
    if (B.over) return true;
    for (const s of ['att', 'def']) {
      const genDead = !alive(s).some((u) => u.gen);
      if (!alive(s).length || genDead) { endBattle(s === 'att' ? 'def' : 'att', genDead && alive(s).length ? `${sideGen(s).name} 부대 붕괴, 남은 군사가 흩어졌다` : '적군 전멸'); return true; }
    }
    return false;
  }
  function endBattle(winner, why) {
    if (B.over) return;
    B.over = true; B.sel = null;
    const loser = winner === 'att' ? 'def' : 'att';
    const res = { win: winner === 'att', attLeft: Math.round(sum('att') / 10 * (loser === 'att' ? 0.5 : 1)), defLeft: Math.round(sum('def') / 10 * (loser === 'def' ? 0.5 : 1)), duel: B.duelRes, why, mode: 'manual' };
    log(why); strip(); buttons();
    resultCard(winner, why, res);
  }
  function resultCard(winner, why, res) {
    const mine = winner === B.pside, d = B.duelRes;
    let stamp = winner === 'att' ? '함락!' : '격퇴!';
    if (d && d.captured) stamp = `${B[d.loser].gen.name} 사로잡힘!`;
    else if (alive(winner === 'att' ? 'def' : 'att').length && !alive(winner === 'att' ? 'def' : 'att').some((u) => u.gen)) stamp = `${B[winner === 'att' ? 'def' : 'att'].gen.name} 패주!`;
    const bar = (s) => { const st = B.start[s], now = s === 'att' ? res.attLeft * 10 : res.defLeft * 10; return `<div class="rbar"><i style="width:100%" data-to="${Math.max(0, Math.min(100, now / st * 100))}"></i></div><div class="rnum">${st} → ${Math.max(0, now)}</div>`; };
    const box = $('bResult');
    box.innerHTML = `<div class="rc"><div class="rtitle ${mine ? 'gw' : 'gl'}">${mine ? '승리' : '패배'}</div>
      <div class="rrow"><div><img src="${pimg(B.att.gen)}"><b>${B.att.gen.name}</b><small>공격 · ${B.att.fname}</small>${bar('att')}</div>
      <div><img src="${pimg(B.def.gen)}"><b>${B.def.gen.name}</b><small>방어 · ${B.def.fname}</small>${bar('def')}</div></div>
      <div class="rwhy">${why}</div><div class="stamp">${stamp}</div>
      <button class="rb go" id="bDone" style="visibility:hidden">지도로 돌아가기</button></div>`;
    box.classList.add('show');
    requestAnimationFrame(() => requestAnimationFrame(() => box.querySelectorAll('.rbar i').forEach((i) => (i.style.width = i.dataset.to + '%'))));
    setTimeout(() => { const b = $('bDone'); if (b) { b.style.visibility = 'visible'; b.onclick = () => close(res); } }, B.fast ? 0 : 1500);
  }
  function close(res) { cancelAnimationFrame(raf); ['battle', 'bResult', 'bDuelM'].forEach((id) => $(id).classList.remove('show')); const done = B.done; B = null; done(res); }

  // ── log / tip ──
  function log(msg) { B.logAll.unshift(msg); renderLog(); }
  function renderLog() { const el = $('bLog'); el.innerHTML = (B.logOpen ? B.logAll.slice(0, 12) : B.logAll.slice(0, 2)).map((m) => `<div>${m}</div>`).join('') || '<div>&nbsp;</div>'; }
  function tip(msg, c, r) {
    const t = $('bTip'); t.textContent = msg; t.classList.remove('show'); void t.offsetWidth; t.classList.add('show');
    if (c != null) B.bad = { c, r, until: performance.now() + 380 };
  }

  // ── input ──
  function onTap(e) {
    if (!B || B.over || B.busy || B.duelOn) return;
    const rect = $('bCv').getBoundingClientRect();
    const h = hexAt(e.clientX - rect.left, e.clientY - rect.top); if (!h) return;
    const u = unitAt(h.c, h.r);
    if (B.sel) {
      const a = B.sel;
      if (u && u.side !== B.pside) {
        if (B.targets.includes(u)) { desel(); strike(a, u); afterAct(); return; }
        tip('붙어 있는 적만 공격할 수 있다 · 먼저 다가가라', h.c, h.r); return;
      }
      if (!u && !a.moved && B.reach.has(key(h.c, h.r))) {
        a.c = h.c; a.r = h.r; a.moved = true; select(a);
        if (!B.targets.length) { a.acted = true; desel(); }
        afterAct(); return;
      }
      if (!u) {
        const t = T[B.ter[h.r][h.c]];
        tip(a.moved ? '이미 이동했다 · 공격하거나 다른 부대를 고르자' : `이동력 부족 · 한 턴 3칸 (숲 2 · 산 3 · 강 2) · 여기는 ${t.n}`, h.c, h.r); return;
      }
    }
    if (u && u.side === B.pside) { if (u.acted) { tip('이미 행동한 부대다', h.c, h.r); return; } select(u); return; }
    if (u) { tip('먼저 내 부대(● 표시)를 고르자', h.c, h.r); return; }
    desel(); buttons();
  }
  function select(u) { B.sel = u; B.reach = u.moved ? new Map() : reach(u); B.targets = enemiesNear(u); buttons(); }
  function desel() { B.sel = null; B.reach = new Map(); B.targets = []; }
  function afterAct() {
    buttons(); if (B.over) return;
    if (alive(B.pside).every((u) => u.acted)) { const rd = B.round; setTimeout(() => { if (B && !B.over && B.round === rd && alive(B.pside).every((u) => u.acted)) endPlayerPhase(); }, 350); }
  }

  // shared mover (AI and 전군 돌격)
  async function advance(u, side) {
    const foes = alive(side === 'att' ? 'def' : 'att'); if (!foes.length) return;
    const castle = B.castle;
    const goal = side === 'att' && castle && !unitAt(castle.c, castle.r) ? castle : foes.reduce((a, b) => (hdist(u, a) <= hdist(u, b) ? a : b));
    const m = reach(u); let best = null, bd = hdist(u, goal);
    for (const k of m.keys()) { const [c, r] = k.split(',').map(Number); const d = hdist({ c, r }, goal) - T[B.ter[r][c]].def * 0.3; if (d < bd) { bd = d; best = { c, r }; } }
    if (best) { u.c = best.c; u.r = best.r; u.moved = true; await wait(200); }
  }
  async function charge() {
    if (!B || B.busy || B.over) return;
    desel(); B.busy = true; buttons();
    for (const u of alive(B.pside)) {
      if (B.over || u.acted) continue;
      let ens = enemiesNear(u);
      if (!ens.length && !u.moved) { await advance(u, B.pside); ens = enemiesNear(u); }
      if (ens.length) { strike(u, ens.reduce((a, b) => (a.t <= b.t ? a : b))); await wait(280); }
      u.acted = true;
    }
    B.busy = false;
    if (B && !B.over) endPlayerPhase();
  }

  // ── AI ──
  async function aiPhase(side) {
    B.busy = true; buttons();
    const castle = B.castle;
    for (const u of alive(side)) {
      if (B.over || u.t <= 0) continue;
      let ens = enemiesNear(u);
      const hold = side === 'def' && u.gen && castle && u.c === castle.c && u.r === castle.r;
      if (!ens.length && !hold) {
        const fs = alive(side === 'att' ? 'def' : 'att'); if (!fs.length) break;
        const near = fs.reduce((a, b) => (hdist(u, a) <= hdist(u, b) ? a : b));
        if (!(side === 'def' && hdist(u, near) > 4 && B.round < 4)) { await advance(u, side); ens = enemiesNear(u); }
      }
      if (u.gen && !B.duelDone && ens.some((o) => o.gen) && !sideGen(side).generic && !sideGen(B.pside).generic && sideGen(side).war >= sideGen(B.pside).war - 5) {
        const ok = await duelAsk(); if (B.over) return;
        if (ok) { await duel(); if (B.over) return; continue; }
        for (const o of alive(B.pside)) o.mor = Math.max(0.6, o.mor - 0.1);
        log('일기토를 거절했다. 아군 사기 하락');
      }
      if (ens.length) { strike(u, ens.reduce((a, b) => (a.t <= b.t ? a : b))); await wait(320); }
    }
    B.busy = false;
  }
  async function endPlayerPhase() {
    if (!B || B.over || B.busy || B.ending) return;
    B.ending = true; desel();
    if (B.pside === 'att') { await aiPhase('def'); await roundEnd(); }
    else { await roundEnd(); if (B && !B.over) await aiPhase('att'); }
    if (!B || B.over) return;
    for (const u of B.units) { u.moved = false; u.acted = false; }
    B.ending = false; buttons();
  }
  async function roundEnd() {
    if (B.over) return;
    if (B.castle) { const o = unitAt(B.castle.c, B.castle.r); if (o && o.side === 'att') { endBattle('att', '성을 점령했다'); return; } }
    B.round++;
    if (B.round > MAX_ROUND) { endBattle('def', `${MAX_ROUND}라운드를 버텼다. 공격군 철수`); return; }
    strip();
  }

  // ── 일기토 screen ──
  function duelEligible() {
    const my = alive(B.pside).find((u) => u.gen);
    return !B.duelDone && my && !B.att.gen.generic && !B.def.gen.generic && enemiesNear(my).some((o) => o.gen);
  }
  function duelOpen() {
    const A = B.att.gen, Dg = B.def.gen;
    $('bDuelBox').innerHTML = `<div class="dk">일기토</div>
      <div class="dvs"><div><img src="${pimg(A)}"><b>${A.name}</b><small>공격 · 무력 ${A.war}</small><div class="hp"><i id="hpA" style="width:100%"></i></div></div>
      <div class="dx">VS</div>
      <div><img src="${pimg(Dg)}"><b>${Dg.name}</b><small>방어 · 무력 ${Dg.war}</small><div class="hp"><i id="hpD" style="width:100%"></i></div></div></div>
      <div class="dround" id="dRound"></div><div class="dlog" id="dLog"></div><div class="dbtns" id="dBtns"></div>`;
    $('bDuelM').classList.add('show');
  }
  function duelAsk() {
    return new Promise((res) => {
      B.duelOn = true; duelOpen();
      const foe = B.pside === 'att' ? 'def' : 'att';
      $('dRound').textContent = `${B[foe].gen.name}이(가) 일기토를 청한다!`;
      $('dBtns').innerHTML = `<button class="rb go" id="dY">받는다</button><button class="rb" id="dN">거절 (사기 하락)</button>`;
      $('dY').onclick = () => res(true);
      $('dN').onclick = () => { B.duelOn = false; $('bDuelM').classList.remove('show'); res(false); };
    });
  }
  const pickAI = () => { const r = B.rng(); return r < 0.5 ? 'atk' : r < 0.75 ? 'def' : 'sp'; };
  const CH = { atk: '공격', def: '방어', sp: '필살' };
  async function duel() {
    B.duelDone = true; B.duelOn = true;
    if (!$('bDuelM').classList.contains('show')) duelOpen();
    const me = B.pside, foe = me === 'att' ? 'def' : 'att';
    const hp = { att: 100, def: 100 };
    const setHp = () => { $('hpA').style.width = hp.att + '%'; $('hpD').style.width = hp.def + '%'; };
    const say = (t) => { const d = document.createElement('div'); d.textContent = t; $('dLog').prepend(d); while ($('dLog').children.length > 3) $('dLog').lastChild.remove(); };
    let round = 0;
    while (round < 5 && hp.att > 0 && hp.def > 0) {
      round++;
      $('dRound').textContent = `${round}합 · 어떻게 싸울까?`;
      const mine = B.fast ? pickAI() : await new Promise((res) => {
        $('dBtns').innerHTML = `<button class="rb go" data-c="atk">공격<small>안정적</small></button><button class="rb" data-c="def">방어<small>받아치기</small></button><button class="rb sp" data-c="sp">필살<small>크게, 읽히면 역습</small></button>`;
        $('dBtns').querySelectorAll('button').forEach((b) => (b.onclick = () => res(b.dataset.c)));
      });
      $('dBtns').innerHTML = '';
      const pick = { [me]: mine, [foe]: pickAI() };
      const roll = { att: B.att.gen.war + B.rng() * 30, def: B.def.gen.war + B.rng() * 30 };
      const base = { atk: 0.34, def: 0.12, sp: 0.58 };
      const dmg = { att: 0, def: 0 };
      for (const s of ['att', 'def']) {
        const o = s === 'att' ? 'def' : 'att';
        let d = roll[s] * base[pick[s]];
        if (pick[o] === 'def') d *= 0.45;
        if (pick[s] === 'sp' && pick[o] === 'def') { d = 0; dmg[s] += Math.round(roll[o] * 0.3); }
        dmg[o] += Math.round(d);
      }
      hp.att = Math.max(0, hp.att - dmg.att); hp.def = Math.max(0, hp.def - dmg.def); setHp();
      const nm = (s) => B[s].gen.name;
      say(`${round}합: ${nm('att')} ${CH[pick.att]} · ${nm('def')} ${CH[pick.def]} → ${[dmg.att ? `${nm('att')} -${dmg.att}` : '', dmg.def ? `${nm('def')} -${dmg.def}` : ''].filter(Boolean).join(', ') || '서로 막아냈다'}${(pick.att === 'sp' && pick.def === 'def') || (pick.def === 'sp' && pick.att === 'def') ? ' (필살 간파!)' : ''}`);
      $('dRound').textContent = `${round}합 결과`;
      document.querySelector('#bDuelBox .dvs').classList.remove('shake'); void document.body.offsetWidth; document.querySelector('#bDuelBox .dvs').classList.add('shake');
      await wait(650);
    }
    let res;
    const diff = hp.att - hp.def;
    if (hp.att > 0 && hp.def > 0 && Math.abs(diff) < 20) { res = { draw: true }; $('dRound').textContent = '승부가 나지 않았다. 두 장수가 물러났다'; }
    else {
      const l = hp.att <= 0 || (hp.def > 0 && diff < 0) ? 'att' : 'def', w = l === 'att' ? 'def' : 'att';
      const captured = (hp[l] <= 0) && B.rng() < 0.4;
      res = { winner: w, loser: l, loserGen: B[l].gen.id, captured };
      for (const u of B.units) if (u.side === l) u.mor = Math.max(0.5, u.mor - 0.25);
      const gu = alive(l).find((u) => u.gen);
      if (captured) { if (gu) gu.t = 0; $('dRound').innerHTML = `<span class="stamp2">${B[l].gen.name} 사로잡힘!</span>`; log(`일기토: ${B[l].gen.name} 사로잡힘! 장수를 잃은 군대가 무너진다`); }
      else { if (gu) gu.t = Math.max(1, Math.round(gu.t * 0.5)); $('dRound').innerHTML = `<span class="stamp2">${B[l].gen.name} 패주!</span>`; log(`일기토: ${B[l].gen.name} 패주! ${B[l].fname} 사기 하락`); }
    }
    B.duelRes = res;
    await new Promise((r) => { if (B.fast) return r(); $('dBtns').innerHTML = '<button class="rb go" id="dBack">전장으로</button>'; $('dBack').onclick = r; });
    $('bDuelM').classList.remove('show'); B.duelOn = false;
    strip();
    if (!checkOver()) buttons();
  }

  // ── HUD ──
  function strip() {
    if (!B) return;
    const A = B.att.gen, Dg = B.def.gen, sa = sum('att'), sd = sum('def');
    $('bTop').innerHTML = `<span class="pl">${B.place}</span><span>${B.year}년</span><span>R ${Math.min(B.round, MAX_ROUND)}/${MAX_ROUND}</span><span class="ph">${B.over ? '전투 끝' : B.busy ? '적군 행동 중' : '내 차례'}</span>`;
    $('bStrip').innerHTML = `<div class="sd a"><img src="${pimg(A)}"><div><b>${A.name} <em>병 ${sa}</em></b><small>공격 · ${B.att.fname}</small><div class="sbar"><i style="width:${Math.min(100, sa / B.start.att * 100)}%;background:${B.colorsL.att}"></i></div></div></div>
      <div class="svs">VS</div>
      <div class="sd d"><div><b><em>병 ${sd}</em> ${Dg.name}</b><small>방어 · ${B.def.fname}</small><div class="sbar"><i style="width:${Math.min(100, sd / B.start.def * 100)}%;background:${B.colorsL.def}"></i></div></div><img src="${pimg(Dg)}"></div>`;
  }
  function buttons() {
    if (!B) return;
    strip();
    const el = $('bBtns');
    if (B.over) { el.innerHTML = ''; return; }
    if (B.busy) { el.innerHTML = '<div class="wait">적군이 움직인다…</div>'; return; }
    const pct = Math.round((B.pside === 'att' ? B.p : 1 - B.p) * 100);
    el.innerHTML = `${duelEligible() ? '<button class="rb duel" id="bDuel">일기토!</button>' : ''}<button class="rb go" id="bCharge">전군 돌격</button>
      <button class="rb" id="bEnd">라운드 종료</button><button class="rb" id="bAuto">자동 ${pct}%</button><button class="rb" id="bRet">퇴각</button>`;
    $('bCharge').onclick = charge;
    $('bEnd').onclick = endPlayerPhase;
    $('bAuto').onclick = () => close({ mode: 'auto' });
    $('bRet').onclick = () => {
      if (B.pside === 'att') endBattle('def', '퇴각했다');
      else { alive('def').forEach((u) => (u.t = Math.round(u.t * 0.6))); endBattle('att', '성을 버리고 퇴각했다'); }
    };
    if ($('bDuel')) $('bDuel').onclick = () => duel();
  }

  // ── open ──
  function wipe(A, Dg) {
    if (B.fast) return Promise.resolve();
    const w = $('bWipe');
    w.innerHTML = `<img class="wl" src="${pimg(A)}"><div class="wt">출진!</div><img class="wr" src="${pimg(Dg)}">`;
    w.classList.remove('show'); void w.offsetWidth; w.classList.add('show');
    return new Promise((r) => setTimeout(() => { w.classList.remove('show'); r(); }, 650));
  }
  function open(cfg) {
    return new Promise((done) => {
      const rng = cfg.rng;
      $('battle').classList.add('show');
      const field = $('bField');
      const portrait = field.clientHeight > field.clientWidth * 1.05;
      B = {
        done, rng, fast: !!cfg.fast, seed: (rng() * 1e6) | 0, round: 1, sel: null, reach: new Map(), targets: [], busy: false, over: false, fx: [], logAll: [], logOpen: window.innerWidth >= 900,
        portrait, C: portrait ? 9 : 11, Rw: portrait ? 12 : 8,
        pside: cfg.pside, place: cfg.place, year: cfg.year, fort: cfg.fort, p: cfg.p,
        att: { gen: cfg.attGen, fac: cfg.attFac, fname: cfg.attName }, def: { gen: cfg.defGen, fac: cfg.defFac, fname: cfg.defName },
        colors: { att: cfg.attColor, def: cfg.defColor }, colorsL: { att: cfg.attColorL, def: cfg.defColorL },
      };
      const aSp = portrait ? [[4, 10], [2, 11], [6, 11], [3, 11]] : [[1, 3], [0, 2], [1, 5], [0, 4]];
      const dSp = portrait ? [[4, 1], [2, 2], [6, 2], [5, 0]] : [[9, 3], [9, 1], [9, 5], [10, 4]];
      B.castle = cfg.fort > 0 ? { c: dSp[0][0], r: dSp[0][1] } : null;
      B.ter = genTerrain(rng);
      if (B.castle) B.ter[B.castle.r][B.castle.c] = 'castle';
      B.units = [...makeUnits('att', cfg.attTroops, aSp), ...makeUnits('def', cfg.defTroops, dSp)];
      for (const u of B.units) { const t = B.ter[u.r][u.c]; if (t === 'mount' || t === 'river') B.ter[u.r][u.c] = 'plain'; }
      if (cfg.sea) alive('att').forEach((u) => (u.mor = 0.85));
      B.start = { att: sum('att'), def: sum('def') };
      $('bLog').onclick = () => { if (B) { B.logOpen = !B.logOpen; renderLog(); } };
      requestAnimationFrame(async () => {
        B.L = layout(); paintTerrain(); strip(); buttons(); loop();
        log(`${cfg.attName}군이 ${cfg.place}에 쳐들어왔다${B.castle ? ' · 성곽 ' + cfg.fort + '단' : ''}`);
        if (B.pside === 'att' || true) log('● 부대를 누르고 흰 칸으로 이동, 빨간 적을 눌러 공격. 급하면 [전군 돌격]');
        await wipe(cfg.attGen, cfg.defGen);
        if (B && B.pside === 'def') { await aiPhase('att'); if (B && !B.over) { for (const u of B.units) { u.moved = false; u.acted = false; } buttons(); } }
      });
    });
  }
  window.addEventListener('load', () => { $('bCv').addEventListener('pointerup', onTap); });
  window.addEventListener('resize', () => { if (B && B.L) { B.L = layout(); paintTerrain(); } });
  window.Battle = { open, soldier, pimg, get state() { return B; }, endPlayerPhase, charge };
})();
