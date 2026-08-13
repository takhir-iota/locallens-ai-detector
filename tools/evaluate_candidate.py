#!/usr/bin/env python3
"""Evaluate a pinned candidate detector on independent local/URL samples."""

from __future__ import annotations

import json
import sys
import urllib.request
from io import BytesIO
from pathlib import Path

import torch
from PIL import Image
from transformers import AutoImageProcessor, AutoModelForImageClassification

ROOT = Path(__file__).resolve().parents[1]
MODEL = "delpot/steganograph-ia-detector"
REVISION = "b395557b96de82e5aaf97206054af416d657655a"


def open_image(source: str) -> Image.Image:
    if source.startswith("http"):
        request = urllib.request.Request(source, headers={"User-Agent": "LocalLens-evaluation/1.0"})
        with urllib.request.urlopen(request, timeout=45) as response:
            return Image.open(BytesIO(response.read())).convert("RGB")
    return Image.open(ROOT / source).convert("RGB")


def main() -> int:
    processor = AutoImageProcessor.from_pretrained(MODEL, revision=REVISION)
    model = AutoModelForImageClassification.from_pretrained(MODEL, revision=REVISION).eval()
    ground_truth = json.loads((ROOT / "benchmark" / "ground-truth.json").read_text())
    samples = [
        {"id": row["file"], "label": row["label"], "source": f"benchmark/assets/{row['file']}"}
        for row in ground_truth["samples"]
    ]
    external_path = ROOT / "output" / "external-gallery" / "manifest.json"
    if external_path.exists():
        external = json.loads(external_path.read_text())
        samples.extend({"id": row["id"], "label": row["label"], "source": row["url"]} for row in external["samples"])

    rows = []
    for index in range(0, len(samples), 8):
        requested = samples[index:index + 8]
        batch = []
        images = []
        for row in requested:
            try:
                images.append(open_image(row["source"]))
                batch.append(row)
            except Exception as error:
                print(f"skip {row['id']}: {error}", file=sys.stderr)
        if not batch:
            continue
        inputs = processor(images=images, return_tensors="pt")
        with torch.inference_mode():
            probabilities = torch.softmax(model(**inputs).logits, dim=-1)[:, 1].tolist()
        rows.extend({**row, "ai_probability": probability, "prediction": "ai" if probability >= 0.5 else "real"} for row, probability in zip(batch, probabilities))

    def metrics(selected: list[dict]) -> dict:
        real = [row for row in selected if row["label"] == "real"]
        ai = [row for row in selected if row["label"] == "ai"]
        tnr = sum(row["prediction"] == "real" for row in real) / len(real)
        tpr = sum(row["prediction"] == "ai" for row in ai) / len(ai)
        return {"count": len(selected), "real_recall": tnr, "ai_recall": tpr, "balanced_accuracy": (tnr + tpr) / 2}

    report = {
        "model": MODEL,
        "revision": REVISION,
        "threshold": 0.5,
        "showcase": metrics([row for row in rows if row["id"].startswith("frame-")]),
        "external": metrics([row for row in rows if not row["id"].startswith("frame-")]) if any(not row["id"].startswith("frame-") for row in rows) else None,
        "combined": metrics(rows),
        "results": rows,
    }
    output = ROOT / "output" / "candidate-evaluation.json"
    output.write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps({key: report[key] for key in ["model", "revision", "showcase", "external", "combined"]}, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
