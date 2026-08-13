# LocalLens

Local, offline AI-image detection for Chrome. No server, uploads, API, telemetry, or hash lookup.

[![Play the LocalLens showcase](docs/media/benchmark-gallery.png)](docs/media/showcase.mp4)

[Watch showcase (MP4, 21s)](docs/media/showcase.mp4)

[Live gallery](https://takhir-iota.github.io/locallens-ai-detector/) · [Release](https://github.com/takhir-iota/locallens-ai-detector/releases/latest)

## Features

- Scans normal, lazy-loaded, and infinite-scroll images.
- Shows an AI score on every analyzed image.
- Blurs images at the selected threshold.
- Updates immediately when settings change.
- Uses image pixels only.

## Install the release

1. Download `locallens-chrome-v1.0.0.zip` from the latest GitHub release.
2. Extract the archive.
3. Open `chrome://extensions` in Chrome 121 or newer.
4. Enable **Developer mode**.
5. Choose **Load unpacked** and select the extracted folder.
6. Open any image-heavy page. LocalLens begins scoring visible and near-viewport images automatically.

The archive includes all weights.

## Use it

The popup has:

- an on/off switch; and
- an AI-confidence slider (65% by default).

The 65% default maps to the model's published decision cutoff. A score is not proof of authorship.

## Benchmark showcase

Open [benchmark.html](benchmark.html) through a static web server for the infinite-scroll mixed gallery used in the demo:

```bash
npx serve . -l 4173
# then open http://127.0.0.1:4173/benchmark.html
```

Labels stay in [`benchmark/ground-truth.json`](benchmark/ground-truth.json), which the page never loads. The gallery is a demo. See [model evidence](docs/MODEL.md).

Public evidence: 92.5% balanced accuracy implied by author-reported class recalls; 83.33% on an independent 31-image source check; 76.73% across the broader 43-image check. Private results are not guaranteed.

## Build from source

Node 20+ builds the extension. Python exports the model once. Neither is needed at runtime.

```bash
npm ci
python3 -m venv .venv
.venv/bin/pip install -r tools/model-requirements.txt
.venv/bin/python tools/export_vit_model.py
npm run check
npm run build
npm run test:e2e
npm run package
```

The exporter verifies pinned hashes and ONNX parity. The final ZIP is written to `release/`.

`npm run build:lean` omits the model and cannot perform inference.

## Architecture

```mermaid
flowchart LR
  P["Ordinary web page"] -->|"new and visible img elements"| C["MV3 content script"]
  C -->|"image URL only"| B["Extension service worker"]
  B -->|"deduplicated job"| O["Bundled offscreen document"]
  O -->|"fetch under declared host permission"| I["Pixels in browser memory"]
  I --> M["Bundled ViT-B/16 ONNX"]
  M -->|"WebGPU; Wasm fallback"| S["Normalized AI confidence score"]
  S --> C
  C --> V["Badge + reversible blur"]
  U["Popup: on/off + threshold"] -->|"chrome.storage.local"| C
```

See [privacy](PRIVACY.md), [security](SECURITY.md), and [bounty compliance](docs/COMPLIANCE.md).

## Tests

```bash
npm run check       # strict TypeScript + unit tests
npm run test:e2e    # real Chromium extension, popup controls, gallery, offline replay
```

E2E output is written to `output/playwright/`.

## License

LocalLens is [MIT licensed](LICENSE). Third-party terms are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
