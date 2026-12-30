// Regenerate the C# dictionary in Hook.cs from transliterate.js DICT so the
// system-wide hook and the editor/fallback can never drift apart.
// Usage: node tools/sync-hook-dict.js [--check]
'use strict';
const fs = require('fs');
const path = require('path');
const { DICT } = require('../transliterate.js');

const hookPath = path.join(__dirname, '..', 'Hook.cs');
const src = fs.readFileSync(hookPath, 'utf8');

function esc(s) {
  return [...s].map((c) => {
    const n = c.codePointAt(0);
    if (n < 0x20 || n > 0x7e) return '\\u' + n.toString(16).padStart(4, '0');
    if (c === '"' || c === '\\') return '\\' + c;
    return c;
  }).join('');
}

const entries = Object.entries(DICT)
  .map(([k, v]) => '      {"' + esc(k) + '","' + esc(v) + '"}')
  .join(',\n');
const block = '    static readonly Dictionary<string, string> Dict = new Dictionary<string, string> {\n'
  + entries + '\n    };';

const re = /    static readonly Dictionary<string, string> Dict = new Dictionary<string, string> \{[\s\S]*?\n    \};/;
if (!re.test(src)) { console.error('Dict block not found in Hook.cs'); process.exit(1); }
const next = src.replace(re, block);
if (process.argv.includes('--check')) {
  if (next !== src) { console.error('Hook.cs dictionary OUT OF SYNC with transliterate.js'); process.exit(1); }
  console.log('Hook.cs dictionary in sync (' + Object.keys(DICT).length + ' words)');
} else {
  fs.writeFileSync(hookPath, next);
  console.log('Hook.cs dictionary synced: ' + Object.keys(DICT).length + ' words');
}
