// The CI path only accepts the stamped output of Manabrew's package build.
// Unstamped local inputs are useful for development, never for a release.
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const upstream = readFileSync(new URL("commit", import.meta.url), "utf8").trim();
const release = process.argv[2] === "--release";
const source = release ? "manabrew/target/npm/forge-wasm" : ".tools/forge-web";
const target = "public/forge-web";
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const read = (name) => readFileSync(join(source, name));
const { version: packageVersion } = JSON.parse(read("package.json"));
if (release && !read("stamp.js").includes(`export const BUILD_COMMIT = "${upstream}";`)) throw new Error("Wrong Manabrew build.");
const wasm = read("forgeharness.js.wasm");
const version = release ? packageVersion : `${packageVersion}-local.${sha256(wasm).slice(0, 12)}`;
const directory = join(target, `${version}-${upstream}`);
rmSync(target, { recursive: true, force: true });
mkdirSync(directory, { recursive: true });
for (const file of ["engine.js", "seat.js", "forge-engine.worker.js", "forgeharness.js"]) {
  copyFileSync(join(source, file), join(directory, file));
}
const buffer = gzipSync(wasm, { level: 9 });
const limit = 20 * 1024 * 1024;
const parts = [];
for (let start = 0; start < buffer.length; start += limit) {
  const part = buffer.subarray(start, start + limit);
  const file = `wasm-${parts.length}.part`;
  writeFileSync(join(directory, file), part);
  parts.push({ file, size: part.length, sha256: sha256(part) });
}
const sourceUrl = `https://github.com/witchesofthehill/manabrew/tree/${upstream}`;
const manifest = { version, upstream, sourceUrl, parts };
copyFileSync(join(source, "LICENSE"), join(target, "AGPL-3.0.txt"));
copyFileSync(new URL("GPL-3.0.txt", import.meta.url), join(target, "GPL-3.0.txt"));
writeFileSync(join(target, "NOTICE.txt"), `Manabrew @manabrew/forge-wasm ${version} — Manabrew contributors (AGPL-3.0-or-later)
Forge — Forge contributors (GPL-3.0). See the pinned forge submodule.
Corresponding source and build scripts: ${sourceUrl}
Clone recursively and follow .github/workflows/publish-forge-wasm.yml.
DeckLab splits the compressed module for delivery. See scripts/forge-web in
https://github.com/smartalex32/MTG-Deck-Sim
${release ? "" : "Local test build only. The reference commit identifies the JS interface, not the test binary."}
`);
writeFileSync(join(target, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log(`Packaged ${version} in ${parts.length} parts (${buffer.length} bytes).`);
