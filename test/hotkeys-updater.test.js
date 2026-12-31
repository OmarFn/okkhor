'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { DEFAULT_HOTKEYS, validateAccelerator, sanitizeHotkeys, findConflict, isDefaultHotkeys, acceleratorFromEvent } = require('../hotkeys.js');
const { sanitizeSettings, mergeSettings, DEFAULT_SETTINGS } = require('../settings.js');
const { INITIAL_UPDATE_STATE, reduceUpdate, canCheck, canInstall } = require('../updater-state.js');
const fs = require('fs'); const path = require('path');

test('hotkey validation: function key alone ok, plain letter rejected', () => {
  assert.deepStrictEqual(validateAccelerator('F2'), { ok: true, accelerator: 'F2' });
  assert.deepStrictEqual(validateAccelerator('f9'), { ok: true, accelerator: 'F9' });
  assert.strictEqual(validateAccelerator('b').ok, false);
  assert.strictEqual(validateAccelerator('Shift+B').ok, false);
  assert.strictEqual(validateAccelerator('Escape').ok, false);
  assert.strictEqual(validateAccelerator('Control').ok, false);
  assert.strictEqual(validateAccelerator('Control+Shift+B').accelerator, 'Control+Shift+B');
  assert.strictEqual(validateAccelerator('shift+ctrl+b').accelerator, 'Control+Shift+B');
  assert.strictEqual(validateAccelerator('Alt+F9').accelerator, 'Alt+F9');
  assert.strictEqual(validateAccelerator('Ctrl+Alt+Delete').accelerator, 'Control+Alt+Delete');
  assert.strictEqual(validateAccelerator('Control+B+C').ok, false);
  assert.strictEqual(validateAccelerator('').ok, false);
  assert.strictEqual(validateAccelerator(42).ok, false);
});

test('hotkey sanitize: defaults, invalid fallback, conflict resolution', () => {
  assert.deepStrictEqual(sanitizeHotkeys(null), { ...DEFAULT_HOTKEYS });
  assert.deepStrictEqual(sanitizeHotkeys({ toggle: 'x', voice: 'F7', voiceBackup: 'F8' }), { ...DEFAULT_HOTKEYS });
  const c = sanitizeHotkeys({ toggle: 'Control+Shift+B', voice: 'Control+Shift+B', voiceBackup: 'F8' });
  assert.strictEqual(c.toggle, 'Control+Shift+B');
  assert.notStrictEqual(c.voice, c.toggle);
  assert.strictEqual(new Set(Object.values(c)).size, 3);
  assert.strictEqual(isDefaultHotkeys(DEFAULT_HOTKEYS), true);
  assert.strictEqual(isDefaultHotkeys(c), false);
  assert.strictEqual(findConflict(DEFAULT_HOTKEYS, 'voice', 'F2'), 'toggle');
  assert.strictEqual(findConflict(DEFAULT_HOTKEYS, 'voice', 'F9'), null);
});

test('hotkey persistence through settings merge/sanitize', () => {
  const s = mergeSettings(DEFAULT_SETTINGS, { hotkeys: { toggle: 'Control+Shift+B' } });
  assert.strictEqual(s.hotkeys.toggle, 'Control+Shift+B');
  assert.strictEqual(s.hotkeys.voice, 'F7'); // untouched keys keep current values
  const round = sanitizeSettings(JSON.parse(JSON.stringify(s)));
  assert.deepStrictEqual(round.hotkeys, s.hotkeys);
  const bad = sanitizeSettings({ hotkeys: { toggle: 'b', voice: 'F2', voiceBackup: 'F2' } });
  assert.strictEqual(new Set(Object.values(bad.hotkeys)).size, 3);
  assert.strictEqual(DEFAULT_SETTINGS.autoCheckUpdates, true);
  assert.strictEqual(mergeSettings(DEFAULT_SETTINGS, { autoCheckUpdates: false }).autoCheckUpdates, false);
});

test('acceleratorFromEvent capture', () => {
  assert.strictEqual(acceleratorFromEvent({ key: 'F9' }), 'F9');
  assert.strictEqual(acceleratorFromEvent({ key: 'B', code: 'KeyB', ctrlKey: true, shiftKey: true }), 'Control+Shift+B');
  assert.strictEqual(acceleratorFromEvent({ key: 'Control', ctrlKey: true }), null);
  assert.strictEqual(acceleratorFromEvent({ key: 'Escape' }), 'Escape');
});

test('update state machine truthful transitions', () => {
  let s = { ...INITIAL_UPDATE_STATE };
  assert.strictEqual(canCheck(s, true), true);
  assert.strictEqual(canCheck(s, false), false);
  s = reduceUpdate(s, { type: 'check-start', manual: true });
  assert.strictEqual(s.phase, 'checking');
  s = reduceUpdate(s, { type: 'available', version: '1.0.3' });
  assert.strictEqual(s.phase, 'available'); assert.strictEqual(s.version, '1.0.3');
  s = reduceUpdate(s, { type: 'progress', percent: 42.6 });
  assert.strictEqual(s.phase, 'downloading'); assert.strictEqual(s.percent, 43);
  const during = reduceUpdate(s, { type: 'check-start' });
  assert.strictEqual(during.phase, 'downloading'); // check cannot interrupt download
  s = reduceUpdate(s, { type: 'downloaded', version: '1.0.3' });
  assert.strictEqual(s.phase, 'ready'); assert.strictEqual(canInstall(s), true);
  assert.strictEqual(reduceUpdate(s, { type: 'error', error: 'x' }).phase, 'ready');
  assert.strictEqual(reduceUpdate(INITIAL_UPDATE_STATE, { type: 'not-available', version: '1.0.2' }).phase, 'up-to-date');
  assert.strictEqual(reduceUpdate(INITIAL_UPDATE_STATE, { type: 'unavailable', error: 'dev-build' }).phase, 'unavailable');
  assert.strictEqual(reduceUpdate(INITIAL_UPDATE_STATE, { type: 'error', error: 'ENOTFOUND' }).phase, 'error');
  assert.strictEqual(reduceUpdate(INITIAL_UPDATE_STATE, { type: 'progress', percent: 10 }).phase, 'idle');
});

test('wiring: updater + hotkeys present in main/builder/workflow/website', () => {
  const root = path.join(__dirname, '..');
  const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
  assert.ok(main.includes("require('electron-updater')"));
  assert.ok(main.includes('quitAndInstall'));
  assert.ok(main.includes("'KEYS OFF'"));
  const yml = fs.readFileSync(path.join(root, 'electron-builder.yml'), 'utf8');
  assert.ok(yml.includes('provider: github') && yml.includes('repo: okkhor'));
  assert.ok(yml.includes('hotkeys.js') && yml.includes('updater-state.js'));
  const wf = fs.readFileSync(path.join(root, '.github/workflows/release.yml'), 'utf8');
  assert.ok(wf.includes('dist/latest.yml') && wf.includes('blockmap'));
  const docs = fs.readFileSync(path.join(root, 'docs/index.html'), 'utf8');
  assert.ok(!docs.includes('F2'), 'website must not promote F2');
  assert.ok(docs.includes('নিজের পছন্দের shortcut'));
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.strictEqual(pkg.version, '1.0.2');
  assert.strictEqual(pkg.dependencies['electron-updater'], '6.8.11');
});
