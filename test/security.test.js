const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const path = require('path');
const { redactLog, isAllowedExternal, validateIpcArgs, CSP } = require('../security.js');
test('log redaction removes user content and truncates', () => {
  assert.ok(!redactLog('voice text=secretword done').includes('secretword'));
  assert.ok(redactLog('x'.repeat(900)).length < 560);
  assert.ok(!redactLog('C:\\Users\\omar\\file').includes('omar'));
});
test('external allowlist https only known hosts', () => {
  assert.equal(isAllowedExternal('https://github.com/OmarFn/okkhor'), true);
  assert.equal(isAllowedExternal('http://github.com/'), false);
  assert.equal(isAllowedExternal('https://evil.example/'), false);
  assert.equal(isAllowedExternal('file:///etc/passwd'), false);
});
test('IPC validation kinds and size limits', () => {
  assert.equal(validateIpcArgs('none', []), null);
  assert.ok(validateIpcArgs('none', ['x']));
  assert.ok(validateIpcArgs('text', ['x'.repeat(1024*1024+1)]));
  assert.equal(validateIpcArgs('voiceStatus', ['listening']), null);
  assert.ok(validateIpcArgs('voiceStatus', ['whatever']));
  assert.equal(validateIpcArgs('transcribe', [new Float32Array(16000), true]), null);
  assert.ok(validateIpcArgs('transcribe', [new Float32Array(16000*70), true]));
  assert.ok(validateIpcArgs('settings', [[]]));
});
test('CSP blocks network and objects; html files carry it', () => {
  assert.ok(CSP.includes("connect-src 'none'") && CSP.includes("object-src 'none'"));
  for (const f of ['index.html','voice-window.html','toast.html','toolbar.html']) {
    assert.ok(fs.readFileSync(path.join(__dirname,'..',f),'utf8').includes('Content-Security-Policy'), f);
  }
});
test('all BrowserWindows sandboxed, IPC via validated handle', () => {
  const main = fs.readFileSync(path.join(__dirname,'..','main.js'),'utf8');
  assert.equal((main.match(/sandbox: true/g)||[]).length, 4);
  assert.ok(!/^ipcMain\.handle\(/m.test(main));
  assert.ok(main.includes('guardWindow(win)') && main.includes('setWindowOpenHandler'));
});
