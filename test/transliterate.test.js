'use strict';
const test = require('node:test');
const assert = require('node:assert');
const T = require('../transliterate.js');

const CASES = [
  // required / headline cases
  ['ami', 'আমি'], ['bhalO', 'ভালো'], ['bhalo', 'ভালো'], ['achi', 'আছি'],
  ['Bangladeshe', 'বাংলাদেশে'], ['bangladeshe', 'বাংলাদেশে'], ['bangladesh', 'বাংলাদেশ'],
  ['Bangladesh', 'বাংলাদেশ'], ['Omar', 'ওমর'], ['omor', 'অমর'], ['Omor', 'ওমর'],
  ['alida', 'আলীদা'], ['Alida', 'আলীদা'], ['Faruque', 'ফারুক'],
  ['Chapainawabganj', 'চাঁপাইনবাবগঞ্জ'], ['chapainawabganj', 'চাঁপাইনবাবগঞ্জ'],
  // pronouns / everyday
  ['tumi', 'তুমি'], ['apni', 'আপনি'], ['amra', 'আমরা'], ['tara', 'তারা'],
  ['amar', 'আমার'], ['tOmar', 'তোমার'], ['apnar', 'আপনার'], ['amader', 'আমাদের'],
  ['kemon', 'কেমন'], ['achO', 'আছো'], ['acho', 'আছো'], ['achen', 'আছেন'],
  ['dhonnobad', 'ধন্যবাদ'], ['kOthay', 'কোথায়'], ['keno', 'কেন'], ['kibhabe', 'কীভাবে'],
  ['ki', 'কি'], ['kI', 'কী'], ['ekhon', 'এখন'], ['ajke', 'আজকে'], ['kalke', 'কালকে'],
  // verbs incl. progressive -chhi forms
  ['jachchhi', 'যাচ্ছি'], ['jachchho', 'যাচ্ছো'], ['jachchhe', 'যাচ্ছে'], ['jacchhi', 'যাচ্ছি'],
  ['ashchhi', 'আসছি'], ['korchhi', 'করছি'], ['bolchhi', 'বলছি'], ['dekhchhi', 'দেখছি'],
  ['jao', 'যাও'], ['jaO', 'যাও'], ['khao', 'খাও'], ['dao', 'দাও'], ['nao', 'নাও'], ['chao', 'চাও'],
  ['koro', 'করো'], ['bolo', 'বলো'], ['shono', 'শোনো'], ['dekho', 'দেখো'], ['asho', 'আসো'],
  ['thako', 'থাকো'], ['jano', 'জানো'], ['holo', 'হলো'], ['hobe', 'হবে'],
  ['thakbo', 'থাকবো'], ['korbo', 'করবো'], ['jabe', 'যাবে'], ['ashbe', 'আসবে'],
  // chh rule
  ['chhobi', 'ছবি'], ['chhele', 'ছেলে'], ['ichha', 'ইচ্ছা'], ['achha', 'আচ্ছা'], ['swachchho', 'স্বচ্ছ'],
  // conjuncts / reph / special
  ['korrmo', 'কর্ম'], ['dhorrmo', 'ধর্ম'], ['brishti', 'বৃষ্টি'], ['shikkha', 'শিক্ষা'],
  ['gyan', 'জ্ঞান'], ['bigggan', 'বিজ্ঞান'], ['ongko', 'অঙ্ক'], ['chandra', 'চন্দ্র'],
  ['surjo', 'সূর্য'], ['krishi', 'কৃষি'], ['xoma', 'ক্ষমা'], ['kkhoma', 'ক্ষমা'],
  ['stri', 'স্ত্রী'], ['swadhinota', 'স্বাধীনতা'], ['hridoy', 'হৃদয়'], ['mrittu', 'মৃত্যু'],
  ['rritu', 'ঋতু'], ['muhurto', 'মুহূর্ত'], ['ghonta', 'ঘণ্টা'], ['prottek', 'প্রত্যেক'],
  // places
  ['dhaka', 'ঢাকা'], ['rajshahi', 'রাজশাহী'], ['khulna', 'খুলনা'], ['sylhet', 'সিলেট'],
  ['rangpur', 'রংপুর'], ['barishal', 'বরিশাল'], ['cumilla', 'কুমিল্লা'], ['nachol', 'নাচোল'],
  // shop / everyday nouns
  ['dOkan', 'দোকান'], ['dokane', 'দোকানে'], ['bajar', 'বাজার'], ['shari', 'শাড়ি'],
  ['lungi', 'লুঙ্গি'], ['gamchha', 'গামছা'], ['kapor', 'কাপড়'], ['taka', 'টাকা'],
  ['computer', 'কম্পিউটার'], ['mobile', 'মোবাইল'], ['school', 'স্কুল'], ['hospital', 'হাসপাতাল'],
  ['bhalobasha', 'ভালোবাসা'], ['shundor', 'সুন্দর'], ['sundor', 'সুন্দর'], ['manush', 'মানুষ'],
  ['bOU', 'বৌ'], ['bou', 'বৌ'], ['kalo', 'কালো'], ['boro', 'বড়'], ['choto', 'ছোট'],
  // digits / symbols
  ['2026', '২০২৬'], ['123', '১২৩'],
];

