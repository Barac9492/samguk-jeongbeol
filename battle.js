// 삼국 정벌 — 전술 전투 (헥스) + 일기토. window.Battle.open(cfg) → Promise<result>
(() => {
  'use strict';
  const COLS = 11, ROWS = 8, MAX_ROUND = 10;
  const T = {
    plain: { n: '평지', cost: 1, def: 1.0 },
    forest: { n: '숲', cost: 2, def: 1.25 },
    mount: { n: '산', cost: 3, def: 1.45 },
    river: { n: '강', cost: 2, def: 0.8 },
    castle: { n: '성', cost: 1, def: 1.35 },
  };
  const $ = (id) => document.getElementById(id);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  let B = null; // current battle

  // ── hex math (pointy-top, odd rows shifted right) ──
  const nbr = (c, r) => (r & 1 ? [[1, 0], [-1, 0], [1, -1], [0, -1], [1, 1], [0, 1]] : [[1, 0], [-1, 0], [0, -1], [-1, -1], [0, 1], [-1, 1]])
    .map(([dc, dr]) => [c + dc, r + dr]).filter(([x, y]) => x >= 0 && y >= 0 && x < COLS && y < ROWS);
  const cube = (c, r) => { const x = c - (r - (r & 1)) / 2; return [x, r, -x - r]; };
  const hdist = (a, b) => { const p = cube(a.c, a.r), q = cube(b.c, b.r); return Math.max(Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1]), Math.abs(p[2] - q[2])); };
  const key = (c, r) => c + ',' + r;

  function genTerrain(rng, fort, castleAt) {
    const g = Array.from({ length: ROWS }, () => Array(COLS).fill('plain'));
    const blob = (type, n, cmin, cmax) => {
      for (let i = 0; i < n; i++) {
        const c = cmin + Math.floor(rng() * (cmax - cmin + 1)), r = Math.floor(rng() * ROWS);
        g[r][c] = type; for (const [x, y] of nbr(c, r)) if (rng() < 0.55) g[y][x] = type;
      }
    };
    blob('forest', 4, 1, 9); blob('mount', 2, 3, 8);
    if (rng() < 0.7) { let c = 4 + Math.floor(rng() * 3); for (let r = 0; r < ROWS; r++) { g[r][c] = 'river'; if (r % 2 && rng() < 0.5) c = Math.max(3, Math.min(7, c + (rng() < 0.5 ? -1 : 1))); } }
    for (let r = 0; r < ROWS; r++) { g[r][0] = g[r][0] === 'river' ? 'plain' : g[r][0]; if (g[r][1] === 'mount') g[r][1] = 'plain'; if (g[r][10] === 'mount') g[r][10] = 'plain'; }
    if (fort > 0) { g[castleAt.r][castleAt.c] = 'castle'; }
    return g;
  }

  // ── pixel-art terrain renderer: paint chunky blocks by nearest hex ──
  function layout(cv) {
    const field = $('bField');
    const W = field.clientWidth, H = field.clientHeight;
    const R = Math.max(14, Math.min(W / (COLS + 0.5) / Math.sqrt(3), (H - 4) / (1.5 * (ROWS - 1) + 2)));
    const w = Math.sqrt(3) * R;
    const cw = Math.ceil(w * (COLS + 0.5)), ch = Math.ceil(R * (1.5 * (ROWS - 1) + 2));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = cw * dpr; cv.height = ch * dpr; cv.style.width = cw + 'px'; cv.style.height = ch + 'px';
    return { R, w, cw, ch, dpr };
  }
  const center = (c, r) => ({ x: B.L.w * (c + 0.5 * (r & 1)) + B.L.w / 2, y: r * 1.5 * B.L.R + B.L.R });
  function hexAt(x, y) {
    let best = null, bd = 1e9;
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) { const p = center(c, r), d = (p.x - x) ** 2 + (p.y - y) ** 2; if (d < bd) { bd = d; best = { c, r }; } }
    return bd <= (B.L.R * 1.05) ** 2 ? best : null;
  }
  function hash(a, b, s) { let h = (a * 374761393 + b * 668265263 + s * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
  const PAL = {
    plain: ['#b8743a', '#a8642e', '#c98a46', '#6f9a3a', '#5c8a2e'],
    forest: ['#2e6a2a', '#245a22', '#3a7a30'],
    mount: ['#a8642e', '#b8743a', '#8a5a2e'],
    river: ['#2f63e0', '#3a72f0', '#2858c8'],
    castle: ['#8c8c8c', '#9c9c9c', '#7a7a7a'],
  };
  function paintTerrain() {
    const { cw, ch, R } = B.L;
    const off = document.createElement('canvas'); off.width = cw; off.height = ch;
    const g = off.getContext('2d');
    const px = Math.max(3, Math.round(R / 6));
    B.L.px = px;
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
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const t = B.ter[r][c], p = center(c, r);
      if (t === 'forest') {
        for (const [dx, dy] of [[-0.45, 0.1], [0.4, 0.15], [0, -0.35]]) {
          const tx = p.x + dx * R, ty = p.y + dy * R;
          for (let i = 0; i < 4; i++) for (let j = -i; j <= i; j++) blk(tx + j * px, ty + (i - 2) * px, i === 0 ? '#7ccf5a' : j < 0 ? '#5fb04a' : '#3f8a34');
          blk(tx, ty + 2 * px, '#5a3a1a');
        }
      } else if (t === 'mount') {
        for (let i = 0; i < 6; i++) for (let j = -i; j <= i; j++) blk(p.x + j * px, p.y + (i - 3.2) * px, i < 2 ? '#f4f8ff' : j < 0 ? '#c8d4e8' : '#7a8aa8');
      } else if (t === 'castle') {
        for (let j = -3; j <= 3; j++) { blk(p.x + j * px, p.y - 3 * px, j % 2 ? '#d8d8d8' : '#3a3a3a'); blk(p.x + j * px, p.y - 2 * px, '#d8d8d8'); }
        blk(p.x, p.y + px, '#2a1a0a'); blk(p.x, p.y + 2 * px, '#2a1a0a');
      }
    }
    // faint hex grid
    g.strokeStyle = 'rgba(0,0,0,.28)'; g.lineWidth = 1;
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) { hexPath(g, c, r); g.stroke(); }
    B.terrain = off;
  }
  function hexPath(g, c, r, s = 1) {
    const p = center(c, r), R = B.L.R * s; g.beginPath();
    for (let i = 0; i < 6; i++) { const a = Math.PI / 180 * (60 * i - 30); const x = p.x + R * Math.cos(a), y = p.y + R * Math.sin(a); i ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.closePath();
  }

  // ── units ──
  const unitAt = (c, r) => B.units.find((u) => u.c === c && u.r === r && u.t > 0);
  const sideGen = (side) => B[side].gen;
  const power = (u) => u.t * (0.6 + sideGen(u.side).lead / 125) * u.mor;
  function makeUnits(side, troops, cols, gpos) {
    const total = Math.max(5, troops * 10);
    const k = Math.max(1, Math.min(4, Math.ceil(troops / 5)));
    const share = k === 1 ? [1] : [0.4, ...Array(k - 1).fill(0.6 / (k - 1))];
    const rows = [gpos ? gpos.r : 3, 2, 5, 4, 1, 6];
    const out = [];
    for (let i = 0; i < k; i++) {
      let c = cols[i % cols.length], r = rows[i];
      if (i === 0 && gpos) { c = gpos.c; r = gpos.r; }
      out.push({ id: side + i, side, c, r, t: Math.max(3, Math.round(total * share[i])), gen: i === 0, mor: 1, moved: false, acted: false });
    }
    return out;
  }

  function draw() {
    const cv = $('bCv'), g = cv.getContext('2d'), { dpr, R, px } = B.L;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.imageSmoothingEnabled = false;
    g.drawImage(B.terrain, 0, 0);
    // highlights
    if (B.sel) {
      for (const k of B.reach.keys()) { const [c, r] = k.split(',').map(Number); hexPath(g, c, r, 0.92); g.fillStyle = 'rgba(255,255,255,.28)'; g.fill(); }
      for (const e of B.targets) { hexPath(g, e.c, e.r, 0.92); g.fillStyle = 'rgba(255,40,40,.35)'; g.fill(); g.strokeStyle = '#ff3a3a'; g.lineWidth = 2; g.stroke(); }
    }
    for (const u of B.units) {
      if (u.t <= 0) continue;
      const p = center(u.c, u.r), fac = B[u.side].fac;
      const s = Math.max(px * 4, Math.round(R * 0.62));
      const x = Math.round(p.x - s / 2), y = Math.round(p.y - s * 0.75);
      // flag on a pole, chunky
      g.fillStyle = '#000'; g.fillRect(x - 2, y - 2, s + 4, s * 0.7 + 4);
      g.fillStyle = B.colors[u.side]; g.fillRect(x, y, s, s * 0.7);
      g.fillStyle = '#fff'; g.fillRect(x, y, s, 2); g.fillRect(x, y, 2, s * 0.7);
      if (u.gen) { g.fillStyle = '#ffd84a'; g.font = `${Math.round(s * 0.55)}px Galmuri11, monospace`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('將', x + s / 2, y + s * 0.37); }
      // troop label box
      const label = String(u.t), fs = Math.max(10, Math.round(R * 0.5));
      g.font = `${fs}px Galmuri11, monospace`; g.textAlign = 'center'; g.textBaseline = 'middle';
      const tw = g.measureText(label).width + 6;
      g.fillStyle = '#000'; g.fillRect(p.x - tw / 2, p.y + R * 0.12, tw, fs + 2);
      g.fillStyle = u.acted && u.side === B.pside ? '#888' : '#fff'; g.fillText(label, p.x, p.y + R * 0.12 + fs / 2 + 1);
      if (B.sel === u) { hexPath(g, u.c, u.r, 0.95); g.strokeStyle = (performance.now() / 300 | 0) % 2 ? '#fff' : '#ffd84a'; g.lineWidth = 3; g.stroke(); }
      void fac;
    }
    if (B.fx) { const p = center(B.fx.c, B.fx.r); g.fillStyle = B.fx.col; g.font = `bold ${Math.round(R * 0.7)}px Galmuri11, monospace`; g.textAlign = 'center'; g.fillText(B.fx.txt, p.x, p.y - R * 0.9); }
  }
  let raf = 0;
  const loop = () => { if (!B) return; draw(); raf = requestAnimationFrame(loop); };

  // ── movement / combat ──
  function reach(u) {
    const m = new Map(), q = [[u.c, u.r, 3]]; m.set(key(u.c, u.r), 3);
    while (q.length) {
      const [c, r, mp] = q.shift();
      for (const [x, y] of nbr(c, r)) {
        const o = unitAt(x, y); if (o) continue;
        const left = mp - T[B.ter[y][x]].cost;
        if (left < 0 && !(mp === 3)) continue; // can always step one hex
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
    B.fx = { c: d.c, r: d.r, txt: '-' + dmg, col: '#ffef5a' }; setTimeout(() => { if (B) B.fx = null; }, 600);
    log(`${unitName(a)} → ${unitName(d)} -${dmg}${back ? ` (반격 -${back})` : ''}`);
    checkOver();
  }
  const unitName = (u) => (u.gen ? sideGen(u.side).name : B[u.side].fname + ' 부대');

  function checkOver() {
    if (B.over) return true;
    const alive = (s) => B.units.filter((u) => u.side === s && u.t > 0);
    for (const s of ['att', 'def']) {
      const genDead = !alive(s).some((u) => u.gen);
      if (!alive(s).length || genDead) { endBattle(s === 'att' ? 'def' : 'att', genDead && alive(s).length ? `${sideGen(s).name} 부대 붕괴, 남은 군사가 흩어졌다` : '적군 전멸'); return true; }
    }
    return false;
  }
  function endBattle(winner, why) {
    if (B.over) return;
    B.over = true;
    const sum = (s) => B.units.filter((u) => u.side === s && u.t > 0).reduce((a, u) => a + u.t, 0);
    const loser = winner === 'att' ? 'def' : 'att';
    const res = { win: winner === 'att', attLeft: Math.round(sum('att') / 10 * (loser === 'att' ? 0.5 : 1)), defLeft: Math.round(sum('def') / 10 * (loser === 'def' ? 0.5 : 1)), duel: B.duelRes, why, mode: 'manual' };
    const mine = winner === B.pside;
    $('bAttL').innerHTML = `<b class="ca">공</b>: ${B.att.gen.name} <i>병 ${sum('att')}</i>`;
    $('bDefL').innerHTML = `<b class="cd">수</b>: ${B.def.gen.name} <i>병 ${sum('def')}</i>`;
    $('bMid').innerHTML = `<span class="${mine ? 'gw' : 'gl'}">&lt;${mine ? '승리' : '패배'}&gt;</span>`;
    log(why);
    $('bBtns').innerHTML = `<button class="rb go" id="bDone">지도로 돌아가기</button>`;
    $('bDone').onclick = () => close(res);
  }
  function close(res) { cancelAnimationFrame(raf); $('battle').classList.remove('show'); const done = B.done; B = null; done(res); }

  function log(msg) { const el = $('bMsg'); const d = document.createElement('div'); d.textContent = msg; el.prepend(d); while (el.children.length > 3) el.lastChild.remove(); }

  // ── player input ──
  function onTap(e) {
    if (!B || B.over || B.busy || B.duelOn) return;
    const rect = $('bCv').getBoundingClientRect();
    const h = hexAt(e.clientX - rect.left, e.clientY - rect.top); if (!h) return;
    const u = unitAt(h.c, h.r);
    if (B.sel) {
      const tgt = B.targets.find((t) => t.c === h.c && t.r === h.r);
      if (tgt) { const a = B.sel; desel(); strike(a, tgt); afterAct(); return; }
      if (!u && B.reach.has(key(h.c, h.r)) && !B.sel.moved) {
        const a = B.sel; a.c = h.c; a.r = h.r; a.moved = true;
        select(a); if (!B.targets.length) { a.acted = true; desel(); }
        afterAct(); return;
      }
    }
    if (u && u.side === B.pside && !u.acted) { select(u); return; }
    desel(); hud();
  }
  function select(u) { B.sel = u; B.reach = u.moved ? new Map() : reach(u); B.targets = enemiesNear(u); hud(); }
  function desel() { B.sel = null; B.reach = new Map(); B.targets = []; }
  function afterAct() {
    hud();
    if (B.over) return;
    if (B.units.filter((u) => u.side === B.pside && u.t > 0).every((u) => u.acted)) { const rd = B.round; setTimeout(() => { if (B && !B.over && B.round === rd && B.units.filter((u) => u.side === B.pside && u.t > 0).every((u) => u.acted)) endPlayerPhase(); }, 350); }
  }

  // ── AI phase ──
  async function aiPhase(side) {
    B.busy = true; hud();
    const me = B.units.filter((u) => u.side === side && u.t > 0);
    const foes = () => B.units.filter((u) => u.side !== side && u.t > 0);
    const castle = B.castle;
    for (const u of me) {
      if (B.over || u.t <= 0) continue;
      let ens = enemiesNear(u);
      const holdCastle = side === 'def' && u.gen && castle && u.c === castle.c && u.r === castle.r;
      if (!ens.length && !holdCastle) {
        const fs = foes(); if (!fs.length) break;
        const goal = side === 'att' && castle && !unitAt(castle.c, castle.r) ? castle : fs.reduce((a, b) => (hdist(u, a) <= hdist(u, b) ? a : b));
        const near = fs.reduce((a, b) => (hdist(u, a) <= hdist(u, b) ? a : b));
        if (side === 'def' && hdist(u, near) > 4 && B.round < 4) continue; // defenders wait
        const m = reach(u); let best = null, bd = hdist(u, goal);
        for (const k of m.keys()) { const [c, r] = k.split(',').map(Number); const d = hdist({ c, r }, goal) - T[B.ter[r][c]].def * 0.3; if (d < bd) { bd = d; best = { c, r }; } }
        if (best) { u.c = best.c; u.r = best.r; await wait(B.fast ? 0 : 220); }
        ens = enemiesNear(u);
      }
      // duel challenge
      if (u.gen && !B.duelDone && ens.some((o) => o.gen) && sideGen(side).war >= sideGen(B.pside).war - 5 && !sideGen(side).generic && !sideGen(B.pside).generic) {
        const ok = await askDuel(); if (ok) { await duel(side); if (B.over) return; continue; }
        for (const o of B.units.filter((x) => x.side === B.pside)) o.mor = Math.max(0.6, o.mor - 0.1);
        log('일기토를 거절했다. 아군 사기 하락');
      }
      if (ens.length) { const t = ens.reduce((a, b) => (a.t <= b.t ? a : b)); strike(u, t); await wait(B.fast ? 0 : 300); }
    }
    B.busy = false;
  }
  async function endPlayerPhase() {
    if (!B || B.over || B.busy || B.ending) return;
    B.ending = true;
    desel();
    const other = B.pside === 'att' ? 'def' : 'att';
    if (B.pside === 'att') { await aiPhase('def'); await roundEnd(); }
    else { await roundEnd(); if (B && !B.over) await aiPhase('att'); }
    if (!B || B.over) return;
    for (const u of B.units) { u.moved = false; u.acted = false; }
    B.ending = false; hud(); void other;
  }
  async function roundEnd() {
    if (B.over) return;
    if (B.castle) { const o = unitAt(B.castle.c, B.castle.r); if (o && o.side === 'att') { endBattle('att', '성을 점령했다'); return; } }
    B.round++;
    if (B.round > MAX_ROUND) { endBattle('def', `${MAX_ROUND}라운드를 버텼다. 공격군 철수`); return; }
    hud();
  }

  // ── 일기토 ──
  function askDuel() {
    return new Promise((res) => {
      $('bMid').innerHTML = '&lt;일기토 신청&gt;';
      log(`${sideGen(B.pside === 'att' ? 'def' : 'att').name}이(가) 일기토를 청한다!`);
      $('bBtns').innerHTML = `<button class="rb go" id="dY">받는다</button><button class="rb" id="dN">거절</button>`;
      B.duelOn = true;
      $('dY').onclick = () => { B.duelOn = false; res(true); };
      $('dN').onclick = () => { B.duelOn = false; hud(); res(false); };
    });
  }
  async function duel(challenger) {
    B.duelDone = true; B.duelOn = true;
    const A = B.att.gen, Dg = B.def.gen; const hp = { att: 100, def: 100 };
    $('bMid').innerHTML = '&lt;일기토&gt;'; $('bBtns').innerHTML = '';
    let round = 0;
    while (round < 5 && hp.att > 0 && hp.def > 0) {
      round++;
      const ra = A.war + B.rng() * 30, rd = Dg.war + B.rng() * 30;
      const w = ra >= rd ? 'att' : 'def', l = w === 'att' ? 'def' : 'att';
      const dmg = Math.round(20 + Math.abs(ra - rd) * 1.2 + B.rng() * 12);
      hp[l] = Math.max(0, hp[l] - dmg);
      $('bRound').textContent = `일기토 ${round}합`;
      $('bAttL').innerHTML = `<b class="ca">공</b>: ${A.name} <span>무력 ${A.war}</span> <i>체력 ${hp.att}</i>`;
      $('bDefL').innerHTML = `<b class="cd">수</b>: ${Dg.name} <span>무력 ${Dg.war}</span> <i>체력 ${hp.def}</i>`;
      log(`${round}합: ${B[w].gen.name}의 일격! ${B[l].gen.name} 체력 -${dmg}`);
      await wait(B.fast ? 0 : 750);
    }
    let res;
    if (hp.att > 0 && hp.def > 0) { log('승부가 나지 않았다. 두 장수가 물러났다'); res = { draw: true }; }
    else {
      const l = hp.att <= 0 ? 'att' : 'def', w = l === 'att' ? 'def' : 'att';
      const captured = B.rng() < 0.4;
      res = { winner: w, loser: l, loserGen: B[l].gen.id, captured };
      for (const u of B.units) if (u.side === l) u.mor = Math.max(0.5, u.mor - 0.25);
      const gu = B.units.find((u) => u.side === l && u.gen);
      if (captured) { log(`${B[l].gen.name} 사로잡힘! 장수를 잃은 군대가 무너진다`); if (gu) gu.t = 0; }
      else { log(`${B[l].gen.name} 패주! ${B[l].fname} 사기 크게 하락`); if (gu) gu.t = Math.max(1, Math.round(gu.t * 0.5)); }
    }
    B.duelRes = res; B.duelOn = false; void challenger;
    if (!checkOver()) hud();
  }

  // ── HUD ──
  function portrait(gn) { return gn.portrait ? `<img src="portraits/${gn.portrait}.png" alt="">` : `<div class="gph">將</div>`; }
  function hud() {
    if (!B || B.over || B.duelOn) return;
    const A = B.att.gen, Dg = B.def.gen;
    const sum = (s) => B.units.filter((u) => u.side === s && u.t > 0).reduce((a, u) => a + u.t, 0);
    $('bTop').innerHTML = `<span>${B.place}</span><span>${B.year}년</span><span>Round ${Math.min(B.round, MAX_ROUND)}/${MAX_ROUND}</span>`;
    $('bRound').textContent = `Round ${Math.min(B.round, MAX_ROUND)}${B.busy ? ' · 적의 차례' : ' · ' + (B.pside === 'att' ? '공격' : '수비') + '측 지휘'}`;
    $('bAttL').innerHTML = `<b class="ca">공</b>: ${A.name} <span>통솔 ${A.lead}</span> <i>병 ${sum('att')}</i>`;
    $('bDefL').innerHTML = `<b class="cd">수</b>: ${Dg.name} <span>통솔 ${Dg.lead}</span> <i>병 ${sum('def')}</i>`;
    $('bMid').innerHTML = B.sel ? `&lt;${unitName(B.sel)} · ${T[B.ter[B.sel.r][B.sel.c]].n}&gt;` : '&lt;전투&gt;';
    const my = B.pside;
    const myGen = B.units.find((u) => u.side === my && u.gen && u.t > 0);
    const canDuel = !B.duelDone && myGen && enemiesNear(myGen).some((o) => o.gen) && !A.generic && !Dg.generic && !myGen.acted;
    $('bBtns').innerHTML = B.busy ? '<div class="wait">적군이 움직인다…</div>' :
      `<button class="rb go" id="bEnd">턴 종료</button>${canDuel ? '<button class="rb duel" id="bDuel">일기토!</button>' : ''}<button class="rb" id="bAuto">자동 전투 ${Math.round((B.pside === 'att' ? B.p : 1 - B.p) * 100)}%</button><button class="rb" id="bRet">퇴각</button>`;
    if (B.busy) return;
    $('bEnd').onclick = endPlayerPhase;
    $('bAuto').onclick = () => close({ mode: 'auto' });
    $('bRet').onclick = () => {
      if (B.pside === 'att') endBattle('def', '퇴각했다');
      else { const sum2 = (s) => B.units.filter((u) => u.side === s && u.t > 0).reduce((a, u) => a + u.t, 0); B.units.forEach((u) => { if (u.side === 'def') u.t = Math.round(u.t * 0.6); }); void sum2; endBattle('att', '성을 버리고 퇴각했다'); }
    };
    if (canDuel) $('bDuel').onclick = () => { myGen.acted = true; duel(my); };
    if (!B.sel) { const h = B.round === 1 && !B.hinted ? '내 부대(깃발)를 누르고, 흰 칸으로 이동하거나 빨간 적을 눌러 공격' : ''; if (h) { log(h); B.hinted = true; } }
  }

  // ── public ──
  function open(cfg) {
    return new Promise((done) => {
      const rng = cfg.rng;
      const castle = cfg.fort > 0 ? { c: 9, r: 3 + (rng() < 0.5 ? 1 : 0) } : null;
      B = {
        done, rng, fast: !!cfg.fast, seed: (rng() * 1e6) | 0, round: 1, sel: null, reach: new Map(), targets: [], busy: false, over: false,
        pside: cfg.pside, place: cfg.place, year: cfg.year, fort: cfg.fort, castle, p: cfg.p,
        att: { gen: cfg.attGen, fac: cfg.attFac, fname: cfg.attName }, def: { gen: cfg.defGen, fac: cfg.defFac, fname: cfg.defName },
        colors: { att: cfg.attColor, def: cfg.defColor },
      };
      B.ter = genTerrain(rng, cfg.fort, castle || { c: 9, r: 3 });
      B.units = [...makeUnits('att', cfg.attTroops, [1, 0, 1, 0], null), ...makeUnits('def', cfg.defTroops, [9, 10, 8, 10], castle || { c: 9, r: 3 })];
      for (const u of B.units) { const t = B.ter[u.r][u.c]; if (t === 'mount' || t === 'river') B.ter[u.r][u.c] = 'plain'; }
      if (cfg.sea) B.units.forEach((u) => { if (u.side === 'att') u.mor = 0.85; });
      $('battle').classList.add('show');
      $('bVs').innerHTML = `<div class="gcard"><div class="fn" style="color:${cfg.attColorL}">${cfg.attName}</div>${portrait(cfg.attGen)}<div class="gn">${cfg.attGen.name}</div><div class="st">무${cfg.attGen.war} 지${cfg.attGen.int} 통${cfg.attGen.lead}</div></div>
        <div class="vs">VS</div>
        <div class="gcard"><div class="fn" style="color:${cfg.defColorL}">${cfg.defName}</div>${portrait(cfg.defGen)}<div class="gn">${cfg.defGen.name}</div><div class="st">무${cfg.defGen.war} 지${cfg.defGen.int} 통${cfg.defGen.lead}</div></div>`;
      $('bMsg').innerHTML = '';
      const cv = $('bCv');
      requestAnimationFrame(async () => {
        B.L = layout(cv); paintTerrain(); hud(); loop();
        log(`${cfg.attName}군이 ${cfg.place}에 쳐들어왔다${castle ? ' · 성곽 ▲' + cfg.fort : ''}`);
        if (B.pside === 'def') { await aiPhase('att'); if (B && !B.over) { for (const u of B.units) { u.moved = false; u.acted = false; } hud(); } }
      });
    });
  }
  document.addEventListener('DOMContentLoaded', () => { });
  window.addEventListener('load', () => { const cv = $('bCv'); if (cv) cv.addEventListener('pointerup', onTap); });
  window.addEventListener('resize', () => { if (B && B.L) { B.L = layout($('bCv')); paintTerrain(); } });
  window.Battle = { open, get state() { return B; }, endPlayerPhase, _strike: (a, d) => strike(a, d) };
})();
