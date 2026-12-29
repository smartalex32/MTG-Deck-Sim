import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildId, parseManifest, verifyPart } from "../../src/forge/web/assets.ts";

const commit = readFileSync(new URL("commit", import.meta.url), "utf8").trim();
const root = `https://github.com/smartalex32/MTG-Deck-Sim/releases/download/forge-web-${commit}`;
async function download(name) {
  const response = await fetch(`${root}/${name}`);
  if (!response.ok) throw new Error(`Could not fetch ${name} (HTTP ${response.status}). Check for the DeckLab release forge-web-${commit}.`);
  return Buffer.from(await response.arrayBuffer());
}

const checksum = (await download("forge-web.tar.sha256")).toString().split(/\s/)[0];
const archive = await download("forge-web.tar");
if (createHash("sha256").update(archive).digest("hex") !== checksum) throw new Error("Forge archive checksum mismatch.");
const temp = mkdtempSync(".forge-install-");
try {
  const path = join(temp, "forge-web.tar");
  writeFileSync(path, archive);
  execFileSync("tar", ["-xf", path, "-C", temp]);
  rmSync(path);
  const manifest = parseManifest(JSON.parse(readFileSync(join(temp, "manifest.json"), "utf8")));
  if (manifest.upstream !== commit || manifest.version.includes("local")) throw new Error("Wrong browser Forge build.");
  for (const part of manifest.parts) {
    const data = readFileSync(join(temp, buildId(manifest), part.file));
    await verifyPart(part, Uint8Array.from(data).buffer);
  }
  rmSync("public/forge-web", { recursive: true, force: true });
  renameSync(temp, "public/forge-web");
  console.log(`Installed Manabrew Forge ${manifest.version} at ${commit}.`);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
