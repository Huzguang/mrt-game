// Game clock effects: a flash and notice at each whole minute left (and at
// 30 seconds), and a big flashing red countdown over the last 10 seconds.
export function timerFx(timerEl, stage) {
  let lastM = null, lastS = null, msUntil = 0;
  const toast = (text, cls) => {
    const host = stage(); if (!host) return;
    const t = document.createElement('div');
    t.className = 'toast ' + cls; t.textContent = text; t.setAttribute('aria-hidden', 'true');
    host.appendChild(t); setTimeout(() => t.remove(), cls === 'count' ? 950 : 2600);
  };
  return function update(rem, playing) {
    if (!playing) { lastM = lastS = null; timerEl.classList.remove('final', 'ms'); return; }
    const secs = Math.ceil(Math.max(0, rem) / 1000);
    const mins = Math.ceil(rem / 60000);
    if (lastM !== null && mins < lastM && mins >= 1) {
      toast(`${mins} minute${mins > 1 ? 's' : ''} left`, 'milestone'); msUntil = Date.now() + 2400;
    }
    if (lastS !== null && lastS > 30 && secs <= 30 && secs > 10) { toast('30 seconds left', 'milestone'); msUntil = Date.now() + 2400; }
    if (secs <= 10 && secs >= 1 && secs !== lastS && lastS !== null) toast(String(secs), 'count');
    lastM = mins; lastS = secs;
    timerEl.classList.toggle('final', secs <= 10 && secs > 0);
    timerEl.classList.toggle('ms', Date.now() < msUntil && secs > 10);
  };
}
