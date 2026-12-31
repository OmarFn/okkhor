// Okkhor v1.0.0 Avro Phonetic — TRUE keyboard mode. No overlay for F2.
// F2 = Bangla typing wherever the cursor is, F2 again = English.
// A Windows low-level keyboard hook (keyboard-hook.ps1, WH_KEYBOARD_LL)
// suppresses roman letters in Bangla mode and sends live Bangla Unicode
// with SendInput. F7 = offline Bangla voice (F8 backup), pasted at the cursor.
// App lives in the system tray; only a small toast shows mode changes.
const { app, BrowserWindow, ipcMain, dialog, session, Menu, globalShortcut, Tray, clipboard, screen, nativeImage } = require('electron');
const fs = require('fs');
const path = require('path');
const { spawn, execFile } = require('child_process');
const { makeToggleDebouncer, punctuate, sanitizeSamples, capSamples } = require('./voice-util.js');
const { DEFAULT_SETTINGS, sanitizeSettings, mergeSettings } = require('./settings.js');
const { createLogger } = require('./logger.js');
const { validateIpcArgs, isAllowedExternal, isLocalFileUrl, MAX_TEXT } = require('./security.js');
const { isDefaultHotkeys } = require('./hotkeys.js');
const { INITIAL_UPDATE_STATE, reduceUpdate, canCheck, canInstall } = require('./updater-state.js');
const { shell } = require('electron');
const APP_VERSION = '1.0.2';
const PUBLISHER = 'MD Omar Faruque';

let win = null, toast = null, voiceWin = null, tray = null, toolbar = null, trayClickTimer = null;
let mode = 'en';            // hook starts in English; F2 turns Bangla on
let hook = null, hookReady = false, hookRestarts = 0, hookRestarting = false, hookVersion = null;
let voiceActive = false;
let f7ShortcutOk = false, f8ShortcutOk = false;
let registeredAccelerators = []; // globalShortcuts we own (unregistered on change)
let updateState = { ...INITIAL_UPDATE_STATE };
function hk(action) { return (settings.hotkeys && settings.hotkeys[action]) || action; }
function customHotkeys() { return !isDefaultHotkeys(settings.hotkeys); }
// One F7/F8 press can arrive via globalShortcut (primary) AND the hook
// (backup); debounce so it toggles once, not start-then-instant-stop.
const voiceToggleGate = makeToggleDebouncer(700);
let fallback = false, fallbackReason = '', hookTimer = null, pingTimer = null, lastPong = 0, fbBuffer = '', fbSuppressUntil = 0;
let logger = null;
function log(msg) {
  try {
    if (!logger) logger = createLogger(app.getPath('userData'));
    logger.info(msg);
  } catch (e) { try { console.log(msg); } catch (_) {} }
}
function logError(msg) {
  try {
    if (!logger) logger = createLogger(app.getPath('userData'));
    logger.error(msg);
  } catch (e) { try { console.error(msg); } catch (_) {} }
}
// ---- settings (userData/settings.json, validated, corrupt-safe) ----
let settings = { ...DEFAULT_SETTINGS };
function settingsPath() { return path.join(app.getPath('userData'), 'settings.json'); }
function loadSettings() {
  try {
    const raw = fs.readFileSync(settingsPath(), 'utf8');
    settings = sanitizeSettings(JSON.parse(raw));
  } catch (e) {
    if (e.code !== 'ENOENT') {
      logError('settings load failed, using defaults: ' + e.message);
      try { fs.renameSync(settingsPath(), settingsPath() + '.corrupt-' + Date.now()); } catch (_) {}
    }
    settings = { ...DEFAULT_SETTINGS };
  }
  return settings;
}
function saveSettings() {
  try {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    const tmp = settingsPath() + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(settings, null, 2));
    fs.renameSync(tmp, settingsPath()); // atomic: a crash mid-write keeps the old file
  } catch (e) { logError('settings save failed: ' + e.message); }
}
function applySettings() {
  try { require('./transliterate.js').setAutocorrect(settings.autocorrect); } catch (e) {}
  if (hookReady) hookCommand(settings.autocorrect ? 'DICT ON' : 'DICT OFF');
  try {
    app.setLoginItemSettings({ openAtLogin: !!settings.launchAtLogin, args: ['--minimized'] });
  } catch (e) { logError('login item failed: ' + e.message); }
  if (win && !win.isDestroyed()) { win.webContents.send('settings', settings); win.webContents.send('update-status', updateState); }
  updateTray();
}
let toastTimer = null;
const hotkeyStatus = {};
const startMinimized = process.argv.includes('--minimized');

// F7/F8 voice runs in a window Omar never clicks. Without this, Chromium's
// autoplay policy can leave its AudioContext suspended forever: mic opens,
// "listening" shows, but no audio frame ever arrives and nothing is typed
// (the v8.1.0 "F8 diye kaj kore na" report). Must be set before ready.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) app.quit();
app.on('second-instance', () => { if (win) { win.show(); win.focus(); } });

function iconPath() {
  const packaged = path.join(process.resourcesPath || '', 'icon.png');
  return app.isPackaged && fs.existsSync(packaged) ? packaged : path.join(__dirname, 'build', 'icon.png');
}
function hookExePath() {
  const packaged = path.join(process.resourcesPath || '', 'OkkhorHook.exe');
  return app.isPackaged && fs.existsSync(packaged) ? packaged : path.join(__dirname, 'OkkhorHook.exe');
}

