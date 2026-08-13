# Security policy

## Supported version

Security fixes are applied to the latest release.

## Reporting

Please open a GitHub security advisory rather than a public issue for a vulnerability that could expose browsing data or execute code outside the extension's documented behavior.

## Design boundaries

- Manifest V3 with a service worker; no persistent background page.
- No remote code, dynamically downloaded code, cloud inference, telemetry, or localhost dependency. ONNX Runtime loads only bundled modules.
- Extension page CSP permits only bundled scripts plus WebAssembly required by ONNX Runtime Web.
- Image responses are limited to 24 MB and must have an `image/*` content type before decoding.
- Model inputs are resized to a fixed 224×224 tensor.
- Stored settings are type-checked and numerically clamped before use.
- The model and toolchain are pinned and their licenses/hashes are recorded.

AI-image detection is probabilistic. A LocalLens score is a screening signal, not provenance proof.
