## 1.0.3 (2026-12-31)
- Phonetic hosonto fix: natural verb suffixes আর stem-এর সাথে যুক্তাক্ষর হয় না
  (korchi=করছি, likhchhi=লিখছি, likhte=লিখতে, janle=জানলে, korlam=করলাম,
  korlo=করলো, korbo=করবো, hocche/jacche=হচ্ছে/যাচ্ছে)। Dictionary 749→912
  (প্রচুর, চেষ্টা, চলছে, সংখ্যা, tomar/dokan/lok-এর natural spelling ইত্যাদি)।
  Hook.cs-এও একই rule mirror করা।

## 1.0.2 (2026-12-31)
- Customizable shortcuts: Settings-এ click-to-record করে বাংলা/English toggle,
  voice ও voice backup-এর hotkey বদলানো যায় (default F2/F7/F8 অপরিবর্তিত)।
  Validation (function key একা, নয়তো Ctrl/Alt/Super সহ combination; plain
  letter ও Escape বাতিল), তিনটির মধ্যে conflict detection, registration
  ব্যর্থ হলে status-এ সত্যি ✗, Reset to default। Custom shortcut থাকলে hook-এর
  built-in F2/F7/F8 বন্ধ থাকে (KEYS OFF, hook 9.1.0), tray/toast/status-এ
  chosen key দেখায়।
- Auto-update (electron-updater 6.8.11, GitHub releases OmarFn/okkhor):
  startup-এ check (Settings toggle), tray/Settings থেকে manual check,
  checking/available/downloading %/ready status, install শুধু user-এর
  restart click-এ। Dev/unpackaged build-এ graceful unavailable status।
  Release-এ latest.yml ও blockmap upload হয়।
- Website থেকে F2 promotion সরিয়ে customizable shortcut তুলে ধরা হয়েছে।

## 1.0.1 (2026-12-31)
Production hardening.

# Okkhor Changelog

## 1.0.0 (2026-12-30)
- First Okkhor release, rebranded from the BanglaOmar v10.1.0 engine.
- F2 Avro Phonetic Bangla/English anywhere, F7 offline voice (F8 backup), tray mini toolbar, 749-word dictionary.
- Publisher: MD Omar Faruque.

---

# Okkhor Changelog

## v9.0.0 (2026-12-29)
Industry-level upgrade. Preserved: F2 Avro anywhere with no overlay, F7 voice
primary / F8 backup, tray mini toolbar (double-click tray).

### Transliteration / dictionary
- Dictionary 342 → 749 words, synced JS↔C# by `tools/sync-hook-dict.js`
  (`--check` fails the build if they drift).
- Fixed: Omar → ওমর (was ওমার), bhalo → ভালো, jao/jaO → যাও,
  jachchhi/ashchhi/korchhi progressive forms, district names
  (Chapainawabganj → চাঁপাইনবাবগঞ্জ, rajshahi, sylhet, rangpur…),
  shop/business vocabulary, verb paradigms (thakbo/jabe/korben…).
- New `chh` rule: word-initial ছ (chhobi → ছবি), medial চ্ছ (ichha → ইচ্ছা);
  previously rendered ছ্হ.
- Autocorrect toggle (Settings) applies to hook, editor and fallback.

### Reliability / logging
- Rotating logs: app log 1MB×3, hook log 1MB×2 (was unbounded append).
- Hook callback exception guard: errors pass keys through, never wedge typing.
- Hook word-buffer runaway cap (64), version handshake (`READY en 9.0.0`),
  mismatch logged, DICT ON/OFF command, assembly version 9.0.0.0.
- Hook restart exponential backoff, 5 attempts (was 3 fixed).
- Renderer crash recovery (main + voice windows), uncaughtException /
  unhandledRejection logging.
- Clipboard restore only if our text is still there (never clobbers a
  newer copy); paste failure shows a forced error toast.
- Voice: serialized decode, sample sanitize (NaN/spike repair), length cap
  from settings, mic track-ended reporting, shared pure voice-util (UMD).

### Settings / diagnostics
- Persisted validated settings (atomic write, corrupt-file recovery):
  toast, voice punctuation, autocorrect, launch at login, start in tray,
  reduce motion, dark mode, editor font size, voice max seconds.
- Diagnostics panel: app/hook version, hook status, backup mode, log path;
  open-log-folder button; tray menu shows version + log folder.

### UI
- Premium professional redesign: deep navy / emerald / restrained gold,
  Tiro Bangla, mode badge, status bar, settings panel. Removed rainbow
  gradients, floating/rotating logo and childish bounce from main window,
  toolbar, toast and voice pill.

### Tests
- `npm test`: 23 tests — word/sentence cases incl. `ami bhalO achi`,
  `Bangladeshe`, every dictionary word, compose key-by-key + diff
  simulation, autocorrect off, voice debounce/punctuate/downsample/
  level/sanitize/cap, settings validation, logger rotation.

### Unverified
- Real Windows install, F2/F7/F8 in other apps, tray, microphone and
  SmartScreen flow need Omar's PC (build machine is Linux, no Windows/mic).

## v8.4.0
- F7 primary voice key (F8 backup), debounce for double delivery.