function guardWindow(w) {
  if (!w || w.isDestroyed()) return w;
  w.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternal(url)) shell.openExternal(url);
    else log('blocked window.open');
    return { action: 'deny' };
  });
  w.webContents.on('will-navigate', (e, url) => {
    if (!isLocalFileUrl(url)) { e.preventDefault(); if (isAllowedExternal(url)) shell.openExternal(url); log('blocked navigation'); }
  });
  w.webContents.on('will-attach-webview', (e) => e.preventDefault());
  return w;
}
function sendStatus() {
  hotkeyStatus['fallback'] = fallback; hotkeyStatus['fallbackReason'] = fallbackReason;
  hotkeyStatus['hotkeys'] = { ...settings.hotkeys };
  const custom = customHotkeys();
  // Truthful per-action status: default keys can be served by the hook;
  // custom keys depend solely on their globalShortcut registration.
  hotkeyStatus['toggle'] = custom || fallback ? !!hotkeyStatus['toggleShortcut'] : hookReady;
  hotkeyStatus['voice'] = custom || fallback ? !!f7ShortcutOk : !!(f7ShortcutOk || hookReady);
  hotkeyStatus['voiceBackup'] = custom || fallback ? !!f8ShortcutOk : !!(f8ShortcutOk || hookReady);
  hotkeyStatus['F2'] = hotkeyStatus['toggle']; hotkeyStatus['F7'] = hotkeyStatus['voice']; hotkeyStatus['F8'] = hotkeyStatus['voiceBackup'];
  if (win && !win.isDestroyed()) {
    win.webContents.send('hotkey-status', hotkeyStatus);
    win.webContents.send('mode', mode);
  }
  if (toolbar && !toolbar.isDestroyed()) { toolbar.webContents.send('mode', mode); toolbar.webContents.send('hotkey-status', hotkeyStatus); }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1080, height: 720, minWidth: 860, minHeight: 600,
    title: 'Okkhor — বাংলা টাইপিং', show: !startMinimized && !settings.startInTray, icon: iconPath(),
    backgroundColor: '#0c1626',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, allowRunningInsecureContent: false }
  });
  guardWindow(win);
  Menu.setApplicationMenu(null);
  win.loadFile('index.html');
  win.on('close', (e) => { if (!app.isQuitting) { e.preventDefault(); win.hide(); } });
  win.webContents.on('did-finish-load', sendStatus);
  win.webContents.on('render-process-gone', (e, d) => {
    logError('main renderer gone: ' + JSON.stringify(d));
    if (!app.isQuitting && win && !win.isDestroyed()) win.webContents.reload();
  });
}

// Small non-focusable toast: mode indicator only, never steals the cursor.
function createToast() {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  const W = 340, H = 84;
  toast = new BrowserWindow({
    width: W, height: H,
    x: Math.round((width - W) / 2), y: height - H - 18,
    frame: false, transparent: true, alwaysOnTop: true, skipTaskbar: true,
    show: false, resizable: false, hasShadow: false, focusable: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, allowRunningInsecureContent: false }
  });
  guardWindow(toast);
  toast.setIgnoreMouseEvents(true);
  toast.loadFile('toast.html');
}
function showToast(title, sub, ms, force) {
  if (!force && settings && settings.showToast === false) return;
  if (!toast || toast.isDestroyed()) createToast();
  const send = () => toast.webContents.send('toast', { title, sub });
  toast.showInactive();
  if (toast.webContents.isLoading()) toast.webContents.once('did-finish-load', send);
  else send();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    if (toast && !toast.isDestroyed()) {
      toast.webContents.send('toast-hide');
      setTimeout(() => { if (toast && !toast.isDestroyed()) toast.hide(); }, 220);
    }
  }, ms || 1400);
}

// Mini inline toolbar: tray double-click shows it, double-click again
// (or Tray) sends it back to the tray. All options in one small pill.
function createToolbar() {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  const W = 560, H = 76;
  toolbar = new BrowserWindow({
    width: W, height: H, x: Math.round((width - W) / 2), y: height - H - 14,
    frame: false, transparent: true, alwaysOnTop: true, skipTaskbar: true,
    show: false, resizable: false, hasShadow: false, icon: iconPath(),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, allowRunningInsecureContent: false }
  });
  guardWindow(toolbar);
  toolbar.loadFile('toolbar.html');
  toolbar.on('closed', () => { toolbar = null; });
}
function toggleToolbar() {
  if (!toolbar || toolbar.isDestroyed()) createToolbar();
  if (toolbar.isVisible()) hideToolbar();
  else { toolbar.show(); toolbar.focus(); sendStatus(); }
}
function hideToolbar() {
  if (!toolbar || toolbar.isDestroyed() || !toolbar.isVisible()) return;
  toolbar.webContents.send('toolbar-hide');
  setTimeout(() => { if (toolbar && !toolbar.isDestroyed()) toolbar.hide(); }, 230);
}

