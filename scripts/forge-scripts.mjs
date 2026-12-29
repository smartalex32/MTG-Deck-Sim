// Forge 2.0.14 CardRules face and variant records (Card-Forge, GPL-3.0).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { scriptKey as key } from "../src/sim/pack.ts";

export function* scriptFiles(root) {
  for (const f of readdirSync(root, { withFileTypes: true }).sort((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
  )) {
    const path = join(root, f.name);
    if (f.isDirectory()) yield* scriptFiles(path);
    else if (f.isFile() && f.name.endsWith(".txt")) yield path;
  }
}
export function scriptEntries(root) {
  const primary = new Map(),
    aliases = new Map();
  for (const file of scriptFiles(root)) {
    const text = readFileSync(file, "utf8");
    const names = [...text.matchAll(/^Name:(.+)$/gm)].map((m) => m[1].trim());
    if (!names.length) continue;
    const name = key(names[0]);
    if (!primary.has(name)) primary.set(name, text);
    const variants = [
      ...text.matchAll(/^(?:Variant:[^:\r\n]+:)?FlavorName:(.+)$/gm),
    ].map((m) => m[1]);
    for (const alias of [...variants, ...names.slice(1), names.join(" // ")]) {
      const k = key(alias);
      // A shared back face is ambiguous. Never guess its front.
      aliases.set(k, aliases.has(k) && aliases.get(k) !== name ? null : name);
    }
  }
  for (const [alias, name] of aliases)
    if (name && !primary.has(alias)) primary.set(alias, primary.get(name));
  return primary;
}
export function scriptIndex(root) {
  const entries = scriptEntries(root);
  return (name) => entries.get(key(name));
}

// Share the benchmark's Commander front-face approximation with the static pack.
export function commanderFront(res) {
  const read = (file) => readFileSync(file, "utf8");
  const banned = new Set(
    read(join(res, "formats/Casual/Commander.txt"))
      .match(/^Banned:(.*)$/m)[1]
      .split(/;\s*/),
  );
  const paper = new Set(),
    other = new Set();
  for (const file of readdirSync(join(res, "editions")).sort()) {
    if (!file.endsWith(".txt")) continue;
    const text = read(join(res, "editions", file));
    const set =
      /^Type=(Funny|Online)\s*$/im.test(text) ||
      /^(Alchemy|Unfinity|Unhinged|Unglued|Unstable|Unsanctioned)/i.test(file)
        ? other
        : paper;
    for (const [, name] of text.matchAll(/^(?:\S+ )?[CULRMSTB] ([^@\r\n]+)/gm))
      set.add(name.trim().split(" // ")[0]);
  }
  for (const name of other) if (!paper.has(name)) banned.add(name);
  return (text) => {
    const name = text.match(/^Name:(.+)$/m)?.[1].trim();
    const types = text.match(/^Types:(.+)$/m)?.[1] ?? "";
    if (
      !name ||
      name.startsWith("A-") ||
      banned.has(name) ||
      !/\b(Land|Creature|Artifact|Enchantment|Planeswalker|Instant|Sorcery|Battle)\b/.test(
        types,
      ) ||
      /\b(Conspiracy|Plane|Scheme|Vanguard|Phenomenon|Attraction|Contraption)\b/.test(
        types,
      )
    )
      return;
    return name;
  };
}
