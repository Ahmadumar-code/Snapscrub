const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

globalThis.window = globalThis;
require(path.join(__dirname, '..', 'js', 'patterns.js'));
const SS = globalThis.SS;

/** Fake an OCR line: every character is 10px wide, words separated by one space. */
function line(str, y = 0) {
  const words = [];
  let x = 0;
  for (const w of str.split(' ')) {
    words.push({ text: w, bbox: { x0: x, y0: y, x1: x + w.length * 10, y1: y + 20 } });
    x += (w.length + 1) * 10;
  }
  return { words };
}
const find = (str, opts) => SS.findSensitive([line(str)], opts);
const types = (str, opts) => find(str, opts).map((f) => f.type);

test('emails', () => {
  const [f] = find('Contact: ahmad.umer@example.com today');
  assert.equal(f.type, 'email');
  assert.equal(f.text, 'ahmad.umer@example.com');
});

test('card numbers need a valid Luhn checksum', () => {
  assert.deepEqual(types('Card 4242 4242 4242 4242 exp 12/28'), ['card']);
  assert.deepEqual(types('Order 1234 5678 9012 3456'), []); // fails Luhn, too long for a phone
  assert.equal(SS.luhn('4111111111111111'), true);
});

test('phone numbers in several formats', () => {
  for (const p of ['+92 300 1234567', '0300-1234567', '(021) 3456-7890', '+1 415 555 0132']) {
    assert.deepEqual(types(`Call ${p} now`), ['phone'], p);
  }
  assert.deepEqual(types('Meeting at 10 30 on 2026'), [], 'short numbers are not phones');
});

test('CNIC, IBAN, IP address', () => {
  assert.deepEqual(types('CNIC 35202-1234567-1'), ['cnic']);
  assert.deepEqual(types('IBAN PK36 SCBL 0000 0011 2345 6702'), ['iban']);
  assert.deepEqual(types('server 192.168.1.20 is down'), ['ip']);
  assert.deepEqual(types('version 999.1.2.3'), []);
});

test('API keys and tokens', () => {
  assert.deepEqual(types('key=sk-abcdefghijklmnop1234 ok'), ['secret']);
  assert.deepEqual(types('token ghp_ABCDEFGHIJKLMNOPQRSTuvwx'), ['secret']);
  assert.deepEqual(types('AKIAIOSFODNN7EXAMPLE'), ['secret']);
});

test('links are off by default but can be enabled', () => {
  assert.deepEqual(types('see https://example.com/page'), []);
  assert.deepEqual(types('see https://example.com/page', { enabled: { url: true } }), ['url']);
});

test('rules can be switched off', () => {
  assert.deepEqual(types('mail me@x.io', { enabled: { email: false } }), []);
});

test('custom words, case-insensitive', () => {
  const f = find('Report by Ahmad Umer for Acme', { custom: ['ahmad umer', 'ACME'] });
  assert.deepEqual(f.map((x) => x.text), ['Ahmad Umer', 'Acme']);
  assert.ok(f.every((x) => x.type === 'custom'));
});

test('a card is not also reported as a phone', () => {
  assert.deepEqual(types('4111 1111 1111 1111'), ['card']);
});

test('box covers only the matched characters', () => {
  // "Email:me@x.io" is one word; only "me@x.io" (chars 6-13) should be covered
  const [f] = find('Email:me@x.io');
  assert.equal(f.bbox.x0, 60);
  assert.equal(f.bbox.x1, 130);
  // multi-word match spans across words
  const [p] = find('Tel +92 300 1234567');
  assert.equal(p.bbox.x0, 40);
  assert.equal(p.bbox.x1, 190);
});

test('trailing punctuation is not included', () => {
  assert.equal(find('Write to me@x.io.')[0].text, 'me@x.io');
});

test('works across multiple lines', () => {
  const f = SS.findSensitive([line('Email a@b.co', 0), line('Phone 03001234567', 30)]);
  assert.deepEqual(f.map((x) => x.type), ['email', 'phone']);
  assert.equal(f[1].bbox.y0, 30);
});
