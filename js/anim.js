// Train-themed transitions and the end-of-game score reveal.
// The train is a generic metro train drawn here; no operator branding.
import { esc } from './data.js?v=202612180850';
import { doorChime, muted, setMuted, stopSound } from './sound.js?v=202612180850';

const car = (x, front) => `
  <g transform="translate(${x} 0)">
    <path d="${front ? 'M0 22 Q0 8 14 8 H150 Q178 8 186 30 L190 60 Q190 72 178 72 H6 Q0 72 0 66 Z' : 'M0 14 Q0 8 6 8 H184 Q190 8 190 14 V66 Q190 72 184 72 H6 Q0 72 0 66 Z'}" fill="#eef1f3" stroke="#8d989f" stroke-width="2"/>
    <rect x="0" y="50" width="${front ? 189 : 190}" height="7" fill="#ffd040"/>
    <rect x="0" y="57" width="${front ? 189 : 190}" height="3" fill="#2d2a26" opacity=".55"/>
    ${[14, 108].map(d => `<g class="door"><rect x="${d}" y="16" width="30" height="50" rx="2" fill="#d9dee2" stroke="#8d989f"/><rect class="dl" x="${d + 3}" y="20" width="11" height="22" rx="1" fill="#2e3e49"/><rect class="dr" x="${d + 16}" y="20" width="11" height="22" rx="1" fill="#2e3e49"/></g>`).join('')}
    ${[52, 74].map(w => `<rect x="${w}" y="18" width="18" height="22" rx="3" fill="#2e3e49"/>`).join('')}
    ${front ? '<path d="M150 14 H162 Q176 16 182 34 H150 Z" fill="#2e3e49"/><circle cx="180" cy="62" r="3" fill="#ffd040"/>' : '<rect x="144" y="18" width="18" height="22" rx="3" fill="#2e3e49"/>'}
    ${[30, 50, 140, 160].map(w => `<circle cx="${w}" cy="76" r="6" fill="#4a4641"/><circle cx="${w}" cy="76" r="2" fill="#b9c0c5"/>`).join('')}
  </g>`;
export const trainSVG = () => `<svg class="train" viewBox="-4 0 590 86" aria-hidden="true">${car(0)}${car(196)}${car(392, true)}</svg>`;

const skyline = () => `<svg class="sky" viewBox="0 0 600 120" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
  <g fill="currentColor">
    <rect x="10" y="60" width="40" height="60"/><rect x="55" y="40" width="30" height="80"/><rect x="90" y="70" width="50" height="50"/>
    <rect x="150" y="30" width="22" height="90"/><rect x="176" y="50" width="34" height="70"/>
    <rect x="250" y="38" width="16" height="82"/><rect x="282" y="38" width="16" height="82"/><rect x="314" y="38" width="16" height="82"/>
    <path d="M244 36 Q290 26 338 32 L338 40 L244 42 Z"/>
    <path d="M360 120 V82 Q380 60 400 82 V120 Z"/><rect x="420" y="56" width="28" height="64"/><rect x="452" y="20" width="20" height="100"/>
    <rect x="478" y="64" width="44" height="56"/><rect x="530" y="44" width="26" height="76"/><rect x="560" y="72" width="40" height="48"/>
  </g></svg>`;

function scene(cls, inner) {
  const el = document.createElement('div');
  el.className = 'scene ' + cls;
  el.innerHTML = `<div class="sc-top">${inner}</div><div class="sc-rail">${skyline()}<div class="track"></div>${trainSVG()}</div>`;
  document.body.appendChild(el);
  return el;
}

// Train pulls in, doors open, then the scene fades. Resolves when done.
export function boarding(name, room) {
  return new Promise(res => {
    const el = scene('boarding', `<p class="sc-kicker">Room ${esc(room)}</p><h2 class="sc-title">Welcome aboard, ${esc(name)}!</h2><p class="sc-sub">Train arriving<span class="dots"><i>.</i><i>.</i><i>.</i></span></p>`);
    const sub = el.querySelector('.sc-sub');
    setTimeout(() => { el.classList.add('open'); sub.textContent = 'Doors opening. Step in!'; }, 1700);
    setTimeout(() => el.classList.add('out'), 2700);
    setTimeout(() => { el.remove(); res(); }, 3150);
  });
}

