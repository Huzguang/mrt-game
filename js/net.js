// Realtime transport. Uses Supabase Realtime (broadcast + presence) when
// js/config.js has a project URL and key; otherwise a same-device demo mode
// over BroadcastChannel, so several tabs on one computer can play together.
import { SUPABASE_URL, SUPABASE_KEY } from './config.js?v=202612200509';

export const online = () => Boolean(SUPABASE_URL && SUPABASE_KEY && !/YOUR_/.test(SUPABASE_URL + SUPABASE_KEY));

// onMsg(msg) for every message from others; onPresence(Set<id>) when the
// set of connected ids changes. Returns {send, mode, close}.
export async function connect(room, id, onMsg, onPresence, onStatus = () => {}) {
  if (online() && !new URLSearchParams(location.search).has('demo')) return supa(room, id, onMsg, onPresence, onStatus);
  return local(room, id, onMsg, onPresence, onStatus);
}

async function supa(room, id, onMsg, onPresence, onStatus) {
  const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
  // Accept a pasted URL with a path such as /rest/v1/: the client needs the bare project URL.
  const url = new URL(SUPABASE_URL.trim()).origin;
  const sb = createClient(url, SUPABASE_KEY.trim(), { realtime: { params: { eventsPerSecond: 20 } } });
  const ch = sb.channel('mrt-' + room, { config: { broadcast: { self: false }, presence: { key: id } } });
  ch.on('broadcast', { event: 'm' }, ({ payload }) => onMsg(payload));
  ch.on('presence', { event: 'sync' }, () => onPresence(new Set(Object.keys(ch.presenceState()))));
  await new Promise(res => {
    ch.subscribe(async status => {
      onStatus(status);
      if (status === 'SUBSCRIBED') { await ch.track({ at: Date.now() }); res(); }
    });
  });
  return {
    mode: 'online',
    send: msg => ch.send({ type: 'broadcast', event: 'm', payload: msg }),
    close: () => sb.removeChannel(ch),
  };
}

function local(room, id, onMsg, onPresence, onStatus) {
  const bc = new BroadcastChannel('mrt-' + room);
  const seen = new Map();
  let last = '';
  const emit = () => {
    const now = Date.now();
    for (const [k, t] of seen) if (now - t > 6000) seen.delete(k);
    const set = new Set([...seen.keys(), id]);
    const sig = [...set].sort().join();
    if (sig !== last) { last = sig; onPresence(set); }
  };
  bc.onmessage = e => {
    const m = e.data;
    if (m && m.__hb) { seen.set(m.__hb, Date.now()); emit(); return; }
    if (m && m.__bye) { seen.delete(m.__bye); emit(); return; }
    onMsg(m);
  };
  const hb = () => bc.postMessage({ __hb: id });
  hb(); setInterval(hb, 2000); setInterval(emit, 2000);
  addEventListener('pagehide', () => bc.postMessage({ __bye: id }));
  onStatus('SUBSCRIBED');
  return { mode: 'demo', send: msg => bc.postMessage(msg), close: () => bc.close() };
}
