(() => {
  'use strict';
  const D = window.GAME_DATA, BASE = window.BASE;
  const NS = 'http://www.w3.org/2000/svg';
  const $ = (id) => document.getElementById(id);
  const Q = new URLSearchParams(location.search);
  const AUTO = Q.has('autoplay');
  const DEBUG = Q.has('debug') || AUTO;
  const SPEED = AUTO ? 0 : 1;
  let seed = Q.has('seed') ? +Q.get('seed') || 1 : (Math.random() * 1e9) | 0;
  const mulberry = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  let rng = mulberry(seed);
  const sleep = (ms) => (SPEED && ms ? new Promise((r) => setTimeout(r, ms * SPEED)) : Promise.resolve());

  // ── projection (same Mercator as the atlas) ──
  const K = 100;
  const merc = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * 180 / Math.PI;
  const X = (lon) => (lon - 115) * K;
  const Y = (lat) => (merc(48.5) - merc(lat)) * K;
  const ring = (r) => 'M' + r.map((p) => X(p[0]).toFixed(1) + ',' + Y(p[1]).toFixed(1)).join('L') + 'Z';
  const countryPath = (codes) => codes.map((c) => (BASE.countries[c] || []).map((poly) => poly.map(ring).join('')).join('')).join('');
  const el = (tag, attrs = {}, parent) => { const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); if (parent) parent.appendChild(n); return n; };

  // ── static data ──
  const FAC = D.FACTIONS;
  const REG = D.REGIONS.map(([id, n, lon, lat, o, t, f]) => ({ id, n, lon, lat, o, t, f, x: X(lon), y: Y(lat) }));
  const R = Object.fromEntries(REG.map((r) => [r.id, r]));
  const NB = Object.fromEntries(REG.map((r) => [r.id, []]));
  for (const [a, b] of D.ADJ) { NB[a].push({ id: b, sea: false }); NB[b].push({ id: a, sea: false }); }
  for (const [a, b] of D.SEA) { NB[a].push({ id: b, sea: true }); NB[b].push({ id: a, sea: true }); }
  const CAPS = new Set(Object.values(FAC).map((f) => f.cap));
  const GEN = Object.fromEntries(D.GENERALS.map(([id, name, f, from, to, war, int, lead]) => [id, { id, name, f, from, to, war, int, lead, portrait: id }]));

  // Voronoi cells via half-plane clipping in projected space
  const BB = [[X(105.5), Y(46.4)], [X(131.9), Y(46.4)], [X(131.9), Y(31.2)], [X(105.5), Y(31.2)]];
  function clipHalf(poly, a, b) {
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, nx = b.x - a.x, ny = b.y - a.y;
    const side = (p) => (p[0] - mx) * nx + (p[1] - my) * ny; // <=0 keeps a's side
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length], sp = side(p), sq = side(q);
      if (sp <= 0) out.push(p);
      if ((sp <= 0) !== (sq <= 0)) { const t = sp / (sp - sq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
    }
    return out;
  }
  for (const r of REG) {
    let poly = BB.map((p) => p.slice());
    for (const o of REG) if (o !== r) poly = clipHalf(poly, r, o);
    r.cell = 'M' + poly.map((p) => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join('L') + 'Z';
  }

  // ── state ──
  let S = null;
  const year = () => D.YEARS[S.yi];
  const own = (id) => S.reg[id].o;
  const fname = (f) => (f === 'china' ? S.chinaName : FAC[f].name);
  const fcolor = (f) => FAC[f].color;
  const regionsOf = (f) => REG.filter((r) => S.reg[r.id].o === f).map((r) => r.id);
  function hostile(a, b) {
    if (a === b) return false;
    const pair = (x, y) => (a === x && b === y) || (a === y && b === x);
    if (a === S.P || b === S.P) {
      const other = a === S.P ? b : a;
      if (other === 'china' && S.P !== 'goguryeo' && !S.warChina && (year() < 648 || (S.P === 'silla' && S.allied))) return false;
      return true;
    }
    if (pair('goguryeo', 'silla') || pair('baekje', 'silla') || pair('goguryeo', 'china')) return true;
    if (pair('china', 'baekje')) return year() >= 648;
    return false;
  }

  function newGame(P) {
    rng = mulberry(seed);
    S = {
      P, yi: 0, ap: 3, apMax: 3, grain: 50, chinaName: '수', allied: false, warChina: false,
      reg: Object.fromEntries(REG.map((r) => [r.id, { o: r.o, t: r.t, f: r.f }])),
      gl: Object.fromEntries(Object.keys(GEN).map((id) => [id, { loc: null, st: 'wait' }])), duels: 0,
      pending: [], won: 0, lost: 0, taken: 0, sel: null, mode: null, over: null, ansi: false, busy: false,
    };
    window.__S = S;
  }

  // ── generals ──
  const genericGen = (f) => ({ id: null, name: `${fname(f)} 부장`, f, war: 55, int: 50, lead: 55, generic: true, portrait: null, color: fcolor(f) });
  const pimg = (g) => (window.Battle ? window.Battle.pimg(g) : `portraits/${g.portrait}.png`);
  function gensAt(id) { const f = own(id); return Object.values(GEN).filter((g) => g.f === f && S.gl[g.id].st === 'ok' && S.gl[g.id].loc === id).sort((a, b) => b.lead - a.lead); }
  const leader = (id) => gensAt(id)[0] || genericGen(own(id));
  function bestSpot(f) { const ids = regionsOf(f); if (!ids.length) return null; return own(FAC[f].cap) === f ? FAC[f].cap : ids.reduce((a, b) => (S.reg[a].t >= S.reg[b].t ? a : b)); }
  function syncGenerals() {
    const y = year();
    for (const g of Object.values(GEN)) {
      const st = S.gl[g.id];
      if (st.st === 'wait' && y >= g.from && y <= g.to) { const at = bestSpot(g.f); if (at) { st.st = 'ok'; st.loc = at; if (g.f === S.P && S.yi > 0) toast(`${g.name} 등장! (${R[at].n})`, 'win'); } }
      else if (st.st === 'ok' && y > g.to) { st.st = 'gone'; st.loc = null; }
      else if (st.st === 'ok' && own(st.loc) !== g.f) {
        const nb = NB[st.loc].find((n) => own(n.id) === g.f && !n.sea);
        const to = nb ? nb.id : bestSpot(g.f);
        if (to && rng() < 0.8) st.loc = to; else { st.st = 'captured'; st.loc = null; toast(`${g.name} 사로잡힘`, g.f === S.P ? 'lose' : 'win'); }
      }
    }
  }
  function moveGen(src, dst) { const g = gensAt(src)[0]; if (g) S.gl[g.id].loc = dst; }
  function aiPlaceGenerals(f) {
    const gs = Object.values(GEN).filter((g) => g.f === f && S.gl[g.id].st === 'ok').sort((a, b) => b.lead - a.lead);
    const front = regionsOf(f).filter((id) => NB[id].some((n) => !n.sea && hostile(f, own(n.id)))).sort((a, b) => S.reg[b].t - S.reg[a].t);
    gs.forEach((g, i) => { if (front[i]) S.gl[g.id].loc = front[i]; });
  }
  const gmod = (g) => 0.8 + g.lead / 250;

  // ── combat ──
  const atkEff = (n, sea) => n * (sea ? 0.75 : 1);
  function defEff(id) {
    const r = S.reg[id];
    let d = r.t * (1 + 0.35 * r.f) * (CAPS.has(id) ? 1.25 : 1);
    if (id === 'ansi' && S.ansi) d *= 2;
    return Math.max(d, 0.5);
  }
  const odds = (a, d) => (a * a) / (a * a + d * d);
  const isSea = (a, b) => NB[a].some((n) => n.id === b && n.sea);
  function preview(src, dst, n) {
    n = n ?? S.reg[src].t - 1;
    const A = atkEff(n, isSea(src, dst)) * gmod(leader(src)), Dd = defEff(dst) * gmod(leader(dst));
    return { n, A, D: Dd, p: odds(A, Dd) };
  }
  function fight(src, dst, n, forceWin) {
    const pv = preview(src, dst, n);
    const a = S.reg[src], d = S.reg[dst];
    const win = forceWin != null ? forceWin : rng() < pv.p;
    const attacker = a.o, defender = d.o;
    a.t -= pv.n;
    if (win) {
      moveGen(src, dst);
      const rem = Math.sqrt(Math.max(pv.A * pv.A - pv.D * pv.D, (0.3 * pv.A) ** 2));
      d.o = attacker; d.t = Math.max(1, Math.round(rem * (pv.n / pv.A)));
      d.f = Math.max(0, d.f - 1);
    } else {
      const rem = Math.sqrt(Math.max(pv.D * pv.D - pv.A * pv.A, (0.3 * pv.D) ** 2));
      d.t = Math.max(1, Math.round(rem * (d.t / pv.D)));
      a.t += Math.round(pv.n * 0.15);
    }
    a.t = Math.max(a.t, attacker === a.o ? 1 : 0);
    if (attacker === S.P) { win ? (S.won++, S.taken++) : S.lost++; }
    if (defender === S.P) { win ? S.lost++ : S.won++; }
    syncGenerals();
    return { win, p: pv.p, attacker, defender };
  }
  function applyManual(src, dst, n, res, p0) {
    const a = S.reg[src], d = S.reg[dst], attacker = a.o, defender = d.o;
    a.t -= n;
    if (res.win) { moveGen(src, dst); d.o = attacker; d.t = Math.max(1, res.attLeft); d.f = Math.max(0, d.f - 1); }
    else { d.t = Math.max(1, res.defLeft); a.t += res.attLeft; }
    a.t = Math.max(a.t, 1);
    if (attacker === S.P) { res.win ? (S.won++, S.taken++) : S.lost++; }
    if (defender === S.P) { res.win ? S.lost++ : S.won++; }
    if (res.duel && !res.duel.draw) { S.duels++; if (res.duel.captured && res.duel.loserGen) { S.gl[res.duel.loserGen].st = 'captured'; S.gl[res.duel.loserGen].loc = null; } }
    syncGenerals();
    return { win: res.win, p: p0, attacker, defender, manual: true };
  }
  // one entry point for every battle: auto (odds) or manual (tactical screen)
  async function battle(src, dst, manual) {
    if (!manual) return fight(src, dst);
    const pv = preview(src, dst), af = own(src), df = own(dst);
    const lg = (f) => ({ goguryeo: '#ff8a6a', silla: '#ffd84a', baekje: '#7ab4ff', china: '#d9a8ff' }[f]);
    const res = await window.Battle.open({
      rng, pside: af === S.P ? 'att' : 'def', place: R[dst].n, year: year(), fort: S.reg[dst].f, sea: isSea(src, dst), p: pv.p,
      attGen: leader(src), defGen: leader(dst), attFac: af, defFac: df, attName: fname(af), defName: fname(df),
      attColor: fcolor(af), defColor: fcolor(df), attColorL: lg(af), defColorL: lg(df), attTroops: pv.n, defTroops: S.reg[dst].t,
    });
    if (res.mode === 'auto') return fight(src, dst);
    return applyManual(src, dst, pv.n, res, pv.p);
  }
  function askDefend(src, dst, who) {
    if (AUTO || Q.has('nobattle')) return Promise.resolve(false);
    return new Promise((res) => {
      const pv = preview(src, dst), keep = Math.round((1 - pv.p) * 100);
      const g = leader(src), mg = leader(dst);
      $('sheetBox').className = 'box compact';
      $('sheetBox').innerHTML = `<div class="k">적의 침공 · ${who}</div>
        <div class="vs"><div class="side"><img class="pt" src="${pimg(g)}"><b>${R[src].n}</b><span>${g.name} · 병 ${pv.n}</span></div><div class="x">→</div><div class="side"><img class="pt" src="${pimg(mg)}"><b>${R[dst].n}</b><span>${mg.name} · 병 ${S.reg[dst].t}</span></div></div>
        <div class="oddsline"><b>${keep}%</b> 막아낼 확률 · ${reasons(src, dst, true).join(' · ')}</div>
        <div class="btns"><button id="dAuto">자동 전투</button><button class="go" id="dMan">직접 지휘</button></div>`;
      $('sheet').classList.add('show');
      const fin = (v) => { $('sheet').classList.remove('show'); $('sheetBox').className = 'box'; res(v); };
      $('dAuto').onclick = () => fin(false);
      $('dMan').onclick = () => fin(true);
    });
  }
  function reasons(src, dst, defView) {
    const pv = preview(src, dst), d = S.reg[dst], out = [];
    const ratio = pv.n / Math.max(1, d.t);
    if (ratio >= 1.4) out.push(defView ? '적 병력이 훨씬 많다' : '병력 우세');
    else if (ratio <= 0.8) out.push(defView ? '아군 병력이 더 많다' : '병력 열세');
    if (d.f) out.push(`성벽 ${d.f}단이 막아줌`);
    if (CAPS.has(dst)) out.push('도읍 수비');
    if (isSea(src, dst)) out.push('바다 건너 공격은 불리');
    const la = leader(src), ld = leader(dst);
    if (la.lead - ld.lead >= 15) out.push(`${la.name}의 통솔`); else if (ld.lead - la.lead >= 15) out.push(`${ld.name}의 통솔`);
    if (dst === 'ansi' && S.ansi) out.push('안시성 결사항전');
    return out.length ? out.slice(0, 2) : ['비슷한 전력'];
  }

  // ── map rendering ──
  const svg = $('map');
  const defs = el('defs', {}, svg);
  el('path', { d: countryPath(['CHN', 'KOR', 'PRK', 'RUS', 'MNG']) }, el('clipPath', { id: 'land' }, defs));
  const landD = countryPath(Object.keys(BASE.countries));
  defs.innerHTML += `<filter id="paper" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="4"/><feColorMatrix values="0 0 0 0 0.45  0 0 0 0 0.38  0 0 0 0 0.28  0 0 0 0.06 0"/><feComposite in2="SourceGraphic" operator="in"/></filter>`;
  const gRoot = el('g', {}, svg);
  el('rect', { x: -3000, y: -3000, width: 9000, height: 9000, fill: '#d9e2de' }, gRoot);
  el('path', { d: landD, fill: '#f1e9d6', stroke: '#b9ab90', 'stroke-width': 0.9, 'vector-effect': 'non-scaling-stroke' }, gRoot);
  el('path', { d: landD, fill: '#000', filter: 'url(#paper)' }, gRoot);
  defs.innerHTML += `<pattern id="dith" width="6" height="6" patternUnits="userSpaceOnUse"><rect width="3" height="3" fill="rgba(60,40,20,.10)"/><rect x="3" y="3" width="3" height="3" fill="rgba(60,40,20,.10)"/></pattern>`;
  el('path', { d: landD, fill: 'url(#dith)', 'pointer-events': 'none' }, gRoot);
  const gCells = el('g', { 'clip-path': 'url(#land)' }, gRoot);
  const tileLon = (x) => (x / 64) * 360 - 180, tileLat = (y) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 64))) * 180) / Math.PI;
  const gTer = el('g', { 'clip-path': 'url(#land)', 'pointer-events': 'none', style: 'mix-blend-mode:multiply' }, gRoot);
  el('image', { href: 'hillshade.webp', x: X(tileLon(50)), y: Y(tileLat(20)), width: X(tileLon(59)) - X(tileLon(50)), height: Y(tileLat(28)) - Y(tileLat(20)), preserveAspectRatio: 'none', opacity: 0.55 }, gTer);
  const gRiv = el('g', { 'pointer-events': 'none' }, gRoot);
  for (const r of BASE.riversKo || []) for (const l of r.l) el('path', { d: 'M' + l.map((p) => X(p[0]).toFixed(1) + ',' + Y(p[1]).toFixed(1)).join('L'), fill: 'none', stroke: '#7fa3b4', 'stroke-width': 1, 'vector-effect': 'non-scaling-stroke', opacity: 0.7 }, gRiv);
  for (const r of BASE.rivers) for (const l of r.l) el('path', { d: 'M' + l.map((p) => X(p[0]).toFixed(1) + ',' + Y(p[1]).toFixed(1)).join('L'), fill: 'none', stroke: '#7fa3b4', 'stroke-width': r.sr <= 6 ? 1.2 : 0.9, 'vector-effect': 'non-scaling-stroke', opacity: 0.7 }, gRiv);
  const gEdges = el('g', { 'pointer-events': 'none', 'clip-path': 'url(#land)' }, gRoot);
  const gSea = el('g', { 'pointer-events': 'none' }, gRoot);
  const gFx = el('g', { 'pointer-events': 'none' }, gRoot);
  const gLbl = el('g', { 'pointer-events': 'none' }, gRoot);

  const cellEls = {};
  for (const r of REG) cellEls[r.id] = el('path', { d: r.cell, class: 'cell', 'data-rid': r.id, stroke: '#2a2018', 'stroke-opacity': 0.55, 'stroke-width': 2, 'shape-rendering': 'crispEdges', 'vector-effect': 'non-scaling-stroke' }, gCells);
  function seaArc(a, b) { const A = R[a], B = R[b]; const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2, dx = B.x - A.x, dy = B.y - A.y; return `M${A.x},${A.y}Q${mx - dy * 0.15},${my + dx * 0.15} ${B.x},${B.y}`; }
  for (const [a, b] of D.SEA) el('path', { d: seaArc(a, b), fill: 'none', stroke: '#5f8496', 'stroke-width': 1.4, 'stroke-dasharray': '2 5', 'vector-effect': 'non-scaling-stroke', opacity: 0.8 }, gSea);

  let vb = { x: 0, y: 0, w: 1, h: 1 };
  const W = () => svg.clientWidth, H = () => svg.clientHeight;
  const upp = () => vb.w / W();
  const panelH = () => $('panel').offsetHeight;
  const topH = () => $('top').offsetHeight;
  function setVB() { svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`); }
  const advH = () => ($('adv').offsetHeight || 0);
  function fit(w, s, e, n) {
    const x0 = X(w), x1 = X(e), y0 = Y(n), y1 = Y(s);
    const sw = W() - 16, sh = H() - panelH() - topH() - 16;
    const sc = Math.max((x1 - x0) / sw, (y1 - y0) / sh);
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2 + ((panelH() - topH()) / 2) * sc;
    vb = { w: W() * sc, h: H() * sc, x: cx - (W() * sc) / 2, y: cy - (H() * sc) / 2 };
    setVB(); drawLabels();
  }
  function vbFor(ids, o = {}) {
    const bottom = o.bottom ?? panelH(), top = o.top ?? (topH() + advH()), pad = o.pad ?? 36, minW = o.minW ?? 520;
    const xs = ids.map((i) => R[i].x), ys = ids.map((i) => R[i].y);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const sw = Math.max(50, W() - 2 * pad), sh = Math.max(50, H() - top - bottom - 2 * pad);
    const sc = Math.max((x1 - x0) / sw, (y1 - y0) / sh, minW / W());
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2 + ((bottom - top) / 2) * sc;
    return { w: W() * sc, h: H() * sc, x: cx - (W() * sc) / 2, y: cy - (H() * sc) / 2 };
  }
  function flyVB(t, ms) {
    if (!SPEED || !ms || (S && S.skip)) { vb = t; setVB(); drawLabels(); return Promise.resolve(); }
    const f = { ...vb }, t0 = performance.now();
    return new Promise((res) => {
      const step = (now) => {
        let k = Math.min(1, (now - t0) / ms); k = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
        vb = { x: f.x + (t.x - f.x) * k, y: f.y + (t.y - f.y) * k, w: f.w + (t.w - f.w) * k, h: f.h + (t.h - f.h) * k }; setVB();
        if (k < 1) requestAnimationFrame(step); else { drawLabels(); res(); }
      };
      requestAnimationFrame(step);
    });
  }
  function frontIds() {
    const P = S.P, mine = regionsOf(P);
    const fr = mine.filter((id) => NB[id].some((n) => !n.sea && own(n.id) !== P));
    const hot = S.pending.filter((pl) => own(pl.to) === P).map((pl) => pl.to);
    if (hot.length) { const h = new Set([FAC[P].cap]); for (const id of hot) { h.add(id); for (const n of NB[id]) if (!n.sea) h.add(n.id); } return [...h]; }
    const ids = new Set(fr.length ? fr : mine);
    for (const id of fr) for (const n of NB[id]) if (!n.sea) ids.add(n.id);
    ids.add(FAC[P].cap);
    // keep it to the nearest cluster: drop far-away ids (e.g. 책성 when fighting in the south)
    const cap = R[FAC[P].cap];
    const arr = [...ids].sort((a, b) => Math.hypot(R[a].x - cap.x, R[a].y - cap.y) - Math.hypot(R[b].x - cap.x, R[b].y - cap.y));
    return arr.slice(0, 9);
  }
  const VIEWS = { kor: [124.3, 34.3, 130.4, 40.4], liao: [119.5, 37.0, 131, 44.6], china: [107.5, 33.3, 125.5, 42.8] };
  function jump(v, ms = 0) { if (v === 'home') return flyVB(vbFor(frontIds()), ms); const b = VIEWS[v]; fit(...b); }
  $('mapB').onclick = () => $('mapMenu').classList.toggle('show');
  document.querySelectorAll('#mapMenu button').forEach((b) => (b.onclick = () => { $('mapMenu').classList.remove('show'); if (S) jump(b.dataset.v, 350); }));
  function zoomAt(f, sx, sy) {
    const wx = vb.x + sx * upp(), wy = vb.y + sy * upp();
    const nw = Math.min(Math.max(vb.w * f, 250), 4000), r = nw / vb.w;
    vb = { x: wx - (wx - vb.x) * r, y: wy - (wy - vb.y) * r, w: nw, h: vb.h * r };
    setVB();
  }
  let wheelT = 0;
  svg.addEventListener('wheel', (e) => { e.preventDefault(); zoomAt(Math.exp(e.deltaY * 0.0015), e.offsetX, e.offsetY); clearTimeout(wheelT); wheelT = setTimeout(drawLabels, 80); }, { passive: false });
  const ptrs = new Map(); let gest = null;
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  svg.addEventListener('pointerdown', (e) => {
    svg.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size === 1) gest = { type: 'pan', sx: e.clientX, sy: e.clientY, vb: { ...vb }, moved: false };
    else if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; gest = { type: 'pinch', d0: dist(a, b), vb: { ...vb }, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, moved: true }; }
  });
  svg.addEventListener('pointermove', (e) => {
    if (!ptrs.has(e.pointerId) || !gest) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (gest.type === 'pan' && ptrs.size === 1) {
      const dx = e.clientX - gest.sx, dy = e.clientY - gest.sy;
      if (Math.abs(dx) + Math.abs(dy) > 8) gest.moved = true;
      if (!gest.moved) return;
      const s = gest.vb.w / W(); vb = { ...gest.vb, x: gest.vb.x - dx * s, y: gest.vb.y - dy * s }; setVB();
    } else if (gest.type === 'pinch' && ptrs.size === 2) {
      const [a, b] = [...ptrs.values()];
      const s0 = gest.vb.w / W(); const wx = gest.vb.x + gest.mx * s0, wy = gest.vb.y + gest.my * s0;
      const nw = Math.min(Math.max(gest.vb.w * (gest.d0 / Math.max(dist(a, b), 10)), 250), 4000), s1 = nw / W();
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      vb = { w: nw, h: nw * (H() / W()), x: wx - mx * s1, y: wy - my * s1 }; setVB();
    }
  });
  const endPtr = (e) => {
    if (!ptrs.has(e.pointerId)) return;
    ptrs.delete(e.pointerId);
    if (gest && gest.type === 'pan' && !gest.moved && e.type === 'pointerup') tapAt(e.clientX, e.clientY);
    if (ptrs.size === 0) { if (gest && gest.moved) drawLabels(); gest = null; }
    else if (ptrs.size === 1) { const [p] = [...ptrs.values()]; gest = { type: 'pan', sx: p.x, sy: p.y, vb: { ...vb }, moved: true }; }
  };
  svg.addEventListener('pointerup', endPtr); svg.addEventListener('pointercancel', endPtr);
  window.addEventListener('resize', () => { if (S) jump('home'); });
  function tapAt(x, y) {
    if (!S || S.busy || S.over) return;
    $('mapMenu').classList.remove('show');
    const rc = svg.getBoundingClientRect(), u = upp();
    let best = null, bd = 26 * 26;
    for (const r of REG) { const sx = (r.x - vb.x) / u + rc.left, sy = (r.y - vb.y) / u + rc.top, d = (sx - x) ** 2 + (sy - y) ** 2; if (d < bd) { bd = d; best = r.id; } }
    if (!best) { let n = document.elementFromPoint(x, y); while (n && n !== svg && !(n.dataset && n.dataset.rid)) n = n.parentNode; if (n && n.dataset && n.dataset.rid) best = n.dataset.rid; }
    if (best) onRegion(best);
    else if (S.mode === 'march') toast('대상이 아닙니다 · 밝은 점선 땅을 누르세요');
    else { S.sel = null; S.mode = null; render(); }
  }
  function targetsFrom(src) { return NB[src].filter((n) => own(n.id) === S.P || hostile(S.P, own(n.id))); }
  const marchSet = () => (S.mode === 'march' && S.sel ? new Set(targetsFrom(S.sel).map((n) => n.id).concat(S.sel)) : null);
  function drawCells() {
    const tg = marchSet();
    for (const r of REG) {
      const st = S.reg[r.id], c = cellEls[r.id];
      c.setAttribute('fill', fcolor(st.o));
      c.setAttribute('fill-opacity', tg && !tg.has(r.id) ? 0.1 : st.o === S.P ? 0.55 : 0.4);
    }
    gEdges.innerHTML = '';
    if (S.sel) {
      el('path', { d: R[S.sel].cell, fill: 'none', stroke: '#fff', 'stroke-width': 5, 'vector-effect': 'non-scaling-stroke' }, gEdges);
      el('path', { d: R[S.sel].cell, fill: 'none', stroke: '#2a2521', 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke' }, gEdges);
      const tl = S.mode === 'march' ? targetsFrom(S.sel) : [];
      for (const t of tl) el('path', { d: R[t.id].cell, fill: own(t.id) === S.P ? 'rgba(255,255,255,.3)' : 'rgba(216,30,30,.22)', stroke: own(t.id) === S.P ? '#fff' : '#d81e1e', 'stroke-width': 3, 'stroke-dasharray': '7 5', class: 'tgt', 'vector-effect': 'non-scaling-stroke' }, gEdges);
    }
  }
  function arrowPath(a, b, bend = 0.12) { const A = R[a], B = R[b]; const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2, dx = B.x - A.x, dy = B.y - A.y; return { d: `M${A.x},${A.y}Q${mx - dy * bend},${my + dx * bend} ${B.x},${B.y}`, cx: mx - dy * bend, cy: my + dx * bend }; }
  function arrowHead(parent, a, b, color, u, bend = 0.12) {
    const B = R[b], { cx, cy } = arrowPath(a, b, bend); const ang = Math.atan2(B.y - cy, B.x - cx); const L = 13 * u, Wd = 8 * u;
    const tip = [B.x - Math.cos(ang) * 16 * u, B.y - Math.sin(ang) * 16 * u];
    const p1 = [tip[0] - Math.cos(ang) * L + Math.sin(ang) * Wd, tip[1] - Math.sin(ang) * L - Math.cos(ang) * Wd];
    const p2 = [tip[0] - Math.cos(ang) * L - Math.sin(ang) * Wd, tip[1] - Math.sin(ang) * L + Math.cos(ang) * Wd];
    el('path', { d: `M${tip}L${p1}L${p2}Z`, fill: color }, parent);
  }
  function drawLabels() {
    if (!S) return;
    const u = upp(); gLbl.innerHTML = '';
    for (const pl of S.pending) {
      const from = pickFrom(pl); if (!from) continue;
      const to = pl.to;
      el('path', { d: arrowPath(from, to).d, fill: 'none', stroke: '#d81e1e', 'stroke-width': 4, 'stroke-dasharray': '9 6', class: 'tgt', 'vector-effect': 'non-scaling-stroke' }, gLbl);
      arrowHead(gLbl, from, to, '#d81e1e', u);
      const A = R[from]; const t = el('text', { x: A.x, y: A.y - 26 * u, 'font-size': 12 * u, 'text-anchor': 'middle', fill: '#fff', stroke: '#8e1010', 'stroke-width': 4 * u, class: 'pxl', 'paint-order': 'stroke' }, gLbl);
      t.textContent = `${pl.label} +${pl.add} 예고`;
    }
    const goals = new Set(D.SIDES[S.P].wins.flat());
    const tg = marchSet();
    const nbSel = new Set(S.sel ? NB[S.sel].map((n) => n.id) : []);
    const zoomed = u < 1.05;
    for (const r of REG) {
      const st = S.reg[r.id];
      const dim = tg && !tg.has(r.id);
      const g = el('g', { transform: `translate(${r.x},${r.y})`, opacity: dim ? 0.3 : 1 }, gLbl);
      const s = 14 * u, enemy = st.o !== S.P && hostile(S.P, st.o);
      for (let i = st.f; i >= 1; i--) { const o = s + 3.2 * u * i; el('rect', { x: -o, y: -o * 0.82, width: 2 * o, height: 1.72 * o, fill: 'none', stroke: i % 2 ? '#fff' : '#2a2018', 'stroke-width': 2.2 * u }, g); }
      if (goals.has(r.id) && st.o !== S.P) { const o = s + 3.2 * u * (st.f + 1) + 2 * u; el('rect', { x: -o, y: -o * 0.82, width: 2 * o, height: 1.72 * o, fill: 'none', stroke: '#d81e1e', 'stroke-width': 2.2 * u, 'stroke-dasharray': `${4 * u} ${3 * u}` }, g); }
      const line = enemy ? '#d81e1e' : r.id === FAC[S.P].cap ? '#ffd84a' : '#1a1410';
      const body = `M${-s},${-s * 0.55}h${s * 0.5}v${-s * 0.4}h${s * 0.25}v${s * 0.4}h${s * 0.5}v${-s * 0.4}h${s * 0.5}v${s * 0.4}h${s * 0.25}v${-s * 0.4}h${s * 0.5}v${s * 0.4}V${s * 0.85}H${-s}Z`;
      el('path', { d: body, fill: fcolor(st.o), stroke: line, 'stroke-width': 2.4 * u, 'stroke-linejoin': 'miter' }, g);
      const t = el('text', { y: s * 0.42, 'font-size': 14 * u, 'text-anchor': 'middle', class: 'pxl', fill: '#fff', stroke: '#000', 'stroke-width': 3 * u, 'paint-order': 'stroke' }, g); t.textContent = st.t;
      const gl = gensAt(r.id)[0];
      if (gl) { const sz = 18 * u, gx = -s - sz + 2 * u, gy = -s - sz * 0.55; el('rect', { x: gx - 1.5 * u, y: gy - 1.5 * u, width: sz + 3 * u, height: sz + 3 * u, fill: '#000', stroke: '#fff', 'stroke-width': 1 * u }, g); el('image', { href: pimg(gl), x: gx, y: gy, width: sz, height: sz, style: 'image-rendering:pixelated' }, g); }
      if (zoomed || CAPS.has(r.id) || goals.has(r.id) || r.id === S.sel || nbSel.has(r.id)) {
        const nm = el('text', { y: s * 0.85 + 12 * u + 3.2 * u * st.f * 0.8, 'font-size': 12 * u, 'text-anchor': 'middle', class: 'nm', 'stroke-width': 3.5 * u }, g);
        nm.textContent = r.n;
      }
    }
  }
  function popMarker(id, color) {
    if (!SPEED || S.skip) return;
    const u = upp(), c = el('circle', { cx: R[id].x, cy: R[id].y, r: 14 * u, fill: 'none', stroke: color, 'stroke-width': 5 * u }, gFx);
    c.animate([{ r: 14 * u, opacity: 1 }, { r: 46 * u, opacity: 0 }], { duration: 600 * S.spd });
    setTimeout(() => c.remove(), 650 * S.spd);
  }

  // ── UI ──
  function toast(msg, cls = '') {
    if (AUTO) { if (Q.has('verbose')) console.log('[toast]', msg); return; }
    const t = document.createElement('div'); t.className = 'toast ' + cls; t.textContent = msg; $('toasts').appendChild(t);
    setTimeout(() => t.remove(), 3200);
    while ($('toasts').children.length > 3) $('toasts').firstChild.remove();
  }
  const kingOf = (f, y) => { const k = (D.KINGS[f] || []).filter((k) => y >= k[0] && y <= k[1]); return k.length ? k[k.length - 1][2] : ''; };
  const men = (n) => (n >= 10 ? `${Math.floor(n / 10)}만${n % 10 ? ' ' + (n % 10) + '천' : ''}` : `${n}천`) + ' 명';
  function renderTop() {
    $('yearT').textContent = `${year()}년`;
    $('turnT').textContent = `${S.yi + 1}/${D.YEARS.length}턴`;
    $('grainT').textContent = S.grain;
    $('apT').innerHTML = `명령 <b>${S.ap}/${S.apMax}</b>`;
    $('apT').classList.toggle('zero', S.ap === 0);
    const sd = D.SIDES[S.P];
    $('goalT').innerHTML = `${fname(S.P)} ${kingOf(S.P, year())} · 목표 <b>${sd.goal}</b> · <b>${R[FAC[S.P].cap].n}</b> 사수`;
    renderAdvisor();
  }
  function advisorGen() { return Object.values(GEN).filter((g) => g.f === S.P && S.gl[g.id].st === 'ok').sort((a, b) => b.int - a.int)[0] || null; }
  function advice() {
    if (S.busy || S.over) return null;
    const P = S.P, cap = FAC[P].cap, mine = regionsOf(P);
    if (S.ap === 0) return { txt: '명령을 다 썼습니다. 턴을 넘기시지요', btn: '턴 종료', fn: () => endTurn() };
    for (const pl of S.pending) if (own(pl.to) === P) {
      const from = pickFrom(pl); if (!from) continue;
      const p = odds((S.reg[from].t + pl.add) * gmod(leader(from)), defEff(pl.to) * gmod(leader(pl.to)));
      if (p > 0.4 && S.grain >= 20) return { txt: `${R[pl.to].n}이 위험합니다 · ${pl.label} 공격 예고`, btn: '징병', fn: () => act('recruit', pl.to), focus: pl.to };
    }
    if (S.reg[cap].t <= 5 && S.grain >= 20) return { txt: `도읍 ${R[cap].n}의 병력이 적습니다`, btn: '징병', fn: () => act('recruit', cap), focus: cap };
    let worst = null;
    for (const id of mine) for (const n of NB[id]) { if (n.sea || own(n.id) === P || !hostile(own(n.id), P)) continue; const p = preview(n.id, id).p; if (p > 0.55 && (!worst || p > worst.p)) worst = { id, p, from: n.id }; }
    if (worst && S.grain >= 20) return { txt: `${R[worst.id].n}이 ${fname(own(worst.from))}에 노출 (적 승률 ${Math.round(worst.p * 100)}%)`, btn: '징병', fn: () => act('recruit', worst.id), focus: worst.id };
    let best = null; const goals = D.SIDES[P].wins.flat();
    for (const id of mine) { if (id === cap || S.reg[id].t < 3) continue; for (const n of NB[id]) { if (own(n.id) === P || !hostile(P, own(n.id))) continue; const p = preview(id, n.id).p; const sc = p + (goals.includes(n.id) ? 0.1 : 0); if (p >= 0.6 && (!best || sc > best.sc)) best = { sc, p, src: id, dst: n.id }; } }
    if (best) return { txt: `${R[best.dst].n} 공격 기회 · 승률 ${Math.round(best.p * 100)}% (${R[best.src].n}에서)`, btn: '공격', fn: () => { S.sel = best.dst; render(); openOdds(best.src, best.dst); }, focus: best.dst };
    if (S.grain < 20) return { txt: '곡식이 모자랍니다', btn: '둔전', fn: () => act('farm') };
    const fr = mine.filter((id) => NB[id].some((n) => !n.sea && own(n.id) !== P)).sort((a, b) => S.reg[b].t - S.reg[a].t)[0] || cap;
    return { txt: `전선의 ${R[fr].n}에 병력을 모으시지요`, btn: '징병', fn: () => act('recruit', fr), focus: fr };
  }
  function renderAdvisor() {
    const a = $('adv'); const ad = S && !S.over ? advice() : null;
    if (!ad) { a.classList.add('off'); return; }
    a.classList.remove('off');
    const g = advisorGen();
    a.innerHTML = `<img src="${g ? pimg(g) : pimg(genericGen(S.P))}"><span class="t"><b>${g ? g.name : '참모'}</b> ${ad.txt}</span><button id="advB">${ad.btn}</button>`;
    $('advB').onclick = (e) => { e.stopPropagation(); ad.fn(); };
    a.querySelector('.t').onclick = () => { if (ad.focus) { S.sel = ad.focus; S.mode = null; render(); flyVB(vbFor([ad.focus, ...NB[ad.focus].filter((n) => !n.sea).map((n) => n.id)]), 350); } };
  }
  function renderPanel() {
    const info = $('pInfo'), acts = $('pActs');
    acts.innerHTML = '';
    $('farmB').disabled = S.ap < 1 || S.busy;
    $('endB').disabled = S.busy;
    $('endB').classList.toggle('pulse', S.ap === 0 && !S.busy);
    const B = (label, sub, fn, dis, hot) => { const b = document.createElement('button'); b.className = 'act' + (hot ? ' hot' : ''); b.innerHTML = `${label}<small>${sub}</small>`; b.disabled = !!dis; b.onclick = fn; acts.appendChild(b); };
    if (!S.sel) {
      info.innerHTML = `<div class="tip">${S.busy ? '적이 움직이는 중…' : S.ap ? '성(숫자)을 눌러 명령하세요. 위의 참모 추천을 눌러도 됩니다.' : '명령을 다 썼습니다. <b>턴 종료</b>를 누르세요.'}</div>`;
      acts.innerHTML = '<div class="ph"></div>';
      return;
    }
    const id = S.sel, st = S.reg[id], r = R[id];
    const tags = [];
    if (CAPS.has(id)) tags.push('도읍');
    if (D.SIDES[S.P].wins.flat().includes(id) && st.o !== S.P) tags.push('목표');
    const gs = gensAt(id);
    info.innerHTML = `<div class="hl"><span class="sw" style="background:${fcolor(st.o)}"></span><b class="nm2">${r.n}</b><span class="tg">${fname(st.o)}${tags.length ? ' · ' + tags.join(' · ') : ''}</span><span class="nums">병 <b>${st.t}</b> · 성 <b>${st.f}</b>단${id === 'ansi' && S.ansi ? ' · 방어×2' : ''}</span></div>
      <div class="chips">${gs.length ? gs.map((g) => `<span class="gchip"><img src="${pimg(g)}">${g.name}<small>통${g.lead}</small></span>`).join('') : `<span class="none">${st.o === S.P ? '장수 없음 · 진군하면 장수가 따라간다' : leader(id).name + ' 수비'}</span>`}</div>`;
    const noAp = S.ap < 1 || S.busy;
    if (st.o === S.P) {
      if (S.mode === 'march') {
        info.querySelector('.chips').innerHTML = '<span class="none" style="color:#ff8a7a">밝은 점선 땅을 누르세요 · 아군 땅이면 이동</span>';
        B('취소', '진군 취소', () => { S.mode = null; render(); });
        return;
      }
      B('징병', '+5 · 곡식 20', () => act('recruit', id), noAp || S.grain < 20);
      B('축성', st.f >= 3 ? '최대' : '성 +1단 · 곡식 30', () => act('fort', id), noAp || S.grain < 30 || st.f >= 3);
      B('진군 ▶', st.t > 1 ? `병력 ${st.t - 1} 출정` : '병력 부족', () => { S.mode = 'march'; render(); flyVB(vbFor([id, ...NB[id].map((n) => n.id)]), 350); }, noAp || st.t < 2, true);
    } else {
      const srcs = NB[id].filter((n) => own(n.id) === S.P && S.reg[n.id].t > 1).map((n) => n.id);
      if (srcs.length) {
        srcs.sort((a, b) => preview(b, id).p - preview(a, id).p);
        for (const sx of srcs.slice(0, 3)) { const pv = preview(sx, id); B(`${R[sx].n}에서 공격`, `승률 ${Math.round(pv.p * 100)}%`, () => openOdds(sx, id), noAp, pv.p >= 0.5); }
      } else acts.innerHTML = `<div class="ph">${hostile(S.P, st.o) ? '붙어 있는 내 성에 병력이 있어야 공격할 수 있다' : fname(st.o) + '와는 지금 싸우지 않는다'}</div>`;
    }
  }
  function render() { renderTop(); drawCells(); drawLabels(); renderPanel(); document.documentElement.style.setProperty('--panelH', panelH() + 'px'); }

  async function onRegion(id) {
    if (S.mode === 'march' && S.sel) {
      if (id === S.sel) { S.mode = null; render(); return; }
      const t = targetsFrom(S.sel).find((n) => n.id === id);
      if (t) { if (own(id) === S.P) return act('move', S.sel, id); return openOdds(S.sel, id); }
      toast(`대상이 아닙니다 · ${R[S.sel].n}과 붙은 땅만 (취소하려면 [취소])`); return;
    }
    S.sel = id; S.mode = null; render();
    // keep the selection visible above the sheet
    const rc = svg.getBoundingClientRect(), sy = (R[id].y - vb.y) / upp(), sx = (R[id].x - vb.x) / upp();
    if (sy > rc.height - panelH() - 30 || sy < topH() + advH() + 20 || sx < 20 || sx > rc.width - 20) flyVB(vbFor([id, ...NB[id].filter((n) => !n.sea).map((n) => n.id)], { minW: vb.w }), 300);
  }

  function openOdds(src, dst) {
    const pv = preview(src, dst), d = S.reg[dst];
    const pct = Math.round(pv.p * 100);
    const mods = [];
    if (isSea(src, dst)) mods.push('바닷길 ×0.75');
    if (d.f) mods.push(`성곽 ${d.f}단 방어 ×${(1 + 0.35 * d.f).toFixed(2)}`);
    if (CAPS.has(dst)) mods.push('도읍 방어 ×1.25');
    mods.push(`통솔 보정 ${gmod(leader(src)).toFixed(2)} 대 ${gmod(leader(dst)).toFixed(2)}`);
    if (dst === 'ansi' && S.ansi) mods.push('안시성 결사항전 ×2');
    const war = !hostile(S.P, d.o) ? `<div class="warn">${fname(d.o)}와 전쟁이 시작된다</div>` : '';
    const la = leader(src), ld = leader(dst);
    $('sheetBox').innerHTML = `<div class="k">공격 · 명령 1</div>
      <div class="vs"><div class="side"><img class="pt" src="${pimg(la)}"><b>${R[src].n}</b><span>${la.name} · 병 ${pv.n}</span></div><div class="x">⚔</div><div class="side"><img class="pt" src="${pimg(ld)}"><b>${R[dst].n}</b><span>${ld.name} · 병 ${d.t}</span></div></div>
      <div class="big">${pct}%</div><div class="bar"><i style="width:${pct}%"></i></div>
      <div class="oddsline">이길 확률 · ${reasons(src, dst).join(' · ')} <button class="info" id="oInfo">ⓘ</button></div>
      <div class="formula" id="oF">전력 ${pv.A.toFixed(1)} 대 ${pv.D.toFixed(1)} · 확률 = 공² ÷ (공² + 방²)<br>${mods.join(' · ')}</div>${war}
      <div class="btns three"><button id="oNo">취소</button><button id="oGo">자동 전투</button><button class="go" id="oMan">직접 지휘</button></div>`;
    $('sheet').classList.add('show');
    $('oInfo').onclick = () => $('oF').classList.toggle('show');
    $('oNo').onclick = () => $('sheet').classList.remove('show');
    $('oGo').onclick = () => { $('sheet').classList.remove('show'); act('attack', src, dst); };
    $('oMan').onclick = () => { $('sheet').classList.remove('show'); act('attack', src, dst, true); };
  }
  // 위험한 출정 확인
  function riskOf(src, dst) {
    const P = S.P;
    if (src === FAC[P].cap) return `도읍 ${R[src].n}에 병력 1만 남습니다. ${R[src].n}을 잃으면 패배입니다.`;
    if (S.pending.some((pl) => pl.to === src)) return `${R[src].n}은 적의 공격이 예고된 곳입니다. 비우면 빼앗깁니다.`;
    const st = S.reg[src], keep = st.t; st.t = 1;
    let worst = 0, by = null;
    for (const n of NB[src]) { if (n.sea || n.id === dst || own(n.id) === P || !hostile(own(n.id), P)) continue; const p = preview(n.id, src).p; if (p > worst) { worst = p; by = n.id; } }
    st.t = keep;
    return worst > 0.75 && S.reg[by].t >= 8 ? `${R[src].n}을 비우면 ${R[by].n}의 적(병 ${S.reg[by].t})이 노립니다.` : null;
  }
  function confirmRisk(src, dst) {
    const msg = AUTO ? null : riskOf(src, dst);
    if (!msg) return Promise.resolve(true);
    return new Promise((res) => {
      $('sheetBox').className = 'box compact';
      $('sheetBox').innerHTML = `<div class="k">잠깐!</div><div class="warnbig">${msg}</div><div class="btns"><button id="cNo">취소</button><button class="go" id="cYes">그래도 출정</button></div>`;
      $('sheet').classList.add('show');
      const fin = (v) => { $('sheet').classList.remove('show'); $('sheetBox').className = 'box'; res(v); };
      $('cNo').onclick = () => fin(false); $('cYes').onclick = () => fin(true);
    });
  }

  async function animBattle(src, dst, color) {
    if (!SPEED || S.skip) return;
    const u = upp(), k = S.spd || 1;
    const p = el('path', { d: arrowPath(src, dst).d, fill: 'none', stroke: color, 'stroke-width': 6, 'stroke-linecap': 'round', 'vector-effect': 'non-scaling-stroke' }, gFx);
    const p2 = el('path', { d: arrowPath(src, dst).d, fill: 'none', stroke: '#000', 'stroke-width': 9, 'stroke-linecap': 'round', 'vector-effect': 'non-scaling-stroke', opacity: 0.5 }, gFx);
    gFx.insertBefore(p2, p);
    const len = p.getTotalLength(); for (const q of [p, p2]) { q.style.strokeDasharray = len; q.style.strokeDashoffset = len; q.animate([{ strokeDashoffset: len }, { strokeDashoffset: 0 }], { duration: 600 * k, fill: 'forwards' }); }
    await sleep(600 * k);
    const c = el('circle', { cx: R[dst].x, cy: R[dst].y, r: 10 * u, fill: 'none', stroke: color, 'stroke-width': 5 * u }, gFx);
    c.animate([{ r: 10 * u, opacity: 1 }, { r: 40 * u, opacity: 0 }], { duration: 400 * k });
    await sleep(380 * k);
    p.remove(); p2.remove(); c.remove();
  }

  async function act(kind, a, b, manual) {
    if (S.busy || S.over || S.ap < 1) return;
    if (kind === 'recruit') { S.grain -= 20; S.reg[a].t += 5; S.ap--; toast(`${R[a].n} 징병 +5`); }
    else if (kind === 'fort') { S.grain -= 30; S.reg[a].f++; S.ap--; toast(`${R[a].n} 성곽 ${S.reg[a].f}단`); }
    else if (kind === 'farm') { S.grain += 30; S.ap--; toast('둔전: 곡식 +30'); }
    else if ((kind === 'move' || kind === 'attack') && !(await confirmRisk(a, b))) { render(); return; }
    if (kind === 'move') { const n = S.reg[a].t - 1; S.reg[a].t = 1; S.reg[b].t += n; S.ap--; moveGen(a, b); S.sel = b; S.mode = null; toast(`${R[a].n} → ${R[b].n} 병력 ${n} 이동`); }
    else if (kind === 'attack') {
      if (S.ap < 1) return;
      const dOwner = own(b);
      if (!hostile(S.P, dOwner)) { if (dOwner === 'china') { S.warChina = true; if (S.allied && S.P === 'silla') { S.allied = false; toast('나당동맹이 깨졌다!', 'lose'); } else toast(`${S.chinaName}와 전쟁이 시작됐다`, 'lose'); } }
      S.ap--; S.busy = true; S.mode = null; render();
      await animBattle(a, b, fcolor(S.P));
      const res = await battle(a, b, manual);
      S.busy = false;
      if (res.win) { toast(`승리! ${R[b].n} 점령 (승률 ${Math.round(res.p * 100)}%)`, 'win'); S.sel = b; }
      else { toast(`패배… ${R[b].n} 공격 실패 (승률 ${Math.round(res.p * 100)}%)`, 'lose'); S.sel = a; }
    }
    render();
    checkEnd();
  }
  $('farmB').onclick = () => act('farm');
  $('endB').onclick = () => endTurn();

  // ── end conditions ──
  function checkEnd() {
    if (S.over) return true;
    const P = S.P, sd = D.SIDES[P];
    if (own(FAC[P].cap) !== P) return finish('lose');
    for (let i = 0; i < sd.wins.length; i++) if (sd.wins[i].every((id) => own(id) === P)) return finish('win', i);
    return false;
  }
  function finish(kind, wi) {
    S.over = { kind, wi, year: year(), turn: S.yi + 1 };
    const P = S.P, y = year();
    let title, sub, color;
    if (kind === 'win') {
      const wn = D.SIDES[P].winNames[wi];
      title = wi === 1 ? `${fname(P)}, ${y}년 장안 입성` : `${fname(P)}, ${y}년 ${wn}`;
      sub = wi === 1 ? `${S.chinaName}의 도읍 장안이 ${fname(P)} 깃발 아래 들어왔다.` : '세 나라가 하나의 깃발 아래 모였다.';
      color = '#2f6b45';
    } else if (kind === 'lose') {
      title = `${y}년, ${R[FAC[P].cap].n} 함락`; sub = `${fname(P)}의 도읍이 무너졌다.`; color = '#8e2f22';
    } else {
      title = `${fname(P)}, 668년을 넘기다`; sub = '정벌은 못 했지만 나라는 살아남았다.'; color = '#6b5a3a';
    }
    S.over.title = title;
    const r = { f: P, k: kind, w: wi ?? -1, y, t: S.yi + 1, b: S.won, l: S.lost, n: regionsOf(P).length, s: seed };
    console.log('[samguk] RESULT', JSON.stringify({ side: P, result: kind, win: wi ?? null, title, year: y, turns: S.yi + 1, battlesWon: S.won, battlesLost: S.lost, regions: r.n, seed }));
    if (!AUTO) showResult(r, true);
    return true;
  }
  function resultTitle(r) {
    const n = FAC[r.f].name;
    if (r.k === 'win') return r.w === 1 ? `${n}, ${r.y}년 장안 입성` : `${n}, ${r.y}년 삼한 통일`;
    if (r.k === 'lose') return `${r.y}년, ${n} 도읍 함락`;
    return `${n}, 668년을 넘기다`;
  }
  function showResult(r, mine) {
    const color = r.k === 'win' ? '#2f6b45' : r.k === 'lose' ? '#8e2f22' : '#6b5a3a';
    const url = location.origin + location.pathname + '?r=' + encodeURIComponent(btoa(JSON.stringify(r)));
    $('endBox').innerHTML = `<div class="card" style="background:linear-gradient(160deg,${color},#2a2521)">
      <div class="k">삼국 정벌 · ${r.k === 'win' ? '승리' : r.k === 'lose' ? '패배' : '생존'}</div>
      <h2>${resultTitle(r)}</h2>
      <div class="st"><span><b>${r.t}</b>턴</span><span><b>${r.b}</b>전투 승</span><span><b>${r.n}</b>개 지역</span></div>
      <div class="sub">598년에 시작해 ${r.y}년에 끝난 ${FAC[r.f].name}의 이야기</div></div>
      <div class="two">${mine ? '<button id="shareB">결과 공유</button><button id="againB" class="alt">다시 하기</button>' : '<button id="againB">나도 해보기</button><button id="shareB" class="alt">링크 복사</button>'}</div>
      <div id="shareMsg" style="text-align:center;font:600 12px Pretendard;color:#6b625a;margin-top:8px;min-height:16px"></div>`;
    $('endM').classList.add('show');
    $('againB').onclick = () => { location.href = location.pathname + (Q.has('seed') ? '?seed=' + Q.get('seed') : ''); };
    $('shareB').onclick = async () => {
      const text = `${resultTitle(r)} · ${r.t}턴, 전투 ${r.b}승 — 삼국 정벌`;
      try { if (navigator.share) { await navigator.share({ title: '삼국 정벌', text, url }); return; } } catch (e) { /* cancelled */ }
      try { await navigator.clipboard.writeText(text + '\n' + url); $('shareMsg').textContent = '링크를 복사했다'; } catch (e) { $('shareMsg').textContent = url; }
    };
  }

  // ── AI + invasions ──
  function pickFrom(pl) {
    if (own(pl.from) === pl.fac) return pl.from;
    const cands = REG.filter((r) => own(r.id) === pl.fac && NB[r.id].some((n) => n.id === pl.to));
    return cands.length ? cands[0].id : null;
  }
  async function runInvasion(pl) {
    let to = pl.to;
    let from = pickFrom(pl);
    if (!from || !hostile(pl.fac, own(to))) {
      // retarget: any hostile neighbour of a faction region near the planned area
      const alt = REG.filter((r) => own(r.id) === pl.fac).flatMap((r) => NB[r.id].filter((n) => hostile(pl.fac, own(n.id)) && (pl.victim ? own(n.id) === pl.victim : true)).map((n) => [r.id, n.id]));
      if (!alt.length) { toast(`${pl.label}: 진격로가 막혔다`); return; }
      [from, to] = alt[0];
    }
    S.reg[from].t += pl.add;
    if (pl.mult) S.reg[from].t = Math.round(S.reg[from].t);
    await enemyAttack(from, to, pl.label);
    if (pl.then && own(to) === pl.fac && S.reg[to].t > 3 && hostile(pl.fac, own(pl.then))) await enemyAttack(to, pl.then, pl.label);
  }
  async function enemyAttack(src, dst, label) {
    const af = own(src), df = own(dst);
    const pv = preview(src, dst);
    if (pv.n < 1) return;
    const mineInv = df === S.P || af === S.P;
    const k = S.spd || 1;
    if (SPEED && !S.skip && mineInv) { S.sel = null; render(); await flyVB(vbFor([src, dst], { bottom: Math.round(H() * 0.42), minW: 620 }), 400 * k); }
    if (mineInv || !S.skip) await animBattle(src, dst, fcolor(af));
    const manual = df === S.P ? await askDefend(src, dst, label || fname(af)) : false;
    const before = S.reg[dst].t;
    const res = await battle(src, dst, manual);
    const who = label || fname(af);
    if (df === S.P) {
      toast(res.win ? `${who}, ${R[dst].n} 함락!` : `${R[dst].n}에서 ${who}를 막아냈다`, res.win ? 'lose' : 'win');
      S.report.push(res.win ? { txt: `${R[dst].n} 함락 · ${who} · 병 −${before}`, id: dst, cls: 'lose' } : { txt: `${R[dst].n} 방어 성공 · 병 −${Math.max(0, before - S.reg[dst].t)}`, id: dst, cls: 'win' });
    } else if (!S.skip) toast(`${who} → ${R[dst].n}(${fname(df)}) ${res.win ? '점령' : '실패'}`);
    drawCells(); drawLabels();
    if (mineInv) popMarker(dst, res.win && df === S.P ? '#d81e1e' : '#7dff8a');
    await sleep(S.skip ? 0 : (mineInv ? 550 : 200) * k);
  }
  // AI income: a pool per turn, pushed to the most threatened frontier regions
  const GROW = { silla: 1.1, baekje: 1.1, goguryeo: 1.0, china: 1.0 };
  function grow(f) {
    const y = year(), ids = regionsOf(f);
    let rate = GROW[f];
    if (f === 'china') rate = S.chinaName === '수' ? 0.9 : y >= 626 ? 1.4 : 1.0;
    let pool = Math.round(ids.length * rate);
    if (own(FAC[f].cap) === f && S.reg[FAC[f].cap].t < 30) S.reg[FAC[f].cap].t += f === 'silla' ? 3 : 2;
    const threat = (id) => Math.max(0, ...NB[id].filter((n) => !n.sea && hostile(f, own(n.id))).map((n) => S.reg[n.id].t)) - S.reg[id].t;
    const front = ids.filter((id) => NB[id].some((n) => !n.sea && hostile(f, own(n.id)))).sort((a, b) => threat(b) - threat(a));
    if (!front.length) return;
    for (const id of front) { if (pool <= 0) break; S.reg[id].t += 1; pool--; }
    S.reg[front[0]].t += Math.max(0, pool);
  }
  const AGGR = { silla: 0.45, baekje: 0.45, goguryeo: 0.4, china: 0.3 };
  async function aiFaction(f) {
    if (!regionsOf(f).length) return;
    grow(f); aiPlaceGenerals(f);
    let best = null;
    for (const id of regionsOf(f)) {
      const st = S.reg[id]; if (st.t < 5) continue;
      for (const n of NB[id]) {
        if (!hostile(f, own(n.id)) || n.sea) continue;
        const p = preview(id, n.id).p;
        // keep the capital garrisoned
        if (id === FAC[f].cap && st.t < 14) continue;
        const score = p + (own(n.id) === S.P ? 0.05 : 0) + (CAPS.has(n.id) ? 0.1 : 0);
        if (p >= 0.62 && (!best || score > best.s)) best = { s: score, src: id, dst: n.id };
      }
    }
    if (best && rng() < AGGR[f]) await enemyAttack(best.src, best.dst);
  }

  // ── events ──
  const mul = (f, m) => { for (const id of regionsOf(f)) S.reg[id].t = Math.max(1, Math.round(S.reg[id].t * m)); };
  const plan = (o) => S.pending.push(o);
  const isP = (f) => S.P === f;
  const EVENTS = [
    { y: 598, ph: 'start', t: '수 문제의 1차 원정', real: '598년 영양왕이 말갈병 1만여 명으로 요서를 먼저 쳤다. 수 문제가 30만 대군으로 반격했지만 장마와 역병, 풍랑에 물러났다.',
      game: () => (isP('goguryeo') ? '이번 턴 끝, 영주의 수군이 요동성을 친다. 빨간 화살표를 보라.' : '수와 고구려가 요동에서 맞붙는다. 고구려의 눈이 서쪽에 쏠린다.'),
      apply: () => plan({ fac: 'china', from: 'yeongju', to: 'yodong', add: 2, label: '수 문제군' }) },
    { y: 607, ph: 'start', t: '돌궐 장막의 마주침', real: '607년 수 양제가 돌궐 계민가한의 장막에서 고구려 사신과 마주치고, 영양왕의 입조를 요구했다.',
      game: () => '수가 전쟁을 준비한다. 영주·동래 병력 +6.', apply: () => { for (const id of ['yeongju', 'donglai']) if (own(id) === 'china') S.reg[id].t += 6; } },
    { y: 612, ph: 'start', t: '수 양제 113만 대군', real: '612년 수 양제가 113만여 명의 군대로 고구려를 쳤다. 요동성은 끝내 떨어지지 않았다.',
      game: () => (isP('goguryeo') ? '이번 턴 끝, 수 대군이 요동성을, 수군이 바다 건너 평양을 친다. 지금 대비하라.' : '수 대군이 고구려를 친다. 고구려가 피를 흘릴수록 남쪽이 가벼워진다.'),
      apply: () => { plan({ fac: 'china', from: 'yeongju', to: 'yodong', add: 26, label: '수 양제 대군', then: 'ansi', victim: 'goguryeo' }); plan({ fac: 'china', from: 'donglai', to: 'pyongyang', add: 4, label: '수군', victim: 'goguryeo' }); } },
    { y: 612, ph: 'end', t: '살수 대첩', real: '을지문덕이 우중문·우문술의 별동대 30만 5천 명을 살수에서 무찔렀다. 요동으로 살아 돌아간 자는 2,700명이었다.',
      game: () => (isP('goguryeo') ? '수 전 지역 병력 절반. 서쪽 문이 열렸다.' : '수 전 지역 병력 절반. 고구려도 지쳤다: 고구려 병력 -20%.'),
      apply: () => { mul('china', 0.5); if (!isP('goguryeo')) mul('goguryeo', 0.8); } },
    { y: 614, ph: 'start', t: '수의 몰락', real: '613년 양현감의 반란으로 수 양제가 철군했고, 614년 세 번째 원정도 성과 없이 끝났다.',
      game: () => '수 전 지역 병력 -30%. 중원이 흔들린다.', apply: () => mul('china', 0.7) },
    { y: 618, ph: 'start', t: '당의 건국', real: '618년 수가 무너지고 이연(당 고조)이 당을 세웠다. 같은 해 고구려에서는 영류왕이 즉위했다.',
      game: () => '중원 병력 절반, 이제부터 상대는 당. 당은 해마다 강해진다. 장안을 노린다면 지금이다.',
      apply: () => { mul('china', 0.5); S.chinaName = '당'; } },
    { y: 622, ph: 'start', t: '꿈을 산 누이', scene: true, pics: ['kimyusin', 'munhui', 'kimchunchu'],
      real: '삼국유사에 따르면 김유신의 누이 문희가 언니 보희의 꿈을 비단 치마로 사고, 김유신이 일부러 김춘추의 옷고름을 밟아 문희와 맺어 주었다. 문희는 훗날 문명왕후, 아들 법민은 문무왕이 된다.',
      game: () => (isP('silla') ? '' : '신라의 두 기둥이 손을 잡았다: 김유신·김춘추가 일찍 신라에 합류하고 금성 +4.'),
      apply: () => { if (!isP('silla')) sistersBond('ai'); } },
    { y: 626, ph: 'start', t: '당 태종 즉위', real: '626년 현무문의 변으로 이세민이 권력을 잡아 당 태종이 되었다.',
      game: () => '당 국경 병력이 이제 해마다 두 배로 는다.', apply: () => {} },
    { y: 631, ph: 'start', t: '천리장성', real: '631년 고구려가 부여성에서 비사성까지 천리장성을 쌓기 시작했다. 공사는 16년 걸렸다.',
      game: () => '부여성·신성·요동성·안시성·비사성 성곽 ▲+1 (고구려 땅일 때).',
      apply: () => { for (const id of ['buyeo', 'sinseong', 'yodong', 'ansi', 'bisa']) if (own(id) === 'goguryeo') S.reg[id].f = Math.min(3, S.reg[id].f + 1); } },
    { y: 642, ph: 'start', t: '연개소문의 정변', real: '642년 연개소문이 영류왕을 죽이고 보장왕을 세워 권력을 잡았다.',
      game: () => (isP('goguryeo') ? '강한 손: 매 턴 명령 4번. 대신 당이 이를 간다(당 국경 +5).' : '고구려가 강경해진다: 평양·요동성 +4, 당 국경 +5.'),
      apply: () => { if (isP('goguryeo')) { S.apMax = 4; S.ap = 4; } else { for (const id of ['pyongyang', 'yodong']) if (own(id) === 'goguryeo') S.reg[id].t += 4; } for (const id of ['yeongju', 'donglai']) if (own(id) === 'china') S.reg[id].t += 5; } },
    { y: 642, ph: 'start', t: '대야성 함락', real: '642년 백제 의자왕이 신라 서쪽 40여 성을 빼앗고, 장군 윤충이 대야성을 함락했다.',
      game: () => (own('daegaya') === 'silla' ? (isP('silla') ? '대가야 땅을 백제에 잃는다. 백제가 이를 갈았다.' : isP('baekje') ? '대가야 땅이 백제로 넘어온다 (+6).' : '대가야 땅이 백제로 넘어간다.') : '이번 판에서 대가야는 이미 신라 땅이 아니다. 영향 없음.'),
      apply: () => { if (own('daegaya') === 'silla') { S.reg.daegaya.o = 'baekje'; S.reg.daegaya.t = 6; S.reg.daegaya.f = 0; } } },
    { y: 645, ph: 'start', t: '당 태종의 친정', real: '645년 당 태종이 직접 요동으로 와 요동성을 함락했지만, 안시성은 88일을 버텨 당군을 돌려보냈다.',
      game: () => (isP('goguryeo') ? '이번 턴 끝, 당 대군이 요동성과 안시성을 친다. 안시성은 이번 해 방어 ×2.' : '당 대군이 고구려 요동을 친다. 안시성은 이번 해 방어 ×2.'),
      apply: () => { S.ansi = true; plan({ fac: 'china', from: 'yeongju', to: 'yodong', add: 24, label: '당 태종군', then: 'ansi', victim: 'goguryeo' }); } },
    { y: 645, ph: 'end', t: '토산이 무너지다', real: '안시성 앞에 당군이 쌓은 흙산이 무너지자 고구려군이 이를 빼앗았다. 당 태종은 추위 속에 철군했다.',
      game: () => '당 국경 병력 -30%.', apply: () => { S.ansi = false; for (const id of regionsOf('china')) if (NB[id].some((n) => own(n.id) !== 'china')) S.reg[id].t = Math.max(1, Math.round(S.reg[id].t * 0.7)); } },
    { y: 648, ph: 'start', t: '나당동맹', real: '648년 신라 김춘추가 당 태종을 만나 군사 동맹을 맺었다.',
      game: () => (isP('silla') ? `당과 동맹: 당은 신라를 치지 않고, 매 턴 북쪽 국경에 원군 +${S.bond === 'full' ? '5 (김춘추의 외교)' : '3'}.` : isP('baekje') ? '신라 뒤에 당이 섰다. 이제 당도 백제의 적이다.' : '신라 뒤에 당이 섰다. 신라에 매 턴 원군.'),
      apply: () => { S.allied = true; if (isP('silla')) S.warChina = false; } },
    { y: 660, ph: 'start', t: '백제 멸망', real: '660년 소정방의 당군 13만과 김유신의 신라군 5만이 사비성을 함락했다. 황산벌에서는 계백의 5천 결사대가 맞섰다.',
      game: () => {
        if (own('sabi') !== 'baekje') return '이번 판의 사비는 이미 백제 손에 없다. 역사는 다르게 흘렀다.';
        if (isP('baekje')) return '이번 턴 끝, 당 수군이 바다 건너 사비를, 신라군이 국경을 친다. 버텨라.';
        if (isP('silla')) return '당군 상륙: 백제 전역 병력 -60%. 지금 사비를 쳐라.';
        return '백제 땅이 신라와 당으로 넘어간다.';
      },
      apply: () => {
        if (own('sabi') !== 'baekje') return;
        if (isP('baekje')) { plan({ fac: 'china', from: 'donglai', to: 'sabi', add: 14, label: '소정방 수군', victim: 'baekje' }); const s = REG.find((r) => own(r.id) === 'silla' && NB[r.id].some((n) => own(n.id) === 'baekje')); if (s) { const t = NB[s.id].find((n) => own(n.id) === 'baekje'); plan({ fac: 'silla', from: s.id, to: t.id, add: 8, label: '김유신군', victim: 'baekje' }); } }
        else if (isP('silla')) mul('baekje', 0.4);
        else for (const id of regionsOf('baekje')) { S.reg[id].o = ['sabi', 'ungjin'].includes(id) ? 'china' : 'silla'; }
      } },
    { y: 662, ph: 'start', t: '사수 전투', real: '662년 연개소문이 사수에서 당 장수 방효태의 군대를 전멸시켰다.',
      game: () => '당 전 지역 병력 -30%.', apply: () => mul('china', 0.7) },
    { y: 666, ph: 'start', t: '남생의 투항', real: '연개소문이 죽은 뒤 맏아들 남생이 동생들에게 밀려 666년 국내성을 들고 당에 투항했다.',
      game: () => (own('gungnae') === 'goguryeo' ? (isP('goguryeo') ? '국내성이 당으로 넘어간다. 명령은 다시 3번.' : '고구려의 국내성이 당으로 넘어간다.') : '이번 판의 국내성은 고구려 땅이 아니다. 영향 없음.'),
      apply: () => { if (own('gungnae') === 'goguryeo') S.reg.gungnae.o = 'china'; if (isP('goguryeo')) { S.apMax = 3; S.ap = Math.min(S.ap, 3); } } },
    { y: 668, ph: 'end', t: '668년', real: '668년 나당연합군에 평양성이 함락되며 고구려가 무너졌다.',
      game: () => `이번 판의 ${fname(S.P)}는 끝까지 살아남았다.`, apply: () => {} },
  ];

  function showEvent(ev) {
    if (ev.scene && isP('silla')) return AUTO ? (sistersBond('full'), Promise.resolve()) : sistersScene();
    return new Promise((res) => {
      const g = ev.game();
      ev.apply();
      if (AUTO) { if (Q.has('verbose')) console.log('[event]', year(), ev.t, '|', g); res(); return; }
      $('eventBox').innerHTML = `<div class="k">${year()}년 · 역사 카드</div><h2>${ev.t}</h2>${ev.pics ? `<div class="pics">${ev.pics.map((p) => `<img src="portraits/${p}.png" alt="">`).join('')}</div>` : ''}
        <div class="line"><b>실제 역사</b><span>${ev.real}</span></div>
        <div class="line g"><b>이번 판</b><span>${g}</span></div><button id="evOk">계속</button>`;
      $('eventM').classList.add('show');
      $('evOk').onclick = () => { $('eventM').classList.remove('show'); render(); res(); };
    });
  }
  // ── 김유신·김춘추와 두 누이 (삼국유사 기이 「태종춘추공」) ──
  function sistersBond(kind) {
    const at = own('geumseong') === 'silla' ? 'geumseong' : regionsOf('silla')[0];
    if (!at) return;
    for (const id of ['kimyusin', 'kimchunchu']) if (S.gl[id].st === 'wait') { S.gl[id].st = 'ok'; S.gl[id].loc = at; }
    if (kind === 'ai') { S.reg[at].t += 4; S.bond = 'ai'; return; }
    S.bond = kind;
    if (kind === 'full') { S.apMax = Math.max(S.apMax, 4); S.ap = S.apMax; }
    else S.grain += 20;
  }
  const PN = { kimyusin: '김유신', kimchunchu: '김춘추', bohui: '보희', munhui: '문희', seondeok: '선덕왕' };
  function sistersScene() {
    return new Promise((done) => {
      const box = $('eventBox'); $('eventM').classList.add('show');
      const step = (n, title, a, b, lines, choices) => {
        box.innerHTML = `<div class="k">622년 · 신라 이야기 ${n}/5</div><h2>${title}</h2>${n === 4 ? '<div class="src">삼국유사 기록 · 선덕왕 즉위는 632년</div>' : ''}
          <div class="duo"><div><img src="portraits/${a}.png" alt=""><span>${PN[a]}</span></div><i>${b ? '·' : ''}</i>${b ? `<div><img src="portraits/${b}.png" alt=""><span>${PN[b]}</span></div>` : ''}</div>
          <div class="blog scene" id="scLog"></div><div class="bbtns" id="scBtns"></div>`;
        const log = $('scLog');
        const say = async (ls) => { for (const l of ls) { const d = document.createElement('div'); d.innerHTML = l; log.appendChild(d); await sleep(260); } };
        return say(lines).then(() => new Promise((pick) => {
          const bt = $('scBtns');
          choices.forEach(([label, val], i) => { const x = document.createElement('button'); x.className = 'rb' + (i === 0 ? ' go' : ''); x.textContent = label; x.onclick = () => pick({ val, say }); bt.appendChild(x); });
        }));
      };
      const finish = (kind, title, lines) => {
        sistersBond(kind);
        box.innerHTML = `<div class="k">622년 · 신라 이야기 5/5</div><h2>${title}</h2>
          <div class="duo">${(kind === 'full' ? ['kimyusin', 'munhui', 'kimchunchu'] : ['kimyusin', 'kimchunchu']).map((p) => `<div><img src="portraits/${p}.png" alt=""><span>${PN[p]}</span></div>`).join('')}</div>
          <div class="blog scene">${lines.map((l) => `<div>${l}</div>`).join('')}</div>
          <div class="line g"><b>이번 판</b><span>${kind === 'full' ? '김유신·김춘추가 지금 금성에 합류. <b>매 턴 명령 4번</b>, 훗날 나당동맹 원군 +5.' : '김유신·김춘추가 지금 금성에 합류, 곡식 +20. (역사대로였다면 명령이 하나 더 늘었다)'}</span></div>
          <button id="evOk">계속</button>`;
        $('evOk').onclick = () => { $('eventM').classList.remove('show'); render(); done(); };
      };
      (async () => {
        await step(1, '꿈 사고팔기', 'bohui', 'munhui', [
          '<b>보희</b>: 꿈에 서악에 올라 오줌을 누었더니, 서울(경주)이 온통 잠겼어.',
          '<b>문희</b>: 언니, 그 꿈 나한테 팔아.',
        ], [['비단 치마를 주고 꿈을 산다', 1]]);
        let r = await step(2, '옷고름', 'kimyusin', 'kimchunchu', [
          '열흘 뒤 정월 오기일. 김유신이 집 앞에서 김춘추와 축국(공차기)을 한다.',
          '공이 춘추의 발치로 굴러간다. 지금이다.',
        ], [['춘추의 옷고름을 밟는다', 'hist'], ['그냥 공만 찬다', 'alt']]);
        if (r.val === 'alt') {
          await r.say(['<b>김유신</b>의 슛! 공이 담장을 넘어 이웃집 장독을 깼다.', '<b>김춘추</b>: 오늘 공 참 잘 차시오. (옷은 멀쩡히, 집으로 돌아갔다)']);
          await sleep(900);
          return finish('alt', '축국 명수 김유신', ['신라 축국 대회는 김유신의 승리.', '두 사람은 여전히 좋은 공차기 친구다.']);
        }
        await r.say(['툭. 춘추의 옷고름이 떨어졌다.', '<b>김유신</b>: 우리 집에 들어가 꿰매고 가시오.']);
        await sleep(700);
        r = await step(3, '누가 꿰매나', 'bohui', 'munhui', [
          '<b>보희</b>: 어찌 사소한 일로 귀공자를 가까이하겠습니까.',
          '언니는 사양했다. 바늘은 누가 드나?',
        ], [['문희가 꿰맨다', 'hist'], ['보희를 다시 설득한다', 'alt']]);
        if (r.val === 'alt') {
          await r.say(['<b>김유신</b>: 누님, 한 땀만…', '<b>보희</b>가 마지못해 꿰맸다. 옷고름이 너무 단단히 붙어 춘추는 다시 올 핑계가 없었다.']);
          await sleep(900);
          return finish('alt', '너무 튼튼한 바느질', ['춘추의 옷고름은 백 년을 간다.', '그런데 이야기는 여기서 끝났다.']);
        }
        await r.say(['<b>문희</b>가 옷고름을 꿰맸다. 이후 춘추가 자주 드나들었다.']);
        await sleep(700);
        r = await step(4, '남산의 연기', 'seondeok', 'kimchunchu', [
          '문희가 아이를 가졌다. <b>김유신</b>: 부모 몰래 아이를 가졌으니 누이를 태우겠다!',
          '마당에 장작이 쌓이고, 연기가 오른다.',
          '남산에 행차하던 <b>선덕왕</b>이 연기를 보고 사연을 들었다.',
          '<b>선덕왕</b>: (춘추를 보며) 네가 한 짓이냐?',
        ], [['얼굴이 붉어진다', 'hist'], ['모른 척한다', 'alt']]);
        if (r.val === 'alt') { await r.say(['<b>선덕왕</b>: 그럼 장작을 더 쌓으라 할까?', '…춘추의 얼굴이 결국 붉어졌다.']); await sleep(500); }
        await r.say(['<b>선덕왕</b>: 어서 가서 구하라. 서둘러 혼인시켜라.']);
        await sleep(900);
        finish('full', '두 기둥이 한 집안으로', [
          '문희는 훗날 문명왕후가 되고, 아들 법민(626년생)은 문무왕이 된다.',
          '김유신과 김춘추, 신라의 두 기둥이 한 집안이 되었다.',
        ]);
      })();
    });
  }
  async function runEvents(ph) {
    for (const ev of EVENTS) if (ev.y === year() && ev.ph === ph && !S.over) { await showEvent(ev); render(); if (checkEnd()) return; }
  }

  async function endTurn() {
    if (S.busy || S.over) return;
    S.busy = true; S.sel = null; S.mode = null; S.report = []; S.spd = 1; S.skip = false; render();
    if (!AUTO) $('ebar').classList.add('show');
    const pend = S.pending; S.pending = [];
    for (const pl of pend) { await runInvasion(pl); if (checkEnd()) return ebarOff(); }
    const order = ['china', 'goguryeo', 'baekje', 'silla'].filter((f) => f !== S.P);
    for (const f of order) { await aiFaction(f); if (checkEnd()) return ebarOff(); }
    if (S.allied) { const s = REG.find((r) => own(r.id) === 'silla' && NB[r.id].some((n) => own(n.id) === 'goguryeo' || own(n.id) === 'baekje')); if (s) S.reg[s.id].t += S.bond === 'full' ? 5 : 3; }
    ebarOff();
    await runEvents('end'); if (S.over) return;
    if (S.yi >= D.YEARS.length - 1) { render(); finish('survive'); return; }
    S.yi++;
    const n = regionsOf(S.P).length, inc = 10 + 3 * n;
    S.grain += inc; S.ap = S.apMax; S.busy = false;
    syncGenerals();
    render();
    if (!AUTO) await jump('home', 450);
    await runEvents('start');
    await showReport(inc);
    render();
  }
  function ebarOff() { $('ebar').classList.remove('show'); }
  $('ebFast').onclick = () => { if (S) { S.spd = 0.45; $('ebFast').classList.add('on'); } };
  $('ebSkip').onclick = () => { if (S) { S.skip = true; ebarOff(); } };
  function showReport(inc) {
    if (AUTO) return Promise.resolve();
    const lines = S.report.slice(0, 5);
    return new Promise((res) => {
      $('eventBox').innerHTML = `<div class="k">${year()}년 · 지난 턴 보고</div><h2>${lines.length ? (lines.some((l) => l.cls === 'lose') ? '성을 잃었습니다' : '모두 지켜냈습니다') : '조용한 한 해였습니다'}</h2>
        <div class="rep">${lines.map((l, i) => `<button class="rl ${l.cls}" data-i="${i}">${l.txt}<span>보기 ›</span></button>`).join('')}
        <div class="rl note">곡식 +${inc} · 명령 ${S.apMax}번 충전</div></div><button id="evOk">계속</button>`;
      $('eventM').classList.add('show');
      const fin = () => { $('eventM').classList.remove('show'); res(); };
      $('evOk').onclick = fin;
      $('eventBox').querySelectorAll('.rl[data-i]').forEach((b) => (b.onclick = () => { const id = lines[+b.dataset.i].id; fin(); S.sel = id; render(); flyVB(vbFor([id, ...NB[id].filter((n) => !n.sea).map((n) => n.id)]), 400); }));
    });
  }

  // ── intro ──
  function intro() {
    newGame('goguryeo'); S.busy = true; render(); fit(...VIEWS.liao);
    const box = $('sides');
    for (const f of ['goguryeo', 'silla', 'baekje']) {
      const b = document.createElement('button'); b.dataset.side = f;
      b.innerHTML = `<span class="sw" style="background:${FAC[f].color}"></span><span class="nm">${FAC[f].name}</span><span class="pt">${D.SIDES[f].pitch}</span>`;
      b.onclick = () => start(f);
      box.appendChild(b);
    }
  }
  async function start(f) {
    $('intro').classList.remove('show');
    newGame(f); syncGenerals();
    render(); jump('home');
    await runEvents('start');
    render();
  }

  // ── autoplay bot (debug) ──
  function botTurnActions() {
    const P = S.P, goals = D.SIDES[P].wins.flat();
    // BFS distance to nearest goal not owned
    const dist = {}; const qd = goals.filter((g) => own(g) !== P); qd.forEach((g) => (dist[g] = 0));
    for (let i = 0; i < qd.length; i++) for (const n of NB[qd[i]]) if (dist[n.id] == null) { dist[n.id] = dist[qd[i]] + 1; qd.push(n.id); }
    let guard = 10;
    for (const pl of S.pending) if (own(pl.to) === P && S.ap > 0 && S.grain >= 20 && (pl.to === FAC[P].cap || rng() < 0.5)) { S.ap--; S.grain -= 20; S.reg[pl.to].t += 5; }
    while (S.ap > 0 && !S.over && guard--) {
      let best = null;
      for (const id of regionsOf(P)) for (const n of NB[id]) {
        if (own(n.id) === P || !hostile(P, own(n.id))) continue;
        const pv = preview(id, n.id); if (pv.n < 2) continue;
        const sc = pv.p - (dist[n.id] ?? 9) * 0.03;
        if (pv.p >= 0.6 && (!best || sc > best.sc)) best = { sc, a: id, b: n.id };
      }
      if (best && best.a !== FAC[P].cap) { S.ap--; fight(best.a, best.b); if (checkEnd()) return; continue; }
      // reinforce front region closest to goal
      const front = regionsOf(P).filter((id) => NB[id].some((n) => own(n.id) !== P)).sort((a, b) => (dist[a] ?? 9) - (dist[b] ?? 9));
      const tgt = own(FAC[P].cap) === P && S.reg[FAC[P].cap].t < 8 ? FAC[P].cap : front[0];
      if (S.grain >= 20 && tgt) { S.ap--; S.grain -= 20; S.reg[tgt].t += 5; continue; }
      S.ap--; S.grain += 30;
    }
  }
  async function autoplay(side, sd) {
    if (sd != null) seed = sd;
    newGame(side); syncGenerals();
    for (const ev of EVENTS) if (ev.y === year() && ev.ph === 'start') { ev.game(); ev.apply(); }
    while (!S.over) {
      botTurnActions(); if (S.over) break;
      await endTurn();
    }
    return S.over;
  }

  // ── debug panel / forced endings ──
  function forceEnd(kind) {
    if (!S) newGame(Q.get('side') || 'goguryeo');
    const P = S.P;
    if (kind === 'lose') { S.reg[FAC[P].cap].o = P === 'china' ? 'silla' : 'china'; }
    else if (kind === 'china') S.reg.changan.o = P;
    else for (const id of D.SIDES[P].wins[0]) S.reg[id].o = P;
    render(); checkEnd();
  }
  if (DEBUG && !AUTO) {
    const d = $('dbg'); d.style.display = 'flex';
    d.innerHTML = `<button data-k="unify">삼한통일</button><button data-k="china">장안</button><button data-k="lose">도읍함락</button><button data-k="ap">명령+3</button><button data-k="evt">다음해</button>`;
    d.onclick = (e) => { const k = e.target.dataset.k; if (!k || !S) return; if (k === 'ap') { S.ap += 3; S.grain += 100; render(); } else if (k === 'evt') endTurn(); else forceEnd(k); };
    console.log('[samguk] debug on, seed', seed);
  }

  // ── boot ──
  window.__game = { get S() { return S; }, R, syncGenerals, render, leader, GEN, forceEnd, endTurn, act, preview, autoplay, start };
  if (Q.has('r')) {
    try { const r = JSON.parse(atob(decodeURIComponent(Q.get('r')))); $('intro').classList.remove('show'); newGame(r.f in D.SIDES ? r.f : 'goguryeo'); render(); jump('home'); showResult(r, false); } catch (e) { intro(); }
  } else if (AUTO) {
    $('intro').classList.remove('show');
    (async () => {
      const sides = Q.get('side') ? [Q.get('side')] : ['goguryeo', 'silla', 'baekje'];
      const runs = +Q.get('runs') || 1, base = seed, summary = {};
      for (const side of sides) {
        summary[side] = {};
        for (let i = 0; i < runs; i++) {
          seed = base + i; const o = await autoplay(side);
          const k = o.kind + (o.wi != null ? o.wi : '');
          summary[side][k] = (summary[side][k] || 0) + 1;
        }
      }
      console.log('[samguk] AUTOPLAY SUMMARY', JSON.stringify(summary));
      render(); jump('home');
    })();
  } else {
    intro();
    const sd = Q.get('side');
    if (sd in D.SIDES && Q.get('force')) { $('intro').classList.remove('show'); newGame(sd); render(); jump('home'); forceEnd(Q.get('force')); }
    else if (sd in D.SIDES) start(sd);
  }
})();
