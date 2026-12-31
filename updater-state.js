// Okkhor auto-update state machine: pure logic (unit-tested, no Electron).
// main.js feeds electron-updater events in; renderer renders state truthfully.
'use strict';
const INITIAL = Object.freeze({ phase: 'idle', version: null, percent: null, error: null, manual: false });
// phases: idle | checking | available | downloading | ready | up-to-date | error | unavailable
function reduceUpdate(state, event) {
  const s = { ...(state || INITIAL) };
  if (!event || !event.type) return s;
  switch (event.type) {
    case 'check-start':
      if (s.phase === 'downloading' || s.phase === 'ready') return s; // never interrupt a download
      return { phase: 'checking', version: null, percent: null, error: null, manual: !!event.manual };
    case 'unavailable': // dev/unpackaged build
      return { phase: 'unavailable', version: null, percent: null, error: event.error || 'dev-build', manual: !!event.manual };
    case 'available':
      return { phase: 'available', version: event.version || null, percent: 0, error: null, manual: s.manual };
    case 'not-available':
      return { phase: 'up-to-date', version: event.version || null, percent: null, error: null, manual: s.manual };
    case 'progress': {
      if (s.phase !== 'available' && s.phase !== 'downloading') return s;
      const p = Number(event.percent);
      const percent = Number.isFinite(p) ? Math.min(100, Math.max(0, Math.round(p))) : s.percent;
      return { ...s, phase: 'downloading', percent };
    }
    case 'downloaded':
      return { phase: 'ready', version: event.version || s.version, percent: 100, error: null, manual: s.manual };
    case 'error':
      if (s.phase === 'ready') return s; // a downloaded update stays installable
      return { phase: 'error', version: s.version, percent: null, error: String(event.error || 'unknown').slice(0, 200), manual: s.manual };
    case 'reset':
      return { ...INITIAL };
    default:
      return s;
  }
}
function canCheck(state, packaged) {
  return !!packaged && (!state || (state.phase !== 'checking' && state.phase !== 'downloading' && state.phase !== 'ready'));
}
function canInstall(state) { return !!state && state.phase === 'ready'; }
module.exports = { INITIAL_UPDATE_STATE: INITIAL, reduceUpdate, canCheck, canInstall };
