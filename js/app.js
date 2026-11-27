/* SnapScrub — app wiring: image intake (drop / paste / browse), scanning, the hidden-items list, and export. */
(function () {
  'use strict';
  const SS = window.SS;
  const E = SS.editor;
  const $ = (s) => document.querySelector(s);

  const el = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? '' : v);
    }
    kids.flat().forEach((c) => c != null && n.append(c));
    return n;
  };

  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { /* private mode */ } },
  };

  const state = {
    fileName: 'screenshot',
    ocr: null,            // cached OCR result for the current image
    scanId: 0,            // guards against results from an older image arriving late
    enabled: store.get('snapscrub.rules', Object.fromEntries(SS.RULES.map((r) => [r.type, r.on]))),
    custom: store.get('snapscrub.custom', ''),
    faces: store.get('snapscrub.faces', false),
    style: store.get('snapscrub.style', 'box'),
  };

  /* ------------------------------------------------------------ elements */
  const dropzone = $('#dropzone'), fileInput = $('#file-input'), wrap = $('#canvas-wrap');
  const status = $('#status'), statusText = $('#status-text'), statusPct = $('#status-pct'), statusBar = $('#status-bar');
  const list = $('#found-list'), count = $('#found-count');
  const actionBtns = ['#download', '#copy', '#compare', '#new-image'].map((s) => $(s));

  E.init($('#view'), $('#overlay'), (info) => {
    renderList();
    if (info && info.selected != null) {
      const li = list.querySelector(`[data-id="${info.selected}"]`);
      if (li) li.scrollIntoView({ block: 'nearest' });
    }
  });

  /* ------------------------------------------------------------ toast */
  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
  }

  /* ------------------------------------------------------------ theme */
  let theme = store.get('snapscrub.theme', matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
  const themeBtn = $('#theme-toggle');
  function applyTheme() {
    document.documentElement.dataset.theme = theme;
    themeBtn.textContent = theme === 'dark' ? '☀️ Light' : '🌙 Dark';
  }
  applyTheme();
  themeBtn.addEventListener('click', () => { theme = theme === 'dark' ? 'light' : 'dark'; store.set('snapscrub.theme', theme); applyTheme(); });

  /* ------------------------------------------------------------ controls */
  const rulesBox = $('#rules');
  for (const r of SS.RULES) {
    const input = el('input', {
      type: 'checkbox', checked: r.type in state.enabled ? state.enabled[r.type] : r.on,
      onchange: () => { state.enabled[r.type] = input.checked; store.set('snapscrub.rules', state.enabled); applyRules(); },
    });
    rulesBox.append(el('label', { class: 'check' }, input,
      el('i', { class: 'dot', style: `background:${SS.TYPE_COLORS[r.type]}` }), el('span', { text: r.label })));
  }

  const customInput = $('#custom-words');
  customInput.value = state.custom;
  let customTimer;
  customInput.addEventListener('input', () => {
    clearTimeout(customTimer);
    customTimer = setTimeout(() => { state.custom = customInput.value; store.set('snapscrub.custom', state.custom); applyRules(); }, 250);
  });

  const facesBox = $('#faces');
  facesBox.checked = state.faces;
  facesBox.addEventListener('change', () => {
    state.faces = facesBox.checked;
    store.set('snapscrub.faces', state.faces);
    if (!E.source()) return;
    if (state.faces) runFaces(state.scanId);
    else { E.replace('face', []); renderList(); }
  });

  const STYLE_NOTES = {
    box: 'Black boxes are the safest. Nothing underneath can be recovered.',
    pixelate: 'Pixelation hides text well, but very large text may still be guessable. Use black boxes for passwords and card numbers.',
    blur: 'Blur looks softer, but large text can sometimes be guessed. Use black boxes for passwords and card numbers.',
  };
  document.querySelectorAll('[data-style]').forEach((b) => b.addEventListener('click', () => setStyle(b.dataset.style)));
  function setStyle(s) {
    if (s === 'blur' && !E.blurSupported) { toast('Blur is not supported in this browser, so pixelate is used instead.'); s = 'pixelate'; }
    state.style = s;
    store.set('snapscrub.style', s);
    document.querySelectorAll('[data-style]').forEach((b) => {
      const on = b.dataset.style === s;
      b.classList.toggle('active', on);
      b.setAttribute('aria-checked', String(on));
    });
    $('#style-note').textContent = STYLE_NOTES[s];
    E.setStyle(s);
  }
  setStyle(state.style);

  /* ------------------------------------------------------------ image intake */
  dropzone.addEventListener('click', () => fileInput.click());
  dropzone.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } });
  fileInput.addEventListener('change', () => { if (fileInput.files[0]) loadImage(fileInput.files[0]); fileInput.value = ''; });

  window.addEventListener('paste', (e) => {
    const item = Array.from(e.clipboardData ? e.clipboardData.items : []).find((i) => i.type.startsWith('image/'));
    if (!item) return;
    e.preventDefault();
    loadImage(item.getAsFile(), 'pasted-screenshot');
  });

  const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
  let depth = 0;
  window.addEventListener('dragenter', (e) => { if (hasFiles(e)) { depth++; document.body.classList.add('dragging'); } });
  window.addEventListener('dragleave', (e) => { if (hasFiles(e) && --depth <= 0) { depth = 0; document.body.classList.remove('dragging'); } });
  window.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
  window.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0;
    document.body.classList.remove('dragging');
    const file = Array.from(e.dataTransfer.files).find((f) => f.type.startsWith('image/'));
    if (file) loadImage(file);
    else toast('Please drop an image file (PNG, JPG, WebP…).');
  });

  async function loadImage(blob, name) {
    let bitmap;
    try {
      bitmap = await createImageBitmap(blob);
    } catch (_) {
      toast('That image could not be opened. Try a PNG or JPG.');
      return;
    }
    state.fileName = (name || blob.name || 'screenshot').replace(/\.[^.]+$/, '');
    state.ocr = null;
    E.load(bitmap);
    bitmap.close();
    dropzone.hidden = true;
    wrap.hidden = false;
    actionBtns.forEach((b) => (b.disabled = false));
    renderList();
    scan();
  }

  $('#new-image').addEventListener('click', () => {
    state.scanId++;
    state.ocr = null;
    wrap.hidden = true;
    status.hidden = true;
    dropzone.hidden = false;
    actionBtns.forEach((b) => (b.disabled = true));
    list.replaceChildren();
    count.textContent = '0';
    dropzone.focus();
  });

  /* ------------------------------------------------------------ scanning */
  function setStatus(text, pct) {
    status.hidden = false;
    statusText.textContent = text;
    statusPct.textContent = pct == null ? '' : Math.round(pct * 100) + '%';
    statusBar.style.width = (pct == null ? 100 : pct * 100) + '%';
    statusBar.classList.toggle('indeterminate', pct == null);
  }

  const STAGES = {
    'loading tesseract core': 'Loading the text reader (first time only)…',
    'initializing tesseract': 'Starting the text reader…',
    'loading language traineddata': 'Loading English language data (first time only)…',
    'initializing api': 'Starting the text reader…',
    'recognizing text': 'Reading text in your image…',
  };

  async function scan() {
    const id = ++state.scanId;
    setStatus('Preparing…', null);
    try {
      const result = await SS.readText(E.source(), (m) => {
        if (id !== state.scanId) return;
        setStatus(STAGES[m.status] || 'Working…', typeof m.progress === 'number' ? m.progress : null);
      });
      if (id !== state.scanId) return;
      state.ocr = result;
      applyRules();
      if (state.faces) await runFaces(id);
      if (id !== state.scanId) return;
      const n = E.getBoxes().filter((b) => b.on).length;
      setStatus(n ? `Done. ${n} item${n === 1 ? '' : 's'} hidden. Check the image, then download.` : 'Done. Nothing sensitive found. Drag on the image to hide anything yourself.', 1);
    } catch (err) {
      if (id !== state.scanId) return;
      setStatus('Could not read text: ' + (err.message || err) + ' You can still drag on the image to hide things by hand.', 0);
    }
  }

  async function runFaces(id) {
    setStatus('Looking for faces…', null);
    try {
      const faces = await SS.findFaces(E.source());
      if (id !== state.scanId) return;
      E.replace('face', faces.map((f) => ({ ...f, type: 'face', label: 'Face', text: '' })));
      renderList();
      if (!state.ocr) setStatus(`${faces.length} face${faces.length === 1 ? '' : 's'} found.`, 1);
    } catch (err) {
      if (id !== state.scanId) return;
      toast('Face detection could not load. Check your internet connection.');
    }
  }

  function applyRules() {
    if (!state.ocr) return;
    const custom = state.custom.split(',');
    const matches = SS.findSensitive(state.ocr.lines, { enabled: state.enabled, custom });
    const pad = 3;
    E.replace('auto', matches.map((m) => ({
      x: m.bbox.x0 - pad, y: m.bbox.y0 - pad,
      w: m.bbox.x1 - m.bbox.x0 + pad * 2, h: m.bbox.y1 - m.bbox.y0 + pad * 2,
      type: m.type, label: m.label, text: m.text,
    })));
    renderList();
  }

  /* ------------------------------------------------------------ hidden-items list */
  function renderList() {
    const boxes = E.getBoxes();
    count.textContent = boxes.filter((b) => b.on).length;
    if (!boxes.length) {
      list.replaceChildren(el('li', { class: 'empty muted small', text: E.source() ? 'Nothing hidden yet.' : 'Add a screenshot to begin.' }));
      return;
    }
    const sel = E.selected();
    list.replaceChildren(...boxes.map((b) => {
      const cb = el('input', { type: 'checkbox', checked: b.on, 'aria-label': `Hide ${b.label}`, onchange: () => { E.toggle(b.id, cb.checked); renderList(); } });
      return el('li', { class: 'found' + (b.id === sel ? ' selected' : '') + (b.on ? '' : ' off'), 'data-id': b.id },
        cb,
        el('i', { class: 'dot', style: `background:${SS.TYPE_COLORS[b.type] || '#fff'}` }),
        el('button', { class: 'found-main', type: 'button', onclick: () => E.select(b.id) },
          el('span', { class: 'found-label', text: b.label }),
          b.text ? el('span', { class: 'found-text', text: b.text }) : null),
        el('button', { class: 'icon-btn', type: 'button', title: 'Remove', 'aria-label': `Remove ${b.label}`, text: '×', onclick: () => E.remove(b.id) }));
    }));
  }
  renderList();

  /* ------------------------------------------------------------ export */
  $('#download').addEventListener('click', async () => {
    const blob = await E.exportBlob();
    const url = URL.createObjectURL(blob);
    const a = el('a', { href: url, download: `${state.fileName}-scrubbed.png` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast('Clean image downloaded.');
  });

  $('#copy').addEventListener('click', async () => {
    try {
      const blob = await E.exportBlob();
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      toast('Clean image copied. Paste it anywhere.');
    } catch (_) {
      toast('Copying images is not supported here. Use Download instead.');
    }
  });

  const compareBtn = $('#compare');
  const showOrig = (v) => () => E.setShowOriginal(v);
  compareBtn.addEventListener('pointerdown', showOrig(true));
  ['pointerup', 'pointerleave', 'pointercancel', 'blur'].forEach((ev) => compareBtn.addEventListener(ev, showOrig(false)));
  compareBtn.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); E.setShowOriginal(true); } });
  compareBtn.addEventListener('keyup', showOrig(false));
})();
