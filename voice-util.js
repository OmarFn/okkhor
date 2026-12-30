// Okkhor v9.0.0 voice utilities: F7/F8 debounce, Bengali punctuation,
// downsampling, level metering, sample sanitizing. Pure functions,
// unit-tested in Node; also loaded in the voice window (UMD, no Electron).
(function (global) {
  'use strict';

  // One physical F7/F8 press can arrive twice: Electron globalShortcut
  // (primary) AND the keyboard hook's stdout line (backup). First wins.
  function makeToggleDebouncer(windowMs, nowFn) {
    const now = nowFn || Date.now;
    let last = -Infinity;
    return function shouldToggle() {
      const t = now();
      if (t - last < windowMs) return false;
      last = t;
      return true;
    };
  }

  // The offline model returns bare words. Post-process final text only:
  // spoken punctuation commands, question detection, spacing/collapsing.
  const QUESTION_START = /^(কি|কী|কেন|কখন|কোথায়|কীভাবে|কিভাবে|কে|কার|কাকে|কত|কোন|কোনটা|কেমন|কয়টা|কিসের|কাদের|কোনো)(?=\s|$)/;
  const QUESTION_ANYWHERE = /(^|\s)(কেমন|কোথায়|কখন|কেন|কীভাবে|কিভাবে|কত|কয়টা)(?=\s|$)/;
  const QUESTION_END = /(কি|কী|না কি|নাকি|হবে কি|আছে কি|পারবে কি|যাবে কি|করবে কি|বলবে কি|শুনবে কি|দেখবে কি|খাবে কি|থাকবে কি)\s*$/;

  function punctuate(raw) {
    let t = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!t) return '';
    t = t
      .replace(/(^|\s)দাঁড়ি(?=\s|$)/g, '।')
      .replace(/(^|\s)কমা(?=\s|$)/g, ',')
      .replace(/(^|\s)প্রশ্নবোধক( চিহ্ন)?(?=\s|$)/g, '?')
      .replace(/(^|\s)বিস্ময়( চিহ্ন|বোধক)?(?=\s|$)/g, '!')
      .replace(/(^|\s)সেমিকোলন(?=\s|$)/g, ';')
      .replace(/(^|\s)কোলন(?=\s|$)/g, ':');
    t = t.replace(/\.(?=\s|$)/g, '।');
    t = t.replace(/\s+([।,?!;:])/g, '$1')
         .replace(/([।,?!;:])([।,?!;:])+/g, '$1')
         .replace(/([,;:])(?=\S)/g, '$1 ')
         .replace(/([।?!])(?=\S)/g, '$1 ')
         .trim();
    if (!/[।?!]$/.test(t)) {
      const lastSentence = t.split(/[।?!]\s*/).pop();
      t += (QUESTION_START.test(lastSentence) || QUESTION_ANYWHERE.test(lastSentence) || QUESTION_END.test(lastSentence)) ? '?' : '।';
    }
    return t;
  }

  // Average-window downsample to 16 kHz (plain decimation aliases at 48k).
  function downsample(buf, rate) {
    if (!buf || !buf.length) return new Float32Array(0);
    if (!rate || rate === 16000) return buf instanceof Float32Array ? buf : new Float32Array(buf);
    const ratio = rate / 16000;
    const out = new Float32Array(Math.floor(buf.length / ratio));
    for (let i = 0; i < out.length; i++) {
      const start = Math.floor(i * ratio);
      const end = Math.min(buf.length, Math.floor((i + 1) * ratio));
      let sum = 0;
      for (let j = start; j < end; j++) sum += buf[j];
      out[i] = sum / Math.max(1, end - start);
    }
    return out;
  }

  // RMS level 0..1 for the meter (sampled every 8th frame, cheap).
  function levelOf(data) {
    if (!data || !data.length) return 0;
    let s = 0, n = 0;
    for (let i = 0; i < data.length; i += 8) { s += data[i] * data[i]; n++; }
    return Math.min(1, Math.sqrt(s / Math.max(1, n)) * 4);
  }

  // Clamp/repair samples before ASR: NaN/Infinity or >1 spikes from a bad
  // driver can poison the whole decode. Returns a new array only if needed.
  function sanitizeSamples(samples) {
    let dirty = false;
    for (let i = 0; i < samples.length; i++) {
      const v = samples[i];
      if (!Number.isFinite(v) || v > 1 || v < -1) { dirty = true; break; }
    }
    if (!dirty) return samples;
    const out = new Float32Array(samples.length);
    for (let i = 0; i < samples.length; i++) {
      const v = samples[i];
      out[i] = Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0;
    }
    return out;
  }

  // Keep only the tail within the cap (final: voiceMaxSeconds, partial: 12s).
  function capSamples(samples, maxSeconds) {
    const cap = Math.max(16000, Math.round((maxSeconds || 30) * 16000));
    return samples.length > cap ? samples.slice(samples.length - cap) : samples;
  }

  const api = { makeToggleDebouncer, punctuate, downsample, levelOf, sanitizeSamples, capSamples };
  global.BanglaVoiceUtil = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
