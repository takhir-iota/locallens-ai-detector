import archiver from "archiver";
import { createWriteStream } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";

const releaseDir = path.resolve("release");
await mkdir(releaseDir, { recursive: true });
const outputPath = path.join(releaseDir, "locallens-chrome-v1.0.0.zip");
const output = createWriteStream(outputPath);
const archive = archiver("zip", { zlib: { level: 9 } });

const completed = new Promise((resolve, reject) => {
  output.on("close", resolve);
  archive.on("error", reject);
});
archive.pipe(output);
archive.directory("dist", false);
await archive.finalize();
await completed;
console.log(`Created ${outputPath} (${archive.pointer()} bytes).`);
