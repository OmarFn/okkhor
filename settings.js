// Okkhor v9 settings: pure defaults/validation (unit-tested, no Electron).
// Unknown keys are dropped, wrong types fall back to defaults, so a corrupt
// or hand-edited settings.json can never crash startup or enable surprises.
'use strict';
const { DEFAULT_HOTKEYS, sanitizeHotkeys } = require('./hotkeys.js');

const DEFAULT_SETTINGS = Object.freeze({
  showToast: true,          // mode-change toast (errors always show)
  voicePunctuation: true,   // danda/comma/question on final voice text
  autocorrect: true,        // dictionary words (ami -> আমি) in hook+editor+fallback
  launchAtLogin: false,     // Windows login item, starts in tray (--minimized)
  startInTray: false,       // hide main window on launch
  reduceMotion: false,
  editorAutosave: true,    // editor text kept in localStorage on this device      // calmer UI animation
  darkMode: true,           // premium dark theme by default in v9
  editorFontSize: 24,
  voiceMaxSeconds: 30,      // final decode cap (partial uses last 12s)
  autoCheckUpdates: true,   // check GitHub releases for updates on startup
  hotkeys: { ...DEFAULT_HOTKEYS } // toggle/voice/voiceBackup accelerators
});

const BOOL_KEYS = ['showToast', 'voicePunctuation', 'autocorrect',
  'launchAtLogin', 'startInTray', 'reduceMotion', 'darkMode', 'editorAutosave', 'autoCheckUpdates'];

function clampInt(v, min, max, fallback) {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function sanitizeSettings(input) {
  const out = { ...DEFAULT_SETTINGS, hotkeys: { ...DEFAULT_HOTKEYS } };
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out;
  for (const k of BOOL_KEYS) if (typeof input[k] === 'boolean') out[k] = input[k];
  out.editorFontSize = clampInt(input.editorFontSize, 14, 44, DEFAULT_SETTINGS.editorFontSize);
  out.voiceMaxSeconds = clampInt(input.voiceMaxSeconds, 10, 60, DEFAULT_SETTINGS.voiceMaxSeconds);
  out.hotkeys = sanitizeHotkeys(input.hotkeys);
  return out;
}

// Apply a partial patch from the renderer; only known keys, validated.
function mergeSettings(current, patch) {
  const base = sanitizeSettings(current);
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return base;
  const next = { ...base };
  for (const k of Object.keys(DEFAULT_SETTINGS)) {
    if (Object.prototype.hasOwnProperty.call(patch, k)) next[k] = patch[k];
  }
  if (patch.hotkeys && typeof patch.hotkeys === 'object' && !Array.isArray(patch.hotkeys)) next.hotkeys = { ...base.hotkeys, ...patch.hotkeys };
  return sanitizeSettings(next);
}

module.exports = { DEFAULT_SETTINGS, sanitizeSettings, mergeSettings };