// "Ready to hop on?" countdown. getRemain() returns ms until the start.
export function hopOn(getRemain) {
  const el = scene('hop', `<h2 class="sc-title">Ready to hop on?</h2><div class="sc-count" aria-live="assertive"></div><p class="sc-sub">Doors closing…</p>`);
  el.classList.add('open');
  const mb = document.createElement('button');
  mb.className = 'sc-mute'; mb.type = 'button';
  const lab = () => { const m = muted(); mb.textContent = m ? '🔇' : '🔊'; mb.setAttribute('aria-label', m ? 'Turn sound on' : 'Mute sound'); };
  mb.onclick = () => { const m = !muted(); setMuted(m); lab(); if (!m) doorChime(getRemain()); };
  lab(); el.appendChild(mb);
  doorChime(getRemain());
  const n = el.querySelector('.sc-count');
  let last = null, done = false;
  const tick = () => {
    const r = getRemain();
    const s = Math.ceil(r / 1000);
    if (r <= 0 && !done) {
      done = true; n.textContent = 'Go!'; n.className = 'sc-count pop go';
      el.classList.remove('open'); el.classList.add('depart');
      setTimeout(() => el.classList.add('out'), 700);
      setTimeout(() => { clearInterval(iv); el.remove(); }, 1150);
      return;
    }
    if (!done && s !== last) { last = s; n.textContent = Math.max(1, s); n.className = 'sc-count'; void n.offsetWidth; n.className = 'sc-count pop'; }
    if (!done && s <= 2) el.classList.remove('open');
  };
  const iv = setInterval(tick, 100); tick();
  return { close() { clearInterval(iv); stopSound(); el.remove(); } };
}

// Score reveal: bars grow together at the same pace, so lower scores stop
// first and the leader is decided last. teams: [{name, color, score, members}]
export function revealScores(box, teams, { onDone = () => {}, total = 0 } = {}) {
  const max = Math.max(1, ...teams.map(t => t.score));
  document.body.classList.add('revealing');
  box.innerHTML = `<p class="rv-title">Counting the scores<span class="dots"><i>.</i><i>.</i><i>.</i></span></p>
    <div class="rv-bars">${teams.map((t, i) => `<div class="rv-row" data-i="${i}">
      <div class="rv-name"><span class="dot" style="background:${t.color}"></span>${esc(t.name)}${t.me ? ' (you)' : ''}</div>
      <div class="rv-track"><div class="rv-bar" style="background:${t.color}"></div></div>
      <div class="rv-n">0</div></div>`).join('')}</div>
    <div class="rv-win" hidden></div>`;
  const rows = [...box.querySelectorAll('.rv-row')];
  const dur = 1800 + Math.min(4200, max * 180);
  const t0 = performance.now();
  const ease = x => (x < .85 ? x / .85 * .92 : .92 + (x - .85) / .15 * .08); // slows near the end
  const step = now => {
    const k = Math.min(1, (now - t0) / dur);
    const v = max * ease(k);
    rows.forEach((r, i) => {
      const s = teams[i].score, cur = Math.min(s, v);
      r.querySelector('.rv-bar').style.width = (cur / max * 100) + '%';
      r.querySelector('.rv-n').textContent = Math.floor(cur + (k === 1 ? .5 : 0));
      if (cur >= s && !r.classList.contains('stop')) r.classList.add('stop');
    });
    if (k < 1) requestAnimationFrame(step); else finish();
  };
  requestAnimationFrame(step);
  function finish() {
    const top = Math.max(...teams.map(t => t.score));
    const win = teams.map((t, i) => [t, i]).filter(([t]) => t.score === top);
    rows.forEach((r, i) => r.classList.toggle('win', teams[i].score === top));
    box.querySelector('.rv-title').textContent = 'Final scores';
    const w = box.querySelector('.rv-win'); w.hidden = false;
    const pts = n => `${n} station${n === 1 ? '' : 's'}`;
    w.innerHTML = win.length > 1
      ? `<p class="rv-crown">🏆</p><p class="winner">It's a tie!</p><p>${win.map(([t]) => esc(t.name)).join(' and ')} share the win with ${pts(top)}${total ? ` of ${total}` : ''}.</p>`
      : `<p class="rv-crown">🏆</p><p class="winner" style="color:${win[0][0].color}">${esc(win[0][0].name)} wins!</p><p><b>${pts(top)}</b>${total ? ` of ${total}` : ''} named${win[0][0].members ? `. Well played, ${esc(win[0][0].members)}!` : '!'}</p>`;
    document.body.classList.remove('revealing');
    confetti(box.closest('.overlay') || box, win.map(([t]) => t.color));
    onDone();
  }
}

function confetti(host, colors) {
  const c = document.createElement('div'); c.className = 'confetti'; c.setAttribute('aria-hidden', 'true');
  const pal = [...colors, '#ffd040', '#00953b', '#e1251b', '#0055b8'];
  for (let i = 0; i < 90; i++) {
    const p = document.createElement('i');
    p.style.left = Math.random() * 100 + '%';
    p.style.background = pal[i % pal.length];
    p.style.animationDelay = (Math.random() * .8) + 's';
    p.style.animationDuration = (2.2 + Math.random() * 1.6) + 's';
    p.style.transform = `rotate(${Math.random() * 360}deg)`;
    c.appendChild(p);
  }
  host.appendChild(c); setTimeout(() => c.remove(), 4800);
}
