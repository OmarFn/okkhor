const editor = document.getElementById('editor');
const statusEl = document.getElementById('status');
const countEl = document.getElementById('count');
let mode = localStorage.getItem('bo-mode') || 'phonetic';
let currentHotkeys = { toggle: 'F2', voice: 'F7', voiceBackup: 'F8' };
function hkLabel(a) { return currentHotkeys[a] || a; }
function renderHotkeyLabels() {
  document.querySelectorAll('.hk-toggle').forEach(el => el.textContent = hkLabel('toggle'));
  document.querySelectorAll('.hk-voice').forEach(el => el.textContent = hkLabel('voice'));
  document.querySelectorAll('.hk-backup').forEach(el => el.textContent = hkLabel('voiceBackup'));
  const kt = document.getElementById('kbdToggle'); if (kt) kt.textContent = hkLabel('toggle');
  const kv = document.getElementById('kbdVoice'); if (kv) kv.textContent = hkLabel('voice');
  document.querySelectorAll('.hotkey-btn').forEach(b => { if (!b.classList.contains('recording')) b.textContent = hkLabel(b.dataset.hotkey); });
}

// restore autosave
let autosaveOn = localStorage.getItem('bo-autosave') !== '0';
editor.value = autosaveOn ? (localStorage.getItem('bo-text') || '') : '';
if (localStorage.getItem('bo-dark') === '0') document.body.classList.remove('dark');
const fontRange = document.getElementById('fontRange');
fontRange.value = localStorage.getItem('bo-font') || 24;
editor.style.fontSize = fontRange.value + 'px';

function setStatus(t) { statusEl.textContent = t; }
function updateCount() {
  const t = editor.value.trim();
  const words = t ? t.split(/\s+/).length : 0;
  countEl.textContent = words + ' শব্দ • ' + editor.value.length + ' অক্ষর';
  if (autosaveOn) localStorage.setItem('bo-text', editor.value); else localStorage.removeItem('bo-text');
  document.getElementById('savedNote').textContent = editor.value ? (autosaveOn ? 'Auto-saved on this device ✓' : 'Auto-save বন্ধ') : '';
}
editor.addEventListener('input', updateCount); updateCount();

// ---- modes ----
document.querySelectorAll('.mode').forEach(b => {
  b.classList.toggle('active', b.dataset.mode === mode);
  b.onclick = () => {
    mode = b.dataset.mode; localStorage.setItem('bo-mode', mode);
    document.querySelectorAll('.mode').forEach(x => x.classList.toggle('active', x === b));
    setStatus(mode === 'phonetic' ? 'Phonetic mode: ইংরেজি অক্ষরে লিখুন, বাংলা হয়ে যাবে। যেমন: ami bhalO achi'
      : mode === 'bangla' ? 'বাংলা সরাসরি mode: Windows Bangla keyboard বা নিচের কিবোর্ড ব্যবহার করুন।'
      : 'English mode: সাধারণ ইংরেজি টাইপিং।');
    editor.focus();
  };
});

// ---- phonetic live composition (current roman word -> Bangla) ----
// Uses BanglaPhonetic.compose(): modifier keys (Shift for capital O etc.)
// never end the word. When system-wide Bangla (F2) is ON, the keyboard hook
// already converts typing in this editor too, so composing here as well
// would double-convert and garble the text; stand down then.
let roman = '', rendered = '', systemBn = false, hookActive = false;
function replaceRendered(newText) {
  const end = editor.selectionStart;
  const start = end - rendered.length;
  editor.setRangeText(newText, start, end, 'end');
  rendered = newText;
  editor.dispatchEvent(new Event('input'));
}
function commit() { roman = ''; rendered = ''; }
editor.addEventListener('keydown', (e) => {
  if (BanglaPhonetic.MODIFIER_KEYS.has(e.key)) return; // Shift/CapsLock: word continues
  if (mode !== 'phonetic' || systemBn || hookActive || e.ctrlKey || e.metaKey || e.altKey) { if (e.key.length === 1) commit(); return; }
  const r = BanglaPhonetic.compose({ roman, rendered }, e.key);
  if (r.action === 'render') { e.preventDefault(); roman = r.roman; replaceRendered(r.rendered); if (!roman) commit(); }
  else if (r.action === 'danda') {
    e.preventDefault(); commit();
    editor.setRangeText('।', editor.selectionStart, editor.selectionEnd, 'end');
    editor.dispatchEvent(new Event('input'));
  } else commit();
});
editor.addEventListener('click', commit);
editor.addEventListener('paste', (e) => {
  if (mode !== 'phonetic') return;
  const t = (e.clipboardData || window.clipboardData).getData('text');
  if (/[A-Za-z]/.test(t) && !/[\u0980-\u09FF]/.test(t)) {
    e.preventDefault(); commit();
    editor.setRangeText(BanglaPhonetic.transliterateText(t), editor.selectionStart, editor.selectionEnd, 'end');
    editor.dispatchEvent(new Event('input'));
  }
});

