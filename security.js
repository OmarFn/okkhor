'use strict';
// Pure security helpers (unit-tested, no Electron): log redaction, IPC
// argument validation, external-link allowlist, CSP.
const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'none'; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-src 'none'; form-action 'none'";
const MAX_TEXT = 1024 * 1024;          // editor save / voice-done
const MAX_VOICE_STATUS = 300;
const MAX_SAMPLES = 16000 * 65;        // ~65s at 16kHz, above 60s setting cap
const EXTERNAL_HOSTS = new Set(['github.com', 'omarfn.github.io', 'wa.me']);

function redactLog(msg) {
  let s = String(msg == null ? '' : msg);
  // Never persist user content: strip key=value payloads that can carry text.
  s = s.replace(/\b(text|transcript|clipboard|content|password|token|secret)=("[^"]*"|'[^']*'|\S+)/gi, '$1=[redacted]');
  s = s.replace(/([A-Za-z]:\\Users\\)[^\\/\s]+/g, '$1[user]');
  s = s.replace(/[\r\n]+/g, ' | ');
  if (s.length > 500) s = s.slice(0, 500) + '…[truncated ' + s.length + ' chars]';
  return s;
}
function isAllowedExternal(url) {
  try { const u = new URL(String(url)); return u.protocol === 'https:' && EXTERNAL_HOSTS.has(u.hostname); }
  catch (e) { return false; }
}
function isLocalFileUrl(url) {
  try { return new URL(String(url)).protocol === 'file:'; } catch (e) { return false; }
}
// Returns error string or null. kind: none|text|settings|voiceStatus|transcribe
function validateIpcArgs(kind, args) {
  const a = args || [];
  if (kind === 'none') return a.length === 0 ? null : 'unexpected arguments';
  if (kind === 'text') return (typeof a[0] === 'string' && a[0].length <= MAX_TEXT) ? null : 'invalid text';
  if (kind === 'settings') {
    const p = a[0];
    if (!p || typeof p !== 'object' || Array.isArray(p)) return 'invalid settings';
    if (Object.keys(p).length > 20) return 'too many settings keys';
    return null;
  }
  if (kind === 'voiceStatus') {
    const s = a[0];
    if (typeof s !== 'string' || s.length > MAX_VOICE_STATUS) return 'invalid voice status';
    if (!(s === 'listening' || s === 'idle' || s.startsWith('error:'))) return 'unknown voice status';
    return null;
  }
  if (kind === 'transcribe') {
    const buf = a[0];
    const n = buf instanceof Float32Array ? buf.length
      : buf instanceof ArrayBuffer ? Math.floor(buf.byteLength / 4)
      : ArrayBuffer.isView(buf) ? Math.floor(buf.byteLength / 4) : -1;
    if (n < 0 || n > MAX_SAMPLES) return 'invalid audio size';
    if (typeof a[1] !== 'boolean') return 'invalid final flag';
    return null;
  }
  return 'unknown channel kind';
}
module.exports = { CSP, MAX_TEXT, MAX_SAMPLES, redactLog, isAllowedExternal, isLocalFileUrl, validateIpcArgs };