// Voice window: mic + offline ASR, result pasted at the cursor.
// v8.3.0: NOT fully hidden any more. A never-shown window can be denied /
// throttled for media capture and its AudioContext stays suspended, so F8
// appeared to do nothing. It is now a small always-on-top pill shown with
// showInactive() + focusable:false, so it never steals the cursor from the
// app Omar is typing in, but Chromium treats it as a real visible window
// and Omar can see that it is listening (with a live level meter).
function createVoiceWindow() {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  const W = 360, H = 76;
  voiceWin = new BrowserWindow({
    width: W, height: H, x: Math.round((width - W) / 2), y: height - H - 108,
    frame: false, transparent: true, alwaysOnTop: true, skipTaskbar: true,
    show: false, resizable: false, hasShadow: false, focusable: false, icon: iconPath(),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, allowRunningInsecureContent: false, backgroundThrottling: false }
  });
  guardWindow(voiceWin);
  voiceWin.loadFile('voice-window.html');
  voiceWin.webContents.on('render-process-gone', (e, d) => {
    logError('voice renderer gone: ' + JSON.stringify(d));
    voiceActive = false;
    if (voiceWin && !voiceWin.isDestroyed()) voiceWin.webContents.reload();
  });
  voiceWin.on('closed', () => { voiceWin = null; });
}
function toggleVoice(source) {
  if (!voiceToggleGate()) { log('toggleVoice duplicate ignored source=' + source); return; }
  log('toggleVoice source=' + source + ' voiceActive=' + voiceActive);
  if (!voiceWin || voiceWin.isDestroyed()) createVoiceWindow();
  // Immediate visible feedback on EVERY F7/F8 press, before mic/ASR start:
  // a silent hotkey is indistinguishable from a dead hotkey.
  if (!voiceActive) showToast('Mic চালু হচ্ছে…', 'বাংলায় বলুন, থামাতে আবার ' + hk('voice') + ' চাপুন', 4000);
  voiceWin.showInactive();
  // Warm the offline model while Omar speaks, so a model/DLL failure is
  // reported now instead of silently swallowing the final decode.
  setImmediate(() => { try { getRecognizer(); } catch (e) { log('recognizer warmup failed: ' + e.message); } });
  const send = () => voiceWin.webContents.send('voice-cmd', 'toggle');
  if (voiceWin.webContents.isLoading()) voiceWin.webContents.once('did-finish-load', send);
  else send();
}
function hideVoiceWindow() {
  if (voiceWin && !voiceWin.isDestroyed() && voiceWin.isVisible()) voiceWin.hide();
}

function onModeChanged(m, announce) {
  mode = m;
  updateTray();
  sendStatus();
  if (announce) {
    if (mode === 'bn') showToast('বাংলা চালু', 'যেখানে লিখছেন সেখানেই বাংলা হবে • ' + hk('toggle') + ' = English');
    else showToast('English', hk('toggle') + ' চাপলে বাংলা চালু হবে');
  }
}

// ---- keyboard hook helper (precompiled OkkhorHook.exe, WH_KEYBOARD_LL) ----
// v5 used PowerShell Add-Type to compile C# at runtime: AMSI/Defender can block
// that, and its INPUT struct was 32 bytes (must be 40 on x64) so SendInput
// silently failed and Bangla never appeared. v6 ships a precompiled exe with
// the struct fixed, logs everything, and falls back to uiohook word
// replacement if the helper does not report READY within 5 seconds.
function startHook() {
  if (hook && !hook.killed) { log('startHook ignored: already running'); return; }
  if (process.platform !== 'win32' || fallback) { if (!fallback) activateFallback('not-win32'); return; }
  // Kill any stale hook from a previous version/crash BEFORE spawning ours.
  // Two hooks alive = alternating chain front, desynced buffers, garbled
  // rendering (ববাংলাদেশে) and F2 toggling the wrong instance (v7.2 video).
  if (!startHook.cleaned) {
    startHook.cleaned = true;
    execFile('taskkill', ['/F', '/IM', 'OkkhorHook.exe'], { windowsHide: true },
      () => setTimeout(startHook, 350));
    return;
  }
  const exe = hookExePath();
  log('starting hook: ' + exe + ' exists=' + fs.existsSync(exe));
  if (!fs.existsSync(exe)) { activateFallback('hook-exe-missing'); return; }
  let proc;
  try {
    proc = spawn(exe, [], { windowsHide: true });
    hook = proc;
  } catch (e) { log('hook spawn threw: ' + e.message); activateFallback('spawn-threw'); return; }
  clearTimeout(hookTimer);
  // 15s, not 5s: first run of an unsigned helper can sit in a Defender scan.
  hookTimer = setTimeout(() => {
    if (hook === proc && !hookReady && !fallback) { log('hook READY timeout'); activateFallback('ready-timeout'); }
  }, 15000);
  let buf = '';
  hook.stdout.setEncoding('utf8');
  hook.stdout.on('data', (chunk) => {
    buf += chunk;
    let idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      log('hook: ' + line);
      if (line.startsWith('READY')) {
        hookReady = true; hookRestarts = 0; clearTimeout(hookTimer); lastPong = Date.now();
        const parts = line.split(/\s+/);
        hookVersion = parts[2] || 'unknown';
        log('hook ready version=' + hookVersion);
        if (!(parseInt(hookVersion,10) >= 9)) { logError('incompatible hook version, fallback'); activateFallback('hook-version-incompatible'); return; }
        hookCommand(settings.autocorrect ? 'DICT ON' : 'DICT OFF');
        // Custom hotkeys are owned by globalShortcut; the hook must not
        // also fire its built-in F2/F7/F8. Defaults keep hook keys on.
        hookCommand(customHotkeys() ? 'KEYS OFF' : 'KEYS ON');
        showToast('Okkhor ready', hk('toggle') + ' = বাংলা/English যেকোনো জায়গায় • ' + hk('voice') + ' = Voice (' + hk('voiceBackup') + ' backup)', 2200);
        onModeChanged(parts[1] === 'bn' ? 'bn' : 'en', false);
      } else if (line === 'MODE bn') onModeChanged('bn', true);
      else if (line === 'MODE en') onModeChanged('en', true);
      else if (line === 'PONG') lastPong = Date.now();
      else if (line === 'F7') toggleVoice('hook-f7');
      else if (line === 'F8') toggleVoice('hook-f8');
      else if (line.startsWith('ERROR')) { log('hook error line'); activateFallback('hook-error'); }
    }
  });
  hook.stderr.setEncoding('utf8');
  hook.stderr.on('data', (d) => log('hook stderr: ' + d.trim()));
  hook.on('error', (e) => { log('hook spawn error: ' + e.message); activateFallback('spawn-error'); });
  if (hook.stdin) hook.stdin.on('error', (e) => log('hook stdin error: ' + e.message));
  proc.on('exit', (code) => {
    log('hook exited code=' + code + ' restarts=' + hookRestarts);
    if (hook !== proc) return; // stale exit from an already-replaced helper
    hook = null;
    const wasReady = hookReady;
    hookReady = false; sendStatus();
    if (app.isQuitting || fallback) return;
    // Watchdog asked for this restart: start a fresh helper instead of
    // treating our own kill as a crash and falling back permanently.
    if (hookRestarting) { hookRestarting = false; setTimeout(startHook, 800); return; }
    if (wasReady && hookRestarts < 5) {
      hookRestarts++;
      const delay = Math.min(15000, 1200 * Math.pow(2, hookRestarts - 1));
      log('hook restart ' + hookRestarts + '/5 in ' + delay + 'ms');
      setTimeout(startHook, delay);
    }
    else activateFallback('hook-exited');
  });
}
function hookCommand(cmd) {
  if (hook && hook.stdin && hook.stdin.writable) { try { hook.stdin.write(cmd + '\n'); } catch (e) { log('hookCommand failed ' + e.message); } }
}
function toggleMode() {
  if (fallback) { fbBuffer = ''; onModeChanged(mode === 'bn' ? 'en' : 'bn', true); }
  else if (hookReady) hookCommand('TOGGLE');
  // Hook still starting (first-run AV scan can take seconds): wait for it.
  // Killing it into permanent fallback for one early click was the bug;
  // the READY timeout still falls back if it truly never starts.
  else { log('toggle before hook ready, waiting'); showToast('Okkhor চালু হচ্ছে…', 'একটু অপেক্ষা করে আবার ' + hk('toggle') + ' চাপুন', 2000); }
}

