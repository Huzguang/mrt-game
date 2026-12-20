// Player screen: join, wait in the lobby, then play on the map.
import { loadStations, judge, HINT_AFTER, FFA_HINT_AFTER, hintText, TEAM_COLORS, teamName, fmtTime, esc } from './data.js?v=202612200514';
import { connect, online } from './net.js?v=202612200514';
import { timerFx } from './timerfx.js?v=202612200514';
import { boarding, hopOn, revealScores } from './anim.js?v=202612200514';
import { createMap } from './map.js?v=202612200514';

const $ = s => document.querySelector(s);

export async function runPlayer(room) {
  const data = await loadStations();
  const demo = !online() || new URLSearchParams(location.search).has('demo');
  const store = demo ? sessionStorage : localStorage; // demo: one player per tab
  let id = store.getItem('mrt-pid');
  if (!id) { id = 'p' + Math.random().toString(36).slice(2, 10); store.setItem('mrt-pid', id); }
  let name = store.getItem('mrt-name-' + room) || '';
  let G = null, at = 0, view = '', map = null, panelSt = null, lastCenter = null, sheet = false, revealAll = false;
  const pending = new Map(); // FFA: station -> {text, sent}
  const tries = new Map(); // FFA: station -> my wrong tries
  let hintLvl = 0, shownTry = 0, prevScores = null, fx = null, hopFor = null, endShown = null, seen = null, leftMsg = '', leaveSure = 0;

  document.body.className = '';
  $('#app').innerHTML = `<header><h1>MRT Team Challenge</h1><span class="sp"></span><span id="hinfo" class="row"></span><span class="timer" id="ptimer" hidden></span></header>
    <div id="view" style="flex:1;display:flex;flex-direction:column;min-height:0"><div class="wait"><div class="card"><p>Connecting…</p></div></div></div>`;

  const net = await connect(room, id, onMsg, () => {});
  const send = m => net.send({ ...m, room, id });
  send({ t: 'hello' });
  setInterval(() => {
    if (name && (!G || !G.players.some(p => p.id === id)) && !(G && G.banned.includes(id))) send({ t: 'join', name });
    if (G && G.phase === 'playing' && G.ffa) for (const [st, v] of pending) if (Date.now() - v.sent > 3000) { v.sent = Date.now(); send({ t: 'claim', st, text: v.text }); }
  }, 2000);
  setTimeout(() => { if (!G) { const c = $('.wait .card'); if (c) c.innerHTML = `<h2>Can't reach the game</h2><p>Check that the host screen for room <b>${esc(room)}</b> is open, then reload this page.</p>`; } }, 8000);
  setInterval(tick, 250);

  function onMsg(m) {
    if (!m || m.room !== room) return;
    if (m.t === 'state') {
      const prev = G; G = m; at = Date.now();
      if (G.ffa) { const mine = myTeamSolved(); for (const st of [...pending.keys()]) if (mine.has(st)) pending.delete(st); }
      if (prev && prev.phase !== G.phase) { revealAll = false; pending.clear(); }
      render();
    }
  }
  const me = () => G?.players.find(p => p.id === id);
  const myTeam = () => me()?.team ?? -1;
  function myTeamSolved() {
    const t = myTeam(); const s = new Set();
    if (G?.ffa && G.ffa[t]) G.ffa[t].forEach(([st]) => s.add(st));
    return s;
  }

  function render() {
    let v;
    if (!name) v = 'join';
    else if (!G) v = 'connecting';
    else if (G.banned.includes(id)) v = 'removed';
    else if (!me()) v = 'connecting';
    else if (G.phase === 'lobby') v = 'lobby';
    else v = 'game';
    if (v !== view) { view = v; build(v); }
    if (G && G.phase === 'starting' && name && me() && hopFor !== G.gameId) { hopFor = G.gameId; hopOn(() => G.startRemain - (Date.now() - at)); }
    if (v === 'lobby') renderLobby();
    if (v === 'game') renderGame();
    renderHeader();
  }

  function build(v) {
    document.body.classList.toggle('game', v === 'game');
    map = null; panelSt = null; lastCenter = null; endShown = null;
    const V = $('#view');
    if (v === 'join') {
      V.innerHTML = `<div class="wait"><form class="card" id="jf">${leftMsg ? `<p class="muted">${esc(leftMsg)}</p>` : ''}<h2>Join room ${esc(room)}</h2>
        <label class="field"><span>Your name</span><input id="nm" maxlength="20" autocomplete="nickname" required value="${esc(name)}"></label>
        <button class="pri" type="submit">Join game</button></form></div>`;
      $('#jf').onsubmit = e => { e.preventDefault(); name = $('#nm').value.trim().slice(0, 20); if (!name) return; store.setItem('mrt-name-' + room, name); send({ t: 'join', name }); boarding(name, room); leftMsg = ''; view = ''; render(); };
      $('#nm').focus();
    } else if (v === 'connecting') {
      V.innerHTML = `<div class="wait"><div class="card"><p>Joining room ${esc(room)}…</p></div></div>`;
    } else if (v === 'removed') {
      V.innerHTML = `<div class="wait"><div class="card"><h2>You were removed from this game</h2><p class="muted">Ask the host if this was a mistake.</p></div></div>`;
    } else if (v === 'lobby') {
      V.innerHTML = `<div class="wait"><div class="card" id="lob"></div></div>`;
    } else {
      V.innerHTML = `<div class="strip" id="strip" aria-label="Team scores"></div><div class="stage"><div id="wrap"><div class="banner" id="banner"></div>
        <div id="panel" class="no-map" role="dialog" aria-label="Guess the station">
          <form class="g" id="gf" autocomplete="off"><span class="chips" id="chips"></span><input id="guess" placeholder="Station name" autocapitalize="words" spellcheck="false" aria-label="Station name"><button class="pri" type="submit">Guess</button><button type="button" class="x" id="close" aria-label="Close">×</button></form>
          <div class="prow"><span class="fb" id="fb"></span><button type="button" id="hint" class="sm">Hint</button><button type="button" id="skip" class="sm" hidden>Skip</button><div class="fb" id="hintbox"></div></div></div>
        <div class="sheet no-map" id="sheet"></div><div id="ov"></div></div></div>`;
      $('#close').onclick = closePanel;
      $('#gf').onsubmit = submit;
      $('#guess').oninput = e => (e.target.className = '');
      $('#hint').onclick = () => { if (panelSt === null || panelSt < 0) return; hintLvl = Math.min(2, hintLvl + 1); updHint(); };
      $('#skip').onclick = () => { if (myTurn()) { send({ t: 'skip' }); $('#skip').disabled = true; lastCenter = null; } };
      createMap($('#wrap'), data, { onSelect }).then(m => { map = m; renderGame(); });
    }
  }

  function renderHeader() {
    const p = me(), t = myTeam();
    const sc = G?.scores?.[t];
    $('#hinfo').innerHTML = p ? `<span class="badge"><span class="dot" style="background:${TEAM_COLORS[t] || '#999'}"></span>${t >= 0 ? teamName(t) : 'No team yet'}</span>
      ${view === 'game' ? '<button class="ghost" id="sb" style="min-height:36px">Scores</button>' : ''}` : '';
    const sb = $('#sb'); if (sb) sb.onclick = () => { sheet = !sheet; renderGame(); };
  }

  function renderLobby() {
    const t = myTeam(), st = G.settings, nT = st.teams;
    const mode = st.mode === 'relay'
      ? `<b>Relay.</b> Teams take turns. On your turn you get ${st.turnSec} seconds and one guess${st.pick === 'player' ? ' on a station you pick' : ''}. A right answer scores 1 point for your team.`
      : `<b>Free-for-all.</b> Everyone guesses at the same time, as many stations as you can. Only your team sees what your team has found.`;
    const fresh = seen ? G.players.filter(p => !seen.has(p.id)).map(p => p.id) : [];
    seen = new Set(G.players.map(p => p.id));
    const row = p => `<div class="pl${p.id === id ? ' me' : ''}${fresh.includes(p.id) ? ' new' : ''}"><span class="off-dot ${p.on ? 'on' : ''}"></span><span class="nm2">${esc(p.name)}${p.id === id ? ' (you)' : ''}</span></div>`;
    const assigned = G.players.some(p => p.team >= 0);
    let teams;
    if (assigned) {
      teams = '<div class="teams">' + Array.from({ length: nT }, (_, k) => {
        const ms = G.players.filter(p => p.team === k);
        return `<div class="team" style="border-color:${TEAM_COLORS[k]}"><h3><span class="dot" style="background:${TEAM_COLORS[k]}"></span>${teamName(k)} <span class="muted small">(${ms.length})</span></h3>${ms.map(row).join('') || '<p class="small muted">Nobody yet</p>'}</div>`;
      }).join('') + '</div>';
      const un = G.players.filter(p => p.team < 0 || p.team >= nT);
      if (un.length) teams += `<h3 style="margin-top:12px">Waiting for a team</h3>${un.map(row).join('')}`;
    } else teams = `<h3>${G.players.length} player${G.players.length === 1 ? '' : 's'} on board</h3>${G.players.map(row).join('')}<p class="small muted">The host will split everyone into ${nT} team${nT === 1 ? '' : 's'}.</p>`;
    $('#lob').innerHTML = `<div class="wr-head"><h2>Waiting room</h2><span class="badge">Room ${esc(room)}</span></div>
      <p class="wr-status"><span class="pulse-dot"></span>Waiting for the host to start the game…</p>
      <p>You're <b>${esc(me().name)}</b>${t >= 0 ? ` on <b style="color:${TEAM_COLORS[t]}">${teamName(t)}</b>` : ''}.</p>
      ${teams}
      <p style="margin-top:14px">${mode}</p><p class="muted small">Game length: ${st.minutes} minute${st.minutes > 1 ? 's' : ''}.</p>
      <div class="wr-actions"><button class="ghost" id="rename">Change name</button><button class="danger" id="leave">Leave room</button></div>`;
    $('#rename').onclick = () => { name = ''; view = ''; render(); name = store.getItem('mrt-name-' + room) || ''; $('#nm').value = name; };
    const lb = $('#leave');
    if (Date.now() < leaveSure) lb.textContent = 'Tap again to leave';
    lb.onclick = () => {
      if (Date.now() >= leaveSure) { leaveSure = Date.now() + 3000; lb.textContent = 'Tap again to leave'; setTimeout(() => { const b = $('#leave'); if (b && Date.now() >= leaveSure) b.textContent = 'Leave room'; }, 3050); return; }
      leaveSure = 0; send({ t: 'leave' }); store.removeItem('mrt-name-' + room); name = ''; seen = null; leftMsg = `You left room ${room}.`; view = ''; render();
    };
  }

  /* ---------- game ---------- */
  const tu = () => G?.relay?.turn || null;
  const myTurn = () => { const x = tu(); return !!x && x.pid === id && x.phase === 'guess' && G.phase === 'playing'; };

  function onSelect(st) {
    if (!G || G.phase !== 'playing') return;
    if (G.relay) { if (!myTurn() || G.settings.pick !== 'player') return; send({ t: 'pick', st }); openPanel(st); return; }
    if (myTeam() < 0) return;
    openPanel(st);
  }
  function openPanel(st) {
    if (panelSt !== st) {
      map?.select(st); panelSt = st;
      $('#chips').innerHTML = data.ST[st].lines.map(l => { const nm = l.name + (l.code === 'LRT' ? '' : ' Line'); return `<span class="chip" style="background:${l.color}" title="${nm}" aria-label="${nm}">${l.code}</span>`; }).join('');
      const g = $('#guess'); g.value = ''; g.className = ''; g.disabled = false; fb('');
      hintLvl = 0; shownTry = 0; $('#skip').disabled = false; updHint();
      $('#panel').classList.add('show');
      if (matchMedia('(pointer:fine)').matches || G.relay) g.focus({ preventScroll: true });
    }
  }
  const curTries = () => (G?.relay ? (tu()?.misses || 0) : (tries.get(panelSt) || 0));
  function updHint() {
    if (panelSt === null || panelSt < 0) return;
    const need = G.relay ? HINT_AFTER : FFA_HINT_AFTER;
    const n = curTries(), open = n >= need;
    const hb = $('#hintbox'), h = $('#hint');
    h.disabled = !open || hintLvl >= 2;
    h.textContent = !open ? `Hint ${n}/${need}` : hintLvl ? 'More hint' : 'Hint';
    h.title = open ? '' : G.relay ? `Hint unlocks after this station is missed ${need} times` : `Hint unlocks after ${need} wrong tries`;
    h.setAttribute('aria-label', open ? h.textContent : `Hint locked, ${n} of ${need}. ${h.title}`);
    $('#skip').hidden = !(G.relay && open && myTurn());
    hb.innerHTML = '';
    if (open && hintLvl) { const { label, pat } = hintText(data.ST[panelSt].name, hintLvl); const sp = document.createElement('span'); sp.className = 'pat'; sp.textContent = pat; hb.append(label, sp); }
  }
  function closePanel() { map?.select(null); panelSt = null; $('#panel')?.classList.remove('show'); }
  function fb(t, c) { const f = $('#fb'); if (f) { f.textContent = t; f.className = 'fb ' + (c || ''); } }
  function shake() { const P = $('#panel'); P.classList.remove('shake'); void P.offsetWidth; P.classList.add('shake'); }

  function submit(e) {
    e.preventDefault();
    if (panelSt === null || G.phase !== 'playing') return;
    const g = $('#guess'), text = g.value.trim(); if (!text) return;
    const st = panelSt;
    if (G.relay) {
      if (!myTurn()) return;
      send({ t: 'guess', st, text }); g.disabled = true; fb('Checking…');
      return;
    }
    const r = judge(data, st, text);
    if (r.ok) {
      pending.set(st, { text, sent: Date.now() }); send({ t: 'claim', st, text });
      g.className = 'good'; fb(r.msg, 'ok'); map.pulse(st); renderGame();
      setTimeout(() => { if (panelSt === st) closePanel(); }, 900);
    } else { tries.set(st, (tries.get(st) || 0) + 1); g.className = 'bad'; fb(r.msg, 'bad'); shake(); g.select(); updHint(); }
  }

  function renderGame() {
    if (!G || view !== 'game') return;
    const t = myTeam(), ended = G.phase === 'ended';
    const sc = G.scores || [];
    $('#strip').innerHTML = sc.map((v, tm) => `<span class="ts${tm === t ? ' me' : ''}${prevScores && v > (prevScores[tm] ?? 0) ? ' up' : ''}"><span class="dot" style="background:${TEAM_COLORS[tm]}"></span>${teamName(tm)}${tm === t ? ' (you)' : ''} <b>${v}</b></span>`).join('');
    prevScores = sc.slice();
    const sh = $('#sheet'); sh.classList.toggle('show', sheet);
    sh.innerHTML = `<div class="row"><h2 style="flex:1;margin:0">Scores</h2><button class="x" id="shx" aria-label="Close">×</button></div>` + scoreRows();
    $('#shx').onclick = () => { sheet = false; renderGame(); };
    if (!map) return;
    const playable = G.pool ? new Set(G.pool) : null;
    const solved = new Map();
    if (G.relay) G.relay.solved.forEach(([st, tm]) => solved.set(st, TEAM_COLORS[tm]));
    if (G.ffa) {
      myTeamSolved().forEach(st => solved.set(st, TEAM_COLORS[t]));
      pending.forEach((_, st) => solved.set(st, TEAM_COLORS[t]));
      if (ended && revealAll) G.ffa.forEach((list, tm) => list.forEach(([st]) => { if (!solved.has(st)) solved.set(st, TEAM_COLORS[tm]); }));
    }
    map.paint({ solved, playable, reveal: ended && revealAll });
    map.dimLines(G.settings.lines.length === 7 ? null : G.settings.lines);
    const x = tu();
    if (G.relay) {
      map.selectable = myTurn() && G.settings.pick === 'player';
      $('#wrap').classList.toggle('nosel', !map.selectable);
      if (x && x.st != null && x.st !== lastCenter) { lastCenter = x.st; map.centerOn(x.st, myTurn() ? 110 : 0); }
      if (myTurn() && x.st != null) {
        openPanel(x.st);
        updHint();
      }
      else if (myTurn() && panelSt !== null) closePanel(); // skipped in pick mode: tap a new station
      else if (myTurn()) { /* pick mode: waiting for a tap */ }
      else if (x && x.pid === id && x.phase === 'result' && panelSt !== null) {
        const r = x.result || {};
        $('#guess').className = r.ok ? 'good' : 'bad';
        fb(r.ok ? `Correct! That's ${r.name}.` : r.timeout ? "Time's up." : r.msg || 'Not right.', r.ok ? 'ok' : 'bad');
        if (!r.ok && !r.timeout) shake();
        $('#guess').disabled = true; $('#skip').hidden = true;
        setTimeout(() => { if (panelSt === -1) closePanel(); }, 1800);
        panelSt = -1; // mark result shown
      } else if (panelSt !== -1) { closePanel(); map.select(x && x.phase === 'guess' ? x.st : null); }
    } else {
      map.selectable = !ended && t >= 0;
      $('#wrap').classList.toggle('nosel', !map.selectable);
      if (panelSt !== null && panelSt >= 0 && solved.has(panelSt) && !pending.has(panelSt)) closePanel();
    }
    if (ended && panelSt !== null) closePanel();
    if (ended && endShown !== G.gameId) { endShown = G.gameId; buildEnd(); }
    if (!ended) { endShown = null; $('#ov').innerHTML = ''; }
    const o = $('#ov .overlay'); if (o) o.classList.toggle('peek', revealAll);
    const rb = $('#rv'); if (rb) rb.textContent = revealAll ? 'Hide answers' : 'Show all answers';
  }

  function scoreRows() {
    const sc = G.scores || [];
    return sc.map((s, tm) => `<div class="score"><span class="dot" style="background:${TEAM_COLORS[tm]};width:16px;height:16px"></span>
      <div style="flex:1"><b>${teamName(tm)}${tm === myTeam() ? ' (you)' : ''}</b><br><span class="muted small">${G.players.filter(p => p.team === tm).map(p => esc(p.name) + ' ' + p.score).join(', ')}</span></div><span class="n">${s}</span></div>`).join('');
  }
  function buildEnd() {
    const sc = G.scores || [], t = myTeam();
    $('#ov').innerHTML = `<div class="overlay no-map"><div class="card"><div id="rvbox"></div>
      <div class="end-more" hidden><p id="mine" style="text-align:center"></p>${scoreRows()}
      <div class="row" style="margin-top:14px;justify-content:center"><button class="ghost" id="rv">Show all answers</button></div>
      <p class="small muted" style="text-align:center">The host can start another round from their screen.</p></div></div></div>`;
    $('#rv').onclick = () => { revealAll = !revealAll; renderGame(); };
    const teams = sc.map((score, k) => ({ name: teamName(k), me: k === t, color: TEAM_COLORS[k], score, members: G.players.filter(p => p.team === k).map(p => p.name).join(', ') }));
    const top = Math.max(...sc);
    revealScores($('#rvbox'), teams, { total: G.pool?.length || 0, onDone: () => {
      const m = $('.end-more'); if (!m) return; m.hidden = false;
      if (t >= 0) $('#mine').textContent = sc[t] === top ? 'Your team won. Nice work!' : `Your team named ${sc[t]} station${sc[t] === 1 ? '' : 's'}.`;
    } });
  }

  function tick() {
    if (!G) return;
    const el = Date.now() - at;
    const T = $('#ptimer');
    const on = G.phase !== 'lobby' && view === 'game';
    T.hidden = !on;
    if (on) { const rem = G.phase === 'playing' ? G.gameRemain - el : G.phase === 'starting' ? G.gameRemain : 0; T.textContent = fmtTime(rem); T.classList.toggle('low', rem < 30000); fx = fx || timerFx(T, () => $('#wrap')); fx(rem, G.phase === 'playing'); }
    const b = $('#banner'); if (!b) return;
    const x = tu();
    if (G.phase !== 'playing' || !G.relay) { b.className = 'banner'; return; }
    if (!x) { b.className = 'banner show'; b.textContent = 'Waiting for the next player…'; return; }
    const p = G.players.find(q => q.id === x.pid);
    const secs = Math.ceil(Math.max(0, x.remain - el) / 1000);
    if (x.phase === 'guess') {
      if (x.pid === id) { b.className = 'banner show mine'; b.innerHTML = `${x.st == null ? 'Your turn! Tap a station' : 'Your turn! Name this station'}<span class="cd">${secs}s</span>`; }
      else { b.className = 'banner show'; b.innerHTML = `<span class="dot" style="background:${TEAM_COLORS[x.team]}"></span> ${teamName(x.team)} · ${esc(p?.name || '?')} ${x.st == null ? 'is picking' : 'is guessing'}${x.misses ? ` · missed ${x.misses}×` : ''}<span class="cd">${secs}s</span>`; }
    } else {
      const r = x.result || {};
      b.className = 'banner show ' + (r.ok ? 'good' : 'badr');
      const who = x.pid === id ? 'You' : p?.name || '?';
      b.textContent = r.ok ? `${who} got ${r.name}! +1 ${teamName(x.team)}` : r.timeout ? `Time's up${x.pid === id ? '' : ' for ' + who}. No point.` : `${who} missed. No point.`;
    }
  }

  render();
}
