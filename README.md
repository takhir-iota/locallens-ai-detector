# LocalLens

Local, offline AI-image detection for Chrome. Native Manifest V3; WebGPU with Wasm fallback.

[▶ Watch showcase](https://pub-ca312a38ba9f462f9bcdda4d06e6956c.r2.dev/showcase.mp4)

[Download](https://github.com/takhir-iota/locallens-ai-detector/releases/latest) · [Live gallery](https://takhir-iota.github.io/locallens-ai-detector/)

## Features

- Automatically scans normal, lazy-loaded, and infinite-scroll images.
- Shows an AI score and blurs at the selected threshold; default 65%.
- Runs entirely in Chrome. No server, upload, API, telemetry, or hash lookup.
- Bundles the model and works offline after installation.

## Install

1. Download and extract `locallens-chrome-v1.0.0.zip` from the [release](https://github.com/takhir-iota/locallens-ai-detector/releases/latest).
2. Open `chrome://extensions` and enable **Developer mode**.
3. Select **Load unpacked** and choose the extracted folder.

## Build

Requires Node 20+ and Python 3.12.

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

The exporter pins source weights by SHA-256 and checks PyTorch/ONNX parity. Python and Node are build-time only.

## Model and evidence

Model: [`delpot/steganograph-ia-detector`](https://huggingface.co/delpot/steganograph-ia-detector), MIT-declared ViT-B/16, revision `b395557b96de82e5aaf97206054af416d657655a`.

At the 65% UI threshold: 83.33% balanced accuracy on an independent 31-image source check and 76.73% across the broader 43-image check. Private results are not guaranteed. [Details](docs/MODEL.md)

## License

[MIT](LICENSE) · [Privacy](PRIVACY.md) · [Compliance](docs/COMPLIANCE.md) · [Third-party notices](THIRD_PARTY_NOTICES.md)