// ---- on-screen Bangla keyboard ----
const ROWS = [
  'অ আ ই ঈ উ ঊ ঋ এ ঐ ও ঔ',
  'ক খ গ ঘ ঙ চ ছ জ ঝ ঞ ট ঠ ড ঢ ণ',
  'ত থ দ ধ ন প ফ ব ভ ম য র ল শ ষ স হ',
  'ড় ঢ় য় ৎ ং ঃ ঁ ্ া ি ী ু ূ ৃ ে ৈ ো ৌ',
  '০ ১ ২ ৩ ৪ ৫ ৬ ৭ ৮ ৯ । , ? !'
];
const kbRows = document.getElementById('kbRows');
ROWS.forEach(row => {
  const div = document.createElement('div'); div.className = 'kb-row';
  row.split(' ').forEach(ch => {
    const b = document.createElement('button'); b.className = 'key'; b.textContent = ch;
    b.onclick = () => { commit(); editor.setRangeText(ch, editor.selectionStart, editor.selectionEnd, 'end'); editor.focus(); editor.dispatchEvent(new Event('input')); };
    div.appendChild(b);
  });
  kbRows.appendChild(div);
});
const spaceRow = document.createElement('div'); spaceRow.className = 'kb-row';
[['Space', ' '], ['⌫', null], ['Enter', '\n']].forEach(([label, ch]) => {
  const b = document.createElement('button'); b.className = 'key wide'; b.textContent = label;
  b.onclick = () => {
    commit();
    if (ch === null) { const s = editor.selectionStart; if (s > 0) editor.setRangeText('', s - 1, s, 'end'); }
    else editor.setRangeText(ch, editor.selectionStart, editor.selectionEnd, 'end');
    editor.focus(); editor.dispatchEvent(new Event('input'));
  };
  spaceRow.appendChild(b);
});
kbRows.appendChild(spaceRow);
document.getElementById('kbToggle').onclick = (e) => {
  const hidden = kbRows.style.display === 'none';
  kbRows.style.display = hidden ? '' : 'none';
  e.target.textContent = hidden ? 'লুকান' : 'দেখান';
};

// ---- toolbar actions ----
document.getElementById('copyBtn').onclick = async () => {
  await navigator.clipboard.writeText(editor.value);
  setStatus('Copy হয়ে গেছে, যেকোনো জায়গায় Paste করুন।');
};
document.getElementById('saveBtn').onclick = async () => {
  if (window.banglaOmar) {
    const p = await window.banglaOmar.saveFile(editor.value);
    if (p) setStatus('Saved: ' + p);
  } else {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([editor.value], { type: 'text/plain;charset=utf-8' }));
    a.download = 'okkhor.txt'; a.click();
  }
};
document.getElementById('openBtn').onclick = async () => {
  if (!window.banglaOmar) return;
  const t = await window.banglaOmar.openFile();
  if (t !== null) { editor.value = t; commit(); updateCount(); setStatus('File খোলা হয়েছে।'); }
};
document.getElementById('clearBtn').onclick = () => {
  if (editor.value && !confirm('সব লেখা মুছে ফেলবেন?')) return;
  editor.value = ''; commit(); updateCount(); editor.focus();
};
document.getElementById('darkBtn').onclick = () => {
  document.body.classList.toggle('dark');
  localStorage.setItem('bo-dark', document.body.classList.contains('dark') ? '1' : '0');
};
fontRange.oninput = () => { editor.style.fontSize = fontRange.value + 'px'; localStorage.setItem('bo-font', fontRange.value); };

