/* SnapScrub — the image editor: holds the original image and the redaction boxes, draws the result,
   and lets you draw new boxes with the mouse/finger. */
(function () {
  'use strict';
  const SS = (window.SS = window.SS || {});

  SS.TYPE_COLORS = {
    email: '#60a5fa', phone: '#34d399', card: '#f87171', cnic: '#fbbf24', iban: '#f472b6',
    ip: '#a78bfa', secret: '#fb923c', url: '#94a3b8', custom: '#2dd4bf', face: '#e879f9', manual: '#e2e8f0',
  };

  const E = (SS.editor = {});
  let view, overlay, vctx, octx;
  let source = null;            // canvas holding the untouched original
  let boxes = [];               // { id, x, y, w, h, type, label, text, origin: 'auto'|'face'|'manual', on }
  let style = 'box';
  let selectedId = null;
  let showOriginal = false;
  let drag = null;
  let nextId = 1;
  let onChange = () => {};

  const blurSupported = (() => {
    const c = document.createElement('canvas').getContext('2d');
    return typeof c.filter === 'string';
  })();
  E.blurSupported = blurSupported;

  E.init = function (viewCanvas, overlayCanvas, changeCallback) {
    view = viewCanvas; overlay = overlayCanvas;
    vctx = view.getContext('2d');
    octx = overlay.getContext('2d');
    onChange = changeCallback || onChange;

    overlay.addEventListener('pointerdown', (e) => {
      if (!source) return;
      const p = toImage(e);
      const hit = [...boxes].reverse().find((b) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h);
      if (hit) { E.select(hit.id); return; }
      drag = { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
      overlay.setPointerCapture(e.pointerId);
      E.select(null);
    });
    overlay.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const p = toImage(e);
      drag.x1 = p.x; drag.y1 = p.y;
      drawOverlay();
    });
    const finish = () => {
      if (!drag) return;
      const r = norm(drag);
      drag = null;
      if (r.w > 4 && r.h > 4) {
        const id = add({ ...r, type: 'manual', label: 'Drawn by you', text: '', origin: 'manual' });
        selectedId = id;
      }
      render();
      onChange();
    };
    overlay.addEventListener('pointerup', finish);
    overlay.addEventListener('pointercancel', () => { drag = null; drawOverlay(); });

    window.addEventListener('keydown', (e) => {
      if (selectedId == null || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); E.remove(selectedId); }
    });
    new ResizeObserver(() => drawOverlay()).observe(overlay);
  };

  function toImage(e) {
    const r = overlay.getBoundingClientRect();
    return {
      x: Math.min(source.width, Math.max(0, ((e.clientX - r.left) / r.width) * source.width)),
      y: Math.min(source.height, Math.max(0, ((e.clientY - r.top) / r.height) * source.height)),
    };
  }
  const norm = (d) => ({ x: Math.min(d.x0, d.x1), y: Math.min(d.y0, d.y1), w: Math.abs(d.x1 - d.x0), h: Math.abs(d.y1 - d.y0) });

  function add(b) {
    const id = nextId++;
    boxes.push({ on: true, ...b, id });
    return id;
  }

  E.load = function (image) {
    source = document.createElement('canvas');
    source.width = image.width;
    source.height = image.height;
    source.getContext('2d').drawImage(image, 0, 0);
    view.width = overlay.width = image.width;
    view.height = overlay.height = image.height;
    boxes = [];
    selectedId = null;
    render();
  };

  E.source = () => source;
  E.getBoxes = () => boxes.slice();
  E.selected = () => selectedId;

  /** Replace every box from one origin ('auto' or 'face') with a fresh list, keeping switched-off items off. */
  E.replace = function (origin, list) {
    const offKeys = new Set(boxes.filter((b) => b.origin === origin && !b.on).map((b) => b.type + '|' + b.text));
    boxes = boxes.filter((b) => b.origin !== origin);
    for (const b of list) add({ ...b, origin, on: !offKeys.has(b.type + '|' + b.text) });
    if (!boxes.some((b) => b.id === selectedId)) selectedId = null;
    render();
  };

  E.toggle = function (id, on) {
    const b = boxes.find((x) => x.id === id);
    if (b) { b.on = on; render(); }
  };
  E.remove = function (id) {
    boxes = boxes.filter((b) => b.id !== id);
    if (selectedId === id) selectedId = null;
    render();
    onChange();
  };
  E.select = function (id) {
    selectedId = id;
    drawOverlay();
    onChange({ selected: id });
  };
  E.setStyle = function (s) { style = s === 'blur' && !blurSupported ? 'pixelate' : s; render(); };
  E.setShowOriginal = function (v) { showOriginal = v; render(); };

  /* ---------------------------------------------------------------- drawing */
  function redact(ctx, b) {
    const x = Math.max(0, Math.floor(b.x)), y = Math.max(0, Math.floor(b.y));
    const w = Math.min(source.width - x, Math.ceil(b.w + (b.x - x))), h = Math.min(source.height - y, Math.ceil(b.h + (b.y - y)));
    if (w <= 0 || h <= 0) return;
    if (style === 'box') {
      ctx.fillStyle = '#0f0f12';
      ctx.fillRect(x, y, w, h);
    } else if (style === 'pixelate') {
      const block = Math.max(8, Math.round(Math.min(w, h) / 3));
      const tw = Math.max(1, Math.ceil(w / block)), th = Math.max(1, Math.ceil(h / block));
      const tmp = document.createElement('canvas');
      tmp.width = tw; tmp.height = th;
      tmp.getContext('2d').drawImage(source, x, y, w, h, 0, 0, tw, th);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(tmp, 0, 0, tw, th, x, y, w, h);
      ctx.imageSmoothingEnabled = true;
    } else {
      const r = Math.max(8, Math.round(Math.min(w, h) / 2.5));
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.clip();
      ctx.filter = `blur(${r}px)`;
      // only blur the area around the box (fast), and do it twice: one pass can leave large text faintly readable
      const sx = Math.max(0, x - 2 * r), sy = Math.max(0, y - 2 * r);
      const sw = Math.min(source.width, x + w + 2 * r) - sx, sh = Math.min(source.height, y + h + 2 * r) - sy;
      ctx.drawImage(source, sx, sy, sw, sh, sx, sy, sw, sh);
      ctx.drawImage(ctx.canvas, sx, sy, sw, sh, sx, sy, sw, sh);
      ctx.restore();
    }
  }

  function renderTo(ctx, withRedactions) {
    ctx.clearRect(0, 0, source.width, source.height);
    ctx.drawImage(source, 0, 0);
    if (withRedactions) for (const b of boxes) if (b.on) redact(ctx, b);
  }

  function drawOverlay() {
    if (!source) return;
    octx.clearRect(0, 0, overlay.width, overlay.height);
    const px = source.width / Math.max(1, overlay.getBoundingClientRect().width); // image px per screen px
    for (const b of boxes) {
      const sel = b.id === selectedId;
      octx.setLineDash(b.on ? [] : [6 * px, 4 * px]);
      octx.lineWidth = (sel ? 3 : 2) * px;
      octx.strokeStyle = b.on ? SS.TYPE_COLORS[b.type] || '#fff' : 'rgba(148,163,184,.9)';
      octx.strokeRect(b.x, b.y, b.w, b.h);
      if (sel) {
        octx.fillStyle = 'rgba(255,255,255,.12)';
        octx.fillRect(b.x, b.y, b.w, b.h);
      }
    }
    if (drag) {
      const r = norm(drag);
      octx.setLineDash([6 * px, 4 * px]);
      octx.lineWidth = 2 * px;
      octx.strokeStyle = '#ffffff';
      octx.strokeRect(r.x, r.y, r.w, r.h);
      octx.fillStyle = 'rgba(255,255,255,.15)';
      octx.fillRect(r.x, r.y, r.w, r.h);
    }
    octx.setLineDash([]);
  }

  function render() {
    if (!source) return;
    renderTo(vctx, !showOriginal);
    overlay.style.visibility = showOriginal ? 'hidden' : 'visible';
    drawOverlay();
  }

  /** The finished, redacted image as a PNG blob (no overlay outlines, no metadata). */
  E.exportBlob = function () {
    const out = document.createElement('canvas');
    out.width = source.width;
    out.height = source.height;
    renderTo(out.getContext('2d'), true);
    return new Promise((resolve) => out.toBlob(resolve, 'image/png'));
  };
})();
