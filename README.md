# অক্ষর · Okkhor

Windows-এর জন্য Avro Phonetic বাংলা টাইপিং। **F2** চাপলেই যেকোনো app-এ বাংলা/English, **F7** offline voice typing (F8 backup), tray mini toolbar, 749-word autocorrect dictionary।

Website: https://omarfn.github.io/okkhor/
Download: https://github.com/OmarFn/okkhor/releases
কিনতে / support: WhatsApp 01791-454136

Publisher: **MD Omar Faruque**

Okkhor v1.0.0 is based on the BanglaOmar v10.1.0 engine, rebranded for sale.

## ব্যবহার
- **F2** — বাংলা / English toggle, যেকোনো জায়গায়, overlay ছাড়া সরাসরি cursor-এ
- **F7** — offline বাংলা voice typing (internet লাগে না)
- **F8** — voice backup key
- Tray icon থেকে mode দেখা ও বদলানো

## Develop
```bash
npm test
npx electron-builder --win nsis   # Windows installer (Windows বা wine লাগবে)
```
Voice model (`model-bn/`, sherpa-onnx) repo-তে রাখা হয়নি আকারের জন্য; release build-এ bundle হয়।

## License
MIT — Copyright (c) 2026 MD Omar Faruque
