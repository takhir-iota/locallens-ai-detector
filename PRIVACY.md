# Privacy

LocalLens performs all detection inside the installed Chrome extension.

- Images are fetched only so the bundled local model can inspect their pixels.
- Image bytes, URLs, scores, and browsing history are never sent to us or to a third-party inference service.
- There is no telemetry, analytics, account, cloud endpoint, localhost service, or remote code.
- Settings (`enabled`, confidence threshold, blur strength, minimum image size, and badge visibility) are stored in `chrome.storage.local` on the user's device.
- Detection results are held in a bounded in-memory cache and disappear when the extension service worker is discarded or Chrome exits.

The broad `http://*/*` and `https://*/*` host permissions are required because ordinary pages often display cross-origin images. They allow the extension context to fetch those same images for on-device inference. LocalLens does not use the permission for navigation monitoring or data collection.

Network access can be disabled after the extension is installed; the model, inference engine, and interface remain functional.
