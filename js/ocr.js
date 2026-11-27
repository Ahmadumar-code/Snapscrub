/* SnapScrub — reads text from the image with Tesseract.js. Runs in the browser; the image is never uploaded.
   (The OCR engine and English language data are downloaded once from a CDN, then cached by the browser.) */
(function () {
  'use strict';
  const SS = (window.SS = window.SS || {});
  let workerPromise = null;
  let progressCb = null;

  function getWorker() {
    if (!window.Tesseract) {
      return Promise.reject(new Error('The text reader could not load. Check your internet connection: it is downloaded once, then cached.'));
    }
    if (!workerPromise) {
      workerPromise = Tesseract.createWorker('eng', 1, {
        logger: (m) => progressCb && progressCb(m),
      }).catch((err) => { workerPromise = null; throw err; });
    }
    return workerPromise;
  }

  /** Returns { lines: [{ words: [{ text, bbox, confidence }] }] } in the canvas's own pixel coordinates. */
  SS.readText = async function (canvas, onProgress) {
    progressCb = onProgress;
    const worker = await getWorker();

    // Screenshots often have small text; Tesseract reads it better when enlarged.
    const scale = canvas.width < 1600 && canvas.height < 2400 ? 2 : 1;
    let src = canvas;
    if (scale > 1) {
      src = document.createElement('canvas');
      src.width = canvas.width * scale;
      src.height = canvas.height * scale;
      const ctx = src.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(canvas, 0, 0, src.width, src.height);
    }

    const { data } = await worker.recognize(src);
    const lines = (data.lines || []).map((l) => ({
      words: (l.words || []).map((w) => ({
        text: w.text,
        confidence: w.confidence,
        bbox: { x0: w.bbox.x0 / scale, y0: w.bbox.y0 / scale, x1: w.bbox.x1 / scale, y1: w.bbox.y1 / scale },
      })),
    }));
    return { lines, wordCount: lines.reduce((n, l) => n + l.words.length, 0) };
  };
})();
