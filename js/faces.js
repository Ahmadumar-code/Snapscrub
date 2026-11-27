/* SnapScrub — optional face detection (beta) using Google's MediaPipe, loaded only when switched on.
   Runs in the browser; the image is never uploaded. */
(function () {
  'use strict';
  const SS = (window.SS = window.SS || {});
  const VERSION = '0.10.14';
  const BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}`;
  const MODEL = 'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite';
  let detectorPromise = null;

  function getDetector() {
    if (!detectorPromise) {
      detectorPromise = (async () => {
        const vision = await import(`${BASE}/vision_bundle.mjs`);
        const files = await vision.FilesetResolver.forVisionTasks(`${BASE}/wasm`);
        return vision.FaceDetector.createFromOptions(files, {
          baseOptions: { modelAssetPath: MODEL },
          runningMode: 'IMAGE',
          minDetectionConfidence: 0.5,
        });
      })().catch((err) => { detectorPromise = null; throw err; });
    }
    return detectorPromise;
  }

  /** Returns [{ x, y, w, h }] in canvas pixels. Faces are padded so hair/chin are covered too. */
  SS.findFaces = async function (canvas) {
    const detector = await getDetector();
    const result = detector.detect(canvas);
    return (result.detections || []).map((d) => {
      const b = d.boundingBox;
      const padX = b.width * 0.15, padY = b.height * 0.25;
      return { x: b.originX - padX, y: b.originY - padY, w: b.width + padX * 2, h: b.height + padY * 2 };
    });
  };
})();
