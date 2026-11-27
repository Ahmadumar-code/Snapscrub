<div align="center">

<img src="icons/icon.svg" width="84" alt="SnapScrub logo">

# SnapScrub

**Share screenshots, not secrets.**

SnapScrub finds and hides emails, phone numbers, card numbers, ID numbers, API keys and faces in your screenshots, right in your browser. Your image is never uploaded.

[![Tests](https://github.com/Ahmadumar-code/Snapscrub/actions/workflows/tests.yml/badge.svg)](https://github.com/Ahmadumar-code/Snapscrub/actions/workflows/tests.yml)
[![Live demo](https://img.shields.io/badge/live%20demo-online-818cf8)](https://ahmadumar-code.github.io/Snapscrub/)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**[Try it live →](https://ahmadumar-code.github.io/Snapscrub/)**

<img src="docs/screenshot.png" alt="SnapScrub hiding an email, phone, card, CNIC, IP address and API key in a support ticket" width="900">

</div>

## How it works

1. **Add a screenshot.** Drop it in, paste it with <kbd>Ctrl</kbd>+<kbd>V</kbd>, or browse for it.
2. **SnapScrub reads the text** with in-browser OCR and finds anything sensitive.
3. **Each item gets covered** with a black box, pixelation or blur.
4. **Review it.** Untick anything you want to keep, drag on the image to cover more, or hold *See original* to compare.
5. **Download or copy** the clean image.

## What it finds

| Type | Example |
| --- | --- |
| Email | `ahmad@example.com` |
| Phone number | `+92 300 1234567`, `(021) 3456-7890` |
| Card number | `4242 4242 4242 4242` (checked with the Luhn algorithm to avoid false alarms) |
| CNIC / ID number | `35202-1234567-1` |
| IBAN | `PK36 SCBL 0000 0011 2345 6702` |
| IP address | `192.168.10.45` |
| API keys / tokens | OpenAI `sk-…`, GitHub `ghp_…`, AWS `AKIA…`, Slack `xox…`, Google `AIza…` |
| Links | `https://…` (off by default) |
| Your own words | Any names or words you type in, e.g. your name or company |
| Faces *(beta)* | Uses Google's MediaPipe face detector |

## Privacy

- Your image is processed **inside your browser** and never sent anywhere.
- The OCR engine ([Tesseract.js](https://github.com/naptha/tesseract.js)) and its English data are downloaded **once** from a CDN, then cached. The optional face detector is downloaded only if you switch it on.
- The downloaded image is a fresh PNG, so hidden parts are gone for good and photo metadata (like GPS) is stripped.
- **Black boxes** are the safest choice. Pixelation and blur look nicer, but very large text can sometimes be guessed.

## Run it locally

```bash
git clone https://github.com/Ahmadumar-code/Snapscrub.git
cd Snapscrub
# open index.html in Chrome, Edge or Firefox (needs internet the first time to load the OCR engine)
```

## Development

```bash
npm test    # detection rule tests (Node's built-in runner, no installs)
```

```
index.html        page layout
css/style.css     dark/light theme, responsive layout
js/patterns.js    the detection rules (pure logic, unit-tested)
js/ocr.js         reads text from the image with Tesseract.js
js/faces.js       optional face detection with MediaPipe
js/editor.js      image, boxes, drawing and redaction styles, PNG export
js/app.js         drop/paste/browse, scanning, hidden-items list, download/copy
tests/            unit tests for the detection rules
```

## License

[MIT](LICENSE) © 2026 Ahmad Umer