// ---- fallback engine: globalShortcut F2/F7/F8 + uiohook word replacement ----
// Roman word is typed normally; on Space/Enter/punctuation it is deleted and
// the Bangla word pasted in its place. Slower than the hook, but works even
// if the helper exe is blocked.
function activateFallback(reason) {
  if (fallback) return;
  fallback = true; fallbackReason = reason; hookReady = false; clearTimeout(hookTimer);
  log('FALLBACK activated: ' + reason);
  if (hook) { try { hook.kill(); } catch (e) {} hook = null; }
  registerHotkeys();
  try {
    const { uIOhook, UiohookKey } = require('uiohook-napi');
    const rev = {};
    for (const [name, code] of Object.entries(UiohookKey)) rev[code] = name;
    uIOhook.on('keydown', (e) => {
      if (Date.now() < fbSuppressUntil || mode !== 'bn') return;
      const name = rev[e.keycode];
      // Modifier-only keys (Shift for capital O etc.) must not clear the
      // word buffer; v7.1.0 cleared it, so "bhalO" became ভাল + ও.
      if (!name || /^(Shift|ShiftRight|Ctrl|CtrlRight|Alt|AltRight|Meta|MetaRight|CapsLock|NumLock|ScrollLock)$/.test(name)) return;
      if (e.ctrlKey || e.altKey || e.metaKey) { fbBuffer = ''; return; }
      const punct = { Backquote: e.shiftKey ? '~' : '`', Quote: "'", Semicolon: e.shiftKey ? ':' : ';',
        Comma: e.shiftKey ? '<' : ',', Slash: e.shiftKey ? '?' : '/' };
      if (/^[A-Z]$/.test(name)) fbBuffer += e.shiftKey ? name : name.toLowerCase();
      else if (/^[0-9]$/.test(name)) fbBuffer += e.shiftKey ? ')!@#$%^&*('[+name] : name;
      else if (/^Numpad[0-9]$/.test(name)) fbBuffer += name.slice(-1);
      else if (punct[name] && /^[`'~:,$^]$/.test(punct[name])) fbBuffer += punct[name];
      else if (name === 'Backspace') fbBuffer = fbBuffer.slice(0, -1);
      else if (name === 'Period' || name === 'NumpadDecimal') fbReplace('।');
      else if (name === 'Space' || name === 'Enter' || name === 'Tab') fbReplace(name === 'Space' ? ' ' : '');
      else fbBuffer = '';
    });
    uIOhook.start();
    log('uiohook fallback listener started');
  } catch (e) { log('uiohook failed: ' + e.message); }
  sendStatus();
  showToast('Okkhor backup mode', hk('toggle') + ' = বাংলা/English, ' + hk('voice') + ' = Voice (' + hk('voiceBackup') + ' backup)', 2600);
}
function fbReplace(suffix) {
  const word = fbBuffer; fbBuffer = '';
  if (!word && suffix !== '।') return;
  let bn = word;
  try { bn = require('./transliterate.js').transliterate(word); } catch (e) { log('transliterate failed ' + e.message); }
  const del = word.length + (suffix ? 1 : 0);
  fbSuppressUntil = Date.now() + 1500;
  const old = clipboard.readText();
  clipboard.writeText(bn + suffix);
  setTimeout(() => {
    execFile('powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command',
       'Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait("{BS ' + del + '}^v")'],
      { windowsHide: true },
      (err) => { if (err) logError('fbReplace SendKeys failed: ' + err.message); setTimeout(() => { try { if (old && clipboard.readText() === bn + suffix) clipboard.writeText(old); } catch (e) {} }, 600); });
  }, 60);
}

// Voice keys are registered HERE as the primary path. v8.3.0 did this
// for F8 because Omar's F8 key did nothing while the Voice button and
// F2 worked. v8.4.0: Omar asked for F7 instead ("accha f7 e de, ami f8
// diye kaj korate parlam na"), so F7 is now the PRIMARY voice key and
// F8 stays registered as backup. The hook also emits F7/F8 as backup
// for when a registration fails; toggleVoice debounces double delivery
// (700ms), so one press arriving via shortcut + hook toggles once.
// F2 stays hook-only (it works; registering it here too would
// double-toggle, the old v3 bug).
function registerHotkeys() {
  // Unregister everything we previously owned, then register current set.
  for (const acc of registeredAccelerators) {
    try { if (globalShortcut.isRegistered(acc)) globalShortcut.unregister(acc); } catch (e) {}
  }
  registeredAccelerators = [];
  const custom = customHotkeys();
  const tryReg = (acc, fn) => {
    try {
      const ok = globalShortcut.register(acc, fn);
      if (ok) registeredAccelerators.push(acc);
      log('globalShortcut ' + acc + ' registered=' + ok);
      return ok;
    } catch (e) { log('globalShortcut ' + acc + ' failed: ' + e.message); return false; }
  };
  // Default toggle stays hook-only (registering it too double-toggles);
  // custom toggle, and any toggle in fallback, uses globalShortcut.
  hotkeyStatus['toggleShortcut'] = (custom || fallback) ? tryReg(hk('toggle'), toggleMode) : false;
  f7ShortcutOk = tryReg(hk('voice'), () => toggleVoice('shortcut-voice'));
  f8ShortcutOk = tryReg(hk('voiceBackup'), () => toggleVoice('shortcut-voice-backup'));
  // Fixed backups, skipped if the user claimed those combos themselves.
  const claimed = [hk('toggle'), hk('voice'), hk('voiceBackup')];
  for (const [key, fn] of [['Control+Shift+B', toggleMode], ['Control+Shift+V', () => toggleVoice('backup')]]) {
    hotkeyStatus[key] = claimed.includes(key) ? true : tryReg(key, fn);
  }
  if (hookReady) hookCommand(custom ? 'KEYS OFF' : 'KEYS ON');
  sendStatus();
  updateTray();
}
function registerBackups() { registerHotkeys(); }

// ---- auto-update (electron-updater, GitHub releases OmarFn/okkhor) ----
let autoUpdater = null;
function setUpdateState(event) {
  updateState = reduceUpdate(updateState, event);
  log('update phase=' + updateState.phase + (updateState.version ? ' version=' + updateState.version : '') +
    (updateState.percent != null ? ' percent=' + updateState.percent : '') +
    (updateState.error ? ' error=' + updateState.error : ''));
  if (win && !win.isDestroyed()) win.webContents.send('update-status', updateState);
  updateTray();
  return updateState;
}
function initUpdater() {
  if (!app.isPackaged) { setUpdateState({ type: 'unavailable', error: 'dev-build' }); return null; }
  if (autoUpdater) return autoUpdater;
  try {
    autoUpdater = require('electron-updater').autoUpdater;
    autoUpdater.autoDownload = true;       // progress is shown in Settings/tray
    autoUpdater.autoInstallOnAppQuit = false; // install only on user action
    autoUpdater.on('update-available', (info) => {
      setUpdateState({ type: 'available', version: info && info.version });
      showToast('Update পাওয়া গেছে', 'Okkhor v' + (info && info.version) + ' download হচ্ছে…', 3600, true);
    });
    autoUpdater.on('update-not-available', (info) => setUpdateState({ type: 'not-available', version: info && info.version }));
    autoUpdater.on('download-progress', (p) => setUpdateState({ type: 'progress', percent: p && p.percent }));
    autoUpdater.on('update-downloaded', (info) => {
      setUpdateState({ type: 'downloaded', version: info && info.version });
      showToast('Update ready', 'Settings থেকে Restart করে install করুন', 5200, true);
    });
    autoUpdater.on('error', (e) => setUpdateState({ type: 'error', error: e && e.message }));
  } catch (e) {
    autoUpdater = null;
    setUpdateState({ type: 'error', error: e.message });
  }
  return autoUpdater;
}
async function checkForUpdates(manual) {
  if (!app.isPackaged) return setUpdateState({ type: 'unavailable', error: 'dev-build', manual });
  if (!canCheck(updateState, app.isPackaged)) return updateState;
  const up = initUpdater();
  if (!up) return updateState;
  setUpdateState({ type: 'check-start', manual });
  try { await up.checkForUpdates(); }
  catch (e) { setUpdateState({ type: 'error', error: e && e.message }); }
  return updateState;
}
function installUpdate() {
  if (!canInstall(updateState) || !autoUpdater) return false;
  app.isQuitting = true;
  try { autoUpdater.quitAndInstall(false, true); return true; }
  catch (e) { app.isQuitting = false; setUpdateState({ type: 'error', error: e.message }); return false; }
}

function updateTray() {
  if (!tray) return;
  tray.setToolTip(mode === 'bn'
    ? 'Okkhor — বাংলা চালু (' + hk('toggle') + ' = English, ' + hk('voice') + ' = Voice)'
    : 'Okkhor — English (' + hk('toggle') + ' = বাংলা, ' + hk('voice') + ' = Voice)');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: mode === 'bn' ? 'বাংলা চালু — ' + hk('toggle') + ' চাপলে English' : 'English — ' + hk('toggle') + ' চাপলে বাংলা', click: toggleMode },
    { label: 'Voice Typing (' + hk('voice') + ', ' + hk('voiceBackup') + ' backup)', click: () => toggleVoice('tray') },
    { label: 'Mini toolbar (double-click tray)', click: toggleToolbar },
    { type: 'separator' },
    { label: 'Okkhor খুলুন', click: () => { if (win && !win.isDestroyed()) { win.show(); win.focus(); } } },
    { label: 'System tray-তে রাখুন', click: () => { if (win && !win.isDestroyed()) win.hide(); } },
    { label: 'Windows চালু হলে শুরু (tray-তে)', type: 'checkbox',
      // Must query with the same args we register, or Windows/Electron
      // reports openAtLogin=false and the checkbox can never show on.
      checked: app.getLoginItemSettings({ args: ['--minimized'] }).openAtLogin,
      click: (item) => { settings.launchAtLogin = item.checked; saveSettings(); applySettings(); } },
    { type: 'separator' },
    { label: 'Okkhor v' + APP_VERSION + (fallback ? ' (backup mode)' : ''), enabled: false },
    updateState.phase === 'ready'
      ? { label: 'Update ready (v' + updateState.version + ') — Restart করে install', click: () => installUpdate() }
      : { label: updateState.phase === 'downloading' ? 'Update download হচ্ছে ' + updateState.percent + '%'
          : updateState.phase === 'checking' ? 'Update check হচ্ছে…' : 'Check for updates',
          enabled: updateState.phase !== 'checking' && updateState.phase !== 'downloading',
          click: () => checkForUpdates(true) },
    { label: 'Log folder খুলুন', click: () => { try { require('electron').shell.openPath(app.getPath('userData')); } catch (e) { logError('open log folder: ' + e.message); } } },
    { label: 'Log মুছুন (clear logs)', click: () => { try { if (!logger) logger = createLogger(app.getPath('userData')); logger.clear(); } catch (e) {} } },
    { label: 'বন্ধ করুন', click: () => { app.isQuitting = true; app.quit(); } }
  ]));
}
function createTray() {
  const img = nativeImage.createFromPath(iconPath());
  tray = new Tray(img.isEmpty() ? nativeImage.createEmpty() : img.resize({ width: 16, height: 16 }));
  updateTray();
  // Single click toggles main window (debounced so double-click does not
  // also fire it twice); double-click toggles the mini toolbar.
  tray.on('click', () => {
    clearTimeout(trayClickTimer);
    trayClickTimer = setTimeout(() => {
      if (!win || win.isDestroyed()) return;
      if (win.isVisible()) win.hide(); else { win.show(); win.focus(); }
    }, 280);
  });
  tray.on('double-click', () => { clearTimeout(trayClickTimer); toggleToolbar(); });
}

process.on('uncaughtException', (e) => { logError('uncaughtException: ' + (e && e.stack || e)); });
process.on('unhandledRejection', (e) => { logError('unhandledRejection: ' + (e && e.stack || e)); });
app.whenReady().then(() => {
  if (!gotSingleInstanceLock) return; // second copy must not start tray/hook
  loadSettings();
  log('Okkhor v' + APP_VERSION + ' starting platform=' + process.platform + ' electron=' + process.versions.electron + ' settings=' + JSON.stringify(settings));
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb) =>
    cb((permission === 'media' || permission === 'microphone') && voiceWin && !voiceWin.isDestroyed() && wc === voiceWin.webContents));
  // getUserMedia also consults the CHECK handler; without it Chromium can
  // deny the hidden/never-focused voice window before requesting.
  session.defaultSession.setPermissionCheckHandler((wc, permission) =>
    (permission === 'media' || permission === 'microphone') && voiceWin && !voiceWin.isDestroyed() && wc === voiceWin.webContents);
  createWindow();
  createToast();
  createToolbar();
  createVoiceWindow();
  try { createTray(); } catch (e) { console.error('tray', e); }
  registerHotkeys();
  applySettings();
  if (settings.autoCheckUpdates) setTimeout(() => checkForUpdates(false), 4000);
  startHook();
  pingTimer = setInterval(() => {
    if (fallback || app.isQuitting) return;
    if (hookReady && Date.now() - lastPong > 35000) {
      log('hook watchdog: no PONG, restarting hook');
      // Flag first: the exit handler must restart, not fall back. (v7 set
      // hookReady=false then killed, so exit saw wasReady=false and went
      // to permanent fallback; the scheduled startHook then no-opped.)
      hookRestarting = true;
      if (hook) { try { hook.kill(); } catch (e) {} }
      else { hookRestarting = false; setTimeout(startHook, 800); }
    } else if (hookReady) hookCommand('PING');
  }, 10000);
  if (startMinimized) showToast('Okkhor tray-তে আছে', hk('toggle') + ' = বাংলা/English • ' + hk('voice') + ' = Voice (' + hk('voiceBackup') + ' backup)', 2200);
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('before-quit', () => {
  app.isQuitting = true;
  clearInterval(pingTimer); clearTimeout(hookTimer); clearTimeout(toastTimer); clearTimeout(trayClickTimer);
  hookCommand('QUIT');
  if (hook) { try { hook.kill('SIGKILL'); } catch (e) {} }
});
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => { /* tray app stays alive */ });

// ---- paste text at the cursor (voice result) ----
async function pasteAtCursor(text) {
  if (!text) return false;
  const old = clipboard.readText();
  clipboard.writeText(text);
  await new Promise(r => setTimeout(r, 120));
  if (process.platform === 'win32') {
    execFile('powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command',
       'Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait("^v")'],
      { windowsHide: true },
      (err) => {
        if (err) { logError('paste SendKeys failed: ' + err.message); showToast('Paste হয়নি', 'লেখা clipboard-এ আছে, Ctrl+V চাপুন', 4200, true); }
        // Only restore the old clipboard if ours is still there; never
        // clobber something Omar copied in the meantime.
        setTimeout(() => { try { if (old && clipboard.readText() === text) clipboard.writeText(old); } catch (e) {} }, 700);
      });
  }
  return true;
}

// ---- IPC (sender + argument validated; renderer is untrusted) ----
const IPC_KIND = { 'voice-status':'voiceStatus','voice-done':'text','set-settings':'settings','save-file':'text','transcribe':'transcribe' };
const IPC_WINDOWS = { 'voice-status':['voice'],'voice-done':['voice'],'transcribe':['voice','main'],
  'toggle-mode':['main','toolbar'],'toggle-voice':['main','toolbar'],'open-main':['toolbar'],'hide-toolbar':['toolbar'],
  'quit-app':['main','toolbar'] };
function senderKind(e) {
  const wc = e && e.sender;
  if (win && !win.isDestroyed() && wc === win.webContents) return 'main';
  if (toolbar && !toolbar.isDestroyed() && wc === toolbar.webContents) return 'toolbar';
  if (voiceWin && !voiceWin.isDestroyed() && wc === voiceWin.webContents) return 'voice';
  if (toast && !toast.isDestroyed() && wc === toast.webContents) return 'toast';
  return null;
}
function handle(channel, fn) {
  ipcMain.handle(channel, (e, ...args) => {
    const kind = senderKind(e);
    const allowed = IPC_WINDOWS[channel] || ['main'];
    if (!kind || !allowed.includes(kind)) { logError('IPC rejected sender channel=' + channel); throw new Error('IPC sender not allowed'); }
    const err = validateIpcArgs(IPC_KIND[channel] || 'none', args);
    if (err) { logError('IPC rejected args channel=' + channel + ' reason=' + err); throw new Error('Invalid IPC arguments'); }
    return fn(e, ...args);
  });
}
handle('get-hotkey-status', () => hotkeyStatus);
handle('get-mode', () => mode);
handle('toggle-mode', () => { toggleMode(); return true; });
handle('toggle-voice', () => { toggleVoice('button'); return true; });
handle('open-main', () => { hideToolbar(); if (win && !win.isDestroyed()) { win.show(); win.focus(); } return true; });
handle('hide-toolbar', () => { hideToolbar(); return true; });
handle('quit-app', () => { app.isQuitting = true; app.quit(); return true; });
handle('retry-hotkeys', () => { registerHotkeys(); log('retry-hotkeys fallback=' + fallback); return hotkeyStatus; });
handle('get-update-status', () => updateState);
handle('check-updates', () => checkForUpdates(true));
handle('install-update', () => installUpdate());
handle('minimize-to-tray', () => {
  if (win) win.hide();
  showToast('Okkhor tray-তে আছে', 'যেকোনো জায়গায় ' + hk('toggle') + ' = বাংলা/English, ' + hk('voice') + ' = Voice (' + hk('voiceBackup') + ' backup)', 2000);
  return true;
});
handle('voice-status', (e, s) => {
  log('voice-status: ' + s);
  if (s === 'listening') { voiceActive = true; showToast('শুনছি… বাংলায় বলুন', 'থামাতে আবার ' + hk('voice') + ' চাপুন', 60000); }
  else if (s && s.startsWith('error:')) {
    voiceActive = false;
    hideVoiceWindow();
    const detail = s.slice(6).trim();
    // Show the REAL reason (mic denied vs model/DLL vs no audio frames).
    // v8.1.0 swallowed decode errors in a no-op onStatus and blamed the
    // mic for everything, so F8 failed silently with no clue.
    showToast('Voice হয়নি', (detail || 'Windows Settings > Privacy > Microphone চালু করুন').slice(0, 140), 5200, true);
  } else { voiceActive = false; hideVoiceWindow(); }
  return true;
});
handle('voice-done', async (e, text) => {
  voiceActive = false;
  hideVoiceWindow();
  clearTimeout(toastTimer);
  if (toast && !toast.isDestroyed()) toast.hide();
  log('voice-done chars=' + (text ? text.trim().length : 0)); // never log transcript content
  if (text && text.trim()) { await pasteAtCursor(text.trim() + ' '); showToast('Voice লেখা বসেছে', text.trim().slice(0, 80), 2200); }
  else showToast('কিছু শোনা যায়নি', 'আবার ' + hk('voice') + ' চেপে mic-এর কাছে বাংলায় বলুন', 3200);
  return true;
});
handle('get-settings', () => settings);
handle('set-settings', (e, patch) => {
  const prevHotkeys = JSON.stringify(settings.hotkeys);
  settings = mergeSettings(settings, patch);
  saveSettings();
  applySettings();
  if (JSON.stringify(settings.hotkeys) !== prevHotkeys) registerHotkeys();
  log('settings updated: ' + JSON.stringify(settings));
  return settings;
});
handle('get-diagnostics', () => ({
  version: APP_VERSION,
  hookVersion, hookReady, fallback, mode, voiceActive,
  platform: process.platform, electron: process.versions.electron,
  userData: app.getPath('userData'),
  logFile: logger ? logger.file : path.join(app.getPath('userData'), 'okkhor.log'),
  hotkeys: hotkeyStatus, settings, update: updateState
}));
handle('clear-logs', () => {
  try { if (!logger) logger = createLogger(app.getPath('userData')); logger.clear(); return true; }
  catch (e) { return false; }
});
handle('open-log-folder', () => {
  try { require('electron').shell.openPath(app.getPath('userData')); return true; }
  catch (e) { logError('open log folder: ' + e.message); return false; }
});
handle('save-file', async (e, text) => {
  const r = await dialog.showSaveDialog(win, { title: 'Save Bangla text', defaultPath: 'okkhor.txt', filters: [{ name: 'Text', extensions: ['txt'] }] });
  if (r.canceled || !r.filePath) return null;
  fs.writeFileSync(r.filePath, text, 'utf8'); return r.filePath;
});
handle('open-file', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Open text file', filters: [{ name: 'Text', extensions: ['txt'] }], properties: ['openFile'] });
  if (r.canceled || !r.filePaths.length) return null;
  const st = fs.statSync(r.filePaths[0]);
  if (st.size > MAX_TEXT) throw new Error('File too large (max 1 MB)');
  return fs.readFileSync(r.filePaths[0], 'utf8');
});

// ---- offline Bengali ASR (sherpa-onnx Bangla Zipformer, bundled model) ----
let recognizer = null;
function getRecognizer() {
  if (recognizer) return recognizer;
  const sherpa = require('sherpa-onnx-node');
  const base = app.isPackaged ? path.join(process.resourcesPath, 'model-bn') : path.join(__dirname, 'model-bn');
  for (const f of ['encoder.onnx', 'decoder.onnx', 'joiner.onnx', 'tokens.txt']) {
    if (!fs.existsSync(path.join(base, f))) throw new Error('Voice model file missing: ' + f);
  }
  log('loading voice model from ' + base);
  recognizer = new sherpa.OfflineRecognizer({
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: {
      transducer: {
        encoder: path.join(base, 'encoder.onnx'),
        decoder: path.join(base, 'decoder.onnx'),
        joiner: path.join(base, 'joiner.onnx')
      },
      tokens: path.join(base, 'tokens.txt'),
      numThreads: 4, provider: 'cpu', debug: 0, modelType: 'transducer'
    },
    decodingMethod: 'modified_beam_search', maxActivePaths: 4
  });
  return recognizer;
}
let transcribeChain = Promise.resolve();
handle('transcribe', (e, buf, isFinal) => {
  // Serialize decodes: a partial and the final must never run the native
  // recognizer concurrently, and the final must see a clean state.
  const run = () => transcribeInner(buf, isFinal);
  const p = transcribeChain.then(run, run);
  transcribeChain = p.catch(() => {});
  return p;
});
async function transcribeInner(buf, isFinal) {
  // Accept whatever IPC delivers (Float32Array / ArrayBuffer / Uint8Array)
  // instead of assuming an ArrayBuffer; a wrong assumption here silently
  // produced empty/garbled samples and no text.
  let samples;
  if (buf instanceof Float32Array) samples = buf;
  else if (buf instanceof ArrayBuffer) samples = new Float32Array(buf);
  else if (ArrayBuffer.isView(buf)) samples = new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.byteLength / 4));
  else throw new Error('Voice audio format bujhte parini');
  if (!samples.length) return '';
  samples = capSamples(sanitizeSamples(samples), isFinal ? settings.voiceMaxSeconds : 12);
  const rec = getRecognizer();
  const stream = rec.createStream();
  stream.acceptWaveform({ sampleRate: 16000, samples });
  rec.decode(stream);
  const raw = (rec.getResult(stream).text || '').trim();
  // Model gives bare words; add danda/comma/question on the final text
  // (partials stay bare so marks do not flicker while speaking).
  const text = (isFinal && settings.voicePunctuation) ? punctuate(raw) : raw;
  log('transcribe samples=' + samples.length + ' final=' + !!isFinal + ' chars=' + text.length); // never log transcript content
  return text;
}
