# POIDH bounty 323 compliance matrix

Snapshot target: “local AI challenge: AI image detector for Chrome,” Arbitrum bounty 323 / on-chain bounty 143.

| Requirement | Implementation / evidence |
|---|---|
| Google Chrome extension | Manifest V3 extension in `static/manifest.json`, tested in a clean Chromium persistent profile. |
| Fully local inference | Bundled ONNX model and ONNX Runtime Web; WebGPU primary, Wasm fallback; no inference endpoint or local server. |
| Offline after setup | The release ZIP embeds all model and runtime assets. E2E repeats analysis with the browser context forced offline. |
| Automatically analyze ordinary webpages | Content script observes initial images, lazy-loaded images, `src`/`srcset` changes, and infinite-scroll additions. |
| Confidence for every analyzed image | Every successful model result renders an `AI NN%` badge; failed/non-image/tiny resources are explicitly skipped rather than classified. |
| 65% threshold | Default is 65%; monotonic score normalization maps it to raw `p(AI)=0.5`. See `docs/MODEL.md`. |
| At least 75% balanced accuracy | Author test: about 92.5% from reported class recalls. Independent source-separated check: 83.33%. Broader 43-image check: 76.73%. Private evaluation is not guaranteed. |
| Clean Chrome profile | E2E creates a new temporary user-data directory and loads only the unpacked extension. |
| No cloud/API/server inference | No application endpoint exists. The only image request is the browser retrieving the page's image for local pixel inference. |
| No Python/Node/local-server runtime | Installed extension contains JavaScript, Wasm, ONNX, HTML, and CSS only. Node/Python are build-time tools; the offline E2E test disables network after setup. |
| No additional weight/assets | All runtime assets, including weights, are embedded in the release ZIP. |
| No hashes/lookups/circumvention | Classification uses a normalized 224×224 pixel tensor only. URL-keyed cache avoids duplicate local inference; it contains model results calculated during that browsing session, not a benchmark database. |
| Reproducible | Lockfile, pinned model revision and SHA, deterministic exporter, parity report, exact build/install/test commands. |
| MIT open source | Root `LICENSE`; compatible model/runtime terms in `THIRD_PARTY_NOTICES.md`. |
| Complete submission | Public GitHub repository, release ZIP, live benchmark page, E2E report/screenshots/MP4, and POIDH claim media/description. Wallet signature remains the owner's action. |

## Deliberate non-claims

- A detector score is not definitive image provenance.
- The twelve-image infinite gallery is a showcase, not a statistically meaningful benchmark.
- Public upstream metrics support qualification, but only the bounty issuer can measure the private evaluation set and exercise the subjective discretion stated in the bounty.
