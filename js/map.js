// Interactive MRT map: pan, zoom, station markers and name reveals.
const NS = 'http://www.w3.org/2000/svg';
const mk = (t, a) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); return e; };

export async function createMap(wrap, data, { onSelect = () => {} } = {}) {
  const txt = await (await fetch('assets/map.svg?v=202612180650')).text();
  wrap.insertAdjacentHTML('afterbegin', txt);
  const svg = wrap.querySelector('#map');
  const { ST } = data;
  const marks = mk('g', {}); svg.appendChild(marks);
  const ov = mk('g', {}); svg.appendChild(ov);
  const els = {};
  ST.forEach(s => {
    const b = s.lb;
    const ph = mk('rect', { x: b[0] - .35, y: b[1] - .3, width: b[2] - b[0] + .7, height: b[3] - b[1] + .6, rx: .6, class: 'ph', 'data-i': s.i });
    const hs = s.pg.map(g => mk('rect', { x: g[0] - .45, y: g[1] - .45, width: g[2] - g[0] + .9, height: g[3] - g[1] + .9, rx: 1.2, class: 'hs', 'data-i': s.i }));
    const tag = mk('rect', { x: b[0] - .6, y: b[1] - .55, width: b[2] - b[0] + 1.2, height: b[3] - b[1] + 1.1, rx: .7, class: 'tag' });
    ov.appendChild(ph); hs.forEach(h => ov.appendChild(h)); marks.appendChild(tag);
    els[s.i] = { ph, hs, tag, nm: svg.querySelectorAll('.nm[data-s="' + s.i + '"]') };
  });

  /* view */
  const VB0 = svg.viewBox.baseVal; const full = { x: VB0.x, y: VB0.y, w: VB0.width, h: VB0.height };
  let vb = { ...full };
  const setVB = () => svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
  const scale = () => { const r = svg.getBoundingClientRect(); return Math.min(r.width / vb.w, r.height / vb.h); };
  function toUser(cx, cy) { const r = svg.getBoundingClientRect(), k = scale(); const ox = (r.width - vb.w * k) / 2, oy = (r.height - vb.h * k) / 2; return { x: vb.x + (cx - r.left - ox) / k, y: vb.y + (cy - r.top - oy) / k }; }
  function clamp() { const mx = full.w * .25; vb.x = Math.min(Math.max(vb.x, full.x - mx), full.x + full.w - vb.w + mx); vb.y = Math.min(Math.max(vb.y, full.y - mx), full.y + full.h - vb.h + mx); }
  function zoomAt(f, cx, cy) { const p = toUser(cx, cy); const nw = Math.max(30, Math.min(full.w * 1.2, vb.w * f)); const k = nw / vb.w; vb = { x: p.x - (p.x - vb.x) * k, y: p.y - (p.y - vb.y) * k, w: nw, h: vb.h * k }; clamp(); setVB(); }
  function fit() { vb = { ...full }; setVB(); }
  // Center a station, leaving room for a bottom panel of height padBottom px.
  function centerOn(i, padBottom = 0) {
    const s = ST[i]; if (!s) return;
    const r = svg.getBoundingClientRect(); if (!r.width) return;
    const aspect = r.height / r.width; const w = 80, h = w * aspect;
    const b = s.lb, cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
    const shift = (padBottom / 2) / r.height * h;
    vb = { x: cx - w / 2, y: cy - h / 2 + shift, w, h }; setVB();
  }
  const ptrs = new Map(); let drag = null, moved = 0, pinch = null;
  wrap.addEventListener('pointerdown', e => {
    if (e.target.closest('.no-map')) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); wrap.setPointerCapture(e.pointerId); moved = 0;
    if (ptrs.size === 1) drag = { x: e.clientX, y: e.clientY, vb: { ...vb } };
    if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) }; drag = null; }
  });
  wrap.addEventListener('pointermove', e => {
    if (!ptrs.has(e.pointerId)) return; ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && ptrs.size === 2) { const [a, b] = [...ptrs.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); zoomAt(pinch.d / d, (a.x + b.x) / 2, (a.y + b.y) / 2); pinch.d = d; moved = 99; return; }
    if (drag) { const dx = e.clientX - drag.x, dy = e.clientY - drag.y; moved = Math.max(moved, Math.hypot(dx, dy)); if (moved > 5) { wrap.classList.add('drag'); const k = scale(); vb.x = drag.vb.x - dx / k; vb.y = drag.vb.y - dy / k; clamp(); setVB(); } }
  });
  const up = e => {
    if (!ptrs.has(e.pointerId)) return; ptrs.delete(e.pointerId); wrap.classList.remove('drag');
    if (drag && moved <= 5) {
      const t = document.elementFromPoint(e.clientX, e.clientY); const hit = t && t.closest && t.closest('[data-i]');
      if (hit && api.selectable && !hit.classList.contains('off') && !hit.classList.contains('done')) onSelect(+hit.dataset.i);
    }
    if (ptrs.size < 2) pinch = null; if (!ptrs.size) drag = null;
  };
  wrap.addEventListener('pointerup', up); wrap.addEventListener('pointercancel', up);
  wrap.addEventListener('wheel', e => { e.preventDefault(); zoomAt(Math.exp(e.deltaY * .0015), e.clientX, e.clientY); }, { passive: false });
  const mid = () => { const r = svg.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  const z = document.createElement('div'); z.className = 'zoom no-map';
  z.innerHTML = '<button aria-label="Zoom in">+</button><button aria-label="Zoom out">−</button><button aria-label="Show whole map" class="fit">Fit</button>';
  const [zi, zo, zf] = z.children; zi.onclick = () => zoomAt(.7, ...mid()); zo.onclick = () => zoomAt(1 / .7, ...mid()); zf.onclick = fit;
  wrap.appendChild(z);

  /* line dimming: index map shapes by line colour once */
  const RGB = { '225,37,27': 'NS', '0,149,59': 'EW', '158,40,181': 'NE', '255,158,24': 'CC', '0,85,184': 'DT', '157,89,24': 'TE', '113,132,114': 'LRT' };
  let lineEls = null;
  function indexLines() {
    lineEls = [];
    const shapes = [...svg.querySelectorAll('path,rect,polygon,polyline,line,circle,ellipse')].filter(e => !e.closest('defs') && !ov.contains(e) && !marks.contains(e) && !e.classList.contains('nm'));
    const pills = [], light = [];
    for (const e of shapes) {
      const cs = getComputedStyle(e);
      const key = c => (c.match(/\d+/g) || []).slice(0, 3).join(',');
      const code = RGB[key(cs.fill)] || RGB[key(cs.stroke)];
      if (code) {
        lineEls.push([e, code]);
        const b = e.getBBox(); if (b.width < 14 && b.height < 6) pills.push([b, code]);
      } else if (key(cs.fill) === '255,255,255') light.push(e);
    }
    // White code text and dots that sit on a coloured station pill follow that pill.
    for (const e of light) {
      const b = e.getBBox(); if (b.width > 14 || b.height > 6) continue;
      const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
      const hit = pills.find(([p]) => cx >= p.x && cx <= p.x + p.width && cy >= p.y && cy <= p.y + p.height && b.width <= p.width + .01);
      if (hit) lineEls.push([e, hit[1]]);
    }
  }

  let sel = null;
  const api = {
    // Fade the lines that are not in play; null shows every line normally.
    dimLines(codes) {
      if (!lineEls) indexLines();
      const on = codes ? new Set(codes) : null;
      for (const [e, c] of lineEls) e.classList.toggle('dim', !!on && !on.has(c));
    },
    svg, fit, centerOn, selectable: true,
    // solved: Map<stationIndex, color|null>; playable: Set|null (null = all)
    paint({ solved = new Map(), playable = null, reveal = false } = {}) {
      ST.forEach(s => {
        const E = els[s.i], d = solved.has(s.i), off = playable && !playable.has(s.i);
        E.ph.classList.toggle('done', d || reveal); E.hs.forEach(h => { h.classList.toggle('done', d); h.classList.toggle('off', !!off); });
        E.ph.classList.toggle('off', !!off);
        E.nm.forEach(n => n.classList.toggle('on', d || reveal));
        const c = solved.get(s.i);
        E.tag.style.display = d && c ? '' : 'none'; if (c) E.tag.style.stroke = c;
      });
    },
    select(i) {
      if (sel !== null && els[sel]) { els[sel].ph.classList.remove('sel'); els[sel].hs.forEach(h => h.classList.remove('sel')); }
      sel = i ?? null;
      if (sel !== null && els[sel]) { els[sel].ph.classList.add('sel'); els[sel].hs.forEach(h => h.classList.add('sel')); }
    },
    pulse(i) {
      const b = ST[i].lb; const p = mk('rect', { x: b[0] - 1, y: b[1] - 1, width: b[2] - b[0] + 2, height: b[3] - b[1] + 2, rx: 1, class: 'pulse' });
      ov.appendChild(p); setTimeout(() => p.remove(), 1100);
    },
  };
  return api;
}
