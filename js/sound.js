// Countdown sound: an original synthesized "doors closing" chime, made with
// Web Audio (no recordings). Browsers block sound until the page has been
// tapped, so the audio context is unlocked on the first tap or key press
// (players tap "Join game", the host taps "Start game").
const KEY = 'mrt-sound';
let ctx = null;
export const muted = () => localStorage.getItem(KEY) === 'off';
export function setMuted(m) { localStorage.setItem(KEY, m ? 'off' : 'on'); if (m) stopAll(); }

function ac() {
  if (!ctx) { const C = window.AudioContext || window.webkitAudioContext; if (!C) return null; ctx = new C(); }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}
const unlock = () => ac();
['pointerdown', 'keydown', 'touchend'].forEach(e => addEventListener(e, unlock, { capture: true, passive: true }));

let live = [];
function stopAll() { live.forEach(n => { try { n.stop(); } catch {} }); live = []; }

// One soft beep: two detuned oscillators through a low-pass, short envelope.
function tone(c, at, freq, len, vol = .16, type = 'square') {
  const g = c.createGain(), f = c.createBiquadFilter();
  f.type = 'lowpass'; f.frequency.value = 2600;
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(vol, at + .012);
  g.gain.setValueAtTime(vol, at + len - .03);
  g.gain.linearRampToValueAtTime(0, at + len);
  f.connect(g).connect(c.destination);
  for (const d of [0, 3]) {
    const o = c.createOscillator(); o.type = type; o.frequency.value = freq; o.detune.value = d;
    o.connect(f); o.start(at); o.stop(at + len + .02); live.push(o);
  }
}

// Plays across a countdown. remainMs = time until "Go!".
// Seven quick, even beeps on one pitch ("tu-tu-tu-tu-tu-tu-tu") while the
// doors close, finishing just before "Go!".
export function doorChime(remainMs) {
  if (muted()) return;
  const c = ac(); if (!c) return;
  const now = c.currentTime, end = now + Math.max(0, remainMs) / 1000;
  const n = 7, gap = .2, len = .11, start = Math.max(now + .05, end - .3 - n * gap);
  for (let i = 0; i < n; i++) if (start + i * gap < end - .15) tone(c, start + i * gap, 1046, len, .18);
}
export const stopSound = stopAll;