test('transliterate word cases', () => {
  for (const [roman, bn] of CASES) assert.strictEqual(T.transliterate(roman), bn, roman);
});

test('transliterateText sentences + danda', () => {
  assert.strictEqual(T.transliterateText('ami bhalO achi'), 'আমি ভালো আছি');
  assert.strictEqual(T.transliterateText('ami Bangladeshe thaki.'), 'আমি বাংলাদেশে থাকি।');
  assert.strictEqual(T.transliterateText('tumi kemon achO?'), 'তুমি কেমন আছো?');
  assert.strictEqual(T.transliterateText('amar nam Omar.'), 'আমার নাম ওমর।');
  assert.strictEqual(T.transliterateText('ami bhalo achi, tumi?'), 'আমি ভালো আছি, তুমি?');
});

test('dictionary size and no empty values', () => {
  const keys = Object.keys(T.DICT);
  assert.ok(keys.length >= 700, 'dict >= 700, got ' + keys.length);
  for (const k of keys) assert.ok(T.DICT[k] && T.DICT[k].length, k);
});

test('every dictionary word transliterates to itself', () => {
  for (const [k, v] of Object.entries(T.DICT)) {
    if (k.includes(' ')) continue;
    assert.strictEqual(T.transliterate(k), v, k);
  }
});

test('autocorrect toggle falls back to pure Avro rules', () => {
  T.setAutocorrect(false);
  try {
    assert.strictEqual(T.transliterate('bhalo'), 'ভাল'); // o = inherent
    assert.strictEqual(T.transliterate('bhalO'), 'ভালো');
    assert.strictEqual(T.transliterate('ami'), 'আমি'); // rules agree here
  } finally { T.setAutocorrect(true); }
  assert.strictEqual(T.transliterate('bhalo'), 'ভালো');
});

test('compose key-by-key: Shift never ends the word (bhalO)', () => {
  let s = { roman: '', rendered: '' };
  for (const k of ['b', 'h', 'a', 'l', 'Shift', 'O']) s = T.compose(s, k);
  assert.strictEqual(s.roman, 'bhalO');
  assert.strictEqual(s.rendered, 'ভালো');
});

test('compose key-by-key: Bangladeshe with capital B', () => {
  let s = { roman: '', rendered: '' };
  let screen = '';
  for (const k of 'Bangladeshe') {
    s = T.compose(s, k);
    const d = T.diffRender(screen, s.rendered);
    screen = screen.slice(0, screen.length - d.backspaces) + d.insert;
  }
  assert.strictEqual(screen, 'বাংলাদেশে');
});

test('compose: sentence simulation with spaces and danda', () => {
  let s = { roman: '', rendered: '' };
  let screen = '';
  for (const k of 'ami bhalO achi.') {
    const r = T.compose(s, k === ' ' ? ' ' : k);
    if (r.action === 'render') {
      const d = T.diffRender(screen.slice(screen.lastIndexOf(' ') + 1), r.rendered);
      const base = screen.slice(0, screen.length - (screen.length - screen.lastIndexOf(' ') - 1));
      screen = base.slice(0, base.length - 0) + screen.slice(screen.lastIndexOf(' ') + 1, screen.length - d.backspaces) + d.insert;
      s = r;
    } else if (r.action === 'danda') { screen += '।'; s = r; }
    else { screen += k; s = r; }
  }
  assert.strictEqual(screen, 'আমি ভালো আছি।');
});

test('compose: backspace inside word, modifier ignored, commit keys', () => {
  let s = { roman: '', rendered: '' };
  for (const k of 'ami') s = T.compose(s, k);
  s = T.compose(s, 'Backspace');
  assert.strictEqual(s.roman, 'am');
  assert.strictEqual(T.compose(s, 'CapsLock').action, 'ignore');
  assert.strictEqual(T.compose(s, 'Enter').action, 'commit');
  assert.strictEqual(T.compose(s, '.').action, 'danda');
});

