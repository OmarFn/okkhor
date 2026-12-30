// Fail the release build early with a clear message if required bundled
// files are missing (hook exe, voice model, icons, fonts).
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const root = path.join(__dirname, '..');
const required = ['OkkhorHook.exe','build/icon.ico','build/icon.png','assets/icon.png',
 'assets/TiroBangla-Regular.ttf','assets/TiroBangla-Italic.ttf',
 'model-bn/encoder.onnx','model-bn/decoder.onnx','model-bn/joiner.onnx','model-bn/tokens.txt'];
const sums = { // model-bn sherpa-onnx Bangla Zipformer, as bundled in v1.0.0
 'model-bn/decoder.onnx':'a183a765346a050c8577dc947cb96e69beecb8a83a73ebef48ad0cdd387e18df',
 'model-bn/encoder.onnx':'43d5bdfc8e956c8137b8652fca347a4deb8ae6742cc0a2840db47c02a5c4cd4a',
 'model-bn/joiner.onnx':'bd9d5b3a02b0550fc09e55f222dce6ac72d38396b5c5087c462d67d0cb840fb4',
 'model-bn/tokens.txt':'8edb5b3ef2587207c86cc3966f3f729ec3845250d3b040e5ba916ce935fcae2b'};
let bad = 0;
for (const f of required) {
  const p = path.join(root, f);
  if (!fs.existsSync(p)) { console.error('MISSING required build file: ' + f); bad++; continue; }
  if (sums[f]) {
    const h = crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
    if (h !== sums[f]) { console.error('CHECKSUM MISMATCH: ' + f + ' got ' + h); bad++; }
  }
}
if (bad) { console.error('Build stopped: ' + bad + ' required file problem(s). See README "Build from source".'); process.exit(1); }
console.log('All required build files present, model checksums OK.');