// ---- in-app offline voice typing ----
const voiceBtn = document.getElementById('voiceBtn');
async function toggleVoice(){
  if(window.BanglaVoice.active){ voiceBtn.textContent='Start voice'; voiceBtn.classList.remove('listening'); try{ await window.BanglaVoice.stop(); }catch(e){ setStatus('Voice error: '+e.message); } editor.focus(); return; }
  voiceBtn.textContent='Stop ('+hkLabel('voice')+')'; voiceBtn.classList.add('listening');
  try{ await window.BanglaVoice.start({baseText:editor.value.trim(),onStatus:setStatus,onText:(t)=>{editor.value=t;updateCount();}}); }
  catch(e){ voiceBtn.textContent='Start voice'; setStatus('Mic পাইনি: '+e.message+' — Windows Settings > Privacy > Microphone চালু করুন।'); }
}
voiceBtn.onclick=toggleVoice;
// In-app hotkeys (work even if global F2/F7 registration failed or the
// laptop needs Fn): F2 toggles Bangla phonetic <-> English, F7 voice (F8 backup).
function setMode(m){
  mode=m; localStorage.setItem('bo-mode',mode); commit();
  document.querySelectorAll('.mode').forEach(x=>x.classList.toggle('active',x.dataset.mode===mode));
  setStatus(mode==='phonetic'?'বাংলা Avro Phonetic mode ('+hkLabel('toggle')+')':'English mode ('+hkLabel('toggle')+')');
  editor.focus();
}
// v5: F2/F7/F8 are owned by the system keyboard hook, even inside this window.
// No local F2/F7/F8 handler here, or it would double-toggle. The editor's own
// phonetic mode below is only for typing practice inside this window.
window.addEventListener('keydown',e=>{
  if(e.repeat) return;
  if(e.ctrlKey&&e.shiftKey&&(e.key==='V'||e.key==='v')&&!hotkeyState['Control+Shift+V']){e.preventDefault();toggleVoice();}
},true);
// Tray + mode buttons
document.getElementById('trayBtn').onclick=async()=>{
  if(window.banglaOmar){await window.banglaOmar.minimizeToTray();}
  setStatus('System tray-তে পাঠানো হয়েছে। যেকোনো জায়গায় '+hkLabel('toggle')+' = বাংলা/English, '+hkLabel('voice')+' = Voice ('+hkLabel('voiceBackup')+' backup)।');
};
document.getElementById('overlayBtn').onclick=()=>{
  if(window.banglaOmar)window.banglaOmar.toggleMode();
};
if(window.banglaOmar&&window.banglaOmar.onMode){
  window.banglaOmar.onMode(m=>{
    systemBn = (m==='bn'); if(systemBn) commit();
    const badge=document.getElementById('modeBadge');
    if(badge){ badge.textContent=m==='bn'?'বাংলা চালু':'English'; badge.classList.toggle('bn',m==='bn'); }
    const sd=document.getElementById('sideDot'),sm=document.getElementById('sideMode');
    if(sd)sd.classList.toggle('bn',m==='bn'); if(sm)sm.textContent=m==='bn'?'বাংলা mode চালু':'English mode';
    setStatus(m==='bn'?'বাংলা চালু — যেখানে লিখবেন সেখানেই বাংলা হবে। '+hkLabel('toggle')+' আবার চাপলে English।'
                      :'English — '+hkLabel('toggle')+' চাপলে বাংলা চালু হবে।');
  });
  if(window.banglaOmar.getMode)window.banglaOmar.getMode().then(m=>{systemBn=(m==='bn');}).catch(()=>{});
}
// Hotkey registration status from main process
let hotkeyState={};
function renderHotkeyStatus(s){
  hotkeyState=s||{}; hookActive = !!hotkeyState['toggle']; if (hookActive) commit();
  if (s && s.hotkeys) { currentHotkeys = s.hotkeys; renderHotkeyLabels(); }
  const el=document.getElementById('hotkeyStatus'); if(!el||!s) return;
  const f=(a)=>hkLabel(a)+(s[a]?'':' ✗ (register হয়নি, অন্য app হয়তো ব্যবহার করছে)');
  let t='Shortcut: '+f('toggle')+' বাংলা/English • '+f('voice')+' Voice • Backup: '+f('voiceBackup');
  if(s.fallback) t+=' — Backup mode ('+(s.fallbackReason||'hook unavailable')+'): word শেষে Space দিলে বাংলা হবে, live typing নয়।';
  else if(!s['toggle']||!s['voice']) t+=' — Keyboard hook এখনো চালু হয়নি বা shortcut register হয়নি। একটু অপেক্ষা করুন, না হলে Settings থেকে অন্য shortcut দিন।';
  el.textContent=t;
}
if(window.banglaOmar&&window.banglaOmar.getHotkeyStatus){
  window.banglaOmar.getHotkeyStatus().then(renderHotkeyStatus).catch(()=>{});
  if(window.banglaOmar.onHotkeyStatus)window.banglaOmar.onHotkeyStatus(renderHotkeyStatus);
}
// ---- v9 settings panel + diagnostics ----
(function initSettings(){
  const map={setToast:'showToast',setPunct:'voicePunctuation',setDict:'autocorrect',
    setLogin:'launchAtLogin',setTray:'startInTray',setMotion:'reduceMotion',setAutosave:'editorAutosave',setAutoUpdate:'autoCheckUpdates'};
  function applyToUI(s){
    if(!s) return;
    for(const [id,key] of Object.entries(map)){
      const el=document.getElementById(id); if(el) el.checked=!!s[key];
    }
    document.body.classList.toggle('reduce-motion',!!s.reduceMotion);
    if(s.hotkeys){ currentHotkeys=s.hotkeys; renderHotkeyLabels(); }
    if(typeof s.editorAutosave==='boolean'){ autosaveOn=s.editorAutosave; localStorage.setItem('bo-autosave',autosaveOn?'1':'0'); if(!autosaveOn) localStorage.removeItem('bo-text'); updateCount(); }
    if(window.BanglaPhonetic) BanglaPhonetic.setAutocorrect(s.autocorrect!==false);
    if(typeof s.darkMode==='boolean'){
      document.body.classList.toggle('dark',s.darkMode);
      localStorage.setItem('bo-dark',s.darkMode?'1':'0');
    }
    if(s.editorFontSize){ fontRange.value=s.editorFontSize; editor.style.fontSize=s.editorFontSize+'px'; }
  }
  for(const [id,key] of Object.entries(map)){
    const el=document.getElementById(id); if(!el) continue;
    el.addEventListener('change',async()=>{
      const patch={}; patch[key]=el.checked;
      if(window.banglaOmar&&window.banglaOmar.setSettings){
        try{ applyToUI(await window.banglaOmar.setSettings(patch)); setStatus('Settings save হয়েছে।'); }
        catch(e){ setStatus('Settings save হয়নি: '+e.message); }
      }
    });
  }
  if(window.banglaOmar&&window.banglaOmar.getSettings){
    window.banglaOmar.getSettings().then(applyToUI).catch(()=>{});
    if(window.banglaOmar.onSettings) window.banglaOmar.onSettings(applyToUI);
  }
  const diagBtn=document.getElementById('diagBtn'), logBtn=document.getElementById('logBtn');
  if(diagBtn) diagBtn.onclick=async()=>{
    const el=document.getElementById('diagText');
    if(!window.banglaOmar||!window.banglaOmar.getDiagnostics){ el.textContent='Diagnostics পাওয়া যায়নি।'; return; }
    try{
      const d=await window.banglaOmar.getDiagnostics();
      el.textContent='v'+d.version+' • hook '+(d.hookReady?('ready v'+(d.hookVersion||'?')):'not ready')
        +(d.fallback?' • backup mode':'')+' • mode '+d.mode+' • Electron '+d.electron+' • log: '+d.logFile;
    }catch(e){ el.textContent='Diagnostics error: '+e.message; }
  };
  if(logBtn) logBtn.onclick=()=>{ if(window.banglaOmar) window.banglaOmar.openLogFolder(); };
  const clb=document.getElementById('clearLogsBtn');
  if(clb) clb.onclick=async()=>{ if(window.banglaOmar&&window.banglaOmar.clearLogs){ await window.banglaOmar.clearLogs(); setStatus('Log মুছে ফেলা হয়েছে।'); } };
  const cdb=document.getElementById('clearDataBtn');
  if(cdb) cdb.onclick=()=>{ ['bo-text','bo-mode','bo-dark','bo-font','bo-autosave'].forEach(k=>localStorage.removeItem(k)); editor.value=''; updateCount(); setStatus('সব local data মুছে ফেলা হয়েছে।'); };
  document.getElementById('darkBtn').addEventListener('click',()=>{
    if(window.banglaOmar&&window.banglaOmar.setSettings)
      window.banglaOmar.setSettings({darkMode:document.body.classList.contains('dark')}).catch(()=>{});
  });
  fontRange.addEventListener('change',()=>{
    if(window.banglaOmar&&window.banglaOmar.setSettings)
      window.banglaOmar.setSettings({editorFontSize:Number(fontRange.value)}).catch(()=>{});
  });
})();
editor.focus();

