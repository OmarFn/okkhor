// Okkhor customizable hotkeys: pure validation/normalization (UMD, unit-tested).
// Accelerator format is Electron globalShortcut syntax, e.g. "Control+Shift+B", "F9".
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OkkhorHotkeys = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var DEFAULT_HOTKEYS = Object.freeze({ toggle: 'F2', voice: 'F7', voiceBackup: 'F8' });
  var ACTIONS = ['toggle', 'voice', 'voiceBackup'];
  var MOD_ORDER = ['Control', 'Alt', 'Shift', 'Super'];
  var MOD_ALIASES = { ctrl: 'Control', control: 'Control', commandorcontrol: 'Control', cmdorctrl: 'Control',
    alt: 'Alt', option: 'Alt', shift: 'Shift', super: 'Super', meta: 'Super', win: 'Super', command: 'Super', cmd: 'Super' };
  var NAMED = { space: 'Space', enter: 'Enter', return: 'Enter', tab: 'Tab', backspace: 'Backspace',
    delete: 'Delete', insert: 'Insert', home: 'Home', end: 'End', pageup: 'PageUp', pagedown: 'PageDown',
    up: 'Up', down: 'Down', left: 'Left', right: 'Right', arrowup: 'Up', arrowdown: 'Down',
    arrowleft: 'Left', arrowright: 'Right', plus: 'Plus', minus: '-', comma: ',', period: '.',
    slash: '/', backslash: '\\', semicolon: ';', quote: "'", bracketleft: '[', bracketright: ']',
    backquote: '`', equal: '=' };
  function normalizeKey(raw) {
    if (typeof raw !== 'string') return null;
    var k = raw.trim();
    if (!k) return null;
    var f = /^f([1-9]|1[0-9]|2[0-4])$/i.exec(k);
    if (f) return 'F' + f[1];
    if (/^[a-z]$/i.test(k)) return k.toUpperCase();
    if (/^[0-9]$/.test(k)) return k;
    var named = NAMED[k.toLowerCase().replace(/[\s_-]/g, '')];
    if (named) return named;
    if (/^[`\-=\[\]\\;',./]$/.test(k)) return k;
    return null;
  }
  // Returns {ok, accelerator} or {ok:false, error}. Plain letters/digits and
  // Shift-only combos are rejected (they would fire while typing); a function
  // key may stand alone, anything else needs Control/Alt/Super.
  function validateAccelerator(input) {
    if (typeof input !== 'string' || !input.trim()) return { ok: false, error: 'empty' };
    if (input.length > 40) return { ok: false, error: 'too-long' };
    var parts = input.split('+').map(function (p) { return p.trim(); }).filter(Boolean);
    if (!parts.length) return { ok: false, error: 'empty' };
    var mods = [], key = null;
    for (var i = 0; i < parts.length; i++) {
      var mod = MOD_ALIASES[parts[i].toLowerCase()];
      if (mod) { if (mods.indexOf(mod) < 0) mods.push(mod); continue; }
      if (key) return { ok: false, error: 'multiple-keys' };
      if (/^esc(ape)?$/i.test(parts[i])) return { ok: false, error: 'escape-reserved' };
      key = normalizeKey(parts[i]);
      if (!key) return { ok: false, error: 'unknown-key' };
    }
    if (!key) return { ok: false, error: 'modifier-only' };
    var isFn = /^F([1-9]|1[0-9]|2[0-4])$/.test(key);
    var strong = mods.some(function (m) { return m !== 'Shift'; });
    if (!isFn && !strong) return { ok: false, error: 'needs-modifier' };
    mods.sort(function (a, b) { return MOD_ORDER.indexOf(a) - MOD_ORDER.indexOf(b); });
    return { ok: true, accelerator: mods.concat([key]).join('+') };
  }
  function isDefaultHotkeys(h) {
    return !!h && ACTIONS.every(function (a) { return h[a] === DEFAULT_HOTKEYS[a]; });
  }
  // Sanitize a hotkeys object: invalid entries fall back to their default;
  // conflicts resolve deterministically (earlier action wins, later action
  // falls back to its default, or to the first free function key).
  function sanitizeHotkeys(input) {
    var out = {}, used = {};
    ACTIONS.forEach(function (a) {
      var v = input && validateAccelerator(input[a]);
      var acc = v && v.ok ? v.accelerator : DEFAULT_HOTKEYS[a];
      if (used[acc]) {
        acc = DEFAULT_HOTKEYS[a];
        if (used[acc]) { for (var n = 1; n <= 24; n++) { if (!used['F' + n]) { acc = 'F' + n; break; } } }
      }
      out[a] = acc; used[acc] = a;
    });
    return out;
  }
  function findConflict(hotkeys, action, accelerator) {
    var v = validateAccelerator(accelerator);
    if (!v.ok || !hotkeys) return null;
    for (var i = 0; i < ACTIONS.length; i++) {
      var a = ACTIONS[i];
      if (a !== action && hotkeys[a] === v.accelerator) return a;
    }
    return null;
  }
  // Build an accelerator from a KeyboardEvent-like object (renderer capture).
  // Returns null for modifier-only presses and Escape (caller cancels).
  function acceleratorFromEvent(e) {
    if (!e) return null;
    var key = e.key;
    if (!key || ['Control', 'Alt', 'Shift', 'Meta', 'CapsLock', 'Dead'].indexOf(key) >= 0) return null;
    if (key === 'Escape') return 'Escape';
    var raw = key;
    if (key === ' ' || key === 'Spacebar') raw = 'Space';
    else if (key.length === 1 && e.code && /^Key[A-Z]$/.test(e.code)) raw = e.code.slice(3);
    else if (key.length === 1 && e.code && /^Digit[0-9]$/.test(e.code)) raw = e.code.slice(5);
    var mods = [];
    if (e.ctrlKey) mods.push('Control');
    if (e.altKey) mods.push('Alt');
    if (e.shiftKey) mods.push('Shift');
    if (e.metaKey) mods.push('Super');
    return mods.concat([raw]).join('+');
  }
  return { DEFAULT_HOTKEYS: DEFAULT_HOTKEYS, ACTIONS: ACTIONS,
    validateAccelerator: validateAccelerator, sanitizeHotkeys: sanitizeHotkeys,
    findConflict: findConflict, isDefaultHotkeys: isDefaultHotkeys,
    acceleratorFromEvent: acceleratorFromEvent };
});
