/* SnapScrub — finds sensitive text in OCR results. Pure logic (no DOM), so it can be unit-tested in Node. */
(function () {
  'use strict';
  const SS = (window.SS = window.SS || {});

  /** Luhn checksum: real card numbers pass it, random digit runs usually don't. */
  function luhn(digits) {
    let sum = 0, alt = false;
    for (let i = digits.length - 1; i >= 0; i--) {
      let n = +digits[i];
      if (alt) { n *= 2; if (n > 9) n -= 9; }
      sum += n;
      alt = !alt;
    }
    return sum % 10 === 0;
  }
  SS.luhn = luhn;

  // Order matters: earlier rules claim text first, so a card number isn't also reported as a phone.
  SS.RULES = [
    {
      type: 'secret', label: 'API key / token', on: true,
      re: /\b(?:sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|xox[bpar]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{30,})/g,
    },
    { type: 'email', label: 'Email', on: true, re: /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi },
    {
      type: 'card', label: 'Card number', on: true,
      re: /\b(?:\d[ -]?){12,18}\d\b/g,
      check: (m) => luhn(m.replace(/\D/g, '')),
    },
    { type: 'cnic', label: 'CNIC / ID number', on: true, re: /\b\d{5}-\d{7}-\d\b/g },
    { type: 'iban', label: 'IBAN', on: true, re: /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,4})?\b/g },
    { type: 'ip', label: 'IP address', on: true, re: /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g },
    {
      type: 'phone', label: 'Phone number', on: true,
      re: /(?:\+\d{1,3}[ .-]?)?(?:\(?\d{2,5}\)?[ .-]?){1,4}\d{3,5}\b/g,
      check: (m) => { const n = m.replace(/\D/g, '').length; return n >= 9 && n <= 15; },
    },
    { type: 'url', label: 'Link', on: false, re: /\bhttps?:\/\/\S+|\bwww\.\S+/gi },
  ];

  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  /** Bounding box covering only the matched characters (proportional within partly-matched words). */
  function spanBox(words, spans, s, e) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    spans.forEach(([a, b], i) => {
      if (a >= e || b <= s) return;
      const w = words[i].bbox, len = b - a || 1;
      const from = Math.max(s, a) - a, to = Math.min(e, b) - a;
      const wx0 = w.x0 + ((w.x1 - w.x0) * from) / len;
      const wx1 = w.x0 + ((w.x1 - w.x0) * to) / len;
      x0 = Math.min(x0, wx0); x1 = Math.max(x1, wx1);
      y0 = Math.min(y0, w.y0); y1 = Math.max(y1, w.y1);
    });
    return { x0, y0, x1, y1 };
  }

  /**
   * lines: [{ words: [{ text, bbox: {x0,y0,x1,y1} }] }]  (Tesseract's shape)
   * options: { enabled: {type: bool}, custom: ['words', ...] }
   * returns: [{ type, label, text, bbox }]
   */
  SS.findSensitive = function (lines, options = {}) {
    const enabled = options.enabled || {};
    const rules = SS.RULES.filter((r) => (r.type in enabled ? enabled[r.type] : r.on));
    const custom = (options.custom || []).map((w) => w.trim()).filter(Boolean);
    if (custom.length) {
      rules.unshift({
        type: 'custom', label: 'Your word',
        re: new RegExp(custom.map(escapeRe).join('|'), 'gi'),
      });
    }

    const found = [];
    for (const line of lines) {
      const words = (line.words || []).filter((w) => w.text && w.text.trim());
      let text = '';
      const spans = [];
      for (const w of words) {
        if (text) text += ' ';
        spans.push([text.length, text.length + w.text.length]);
        text += w.text;
      }
      const claimed = [];
      for (const rule of rules) {
        rule.re.lastIndex = 0;
        let m;
        while ((m = rule.re.exec(text)) !== null) {
          if (!m[0].length) { rule.re.lastIndex++; continue; }
          const s = m.index, e = s + m[0].replace(/[\s.,;:)]+$/, '').length; // drop trailing punctuation
          if (rule.check && !rule.check(m[0])) continue;
          if (claimed.some(([a, b]) => s < b && e > a)) continue;
          claimed.push([s, e]);
          found.push({ type: rule.type, label: rule.label, text: text.slice(s, e), bbox: spanBox(words, spans, s, e) });
        }
      }
    }
    return found;
  };
})();
