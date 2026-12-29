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
