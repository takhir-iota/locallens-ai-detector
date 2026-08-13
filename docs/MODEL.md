# Model evidence

## Pinned detector

LocalLens uses [`delpot/steganograph-ia-detector`](https://huggingface.co/delpot/steganograph-ia-detector) at revision `b395557b96de82e5aaf97206054af416d657655a`:

- architecture: ViT-B/16;
- input: RGB, 224×224, mean/std `[0.5, 0.5, 0.5]`;
- output: real and AI logits;
- decision: softmax `p(AI) >= 0.5`;
- source weight SHA-256: `2f27de34eb5eebc250920e4ecbc471a7b8913d07c20b53f5d63fc0e41104a812`;
- ONNX SHA-256: `d81abb53583736e94e69d4c529df0c4cfabb25883c3c43b2072f396d74792254`.

The model author reports this balanced 15,000-image test result:

| Accuracy | Real recall | AI recall | Implied balanced accuracy |
|---:|---:|---:|---:|
| 92.3% | 99% | 86% | 92.5% |

Our source-separated confidence check used 16 user-supplied real photos and 15 Lummi AI images. At the unchanged `0.5` model cutoff it scored 100% real recall, 66.67% AI recall, and 83.33% balanced accuracy. Across those 31 images plus 12 separate showcase fixtures, balanced accuracy was 76.73%. See [`evaluation.json`](evaluation.json).

## 65% threshold calibration

The UI exposes a monotonic normalized score:

- raw `p(AI)=0` maps to 0%;
- the model cutoff `p(AI)=0.5` maps to 65%;
- raw `p(AI)=1` maps to 100%.

Linear interpolation is used on each side. The default 65% UI threshold therefore preserves the model cutoff. The display score is not an empirical probability.

## Limitations

- Detection is probabilistic and can produce false positives and false negatives.
- Novel generators, editing, recompression, and artwork may shift scores.
- The model scores a whole image; it does not localize edited regions.
- Public results do not guarantee the private bounty result.
