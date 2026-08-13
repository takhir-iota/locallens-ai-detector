import { build } from "esbuild";
import { Resvg } from "@resvg/resvg-js";
import { access, copyFile, cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const dist = path.join(root, "dist");
const modelSource = path.join(root, ".model", "detector.onnx");
const withoutModel = process.env.BUILD_WITHOUT_MODEL === "1";

await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });
await cp(path.join(root, "static"), dist, { recursive: true });
await copyFile(path.join(root, "THIRD_PARTY_NOTICES.md"), path.join(dist, "THIRD_PARTY_NOTICES.md"));
await copyFile(path.join(root, "LICENSE"), path.join(dist, "LICENSE"));

async function packageInfo(name) {
  const directory = path.join(root, "node_modules", ...name.split("/"));
  const manifest = JSON.parse(await readFile(path.join(directory, "package.json"), "utf8"));
  const files = await readdir(directory);
  const licenseFile = files.find((file) => /^(license|licence|copying)(\..*)?$/i.test(file));
  const author = typeof manifest.author === "string" ? manifest.author : manifest.author?.name;
  let licenseText = licenseFile ? await readFile(path.join(directory, licenseFile), "utf8") : "License text is provided by the parent package notice.";
  if (!licenseFile && manifest.license === "ISC") {
    licenseText = `Copyright (c) ${author ?? manifest.name}\n\nPermission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted, provided that the above copyright notice and this permission notice appear in all copies.\n\nTHE SOFTWARE IS PROVIDED \"AS IS\" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.`;
  }
  return {
    directory,
    name: manifest.name,
    version: manifest.version,
    license: manifest.license ?? "See package",
    licenseText,
    dependencies: Object.keys(manifest.dependencies ?? {}),
  };
}

async function writeRuntimeLicenses() {
  const queue = Object.keys(JSON.parse(await readFile(path.join(root, "package.json"), "utf8")).dependencies ?? {});
  const seen = new Set();
  const entries = [];
  while (queue.length) {
    const name = queue.shift();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    const info = await packageInfo(name);
    entries.push(info);
    queue.push(...info.dependencies);
  }
  entries.sort((a, b) => a.name.localeCompare(b.name));
  const notice = entries.map((item) => [
    `${item.name}@${item.version}`,
    `Declared license: ${typeof item.license === "string" ? item.license : JSON.stringify(item.license)}`,
    item.licenseText.trim(),
  ].join("\n\n")).join(`\n\n${"=".repeat(72)}\n\n`);
  await writeFile(path.join(dist, "RUNTIME_LICENSES.txt"), `${notice}\n`);
}

await writeRuntimeLicenses();

await build({
  entryPoints: {
    background: "src/background.ts",
    content: "src/content.ts",
    offscreen: "src/offscreen.ts",
    popup: "src/popup.ts",
  },
  outdir: "dist",
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "chrome121",
  sourcemap: false,
  minify: true,
  legalComments: "none",
  define: { "process.env.NODE_ENV": '"production"' },
});

const ortDist = path.join(root, "node_modules", "onnxruntime-web", "dist");
const ortTarget = path.join(dist, "ort");
await mkdir(ortTarget, { recursive: true });
for (const file of await readdir(ortDist)) {
  if (/^ort-wasm-simd-threaded(?:\.(?:jsep|asyncify))?\.(wasm|mjs)$/.test(file)) await copyFile(path.join(ortDist, file), path.join(ortTarget, file));
}

const iconSvg = await readFile(path.join(root, "assets", "icon.svg"));
const iconDir = path.join(dist, "icons");
await mkdir(iconDir, { recursive: true });
for (const size of [16, 32, 48, 128]) {
  const png = new Resvg(iconSvg, { fitTo: { mode: "width", value: size } }).render().asPng();
  await writeFile(path.join(iconDir, `icon-${size}.png`), png);
}

if (!withoutModel) {
  try {
    await access(modelSource);
  } catch {
    throw new Error("Missing .model/detector.onnx. Run the documented model export/fetch step first, or use npm run build:lean for UI-only development.");
  }
  const modelDir = path.join(dist, "model");
  await mkdir(modelDir, { recursive: true });
  await copyFile(modelSource, path.join(modelDir, "detector.onnx"));
}

console.log(`Built LocalLens in ${path.relative(root, dist)}${withoutModel ? " (without model)" : ""}.`);
