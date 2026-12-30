'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { makeToggleDebouncer, punctuate, downsample, levelOf, sanitizeSamples, capSamples } = require('../voice-util.js');

test('debouncer: double delivery toggles once, later press toggles again', () => {
  let t = 1000;
  const gate = makeToggleDebouncer(700, () => t);
  assert.strictEqual(gate(), true);   // F7 via globalShortcut
  t += 30; assert.strictEqual(gate(), false);  // same press via hook
  t += 300; assert.strictEqual(gate(), false); // key repeat
  t += 5000; assert.strictEqual(gate(), true); // genuine stop press
});

test('punctuate: statement gets danda, question gets ?', () => {
  assert.strictEqual(punctuate('আমি ভালো আছি'), 'আমি ভালো আছি।');
  assert.strictEqual(punctuate('তুমি কেমন আছো'), 'তুমি কেমন আছো?');
  assert.strictEqual(punctuate('কোথায় যাবে'), 'কোথায় যাবে?');
  assert.strictEqual(punctuate('তুমি যাবে কি'), 'তুমি যাবে কি?');
  assert.strictEqual(punctuate('কেন এমন হলো'), 'কেন এমন হলো?');
  assert.strictEqual(punctuate(''), '');
  assert.strictEqual(punctuate('  আমি   ভালো  '), 'আমি ভালো।');
});

test('punctuate: spoken commands and collapsing', () => {
  assert.strictEqual(punctuate('আমি যাবো দাঁড়ি তুমি আসবে'), 'আমি যাবো। তুমি আসবে।');
  assert.strictEqual(punctuate('আপেল কমা কলা'), 'আপেল, কলা।');
  assert.strictEqual(punctuate('সত্যি প্রশ্নবোধক'), 'সত্যি?');
  assert.strictEqual(punctuate('বাহ বিস্ময়'), 'বাহ!');
  assert.strictEqual(punctuate('আমি ভালো।।'), 'আমি ভালো।');
  assert.strictEqual(punctuate('আমি ভালো .'), 'আমি ভালো।');
});

test('downsample 48k -> 16k averages windows', () => {
  const buf = new Float32Array(4800).fill(0.5);
  const out = downsample(buf, 48000);
  assert.strictEqual(out.length, 1600);
  assert.ok(Math.abs(out[0] - 0.5) < 1e-6);
  const ramp = Float32Array.from({ length: 6 }, (_, i) => i);
  assert.deepStrictEqual([...downsample(ramp, 48000)], [1, 4]);
  assert.strictEqual(downsample(buf, 16000), buf);
  assert.strictEqual(downsample(new Float32Array(0), 48000).length, 0);
});

test('levelOf: silence 0, loud signal capped at 1', () => {
  assert.strictEqual(levelOf(new Float32Array(2048)), 0);
  assert.strictEqual(levelOf(new Float32Array(2048).fill(1)), 1);
  const mid = levelOf(new Float32Array(2048).fill(0.1));
  assert.ok(mid > 0 && mid < 1);
  assert.strictEqual(levelOf(null), 0);
});

test('sanitizeSamples repairs NaN/Infinity/spikes, passes clean through', () => {
  const clean = new Float32Array([0.1, -0.2, 0.3]);
  assert.strictEqual(sanitizeSamples(clean), clean);
  const dirty = sanitizeSamples(new Float32Array([NaN, Infinity, 5, -5, 0.25]));
  assert.deepStrictEqual([...dirty], [0, 0, 1, -1, 0.25]);
});

test('capSamples keeps the tail within the cap', () => {
  const s = new Float32Array(16000 * 40);
  s[s.length - 1] = 0.75;
  const capped = capSamples(s, 30);
  assert.strictEqual(capped.length, 16000 * 30);
  assert.strictEqual(capped[capped.length - 1], 0.75);
  assert.strictEqual(capSamples(new Float32Array(100), 30).length, 100);
});