// ---- customizable shortcut capture + auto-update UI ----
(function initHotkeysAndUpdates(){
  const msg=document.getElementById('hotkeyMsg');
  let recording=null;
  function stopRecording(){ if(recording){ recording.btn.classList.remove('recording'); recording.btn.textContent=hkLabel(recording.action); recording=null; } }
  document.querySelectorAll('.hotkey-btn').forEach(btn=>{
    btn.onclick=()=>{
      stopRecording();
      recording={action:btn.dataset.hotkey,btn};
      btn.classList.add('recording'); btn.textContent='Key চাপুন… (Esc বাতিল)';
      if(msg) msg.textContent='নতুন shortcut চাপুন: function key একা, নয়তো Ctrl/Alt সহ combination।';
    };
  });
  window.addEventListener('keydown',async e=>{
    if(!recording) return;
    e.preventDefault(); e.stopPropagation();
    const acc=window.OkkhorHotkeys ? OkkhorHotkeys.acceleratorFromEvent(e) : null;
    if(!acc) return; // modifier-only press, keep waiting
    const {action,btn}=recording;
    if(acc==='Escape'){ stopRecording(); if(msg) msg.textContent='Shortcut বদলানো বাতিল।'; return; }
    const v=OkkhorHotkeys.validateAccelerator(acc);
    if(!v.ok){ if(msg) msg.textContent='এই shortcut চলবে না: শুধু letter নয়, function key বা Ctrl/Alt সহ combination দিন।'; return; }
    const conflict=OkkhorHotkeys.findConflict(currentHotkeys,action,v.accelerator);
    if(conflict){ if(msg) msg.textContent=v.accelerator+' ইতিমধ্যে অন্য কাজে ব্যবহার হচ্ছে। আলাদা shortcut দিন।'; return; }
    stopRecording();
    const next={...currentHotkeys}; next[action]=v.accelerator;
    if(window.banglaOmar&&window.banglaOmar.setSettings){
      try{
        const s=await window.banglaOmar.setSettings({hotkeys:next});
        if(s&&s.hotkeys){ currentHotkeys=s.hotkeys; renderHotkeyLabels(); }
        if(msg) msg.textContent='Shortcut save হয়েছে: '+hkLabel(action)+'। Register না হলে উপরের status-এ ✗ দেখাবে।';
        if(window.banglaOmar.getHotkeyStatus) renderHotkeyStatus(await window.banglaOmar.getHotkeyStatus());
      }catch(err){ if(msg) msg.textContent='Shortcut save হয়নি: '+err.message; }
    }
  },true);
  const reset=document.getElementById('hotkeyResetBtn');
  if(reset) reset.onclick=async()=>{
    stopRecording();
    if(window.banglaOmar&&window.banglaOmar.setSettings){
      const s=await window.banglaOmar.setSettings({hotkeys:{...OkkhorHotkeys.DEFAULT_HOTKEYS}});
      if(s&&s.hotkeys){ currentHotkeys=s.hotkeys; renderHotkeyLabels(); }
      if(msg) msg.textContent='Shortcut default-এ ফিরেছে।';
      if(window.banglaOmar.getHotkeyStatus) renderHotkeyStatus(await window.banglaOmar.getHotkeyStatus());
    }
  };
  // update status
  const uText=document.getElementById('updateStatusText');
  const checkBtn=document.getElementById('checkUpdateBtn');
  const installBtn=document.getElementById('installUpdateBtn');
  function renderUpdate(u){
    if(!u||!uText) return;
    const map={idle:'Update check করা হয়নি',checking:'Update check হচ্ছে…',
      available:'নতুন version v'+u.version+' পাওয়া গেছে, download শুরু হচ্ছে…',
      downloading:'Update download হচ্ছে '+u.percent+'%',
      ready:'Update v'+u.version+' ready — restart করে install করুন',
      'up-to-date':'আপনি latest version-এ আছেন'+(u.version?' (v'+u.version+')':''),
      error:'Update check হয়নি: '+(u.error||'network সমস্যা হতে পারে'),
      unavailable:'Dev build-এ auto-update চলে না, installed app-এ চলবে'};
    uText.textContent=map[u.phase]||u.phase;
    if(installBtn) installBtn.style.display=u.phase==='ready'?'':'none';
    if(checkBtn) checkBtn.disabled=(u.phase==='checking'||u.phase==='downloading');
  }
  if(checkBtn) checkBtn.onclick=async()=>{ if(window.banglaOmar&&window.banglaOmar.checkUpdates) renderUpdate(await window.banglaOmar.checkUpdates()); };
  if(installBtn) installBtn.onclick=()=>{ if(window.banglaOmar&&window.banglaOmar.installUpdate) window.banglaOmar.installUpdate(); };
  if(window.banglaOmar&&window.banglaOmar.getUpdateStatus) window.banglaOmar.getUpdateStatus().then(renderUpdate).catch(()=>{});
  if(window.banglaOmar&&window.banglaOmar.onUpdateStatus) window.banglaOmar.onUpdateStatus(renderUpdate);
  renderHotkeyLabels();
})();
