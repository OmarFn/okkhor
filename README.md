# অক্ষর · Okkhor

Windows-এর জন্য Avro Phonetic বাংলা টাইপিং। নিজের পছন্দের shortcut চাপলেই যেকোনো app-এ বাংলা/English, offline voice typing, tray mini toolbar, 749-word autocorrect dictionary, auto-update।

Website: https://omarfn.github.io/okkhor/
Download: Okkhor-Setup-1.0.3.exe — https://github.com/OmarFn/okkhor/releases/tag/v1.0.3
Releases: https://github.com/OmarFn/okkhor/releases
কিনতে / support: WhatsApp 01791-454136

Publisher: **MD Omar Faruque**

Okkhor v1.0.3 is based on the BanglaOmar v10.1.0 engine, rebranded for sale.

## ব্যবহার
- **নিজের পছন্দের shortcut** — বাংলা / English toggle, যেকোনো জায়গায়, overlay ছাড়া সরাসরি cursor-এ (default F2, Settings থেকে বদলানো যায়)
- **Voice shortcut** — offline বাংলা voice typing, internet লাগে না (default F7, backup F8, দুটোই বদলানো যায়)
- Shortcut বদলাতে Settings-এ button-এ click করে নতুন key combination চাপুন; তিনটি আলাদা হতে হবে, Reset to default-ও আছে
- Tray icon থেকে mode দেখা ও বদলানো
- **Auto-update** — app চালু হলে GitHub release-এ নতুন version check হয় (Settings থেকে বন্ধ করা যায়), download progress দেখা যায়, restart করে install আপনার click-এই হয়। Tray/Settings থেকে manually-ও check করা যায়
- Installer unsigned, তাই Windows SmartScreen warning দেখাতে পারে (More info → Run anyway); signed publisher-এর জন্য paid code-signing certificate লাগবে

## Develop
```bash
npm ci
npm test
npm run dist   # Windows installer; required files না থাকলে পরিষ্কার error দিয়ে থামবে
```

## Build from source (required files)
Fresh checkout থেকে installer বানাতে এই ফাইলগুলো লাগবে (binary বলে git-এ নেই):
- `OkkhorHook.exe` — `powershell -File tools/build-hook.ps1` দিয়ে `Hook.cs` থেকে build করুন (.NET Framework csc)।
- `model-bn/` voice model (sherpa-onnx Bangla Zipformer, ~73 MB) — `tools/fetch-model.ps1` চালান (Hugging Face SayedShaun/bangla-zipformer-onnx int8, pinned revision থেকে download হবে, CC BY-SA 4.0); SHA-256 `tools/check-build-files.js`-এ pinned, `npm run check-build` দিয়ে যাচাই করুন।
- `assets/` fonts/icon ও `build/icon.*` — repo-র release/portable build থেকে নিন।
Privacy: voice transcript কখনো log-এ লেখা হয় না (শুধু দৈর্ঘ্য); editor auto-save এই ডিভাইসেই থাকে, Settings থেকে বন্ধ ও local data/log মোছা যায়।

## License
MIT — Copyright (c) 2026 MD Omar Faruque

## Privacy
Voice recognition সম্পূর্ণ offline (sherpa-onnx, bundled model): audio বা transcript কোনো network service-এ পাঠানো হয় না। Diagnostic log-এ transcript, clipboard বা user text লেখা হয় না (শুধু দৈর্ঘ্য/status, redacted ও truncated); log rotation 1 MB, retention 7 দিন, Settings/tray থেকে log মোছা যায়। Editor auto-save শুধু এই ডিভাইসে (localStorage), Settings থেকে বন্ধ ও সব local data মোছা যায়।
Voice model: SayedShaun/bangla-zipformer-onnx (Hugging Face, pinned revision), license **CC BY-SA 4.0** — attribution ও ShareAlike শর্ত প্রযোজ্য।
