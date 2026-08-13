#!/usr/bin/env python3
"""Export the pinned MIT ViT detector used by LocalLens."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

import numpy as np
import onnx
import onnxruntime as ort
import torch
from huggingface_hub import hf_hub_download
from transformers import AutoImageProcessor, AutoModelForImageClassification

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / ".model" / "detector.onnx"
REPORT = ROOT / ".model" / "model-metadata.json"
MODEL = "delpot/steganograph-ia-detector"
REVISION = "b395557b96de82e5aaf97206054af416d657655a"
SOURCE_SHA256 = "2f27de34eb5eebc250920e4ecbc471a7b8913d07c20b53f5d63fc0e41104a812"


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(8 * 1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def main() -> None:
    source = Path(hf_hub_download(MODEL, "model.safetensors", revision=REVISION))
    if sha256(source) != SOURCE_SHA256:
        raise RuntimeError("Pinned source weight hash mismatch.")
    model = AutoModelForImageClassification.from_pretrained(MODEL, revision=REVISION).eval()
    processor = AutoImageProcessor.from_pretrained(MODEL, revision=REVISION, use_fast=False)
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    temporary = OUTPUT.with_suffix(".tmp.onnx")
    sample = torch.zeros((1, 3, 224, 224), dtype=torch.float32)
    with torch.inference_mode():
        torch.onnx.export(
            model,
            (sample,),
            str(temporary),
            input_names=["pixel_values"],
            output_names=["logits"],
            opset_version=17,
            do_constant_folding=True,
            dynamo=False,
        )
    graph = onnx.load(str(temporary))
    onnx.checker.check_model(graph, full_check=True)
    session = ort.InferenceSession(str(temporary), providers=["CPUExecutionProvider"])
    with torch.inference_mode():
        expected = model(sample).logits.numpy()
    actual = session.run(None, {"pixel_values": sample.numpy()})[0]
    error = float(np.max(np.abs(expected - actual)))
    if error > 1e-4:
        raise RuntimeError(f"ONNX parity failed: {error}")
    temporary.replace(OUTPUT)
    REPORT.write_text(json.dumps({
        "model": MODEL,
        "revision": REVISION,
        "license": "MIT",
        "source_sha256": SOURCE_SHA256,
        "artifact_bytes": OUTPUT.stat().st_size,
        "artifact_sha256": sha256(OUTPUT),
        "input": {"name": "pixel_values", "shape": [1, 3, 224, 224], "mean": processor.image_mean, "std": processor.image_std},
        "output": {"name": "logits", "labels": {"0": "real", "1": "ai_generated"}},
        "maximum_absolute_logit_error": error,
    }, indent=2) + "\n")
    print(REPORT.read_text())


if __name__ == "__main__":
    main()
