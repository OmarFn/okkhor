const editor = document.getElementById('editor');
const statusEl = document.getElementById('status');
const countEl = document.getElementById('count');
let mode = localStorage.getItem('bo-mode') || 'phonetic';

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
  voiceBtn.textContent='Stop (F7)'; voiceBtn.classList.add('listening');
  try{ await window.BanglaVoice.start({baseText:editor.value.trim(),onStatus:setStatus,onText:(t)=>{editor.value=t;updateCount();}}); }
  catch(e){ voiceBtn.textContent='Start voice'; setStatus('Mic পাইনি: '+e.message+' — Windows Settings > Privacy > Microphone চালু করুন।'); }
}
voiceBtn.onclick=toggleVoice;
// In-app hotkeys (work even if global F2/F7 registration failed or the
// laptop needs Fn): F2 toggles Bangla phonetic <-> English, F7 voice (F8 backup).
function setMode(m){
  mode=m; localStorage.setItem('bo-mode',mode); commit();
  document.querySelectorAll('.mode').forEach(x=>x.classList.toggle('active',x.dataset.mode===mode));
  setStatus(mode==='phonetic'?'বাংলা Avro Phonetic mode (F2)':'English mode (F2)');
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
  setStatus('System tray-তে পাঠানো হয়েছে। যেকোনো জায়গায় F2 = বাংলা/English, F7 = Voice (F8 backup)।');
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
    setStatus(m==='bn'?'বাংলা চালু — যেখানে লিখবেন সেখানেই বাংলা হবে। F2 আবার চাপলে English।'
                      :'English — F2 চাপলে বাংলা চালু হবে।');
  });
  if(window.banglaOmar.getMode)window.banglaOmar.getMode().then(m=>{systemBn=(m==='bn');}).catch(()=>{});
}
// Hotkey registration status from main process
let hotkeyState={};
function renderHotkeyStatus(s){
  hotkeyState=s||{}; hookActive = !!hotkeyState['F2']; if (hookActive) commit();
  const el=document.getElementById('hotkeyStatus'); if(!el||!s) return;
  const f=(k)=>s[k]?''+k:k+' ✗';
  let t='Hotkey: '+f('F2')+' • '+f('F7')+' • Backup: '+f('F8')+' • '+f('Control+Shift+B')+' • '+f('Control+Shift+V');
  if(s.fallback) t+=' — Backup mode ('+(s.fallbackReason||'hook unavailable')+'): word শেষে Space দিলে বাংলা হবে, live typing নয়।';
  else if(!s['F2']||!s['F7']) t+=' — Keyboard hook এখনো চালু হয়নি। একটু অপেক্ষা করুন, না হলে app বন্ধ করে আবার চালু করুন। Laptop-এ Fn+F2/Fn+F7 লাগতে পারে।';
  el.textContent=t;
}
if(window.banglaOmar&&window.banglaOmar.getHotkeyStatus){
  window.banglaOmar.getHotkeyStatus().then(renderHotkeyStatus).catch(()=>{});
  if(window.banglaOmar.onHotkeyStatus)window.banglaOmar.onHotkeyStatus(renderHotkeyStatus);
}
// ---- v9 settings panel + diagnostics ----
(function initSettings(){
  const map={setToast:'showToast',setPunct:'voicePunctuation',setDict:'autocorrect',
    setLogin:'launchAtLogin',setTray:'startInTray',setMotion:'reduceMotion',setAutosave:'editorAutosave'};
  function applyToUI(s){
    if(!s) return;
    for(const [id,key] of Object.entries(map)){
      const el=document.getElementById(id); if(el) el.checked=!!s[key];
    }
    document.body.classList.toggle('reduce-motion',!!s.reduceMotion);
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
