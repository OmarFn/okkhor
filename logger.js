// Okkhor v9 rotating file logger.
// v8 appended forever: a tray app running for months grows an unbounded log.
// Rotation: at maxBytes, log -> log.1 -> log.2 (oldest dropped). Writes are
// best-effort and never throw into the caller (logging must not break typing).
'use strict';
const fs = require('fs');
const path = require('path');
const { redactLog } = require('./security.js');

function createLogger(dir, opts) {
  const o = opts || {};
  const maxBytes = o.maxBytes || 1024 * 1024; // 1 MB
  const keep = o.keep || 2;                   // .1 and .2
  const file = path.join(dir, o.fileName || 'okkhor.log');
  let size = -1; // unknown until first write/stat
  let dirReady = false;

  function rotate() {
    try {
      for (let i = keep; i >= 1; i--) {
        const src = i === 1 ? file : file + '.' + (i - 1);
        const dst = file + '.' + i;
        try { if (fs.existsSync(dst)) fs.unlinkSync(dst); } catch (e) {}
        try { if (fs.existsSync(src)) fs.renameSync(src, dst); } catch (e) {}
      }
    } catch (e) {}
    size = 0;
  }

  function write(level, msg) {
    const line = new Date().toISOString() + ' [' + level + '] ' + redactLog(msg) + '\n';
    try { console.log(line.trimEnd()); } catch (e) {}
    try {
      if (!dirReady) {
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        dirReady = true;
      }
      if (size < 0) { try { size = fs.statSync(file).size; } catch (e) { size = 0; } }
      if (size + Buffer.byteLength(line) > maxBytes) rotate();
      fs.appendFileSync(file, line);
      size += Buffer.byteLength(line);
    } catch (e) { /* never throw */ }
  }

  // Retention: drop rotated logs older than retentionDays (default 7).
  try {
    const cutoff = Date.now() - (o.retentionDays || 7) * 86400000;
    for (let i = 1; i <= keep; i++) {
      const f = file + '.' + i;
      try { if (fs.existsSync(f) && fs.statSync(f).mtimeMs < cutoff) fs.unlinkSync(f); } catch (e) {}
    }
  } catch (e) {}
  function clear() {
    try { if (fs.existsSync(file)) fs.truncateSync(file, 0); } catch (e) {}
    for (let i = 1; i <= keep; i++) { try { if (fs.existsSync(file + '.' + i)) fs.unlinkSync(file + '.' + i); } catch (e) {} }
    size = 0;
  }
  return {
    file, clear,
    info: (m) => write('INFO', m),
    warn: (m) => write('WARN', m),
    error: (m) => write('ERROR', m),
    log: (m) => write('INFO', m)
  };
}

module.exports = { createLogger };