test('diffRender code-unit semantics', () => {
  assert.deepStrictEqual(T.diffRender('বান', 'বাংলা'), { backspaces: 1, insert: 'ংলা' });
  assert.deepStrictEqual(T.diffRender('', 'আমি'), { backspaces: 0, insert: 'আমি' });
  assert.deepStrictEqual(T.diffRender('আমি', ''), { backspaces: 3, insert: '' });
  assert.deepStrictEqual(T.diffRender('ভালো', 'ভালো'), { backspaces: 0, insert: '' });
});

test('empty / invalid input is safe', () => {
  assert.strictEqual(T.transliterate(''), '');
  assert.strictEqual(T.transliterate(null), '');
  assert.strictEqual(T.transliterate(undefined), '');
});

const CORPUS = [
  ['likhchhi','লিখছি'],['likhchi','লিখছি'],['korchi','করছি'],['korchhi','করছি'],
  ['bolche','বলছে'],['dekhche','দেখছে'],['asche','আসছে'],['thakche','থাকছে'],
  ['likhche','লিখছে'],['bolchi','বলছি'],['dekhchi','দেখছি'],['aschi','আসছি'],
  ['hocche','হচ্ছে'],['hochchhe','হচ্ছে'],['jacche','যাচ্ছে'],['khacche','খাচ্ছে'],
  ['ghumacche','ঘুমাচ্ছে'],['porche','পড়ছে'],['cholche','চলছে'],
  ['likhte','লিখতে'],['porte','পড়তে'],['bolte','বলতে'],['dekhte','দেখতে'],
  ['korte','করতে'],['shunte','শুনতে'],['jante','জানতে'],
  ['janle','জানলে'],['bujhle','বুঝলে'],['khelle','খেললে'],
  ['korlam','করলাম'],['bollam','বললাম'],['dekhlam','দেখলাম'],['janlam','জানলাম'],
  ['shunlam','শুনলাম'],['likhlam','লিখলাম'],['ashlam','আসলাম'],['korlen','করলেন'],
  ['korlo','করলো'],['bollo','বললো'],['dekhlo','দেখলো'],['janlo','জানলো'],['ashlo','আসলো'],
  ['korba','করবা'],['korbi','করবি'],['janbe','জানবে'],['shunbe','শুনবে'],['likhbo','লিখবো'],
  ['prochur','প্রচুর'],['birokto','বিরক্ত'],['khamokhai','খামোখাই'],['hosonto','হসন্ত'],
  ['prochar','প্রচার'],['procholito','প্রচলিত'],['chesta','চেষ্টা'],['cholo','চলো'],['chole','চলে'],
  ['panch','পাঁচ'],['chollish','চল্লিশ'],['ashi','আশি'],['eksho','একশো'],
  ['tomar','তোমার'],['dokan','দোকান'],['lok','লোক'],['barite','বাড়িতে'],['gelo','গেলো'],
  ['school','স্কুল'],['bondhu','বন্ধু'],['dhonnobad','ধন্যবাদ'],['kemon','কেমন'],['acho','আছো'],
];
test('natural-spelling corpus: no stray hosonto in verb suffixes', () => {
  for (const [roman, bn] of CORPUS) assert.strictEqual(T.transliterate(roman), bn, roman);
  assert.strictEqual(T.transliterateText('ami banglay likhchhi'), 'আমি বাংলায় লিখছি');
  assert.strictEqual(T.transliterateText('kemon acho'), 'কেমন আছো');
  assert.strictEqual(T.transliterateText('ami prochur birokto hocchi'), 'আমি প্রচুর বিরক্ত হচ্ছি');
});
test('compose backspace removes last unit cleanly, no stray hosonto', () => {
  let s = { roman: '', rendered: '' };
  for (const k of 'korchi') s = T.compose(s, k);
  assert.strictEqual(s.rendered, 'করছি');
  s = T.compose(s, 'Backspace'); assert.strictEqual(s.rendered, 'করছ');
  s = T.compose(s, 'Backspace'); assert.strictEqual(s.rendered, 'করচ');
  s = T.compose(s, 'Backspace'); assert.strictEqual(s.rendered, 'কর');
  s = T.compose(s, 'Backspace'); assert.strictEqual(s.rendered, 'ক');
});
