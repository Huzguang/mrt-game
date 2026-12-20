// Station data, line metadata and guess checking shared by host and players.

export const LINES = [
  { code: 'NS', name: 'North South', color: '#e1251b', rgb: '225,37,27' },
  { code: 'EW', name: 'East West', color: '#00953b', rgb: '0,149,59' },
  { code: 'NE', name: 'North East', color: '#9e28b5', rgb: '158,40,181' },
  { code: 'CC', name: 'Circle', color: '#ff9e18', rgb: '255,158,24' },
  { code: 'DT', name: 'Downtown', color: '#0055b8', rgb: '0,85,184' },
  { code: 'TE', name: 'Thomson-East Coast', color: '#9d5918', rgb: '157,89,24' },
  { code: 'LRT', name: 'LRT', color: '#718472', rgb: '113,132,114' },
];
const BY_RGB = Object.fromEntries(LINES.map(l => [l.rgb, l]));

export const TEAM_COLORS = ['#e11d48', '#2563eb', '#16a34a', '#9333ea', '#ea580c', '#0891b2', '#db2777', '#4d7c0f'];
export const teamName = i => 'Team ' + String.fromCharCode(65 + i);

const SUBS = { bt: 'bukit', tg: 'tanjong', jln: 'jalan', ave: 'avenue', rd: 'road', pk: 'park', st: 'street', '6th': 'sixth', ctr: 'centre', stn: '', station: '', mrt: '', lrt: '' };
export const norm = s => String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/['’.]/g, '')
  .split(/[^a-z0-9]+/).map(w => (w in SUBS ? SUBS[w] : w)).join('');

export const lev = (a, b) => {
  const m = a.length, n = b.length;
  let p = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const c = [i];
    for (let j = 1; j <= n; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    p = c;
  }
  return p[n];
};

const dec = s => new TextDecoder().decode(Uint8Array.from(atob(s), c => c.charCodeAt(0))).split('').reverse().join('');

let cache = null;
export async function loadStations() {
  if (cache) return cache;
  const raw = await (await fetch('assets/stations.json?v=202612200509')).json();
  const ST = raw.map((r, i) => {
    const lines = r.c.map(c => BY_RGB[c.replace(/rgb\(|\)| /g, '')]).filter(Boolean);
    const name = dec(r.n);
    return { i, name, key: norm(name), lb: r.lb, pg: r.pg, lines, codes: lines.map(l => l.code) };
  });
  const byKey = new Map(ST.map(s => [s.key, s]));
  cache = { ST, byKey };
  return cache;
}

// Stations in play for a set of line codes.
export const inPlay = (ST, codes) => {
  const set = new Set(codes);
  return ST.filter(s => s.codes.some(c => set.has(c))).map(s => s.i);
};

// Checks a guess. Returns {ok, msg}; msg is a friendly nudge on a miss.
export function judge(data, st, text) {
  const s = data.ST[st];
  const v = norm(text);
  if (!s || !v) return { ok: false, msg: '' };
  if (v === s.key) return { ok: true, msg: `Correct! That's ${s.name}.` };
  const other = data.byKey.get(v);
  let msg = 'Not quite. Try again.';
  if (lev(v, s.key) <= Math.max(1, Math.floor(s.key.length / 5))) msg = 'So close! Check your spelling.';
  else if (s.key.startsWith(v) && v.length >= 3) msg = 'Good start, but there is more to the name.';
  else if (other) msg = `${other.name} is a real station, but it's somewhere else.`;
  return { ok: false, msg };
}

export const fmtTime = ms => {
  ms = Math.max(0, ms);
  const t = Math.ceil(ms / 1000), m = Math.floor(t / 60), s = t % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
};

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Relay: Hint and Skip unlock after a station is missed this many times.
export const HINT_AFTER = 4;
// Free-for-all: Hint unlocks after this many wrong tries per player on one station.
export const FFA_HINT_AFTER = 3;
// Level 1: word and letter count as blanks. Level 2: also the first letter of each word.
export function hintText(name, level) {
  const words = name.split(' ');
  const pat = words.map(w => w.split('').map((ch, ci) => (level >= 2 && ci === 0) ? ch : (/[A-Za-z0-9]/.test(ch) ? '_' : ch)).join(' ')).join('   ');
  const label = level >= 2 ? 'Starts with: ' : `${words.length} word${words.length > 1 ? 's' : ''}, ${name.replace(/[^A-Za-z0-9]/g, '').length} letters: `;
  return { label, pat };
}
