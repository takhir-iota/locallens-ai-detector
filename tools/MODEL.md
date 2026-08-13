# Model export

The extension packages a browser-ready ONNX conversion of
[`delpot/steganograph-ia-detector`](https://huggingface.co/delpot/steganograph-ia-detector),
an MIT-declared ViT-B/16 detector. Source weights are pinned to revision
`b395557b96de82e5aaf97206054af416d657655a` and verified by SHA-256.

Python is used only to produce the static ONNX artifact. It is not installed,
started, or contacted by the extension at runtime.

```sh
python3.12 -m venv .venv-model
.venv-model/bin/pip install -r tools/model-requirements.txt
.venv-model/bin/python tools/export_vit_model.py
```

The float32 exporter checks the ONNX graph and numerical parity with PyTorch. Outputs:

- `.model/detector.onnx`
- `.model/model-metadata.json`

The packaged extension needs no Python runtime.
