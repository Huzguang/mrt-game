// Host (game admin) screen. The host's browser is the referee: it holds the
// game state, checks guesses, runs the clocks and broadcasts state to players.
import { loadStations, inPlay, judge, HINT_AFTER, FFA_HINT_AFTER, LINES, TEAM_COLORS, teamName, fmtTime, esc } from './data.js?v=202612200509';
import { connect } from './net.js?v=202612200509';
import { timerFx } from './timerfx.js?v=202612200509';
import { hopOn, revealScores } from './anim.js?v=202612200509';
import { createMap } from './map.js?v=202612200509';

const $ = s => document.querySelector(s);
const RESULT_MS = 2600;
const COUNTDOWN_MS = 5000;
const DEFAULTS = { mode: 'ffa', teams: 2, min: 1, max: 6, fill: 'balanced', minutes: 5, turnSec: 10, pick: 'random', lines: LINES.map(l => l.code) };

export async function runHost(room) {
  const data = await loadStations();
  const KEY = 'mrt-host-' + room;
  let S;
  try { S = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { S = null; }
  if (!S || S.room !== room) S = { room, phase: 'lobby', settings: { ...DEFAULTS }, players: [], banned: [], game: null, relay: null, ffa: null };
  let present = new Set();
  let dirty = true, lastSend = 0, map = null, lastView = '', ready = false;
  const hostId = 'host-' + room;
  const joinUrl = new URL('?room=' + room + (new URLSearchParams(location.search).has('demo') ? '&demo' : ''), location.href.split('?')[0]).href;

  const net = await connect(room, hostId, onMsg, p => { present = p; dirty = true; render(); });

  /* ---------- state helpers ---------- */
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} };
  const change = () => { dirty = true; save(); render(); };
  const P = id => S.players.find(p => p.id === id);
  const teamCount = () => S.settings.teams;
  const members = t => S.players.filter(p => p.team === t);
  const isOn = p => present.has(p.id);
  const solvedSet = () => new Set(S.relay ? S.relay.solved.map(x => x[0]) : []);
  function scores() {
    const sc = Array(teamCount()).fill(0);
    if (S.relay) S.relay.solved.forEach(([, t]) => { if (t < sc.length) sc[t]++; });
    if (S.ffa) S.ffa.solved.forEach((m, t) => { sc[t] = Object.keys(m).length; });
    return sc;
  }

  // Team sizes for n players: balanced (4-3-3) or fill each team to max (4-4-2).
  function plan(n) {
    const { teams: T, min, max, fill } = S.settings;
    if (n === 0) return { error: 'Waiting for players to join.' };
    if (n > T * max) return { error: `${n} players won't fit in ${T} teams of up to ${max}. Add teams or raise the max.` };
    let sizes;
    if (fill === 'fill') { sizes = []; let left = n; for (let t = 0; t < T; t++) { const k = Math.min(max, left); sizes.push(k); left -= k; } }
    else sizes = Array.from({ length: T }, (_, t) => Math.floor(n / T) + (t < n % T ? 1 : 0));
    const small = sizes.filter(k => k < min);
    if (small.length) return { sizes, error: `Some teams would have fewer than ${min} player${min > 1 ? 's' : ''} (${sizes.join('-')}). Lower the minimum or use fewer teams.` };
    return { sizes };
  }
  function shuffleTeams() {
    const ps = S.players.slice();
    for (let i = ps.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [ps[i], ps[j]] = [ps[j], ps[i]]; }
    const { sizes } = plan(ps.length);
    if (!sizes) { ps.forEach(p => (p.team = -1)); return; }
    let k = 0; sizes.forEach((n, t) => { for (let i = 0; i < n && k < ps.length; i++) ps[k++].team = t; });
    while (k < ps.length) ps[k++].team = -1; // over capacity: left unassigned
  }
  function smallestTeam() {
    let best = 0, bn = Infinity;
    for (let t = 0; t < teamCount(); t++) { const n = members(t).length; if (n < bn) { bn = n; best = t; } }
    return best;
  }
  const teamsAssigned = () => S.players.some(p => p.team >= 0);

  /* ---------- messages from players ---------- */
  function onMsg(m) {
    if (!m || m.room !== room || !m.id || m.id === hostId) return;
    if (S.banned.includes(m.id)) { dirty = true; return; }
    const p = P(m.id);
    if (m.t === 'join') {
      const name = String(m.name || '').trim().slice(0, 20) || 'Player';
      if (p) { p.name = name; }
      else {
        const np = { id: m.id, name, team: -1, score: 0 };
        S.players.push(np);
        if (S.phase !== 'lobby' || teamsAssigned()) np.team = smallestTeam();
      }
      return change();
    }
    if (m.t === 'hello') { dirty = true; return; }
    if (m.t === 'leave') { if (p) { S.players = S.players.filter(x => x !== p); change(); } return; }
    if (!p || S.phase !== 'playing') return;
    if (S.settings.mode === 'relay') relayMsg(p, m); else ffaMsg(p, m);
  }

  // Relay: one guess per turn. A missed station carries over to the next turn;
  // once it has been missed HINT_AFTER times, the player on turn may use a hint or skip it.
  const missesOf = st => (st == null ? 0 : (S.relay.misses[st] || 0));
  function relayMsg(p, m) {
    const tu = S.relay.turn;
    if (!tu || tu.phase !== 'guess' || tu.pid !== p.id) return;
    const open = new Set(S.game.pool); solvedSet().forEach(i => open.delete(i));
    if (m.t === 'pick' && S.settings.pick === 'player' && open.has(m.st)) { tu.st = m.st; return change(); }
    if (m.t === 'skip' && missesOf(tu.st) >= HINT_AFTER) {
      S.relay.carry = null;
      const rest = [...open].filter(i => i !== tu.st);
      if (!rest.length) return;
      tu.st = S.settings.pick === 'random' ? rest[Math.floor(Math.random() * rest.length)] : null;
      tu.endsAt = Date.now() + S.settings.turnSec * 1000; tu.skips = (tu.skips || 0) + 1;
      return change();
    }
    if (m.t === 'guess') {
      const st = S.settings.pick === 'player' ? (open.has(m.st) ? m.st : tu.st) : tu.st;
      if (st == null || !open.has(st)) return;
      tu.st = st;
      const text = String(m.text || '').slice(0, 40);
      const r = judge(data, st, text);
      if (r.ok) { S.relay.solved.push([st, tu.team, p.id]); p.score++; S.relay.carry = null; }
      else miss(st);
      tu.phase = 'result'; tu.endsAt = Date.now() + RESULT_MS;
      tu.result = { ok: r.ok, st, text, msg: r.msg, name: r.ok ? data.ST[st].name : null };
      change();
    }
  }
  function miss(st) { if (st == null) return; S.relay.misses[st] = missesOf(st) + 1; S.relay.carry = st; }

  function ffaMsg(p, m) {
    if (m.t !== 'claim' || p.team < 0) return;
    const st = m.st;
    if (!S.game.pool.includes(st)) return;
    const mine = S.ffa.solved[p.team];
    const r = judge(data, st, m.text);
    if (r.ok && !(st in mine)) { mine[st] = p.id; p.score++; }
    net.send({ t: 'ack', room, to: p.id, st, ok: r.ok });
    if (Object.keys(mine).length >= S.game.pool.length) return endGame();
    change();
  }

  /* ---------- game flow ---------- */
  function startGame() {
    const pl = plan(S.players.length);
    if (pl.error) return alertMsg(pl.error);
    if (!teamsAssigned() || S.players.some(p => p.team < 0 || p.team >= teamCount())) shuffleTeams();
    const pool = inPlay(data.ST, S.settings.lines);
    if (!pool.length) return alertMsg('Pick at least one line.');
    S.players.forEach(p => (p.score = 0));
    const now = Date.now();
    S.game = { startedAt: now, startAt: now + COUNTDOWN_MS, endsAt: null, pool };
    S.relay = S.ffa = null;
    S.phase = 'starting'; lastView = ''; change();
  }
  // After the "Ready to hop on?" countdown.
  function beginPlay() {
    const now = Date.now();
    S.game.endsAt = now + S.settings.minutes * 60000;
    S.phase = 'playing';
    if (S.settings.mode === 'relay') { S.relay = { order: -1, ptr: Array(teamCount()).fill(0), turn: null, solved: [], misses: {}, carry: null }; nextTurn(); }
    else S.ffa = { solved: Array.from({ length: teamCount() }, () => ({})) };
    change();
  }
  function nextTurn() {
    const R = S.relay, T = teamCount();
    const solved = solvedSet(); const open = S.game.pool.filter(i => !solved.has(i));
    if (!open.length) return endGame();
    for (let k = 1; k <= T; k++) {
      const t = (R.order + k) % T;
      const ms = members(t); if (!ms.length) continue;
      for (let j = 0; j < ms.length; j++) {
        const idx = (R.ptr[t] + j) % ms.length;
        if (!isOn(ms[idx])) continue;
        R.order = t; R.ptr[t] = idx + 1;
        const carry = R.carry != null && open.includes(R.carry) ? R.carry : null;
        R.turn = { team: t, pid: ms[idx].id, st: carry ?? (S.settings.pick === 'random' ? open[Math.floor(Math.random() * open.length)] : null), phase: 'guess', endsAt: Date.now() + S.settings.turnSec * 1000, result: null };
        return change();
      }
    }
    R.turn = null; change(); // nobody online: wait
  }
  function endGame() { if (!S.game.endsAt) S.game.endsAt = Date.now(); S.phase = 'ended'; S.game.endedAt = Date.now(); if (S.relay) S.relay.turn = null; lastView = ''; change(); }
  function toLobby() { revealAll = false; S.phase = 'lobby'; S.game = S.relay = S.ffa = null; S.players.forEach(p => (p.score = 0)); lastView = ''; change(); }

  setInterval(() => {
    const now = Date.now();
    if (S.phase === 'starting' && now >= S.game.startAt) beginPlay();
    if (S.phase === 'playing') {
      if (now >= S.game.endsAt) endGame();
      else if (S.relay) {
        const tu = S.relay.turn;
        if (!tu) nextTurn();
        else if (tu.phase === 'guess' && now >= tu.endsAt) { tu.phase = 'result'; tu.endsAt = now + RESULT_MS; tu.result = { ok: false, timeout: true, st: tu.st }; miss(tu.st); change(); }
        else if (tu.phase === 'result' && now >= tu.endsAt) nextTurn();
        else if (tu.phase === 'guess' && !present.has(tu.pid) && now - (tu.endsAt - S.settings.turnSec * 1000) > 3000) nextTurn(); // skip a player who dropped
      }
    }
    if ((dirty && now - lastSend > 250) || now - lastSend > 4000) broadcast();
    tick();
  }, 200);

  function publicState() {
    const now = Date.now();
    const tu = S.relay?.turn;
    return {
      t: 'state', room, phase: S.phase, settings: S.settings, banned: S.banned,
      players: S.players.map(p => ({ id: p.id, name: p.name, team: p.team, score: p.score, on: isOn(p) })),
      scores: scores(), pool: S.game?.pool || null, gameId: S.game?.startedAt || null,
      startRemain: S.phase === 'starting' ? Math.max(0, S.game.startAt - now) : 0,
      gameRemain: !S.game ? 0 : S.phase === 'starting' ? S.settings.minutes * 60000 : Math.max(0, S.game.endsAt - (S.game.endedAt || now)),
      relay: S.relay ? { solved: S.relay.solved, turn: tu ? { team: tu.team, pid: tu.pid, st: tu.st, phase: tu.phase, remain: Math.max(0, tu.endsAt - now), result: tu.result, misses: missesOf(tu.st) } : null } : null,
      // Each team's finds. Players only draw their own team's (see play.js).
      ffa: S.ffa ? S.ffa.solved.map(m => Object.entries(m).map(([st, pid]) => [+st, pid])) : null,
    };
  }
  function broadcast() { dirty = false; lastSend = Date.now(); net.send(publicState()); }

  /* ---------- UI ---------- */
  document.body.className = '';
  $('#app').innerHTML = `
    <header><h1>MRT Team Challenge</h1><span class="badge" id="hmode"></span><span class="badge">Room ${room}</span>
      <span class="badge" title="Connection">${net.mode === 'demo' ? 'Demo mode: this computer only' : 'Online'}</span>
      <span class="sp"></span><span class="timer" id="htimer" hidden></span><span class="row" id="hbtns"></span></header>
    <div id="view" style="flex:1;display:flex;flex-direction:column;min-height:0"></div>`;

  function alertMsg(t) { const e = $('#lerr'); if (e) { e.textContent = t; e.scrollIntoView({ block: 'nearest' }); } }

  function render() {
    if (!ready) return;
    const view = S.phase === 'lobby' ? 'lobby' : 'game';
    $('#hmode').textContent = S.settings.mode === 'relay' ? 'Relay' : 'Free-for-all';
    if (view !== lastView) { lastView = view; view === 'lobby' ? buildLobby() : buildGame(); }
    view === 'lobby' ? renderLobby() : renderGame();
    tick();
  }

  /* lobby */
  function buildLobby() {
    document.body.classList.remove('game');
    map = null;
    $('#hbtns').innerHTML = '';
    $('#view').innerHTML = `<div class="lobby">
      <section class="card"><h2>Join the game</h2>
        <div class="qr" id="qr"></div>
        <p class="code">${room}</p>
        <p class="link"><a href="${esc(joinUrl)}" target="_blank" rel="noopener">${esc(joinUrl)}</a></p>
        <div class="row"><button class="ghost" id="copy">Copy link</button></div>
        <p class="small muted">${net.mode === 'demo' ? 'Demo mode: open the link in other tabs on this computer to add players. Add Supabase keys in js/config.js to play across phones.' : 'Players scan the code or open the link on their phones.'} Keep this tab open: it runs the game.</p>
      </section>
      <section class="card" id="settings"><h2>Settings</h2>
        <div class="field"><span>Game mode</span><div class="seg">
          <label><input type="radio" name="mode" value="ffa"> Free-for-all</label>
          <label><input type="radio" name="mode" value="relay"> Relay</label></div>
          <span class="small muted" id="modehelp"></span></div>
        <div class="field"><span>Teams</span><div class="nums">
          <label class="small">Number of teams<input type="number" id="teams" min="1" max="8"></label>
          <label class="small">Min per team<input type="number" id="min" min="1" max="50"></label>
          <label class="small">Max per team<input type="number" id="max" min="1" max="50"></label></div></div>
        <div class="field"><span>Team split</span><div class="seg">
          <label><input type="radio" name="fill" value="balanced"> Even (4-3-3)</label>
          <label><input type="radio" name="fill" value="fill"> Fill to max (4-4-2)</label></div></div>
        <div class="field"><span>Game length</span><div class="row"><input type="number" id="minutes" min="1" max="120" style="width:90px"> minutes</div></div>
        <div class="field relay-only"><span>Relay turn</span><div class="row"><input type="number" id="turnSec" min="5" max="120" style="width:90px"> seconds per turn</div></div>
        <div class="field relay-only"><span>Who chooses the station</span><div class="seg">
          <label><input type="radio" name="pick" value="random"> Random</label>
          <label><input type="radio" name="pick" value="player"> Player picks</label></div></div>
        <div class="field"><span>Lines in play</span><div class="seg" id="lines">${LINES.map(l => `<label><input type="checkbox" value="${l.code}"><span class="dot" style="background:${l.color}"></span>${l.name}</label>`).join('')}</div>
          <span class="small muted" id="poolcount"></span></div>
        <div class="prev" id="prev" aria-label="Map preview of the lines in play"></div>
        <div class="row applybar"><button class="pri" id="apply">Apply settings</button><button class="ghost" id="discard">Undo changes</button><span class="small" id="applymsg" role="status"></span></div>
      </section>
      <section class="card"><div class="row" style="margin-bottom:10px"><h2 style="margin:0;flex:1" id="pcount"></h2>
          <button class="ghost" id="shuffle">Shuffle teams</button><button class="pri" id="start">Start game</button></div>
        <p class="err" id="lerr"></p>
        <div id="teamsbox"></div>
        <p class="small muted">Tap a player's team button to move them. Players who join after teams are made go to the smallest team.</p>
      </section></div>`;
    const qr = qrcode(0, 'M'); qr.addData(joinUrl); qr.make(); $('#qr').innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
    $('#copy').onclick = () => navigator.clipboard?.writeText(joinUrl).then(() => { $('#copy').textContent = 'Copied'; setTimeout(() => ($('#copy').textContent = 'Copy link'), 1500); });
    draft = structuredClone(S.settings);
    const f = $('#settings');
    const fillForm = () => {
    const st = draft;
    f.querySelectorAll('input[name=mode]').forEach(i => (i.checked = i.value === st.mode));
    f.querySelectorAll('input[name=fill]').forEach(i => (i.checked = i.value === st.fill));
    f.querySelectorAll('input[name=pick]').forEach(i => (i.checked = i.value === st.pick));
    ['teams', 'min', 'max', 'minutes', 'turnSec'].forEach(k => ($('#' + k).value = st[k]));
    f.querySelectorAll('#lines input').forEach(i => (i.checked = st.lines.includes(i.value)));
    };
    fillForm();
    const onEdit = () => {
      const st = draft;
      const num = (k, lo, hi) => Math.max(lo, Math.min(hi, parseInt($('#' + k).value, 10) || lo));
      st.mode = f.querySelector('input[name=mode]:checked').value;
      st.fill = f.querySelector('input[name=fill]:checked').value;
      st.pick = f.querySelector('input[name=pick]:checked').value;
      st.teams = num('teams', 1, 8); st.min = num('min', 1, 50); st.max = Math.max(st.min, num('max', 1, 50));
      st.minutes = num('minutes', 1, 120); st.turnSec = num('turnSec', 5, 120);
      st.lines = [...f.querySelectorAll('#lines input:checked')].map(i => i.value);
      flash = '';
      renderLobby();
    };
    f.addEventListener('change', onEdit); f.addEventListener('input', onEdit);
    $('#apply').onclick = () => {
      const oldTeams = S.settings.teams;
      S.settings = structuredClone(draft);
      if (S.settings.teams !== oldTeams && teamsAssigned()) shuffleTeams();
      flash = 'Settings applied. Players can see them now.';
      change();
    };
    $('#discard').onclick = () => { draft = structuredClone(S.settings); fillForm(); flash = ''; renderLobby(); };
    $('#shuffle').onclick = () => { shuffleTeams(); $('#lerr').textContent = ''; change(); };
    $('#start').onclick = startGame;
    prevMap = null;
    createMap($('#prev'), data).then(m => { prevMap = m; m.selectable = false; renderLobby(); });
    $('#teamsbox').addEventListener('click', e => {
      const b = e.target.closest('button[data-id]'); if (!b) return;
      const p = P(b.dataset.id); if (!p) return;
      if (b.dataset.act === 'kick') { S.players = S.players.filter(x => x !== p); S.banned.push(p.id); }
      else p.team = (p.team + 1) % teamCount();
      change();
    });
  }
  let prevMap = null, draft = null, flash = '';
  function renderLobby() {
    const st = draft || S.settings;
    const pending = JSON.stringify(draft) !== JSON.stringify(S.settings);
    $('#apply').disabled = !pending || !st.lines.length; $('#discard').disabled = !pending;
    const am = $('#applymsg');
    am.textContent = pending ? (st.lines.length ? 'You have changes that are not applied yet.' : 'Pick at least one line.') : flash;
    am.className = 'small ' + (pending ? 'err' : 'ok');
    if (prevMap) { prevMap.paint({ playable: new Set(inPlay(data.ST, st.lines)) }); prevMap.dimLines(st.lines.length === LINES.length ? null : st.lines); }
    document.querySelectorAll('.relay-only').forEach(e => (e.style.display = st.mode === 'relay' ? '' : 'none'));
    $('#modehelp').textContent = st.mode === 'relay'
      ? `Teams take turns. The player on turn gets one guess within the turn time; nobody else can guess. A missed station stays up for the next player. Once it has been missed ${HINT_AFTER} times, the player on turn can use a hint or skip to a new station. Correct stations are shown to everyone.`
      : `Everyone guesses at once, as many stations as they can. Each team only sees its own finds. A hint unlocks after ${FFA_HINT_AFTER} wrong tries on a station.`;
    $('#poolcount').textContent = `${inPlay(data.ST, st.lines).length} stations in play.`;
    const n = S.players.length;
    $('#pcount').textContent = `${n} player${n === 1 ? '' : 's'}`;
    const pl = plan(n);
    const row = p => `<div class="pl"><span class="off-dot ${isOn(p) ? 'on' : ''}" title="${isOn(p) ? 'Connected' : 'Offline'}"></span><span class="nm2">${esc(p.name)}</span>
      <button class="ghost" data-id="${esc(p.id)}" data-act="move" aria-label="Move ${esc(p.name)} to next team">Move</button>
      <button class="danger" data-id="${esc(p.id)}" data-act="kick" aria-label="Remove ${esc(p.name)}">✕</button></div>`;
    let html = '';
    if (teamsAssigned()) {
      html = '<div class="teams">' + Array.from({ length: S.settings.teams }, (_, t) => {
        const ms = members(t);
        return `<div class="team" style="border-color:${TEAM_COLORS[t]}"><h3><span class="dot" style="background:${TEAM_COLORS[t]}"></span>${teamName(t)} <span class="muted small">(${ms.length})</span></h3>${ms.map(row).join('') || '<p class="small muted">Empty</p>'}</div>`;
      }).join('') + '</div>';
      const un = S.players.filter(p => p.team < 0 || p.team >= S.settings.teams);
      if (un.length) html += `<h3 style="margin-top:12px">Not in a team</h3>${un.map(row).join('')}`;
    } else html = S.players.map(row).join('') || '<p class="muted">Nobody has joined yet.</p>';
    $('#teamsbox').innerHTML = html;
    $('#lerr').textContent = (n && pl.error) || (pending ? 'Apply or undo your settings changes before starting.' : '');
    $('#start').disabled = !n || !!pl.error || pending;
    $('#shuffle').disabled = !n || !!pl.error;
  }

  /* game */
  function buildGame() {
    document.body.classList.add('game');
    $('#hbtns').innerHTML = `<button class="danger" id="endnow" style="color:#fff;border-color:#fff">End game</button>`;
    $('#endnow').onclick = () => { if (S.phase === 'ended') toLobby(); else endGame(); };
    endShown = null;
    $('#view').innerHTML = `<div class="stage"><div id="wrap" class="nosel"><div class="banner" id="banner"></div><div id="ov"></div></div><aside class="side" id="side"></aside></div>`;
    createMap($('#wrap'), data).then(m => { map = m; map.selectable = false; renderGame(); });
  }
  let lastSt = null;
  function renderGame() {
    $('#endnow').textContent = S.phase === 'ended' ? 'Back to lobby' : 'End game';
    const sc = scores(), T = teamCount(), max = Math.max(1, ...sc);
    const total = S.game?.pool.length || 0;
    $('#side').innerHTML = `<h2>Scores</h2>` + Array.from({ length: T }, (_, t) => `
      <div class="score"><span class="dot" style="background:${TEAM_COLORS[t]};width:16px;height:16px"></span>
        <div style="flex:1"><b>${teamName(t)}</b> <span class="muted small">${members(t).map(p => esc(p.name)).join(', ')}</span>
        <div class="bar"><i style="width:${sc[t] / max * 100}%;background:${TEAM_COLORS[t]}"></i></div></div><span class="n">${sc[t]}</span></div>`).join('')
      + `<p class="small muted">${total} stations in play.${S.settings.mode === 'ffa' ? ' Finds stay hidden here so no team can copy another.' : ''}</p>`
      + `<h3 style="margin-top:16px">Top players</h3>` + S.players.slice().sort((a, b) => b.score - a.score).slice(0, 8)
        .map(p => `<div class="pl"><span class="dot" style="background:${TEAM_COLORS[p.team] || '#999'}"></span><span class="nm2">${esc(p.name)}</span><b>${p.score}</b></div>`).join('');
    if (!map) return;
    const playable = new Set(S.game.pool);
    const solved = new Map();
    const ended = S.phase === 'ended';
    if (S.relay) S.relay.solved.forEach(([st, t]) => solved.set(st, TEAM_COLORS[t]));
    if (S.ffa && ended) S.ffa.solved.forEach((m, t) => Object.keys(m).forEach(st => { if (!solved.has(+st)) solved.set(+st, TEAM_COLORS[t]); }));
    map.paint({ solved, playable, reveal: revealAll });
    map.dimLines(S.settings.lines.length === LINES.length ? null : S.settings.lines);
    const tu = S.relay?.turn;
    map.select(tu && tu.phase === 'guess' ? tu.st : null);
    if (tu && tu.st != null && tu.st !== lastSt) { lastSt = tu.st; map.centerOn(tu.st); }
    if (S.phase === 'starting') { if (!hop) hop = hopOn(() => S.game.startAt - Date.now()); } else hop = null;
    if (ended && endShown !== S.game.startedAt) { endShown = S.game.startedAt; buildEnd(sc); }
    if (!ended) { endShown = null; $('#ov').innerHTML = ''; }
    const o = $('#ov .overlay'); if (o) o.classList.toggle('peek', revealAll);
    const rb = $('#reveal'); if (rb) rb.textContent = revealAll ? 'Hide answers' : 'Show all answers';
  }
  let hop = null, endShown = null;
  function buildEnd(sc) {
    $('#ov').innerHTML = `<div class="overlay no-map"><div class="card"><div id="rvbox"></div>
      <div class="end-more" hidden><div class="row" style="margin-top:14px;justify-content:center"><button class="pri" id="again">Back to lobby</button><button class="ghost" id="reveal">Show all answers</button></div></div></div></div>`;
    $('#again').onclick = toLobby;
    $('#reveal').onclick = () => { revealAll = !revealAll; renderGame(); };
    const teams = sc.map((score, t) => ({ name: teamName(t), color: TEAM_COLORS[t], score, members: members(t).map(p => p.name).join(', ') }));
    revealScores($('#rvbox'), teams, { total: S.game.pool.length, onDone: () => { const m = $('.end-more'); if (m) m.hidden = false; } });
  }
  let revealAll = false, fx = null;
  function tick() {
    const t = $('#htimer'); if (!t) return;
    const on = S.phase !== 'lobby' && S.game;
    t.hidden = !on; if (!on) return;
    const rem = S.phase === 'playing' ? S.game.endsAt - Date.now() : S.phase === 'starting' ? S.settings.minutes * 60000 : 0;
    t.textContent = fmtTime(rem); t.classList.toggle('low', rem < 30000);
    fx = fx || timerFx(t, () => $('#wrap')); fx(rem, S.phase === 'playing');
    const b = $('#banner'); if (!b) return;
    const tu = S.relay?.turn;
    if (S.phase !== 'playing' || !S.relay) { b.className = 'banner'; return; }
    if (!tu) { b.className = 'banner show'; b.textContent = 'Waiting for players to reconnect…'; return; }
    const p = P(tu.pid), who = `${teamName(tu.team)} · ${esc(p?.name || '?')}`;
    if (tu.phase === 'guess') {
      b.className = 'banner show';
      b.innerHTML = `<span class="dot" style="background:${TEAM_COLORS[tu.team]}"></span> ${who} ${tu.st == null ? 'is picking a station' : 'is guessing'}${missesOf(tu.st) ? ` · missed ${missesOf(tu.st)}×` : ''}<span class="cd">${Math.ceil(Math.max(0, tu.endsAt - Date.now()) / 1000)}s</span>`;
    } else {
      const r = tu.result || {};
      b.className = 'banner show ' + (r.ok ? 'good' : 'badr');
      b.textContent = r.ok ? `${p?.name} got ${r.name}! +1 ${teamName(tu.team)}` : r.timeout ? `Time's up for ${p?.name}. No point.` : `${p?.name} guessed "${r.text}". Not right.`;
    }
  }

  ready = true;
  render();
}
