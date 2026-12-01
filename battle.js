// 삼국 정벌 v4 — 전투 (삼국지2 일 단위 + 삼국지3 공성 화면). window.Battle.open(cfg) → Promise<result>
(() => {
  'use strict';
  const MAX_DAY = 30;
  const T = {
    plain: { n: '평지', cost: 2, def: 1.0 },
    forest: { n: '숲', cost: 3, def: 1.2 },
    hill: { n: '산', cost: 3, def: 1.3 },
    peak: { n: '높은 산', cost: 99, def: 1.5 },
    water: { n: '물', cost: 5, def: 0.75 },
    castle: { n: '성', cost: 3, def: 1.5 },
    gate: { n: '성문', cost: 3, def: 1.6 },
    wall: { n: '성벽', cost: 99, def: 2 },
  };
  const WEATHER = ['맑음', '구름', '흐림', '비'];
  const WIND = ['→', '↘', '↙', '←', '↖', '↗'];
  const $ = (id) => document.getElementById(id);
  let B = null;
  const wait = (ms) => new Promise((r) => setTimeout(r, B && B.fast ? 0 : ms));
  const pimg = (g) => window.Art.pimg(g);

  // ── hex grid (pointy-top, odd rows shifted right) ──
  const DIRS = (r) => (r & 1 ? [[1, 0], [1, 1], [0, 1], [-1, 0], [0, -1], [1, -1]] : [[1, 0], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1]]);
  const inb = (c, r) => c >= 0 && r >= 0 && c < B.C && r < B.Rw;
  const nbr = (c, r) => DIRS(r).map(([dc, dr]) => [c + dc, r + dr]).filter(([x, y]) => inb(x, y));
  const stepDir = (c, r, d) => { const [dc, dr] = DIRS(r)[d]; return [c + dc, r + dr]; };
  const cube = (c, r) => { const x = c - (r - (r & 1)) / 2; return [x, r, -x - r]; };
  const hd = (a, b) => { const p = cube(a.c, a.r), q = cube(b.c, b.r); return Math.max(Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1]), Math.abs(p[2] - q[2])); };
  const K = (c, r) => c + ',' + r;

  function genMap(rng, fort) {
    const { C, Rw } = B;
    const g = Array.from({ length: Rw }, () => Array(C).fill('plain'));
    const blob = (type, n, c0, c1, r0, r1, p = 0.55) => { for (let i = 0; i < n; i++) { const c = c0 + Math.floor(rng() * (c1 - c0 + 1)), r = r0 + Math.floor(rng() * (r1 - r0 + 1)); g[r][c] = type; for (const [x, y] of nbr(c, r)) if (rng() < p) g[y][x] = type; } };
    const P = B.portrait;
    blob('forest', 5, 0, C - 1, P ? 3 : 0, P ? Rw - 3 : Rw - 1);
    blob('hill', 3, 0, C - 1, P ? 4 : 0, P ? Rw - 4 : Rw - 1, 0.45);
    blob('peak', 1, 0, C - 1, P ? 5 : 1, P ? Rw - 5 : Rw - 2, 0.3);
    if (rng() < 0.75) {
      if (P) { let r = 5 + Math.floor(rng() * 2); for (let c = 0; c < C; c++) { g[r][c] = 'water'; if (c % 2 && rng() < 0.5) r = Math.max(4, Math.min(7, r + (rng() < 0.5 ? -1 : 1))); } }
      else { let c = 4 + Math.floor(rng() * 2); for (let r = 0; r < Rw; r++) { g[r][c] = 'water'; if (r % 2 && rng() < 0.5) c = Math.max(3, Math.min(6, c + (rng() < 0.5 ? -1 : 1))); } }
    }
    const ctr = P ? { c: 4, r: 1 } : { c: C - 2, r: 4 };
    const castle = [ctr];
    if (fort > 0) for (const [x, y] of nbr(ctr.c, ctr.r).slice(0, 2)) castle.push({ c: x, r: y });
    for (const k of castle) g[k.r][k.c] = 'castle';
    B.castle = castle; B.main = ctr;
    if (fort > 0) {
      const inC = new Set(castle.map((k) => K(k.c, k.r))), ring = new Map();
      for (const k of castle) for (const [x, y] of nbr(k.c, k.r)) if (!inC.has(K(x, y))) ring.set(K(x, y), { c: x, r: y });
      const rs = [...ring.values()];
      const aim = P ? { c: 4, r: Rw - 1 } : { c: 0, r: 4 };
      rs.sort((a, b) => hd(a, aim) - hd(b, aim));
      rs.forEach((k, i) => { g[k.r][k.c] = i < Math.min(2, fort + 1) ? 'gate' : 'wall'; });
      for (const k of rs.slice(0, 2)) for (const [x, y] of nbr(k.c, k.r)) if (g[y][x] === 'peak' || g[y][x] === 'water') g[y][x] = 'plain';
    }
    return g;
  }

  // ── layout + terrain painting ──
  function layout() {
    const f = $('bField'), cv = $('bCv');
    const W = f.clientWidth, H = f.clientHeight;
    const R = Math.max(12, Math.min(W / (B.C + 0.5) / Math.sqrt(3), (H - 4) / (1.5 * (B.Rw - 1) + 2)));
    const w = Math.sqrt(3) * R, cw = Math.ceil(w * (B.C + 0.5)), ch = Math.ceil(R * (1.5 * (B.Rw - 1) + 2));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = cw * dpr; cv.height = ch * dpr; cv.style.width = cw + 'px'; cv.style.height = ch + 'px';
    return { R, w, cw, ch, dpr };
  }
  const ctr = (c, r) => ({ x: B.L.w * (c + 0.5 * (r & 1)) + B.L.w / 2, y: r * 1.5 * B.L.R + B.L.R });
  function hexAt(x, y) { let best = null, bd = 1e9; for (let r = 0; r < B.Rw; r++) for (let c = 0; c < B.C; c++) { const p = ctr(c, r), d = (p.x - x) ** 2 + (p.y - y) ** 2; if (d < bd) { bd = d; best = { c, r }; } } return bd <= (B.L.R * 1.05) ** 2 ? best : null; }
  function hpath(g, c, r, s = 1) { const p = ctr(c, r), R = B.L.R * s; g.beginPath(); for (let i = 0; i < 6; i++) { const a = Math.PI / 180 * (60 * i - 30); const x = p.x + R * Math.cos(a), y = p.y + R * Math.sin(a); i ? g.lineTo(x, y) : g.moveTo(x, y); } g.closePath(); }
  const hash = (a, b, s) => { let h = (a * 374761393 + b * 668265263 + s * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const PAL = { forest: ['#005500', '#00AA00', '#005500'], hill: ['#AA5500', '#AAAA00', '#55AA00'], peak: ['#AA5500', '#555555', '#AA5500'], water: ['#0000AA', '#5555FF', '#0000AA'], gate: ['#AA5500', '#552200', '#AA5500'] };
  function paint() {
    const { cw, ch, R } = B.L, off = document.createElement('canvas'); off.width = cw; off.height = ch;
    const g = off.getContext('2d'), px = Math.max(3, Math.round(R / 6)); B.L.px = px;
    g.fillStyle = '#000'; g.fillRect(0, 0, cw, ch);
    for (let y = 0; y < ch; y += px) for (let x = 0; x < cw; x += px) {
      const h = hexAt(x + px / 2, y + px / 2); if (!h) continue;
      const t = B.ter[h.r][h.c], n = hash(x / px | 0, y / px | 0, B.seed), bx = (x / px) | 0, by = (y / px) | 0;
      let col;
      if (t === 'plain') col = n < 0.5 ? '#55AA00' : n < 0.75 ? '#00AA00' : n < 0.92 ? '#AAAA00' : '#55FF55';
      else if (t === 'wall') col = by % 2 === 0 || (bx + by) % 3 === 0 ? '#555555' : '#AAAAAA';
      else if (t === 'castle') col = (bx + by) % 4 === 0 ? '#AA5500' : n < 0.5 ? '#FFFF55' : '#AAAA00';
      else { const pal = PAL[t]; col = pal[Math.floor(n * pal.length)]; if (t === 'water' && n > 0.9) col = '#FFFFFF'; }
      g.fillStyle = col; g.fillRect(x, y, px, px);
    }
    const blk = (x, y, c) => { g.fillStyle = c; g.fillRect(Math.round(x / px) * px, Math.round(y / px) * px, px, px); };
    for (let r = 0; r < B.Rw; r++) for (let c = 0; c < B.C; c++) {
      const t = B.ter[r][c], p = ctr(c, r);
      if (t === 'forest') for (const [dx, dy] of [[-0.45, 0.1], [0.4, 0.15], [0, -0.35]]) { const tx = p.x + dx * R, ty = p.y + dy * R; for (let i = 0; i < 4; i++) for (let j = -i; j <= i; j++) blk(tx + j * px, ty + (i - 2) * px, i === 0 ? '#55FF55' : j < 0 ? '#00AA00' : '#005500'); blk(tx, ty + 2 * px, '#552200'); }
      else if (t === 'hill') for (let i = 0; i < 4; i++) for (let j = -i; j <= i; j++) blk(p.x + j * px, p.y + (i - 1.5) * px, j < 0 ? '#AAAA00' : '#AA5500');
      else if (t === 'peak') for (let i = 0; i < 6; i++) for (let j = -i; j <= i; j++) blk(p.x + j * px, p.y + (i - 3.2) * px, i < 2 ? '#FFFFFF' : j < 0 ? '#AAAAAA' : '#555555');
      else if (t === 'gate') { for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) blk(p.x + j * px, p.y + i * px, Math.abs(j) === 2 ? '#555555' : i === 2 ? '#000' : '#AA5500'); }
      else if (t === 'castle' && B.main.c === c && B.main.r === r) window.Art.castleSprite(g, p.x, p.y + R * 0.1, R * 1.4, true);
      else if (t === 'castle') window.Art.castleSprite(g, p.x, p.y + R * 0.1, R * 1.2, false);
    }
    g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 1;
    for (let r = 0; r < B.Rw; r++) for (let c = 0; c < B.C; c++) { hpath(g, c, r); g.stroke(); }
    B.terrain = off;
  }

  // ── units ──
  const unitAt = (c, r) => B.units.find((u) => u.c === c && u.r === r && u.sol > 0 && !u.out);
  const alive = (s) => B.units.filter((u) => u.side === s && u.sol > 0 && !u.out);
  const total = (s) => alive(s).reduce((a, u) => a + u.sol, 0);
  const foeOf = (s) => (s === 'att' ? 'def' : 'att');
  const mp = (u) => 4 + Math.round(B[u.side].tr / 25);
  const power = (u) => u.sol / 100 * (0.6 + u.gen.lead / 125) * (0.6 + B[u.side].tr / 250) * u.mor;
  const canAct = (u) => u.side === B.pside && !u.acted && u.sol > 0 && !u.out;

  function draw() {
    const cv = $('bCv'), g = cv.getContext('2d'), { dpr, R } = B.L, now = performance.now();
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.imageSmoothingEnabled = false;
    g.drawImage(B.terrain, 0, 0);
    for (const k of B.castle) { const o = unitAt(k.c, k.r); if (o && o.side === 'att') { hpath(g, k.c, k.r, 0.9); g.strokeStyle = B.att.colors[1]; g.lineWidth = 3; g.stroke(); } }
    for (const [k, f] of B.fire) { const [c, r] = k.split(',').map(Number); const p = ctr(c, r); window.Art.fireSprite(g, p.x, p.y, R * 1.2, now + f.seed); }
    const pulse = 0.5 + 0.5 * Math.sin(now / 160);
    if (B.sel && B.mode === 'move') for (const k of B.reach.keys()) { const [c, r] = k.split(',').map(Number); hpath(g, c, r, 0.9); g.fillStyle = 'rgba(255,255,255,.25)'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke(); }
    if (B.sel && (B.mode === 'atk' || B.mode === 'fire' || B.mode === 'duel')) for (const t of B.tg) { hpath(g, t.c, t.r, 0.92); g.fillStyle = `rgba(255,40,40,${0.15 + 0.2 * pulse})`; g.fill(); g.strokeStyle = B.mode === 'fire' ? '#FFFF55' : '#FF5555'; g.lineWidth = 2 + 2 * pulse; g.stroke(); }
    if (B.bad && now < B.bad.until) { g.save(); g.translate(Math.sin(now / 25) * 4, 0); hpath(g, B.bad.c, B.bad.r, 0.9); g.strokeStyle = '#FF5555'; g.lineWidth = 3; g.stroke(); g.restore(); }
    for (const u of B.units) {
      if (u.sol <= 0 || u.out) continue;
      const p = ctr(u.c, u.r); let ox = 0; if (u.hit && now < u.hit) ox = Math.sin(now / 18) * 4;
      window.Art.unitSprite(g, p.x + ox, p.y - R * 0.15, R * 1.35, B[u.side].colors, u.chief, u.hit && now < u.hit);
      const label = String(Math.round(u.sol / 100)), fs = Math.max(11, Math.round(R * 0.5));
      g.font = `${fs}px Galmuri11, monospace`; g.textAlign = 'center'; g.textBaseline = 'middle';
      const tw = g.measureText(label).width + 6, enemy = u.side !== B.pside;
      g.fillStyle = enemy ? '#FF5555' : '#FFFFFF'; g.fillRect(p.x - tw / 2 - 1 + ox, p.y + R * 0.38 - 1, tw + 2, fs + 4);
      g.fillStyle = '#000'; g.fillRect(p.x - tw / 2 + ox, p.y + R * 0.38, tw, fs + 2);
      g.fillStyle = u.acted && !enemy ? '#AAAAAA' : enemy ? '#FF5555' : '#FFFFFF'; g.fillText(label, p.x + ox, p.y + R * 0.38 + fs / 2 + 1);
      if (canAct(u)) { g.fillStyle = '#55FF55'; g.fillRect(p.x + R * 0.45, p.y - R * 0.75, Math.max(5, R * 0.22), Math.max(5, R * 0.22)); }
      if (B.sel === u) { hpath(g, u.c, u.r, 0.96); g.strokeStyle = (now / 250 | 0) % 2 ? '#fff' : '#FFFF55'; g.lineWidth = 3; g.stroke(); }
    }
    for (const f of B.fx) { const k = (now - f.t0) / 900; if (k > 1 || k < 0) continue; const p = ctr(f.c, f.r); g.font = `${Math.round(Math.max(22, R))}px Galmuri11, monospace`; g.textAlign = 'center'; g.lineWidth = 4; g.strokeStyle = '#000'; g.strokeText(f.txt, p.x, p.y - R * (0.6 + k * 0.8)); g.fillStyle = f.col; g.fillText(f.txt, p.x, p.y - R * (0.6 + k * 0.8)); }
    B.fx = B.fx.filter((f) => now - f.t0 < 900);
  }
  let raf = 0;
  const loop = () => { if (!B) return; draw(); raf = requestAnimationFrame(loop); };

  // ── rules ──
  function reach(u) {
    const m = new Map(), q = [[u.c, u.r, mp(u)]];
    while (q.length) {
      const [c, r, left0] = q.shift();
      for (const [x, y] of nbr(c, r)) {
        if (unitAt(x, y)) continue;
        const t = B.ter[y][x]; if (T[t].cost >= 99 || B.fire.has(K(x, y))) continue;
        let left = left0 - T[t].cost;
        if (left < 0 && left0 === mp(u)) left = 0; else if (left < 0) continue;
        if ((m.get(K(x, y)) ?? -1) >= left) continue;
        m.set(K(x, y), left); if (left > 0) q.push([x, y, left]);
      }
    }
    m.delete(K(u.c, u.r)); return m;
  }
  const adjFoes = (u) => nbr(u.c, u.r).map(([x, y]) => unitAt(x, y)).filter((o) => o && o.side !== u.side);
  function strike(a, d, kind = 'atk') {
    const tA = B.ter[a.r][a.c], tD = B.ter[d.r][d.c];
    let pa = power(a), pd = power(d) * T[tD].def * ((tD === 'castle' || tD === 'gate') ? 1 + 0.15 * B.fort : 1);
    if (tA === 'forest') pa *= 1.25;
    if (kind === 'charge') pa *= 1.5;
    let dmg = Math.round(100 * 0.42 * pa * (pa / (pa + pd)) * (0.8 + 0.4 * B.rng()) * (1 + a.gen.war / 400));
    let back = Math.round(100 * 0.24 * pd * (pd / (pa + pd)) * (0.8 + 0.4 * B.rng()) * (0.8 + d.gen.int / 250));
    if (kind === 'charge') back = Math.round(back * 1.8);
    if (tA === 'water') dmg = Math.round(dmg * 0.7);
    dmg = Math.max(50, Math.min(dmg, d.sol)); back = Math.min(back, a.sol);
    d.sol -= dmg; a.sol -= back; a.acted = true; a.moved = true;
    const now = performance.now(); d.hit = now + 300; if (back) a.hit = now + 300;
    B.fx.push({ c: d.c, r: d.r, txt: '-' + dmg, col: '#FFFF55', t0: now }); if (back) B.fx.push({ c: a.c, r: a.r, txt: '-' + back, col: '#FF5555', t0: now + 120 });
    log(`${a.gen.name}${kind === 'charge' ? ' 돌격!' : tA === 'forest' ? ' 기습!' : ''} → ${d.gen.name} -${dmg}${back ? ` (반격 -${back})` : ''}`);
    if (d.sol <= 0) fall(d);
    if (a.sol <= 0) fall(a);
  }
  function volley(target, side) {
    const us = adjFoes(target).filter((u) => u.side === side && !u.acted);
    log(`일제공격! ${us.length}부대가 ${target.gen.name}를 친다`);
    for (const u of us) if (target.sol > 0) strike(u, target, 'atk');
  }
  function fall(u) {
    u.sol = 0;
    if (!u.gen.generic && !u.fate && B.rng() < 0.45) { u.fate = 'captured'; log(`${u.gen.name} 사로잡힘!`); B.fx.push({ c: u.c, r: u.r, txt: '포로!', col: '#FF55FF', t0: performance.now() }); }
    else if (!u.fate) u.fate = 'routed';
  }
  function fireAt(u, c, r) {
    u.acted = true; u.moved = true;
    if (B.weather === 3) { log('비가 내려 불이 붙지 않는다'); return; }
    if (B.ter[r][c] === 'water') { log('물 위에는 불을 놓을 수 없다'); return; }
    const o = unitAt(c, r), ok = B.rng() < 0.3 + u.gen.int / 160 - (o ? o.gen.int / 400 : 0);
    if (!ok) { log(`${u.gen.name}의 화계 실패`); return; }
    B.fire.set(K(c, r), { left: 2, seed: Math.random() * 1000 });
    log(`${u.gen.name}의 화계! 불길이 오른다 (바람 ${WIND[B.wind]})`);
    burn(c, r);
  }
  function burn(c, r) { const o = unitAt(c, r); if (o) { const d = Math.max(100, Math.round(o.sol * (0.15 + B.rng() * 0.1))); o.sol -= d; o.hit = performance.now() + 300; B.fx.push({ c, r, txt: '-' + d, col: '#FF5555', t0: performance.now() }); log(`${o.gen.name} 부대가 불에 탄다 -${d}`); if (o.sol <= 0) fall(o); } }
  function fireTick() {
    if (B.weather === 3 && B.fire.size) { B.fire.clear(); log('비가 불을 껐다'); return; }
    const add = [];
    for (const [k, f] of B.fire) {
      const [c, r] = k.split(',').map(Number);
      const [x, y] = stepDir(c, r, B.wind);
      if (inb(x, y) && !B.fire.has(K(x, y)) && !['water', 'wall', 'gate'].includes(B.ter[y][x]) && B.rng() < (B.ter[y][x] === 'forest' ? 0.9 : 0.55)) add.push([x, y]);
      f.left--; if (f.left <= 0) B.fire.delete(k); else burn(c, r);
    }
    for (const [x, y] of add) { B.fire.set(K(x, y), { left: 2, seed: Math.random() * 1000 }); burn(x, y); log('불이 바람을 타고 번진다'); }
  }

  function checkOver() {
    if (!B || B.over) return true;
    const a = alive('att'), d = alive('def');
    const chiefDown = (s) => !alive(s).some((u) => u.chief);
    if (!a.length) return end('def', '공격군 전멸');
    if (!d.length) return end('att', '수비군 전멸');
    if (chiefDown('att')) return end('def', `공격군 총대장 ${B.att.chief.name} 패퇴`);
    if (chiefDown('def')) return end('att', `수비군 총대장 ${B.def.chief.name} 패퇴`);
    if (B.castle.every((k) => { const o = unitAt(k.c, k.r); return o && o.side === 'att'; })) return end('att', '성을 모두 점령했다');
    return false;
  }
  function end(winner, why) {
    if (B.over) return true;
    B.over = true; B.sel = null; B.mode = null;
    for (const u of B.units) { if (u.side !== winner && !u.fate && !u.out) { u.fate = 'routed'; u.sol = Math.round(u.sol * 0.5); } }
    const res = { win: winner === 'att', why, mode: 'manual', riceLeft: Math.max(0, Math.round(B.att.rice)), units: B.units.map((u) => ({ side: u.side, genId: u.gen.generic ? null : u.gen.id, sol: Math.max(0, u.sol), fate: u.fate || (u.out ? 'retreat' : 'ok') })) };
    log(why); hud();
    resultCard(winner, why, res);
    return true;
  }
  function resultCard(winner, why, res) {
    const mine = winner === B.pside;
    const caps = B.units.filter((u) => u.fate === 'captured').map((u) => u.gen.name);
    const stamp = caps.length ? `${caps[0]} 사로잡힘!` : winner === 'att' ? '함락!' : '격퇴!';
    const bar = (s) => { const st = B.start[s], now = total(s); return `<div class="rbar"><i style="width:100%" data-to="${Math.max(0, Math.min(100, now / st * 100))}"></i></div><div class="rnum">${st} → ${now}</div>`; };
    const box = $('bResult');
    box.innerHTML = `<div class="rc"><div class="rtitle ${mine ? 'gw' : 'gl'}">${mine ? '승리' : '패배'}</div>
      <div class="rrow"><div><img src="${pimg(B.att.chief)}"><b>${B.att.chief.name}</b><small>공 · ${B.att.name}군</small>${bar('att')}</div>
      <div><img src="${pimg(B.def.chief)}"><b>${B.def.chief.name}</b><small>수 · ${B.def.name}군</small>${bar('def')}</div></div>
      <div class="rwhy">${why} · ${B.day}일째</div><div class="stamp">${stamp}</div>
      <button class="mb go" id="bDone" style="visibility:hidden">전략 화면으로</button></div>`;
    box.classList.add('show');
    requestAnimationFrame(() => requestAnimationFrame(() => box.querySelectorAll('.rbar i').forEach((i) => (i.style.width = i.dataset.to + '%'))));
    setTimeout(() => { const b = $('bDone'); if (b) { b.style.visibility = 'visible'; b.onclick = () => close(res); } }, B.fast ? 0 : 1500);
  }
  function close(res) { cancelAnimationFrame(raf); ['battle', 'bResult', 'bDuelM', 'bYN'].forEach((id) => $(id).classList.remove('show')); const d = B.done; B = null; d(res); }

  function log(m) { B.logs.unshift(m); const el = $('bLog'); if (el) el.innerHTML = B.logs.slice(0, 2).map((x) => `<div>${x}</div>`).join(''); }
  function tip(m, c, r) { const t = $('bTip'); t.textContent = m; t.classList.remove('show'); void t.offsetWidth; t.classList.add('show'); if (c != null) B.bad = { c, r, until: performance.now() + 380 }; }

  // ── player control: numbered menu per unit (삼국지3 style) ──
  const nextReady = () => alive(B.pside).find((u) => !u.acted);
  function select(u) { B.sel = u; B.mode = null; B.subMenu = null; B.reach = new Map(); B.tg = []; hud(); }
  function setMode(m) {
    const u = B.sel; if (!u || B.busy || B.over) return;
    if (m === 'move') { if (u.moved) return tip('이미 이동했다'); B.reach = reach(u); if (!B.reach.size) return tip('갈 수 있는 칸이 없다'); B.mode = 'move'; }
    if (m === 'atk') { B.tg = adjFoes(u); if (!B.tg.length) return tip('붙어 있는 적이 없다 · 먼저 1.이동'); B.mode = 'atk'; }
    if (m === 'fire') { if (B.weather === 3) return tip('비 오는 날은 화계를 쓸 수 없다'); B.tg = nbr(u.c, u.r).map(([c, r]) => ({ c, r })).filter((k) => B.ter[k.r][k.c] !== 'water' && !B.fire.has(K(k.c, k.r)) && T[B.ter[k.r][k.c]].cost < 99); B.mode = 'fire'; }
    if (m === 'duel') { B.tg = adjFoes(u).filter((o) => !o.gen.generic); if (u.gen.generic || !B.tg.length) return tip('일기토는 이름 있는 장수끼리 붙어 있을 때만'); B.mode = 'duel'; }
    hud();
  }
  function onTap(e) {
    if (!B || B.over || B.busy || B.duelOn) return;
    const rc = $('bCv').getBoundingClientRect(), h = hexAt(e.clientX - rc.left, e.clientY - rc.top); if (!h) return;
    const u = unitAt(h.c, h.r), s = B.sel;
    if (s && B.mode === 'move') {
      if (!u && B.reach.has(K(h.c, h.r))) { s.c = h.c; s.r = h.r; s.moved = true; B.mode = null; B.reach = new Map(); hud(); checkOver(); return; }
      if (!u) return tip(`이동력 부족 · 평지 2 · 숲/산/성 3 · 물 5 · 높은 산·성벽 불가 (이 부대 ${mp(s)})`, h.c, h.r);
    }
    if (s && (B.mode === 'atk' || B.mode === 'duel') && u && u.side !== B.pside) {
      if (!B.tg.includes(u)) return tip('붙어 있는 적만 고를 수 있다', h.c, h.r);
      if (B.mode === 'duel') return askDuel(s, u, false);
      if (B.atkKind === 'volley') volley(u, B.pside); else strike(s, u, B.atkKind === 'charge' ? 'charge' : 'atk');
      B.mode = null; B.tg = []; after(); return;
    }
    if (s && B.mode === 'fire') { const t = B.tg.find((k) => k.c === h.c && k.r === h.r); if (!t) return tip('붙어 있는 칸에만 불을 놓을 수 있다', h.c, h.r); fireAt(s, h.c, h.r); B.mode = null; after(); return; }
    if (u && u.side === B.pside) { if (u.acted) return tip('이미 명령을 마친 부대다', h.c, h.r); return select(u); }
    if (u) return info(u);
    if (s && !B.mode) tip('아래 메뉴에서 명령을 고르세요', h.c, h.r);
  }
  function after() { if (checkOver()) return; const n = nextReady(); if (n) select(n); else endPhase(); }
  function info(u) { tip(`${u.gen.name} · ${B[u.side].name}군 · 병 ${u.sol} · 무${u.gen.war} 지${u.gen.int} · ${T[B.ter[u.r][u.c]].n}`); }

  // ── AI ──
  async function advance(u, side) {
    const fs = alive(foeOf(side)); if (!fs.length) return;
    let goal = null;
    if (side === 'att') goal = B.castle.find((k) => { const o = unitAt(k.c, k.r); return !o || o.side === 'def'; });
    const near = fs.reduce((a, b) => (hd(u, a) <= hd(u, b) ? a : b));
    if (!goal || hd(u, near) <= 2) goal = near;
    const m = reach(u); let best = null, bd = hd(u, goal);
    for (const k of m.keys()) { const [c, r] = k.split(',').map(Number); const d = hd({ c, r }, goal) - T[B.ter[r][c]].def * 0.3; if (d < bd) { bd = d; best = { c, r }; } }
    if (best) { u.c = best.c; u.r = best.r; u.moved = true; await wait(170); }
  }
  async function aiUnit(u, side) {
    if (!B || B.over || u.sol <= 0 || u.out) return;
    let fs = adjFoes(u);
    const holding = side === 'def' && B.castle.some((k) => k.c === u.c && k.r === u.r);
    if (!fs.length && !holding) { const all = alive(foeOf(side)); const near = all.reduce((a, b) => (hd(u, a) <= hd(u, b) ? a : b), all[0]); if (near && !(side === 'def' && hd(u, near) > 4 && B.day < 4)) await advance(u, side); fs = adjFoes(u); }
    if (side !== B.pside && !u.gen.generic && !B.duelDone && u.gen.war >= 80 && !B.fast) { const t = fs.find((o) => !o.gen.generic); if (t) { await askDuel(u, t, true); if (!B || B.over) return; fs = adjFoes(u); } }
    if (fs.length && !u.acted) {
      const t = fs.reduce((a, b) => (a.sol <= b.sol ? a : b));
      if (B.weather !== 3 && u.gen.int >= 85 && B.rng() < 0.25 && B.ter[t.r][t.c] !== 'water') fireAt(u, t.c, t.r);
      else strike(u, t, u.gen.war >= 85 && B.rng() < 0.4 ? 'charge' : 'atk');
      await wait(260);
    }
    u.acted = true;
  }
  async function aiPhase(side) { B.busy = true; hud(); for (const u of alive(side)) { await aiUnit(u, side); if (checkOver()) break; } if (B) B.busy = false; }
  async function delegate() { if (!B || B.busy || B.over) return; B.sel = null; B.busy = true; hud(); for (const u of alive(B.pside)) { if (u.acted) continue; await aiUnit(u, B.pside); if (checkOver()) return; } B.busy = false; endPhase(); }
  async function endPhase() {
    if (!B || B.over || B.ending) return;
    B.ending = true; B.sel = null; B.mode = null;
    if (B.pside === 'def') await aiPhase('att');
    if (!B.over) await dayEnd();
    if (!B.over && B.pside === 'att') await aiPhase('def'); // next day: defender first
    if (!B.over) { for (const u of B.units) { u.acted = false; u.moved = false; } const n = nextReady(); B.ending = false; if (n) select(n); else hud(); }
  }
  async function dayEnd() {
    fireTick(); if (checkOver()) return;
    B.att.rice -= total('att') / 1000 * 12; B.def.rice -= total('def') / 1000 * 12;
    if (B.att.rice <= 0) { B.att.rice = 0; end('def', '공격군 군량이 떨어져 퇴각'); return; }
    if (B.def.rice <= 0) { B.def.rice = 0; end('att', '수비군 군량이 바닥나 성을 버렸다'); return; }
    B.day++;
    if (B.day > MAX_DAY) { end('def', '30일을 버텼다. 공격군 철수'); return; }
    const w = B.rng(); B.weather = w < 0.45 ? Math.max(0, B.weather - 1) : w < 0.75 ? B.weather : Math.min(3, B.weather + 1);
    if (B.day % 3 === 1) { B.wind = Math.floor(B.rng() * 6); log(`바람이 ${WIND[B.wind]} 쪽으로 바뀌었다`); }
    hud();
  }

  // ── Y/N + 일기토 ──
  const REFUSE = ['대장에게 필요한 것은 무력이 아니라 인격이오.', '지금은 칼을 섞을 때가 아니다.', '그런 수에 넘어갈 줄 아느냐.'];
  function yn(text) {
    return new Promise((res) => {
      $('bYN').innerHTML = `<div class="ynq">${text}</div><div class="ynb"><button class="mb go" id="ynY">예 (Y)</button><button class="mb" id="ynN">아니오 (N)</button></div>`;
      $('bYN').classList.add('show');
      $('ynY').onclick = () => { $('bYN').classList.remove('show'); res(true); };
      $('ynN').onclick = () => { $('bYN').classList.remove('show'); res(false); };
    });
  }
  async function askDuel(a, d, aiAsks) {
    B.mode = null; B.tg = [];
    const me = aiAsks ? d : a;
    if (aiAsks) {
      B.duelOn = true;
      const ok = await yn(`<span class="cr">${a.gen.name}</span>이(가) 일기토를 청합니다.<br><span class="cy">${me.gen.name}</span>님, 받겠습니까(Y/N)?`);
      B.duelOn = false;
      if (!ok) { for (const u of alive(me.side)) u.mor = Math.max(0.6, u.mor - 0.1); log(`${me.gen.name}: "${REFUSE[Math.floor(B.rng() * 3)]}" (사기 하락)`); B.duelDone = true; return; }
      await duel(a, d); a.acted = true; return;
    }
    const ok = await yn(`<span class="cy">${a.gen.name}</span>님, <span class="cr">${d.gen.name}</span>에게 일대일 공격을 청하겠습니까(Y/N)?`);
    if (!ok) { hud(); return; }
    if (d.gen.war < a.gen.war - 8 && B.rng() < 0.6) { log(`${d.gen.name}: "${REFUSE[Math.floor(B.rng() * 3)]}" 일기토 거절 · ${B[d.side].name}군 사기 하락`); for (const u of alive(d.side)) u.mor = Math.max(0.6, u.mor - 0.1); a.acted = true; B.duelDone = true; after(); return; }
    await duel(a, d); a.acted = true; after();
  }
  const CH = { atk: '공격', def: '방어', sp: '필살' };
  async function duel(a, d) {
    B.duelDone = true; B.duelOn = true;
    const me = a.side === B.pside ? a : d, foe = me === a ? d : a;
    $('bDuelBox').innerHTML = `<div class="dk">일 기 토</div>
      <div class="dvs"><div><img src="${pimg(a.gen)}"><b>${a.gen.name}</b><small>공 · 무력 ${a.gen.war}</small><div class="hp"><i id="hpA" style="width:100%"></i></div></div><div class="dx">VS</div>
      <div><img src="${pimg(d.gen)}"><b>${d.gen.name}</b><small>수 · 무력 ${d.gen.war}</small><div class="hp"><i id="hpD" style="width:100%"></i></div></div></div>
      <div class="dround" id="dRound"></div><div class="dlog" id="dLog"></div><div class="dbtns" id="dBtns"></div>`;
    $('bDuelM').classList.add('show');
    const hp = new Map([[a, 100], [d, 100]]);
    const say = (t) => { const x = document.createElement('div'); x.textContent = t; $('dLog').prepend(x); while ($('dLog').children.length > 3) $('dLog').lastChild.remove(); };
    const ai = () => { const r = B.rng(); return r < 0.5 ? 'atk' : r < 0.75 ? 'def' : 'sp'; };
    let round = 0;
    while (round < 5 && hp.get(a) > 0 && hp.get(d) > 0) {
      round++;
      $('dRound').textContent = `${round}합 · ${me.gen.name}님, 어떻게 싸우겠습니까?`;
      const mine = B.fast ? ai() : await new Promise((res) => { $('dBtns').innerHTML = `<button class="mb go" data-c="atk">1.공격<small>안정적</small></button><button class="mb" data-c="def">2.방어<small>받아치기</small></button><button class="mb sp" data-c="sp">3.필살<small>읽히면 역습</small></button>`; $('dBtns').querySelectorAll('button').forEach((b) => (b.onclick = () => res(b.dataset.c))); });
      $('dBtns').innerHTML = '';
      const pick = new Map([[me, mine], [foe, ai()]]), roll = new Map([[a, a.gen.war + B.rng() * 30], [d, d.gen.war + B.rng() * 30]]);
      const base = { atk: 0.34, def: 0.12, sp: 0.58 }, dmg = new Map([[a, 0], [d, 0]]);
      for (const s of [a, d]) { const o = s === a ? d : a; let x = roll.get(s) * base[pick.get(s)]; if (pick.get(o) === 'def') x *= 0.45; if (pick.get(s) === 'sp' && pick.get(o) === 'def') { x = 0; dmg.set(s, dmg.get(s) + Math.round(roll.get(o) * 0.3)); } dmg.set(o, dmg.get(o) + Math.round(x)); }
      for (const s of [a, d]) hp.set(s, Math.max(0, hp.get(s) - dmg.get(s)));
      $('hpA').style.width = hp.get(a) + '%'; $('hpD').style.width = hp.get(d) + '%';
      say(`${round}합: ${a.gen.name} ${CH[pick.get(a)]} · ${d.gen.name} ${CH[pick.get(d)]} → ${[dmg.get(a) ? `${a.gen.name} -${dmg.get(a)}` : '', dmg.get(d) ? `${d.gen.name} -${dmg.get(d)}` : ''].filter(Boolean).join(', ') || '서로 막아냈다'}`);
      const v = document.querySelector('#bDuelBox .dvs'); v.classList.remove('shake'); void v.offsetWidth; v.classList.add('shake');
      await wait(650);
    }
    const ha = hp.get(a), hb = hp.get(d);
    if (ha > 0 && hb > 0 && Math.abs(ha - hb) < 20) $('dRound').textContent = '승부가 나지 않았다. 두 장수가 물러났다';
    else {
      const l = ha <= 0 || (hb > 0 && ha < hb) ? a : d;
      const capt = (ha <= 0 || hb <= 0) && B.rng() < 0.45;
      for (const u of alive(l.side)) u.mor = Math.max(0.5, u.mor - 0.2);
      if (capt) { l.fate = 'captured'; l.sol = 0; $('dRound').innerHTML = `<span class="stamp2">${l.gen.name} 사로잡힘!</span>`; log(`일기토: ${l.gen.name} 사로잡힘!`); }
      else { l.sol = Math.round(l.sol * 0.5); $('dRound').innerHTML = `<span class="stamp2">${l.gen.name} 패주!</span>`; log(`일기토: ${l.gen.name} 패주! 사기 하락`); }
    }
    await new Promise((r) => { if (B.fast) return r(); $('dBtns').innerHTML = '<button class="mb go" id="dBack">전장으로</button>'; $('dBack').onclick = r; });
    $('bDuelM').classList.remove('show'); B.duelOn = false;
    checkOver(); hud();
  }

  // ── HUD (삼국지3 siege panel spirit) ──
  function hud() {
    if (!B) return;
    const ta = total('att'), td = total('def'), daysA = Math.floor(B.att.rice / Math.max(1, ta / 1000 * 12));
    const pct = Math.round((B.pside === 'att' ? B.p : 1 - B.p) * 100);
    $('bSide').innerHTML = `<div class="bs1"><span class="cc">${B.no}.${B.place}</span><span>${B.year}년 ${B.month}월</span></div>
      <div class="bs1"><span>${Math.min(B.day, MAX_DAY)}일째 <span class="cr">${B.busy ? '적 행동' : '아침'}</span></span><span><span class="cg">${WEATHER[B.weather]}</span> · 바람 <span class="cy">${WIND[B.wind]}</span></span></div>
      <div class="bvs"><img src="${pimg(B.def.chief)}"><div><span style="color:${B.def.colors[1]}">${B.def.name}군</span><b>VS</b><span style="color:${B.att.colors[1]}">${B.att.name}군</span></div><img src="${pimg(B.att.chief)}"></div>
      <div class="btab"><div class="bh">총대장</div><div><span class="cc">수</span> ${B.def.chief.name}</div><div><span class="cc">공</span> ${B.att.chief.name}</div>
        <div class="bh">총병사수</div><div><span class="cc">수</span> <b>${td}</b></div><div><span class="cc">공</span> <b>${ta}</b></div>
        <div class="bh">군량</div><div><span class="cc">수</span> <b>${Math.round(B.def.rice)}</b></div><div><span class="cc">공</span> <b>${Math.round(B.att.rice)}</b><small> ${daysA}일분</small></div></div>`;
    const m = $('bMenu');
    if (B.over) { m.innerHTML = ''; return; }
    if (B.busy) { m.innerHTML = '<div class="prompt cy">적군이 움직입니다…</div>'; return; }
    const u = B.sel;
    if (!u) { m.innerHTML = `<div class="prompt">부대를 고르세요.</div><div class="mgrid"><button class="mb" data-k="8">8.위임</button><button class="mb" data-k="9">9.자동 ${pct}%</button><button class="mb go" data-k="0">0.하루 끝</button></div>`; }
    else {
      const volleyOK = u.gen.lead >= 70 && adjFoes(u).some((f) => adjFoes(f).filter((x) => x.side === u.side && !x.acted).length >= 2);
      const duelOK = !B.duelDone && !u.gen.generic && adjFoes(u).some((o) => !o.gen.generic);
      const mode = B.mode ? `<div class="prompt cy">${{ move: '흰 칸을 눌러 이동', atk: '빨간 적을 눌러 공격', fire: '노란 칸을 눌러 불을 놓는다', duel: '일기토 상대를 누르세요' }[B.mode]} <button class="mb sm" data-k="x">취소</button></div>` : '';
      m.innerHTML = `${mode || `<div class="prompt"><span class="cy">${u.gen.name}</span>님, 명령을(1-9)? <small>병 ${u.sol} · 이동력 ${mp(u)}</small></div>`}
        <div class="mgrid">
          <button class="mb" data-k="1" ${u.moved ? 'disabled' : ''}>1.이동</button><button class="mb ${B.subMenu === 'atk' ? 'on' : ''}" data-k="2">2.공격</button><button class="mb" data-k="3">3.대기</button>
          <button class="mb" data-k="4">4.계략</button><button class="mb" data-k="5">5.정보</button><button class="mb" data-k="6">6.퇴각</button>
          <button class="mb ${duelOK ? 'duel' : ''}" data-k="7" ${duelOK ? '' : 'disabled'}>7.일기토</button><button class="mb" data-k="8">8.위임</button><button class="mb" data-k="9">9.자동 ${pct}%</button>
        </div>
        ${B.subMenu === 'atk' ? `<div class="msub"><button class="mb go" data-k="a1">통상 공격</button><button class="mb" data-k="a2">돌격<small>피해↑ 손실↑</small></button><button class="mb" data-k="a3" ${volleyOK ? '' : 'disabled'}>일제공격<small>통솔70+·2부대</small></button></div>` : ''}
        ${B.subMenu === 'plot' ? `<div class="msub"><button class="mb go" data-k="p1">화계<small>${B.weather === 3 ? '비: 불가' : '바람 ' + WIND[B.wind]}</small></button><button class="mb" data-k="x">취소</button></div>` : ''}`;
    }
    m.querySelectorAll('[data-k]').forEach((b) => (b.onclick = () => menu(b.dataset.k)));
  }
  async function menu(k) {
    if (!B || B.busy || B.over || B.duelOn) return;
    const u = B.sel;
    if (k === '8') return delegate();
    if (k === '9') { const ok = await yn('지금 자동 전투로 결판을 내겠습니까(Y/N)?'); if (ok) close({ mode: 'auto' }); return; }
    if (k === '0') return endPhase();
    if (k === 'x') { B.mode = null; B.subMenu = null; return hud(); }
    if (!u) return;
    if (k === '1') { B.subMenu = null; return setMode('move'); }
    if (k === '2') { B.subMenu = B.subMenu === 'atk' ? null : 'atk'; B.mode = null; return hud(); }
    if (k === 'a1' || k === 'a2' || k === 'a3') { B.subMenu = null; B.atkKind = { a1: 'atk', a2: 'charge', a3: 'volley' }[k]; return setMode('atk'); }
    if (k === '3') { u.acted = true; return after(); }
    if (k === '4') { B.subMenu = B.subMenu === 'plot' ? null : 'plot'; B.mode = null; return hud(); }
    if (k === 'p1') { B.subMenu = null; return setMode('fire'); }
    if (k === '5') return info(u);
    if (k === '6') { const ok = await yn(`${u.gen.name}님, 퇴각하겠습니까(Y/N)?${u.chief ? '<br><span class="cr">총대장이 물러나면 패배</span>' : ''}`); if (ok) { u.out = true; u.fate = 'retreat'; log(`${u.gen.name} 퇴각`); after(); } return; }
    if (k === '7') { B.subMenu = null; return setMode('duel'); }
  }

  // ── open ──
  function wipe(a, d) {
    if (B.fast) return Promise.resolve();
    const w = $('bWipe'); w.innerHTML = `<img class="wl" src="${pimg(a)}"><div class="wt">출진!</div><img class="wr" src="${pimg(d)}">`;
    w.classList.remove('show'); void w.offsetWidth; w.classList.add('show');
    return new Promise((r) => setTimeout(() => { w.classList.remove('show'); r(); }, 650));
  }
  function open(cfg) {
    return new Promise((done) => {
      $('battle').classList.add('show');
      const f = $('bField'), portrait = f.clientHeight > f.clientWidth * 1.05;
      B = {
        done, rng: cfg.rng, fast: !!cfg.fast, seed: (cfg.rng() * 1e6) | 0, day: 1, weather: 0, wind: Math.floor(cfg.rng() * 6),
        portrait, C: portrait ? 9 : 13, Rw: portrait ? 12 : 9, fx: [], logs: [], fire: new Map(), units: [], reach: new Map(), tg: [],
        pside: cfg.pside, place: cfg.place, no: cfg.no, year: cfg.year, month: cfg.month, fort: cfg.fort, p: cfg.p,
        att: { ...cfg.att }, def: { ...cfg.def },
      };
      B.ter = genMap(cfg.rng, cfg.fort);
      const aSp = portrait ? [[4, 10], [2, 11], [6, 11], [3, 11], [5, 11]] : [[1, 4], [0, 3], [1, 6], [0, 5], [1, 2]];
      const ring = B.castle.map((k) => [k.c, k.r]);
      const dExtra = portrait ? [[2, 3], [6, 3], [4, 4], [1, 2], [7, 2], [3, 5], [5, 5]] : [[9, 3], [9, 5], [8, 4], [10, 2], [10, 6], [7, 3], [7, 5]];
      const dSp = [...ring, ...dExtra].filter(([c, r]) => inb(c, r) && T[B.ter[r][c]].cost < 99);
      cfg.att.units.slice(0, 5).forEach((x, i) => { const [c, r] = aSp[i]; if (T[B.ter[r][c]].cost >= 5) B.ter[r][c] = 'plain'; B.units.push({ side: 'att', gen: x.gen, sol: x.sol, chief: !!x.chief, c, r, mor: cfg.sea ? 0.85 : 1 }); });
      const seen = new Set(B.units.map((u) => K(u.c, u.r)));
      cfg.def.units.slice(0, 7).forEach((x) => { const sp = dSp.find(([c, r]) => !seen.has(K(c, r))) || dSp[0]; seen.add(K(sp[0], sp[1])); B.units.push({ side: 'def', gen: x.gen, sol: x.sol, chief: !!x.chief, c: sp[0], r: sp[1], mor: 1 }); });
      B.att.chief = B.units.find((u) => u.side === 'att' && u.chief).gen; B.def.chief = B.units.find((u) => u.side === 'def' && u.chief).gen;
      B.start = { att: total('att'), def: total('def') };
      $('bLog').innerHTML = '';
      requestAnimationFrame(async () => {
        B.L = layout(); paint(); loop();
        log(`${cfg.att.name}군이 ${cfg.place}에 쳐들어왔다 · ${cfg.fort ? `성곽 ${cfg.fort}단, 성 ${B.castle.length}칸을 모두 빼앗으면 함락` : '주성을 빼앗으면 함락'}`);
        await wipe(B.att.chief, B.def.chief);
        if (B.pside === 'att') { await aiPhase('def'); if (B && !B.over) for (const u of B.units) { u.acted = false; u.moved = false; } }
        if (!B || B.over) return;
        const n = nextReady(); if (n) select(n); else hud();
      });
    });
  }
  window.addEventListener('load', () => $('bCv').addEventListener('pointerup', onTap));
  window.addEventListener('resize', () => { if (B && B.L) { B.L = layout(); paint(); } });
  window.Battle = { open, get state() { return B; }, menu, endPhase, delegate, tapHex: (c, r) => { const p = ctr(c, r), rc = $('bCv').getBoundingClientRect(); return { x: rc.left + p.x, y: rc.top + p.y }; } };
})();
