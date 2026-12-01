// 삼국 정벌 v4 — original pixel art drawn in code (EGA 16 colours). No KOEI assets.
(() => {
  'use strict';
  const EGA = { k: '#000000', b: '#0000AA', g: '#00AA00', c: '#00AAAA', r: '#AA0000', m: '#AA00AA', br: '#AA5500', lg: '#AAAAAA', dg: '#555555', lb: '#5555FF', lgn: '#55FF55', lc: '#55FFFF', lr: '#FF5555', lm: '#FF55FF', y: '#FFFF55', w: '#FFFFFF' };
  const KCOL = { goguryeo: ['#AA0000', '#FF5555'], silla: ['#AA5500', '#FFFF55'], baekje: ['#0000AA', '#5555FF'], china: ['#AA00AA', '#FF55FF'] };
  const hash = (s) => { let h = 2166136261; for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
  const cache = {};

  // generic general portrait: 32×32, kingdom helmet colours, varied by name
  function face(g) {
    const key = 'f:' + (g.id || g.name) + ':' + g.f;
    if (cache[key]) return cache[key];
    const h = hash(g.id || g.name);
    const [dark, light] = KCOL[g.f] || ['#555555', '#AAAAAA'];
    const cv = document.createElement('canvas'); cv.width = 32; cv.height = 32;
    const x = cv.getContext('2d');
    const P = (a, b, w, hh, c) => { x.fillStyle = c; x.fillRect(a, b, w, hh); };
    P(0, 0, 32, 32, '#000');
    for (let yy = 0; yy < 32; yy++) for (let xx = (yy & 1); xx < 32; xx += 2) if ((xx + yy * 3 + (h & 7)) % 4 === 0) P(xx, yy, 1, 1, dark);
    const skin = ['#FFAA55', '#E8A070', '#D89060'][h % 3];
    P(8, 23, 16, 9, dark); P(6, 26, 20, 6, dark); P(10, 23, 12, 2, light); P(14, 25, 4, 7, EGA.lg); // armour
    P(10, 10, 12, 13, skin); P(10, 20, 12, 3, '#C07840'); // face
    P(12, 14, 3, 2, '#000'); P(17, 14, 3, 2, '#000'); P(12, 13, 3, 1, '#552200'); P(17, 13, 3, 1, '#552200');
    P(15, 16, 2, 2, '#C07840');
    const beard = (h >> 3) % 4;
    if (beard === 1) { P(11, 20, 10, 4, '#222'); P(13, 24, 6, 2, '#222'); }
    else if (beard === 2) { P(12, 19, 8, 1, '#222'); P(11, 20, 2, 3, '#222'); P(19, 20, 2, 3, '#222'); }
    else if (beard === 3) { P(13, 20, 6, 6, '#DDDDDD'); }
    P(14, 19, 4, 1, '#550000');
    const helm = (h >> 6) % 3;
    if (helm === 0) { P(8, 5, 16, 6, light); P(7, 9, 18, 2, dark); P(15, 1, 2, 4, EGA.y); P(14, 0, 4, 2, EGA.lr); }
    else if (helm === 1) { P(9, 4, 14, 7, dark); P(9, 4, 14, 1, light); P(8, 10, 16, 1, light); P(6, 6, 3, 2, light); P(23, 6, 3, 2, light); }
    else { P(9, 6, 14, 5, '#555555'); P(8, 9, 16, 2, light); P(12, 3, 8, 3, dark); P(15, 0, 2, 3, light); }
    return (cache[key] = cv.toDataURL());
  }
  const pimg = (g) => (g.p ? `portraits/${g.id}.png` : face(g));

  // tiny banner + soldiers sprite for battle units, drawn straight onto a canvas
  function unitSprite(ctx, cx, cy, s, colors, isChief, flash) {
    const u = Math.max(1, Math.round(s / 16));
    const P = (a, b, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(Math.round(cx + a * u), Math.round(cy + b * u), Math.ceil(w * u), Math.ceil(h * u)); };
    const [dark, light] = colors;
    // banner pole + flag
    P(-7, -9, 1, 13, '#FFFFFF');
    P(-6, -9, 7, 5, '#000'); P(-6, -9, 6, 4, light); P(-6, -9, 6, 1, '#FFFFFF');
    if (isChief) { P(-4, -8, 2, 2, '#FFFF55'); }
    // three soldiers
    for (const [ox, oy] of [[-3, 0], [1, -1], [4, 1]]) {
      P(ox, oy - 2, 2, 2, '#FFAA55'); P(ox, oy - 3, 2, 1, dark);
      P(ox - 1, oy, 4, 3, dark); P(ox, oy, 2, 1, light);
      P(ox, oy + 3, 1, 2, '#555555'); P(ox + 1, oy + 3, 1, 2, '#555555');
      P(ox + 3, oy - 4, 1, 7, '#AAAAAA');
    }
    if (flash) { ctx.fillStyle = 'rgba(255,255,255,.7)'; ctx.fillRect(cx - 8 * u, cy - 10 * u, 16 * u, 16 * u); }
  }
  function castleSprite(ctx, cx, cy, s, main) {
    const u = Math.max(1, Math.round(s / 16));
    const P = (a, b, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(Math.round(cx + a * u), Math.round(cy + b * u), Math.ceil(w * u), Math.ceil(h * u)); };
    P(-7, -2, 14, 7, '#AAAAAA'); for (let i = -7; i < 7; i += 3) P(i, -4, 2, 2, '#AAAAAA');
    P(-7, -2, 14, 1, '#FFFFFF'); P(-1, 1, 2, 4, '#000');
    for (let i = -6; i < 7; i += 4) P(i, 1, 1, 1, '#555555');
    if (main) { P(-4, -8, 8, 4, '#AA0000'); P(-5, -9, 10, 1, '#FFFF55'); P(-2, -6, 4, 2, '#000'); }
  }
  // flickering fire on a hex
  function fireSprite(ctx, cx, cy, s, t) {
    const u = Math.max(1, Math.round(s / 16));
    for (let i = 0; i < 5; i++) {
      const fx = (i - 2) * 3 + Math.sin(t / 90 + i) * 1.5, h = 5 + ((t / 70 + i * 3) % 4);
      ctx.fillStyle = '#AA0000'; ctx.fillRect(cx + fx * u, cy + (2 - h) * u, 3 * u, h * u);
      ctx.fillStyle = '#FF5555'; ctx.fillRect(cx + (fx + 0.5) * u, cy + (3 - h) * u, 2 * u, (h - 2) * u);
      ctx.fillStyle = '#FFFF55'; ctx.fillRect(cx + (fx + 1) * u, cy + (4 - h * 0.6) * u, 1 * u, (h * 0.4) * u);
    }
  }
  // ornate red/gold key-pattern tile (original meander), used as CSS border-image
  function keyFrameURL() {
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='36' height='36' viewBox='0 0 36 36' shape-rendering='crispEdges'>
      <rect width='36' height='36' fill='#AA0000'/>
      <g fill='none' stroke='#FFFF55' stroke-width='2'>
        <path d='M3 33V3h30v30H9V9h18v18H15V15h6'/>
      </g>
      <rect x='0' y='0' width='36' height='2' fill='#AA5500'/><rect x='0' y='34' width='36' height='2' fill='#AA5500'/>
    </svg>`;
    return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
  }
  // 영걸전-style squad: 3-4 foot soldiers + a mounted general for named leaders. Drawn in "pixel units".
  function squad(ctx, cx, cy, s, colors, general, t, phase, flash, dir, count) {
    const u = Math.max(1, s / 22), [dark, light] = flash ? ['#FFFFFF', '#FFFFFF'] : colors;
    ctx.save(); ctx.translate(Math.round(cx), Math.round(cy)); if (dir < 0) ctx.scale(-1, 1);
    const P = (a, b, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(Math.round(a * u), Math.round(b * u), Math.ceil(w * u), Math.ceil(h * u)); };
    const bob = (k) => (Math.sin(t / 230 + phase + k) > 0.6 ? -1 : 0);
    const soldier = (x, y, k) => {
      const b = bob(k); y += b;
      P(x - 1.5, y + 5.5, 4, 1, 'rgba(0,0,0,.35)');                 // shadow
      P(x, y + 3, 1, 2.5, '#2a2018'); P(x + 1.6, y + 3, 1, 2.5, '#2a2018'); // legs
      P(x - 0.4, y - 0.6, 3.2, 3.8, light); P(x - 0.4, y + 1.6, 3.2, 0.8, dark); // body + belt
      P(x + 0.2, y - 2.6, 2, 2, '#F0B880');                          // face
      P(x - 0.2, y - 3.6, 2.8, 1.4, dark); P(x + 0.9, y - 4.4, 0.6, 0.9, '#FFE08A'); // helmet + crest
      P(x + 3.1, y - 6.5, 0.6, 10, '#B8B8C0'); P(x + 2.9, y - 7.4, 1, 1.2, '#FFFFFF'); // spear
    };
    const n = count || (general ? 3 : 4);
    const spots = [[-7, -3], [-2, -5], [3, -3], [-4, 1], [1, 2]];
    for (let i = 0; i < n; i++) soldier(spots[i][0] + (general ? -2 : 0), spots[i][1] + (general ? -1 : 0), i);
    if (general) {
      const b = bob(9);
      P(1, 6.6 + b, 10, 1, 'rgba(0,0,0,.35)');
      P(2, 1 + b, 8, 3.6, '#7A4A22'); P(2, 1 + b, 8, 0.8, '#A06A36');   // horse body
      P(9, -1.2 + b, 2.4, 3, '#7A4A22'); P(10.6, -0.6 + b, 1.2, 1, '#2a1a10'); // head
      P(2.4, 4.6 + b, 1, 2.2, '#4a2a12'); P(4.4, 4.6, 1, 2.2, '#4a2a12'); P(7.4, 4.6 + b, 1, 2.2, '#4a2a12'); P(9, 4.6, 1, 2.2, '#4a2a12');
      P(1.2, 1.4 + b, 1, 2.8, '#2a1a10');                               // tail
      P(4.6, -3.2 + b, 3, 4.4, light); P(3.6, -2.4 + b, 1.4, 4, dark);  // rider + cape
      P(5, -5.4 + b, 2.2, 2.2, '#F0B880'); P(4.6, -6.6 + b, 3, 1.4, '#FFD84A'); P(5.6, -7.6 + b, 0.8, 1, '#FF5555'); // face, gold helmet, plume
      P(8, -9 + b, 0.6, 9, '#E8E8E8'); P(8.6, -9 + b, 4, 2.6, light); P(8.6, -9 + b, 4, 0.6, '#FFFFFF'); P(8.6, -6.4 + b, 4, 0.5, dark); // banner
    }
    ctx.restore();
  }
  window.Art = { EGA, KCOL, face, pimg, unitSprite, castleSprite, fireSprite, keyFrameURL, hash, squad };
})();
