// Routes: ?host=CODE (admin screen), ?room=CODE (player), otherwise the landing page.
import { online } from './net.js?v=202612200514';
import { esc } from './data.js?v=202612200514';

const q = new URLSearchParams(location.search);
const clean = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
const newCode = () => Array.from({ length: 5 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('');
const keep = q.has('demo') ? '&demo' : '';

if (q.has('host')) {
  let code = clean(q.get('host'));
  if (!code) { code = newCode(); history.replaceState(null, '', '?host=' + code + keep); }
  import('./host.js?v=202612200514').then(m => m.runHost(code)).catch(fail);
} else if (q.get('room')) {
  import('./play.js?v=202612200514').then(m => m.runPlayer(clean(q.get('room')))).catch(fail);
} else {
  document.getElementById('app').innerHTML = `<div class="landing">
    <h1>MRT Team Challenge</h1>
    <p>Split into teams and race to name the hidden stations on the MRT map. Play Relay, where teams take turns, or Free-for-all, where everyone guesses at once.</p>
    <section class="card"><h2>Join a game</h2>
      <form class="row" id="jf"><input id="code" placeholder="Room code" autocapitalize="characters" aria-label="Room code" maxlength="8"><button class="pri" type="submit">Join</button></form></section>
    <section class="card"><h2>Host a game</h2><p class="muted">Open this on a laptop or TV everyone can see. You'll get a QR code for players to scan.</p>
      <button class="pri" id="host">Create a game</button></section>
    ${online() ? '' : '<p class="small muted">Demo mode: no server is set up yet, so players must be tabs on this same computer.</p>'}
  </div>`;
  document.getElementById('jf').onsubmit = e => { e.preventDefault(); const c = clean(document.getElementById('code').value); if (c) location.search = '?room=' + c + keep; };
  document.getElementById('host').onclick = () => { location.search = '?host=' + newCode() + keep; };
}

function fail(e) {
  console.error(e);
  document.getElementById('app').innerHTML = `<div class="landing"><h2>Something went wrong</h2><p>${esc(e.message || e)}</p><p><a href="./">Back to start</a></p></div>`;
}
