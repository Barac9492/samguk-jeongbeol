// 삼국 정벌 v4 — 삼국지2식 월별 장수 명령 + 삼국지3식 지도. Original code/art; no KOEI assets.
(() => {
  'use strict';
  const D = window.GAME_DATA, BASE = window.BASE, A = window.Art;
  const NS = 'http://www.w3.org/2000/svg';
  const $ = (id) => document.getElementById(id);
  const Q = new URLSearchParams(location.search);
  const AUTO = Q.has('autoplay'), DEBUG = Q.has('debug') || AUTO, SPEED = AUTO ? 0 : 1;
  let seed = Q.has('seed') ? +Q.get('seed') || 1 : (Math.random() * 1e9) | 0;
  const mulberry = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  let rng = mulberry(seed);
  const sleep = (ms) => (SPEED && ms ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const R0 = Math.round;

  // ── projection (atlas Mercator) ──
  const K = 100, merc = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * 180 / Math.PI;
  const X = (lon) => (lon - 115) * K, Y = (lat) => (merc(48.5) - merc(lat)) * K;
  const ring = (r) => 'M' + r.map((p) => X(p[0]).toFixed(1) + ',' + Y(p[1]).toFixed(1)).join('L') + 'Z';
  const countryPath = (codes) => codes.map((c) => (BASE.countries[c] || []).map((poly) => poly.map(ring).join('')).join('')).join('');
  const el = (tag, attrs = {}, parent) => { const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); if (parent) parent.appendChild(n); return n; };

  // ── static data ──
  const FAC = D.FACTIONS;
  const REG = D.REGIONS.map(([id, n, lon, lat, o, t, f], i) => ({ id, n, no: i + 1, lon, lat, o, t, f, x: X(lon), y: Y(lat) }));
  const R = Object.fromEntries(REG.map((r) => [r.id, r]));
  const NB = Object.fromEntries(REG.map((r) => [r.id, []]));
  for (const [a, b] of D.ADJ) { NB[a].push({ id: b, sea: false }); NB[b].push({ id: a, sea: false }); }
  for (const [a, b] of D.SEA) { NB[a].push({ id: b, sea: true }); NB[b].push({ id: a, sea: true }); }
  const CAPS = new Set(Object.values(FAC).map((f) => f.cap));
  const GEN = Object.fromEntries(D.GENERALS.map(([id, name, f, from, to, war, int, cha, lead, o]) => [id, { id, name, f, from, to, war, int, cha, lead, p: !!o.p, ronin: o.ronin || null, ruler: !!o.ruler }]));
  const SEASON = { 1: '봄', 4: '여름', 7: '가을', 10: '겨울' };
  const pimg = (g) => A.pimg(g);
  const cityArt = (id) => `art/city_${(D.CITY && D.CITY[id]) || 'frontier'}.jpg`;

  // Voronoi cells (for ruler-coloured borders)
  const BB = [[X(105.5), Y(46.4)], [X(131.9), Y(46.4)], [X(131.9), Y(31.2)], [X(105.5), Y(31.2)]];
  function clipHalf(poly, a, b) {
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, nx = b.x - a.x, ny = b.y - a.y, side = (p) => (p[0] - mx) * nx + (p[1] - my) * ny, out = [];
    for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length], sp = side(p), sq = side(q); if (sp <= 0) out.push(p); if ((sp <= 0) !== (sq <= 0)) { const t = sp / (sp - sq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); } }
    return out;
  }
  for (const r of REG) { let poly = BB.map((p) => p.slice()); for (const o of REG) if (o !== r) poly = clipHalf(poly, r, o); r.cell = 'M' + poly.map((p) => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join('L') + 'Z'; }

  // ── state ──
  let S = null;
  const year = () => D.CHAPTERS[S.ci], month = () => D.MONTHS[S.mi];
  const own = (id) => S.prov[id].o;
  const fname = (f) => (f === 'china' ? S.chinaName : FAC[f].name);
  const fcol = (f) => [FAC[f].dark, FAC[f].color];
  const provsOf = (f) => REG.filter((r) => S.prov[r.id].o === f).map((r) => r.id);
  const isAlly = (a, b) => !!(S.ally[[a, b].sort().join('-')] > S.ci * 4 + S.mi);
  function hostile(a, b) {
    if (a === b || isAlly(a, b)) return false;
    if (a === S.P || b === S.P) { const o = a === S.P ? b : a; if (o === 'china' && S.P !== 'goguryeo' && !S.warChina && year() < 648) return false; return true; }
    const pair = (x, y) => (a === x && b === y) || (a === y && b === x);
    if (pair('goguryeo', 'silla') || pair('baekje', 'silla') || pair('goguryeo', 'china')) return true;
    if (pair('china', 'baekje')) return year() >= 648;
    return false;
  }
  const gensIn = (pid) => Object.values(GEN).filter((g) => S.gen[g.id].st === 'ok' && S.gen[g.id].loc === pid && S.gen[g.id].f === own(pid));
  const gstat = (g) => S.gen[g.id];
  const gcap = (g) => 3000 + g.lead * 90;
  const provSol = (pid) => S.prov[pid].sol + gensIn(pid).reduce((a, g) => a + gstat(g).sol, 0);
  const genericGen = (f, pid) => ({ id: null, name: `${fname(f)} 수비대장`, f, war: 55, int: 50, cha: 50, lead: 55, generic: true });
  const leader = (pid) => gensIn(pid).sort((a, b) => b.lead - a.lead)[0] || genericGen(own(pid), pid);
  const ruler = (f) => Object.values(GEN).filter((g) => gstat(g).st === 'ok' && gstat(g).f === f).sort((a, b) => (b.ruler - a.ruler) || (b.cha - a.cha))[0];
  const gmod = (g) => 0.8 + g.lead / 250;

  function newGame(P) {
    rng = mulberry(seed);
    S = { P, ci: 0, mi: 0, prov: {}, gen: {}, rel: { goguryeo: 30, silla: 30, baekje: 30, china: 20 }, ally: {}, chinaName: '수', warChina: false,
      pending: [], report: [], banOff: (() => { try { return !!localStorage.getItem('samguk_banOff'); } catch (e) { return false; } })(), won: 0, lost: 0, sel: null, over: null, busy: false, ansi: false, bond: null, spd: 1, skip: false, log: [] };
    for (const r of REG) {
      const cap = CAPS.has(r.id);
      S.prov[r.id] = { o: r.o, sol: r.t * 1000, gold: cap ? 600 : 250, rice: cap ? 4000 : 2000, tr: 50, loy: 60, dev: r.o === 'china' ? 55 : 40, f: r.f };
    }
    for (const g of Object.values(GEN)) S.gen[g.id] = { st: 'wait', f: g.f, loc: null, sol: 0, loyal: 80, acted: false, long: null };
    window.__S = S;
  }
  function spawnSpot(f) { const ps = provsOf(f); if (!ps.length) return null; if (own(FAC[f].cap) === f && f !== 'china') return FAC[f].cap; return ps.filter((id) => NB[id].some((n) => !n.sea && own(n.id) !== f)).sort((a, b) => provSol(b) - provSol(a))[0] || ps[0]; }
  function syncGenerals(first) {
    const y = year();
    for (const g of Object.values(GEN)) {
      const s = gstat(g);
      if (s.st === 'wait' && y >= g.from && y <= g.to) {
        if (g.ronin) { s.st = 'ronin'; s.loc = g.ronin; continue; }
        const at = spawnSpot(g.f); if (!at) continue;
        s.st = 'ok'; s.f = g.f; s.loc = at; s.loyal = g.ruler ? 100 : 80 + R0(rng() * 15);
        const p = S.prov[at]; const take = first ? Math.min(R0(p.sol * 0.45), gcap(g) * 0.6) : 1500 + g.lead * 15;
        s.sol = R0(take); if (first) p.sol -= s.sol;
        if (s.f === S.P && !first) note(`${g.name} 등장 (${R[at].n})`, 'win', at);
      } else if ((s.st === 'ok' || s.st === 'ronin') && y > g.to) {
        if (s.st === 'ok' && s.loc && own(s.loc) === s.f) S.prov[s.loc].sol += s.sol;
        if (s.f === S.P && s.st === 'ok') note(`${g.name} 세상을 떠남`, 'lose', s.loc);
        s.st = 'gone'; s.loc = null; s.sol = 0;
      }
    }
  }
  const note = (txt, cls, id) => { if (S.report) S.report.push({ txt, cls: cls || '', id }); };

  // ── combat strength ──
  const trMod = (pid) => 0.6 + S.prov[pid].tr / 250;
  function attStrength(units, src, dst) { return units.reduce((a, u) => a + u.sol, 0) / 1000 * trMod(src) * gmod(units.find((u) => u.chief).gen) * (isSea(src, dst) ? 0.75 : 1); }
  function defStrength(pid) { const p = S.prov[pid]; return Math.max(0.3, provSol(pid) / 1000 * trMod(pid) * (1 + 0.35 * p.f) * (CAPS.has(pid) ? 1.25 : 1) * gmod(leader(pid)) * (pid === 'ansi' && S.ansi ? 2 : 1)); }
  const odds = (a, d) => (a * a) / (a * a + d * d);
  const isSea = (a, b) => NB[a].some((n) => n.id === b && n.sea);

  // ══════════ MAP (삼국지3 look) ══════════
  const svg = $('map');
  const defs = el('defs', {}, svg);
  const landCodes = ['CHN', 'KOR', 'PRK', 'RUS', 'MNG'];
  const landD = countryPath(landCodes), allLand = countryPath(Object.keys(BASE.countries));
  el('path', { d: landD }, el('clipPath', { id: 'land' }, defs));
  defs.innerHTML += `<pattern id="seaP" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="4" fill="#0000AA"/><rect width="2" height="2" fill="#000055"/><rect x="2" y="2" width="2" height="2" fill="#000055"/></pattern>
    <pattern id="landP" width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="6" fill="#00AA00"/><rect width="3" height="3" fill="#55AA00"/><rect x="3" y="3" width="3" height="3" fill="#55AA00"/></pattern>
    <pattern id="landD" width="6" height="6" patternUnits="userSpaceOnUse"><rect width="2" height="2" fill="rgba(0,0,0,.18)"/><rect x="3" y="3" width="2" height="2" fill="rgba(0,0,0,.18)"/></pattern>`;
  const gRoot = el('g', {}, svg);
  el('rect', { x: -3000, y: -3000, width: 9000, height: 9000, fill: 'url(#seaP)' }, gRoot);
  el('path', { d: allLand, fill: '#AAAA55', stroke: '#000', 'stroke-width': 1.2, 'vector-effect': 'non-scaling-stroke' }, gRoot);
  const landFill = el('path', { d: landD, fill: 'url(#landP)' }, gRoot);
  const tileLon = (x) => (x / 64) * 360 - 180, tileLat = (y) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 64))) * 180) / Math.PI;
  const gTer = el('g', { 'clip-path': 'url(#land)', 'pointer-events': 'none', style: 'mix-blend-mode:multiply' }, gRoot);
  const hillImg = el('image', { href: 'hillshade.webp', x: X(tileLon(50)), y: Y(tileLat(20)), width: X(tileLon(59)) - X(tileLon(50)), height: Y(tileLat(28)) - Y(tileLat(20)), preserveAspectRatio: 'none', opacity: 0.5, style: 'filter:contrast(1.3)' }, gTer);
  el('path', { d: landD, fill: 'url(#landD)', 'pointer-events': 'none' }, gRoot);
  const gSeason = el('g', { 'clip-path': 'url(#land)', 'pointer-events': 'none' }, gRoot);
  const seasonRect = el('rect', { x: -3000, y: -3000, width: 9000, height: 9000, fill: 'none' }, gSeason);
  // forest / mountain stamps scattered over land
  const gStamp = el('g', { 'pointer-events': 'none' }, gRoot);
  (function stamps() {
    const lp = el('path', { d: landD }, defs); const r2 = mulberry(77);
    const tree = (x, y) => `<path d="M${x},${y - 7}l4,7h-8z" fill="#005500"/><path d="M${x},${y - 9}l3,5h-6z" fill="#00AA00"/><rect x="${x - 0.7}" y="${y}" width="1.4" height="2" fill="#552200"/>`;
    const mtn = (x, y) => `<path d="M${x - 9},${y}l9,-12l9,12z" fill="#555555"/><path d="M${x},${y - 12}l9,12h-6z" fill="#AAAAAA"/><path d="M${x - 3},${y - 8}l3,-4l3,4z" fill="#FFFFFF"/>`;
    let html = '';
    for (let i = 0; i < 900; i++) {
      const lon = 106 + r2() * 26, lat = 32 + r2() * 14.5, x = X(lon), y = Y(lat);
      if (REG.some((r) => Math.abs(r.x - x) < 38 && Math.abs(r.y - y) < 30)) continue;
      let inside = false; try { inside = lp.isPointInFill(new DOMPoint(x, y)); } catch (e) { inside = false; }
      if (!inside) continue;
      html += (lat > 40.5 && r2() < 0.55) || (lon < 113 && r2() < 0.5) ? mtn(x, y) : tree(x, y);
    }
    gStamp.innerHTML = html;
  })();
  const gRiv = el('g', { 'pointer-events': 'none' }, gRoot);
  for (const r of BASE.riversKo || []) for (const l of r.l) el('path', { d: 'M' + l.map((p) => X(p[0]).toFixed(1) + ',' + Y(p[1]).toFixed(1)).join('L'), fill: 'none', stroke: '#5555FF', 'stroke-width': 1.6, 'vector-effect': 'non-scaling-stroke' }, gRiv);
  for (const r of BASE.rivers) for (const l of r.l) el('path', { d: 'M' + l.map((p) => X(p[0]).toFixed(1) + ',' + Y(p[1]).toFixed(1)).join('L'), fill: 'none', stroke: '#5555FF', 'stroke-width': r.sr <= 6 ? 2.2 : 1.5, 'vector-effect': 'non-scaling-stroke' }, gRiv);
  // hand-painted relief layer (art/map_painted.webp, world coords x -950..1750, y 296..2240); procedural map stays as fallback
  const PAINT = { x: -950, y: 296, w: 2700, h: 1944 };
  const gPaint = el('g', { 'pointer-events': 'none', class: 'paint' }, gRoot);
  if (!Q.has('basemap') && !Q.has('nopaint')) {
    const pimgEl = new Image();
    pimgEl.onload = () => { el('image', { href: 'art/map_painted.webp', x: PAINT.x, y: PAINT.y, width: PAINT.w, height: PAINT.h, preserveAspectRatio: 'none' }, gPaint); svg.classList.add('painted'); gStamp.style.display = 'none'; gRiv.style.display = 'none'; };
    pimgEl.src = 'art/map_painted.webp';
  }
  // ruler-coloured borders: each cell's inner edge stroked in the owner's colour
  const gBorder = el('g', { 'clip-path': 'url(#land)', 'pointer-events': 'none' }, gRoot);
  const borderEls = {};
  for (const r of REG) {
    el('path', { d: r.cell }, el('clipPath', { id: 'cell-' + r.id }, defs));
    const g = el('g', { 'clip-path': `url(#cell-${r.id})` }, gBorder);
    borderEls[r.id] = { tint: el('path', { d: r.cell, fill: '#fff', 'fill-opacity': 0.1 }, g), line: el('path', { d: r.cell, fill: 'none', 'stroke-width': 5, 'stroke-opacity': 0.85, 'stroke-dasharray': '6 3', 'vector-effect': 'non-scaling-stroke' }, g) };
    el('path', { d: r.cell, fill: 'none', stroke: '#000', 'stroke-width': 1, 'vector-effect': 'non-scaling-stroke', opacity: 0.6 }, gBorder);
  }
  // 가도 roads + sea lanes
  const gRoad = el('g', { 'pointer-events': 'none' }, gRoot);
  const roadEls = [];
  for (const [a, b] of D.ADJ) { const A2 = R[a], B2 = R[b]; el('line', { x1: A2.x, y1: A2.y, x2: B2.x, y2: B2.y, stroke: '#000', 'stroke-width': 6, 'stroke-linecap': 'round', 'vector-effect': 'non-scaling-stroke' }, gRoad); roadEls.push([a, b, el('line', { x1: A2.x, y1: A2.y, x2: B2.x, y2: B2.y, stroke: '#FFAA55', 'stroke-width': 3, 'stroke-linecap': 'round', 'vector-effect': 'non-scaling-stroke' }, gRoad)]); }
  function seaArc(a, b) { const A2 = R[a], B2 = R[b], mx = (A2.x + B2.x) / 2, my = (A2.y + B2.y) / 2, dx = B2.x - A2.x, dy = B2.y - A2.y; return `M${A2.x},${A2.y}Q${mx - dy * 0.15},${my + dx * 0.15} ${B2.x},${B2.y}`; }
  for (const [a, b] of D.SEA) roadEls.push([a, b, el('path', { d: seaArc(a, b), fill: 'none', stroke: '#FFFFFF', 'stroke-width': 1.6, 'stroke-dasharray': '4 5', 'vector-effect': 'non-scaling-stroke' }, gRoad)]);
  const gHi = el('g', { 'pointer-events': 'none' }, gRoot);
  const gFx = el('g', { 'pointer-events': 'none' }, gRoot);
  const gCity = el('g', { 'pointer-events': 'none' }, gRoot);

  // city icon sprite per owner (canvas → dataURL)
  const cityCache = {};
  function cityIcon(f, cap) {
    const k = f + cap; if (cityCache[k]) return cityCache[k];
    const cv = document.createElement('canvas'); cv.width = 24; cv.height = 22; const x = cv.getContext('2d');
    const P = (a, b, w, h, c) => { x.fillStyle = c; x.fillRect(a, b, w, h); };
    P(2, 10, 20, 11, '#000'); P(3, 11, 18, 9, '#AAAAAA'); for (let i = 3; i < 21; i += 4) P(i, 8, 2, 3, '#AAAAAA');
    P(3, 11, 18, 1, '#FFFFFF'); P(10, 15, 4, 5, '#000');
    if (cap) { P(6, 4, 12, 5, FAC[f].dark); P(5, 3, 14, 1, '#FFFF55'); P(9, 6, 6, 3, '#000'); }
    P(19, 0, 1, 11, '#FFFFFF'); P(14, 0, 5, 4, FAC[f].color); P(14, 0, 5, 1, '#FFFFFF');
    return (cityCache[k] = cv.toDataURL());
  }

  let vb = { x: 0, y: 0, w: 1, h: 1 };
  const W = () => svg.clientWidth, H = () => svg.clientHeight, upp = () => vb.w / W();
  const setVB = () => svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
  function vbFor(ids, o = {}) {
    const pad = o.pad ?? 34, minW = o.minW ?? 560, top = o.top ?? 50;
    const xs = ids.map((i) => R[i].x), ys = ids.map((i) => R[i].y);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const sc = Math.max((x1 - x0) / Math.max(50, W() - 2 * pad), (y1 - y0) / Math.max(50, H() - top - 2 * pad), minW / W());
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2 - (top / 2) * sc;
    return { w: W() * sc, h: H() * sc, x: cx - (W() * sc) / 2, y: cy - (H() * sc) / 2 };
  }
  function flyVB(t, ms) {
    if (!SPEED || !ms || (S && S.skip)) { vb = t; setVB(); drawCities(); return Promise.resolve(); }
    const f = { ...vb }, t0 = performance.now();
    return new Promise((res) => { const step = (now) => { let k = Math.min(1, (now - t0) / ms); k = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2; vb = { x: f.x + (t.x - f.x) * k, y: f.y + (t.y - f.y) * k, w: f.w + (t.w - f.w) * k, h: f.h + (t.h - f.h) * k }; setVB(); if (k < 1) requestAnimationFrame(step); else { drawCities(); res(); } }; requestAnimationFrame(step); });
  }
  function frontIds() {
    const P = S.P, mine = provsOf(P);
    const hot = S.pending.filter((pl) => own(pl.to) === P).map((pl) => pl.to);
    const base = hot.length ? hot : mine.filter((id) => NB[id].some((n) => !n.sea && own(n.id) !== P));
    const ids = new Set([FAC[P].cap, ...base]); for (const id of base) for (const n of NB[id]) if (!n.sea) ids.add(n.id);
    const cap = R[FAC[P].cap];
    return [...ids].sort((a, b) => Math.hypot(R[a].x - cap.x, R[a].y - cap.y) - Math.hypot(R[b].x - cap.x, R[b].y - cap.y)).slice(0, 10);
  }
  const VIEWS = { kor: ['bukhan', 'geumseong', 'mujin', 'pyongyang', 'chaek'], liao: ['yeongju', 'yodong', 'buyeo', 'pyongyang', 'bisa', 'chaek'], china: ['changan', 'yuju', 'donglai', 'yeongju', 'luoyang'] };
  const jump = (v, ms = 0) => flyVB(vbFor(v === 'home' ? frontIds() : VIEWS[v]), ms);
  $('mapB').onclick = () => $('mapMenu').classList.toggle('show');
  document.querySelectorAll('#mapMenu button').forEach((b) => (b.onclick = () => { $('mapMenu').classList.remove('show'); if (S) jump(b.dataset.v, 350); }));
  // pan / pinch / wheel
  const zoomAt = (f, sx, sy) => { const wx = vb.x + sx * upp(), wy = vb.y + sy * upp(), nw = clamp(vb.w * f, 220, 4000), r = nw / vb.w; vb = { x: wx - (wx - vb.x) * r, y: wy - (wy - vb.y) * r, w: nw, h: vb.h * r }; setVB(); };
  let wheelT = 0;
  svg.addEventListener('wheel', (e) => { e.preventDefault(); zoomAt(Math.exp(e.deltaY * 0.0015), e.offsetX, e.offsetY); clearTimeout(wheelT); wheelT = setTimeout(drawCities, 80); }, { passive: false });
  const ptrs = new Map(); let gest = null; const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  svg.addEventListener('pointerdown', (e) => { svg.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (ptrs.size === 1) gest = { type: 'pan', sx: e.clientX, sy: e.clientY, vb: { ...vb }, moved: false }; else if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; gest = { type: 'pinch', d0: dist(a, b), vb: { ...vb }, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, moved: true }; } });
  svg.addEventListener('pointermove', (e) => {
    if (!ptrs.has(e.pointerId) || !gest) return; ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const rc = svg.getBoundingClientRect();
    if (gest.type === 'pan' && ptrs.size === 1) { const dx = e.clientX - gest.sx, dy = e.clientY - gest.sy; if (Math.abs(dx) + Math.abs(dy) > 8) gest.moved = true; if (!gest.moved) return; const s = gest.vb.w / W(); vb = { ...gest.vb, x: gest.vb.x - dx * s, y: gest.vb.y - dy * s }; setVB(); }
    else if (gest.type === 'pinch' && ptrs.size === 2) { const [a, b] = [...ptrs.values()]; const s0 = gest.vb.w / W(), wx = gest.vb.x + (gest.mx - rc.left) * s0, wy = gest.vb.y + (gest.my - rc.top) * s0, nw = clamp(gest.vb.w * (gest.d0 / Math.max(dist(a, b), 10)), 220, 4000), s1 = nw / W(); vb = { w: nw, h: nw * (H() / W()), x: wx - ((a.x + b.x) / 2 - rc.left) * s1, y: wy - ((a.y + b.y) / 2 - rc.top) * s1 }; setVB(); }
  });
  const endPtr = (e) => { if (!ptrs.has(e.pointerId)) return; ptrs.delete(e.pointerId); if (gest && gest.type === 'pan' && !gest.moved && e.type === 'pointerup') tapAt(e.clientX, e.clientY); if (!ptrs.size) { if (gest && gest.moved) drawCities(); gest = null; } else if (ptrs.size === 1) { const [p] = [...ptrs.values()]; gest = { type: 'pan', sx: p.x, sy: p.y, vb: { ...vb }, moved: true }; } };
  svg.addEventListener('pointerup', endPtr); svg.addEventListener('pointercancel', endPtr);
  window.addEventListener('resize', () => { if (S) jump('home'); });
  function tapAt(x, y) {
    if (!S || S.busy || S.over) return;
    $('mapMenu').classList.remove('show');
    const rc = svg.getBoundingClientRect(), u = upp(); let best = null, bd = 30 * 30;
    for (const r of REG) { const sx = (r.x - vb.x) / u + rc.left, sy = (r.y - vb.y) / u + rc.top, d = (sx - x) ** 2 + (sy - y) ** 2; if (d < bd) { bd = d; best = r.id; } }
    if (best) selectProv(best);
    else toast('성(번호)을 누르세요');
  }

  function drawMap() {
    if (!S) return;
    for (const r of REG) { const o = own(r.id); borderEls[r.id].line.setAttribute('stroke', FAC[o].color); borderEls[r.id].tint.setAttribute('fill', FAC[o].color); }
    const tint = { 1: ['none', 0], 4: ['#005500', 0.18], 7: ['#AA5500', 0.22], 10: ['#FFFFFF', 0.38] }[month()];
    seasonRect.setAttribute('fill', tint[0]); seasonRect.setAttribute('opacity', tint[1]); svg.dataset.season = month();
    gHi.innerHTML = '';
    if (S.sel) {
      const tgt = S.pick ? new Set(S.pick.ids) : null;
      for (const [a, b, e] of roadEls) if (a === S.sel || b === S.sel) { const other = a === S.sel ? b : a; const hot = tgt && tgt.has(other); const ln = e.cloneNode(); ln.setAttribute('stroke', hot ? (S.pick.kind === 'war' ? '#FF5555' : '#FFFFFF') : '#FFFF55'); ln.setAttribute('stroke-width', hot ? 5 : 3.2); ln.removeAttribute('stroke-dasharray'); if (hot) ln.setAttribute('class', 'tgt'), ln.setAttribute('stroke-dasharray', '8 5'); gHi.appendChild(ln); }
    }
    drawCities();
  }
  function arrowPath(a, b, bend = 0.12) { const A2 = R[a], B2 = R[b], mx = (A2.x + B2.x) / 2, my = (A2.y + B2.y) / 2, dx = B2.x - A2.x, dy = B2.y - A2.y; return `M${A2.x},${A2.y}Q${mx - dy * bend},${my + dx * bend} ${B2.x},${B2.y}`; }
  function drawCities() {
    if (!S) return;
    const u = upp(); gCity.innerHTML = '';
    for (const pl of S.pending) { const from = pickFrom(pl); if (!from) continue; el('path', { d: arrowPath(from, pl.to), fill: 'none', stroke: '#FF5555', 'stroke-width': 4, 'stroke-dasharray': '9 6', class: 'tgt', 'vector-effect': 'non-scaling-stroke' }, gCity); const t = el('text', { x: R[from].x, y: R[from].y - 26 * u, 'font-size': 12 * u, 'text-anchor': 'middle', class: 'mt', fill: '#FF5555', 'stroke-width': 3.5 * u }, gCity); t.textContent = `${pl.label} 예고`; }
    const goals = new Set(D.SIDES[S.P].wins.flat()), nb = new Set(S.sel ? NB[S.sel].map((n) => n.id) : []), zoomed = u < 1.1, pick = S.pick ? new Set(S.pick.ids) : null;
    for (const r of REG) {
      const o = own(r.id), g = el('g', { transform: `translate(${r.x},${r.y})`, opacity: pick && !pick.has(r.id) && r.id !== S.sel ? 0.45 : 1 }, gCity);
      const s = 26 * u;
      el('image', { href: cityIcon(o, CAPS.has(r.id)), x: -s / 2, y: -s * 0.62, width: s, height: s * 22 / 24, style: 'image-rendering:pixelated' }, g);
      // white number badge
      el('rect', { x: -s / 2 - 13 * u, y: -s * 0.62 - 2 * u, width: 14 * u, height: 12 * u, fill: '#FFFFFF', stroke: '#000', 'stroke-width': 1 * u }, g);
      const nt = el('text', { x: -s / 2 - 6 * u, y: -s * 0.62 + 7.5 * u, 'font-size': 10 * u, 'text-anchor': 'middle', class: 'mn' }, g); nt.textContent = r.no;
      // soldiers tag (천)
      const k = R0(provSol(r.id) / 1000), tw = (String(k).length * 6 + 6) * u;
      el('rect', { x: -tw / 2, y: s * 0.34, width: tw, height: 11 * u, fill: '#000', stroke: o === S.P ? '#FFFFFF' : hostile(S.P, o) ? '#FF5555' : '#AAAAAA', 'stroke-width': 1 * u }, g);
      const tt = el('text', { y: s * 0.34 + 8.6 * u, 'font-size': 10 * u, 'text-anchor': 'middle', class: 'mn', style: 'fill:#55FFFF' }, g); tt.textContent = k;
      if (goals.has(r.id) && o !== S.P) el('rect', { x: -s / 2 - 3 * u, y: -s * 0.75, width: s + 6 * u, height: s * 1.3, fill: 'none', stroke: '#FF5555', 'stroke-width': 2 * u, 'stroke-dasharray': `${3 * u} ${2 * u}` }, g);
      if (r.id === S.sel) el('rect', { x: -s / 2 - 4 * u, y: -s * 0.8, width: s + 8 * u, height: s * 1.4, fill: 'none', stroke: '#FFFFFF', 'stroke-width': 2.5 * u, class: 'blink' }, g);
      if (zoomed || CAPS.has(r.id) || r.id === S.sel || nb.has(r.id) || goals.has(r.id)) { const nm = el('text', { y: s * 0.34 + 22 * u, 'font-size': 11.5 * u, 'text-anchor': 'middle', class: 'mt', fill: '#FFFFFF', 'stroke-width': 3.5 * u }, g); nm.textContent = r.n; }
    }
  }
  async function animArrow(src, dst, color) {
    if (!SPEED || S.skip) return;
    const k = S.spd || 1, u = upp();
    const p = el('path', { d: arrowPath(src, dst), fill: 'none', stroke: color, 'stroke-width': 6, 'stroke-linecap': 'round', 'vector-effect': 'non-scaling-stroke' }, gFx);
    const len = p.getTotalLength(); p.style.strokeDasharray = len; p.animate([{ strokeDashoffset: len }, { strokeDashoffset: 0 }], { duration: 600 * k, fill: 'forwards' });
    await sleep(600 * k);
    const c = el('circle', { cx: R[dst].x, cy: R[dst].y, r: 10 * u, fill: 'none', stroke: color, 'stroke-width': 5 * u }, gFx);
    c.animate([{ r: 10 * u, opacity: 1 }, { r: 40 * u, opacity: 0 }], { duration: 400 * k }); await sleep(380 * k); p.remove(); c.remove();
  }

  // ══════════ UI ══════════
  function toast(msg, cls = '') { if (AUTO) return; const t = document.createElement('div'); t.className = 'toast ' + cls; t.innerHTML = msg; $('toasts').appendChild(t); setTimeout(() => t.remove(), 3000); while ($('toasts').children.length > 3) $('toasts').firstChild.remove(); }
  function yn(html) {
    if (AUTO) return Promise.resolve(true);
    return new Promise((res) => {
      $('ynBox').innerHTML = `<div class="ynq">${html}</div><div class="ynb"><button class="mb go" id="yY">예 (Y)</button><button class="mb" id="yN">아니오 (N)</button></div>`;
      $('ynM').classList.add('show');
      $('yY').onclick = () => { $('ynM').classList.remove('show'); res(true); };
      $('yN').onclick = () => { $('ynM').classList.remove('show'); res(false); };
    });
  }
  // generic window (numbered rows)
  function win(title, body, onClose) {
    $('winBox').innerHTML = `<div class="wh">${title}<button class="wx" id="wX">✕</button></div><div class="wb">${body}</div>`;
    $('winM').classList.add('show');
    $('wX').onclick = () => { closeWin(); if (onClose) onClose(); };
  }
  const closeWin = () => $('winM').classList.remove('show');
  const kingOf = (f, y) => { const k = (D.KINGS[f] || []).filter((k) => y >= k[0] && y <= k[1]); return k.length ? k[k.length - 1][2] : ''; };

  function renderTop() {
    $('dateT').innerHTML = `${year()}년 ${month()}월 <span>${SEASON[month()]}</span>`;
    const ru = ruler(S.P);
    $('rulerT').innerHTML = `<span style="color:${FAC[S.P].color}">${fname(S.P)}</span> ${ru ? ru.name : kingOf(S.P, year())} · 목표 <b>${D.SIDES[S.P].goal}</b>`;
    const idle = myGens().filter((g) => !gstat(g).acted).length;
    $('turnT').innerHTML = `대기 장수 <b>${idle}</b>`;
    renderAdvisor();
  }
  const myGens = () => Object.values(GEN).filter((g) => gstat(g).st === 'ok' && gstat(g).f === S.P);
  const bar = (v, max, col) => `<span class="sb"><i style="width:${clamp(v / max * 100, 0, 100)}%;background:${col}"></i></span>`;
  function renderPanel() {
    const box = $('pInfo'), pid = S.sel;
    if (!pid) { box.innerHTML = '<div class="prompt">성 번호를 눌러 고르세요.</div>'; renderPrompt(); return; }
    const p = S.prov[pid], r = R[pid], o = p.o, mine = o === S.P, gs = gensIn(pid), ld = leader(pid);
    const hid = !mine && !NB[pid].some((n) => own(n.id) === S.P); // far enemy: rough numbers
    const v = (n) => (hid ? '?' : n);
    box.innerHTML = `<div class="cityban ${S.banOff ? 'off' : ''}" data-season="${month()}" style="--city:url('${cityArt(pid)}')"><div class="cbimg"></div>
        <div class="ph"><img class="pp" src="${pimg(ld)}"><div class="pt"><div class="pn"><span class="no">${r.no}</span>${r.n} <span class="flag" style="background:${FAC[o].color}"></span><small style="color:${FAC[o].color}">${fname(o)}</small></div>
        <div class="pr"><span class="cc">태수</span> ${ld.name}${CAPS.has(pid) ? ' · <span class="cy">도읍</span>' : ''} · 성곽 ${p.f}단</div></div></div>
        <button class="banT" id="banT" aria-label="그림 접기">${S.banOff ? '▼ 그림' : '▲'}</button></div>
      <div class="st">
        <div><span class="cc">병사</span><b>${v(provSol(pid))}</b>${bar(provSol(pid), 40000, '#55FFFF')}</div>
        <div><span class="cc">금</span><b>${v(p.gold)}</b>${bar(p.gold, 2000, '#FFFF55')}</div>
        <div><span class="cc">군량</span><b>${v(p.rice)}</b>${bar(p.rice, 12000, '#55FF55')}</div>
        <div><span class="cc">훈련</span><b>${v(p.tr)}</b>${bar(p.tr, 100, '#FF55FF')}</div>
        <div><span class="cc">민심</span><b>${v(p.loy)}</b>${bar(p.loy, 100, '#FF5555')}</div>
        <div><span class="cc">개간</span><b>${v(p.dev)}</b>${bar(p.dev, 100, '#AA5500')}</div>
      </div>
      <table class="gt"><thead><tr><th>장수명</th><th>무력</th><th>지력</th><th>매력</th><th>충성</th><th>병사</th></tr></thead><tbody>
      ${gs.length ? gs.map((g) => { const s = gstat(g); const done = mine && s.acted; return `<tr class="${mine ? 'my' : ''} ${done ? 'done' : ''}" data-g="${g.id}"><td><img src="${pimg(g)}">${g.name}${s.long ? `<small class="cg">${s.long.k}${s.long.left}</small>` : ''}</td><td>${g.war}</td><td>${g.int}</td><td>${g.cha}</td><td class="${s.loyal < 50 ? 'cr' : ''}">${mine ? s.loyal : '-'}</td><td>${v(s.sol)}</td></tr>`; }).join('') : `<tr><td colspan="6" class="none">장수 없음 · 수비병 ${v(p.sol)}</td></tr>`}
      </tbody></table>`;
    $('banT').onclick = () => { S.banOff = !S.banOff; try { localStorage.setItem('samguk_banOff', S.banOff ? '1' : ''); } catch (e) { /* ignore */ } renderPanel(); };
    box.querySelectorAll('tr[data-g]').forEach((tr) => (tr.onclick = () => { const g = GEN[tr.dataset.g]; if (!mine) return toast(`${g.name} · ${fname(o)}의 장수`); if (gstat(g).acted) return toast(`${g.name}님은 이번 달 명령을 마쳤습니다`); openCmd(g); }));
    renderPrompt();
  }
  function renderPrompt() {
    const pid = S.sel, idle = myGens().filter((g) => !gstat(g).acted);
    let txt;
    if (!pid) txt = '성을 고르세요.';
    else if (own(pid) === S.P) { const ld = gensIn(pid).find((g) => !gstat(g).acted); txt = ld ? `<span class="cy">${ld.name}</span>님, <span class="cg">${R[pid].no}.${R[pid].n}</span>에 내릴 명령은? <small>(장수를 누르세요)</small>` : `${R[pid].n}의 장수는 모두 명령을 마쳤습니다.`; }
    else { const srcs = NB[pid].filter((n) => own(n.id) === S.P && gensIn(n.id).some((g) => !gstat(g).acted)).map((n) => n.id); txt = srcs.length ? `<span class="cr">${R[pid].n}</span> 공격은 이웃 성 장수의 <b>2.전쟁</b>으로.` : `${R[pid].n} · ${fname(own(pid))} 땅`; }
    $('prompt').innerHTML = txt;
    const atkSrc = pid && own(pid) !== S.P ? NB[pid].find((n) => own(n.id) === S.P && hostile(S.P, own(pid)) && gensIn(n.id).some((g) => !gstat(g).acted)) : null;
    $('pBtns').innerHTML = `${atkSrc ? `<button class="mb war" id="pWar">${R[atkSrc.id].n}에서 전쟁</button>` : ''}<button class="mb ${idle.length ? '' : 'go pulse'}" id="pNext">다음 달 ▸</button><button class="mb" id="pYear">1년 넘기기</button>`;
    if (atkSrc) $('pWar').onclick = () => warFlow(atkSrc.id, pid);
    $('pNext').onclick = () => endMonth();
    $('pYear').onclick = async () => { if (await yn(`남은 달은 모든 장수가 <span class="cy">휴식</span>합니다.<br>${year()}년을 넘기겠습니까(Y/N)?`)) skipYear(); };
  }
  function render() { renderTop(); drawMap(); renderPanel(); }
  function selectProv(pid, fly) { S.sel = pid; S.pick = null; render(); if (fly) flyVB(vbFor([pid, ...NB[pid].filter((n) => !n.sea).map((n) => n.id)]), 350); }

  // ── advisor (참모) ──
  function advice() {
    if (S.busy || S.over) return null;
    const P = S.P, idle = myGens().filter((g) => !gstat(g).acted);
    for (const pl of S.pending) if (own(pl.to) === P) { const gi = gensIn(pl.to).find((g) => !gstat(g).acted); if (gi && S.prov[pl.to].gold >= 100) return { txt: `${R[pl.to].n}에 ${pl.label}이 옵니다. 군사를 모으시지요`, btn: '3.징병', fn: () => { selectProv(pl.to); cmdRecruit(gi); } }; }
    for (const g of idle) { const best = bestTarget(gstat(g).loc); if (best && best.p >= 0.65) return { txt: `${R[best.dst].n} 공격 기회 · 승률 ${R0(best.p * 100)}%`, btn: '2.전쟁', fn: () => { selectProv(gstat(g).loc); warFlow(gstat(g).loc, best.dst); } }; }
    if (idle.length) { const g = idle[0]; return { txt: `${g.name} 등 ${idle.length}명이 명령을 기다립니다`, btn: '명령', fn: () => { selectProv(gstat(g).loc, true); openCmd(g); } }; }
    return { txt: '이번 달 명령을 모두 내렸습니다', btn: '다음 달', fn: () => endMonth() };
  }
  function renderAdvisor() {
    const a = $('adv'), ad = S && !S.over ? advice() : null;
    if (!ad) { a.classList.add('off'); return; }
    a.classList.remove('off');
    const g = myGens().sort((x, y) => y.int - x.int)[0];
    a.innerHTML = `<img src="${g ? pimg(g) : pimg(genericGen(S.P))}"><span class="t"><b>${g ? g.name : '참모'}</b> ${ad.txt}</span><button id="advB">${ad.btn}</button>`;
    $('advB').onclick = (e) => { e.stopPropagation(); ad.fn(); };
  }

  // ══════════ COMMANDS (per general, once a month) ══════════
  // original command icons (16×16 pixel-style SVG)
  const ic = (body) => `<svg viewBox="0 0 16 16" width="30" height="30" shape-rendering="crispEdges">${body}</svg>`;
  const ICON = {
    이동: ic('<path d="M2 7h8V4l5 4-5 4V9H2z" fill="#FFE08A" stroke="#3a1a00" stroke-width=".8"/>'),
    전쟁: ic('<path d="M2 2l9 9M14 2L5 11" stroke="#E8E8F0" stroke-width="1.8"/><path d="M10 12l2 2M6 12l-2 2" stroke="#C08020" stroke-width="2"/><path d="M1 1h2v2H1zM13 1h2v2h-2z" fill="#FFE08A"/>'),
    징병: ic('<path d="M3 9a5 5 0 0110 0v2H3z" fill="#C0C0C8" stroke="#3a1a00" stroke-width=".8"/><path d="M7 1h2v4H7z" fill="#E03030"/><path d="M2 11h12v2H2z" fill="#8a5a20"/>'),
    훈련: ic('<circle cx="8" cy="8" r="6.5" fill="#F4E6C0" stroke="#3a1a00" stroke-width=".8"/><circle cx="8" cy="8" r="4" fill="#D03030"/><circle cx="8" cy="8" r="1.6" fill="#F4E6C0"/><path d="M8 8l6-6" stroke="#5a3010" stroke-width="1"/>'),
    개간: ic('<path d="M1 12h14v3H1z" fill="#8a5a20"/><path d="M2 12l3-3h10" stroke="#4fae3a" stroke-width="1.4" fill="none"/><path d="M4 3l6 6" stroke="#C08A40" stroke-width="1.6"/><path d="M9 8l3 0 0 3z" fill="#C0C0C8"/>'),
    선정: ic('<path d="M2 8h12l-2 6H4z" fill="#C08040" stroke="#3a1a00" stroke-width=".8"/><path d="M3 8c1-4 9-4 10 0" fill="#FFFFFF" stroke="#bbb" stroke-width=".6"/>'),
    상인: ic('<circle cx="8" cy="8" r="6.5" fill="#E8B830" stroke="#6a4000" stroke-width=".9"/><path d="M6.5 6.5h3v3h-3z" fill="#5a3000"/>'),
    수색: ic('<circle cx="6.5" cy="6.5" r="4.5" fill="#9fd8ff" stroke="#E8E8F0" stroke-width="1.4"/><path d="M10 10l4.5 4.5" stroke="#8a5a20" stroke-width="2.2"/>'),
    포상: ic('<path d="M2 7h12v7H2z" fill="#D03030" stroke="#3a1a00" stroke-width=".8"/><path d="M7 7h2v7H7zM2 5h12v2H2z" fill="#FFD84A"/><path d="M5 3c1-1 3 1 3 2-2 0-3-1-3-2zM11 3c-1-1-3 1-3 2 2 0 3-1 3-2z" fill="#FFD84A"/>'),
    외교: ic('<path d="M3 2h9v12H3z" fill="#F4E6C0" stroke="#5a3010" stroke-width=".8"/><path d="M2 1h11v2H2zM2 13h11v2H2z" fill="#8a5a20"/><path d="M5 5h5M5 7h5M5 9h4" stroke="#3a3a3a" stroke-width=".8"/><circle cx="10" cy="11" r="1.3" fill="#D03030"/>'),
    휴식: ic('<circle cx="7" cy="8" r="6" fill="#FFE08A" stroke="#6a4000" stroke-width=".8"/><circle cx="10" cy="6" r="5" fill="#5a2e12"/><path d="M12 11h1v1h-1zM14 13h1v1h-1z" fill="#FFFFFF"/>'),
  };
  const CMDS = [['1', '이동'], ['2', '전쟁'], ['3', '징병'], ['4', '훈련'], ['5', '개간'], ['6', '선정'], ['7', '상인'], ['8', '수색'], ['9', '포상'], ['10', '외교'], ['0', '휴식']];
  function openCmd(g) {
    const s = gstat(g), pid = s.loc, p = S.prov[pid];
    win(`<img src="${pimg(g)}"><span><span class="cy">${g.name}</span>님, 명령은? <small>${R[pid].no}.${R[pid].n} · 금 ${p.gold} · 쌀 ${p.rice}</small></span>`,
      `<div class="cmdg tiles">${CMDS.map(([n, t]) => `<button class="tile" data-c="${t}"><i>${n}</i>${ICON[t] || ''}<span>${t}</span></button>`).join('')}</div>`);
    $('winBox').querySelectorAll('[data-c]').forEach((b) => (b.onclick = () => runCmd(g, b.dataset.c)));
  }
  function done(g, msg, cls) { gstat(g).acted = true; closeWin(); if (msg) toast(msg, cls); render(); }
  function runCmd(g, c) {
    const s = gstat(g), pid = s.loc, p = S.prov[pid];
    if (c === '휴식') return done(g, `${g.name} 휴식`);
    if (c === '이동') {
      const ts = NB[pid].filter((n) => own(n.id) === S.P);
      if (!ts.length) return toast('이어진 우리 성이 없습니다');
      win(`1.이동 · ${g.name}`, `<div class="rows">${ts.map((n) => `<button class="mb row" data-t="${n.id}"><span class="no">${R[n.id].no}</span>${R[n.id].n}${n.sea ? ' <small>(바닷길)</small>' : ''}<small>병 ${provSol(n.id)}</small></button>`).join('')}</div>`, () => openCmd(g));
      S.pick = { kind: 'move', ids: ts.map((n) => n.id) }; drawMap();
      return $('winBox').querySelectorAll('[data-t]').forEach((b) => (b.onclick = async () => { const t = b.dataset.t; closeWin(); if (await yn(`<span class="cy">${g.name}</span>님을 병사 ${s.sol}명과 함께 <span class="cg">${R[t].n}</span>(으)로 보내겠습니까(Y/N)?`)) { s.loc = t; S.pick = null; done(g, `${g.name} → ${R[t].n} 이동`); } else { S.pick = null; render(); } }));
    }
    if (c === '전쟁') { closeWin(); return warFlow(pid, null, g); }
    if (c === '징병') return cmdRecruit(g);
    if (c === '훈련' || c === '개간') {
      const cost = c === '개간' ? 50 : 0;
      win(`${c === '훈련' ? '4.훈련' : '5.개간'} · ${g.name}`, `<div class="rows"><button class="mb row" data-n="1">이번 달만<small>${c === '훈련' ? `훈련 +${trainGain(g)}` : `개간 +${devGain(g)} · 금 ${cost}`}</small></button><button class="mb row" data-n="3">3개월 계속 (장기 명령)<small>탭 없이 자동으로 이어감</small></button></div>`, () => openCmd(g));
      return $('winBox').querySelectorAll('[data-n]').forEach((b) => (b.onclick = () => { if (p.gold < cost) return toast('금이 모자랍니다', 'lose'); doInternal(g, c); if (b.dataset.n === '3') s.long = { k: c, left: 2 }; done(g, `${g.name} ${c}${b.dataset.n === '3' ? ' (3개월)' : ''}`); }));
    }
    if (c === '선정') { if (p.rice < 300) return toast('쌀이 300 필요합니다', 'lose'); p.rice -= 300; const gain = 6 + R0(g.cha / 12); p.loy = clamp(p.loy + gain, 0, 100); return done(g, `선정: 쌀 300을 풀어 민심 +${gain}`, 'win'); }
    if (c === '상인') return cmdMarket(g);
    if (c === '수색') return cmdSearch(g);
    if (c === '포상') {
      const gs = gensIn(pid);
      win(`9.포상 · 금 100`, `<div class="rows">${gs.map((x) => `<button class="mb row" data-x="${x.id}"><img src="${pimg(x)}">${x.name}<small>충성 ${gstat(x).loyal}</small></button>`).join('')}</div>`, () => openCmd(g));
      return $('winBox').querySelectorAll('[data-x]').forEach((b) => (b.onclick = () => { if (p.gold < 100) return toast('금이 모자랍니다', 'lose'); p.gold -= 100; const x = GEN[b.dataset.x], up = 8 + R0(rng() * 8); gstat(x).loyal = clamp(gstat(x).loyal + up, 0, 100); done(g, `${x.name} 충성 +${up}`, 'win'); }));
    }
    if (c === '외교') return cmdDiplo(g);
  }
  const trainGain = (g) => 8 + R0(g.lead / 8), devGain = (g) => 4 + R0(g.int / 20);
  function doInternal(g, c) {
    const p = S.prov[gstat(g).loc];
    if (c === '훈련') p.tr = clamp(p.tr + trainGain(g), 0, 100);
    else { if (p.gold < 50) return false; p.gold -= 50; p.dev = clamp(p.dev + devGain(g), 0, 100); }
    return true;
  }
  function cmdRecruit(g) {
    const s = gstat(g), p = S.prov[s.loc], room = gcap(g) - s.sol;
    const opts = [1000, 2000, 3000].map((n) => ({ n, gold: n / 10, rice: n * 0.3, ok: p.gold >= n / 10 && p.rice >= n * 0.3 && room >= n }));
    win(`3.징병 · ${g.name} <small>지휘 한도 ${gcap(g)}</small>`, `<div class="rows">${opts.map((o) => `<button class="mb row" data-n="${o.n}" ${o.ok ? '' : 'disabled'}>병사 ${o.n}<small>금 ${o.gold} · 쌀 ${o.rice} · 민심 -${o.n / 1000 * 3}</small></button>`).join('')}</div>
      <div class="hint">병 10명당 금 1 · 쌀 3. 지금 금 ${p.gold} · 쌀 ${p.rice} · 남은 한도 ${room}</div>`, () => openCmd(g));
    $('winBox').querySelectorAll('[data-n]').forEach((b) => (b.onclick = () => { const n = +b.dataset.n; recruit(g, n); done(g, `${g.name} 병사 +${n}`, 'win'); }));
  }
  function recruit(g, n) { const s = gstat(g), p = S.prov[s.loc]; p.gold -= n / 10; p.rice -= n * 0.3; p.loy = clamp(p.loy - n / 1000 * 3, 0, 100); p.tr = R0((p.tr * provSol(s.loc) + 30 * n) / (provSol(s.loc) + n)); s.sol += n; }
  const price = () => clamp({ 1: 14, 4: 12, 7: 7, 10: 9 }[month()] + R0((rng() - 0.5) * 4), 5, 18);
  function cmdMarket(g) {
    const s = gstat(g), p = S.prov[s.loc]; if (S.priceM !== S.ci * 4 + S.mi) { S.price = price(); S.priceM = S.ci * 4 + S.mi; }
    const pr = S.price, buy = 10 * pr, sell = R0(10 * pr * 0.8);
    win(`7.상인 · 쌀 시세 <span class="cy">100석 = 금 ${pr}</span>`, `<div class="hint">${month() === 7 ? '가을 수확철이라 쌀이 쌉니다.' : month() === 1 ? '봄 보릿고개라 쌀이 비쌉니다.' : '시세는 달마다 바뀝니다.'} 금 ${p.gold} · 쌀 ${p.rice}</div>
      <div class="rows"><button class="mb row" data-m="buy" ${p.gold >= buy ? '' : 'disabled'}>쌀 1000 사기<small>금 -${buy}</small></button><button class="mb row" data-m="sell" ${p.rice >= 1000 ? '' : 'disabled'}>쌀 1000 팔기<small>금 +${sell}</small></button></div>`, () => openCmd(g));
    $('winBox').querySelectorAll('[data-m]').forEach((b) => (b.onclick = () => { if (b.dataset.m === 'buy') { p.gold -= buy; p.rice += 1000; done(g, `쌀 1000을 금 ${buy}에 샀다`); } else { p.rice -= 1000; p.gold += sell; done(g, `쌀 1000을 금 ${sell}에 팔았다`); } }));
  }
  async function cmdSearch(g) {
    const s = gstat(g), pid = s.loc, p = S.prov[pid];
    gstat(g).acted = true; closeWin();
    const cand = Object.values(GEN).filter((x) => gstat(x).st === 'ronin' && gstat(x).loc === pid);
    const found = cand.length && rng() < 0.35 + g.int / 180 ? cand[0] : null;
    if (!found) { const r2 = rng(); if (r2 < 0.3) { const n = 50 + R0(rng() * 100); p.gold += n; toast(`수색: 인재는 없고 금 ${n}을 찾았다`); } else toast(`${g.name}의 수색: 숨은 인재를 찾지 못했다${cand.length ? ' (소문은 있다)' : ''}`); render(); return; }
    const ok = await yn(`<img class="ynp" src="${pimg(found)}"><span class="cy">${found.name}</span> <small class="cg">재야</small> 무${found.war} 지${found.int} 매${found.cha}<br>${R[pid].n}에서 재야 장수를 찾았습니다. 등용하겠습니까(Y/N)?`);
    if (!ok) { toast(`${found.name}을(를) 그냥 두었다`); render(); return; }
    if (rng() < 0.4 + g.cha / 180 + (found.f === S.P ? 0.25 : 0)) { const fs = gstat(found); fs.st = 'ok'; fs.f = S.P; fs.loc = pid; fs.sol = 1000; fs.loyal = 60 + R0(rng() * 20); fs.acted = true; toast(`${found.name} 등용 성공!`, 'win'); note(`${found.name} 등용`, 'win', pid); }
    else toast(`${found.name}: "아직 때가 아니오." 등용 실패`, 'lose');
    render();
  }
  function cmdDiplo(g) {
    const p = S.prov[gstat(g).loc];
    const fs = ['goguryeo', 'silla', 'baekje', 'china'].filter((f) => f !== S.P && provsOf(f).length);
    win('10.외교', `<div class="rows">${fs.map((f) => `<div class="drow"><b style="color:${FAC[f].color}">${fname(f)}</b><small>우호 ${S.rel[f]}${isAlly(S.P, f) ? ' · <span class="cg">동맹 중</span>' : ''}</small><button class="mb sm" data-f="${f}" data-a="gift" ${p.gold >= 200 ? '' : 'disabled'}>선물 금200</button><button class="mb sm go" data-f="${f}" data-a="ally" ${isAlly(S.P, f) ? 'disabled' : ''}>동맹</button></div>`).join('')}</div>`, () => openCmd(g));
    $('winBox').querySelectorAll('[data-a]').forEach((b) => (b.onclick = () => {
      const f = b.dataset.f;
      if (b.dataset.a === 'gift') { p.gold -= 200; S.rel[f] = clamp(S.rel[f] + 12 + R0(g.cha / 10), 0, 100); return done(g, `${fname(f)}에 선물 · 우호 ${S.rel[f]}`); }
      const ok = rng() < S.rel[f] / 120 + g.cha / 300 - 0.15;
      if (ok) { S.ally[[S.P, f].sort().join('-')] = S.ci * 4 + S.mi + 12; done(g, `${fname(f)}와 동맹! (3년)`, 'win'); } else { S.rel[f] = clamp(S.rel[f] - 5, 0, 100); done(g, `${fname(f)}가 동맹을 거절했다`, 'lose'); }
    }));
  }

  // ══════════ WAR ══════════
  function bestTarget(src) {
    if (!src || own(src) !== S.P) return null;
    const gs = gensIn(src).filter((g) => !gstat(g).acted).slice(0, 5); if (!gs.length) return null;
    let best = null;
    for (const n of NB[src]) { const o = own(n.id); if (o === S.P || !hostile(S.P, o)) continue; const units = gs.map((g, i) => ({ gen: g, sol: gstat(g).sol, chief: i === 0 })); const p = odds(attStrength(units, src, n.id), defStrength(n.id)); if (!best || p > best.p) best = { dst: n.id, p }; }
    return best;
  }
  async function warFlow(src, dst, firstGen) {
    const avail = gensIn(src).filter((g) => !gstat(g).acted && gstat(g).sol >= 100);
    if (!avail.length) return toast('병사를 거느린 대기 장수가 없습니다 · 먼저 3.징병', 'lose');
    if (firstGen && gstat(firstGen).sol < 100) firstGen = avail[0];
    if (!dst) {
      const ts = NB[src].filter((n) => own(n.id) !== S.P);
      if (!ts.length) return toast('가도로 이어진 적 성이 없습니다');
      S.sel = src; S.pick = { kind: 'war', ids: ts.map((n) => n.id) }; render();
      win(`2.전쟁 · 어디를 칠까?`, `<div class="rows">${ts.map((n) => { const o = own(n.id), units = avail.slice(0, 5).map((g, i) => ({ gen: g, sol: gstat(g).sol, chief: i === 0 })); const p = odds(attStrength(units, src, n.id), defStrength(n.id)); return `<button class="mb row" data-t="${n.id}"><span class="no">${R[n.id].no}</span>${R[n.id].n} <span style="color:${FAC[o].color}">${fname(o)}</span>${n.sea ? ' <small>(바닷길)</small>' : ''}${!hostile(S.P, o) ? ' <small class="cr">동맹/불가침 파기</small>' : ''}<small>병 ${provSol(n.id)} · 승률 약 ${R0(p * 100)}%</small></button>`; }).join('')}</div>`, () => { S.pick = null; render(); });
      return $('winBox').querySelectorAll('[data-t]').forEach((b) => (b.onclick = () => { closeWin(); warFlow(src, b.dataset.t, firstGen); }));
    }
    // choose generals (up to 5)
    const chosen = new Set([firstGen ? firstGen.id : avail[0].id]);
    const draw = () => {
      win(`출진 장수 선택 (최대 5명) → <span class="cr">${R[dst].n}</span>`, `<div class="rows">${avail.map((g) => `<button class="mb row ${chosen.has(g.id) ? 'on' : ''}" data-g="${g.id}"><img src="${pimg(g)}">${chosen.has(g.id) ? '☑' : '☐'} ${g.name}<small>무${g.war} · 병 ${gstat(g).sol}</small></button>`).join('')}</div><div class="rows"><button class="mb go row" id="wNext">다음 · ${chosen.size}명</button></div>`, () => { S.pick = null; render(); });
      $('winBox').querySelectorAll('[data-g]').forEach((b) => (b.onclick = () => { const id = b.dataset.g; if (chosen.has(id)) { if (chosen.size > 1) chosen.delete(id); } else if (chosen.size < 5) chosen.add(id); draw(); }));
      $('wNext').onclick = () => pickChief();
    };
    const pickChief = async () => {
      const gs = [...chosen].map((id) => GEN[id]).sort((a, b) => b.lead - a.lead);
      let chief = gs[0];
      closeWin();
      if (gs.length > 1 && !(await yn(`<img class="ynp" src="${pimg(chief)}"><span class="cy">${chief.name}</span>님을 총대장으로 하겠습니까(Y/N)?`))) {
        win('총대장 선택', `<div class="rows">${gs.map((g) => `<button class="mb row" data-g="${g.id}"><img src="${pimg(g)}">${g.name}<small>통솔이 높을수록 강함</small></button>`).join('')}</div>`);
        chief = await new Promise((r) => $('winBox').querySelectorAll('[data-g]').forEach((b) => (b.onclick = () => { closeWin(); r(GEN[b.dataset.g]); })));
      }
      const sol = gs.reduce((a, g) => a + gstat(g).sol, 0), perDay = Math.max(1, R0(sol / 1000 * 12)), p = S.prov[src];
      win(`군량은 얼마나? <small>하루 ${perDay}석 소모 · 보유 ${p.rice}</small>`, `<div class="rows">${[10, 20, 30].map((d) => `<button class="mb row" data-d="${d}" ${p.rice >= perDay * d ? '' : 'disabled'}>${d}일분<small>쌀 ${perDay * d}</small></button>`).join('')}</div><div class="hint">군량이 떨어지면 즉시 퇴각합니다.</div>`, () => { S.pick = null; render(); });
      $('winBox').querySelectorAll('[data-d]').forEach((b) => (b.onclick = async () => {
        closeWin(); const rice = perDay * +b.dataset.d;
        const units = gs.map((g) => ({ gen: g, sol: gstat(g).sol, chief: g === chief }));
        const pr = odds(attStrength(units, src, dst), defStrength(dst));
        if (!(await yn(`<span class="cy">${chief.name}</span> 외 ${gs.length - 1}명, 병사 ${sol}명이 <span class="cr">${R[dst].n}</span>(으)로 출진합니다.<br>예상 승률 <span class="cy">${R0(pr * 100)}%</span> · 출진하겠습니까(Y/N)?`))) { S.pick = null; render(); return; }
        const manual = await new Promise((r) => { win('지휘 방식', `<div class="rows"><button class="mb go row" id="wMan">직접 지휘<small>헥스 전투 · 화계 · 일기토</small></button><button class="mb row" id="wAuto">자동 전투<small>승률 ${R0(pr * 100)}%로 즉시 결판</small></button></div>`); $('wMan').onclick = () => { closeWin(); r(true); }; $('wAuto').onclick = () => { closeWin(); r(false); }; });
        S.pick = null; p.rice -= rice;
        for (const g of gs) gstat(g).acted = true;
        const o = own(dst); if (!hostile(S.P, o)) { delete S.ally[[S.P, o].sort().join('-')]; if (o === 'china') S.warChina = true; toast(`${fname(o)}와의 약속을 깨고 전쟁!`, 'lose'); S.rel[o] = 0; }
        S.busy = true; render();
        await animArrow(src, dst, FAC[S.P].color);
        await war(src, dst, units, rice, manual);
        S.busy = false; render(); checkEnd();
      }));
    };
    draw();
  }

  function defUnits(pid) {
    const gs = gensIn(pid).filter((g) => gstat(g).sol >= 200).sort((a, b) => gstat(b).sol - gstat(a).sol).slice(0, 4), p = S.prov[pid], units = gs.map((g) => ({ gen: g, sol: gstat(g).sol }));
    const gar = p.sol, n = gar > 0 ? clamp(Math.ceil(gar / 6000), 1, 3) : 0;
    for (let i = 0; i < n; i++) units.push({ gen: { ...genericGen(own(pid), pid), name: `${fname(own(pid))} 수비대${n > 1 ? i + 1 : ''}` }, sol: R0(gar / n), gar: true });
    if (!units.length) units.push({ gen: genericGen(own(pid), pid), sol: 100, gar: true });
    units.sort((a, b) => b.sol - a.sol);
    (units.find((u) => !u.gen.generic && u.sol >= 1000) || units[0]).chief = true;
    return units;
  }
  function autoResult(src, dst, att, def, pOverride) {
    const A2 = attStrength(att, src, dst), Dd = defStrength(dst), p = pOverride ?? odds(A2, Dd), win = rng() < p;
    const W2 = win ? A2 : Dd, L = win ? Dd : A2, frac = Math.sqrt(Math.max(W2 * W2 - L * L, (0.3 * W2) ** 2)) / W2;
    const units = [];
    for (const u of att) units.push({ side: 'att', genId: u.gen.generic ? null : u.gen.id, sol: R0(u.sol * (win ? frac : 0.25)), fate: win ? 'ok' : (!u.gen.generic && rng() < 0.2 ? 'captured' : 'routed') });
    for (const u of def) units.push({ side: 'def', genId: u.gen.generic ? null : u.gen.id, gar: !!u.gar, sol: R0(u.sol * (win ? 0.2 : frac)), fate: win ? (!u.gen.generic && rng() < 0.35 ? 'captured' : 'routed') : 'ok' });
    return { win, units, riceLeft: 0, mode: 'auto', p };
  }
  // one entry point for every battle
  async function war(src, dst, att, rice, manual, label) {
    const af = own(src), df = own(dst), def = defUnits(dst);
    const p0 = odds(attStrength(att, src, dst), defStrength(dst));
    let res;
    if (manual && !AUTO) {
      const C = (f) => fcol(f);
      res = await window.Battle.open({ rng, cityArt: cityArt(dst), pside: af === S.P ? 'att' : 'def', place: R[dst].n, no: R[dst].no, year: year(), month: month(), fort: S.prov[dst].f, sea: isSea(src, dst), p: p0,
        att: { name: fname(af), colors: C(af), tr: S.prov[src].tr, rice, units: att.map((u) => ({ gen: u.gen, sol: u.sol, chief: u.chief })) },
        def: { name: fname(df), colors: C(df), tr: S.prov[dst].tr, rice: Math.max(S.prov[dst].rice, 4000), units: def.map((u) => ({ gen: u.gen, sol: u.sol, chief: u.chief })) } });
      if (res.mode === 'auto') res = autoResult(src, dst, att, def, p0);
      else res.units.forEach((x, i) => { if (x.side === 'def') { const du = def[i - att.length]; if (du) x.gar = !!du.gar; } });
    } else res = autoResult(src, dst, att, def, p0);
    await applyWar(src, dst, att, res, rice, label);
    return res;
  }
  async function applyWar(src, dst, att, res, rice, label) {
    const af = own(src), df = own(dst), ps = S.prov[src], pd = S.prov[dst];
    const captured = [];
    const au = res.units.filter((x) => x.side === 'att'), du = res.units.filter((x) => x.side === 'def');
    // attackers
    au.forEach((x, i) => { const g = att[i].gen; if (g.generic) return; const s = gstat(g); s.sol = x.sol; if (x.fate === 'captured') captured.push({ g, by: df, at: dst }); });
    if (res.win) {
      const loot = { gold: R0(pd.gold * 0.5), rice: R0(pd.rice * 0.5) };
      // defenders flee / captured
      for (const x of du) { if (!x.genId) continue; const g = GEN[x.genId], s = gstat(g); if (x.fate === 'captured') { captured.push({ g, by: af, at: dst }); continue; } const fl = NB[dst].find((n) => own(n.id) === df && !n.sea); if (fl) { s.loc = fl.id; s.sol = x.sol; } else if (rng() < 0.5) { captured.push({ g, by: af, at: dst }); } else { s.st = 'ronin'; s.loc = dst; s.sol = 0; } }
      pd.o = af; pd.sol = 0; pd.f = Math.max(0, pd.f - 1); pd.loy = clamp(pd.loy - 20, 0, 100); pd.gold = loot.gold; pd.rice = loot.rice + R0(res.riceLeft || 0);
      au.forEach((x, i) => { const g = att[i].gen; if (g.generic) { pd.sol += x.sol; return; } if (x.fate !== 'captured') gstat(g).loc = dst; });
      if (af === S.P) { S.won++; } if (df === S.P) S.lost++;
    } else {
      pd.sol = du.filter((x) => x.gar).reduce((a, x) => a + x.sol, 0);
      for (const x of du) if (x.genId) { gstat(GEN[x.genId]).sol = x.sol; if (x.fate === 'captured') captured.push({ g: GEN[x.genId], by: af, at: dst }); }
      ps.rice += R0(res.riceLeft || 0);
      au.forEach((x, i) => { if (att[i].gen.generic) ps.sol += x.sol; });
      if (af === S.P) S.lost++; if (df === S.P) S.won++;
    }
    // report
    const who = label || fname(af);
    if (df === S.P) { note(res.win ? `${R[dst].n} 함락 · ${who}` : `${R[dst].n} 방어 성공 · ${who} 격퇴`, res.win ? 'lose' : 'win', dst); toast(res.win ? `${who}, ${R[dst].n} 함락!` : `${R[dst].n}에서 ${who}를 막아냈다`, res.win ? 'lose' : 'win'); }
    if (af === S.P) toast(res.win ? `승리! ${R[dst].n} 점령` : `패배… ${R[dst].n} 공략 실패`, res.win ? 'win' : 'lose');
    // captured generals
    for (const c of captured) await captive(c);
    drawMap();
  }
  async function captive({ g, by, at }) {
    const s = gstat(g);
    s.sol = 0;
    if (by !== S.P) {
      if (s.f === S.P) note(`${g.name} 사로잡힘`, 'lose', at);
      const r2 = rng();
      if (r2 < 0.25) { s.f = by; s.st = 'ok'; s.loc = provsOf(by).includes(at) ? at : spawnSpot(by); s.loyal = 55; }
      else if (r2 < 0.45) { s.st = 'dead'; s.loc = null; }
      else { const home = spawnSpot(s.f); if (home) s.loc = home; else { s.st = 'ronin'; s.loc = at; } }
      return;
    }
    if (AUTO) { if (rng() < 0.5) { s.f = S.P; s.loc = provsOf(S.P)[0]; s.loyal = 55; s.st = 'ok'; } else { s.st = 'dead'; } return; }
    const ld = ruler(S.P) || { cha: 60 };
    const pick = await new Promise((r) => {
      win(`포로 · <span class="cy">${g.name}</span>`, `<div class="cap"><img src="${pimg(g)}"><div><b>${g.name}</b> <small>${fname(g.f)} · 무${g.war} 지${g.int} 매${g.cha}</small><div class="hint">${g.name}을(를) 어떻게 하겠습니까?</div></div></div>
        <div class="rows"><button class="mb go row" data-k="hire">1.등용<small>성공률 약 ${R0(clamp(0.3 + ld.cha / 250, 0, 0.9) * 100)}%</small></button><button class="mb row" data-k="free">2.석방<small>상대 우호 +10</small></button><button class="mb row war" data-k="kill">3.참수<small>되돌릴 수 없음</small></button></div>`);
      $('wX').style.display = 'none';
      $('winBox').querySelectorAll('[data-k]').forEach((b) => (b.onclick = () => r(b.dataset.k)));
    });
    closeWin();
    if (pick === 'hire') { if (rng() < clamp(0.3 + ld.cha / 250, 0, 0.9)) { s.f = S.P; s.st = 'ok'; s.loc = provsOf(S.P).includes(at) ? at : FAC[S.P].cap; s.loyal = 50 + R0(rng() * 20); s.acted = true; toast(`${g.name} 등용!`, 'win'); note(`${g.name} 등용`, 'win', at); } else { const home = spawnSpot(s.f); if (home) s.loc = home; else s.st = 'ronin'; toast(`${g.name}: "두 임금을 섬기지 않겠소." 등용 실패, 돌려보냈다`, 'lose'); } }
    else if (pick === 'free') { const home = spawnSpot(s.f); if (home) s.loc = home; else { s.st = 'ronin'; s.loc = at; } S.rel[g.f] = clamp(S.rel[g.f] + 10, 0, 100); toast(`${g.name} 석방`); }
    else { s.st = 'dead'; s.loc = null; toast(`${g.name} 참수`, 'lose'); note(`${g.name} 참수`, '', at); }
  }
  function askDefend(src, dst, who, units) {
    if (AUTO || Q.has('nobattle')) return Promise.resolve(false);
    const p = odds(attStrength(units, src, dst), defStrength(dst)), keep = R0((1 - p) * 100);
    const ch = units.find((u) => u.chief).gen, ld = leader(dst);
    return new Promise((res) => {
      $('defBox').innerHTML = `<div class="wh">적의 침공 · <span class="cr">${who}</span></div>
        <div class="dv"><div><img src="${pimg(ch)}"><b>${R[src].n}</b><small>${ch.name} 외 · 병 ${units.reduce((a, u) => a + u.sol, 0)}</small></div><i>→</i><div><img src="${pimg(ld)}"><b>${R[dst].n}</b><small>${ld.name} · 병 ${provSol(dst)}</small></div></div>
        <div class="ynq"><span class="cy">${keep}%</span> 막아낼 확률. 직접 지휘하겠습니까(Y/N)?</div>
        <div class="ynb"><button class="mb go" id="dY">예 · 직접 지휘</button><button class="mb" id="dN">아니오 · 자동</button></div>`;
      $('defM').classList.add('show');
      $('dY').onclick = () => { $('defM').classList.remove('show'); res(true); };
      $('dN').onclick = () => { $('defM').classList.remove('show'); res(false); };
    });
  }

  // ══════════ AI ══════════
  function pickFrom(pl) { if (own(pl.from) === pl.fac) return pl.from; const c = REG.find((r) => own(r.id) === pl.fac && NB[r.id].some((n) => n.id === pl.to)); return c ? c.id : null; }
  async function runInvasion(pl) {
    let to = pl.to, from = pickFrom(pl);
    if (!from || !hostile(pl.fac, own(to))) { const alt = REG.filter((r) => own(r.id) === pl.fac).flatMap((r) => NB[r.id].filter((n) => hostile(pl.fac, own(n.id)) && (!pl.victim || own(n.id) === pl.victim)).map((n) => [r.id, n.id])); if (!alt.length) return; [from, to] = alt[0]; }
    S.prov[from].sol += pl.add;
    await aiAttack(from, to, pl.label, true, pl.add + R0(S.prov[from].sol * 0.2));
    if (pl.then && own(to) === pl.fac && hostile(pl.fac, own(pl.then))) await aiAttack(to, pl.then, pl.label, true);
  }
  async function aiAttack(src, dst, label, allIn, invAdd) {
    const af = own(src), df = own(dst), gs = gensIn(src).sort((a, b) => gstat(b).sol - gstat(a).sol).slice(0, 4), p = S.prov[src];
    const units = gs.filter((g) => gstat(g).sol >= 200).map((g, i) => ({ gen: g, sol: gstat(g).sol, chief: i === 0 }));
    const garTake = R0(allIn ? Math.min(p.sol, invAdd || p.sol * 0.3) : p.sol * 0.5); if (garTake > 0) { p.sol -= garTake; units.push({ gen: { ...genericGen(af), name: `${fname(af)} 부대` }, sol: garTake, gar: true }); }
    if (!units.length || units.reduce((a, u) => a + u.sol, 0) < 300) return;
    if (!units.some((u) => u.chief)) units[0].chief = true;
    const mine = df === S.P;
    if (SPEED && !S.skip && mine) { S.sel = null; render(); await flyVB(vbFor([src, dst], { minW: 620 }), 400 * S.spd); }
    if (mine || !S.skip) await animArrow(src, dst, FAC[af].color);
    const manual = mine ? await askDefend(src, dst, label || fname(af), units) : false;
    const rice = 30 * units.reduce((a, u) => a + u.sol, 0) / 1000 * 12;
    await war(src, dst, units, rice, manual, label);
    for (const g of gs) gstat(g).acted = true;
    if (!mine && !S.skip) toast(`${label || fname(af)} → ${R[dst].n}(${fname(df)})`);
    drawMap(); await sleep(S.skip ? 0 : (mine ? 450 : 150) * S.spd);
  }
  const AGGR = { silla: 0.35, baekje: 0.35, goguryeo: 0.3, china: 0.25 };
  async function aiFaction(f) {
    const ps = provsOf(f); if (!ps.length) return;
    for (const pid of ps) {
      const p = S.prov[pid], gs = gensIn(pid);
      const front = NB[pid].some((n) => !n.sea && hostile(f, own(n.id)));
      if (!gs.length) { if (front) p.sol += 300; continue; }
      for (const g of gs) {
        const s = gstat(g); if (s.acted) continue;
        if (p.gold >= 150 && p.rice >= 600 && s.sol < gcap(g) * 0.75) { const n = 2000; p.gold -= n / 10; p.rice -= n * 0.3; s.sol += n; }
        else if (p.tr < 75) p.tr = clamp(p.tr + trainGain(g), 0, 100);
        else if (p.gold >= 50) { p.gold -= 50; p.dev = clamp(p.dev + devGain(g), 0, 100); }
      }
    }
    // relocate generals toward the front
    for (const g of Object.values(GEN)) { const s = gstat(g); if (s.st !== 'ok' || s.f !== f || !s.loc || own(s.loc) !== f) continue; const front = NB[s.loc].some((n) => !n.sea && hostile(f, own(n.id))); if (!front && rng() < 0.5) { const nx = NB[s.loc].find((n) => !n.sea && own(n.id) === f && NB[n.id].some((m) => !m.sea && hostile(f, own(m.id)))); if (nx) s.loc = nx.id; } }
    if (rng() > AGGR[f]) return;
    let best = null;
    for (const pid of provsOf(f)) {
      const gs = gensIn(pid); if (!gs.length || (pid === FAC[f].cap && provSol(pid) < 15000)) continue;
      for (const n of NB[pid]) {
        if (n.sea || !hostile(f, own(n.id))) continue;
        const units = gs.slice(0, 5).map((g, i) => ({ gen: g, sol: gstat(g).sol, chief: i === 0 })); units.push({ gen: genericGen(f), sol: R0(S.prov[pid].sol * 0.5) });
        const p = odds(attStrength(units, pid, n.id), defStrength(n.id));
        const sc = p + (own(n.id) === S.P ? 0.05 : 0) + (CAPS.has(n.id) ? 0.05 : 0);
        if (p >= 0.62 && (!best || sc > best.sc)) best = { sc, src: pid, dst: n.id };
      }
    }
    if (best) await aiAttack(best.src, best.dst);
  }

  // ══════════ MONTH LOOP ══════════
  function upkeep() {
    for (const pid of Object.keys(S.prov)) {
      const p = S.prov[pid], sol = provSol(pid);
      p.rice -= R0(sol * 0.025);
      if (p.rice < 0) { p.rice = 0; p.sol = R0(p.sol * 0.9); for (const g of gensIn(pid)) gstat(g).sol = R0(gstat(g).sol * 0.9); if (p.o === S.P) note(`${R[pid].n} 군량 부족 · 병사 이탈`, 'lose', pid); }
    }
  }
  function taxes(m, mult = 1) {
    for (const pid of Object.keys(S.prov)) {
      const p = S.prov[pid];
      if (m === 1) p.gold += R0((60 + p.dev * 3) * p.loy / 100 * mult);
      if (m === 7) p.rice += R0((700 + p.dev * 30) * p.loy / 100 * mult);
    }
    if (m === 1 || m === 7) note(m === 1 ? '1월 · 세금(금)을 거두었다' : '7월 · 추수(군량)를 거두었다', 'note');
  }
  function disasters() {
    const m = month();
    if (rng() < 0.35) {
      const mine = provsOf(S.P), pid = rng() < 0.5 && mine.length ? mine[Math.floor(rng() * mine.length)] : REG[Math.floor(rng() * REG.length)].id, p = S.prov[pid];
      const kind = { 1: '역병', 4: '메뚜기', 7: '홍수', 10: rng() < 0.5 ? '메뚜기' : '역병' }[m];
      if (kind === '역병') { p.sol = R0(p.sol * 0.88); for (const g of gensIn(pid)) gstat(g).sol = R0(gstat(g).sol * 0.88); }
      if (kind === '메뚜기') p.rice = R0(p.rice * 0.7);
      if (kind === '홍수') { p.rice = R0(p.rice * 0.8); p.dev = clamp(p.dev - 8, 0, 100); }
      S.disaster = { kind, pid };
      note(`${kind} · ${R[pid].n} ${{ 역병: '병사 -12%', 메뚜기: '군량 -30%', 홍수: '군량 -20% · 개간 -8' }[kind]}`, p.o === S.P ? 'lose' : '', pid);
    }
    for (const pid of provsOf(S.P)) { const p = S.prov[pid]; if (p.loy < 25 && rng() < 0.35) { p.gold = R0(p.gold * 0.5); p.sol = R0(p.sol * 0.9); p.loy += 10; note(`민란! ${R[pid].n} · 금 절반 약탈`, 'lose', pid); } }
  }
  function loyaltyTick() {
    for (const g of myGens()) {
      const s = gstat(g); if (g.ruler) continue;
      if (month() === 1) s.loyal = clamp(s.loyal - 3, 0, 100);
      if (s.loyal < 45 && rng() < (45 - s.loyal) / 120) {
        const enemy = NB[s.loc].map((n) => own(n.id)).find((o) => o !== S.P);
        if (enemy && rng() < 0.6) { const to = NB[s.loc].find((n) => own(n.id) === enemy).id; s.f = enemy; s.loc = to; s.loyal = 70; note(`${g.name}이(가) ${fname(enemy)}로 넘어갔다! (충성 낮음)`, 'lose', to); }
        else { S.prov[s.loc].sol += s.sol; s.sol = 0; s.st = 'ronin'; note(`${g.name}이(가) 떠나 재야로 숨었다 (충성 낮음)`, 'lose', s.loc); }
      }
    }
  }
  function omens() {
    const y = year(), nextY = D.CHAPTERS[S.ci + 1] ?? 9999;
    for (const [id, dy] of Object.entries(D.OMENS)) { const g = GEN[id], s = gstat(g); if (s.st === 'ok' && dy >= y && dy < nextY) S.omen = g; }
  }
  function longOrders() {
    for (const g of myGens()) { const s = gstat(g); if (!s.long) continue; doInternal(g, s.long.k); s.acted = true; s.long.left--; if (s.long.left <= 0) s.long = null; }
  }
  async function startMonth(newYear) {
    S.report = S.report || [];
    if (newYear) syncGenerals(false);
    for (const g of Object.values(GEN)) gstat(g).acted = false;
    taxes(month()); upkeep(); disasters(); loyaltyTick(); longOrders();
    if (S.mi === 0) omens();
    render();
    if (!AUTO) await jump('home', 450);
    if (S.mi === 0) { if (S.omen) { await omenCard(S.omen); S.omen = null; } await runEvents('start'); }
    await showReport();
    S.report = [];
    render();
  }
  async function endMonth(silent) {
    if (S.busy || S.over) return;
    S.busy = true; S.sel = null; S.pick = null; S.spd = 1; S.skip = !!silent && false; render();
    for (const g of myGens()) gstat(g).acted = true;
    if (!AUTO) $('ebar').classList.add('show');
    const pend = S.pending; S.pending = [];
    for (const pl of pend) { await runInvasion(pl); if (checkEnd()) return ebarOff(); }
    for (const f of ['china', 'goguryeo', 'baekje', 'silla'].filter((x) => x !== S.P)) { for (const g of Object.values(GEN)) if (gstat(g).f === f) gstat(g).acted = false; await aiFaction(f); if (checkEnd()) return ebarOff(); }
    ebarOff();
    S.mi++;
    let newYear = false;
    if (S.mi >= D.MONTHS.length) {
      S.mi = D.MONTHS.length - 1; await runEvents('end'); if (S.over) return;
      if (S.allied || isAlly('silla', 'china')) { const s = REG.find((r) => own(r.id) === 'silla' && NB[r.id].some((n) => own(n.id) !== 'silla')); if (s) S.prov[s.id].sol += S.bond === 'full' ? 5000 : 3000; }
      if (S.ci >= D.CHAPTERS.length - 1) { render(); finish('survive'); return; }
      const gap = D.CHAPTERS[S.ci + 1] - D.CHAPTERS[S.ci] - 1;
      S.ci++; S.mi = 0; newYear = true;
      if (gap > 0) { taxes(1, 0.5 * gap); taxes(7, 0.5 * gap); for (const r of REG) { const o = own(r.id); if (o !== S.P && NB[r.id].some((n) => !n.sea && own(n.id) !== o)) S.prov[r.id].sol += 700 * gap; } note(`세월이 흘러 ${year()}년 (${gap}년 생략)`, 'note'); }
    }
    S.busy = false;
    await startMonth(newYear);
  }
  function ebarOff() { $('ebar').classList.remove('show'); }
  $('ebFast').onclick = () => { if (S) { S.spd = 0.45; $('ebFast').classList.add('on'); } };
  $('ebSkip').onclick = () => { if (S) { S.skip = true; ebarOff(); } };
  async function skipYear() { const y = S.ci; while (!S.over && S.ci === y) { await endMonth(); if (S.ci !== y) break; } }

  function showReport() {
    if (AUTO) return Promise.resolve();
    const lines = S.report.filter((l) => l.txt).slice(0, 6);
    if (!lines.length) return Promise.resolve();
    return new Promise((res) => {
      $('eventBox').innerHTML = `<div class="k">${year()}년 ${month()}월 · 지난 달 보고</div><h2>${lines.some((l) => l.cls === 'lose') ? '나쁜 소식이 있습니다' : '보고드립니다'}</h2>
        <div class="rep">${lines.map((l, i) => `<button class="rl ${l.cls}" data-i="${i}" ${l.id ? '' : 'disabled'}>${l.txt}${l.id ? '<span>보기 ›</span>' : ''}</button>`).join('')}</div><button id="evOk" class="mb go wide">계속</button>`;
      $('eventM').classList.add('show');
      const fin = () => { $('eventM').classList.remove('show'); res(); };
      $('evOk').onclick = fin;
      $('eventBox').querySelectorAll('.rl[data-i]').forEach((b) => (b.onclick = () => { const id = lines[+b.dataset.i].id; if (!id) return; fin(); selectProv(id, true); }));
    });
  }
  function omenCard(g) {
    if (AUTO) return Promise.resolve();
    return new Promise((res) => {
      $('eventBox').innerHTML = `<div class="k">${year()}년 1월 · 천문</div><h2>큰 별이 떨어졌다</h2><div class="omen"><div class="star"></div><img src="${pimg(g)}"></div>
        <div class="line"><b>조짐</b><span>밤하늘에 큰 별이 떨어졌다. <span class="cy">${g.name}</span>의 운이 다해 간다는 소문이 돈다.</span></div>
        <div class="line g"><b>실제 역사</b><span>${g.name}은(는) ${D.OMENS[g.id]}년에 세상을 떠났다.</span></div><button id="evOk" class="mb go wide">계속</button>`;
      $('eventM').classList.add('show');
      $('evOk').onclick = () => { $('eventM').classList.remove('show'); res(); };
    });
  }

  // ══════════ EVENTS (history cards) ══════════
  const mulFac = (f, m) => { for (const id of provsOf(f)) S.prov[id].sol = R0(S.prov[id].sol * m); for (const g of Object.values(GEN)) { const s = gstat(g); if (s.st === 'ok' && s.f === f) s.sol = R0(s.sol * m); } };
  const plan = (o) => S.pending.push(o);
  const isP = (f) => S.P === f;
  const EVENTS = [
    { y: 598, ph: 'start', t: '수 문제의 1차 원정', real: '598년 영양왕이 말갈병 1만여 명으로 요서를 먼저 쳤다. 수 문제가 30만 대군으로 반격했지만 장마와 역병, 풍랑에 물러났다.',
      game: () => (isP('goguryeo') ? '이번 달 끝, 영주의 수군이 요동성을 친다. 빨간 화살표를 보라.' : '수와 고구려가 요동에서 맞붙는다.'), apply: () => plan({ fac: 'china', from: 'yeongju', to: 'yodong', add: 2000, label: '수 문제군' }) },
    { y: 607, ph: 'start', t: '돌궐 장막의 마주침', real: '607년 수 양제가 돌궐 계민가한의 장막에서 고구려 사신과 마주치고, 영양왕의 입조를 요구했다.', game: () => '수가 전쟁을 준비한다. 영주·동래 병사 +6000.', apply: () => { for (const id of ['yeongju', 'donglai']) if (own(id) === 'china') S.prov[id].sol += 6000; } },
    { y: 612, ph: 'start', t: '수 양제 113만 대군', real: '612년 수 양제가 113만여 명의 군대로 고구려를 쳤다. 요동성은 끝내 떨어지지 않았다.',
      game: () => (isP('goguryeo') ? '이번 달 끝, 수 대군이 요동성을, 수군이 바다 건너 평양을 친다. 지금 대비하라.' : '수 대군이 고구려를 친다.'),
      apply: () => { plan({ fac: 'china', from: 'yeongju', to: 'yodong', add: 26000, label: '수 양제 대군', then: 'ansi', victim: 'goguryeo' }); plan({ fac: 'china', from: 'donglai', to: 'pyongyang', add: 4000, label: '수군', victim: 'goguryeo' }); } },
    { y: 612, ph: 'end', t: '살수 대첩', art: 'salsu', real: '을지문덕이 우중문·우문술의 별동대 30만 5천 명을 살수에서 무찔렀다. 요동으로 살아 돌아간 자는 2,700명이었다.',
      game: () => (isP('goguryeo') ? '수 전 지역 병사 절반. 서쪽 문이 열렸다.' : '수 전 지역 병사 절반. 고구려도 지쳤다(-20%).'), apply: () => { mulFac('china', 0.5); if (!isP('goguryeo')) mulFac('goguryeo', 0.8); } },
    { y: 614, ph: 'start', t: '수의 몰락', real: '613년 양현감의 반란으로 수 양제가 철군했고, 614년 세 번째 원정도 성과 없이 끝났다.', game: () => '수 전 지역 병사 -30%.', apply: () => mulFac('china', 0.7) },
    { y: 618, ph: 'start', t: '당의 건국', real: '618년 수가 무너지고 이연(당 고조)이 당을 세웠다. 같은 해 고구려에서는 영류왕이 즉위했다.', game: () => '중원 병사 절반, 이제 상대는 당. 장안을 노린다면 지금이다.', apply: () => { mulFac('china', 0.5); S.chinaName = '당'; } },
    { y: 622, ph: 'start', t: '꿈을 산 누이', scene: true, pics: ['kimyusin', 'munhui', 'kimchunchu'], art: 'namsan',
      real: '삼국유사에 따르면 김유신의 누이 문희가 언니 보희의 꿈을 비단 치마로 사고, 김유신이 일부러 김춘추의 옷고름을 밟아 문희와 맺어 주었다. 문희는 훗날 문명왕후, 아들 법민은 문무왕이 된다.',
      game: () => '신라의 두 기둥이 손을 잡았다: 김유신·김춘추가 일찍 합류하고 금성 병사 +4000.', apply: () => { if (!isP('silla')) sistersBond('ai'); } },
    { y: 626, ph: 'start', t: '당 태종 즉위', real: '626년 현무문의 변으로 이세민이 권력을 잡아 당 태종이 되었다.', game: () => '당이 빠르게 강해진다. 당 국경 병사 +5000.', apply: () => { for (const id of provsOf('china')) if (NB[id].some((n) => own(n.id) !== 'china')) S.prov[id].sol += 2500; } },
    { y: 631, ph: 'start', t: '천리장성', real: '631년 고구려가 부여성에서 비사성까지 천리장성을 쌓기 시작했다. 공사는 16년 걸렸다.', game: () => '부여성·신성·요동성·안시성·비사성 성곽 +1 (고구려 땅일 때).', apply: () => { for (const id of ['buyeo', 'sinseong', 'yodong', 'ansi', 'bisa']) if (own(id) === 'goguryeo') S.prov[id].f = Math.min(3, S.prov[id].f + 1); } },
    { y: 642, ph: 'start', t: '연개소문의 정변', real: '642년 연개소문이 영류왕을 죽이고 보장왕을 세워 권력을 잡았다.',
      game: () => (isP('goguryeo') ? '연개소문 충성 100, 병사 +5000. 당이 이를 간다(당 국경 +5000).' : '고구려가 강경해진다: 평양·요동성 +4000, 당 국경 +5000.'),
      apply: () => { const s = gstat(GEN.yeongaesomun); if (isP('goguryeo') && s.st === 'ok' && s.f === 'goguryeo') { s.loyal = 100; s.sol += 5000; } else for (const id of ['pyongyang', 'yodong']) if (own(id) === 'goguryeo') S.prov[id].sol += 4000; for (const id of ['yeongju', 'donglai']) if (own(id) === 'china') S.prov[id].sol += 5000; } },
    { y: 642, ph: 'start', t: '대야성 함락', real: '642년 백제 의자왕이 신라 서쪽 40여 성을 빼앗고, 장군 윤충이 대야성을 함락했다.',
      game: () => (own('daegaya') === 'silla' && !isP('silla') ? '대가야 땅이 백제로 넘어간다.' : own('daegaya') === 'silla' ? '대가야 땅을 백제에 잃는다.' : '이번 판에서 대가야는 이미 신라 땅이 아니다.'),
      apply: () => { if (own('daegaya') === 'silla') { for (const g of gensIn('daegaya')) { gstat(g).loc = 'geumseong'; } const p = S.prov.daegaya; p.o = 'baekje'; p.sol = 6000; p.f = 0; } } },
    { y: 645, ph: 'start', t: '당 태종의 친정', art: 'ansi', real: '645년 당 태종이 직접 요동으로 와 요동성을 함락했지만, 안시성은 88일을 버텨 당군을 돌려보냈다.',
      game: () => (isP('goguryeo') ? '이번 달 끝, 당 대군이 요동성과 안시성을 친다. 안시성은 이번 해 방어 ×2.' : '당 대군이 고구려 요동을 친다. 안시성은 이번 해 방어 ×2.'),
      apply: () => { S.ansi = true; plan({ fac: 'china', from: 'yeongju', to: 'yodong', add: 24000, label: '당 태종군', then: 'ansi', victim: 'goguryeo' }); } },
    { y: 645, ph: 'end', t: '토산이 무너지다', real: '안시성 앞에 당군이 쌓은 흙산이 무너지자 고구려군이 이를 빼앗았다. 당 태종은 추위 속에 철군했다.', game: () => '당 국경 병사 -30%.', apply: () => { S.ansi = false; for (const id of provsOf('china')) if (NB[id].some((n) => own(n.id) !== 'china')) S.prov[id].sol = R0(S.prov[id].sol * 0.7); } },
    { y: 648, ph: 'start', t: '비담의 난', real: '647년 상대등 비담이 "여왕은 나라를 잘 다스리지 못한다"며 반란을 일으켰고, 김유신이 이를 진압했다.',
      game: () => (gstat(GEN.bidam).st === 'ok' && gstat(GEN.bidam).f === 'silla' ? (isP('silla') ? '비담이 병사를 이끌고 떠났다. 그 성의 민심 -30.' : '신라가 내란으로 흔들린다.') : '이번 판의 비담은 신라에 없다.'),
      apply: () => { const s = gstat(GEN.bidam); if (s.st === 'ok' && s.f === 'silla') { if (s.loc) S.prov[s.loc].loy = clamp(S.prov[s.loc].loy - 30, 0, 100); s.st = 'dead'; s.sol = 0; s.loc = null; } } },
    { y: 648, ph: 'start', t: '나당동맹', real: '648년 신라 김춘추가 당 태종을 만나 군사 동맹을 맺었다.',
      game: () => (isP('silla') ? `당과 동맹: 당은 신라를 치지 않고, 해마다 원군 +${S.bond === 'full' ? '5000 (김춘추의 외교)' : '3000'}.` : '신라 뒤에 당이 섰다.'),
      apply: () => { S.allied = true; S.ally['china-silla'] = 999; if (isP('silla')) S.warChina = false; } },
    { y: 660, ph: 'start', t: '백제 멸망', art: 'hwangsan', real: '660년 소정방의 당군 13만과 김유신의 신라군 5만이 사비성을 함락했다. 황산벌에서는 계백의 5천 결사대가 맞섰다.',
      game: () => { if (own('sabi') !== 'baekje') return '이번 판의 사비는 이미 백제 손에 없다.'; if (isP('baekje')) return '이번 달 끝, 당 수군이 바다 건너 사비를 친다. 버텨라.'; if (isP('silla')) return '당군 상륙: 백제 전역 병사 -60%. 지금 사비를 쳐라.'; return '백제 땅이 신라와 당으로 넘어간다.'; },
      apply: () => { if (own('sabi') !== 'baekje') return; if (isP('baekje')) plan({ fac: 'china', from: 'donglai', to: 'sabi', add: 14000, label: '소정방 수군', victim: 'baekje' }); else if (isP('silla')) mulFac('baekje', 0.4); else for (const id of provsOf('baekje')) { for (const g of gensIn(id)) { gstat(g).st = 'ronin'; } S.prov[id].o = ['sabi', 'ungjin'].includes(id) ? 'china' : 'silla'; } } },
    { y: 662, ph: 'start', t: '사수 전투', real: '662년 연개소문이 사수에서 당 장수 방효태의 군대를 전멸시켰다.', game: () => '당 전 지역 병사 -30%.', apply: () => mulFac('china', 0.7) },
    { y: 666, ph: 'start', t: '남생의 투항', real: '연개소문이 죽은 뒤 맏아들 남생이 동생들에게 밀려 666년 국내성을 들고 당에 투항했다.',
      game: () => (own('gungnae') === 'goguryeo' ? '국내성이 당으로 넘어간다.' : '이번 판의 국내성은 고구려 땅이 아니다.'),
      apply: () => { if (own('gungnae') === 'goguryeo') { for (const g of gensIn('gungnae')) gstat(g).loc = own('pyongyang') === 'goguryeo' ? 'pyongyang' : spawnSpot('goguryeo'); S.prov.gungnae.o = 'china'; } } },
    { y: 668, ph: 'end', t: '668년', real: '668년 나당연합군에 평양성이 함락되며 고구려가 무너졌다.', game: () => `이번 판의 ${fname(S.P)}는 끝까지 살아남았다.`, apply: () => {} },
  ];
  const artImg = (a) => (a ? `<img class="art" src="art/${a}.png" alt="" onerror="this.remove()">` : '');
  function showEvent(ev) {
    if (ev.scene && isP('silla')) return AUTO ? (sistersBond('full'), Promise.resolve()) : sistersScene();
    return new Promise((res) => {
      const g = ev.game(); ev.apply();
      if (AUTO) { res(); return; }
      $('eventBox').innerHTML = `${artImg(ev.art)}<div class="k">${year()}년 · 역사 카드</div><h2>${ev.t}</h2>${ev.pics ? `<div class="pics">${ev.pics.map((p) => `<img src="portraits/${p}.png" alt="">`).join('')}</div>` : ''}
        <div class="line"><b>실제 역사</b><span>${ev.real}</span></div><div class="line g"><b>이번 판</b><span>${g}</span></div><button id="evOk" class="mb go wide">계속</button>`;
      $('eventM').classList.add('show');
      $('evOk').onclick = () => { $('eventM').classList.remove('show'); render(); res(); };
    });
  }
  async function runEvents(ph) { for (const ev of EVENTS) if (ev.y === year() && ev.ph === ph && !S.over) { await showEvent(ev); render(); if (checkEnd()) return; } }

  // ── 김유신·김춘추와 두 누이 (삼국유사 기이 「태종춘추공」) ──
  function sistersBond(kind) {
    const at = own('geumseong') === 'silla' ? 'geumseong' : provsOf('silla')[0]; if (!at) return;
    for (const id of ['kimyusin', 'kimchunchu']) { const s = gstat(GEN[id]); if (s.st === 'wait') { s.st = 'ok'; s.f = 'silla'; s.loc = at; s.sol = kind === 'full' ? 3000 : 1500; s.loyal = kind === 'full' ? 100 : 85; } }
    if (kind === 'ai') { S.prov[at].sol += 4000; S.bond = 'ai'; return; }
    S.bond = kind; if (kind === 'alt') S.prov[at].rice += 500;
  }
  const PN = { kimyusin: '김유신', kimchunchu: '김춘추', bohui: '보희', munhui: '문희', seondeok: '선덕왕' };
  function sistersScene() {
    return new Promise((done) => {
      const box = $('eventBox'); $('eventM').classList.add('show');
      const step = (n, title, a, b, lines, choices) => {
        box.innerHTML = `${n === 4 ? artImg('namsan') : ''}<div class="k">622년 · 신라 이야기 ${n}/5</div><h2>${title}</h2>${n === 4 ? '<div class="src">삼국유사 기록 · 선덕왕 즉위는 632년</div>' : ''}
          <div class="duo"><div><img src="portraits/${a}.png" alt=""><span>${PN[a]}</span></div><i>${b ? '·' : ''}</i>${b ? `<div><img src="portraits/${b}.png" alt=""><span>${PN[b]}</span></div>` : ''}</div>
          <div class="blog scene" id="scLog"></div><div class="rows" id="scBtns"></div>`;
        const log = $('scLog');
        const say = async (ls) => { for (const l of ls) { const d = document.createElement('div'); d.innerHTML = l; log.appendChild(d); await sleep(260); } };
        return say(lines).then(() => new Promise((pick) => { choices.forEach(([label, val], i) => { const x = document.createElement('button'); x.className = 'mb row' + (i === 0 ? ' go' : ''); x.innerHTML = `<i>${i + 1}</i> ${label}`; x.onclick = () => pick({ val, say }); $('scBtns').appendChild(x); }); }));
      };
      const finish = (kind, title, lines) => {
        sistersBond(kind);
        box.innerHTML = `<div class="k">622년 · 신라 이야기 5/5</div><h2>${title}</h2>
          <div class="duo">${(kind === 'full' ? ['kimyusin', 'munhui', 'kimchunchu'] : ['kimyusin', 'kimchunchu']).map((p) => `<div><img src="portraits/${p}.png" alt=""><span>${PN[p]}</span></div>`).join('')}</div>
          <div class="blog scene">${lines.map((l) => `<div>${l}</div>`).join('')}</div>
          <div class="line g"><b>이번 판</b><span>${kind === 'full' ? '김유신·김춘추가 지금 금성에 합류 (충성 100, 병사 각 3000). 훗날 나당동맹 원군 +5000.' : '김유신·김춘추가 지금 금성에 합류, 군량 +500. (역사대로였다면 더 큰 힘이 됐다)'}</span></div><button id="evOk" class="mb go wide">계속</button>`;
        $('evOk').onclick = () => { $('eventM').classList.remove('show'); render(); done(); };
      };
      (async () => {
        await step(1, '꿈 사고팔기', 'bohui', 'munhui', ['<b>보희</b>: 꿈에 서악에 올라 오줌을 누었더니, 서울(경주)이 온통 잠겼어.', '<b>문희</b>: 언니, 그 꿈 나한테 팔아.'], [['비단 치마를 주고 꿈을 산다', 1]]);
        let r = await step(2, '옷고름', 'kimyusin', 'kimchunchu', ['열흘 뒤 정월 오기일. 김유신이 집 앞에서 김춘추와 축국(공차기)을 한다.', '공이 춘추의 발치로 굴러간다. 지금이다.'], [['춘추의 옷고름을 밟는다', 'hist'], ['그냥 공만 찬다', 'alt']]);
        if (r.val === 'alt') { await r.say(['<b>김유신</b>의 슛! 공이 담장을 넘어 이웃집 장독을 깼다.', '<b>김춘추</b>: 오늘 공 참 잘 차시오. (옷은 멀쩡히, 집으로 돌아갔다)']); await sleep(900); return finish('alt', '축국 명수 김유신', ['신라 축국 대회는 김유신의 승리.', '두 사람은 여전히 좋은 공차기 친구다.']); }
        await r.say(['툭. 춘추의 옷고름이 떨어졌다.', '<b>김유신</b>: 우리 집에 들어가 꿰매고 가시오.']); await sleep(700);
        r = await step(3, '누가 꿰매나', 'bohui', 'munhui', ['<b>보희</b>: 어찌 사소한 일로 귀공자를 가까이하겠습니까.', '언니는 사양했다. 바늘은 누가 드나?'], [['문희가 꿰맨다', 'hist'], ['보희를 다시 설득한다', 'alt']]);
        if (r.val === 'alt') { await r.say(['<b>김유신</b>: 누님, 한 땀만…', '<b>보희</b>가 마지못해 꿰맸다. 옷고름이 너무 단단히 붙어 춘추는 다시 올 핑계가 없었다.']); await sleep(900); return finish('alt', '너무 튼튼한 바느질', ['춘추의 옷고름은 백 년을 간다.', '그런데 이야기는 여기서 끝났다.']); }
        await r.say(['<b>문희</b>가 옷고름을 꿰맸다. 이후 춘추가 자주 드나들었다.']); await sleep(700);
        r = await step(4, '남산의 연기', 'seondeok', 'kimchunchu', ['문희가 아이를 가졌다. <b>김유신</b>: 부모 몰래 아이를 가졌으니 누이를 태우겠다!', '마당에 장작이 쌓이고, 연기가 오른다.', '남산에 행차하던 <b>선덕왕</b>이 연기를 보고 사연을 들었다.', '<b>선덕왕</b>: (춘추를 보며) 네가 한 짓이냐?'], [['얼굴이 붉어진다', 'hist'], ['모른 척한다', 'alt']]);
        if (r.val === 'alt') { await r.say(['<b>선덕왕</b>: 그럼 장작을 더 쌓으라 할까?', '…춘추의 얼굴이 결국 붉어졌다.']); await sleep(500); }
        await r.say(['<b>선덕왕</b>: 어서 가서 구하라. 서둘러 혼인시켜라.']); await sleep(900);
        finish('full', '두 기둥이 한 집안으로', ['문희는 훗날 문명왕후가 되고, 아들 법민(626년생)은 문무왕이 된다.', '김유신과 김춘추, 신라의 두 기둥이 한 집안이 되었다.']);
      })();
    });
  }

  // ══════════ END ══════════
  function checkEnd() {
    if (S.over) return true;
    const P = S.P, sd = D.SIDES[P];
    if (own(FAC[P].cap) !== P) return finish('lose');
    for (let i = 0; i < sd.wins.length; i++) if (sd.wins[i].every((id) => own(id) === P)) return finish('win', i);
    return false;
  }
  function finish(kind, wi) {
    S.over = { kind, wi, year: year(), month: month() };
    const r = { f: S.P, k: kind, w: wi ?? -1, y: year(), m: month(), t: S.ci * 4 + S.mi + 1, b: S.won, n: provsOf(S.P).length, s: seed };
    console.log('[samguk] RESULT', JSON.stringify({ side: S.P, result: kind, win: wi ?? null, year: r.y, month: r.m, turns: r.t, battlesWon: S.won, battlesLost: S.lost, regions: r.n, seed }));
    if (!AUTO) showResult(r, true);
    return true;
  }
  function resultTitle(r) { const n = FAC[r.f].name, d = `${r.y}년${r.m ? ' ' + r.m + '월' : ''}`; if (r.k === 'win') return r.w === 1 ? `${n}, ${d} 장안 입성` : `${n}, ${d} 삼한 통일`; if (r.k === 'lose') return `${d}, ${n} 도읍 함락`; return `${n}, 668년을 넘기다`; }
  function showResult(r, mine) {
    const url = location.origin + location.pathname + '?r=' + encodeURIComponent(btoa(JSON.stringify(r)));
    $('endBox').innerHTML = `<div class="frame"><img class="art" src="art/title.png" alt="" onerror="this.remove()"><div class="k">삼국 정벌 · ${r.k === 'win' ? '승리' : r.k === 'lose' ? '패배' : '생존'}</div><h2>${resultTitle(r)}</h2>
      <div class="st2"><span><b>${r.t}</b>턴</span><span><b>${r.b}</b>전투 승</span><span><b>${r.n}</b>개 성</span></div></div>
      <div class="rows two">${mine ? '<button class="mb go" id="shareB">결과 공유</button><button class="mb" id="againB">다시 하기</button>' : '<button class="mb go" id="againB">나도 해보기</button><button class="mb" id="shareB">링크 복사</button>'}</div><div id="shareMsg" class="hint"></div>`;
    $('endM').classList.add('show');
    $('againB').onclick = () => { location.href = location.pathname + (Q.has('seed') ? '?seed=' + Q.get('seed') : ''); };
    $('shareB').onclick = async () => { const text = `${resultTitle(r)} · ${r.t}턴, 전투 ${r.b}승 — 삼국 정벌`; try { if (navigator.share) { await navigator.share({ title: '삼국 정벌', text, url }); return; } } catch (e) { /* cancelled */ } try { await navigator.clipboard.writeText(text + '\n' + url); $('shareMsg').textContent = '링크를 복사했다'; } catch (e) { $('shareMsg').textContent = url; } };
  }

  // ══════════ TITLE ══════════
  function intro() {
    newGame('goguryeo'); syncGenerals(true); S.busy = true; render(); jump('liao');
    const yrs = { goguryeo: 598, silla: 598, baekje: 598 };
    $('sides').innerHTML = ['goguryeo', 'silla', 'baekje'].map((f, i) => `<button class="srow" data-side="${f}"><span class="n">${i + 1}.</span><span class="nm" style="color:${FAC[f].color}">${FAC[f].name}</span><span class="pt">${D.SIDES[f].pitch}</span><span class="yr">${yrs[f]} A.D.</span></button>`).join('');
    document.querySelectorAll('#sides .srow').forEach((b) => (b.onclick = () => start(b.dataset.side)));
  }
  async function start(f) {
    $('intro').classList.remove('show');
    newGame(f); syncGenerals(true);
    S.sel = FAC[f].cap; render(); await jump('home');
    await runEvents('start');
    await startMonthUI();
  }
  async function startMonthUI() { render(); }

  // ══════════ AUTOPLAY ══════════
  async function botMonth() {
    for (const g of myGens()) {
      const s = gstat(g); if (s.acted || S.over) continue;
      const pid = s.loc, p = S.prov[pid];
      const threat = S.pending.some((pl) => pl.to === pid);
      const best = bestTarget(pid);
      const isCap = pid === FAC[S.P].cap;
      if (isCap && gensIn(pid).length > 1 && !g.ruler) { const fr = NB[pid].filter((n) => !n.sea && own(n.id) === S.P && NB[n.id].some((m) => !m.sea && hostile(S.P, own(m.id)))).sort((a, b) => provSol(a.id) - provSol(b.id))[0]; if (fr) { s.loc = fr.id; s.acted = true; continue; } }
      if (best && best.p >= 0.62 && !threat && !(isCap && S.prov[pid].sol < 8000)) {
        const gs = gensIn(pid).filter((x) => !gstat(x).acted).slice(0, 5).sort((a, b) => b.lead - a.lead);
        const units = gs.map((x, i) => ({ gen: x, sol: gstat(x).sol, chief: i === 0 })); const rice = Math.min(p.rice, 20 * units.reduce((a, u) => a + u.sol, 0) / 1000 * 12); p.rice -= rice;
        for (const x of gs) gstat(x).acted = true;
        await war(pid, best.dst, units, rice, false); if (checkEnd()) return; continue;
      }
      if (p.gold >= 200 && p.rice >= 600 && s.sol < gcap(g) * 0.85) { recruit(g, 2000); s.acted = true; continue; }
      if (p.tr < 80) { doInternal(g, '훈련'); s.acted = true; continue; }
      if (p.rice < 1500 && p.gold > 300) { p.gold -= 150; p.rice += 1000; s.acted = true; continue; }
      if (p.loy < 50 && p.rice > 1500) { p.rice -= 300; p.loy += 10; s.acted = true; continue; }
      doInternal(g, '개간'); s.acted = true;
    }
    // move idle-heavy rear garrisons forward
    for (const pid of provsOf(S.P)) { const p = S.prov[pid]; if (!NB[pid].some((n) => !n.sea && own(n.id) !== S.P) && p.sol > 2000 && pid !== FAC[S.P].cap) { const fr = NB[pid].find((n) => !n.sea && own(n.id) === S.P); if (fr) { S.prov[fr.id].sol += p.sol - 1000; p.sol = 1000; } } }
  }
  async function autoplay(side, sd) {
    if (sd != null) seed = sd;
    newGame(side); syncGenerals(true);
    for (const ev of EVENTS) if (ev.y === year() && ev.ph === 'start') { if (ev.scene && isP('silla')) sistersBond('full'); else { ev.game(); ev.apply(); } }
    let guard = 0;
    while (!S.over && guard++ < 200) { await botMonth(); if (S.over) break; await endMonth(); }
    return S.over;
  }

  // ══════════ DEBUG ══════════
  function forceEnd(kind) {
    const P = S.P;
    if (kind === 'lose') S.prov[FAC[P].cap].o = P === 'silla' ? 'baekje' : 'silla';
    else if (kind === 'china') S.prov.changan.o = P;
    else for (const id of D.SIDES[P].wins[0]) S.prov[id].o = P;
    render(); checkEnd();
  }
  if (DEBUG && !AUTO) {
    const d = $('dbg'); d.style.display = 'flex';
    d.innerHTML = `<button data-k="unify">통일</button><button data-k="china">장안</button><button data-k="lose">함락</button><button data-k="gold">금+</button><button data-k="year">다음해</button>`;
    d.onclick = async (e) => { const k = e.target.dataset.k; if (!k || !S) return; if (k === 'gold') { for (const id of provsOf(S.P)) { S.prov[id].gold += 1000; S.prov[id].rice += 5000; } render(); } else if (k === 'year') { S.mi = D.MONTHS.length - 1; endMonth(); } else forceEnd(k); };
  }
  window.__game = { get S() { return S; }, R, GEN, NB, syncGenerals, render, endMonth, forceEnd, autoplay, war, selectProv, openCmd, gensIn, provSol, leader, runEvents, startMonth };

  // ══════════ BOOT ══════════
  // debug: ?basemap=1&x=&y=&w=&h= draws only sea/land/coast/rivers/hillshade for a viewBox (used to make painted tiles)
  if (Q.has('basemap')) {
    document.body.classList.add('basemap');
    for (const g of [gBorder, gRoad, gHi, gFx, gCity, gStamp, gSeason]) g.style.display = 'none';
    landFill.setAttribute('fill', '#A9B67A'); hillImg.setAttribute('opacity', '1'); hillImg.setAttribute('style', 'filter:contrast(1.9) brightness(1.05)');
    const hi = new Image(); hi.onload = () => setTimeout(() => (window.__basemapReady = true), 300); hi.src = 'hillshade.webp';
    if (typeof gPaint !== 'undefined' && gPaint) gPaint.style.display = 'none';
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('viewBox', `${+Q.get('x') || 0} ${+Q.get('y') || 0} ${+Q.get('w') || 1024} ${+Q.get('h') || 1024}`);
    return;
  }
  (function titleArt() { const img = new Image(); img.onload = () => { $('titleArt').src = 'art/title.png'; $('titleArt').style.display = 'block'; }; img.src = 'art/title.png'; })();
  document.documentElement.style.setProperty('--key', `url("${A.keyFrameURL()}")`);
  if (Q.has('r')) { try { const r = JSON.parse(atob(decodeURIComponent(Q.get('r')))); $('intro').classList.remove('show'); newGame(r.f in D.SIDES ? r.f : 'goguryeo'); syncGenerals(true); render(); jump('home'); showResult(r, false); } catch (e) { intro(); } }
  else if (AUTO) {
    $('intro').classList.remove('show');
    (async () => {
      const sides = Q.get('side') ? [Q.get('side')] : ['goguryeo', 'silla', 'baekje'], runs = +Q.get('runs') || 1, base = seed, sum = {};
      for (const side of sides) { sum[side] = {}; for (let i = 0; i < runs; i++) { const o = await autoplay(side, base + i); const k = o ? o.kind + (o.wi != null ? o.wi : '') : 'stuck'; sum[side][k] = (sum[side][k] || 0) + 1; } }
      console.log('[samguk] AUTOPLAY SUMMARY', JSON.stringify(sum)); window.__autosum = sum;
    })();
  } else {
    intro();
    const sd = Q.get('side');
    if (sd in D.SIDES && Q.get('force')) { $('intro').classList.remove('show'); newGame(sd); syncGenerals(true); render(); jump('home'); forceEnd(Q.get('force')); }
    else if (sd in D.SIDES) start(sd);
  }
})();
