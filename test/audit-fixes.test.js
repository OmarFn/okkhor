const { test } = require('node:test'); const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { createLogger } = require('../logger.js');
const { sanitizeSettings } = require('../settings.js');
test('logger clear empties log and rotated files', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'okkhor-'));
  const l = createLogger(dir); l.info('hello chars=5');
  fs.writeFileSync(l.file + '.1', 'old');
  l.clear();
  assert.strictEqual(fs.readFileSync(l.file, 'utf8'), '');
  assert.ok(!fs.existsSync(l.file + '.1'));
});
test('editorAutosave setting defaults on, can turn off', () => {
  assert.strictEqual(sanitizeSettings({}).editorAutosave, true);
  assert.strictEqual(sanitizeSettings({ editorAutosave: false }).editorAutosave, false);
});
test('main.js never logs transcript text', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  assert.ok(!/log\([^)]*text=/.test(src), 'transcript text in log call');
});
