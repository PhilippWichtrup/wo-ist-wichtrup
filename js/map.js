/* Zeichnet das Spielfeld als SVG und stellt Figuren, Markierungen und Tipp-Ziele bereit. */
(function () {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

  const ZONES = [
    {n: 'Altstadt', x: 380, y: 480, rx: 200, ry: 150},
    {n: 'Wohngebiet Nord', x: 330, y: 200, rx: 230, ry: 110},
    {n: 'Klatenberg', x: 1120, y: 300, rx: 230, ry: 150},
    {n: 'Emsaue', x: 840, y: 620, rx: 150, ry: 100},
    {n: 'Orkotten', x: 1220, y: 760, rx: 220, ry: 130},
    {n: 'Wohngebiet Süd', x: 330, y: 790, rx: 230, ry: 120},
    {n: 'Westbevern', x: 1420, y: 190, rx: 140, ry: 110}
  ];

  function pawn(c, x, y, k = 1) {
    return `<g transform="translate(${x} ${y}) scale(${k})" class="fig">
  <ellipse cx="0" cy="0" rx="11" ry="3.5" fill="#000" opacity=".25"/>
  <path d="M-7 -1 L-5 -14 L5 -14 L7 -1 Z" fill="${c}" stroke="#000" stroke-width="1.6" stroke-linejoin="round"/>
  <path d="M-9 -12 Q-9 -26 0 -26 Q9 -26 9 -12 Z" fill="${c}" stroke="#000" stroke-width="1.6" stroke-linejoin="round"/>
  <path d="M-9 -22 L-13 -13 M9 -22 L13 -13" stroke="#000" stroke-width="4.6" stroke-linecap="round"/><path d="M-9 -22 L-13 -13 M9 -22 L13 -13" stroke="${c}" stroke-width="2.6" stroke-linecap="round"/>
  <circle cx="0" cy="-32" r="7" fill="${c}" stroke="#000" stroke-width="1.6"/>
  <circle cx="-2.5" cy="-34.5" r="2" fill="#fff" opacity=".55"/></g>`;
  }
  function wichtrup(x, y, k = 1, ghost = false) {
    return `<g transform="translate(${x} ${y}) scale(${k})" class="fig" ${ghost ? 'opacity=".55"' : ''}>
  <ellipse cx="0" cy="0" rx="12" ry="3.5" fill="#000" opacity=".25"/>
  <path d="M-4 -1 L-4 -8 M4 -1 L4 -8" stroke="#000" stroke-width="3.4" stroke-linecap="round"/>
  <path d="M-10 -8 L-8 -24 Q0 -28 8 -24 L10 -8 Q0 -5 -10 -8 Z" fill="#c9a063" stroke="#000" stroke-width="1.6" stroke-linejoin="round"/>
  <path d="M-6 -24 L0 -15 L6 -24" fill="none" stroke="#6b4e1f" stroke-width="1.6"/><path d="M0 -15 L0 -8" stroke="#6b4e1f" stroke-width="1.2"/>
  <rect x="-9.5" y="-16" width="19" height="3" fill="#6b4e1f"/><rect x="-1.8" y="-16.6" width="3.6" height="4.2" fill="none" stroke="#e8d3a8" stroke-width="1"/>
  <path d="M-8 -23 L-13 -11 M8 -23 L13 -11" stroke="#000" stroke-width="5" stroke-linecap="round"/><path d="M-8 -23 L-13 -11 M8 -23 L13 -11" stroke="#c9a063" stroke-width="3" stroke-linecap="round"/>
  <path d="M-8 -25 L-3 -21 L0 -26 L3 -21 L8 -25" fill="#b38a4e" stroke="#000" stroke-width="1.2" stroke-linejoin="round"/>
  <circle cx="0" cy="-32" r="7" fill="#f2c9a0" stroke="#000" stroke-width="1.6"/><path d="M-7.5 -34 H7.5" stroke="#000" stroke-width="1.4"/>
  <ellipse cx="0" cy="-38.2" rx="12" ry="3" fill="#5a4630" stroke="#000" stroke-width="1.4"/>
  <path d="M-6.8 -38.5 L-5.8 -46 Q-3 -48.6 0 -46.6 Q3 -48.6 5.8 -46 L6.8 -38.5 Q0 -37.2 -6.8 -38.5 Z" fill="#6b5338" stroke="#000" stroke-width="1.4" stroke-linejoin="round"/>
  <path d="M-6.6 -40.6 Q0 -39.4 6.6 -40.6 L6.8 -38.6 Q0 -37.4 -6.8 -38.6 Z" fill="#1d1d1d"/>
  <rect x="-7" y="-35.5" width="6" height="4" rx="1.6" fill="#111"/><rect x="1" y="-35.5" width="6" height="4" rx="1.6" fill="#111"/>
  <rect x="-5.8" y="-35" width="2" height="1.2" fill="#fff" opacity=".7"/><rect x="2.2" y="-35" width="2" height="1.2" fill="#fff" opacity=".7"/>
  <path d="M-2.5 -28.5 Q0 -27.5 2.5 -28.5" fill="none" stroke="#000" stroke-width="1.1" stroke-linecap="round"/></g>`;
  }

  function create(svg, B, opts = {}) {
    svg.setAttribute('viewBox', `0 0 ${B.breite} ${B.hoehe}`);
    svg.innerHTML = '';
    const F = new Map(B.fields.map(f => [f.id, f]));
    const g = id => { const e = document.createElementNS(NS, 'g'); e.setAttribute('class', id); svg.appendChild(e); return e; };
    const E = t => B.edges.filter(e => e.type === t);
    const rp = B.fluss.punkte;
    const pathOf = e => [e.a, ...(e.via || []), e.b].map(id => F.get(id));

    const bg = g('bg');
    bg.innerHTML = ZONES.map(z => `<ellipse cx="${z.x}" cy="${z.y}" rx="${z.rx}" ry="${z.ry}" fill="var(--zone)"/>`).join('') +
      `<ellipse cx="1110" cy="330" rx="90" ry="60" fill="var(--park)"/><ellipse cx="160" cy="640" rx="80" ry="55" fill="var(--park)"/><ellipse cx="110" cy="360" rx="80" ry="120" fill="var(--park)"/>` +
      `<path d="M${rp.map(p => p.join(' ')).join(' L')}" fill="none" stroke="var(--water)" stroke-width="46" stroke-linecap="round" stroke-linejoin="round"/>`;

    const lStreet = g('street'), lTaxi = g('taxi'), lBoot = g('boot'), lBus = g('bus'), lU = g('ubahn'), lPath = g('path'),
      lHi = g('hi'), lNodes = g('nodes'), lNames = g('names'), lFigs = g('figs'), lTap = g('tap');
    const seg = e => { const a = F.get(e.a), b = F.get(e.b); return `M${a.x} ${a.y}L${b.x} ${b.y}`; };
    const taxiD = E('taxi').map(seg).join('');
    const cross = (p1, p2, p3, p4) => { const d1x = p2.x - p1.x, d1y = p2.y - p1.y, d2x = p4[0] - p3[0], d2y = p4[1] - p3[1], den = d1x * d2y - d1y * d2x; if (!den) return null; const t = ((p3[0] - p1.x) * d2y - (p3[1] - p1.y) * d2x) / den, u = ((p3[0] - p1.x) * d1y - (p3[1] - p1.y) * d1x) / den; return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null; };
    const bridges = [];
    E('taxi').forEach(e => { const a = F.get(e.a), b = F.get(e.b); for (let i = 1; i < rp.length; i++) { const t = cross(a, b, rp[i - 1], rp[i]); if (t != null) { const L = Math.hypot(b.x - a.x, b.y - a.y), h = 38 / L; bridges.push([a.x + (b.x - a.x) * (t - h), a.y + (b.y - a.y) * (t - h), a.x + (b.x - a.x) * (t + h), a.y + (b.y - a.y) * (t + h)]); break; } } });
    lStreet.innerHTML = bridges.map(([x1, y1, x2, y2]) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="var(--mut)" stroke-width="24"/><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="var(--street)" stroke-width="18"/>`).join('') +
      `<path d="${taxiD}" stroke="var(--street)" stroke-width="14" stroke-linecap="round"/>`;
    lTaxi.innerHTML = `<path d="${taxiD}" stroke="var(--taxiEdge)" stroke-width="7" stroke-linecap="round"/><path d="${taxiD}" stroke="var(--taxi)" stroke-width="4.5" stroke-linecap="round"/>`;
    const offsetLine = (pts, o) => pts.map((p, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)]; const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1; const k = (i === 0 || i === pts.length - 1) ? 0 : 1; return [p.x - dy / L * o * k, p.y + dx / L * o * k]; });
    lBus.innerHTML = E('bus').map(e => {
      const pts = pathOf(e), o = e.line === '2' ? -8 : 8;
      const off = pts.length > 2 ? offsetLine(pts, o) : (() => { const a = pts[0], b = pts[1], L = Math.hypot(b.x - a.x, b.y - a.y) || 1, nx = -(b.y - a.y) / L * o, ny = (b.x - a.x) / L * o; return [[a.x, a.y], [a.x + (b.x - a.x) * .25 + nx, a.y + (b.y - a.y) * .25 + ny], [a.x + (b.x - a.x) * .75 + nx, a.y + (b.y - a.y) * .75 + ny], [b.x, b.y]]; })();
      return `<polyline points="${off.map(p => p.join(',')).join(' ')}" fill="none" stroke="var(--bus)" stroke-width="4" stroke-dasharray="11 7" stroke-linejoin="round"/>`;
    }).join('');
    lU.innerHTML = E('ubahn').map(e => { const a = F.get(e.a), b = F.get(e.b), mx = (a.x + b.x) / 2 + (b.y - a.y) * 0.12, my = (a.y + b.y) / 2 - (b.x - a.x) * 0.12; return `<path d="M${a.x} ${a.y}Q${mx} ${my} ${b.x} ${b.y}" fill="none" stroke="var(--ubahn)" stroke-width="6" stroke-linecap="round" stroke-dasharray="0 11"/>`; }).join('');
    lBoot.innerHTML = E('boot').map(e => `<polyline points="${e.kurve.map(p => p.join(',')).join(' ')}" fill="none" stroke="var(--boot)" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/>`).join('');

    lNodes.innerHTML = B.fields.map(f => {
      let r = 16, rings = '';
      [['bus', 'var(--bus)'], ['ubahn', 'var(--ubahn)'], ['boot', 'var(--boot)']].forEach(([t, c]) => { if (f.tags[t]) { r += 4.5; rings = `<circle cx="${f.x}" cy="${f.y}" r="${r}" fill="none" stroke="${c}" stroke-width="4"/>` + rings; } });
      return `<g data-id="${f.id}"><circle cx="${f.x}" cy="${f.y}" r="${r + 2.5}" fill="var(--land)"/>${rings}<circle cx="${f.x}" cy="${f.y}" r="16" fill="var(--taxi)" stroke="var(--taxiEdge)" stroke-width="1.5"/><text class="num" x="${f.x}" y="${f.y}">${f.id}</text></g>`;
    }).join('');

    // Beschriftungen
    if (opts.labels !== false) {
      const obst = [];
      B.fields.forEach(f => obst.push([f.x, f.y, 22]));
      B.edges.forEach(e => { const pts = e.kurve ? e.kurve.map(p => ({x: p[0], y: p[1]})) : pathOf(e); for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 9); for (let k = 1; k < n; k++) obst.push([a.x + (b.x - a.x) * k / n, a.y + (b.y - a.y) * k / n, 5]); } });
      const placed = [];
      const cost = (x, y, w, h) => { let c = 0; for (const [ox, oy, r] of obst) if (ox + r > x - 3 && ox - r < x + w + 3 && oy + r > y - 3 && oy - r < y + h + 3) c++; for (const p of placed) if (p[0] < x + w && x < p[0] + p[2] && p[1] < y + h && y < p[1] + p[3]) c += 40; if (x < 4 || y < 4 || x + w > B.breite - 4 || y + h > B.hoehe - 4) c += 100; return c; };
      const place = (cands, w, h, own) => { let best = null, bc = 1e9; cands.forEach(([x, y], i) => { let c = cost(x, y, w, h) + i * 0.3; if (own) { const near = o => Math.hypot(Math.max(x, Math.min(o.x, x + w)) - o.x, Math.max(y, Math.min(o.y, y + h)) - o.y); const dOwn = near(own); if (B.fields.some(o => o !== own && near(o) < dOwn + 4)) c += 12; } if (c < bc) { bc = c; best = [x, y]; } }); placed.push([best[0], best[1], w, h]); return best; };
      let dist = '';
      ZONES.forEach(z => { const w = z.n.length * 13.2, h = 22, c = []; for (let dx = -z.rx; dx <= z.rx; dx += 16) for (let dy = -z.ry; dy <= z.ry; dy += 12) if ((dx / z.rx) ** 2 + (dy / z.ry) ** 2 < 1.05) c.push([z.x + dx - w / 2, z.y + dy - h / 2]); const [x, y] = place(c, w, h); dist += `<text x="${x + w / 2}" y="${y + h - 4}" text-anchor="middle" class="dist">${esc(z.n)}</text>`; });
      { const c = []; for (let i = 10; i < rp.length - 10; i += 3) c.push([rp[i][0] - 25, rp[i][1] - 10]); const [x, y] = place(c, 50, 20); dist += `<text x="${x}" y="${y + 16}" class="river">${esc(B.fluss.name)}</text>`; }
      lStreet.insertAdjacentHTML('beforeend', dist);
      lNames.innerHTML = B.fields.filter(f => f.name).map(f => { const w = f.name.length * 7.4, h = 14, o = 26; const c = [[f.x + o, f.y - o], [f.x + o, f.y + 8], [f.x - o - w, f.y - o], [f.x - o - w, f.y + 8], [f.x - w / 2, f.y - o - 16], [f.x - w / 2, f.y + o + 2], [f.x + o, f.y - 7], [f.x - o - w, f.y - 7]]; const [x, y] = place(c, w, h, f); return `<text class="lbl" x="${x}" y="${y + h - 2}">${esc(f.name)}</text>`; }).join('');
    }

    let tapHandler = null;
    lTap.addEventListener('click', ev => { const t = ev.target.closest('[data-tap]'); if (t && tapHandler) tapHandler(+t.dataset.tap); });

    return {
      F,
      // Figuren: [{pos, color}] und optional Wichtrup {pos, ghost, label}
      figures(teams, w) {
        const byPos = new Map();
        teams.filter(t => t.pos != null).forEach(t => { if (!byPos.has(t.pos)) byPos.set(t.pos, []); byPos.get(t.pos).push(t); });
        let h = '';
        byPos.forEach((list, pos) => {
          const f = F.get(pos), n = list.length, per = Math.min(n, 6);
          list.forEach((t, i) => { const row = Math.floor(i / 6), col = i % 6, cnt = Math.min(per, n - row * 6); h += pawn(t.color, f.x + (col - (cnt - 1) / 2) * 15, f.y - 6 + row * 22, n > 6 ? .8 : .95); });
        });
        if (w && w.pos != null) { const f = F.get(w.pos); h += wichtrup(f.x + 2, f.y + 4, 1.35, !!w.ghost); if (w.label) h += `<text class="tag" x="${f.x}" y="${f.y + 30}" text-anchor="middle">${esc(w.label)}</text>`; }
        lFigs.innerHTML = h;
      },
      // markierte, antippbare Felder: Map id -> Farbe
      targets(ids, onTap, color = 'var(--ink)') {
        tapHandler = onTap || null;
        lHi.innerHTML = ids.map(id => { const f = F.get(id); return `<circle class="pulse" cx="${f.x}" cy="${f.y}" r="27" fill="none" stroke="${color}" stroke-width="5"/>`; }).join('');
        lTap.innerHTML = onTap ? ids.map(id => { const f = F.get(id); return `<circle data-tap="${id}" cx="${f.x}" cy="${f.y}" r="38" fill="transparent" style="cursor:pointer"/>`; }).join('') : '';
      },
      path(steps, color = 'var(--bus)') {
        if (!steps || steps.length < 2) { lPath.innerHTML = ''; return; }
        lPath.innerHTML = `<polyline points="${steps.map(s => { const f = F.get(s.pos); return f.x + ',' + f.y; }).join(' ')}" fill="none" stroke="${color}" stroke-width="9" stroke-linejoin="round" stroke-linecap="round" opacity=".75"/>`;
      },
      fieldsAt(type, from) { return B.edges.filter(e => e.type === type && (e.a === from || e.b === from)).map(e => e.a === from ? e.b : e.a); }
    };
  }

  window.WMap = {create, pawn, wichtrup, esc};
})();
