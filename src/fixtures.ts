import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import type { DeckPin, FixtureMetadata } from "./types.ts";

interface FixtureManifest {
  readonly schemaVersion: 1;
  readonly fixtures: readonly FixtureMetadata[];
}

/** Hashes an input deck and attaches immutable fixture provenance when a sibling manifest declares it. */
export async function describeDeck(deckPath: string): Promise<DeckPin> {
  const path = resolve(deckPath);
  const contents = await readFile(path);
  const manifest = await readManifest(join(dirname(path), "manifest.json"));
  const fixture = manifest?.fixtures.find((entry) => entry.fileName === basename(path)) ?? null;
  return {
    path,
    sha256: createHash("sha256").update(contents).digest("hex"),
    fixture,
  };
}

async function readManifest(path: string): Promise<FixtureManifest | null> {
  try {
    const parsed = JSON.parse(await readFile(path, "utf8")) as Partial<FixtureManifest>;
    if (parsed.schemaVersion !== 1 || !Array.isArray(parsed.fixtures)) throw new Error("invalid fixture manifest");
    return parsed as FixtureManifest;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw new Error(`Unable to read fixture manifest at ${path}: ${(error as Error).message}`);
  }
}
