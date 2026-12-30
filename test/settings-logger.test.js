'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DEFAULT_SETTINGS, sanitizeSettings, mergeSettings } = require('../settings.js');
const { createLogger } = require('../logger.js');

test('settings defaults', () => {
  assert.strictEqual(DEFAULT_SETTINGS.showToast, true);
  assert.strictEqual(DEFAULT_SETTINGS.voicePunctuation, true);
  assert.strictEqual(DEFAULT_SETTINGS.autocorrect, true);
  assert.deepStrictEqual(sanitizeSettings(null), { ...DEFAULT_SETTINGS });
  assert.deepStrictEqual(sanitizeSettings('junk'), { ...DEFAULT_SETTINGS });
  assert.deepStrictEqual(sanitizeSettings([1, 2]), { ...DEFAULT_SETTINGS });
});

test('settings sanitize drops unknown keys and bad types', () => {
  const s = sanitizeSettings({ showToast: false, evil: true, editorFontSize: 999, voiceMaxSeconds: 'x', darkMode: 'yes' });
  assert.strictEqual(s.showToast, false);
  assert.strictEqual('evil' in s, false);
  assert.strictEqual(s.editorFontSize, 44);
  assert.strictEqual(s.voiceMaxSeconds, DEFAULT_SETTINGS.voiceMaxSeconds);
  assert.strictEqual(s.darkMode, DEFAULT_SETTINGS.darkMode);
});

test('settings merge applies only known validated patch keys', () => {
  const s = mergeSettings(DEFAULT_SETTINGS, { autocorrect: false, nope: 1, editorFontSize: 10 });
  assert.strictEqual(s.autocorrect, false);
  assert.strictEqual(s.editorFontSize, 14);
  assert.strictEqual('nope' in s, false);
  assert.deepStrictEqual(mergeSettings(s, null), s);
});

test('logger writes and rotates at maxBytes keeping .1/.2', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bo-log-'));
  const log = createLogger(dir, { maxBytes: 400, keep: 2 });
  for (let i = 0; i < 40; i++) log.info('line ' + i + ' ' + 'x'.repeat(30));
  assert.ok(fs.existsSync(log.file));
  assert.ok(fs.existsSync(log.file + '.1'));
  assert.ok(fs.statSync(log.file).size <= 500);
  const content = fs.readFileSync(log.file, 'utf8');
  assert.ok(content.includes('line 39'));
  log.error('boom');
  assert.ok(fs.readFileSync(log.file, 'utf8').includes('[ERROR] boom'));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('logger never throws on unwritable dir', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bo-log-'));
  const fileAsDir = path.join(dir, 'afile');
  fs.writeFileSync(fileAsDir, 'x');
  const log = createLogger(path.join(fileAsDir, 'sub'));
  assert.doesNotThrow(() => log.info('hello'));
  fs.rmSync(dir, { recursive: true, force: true });
});
