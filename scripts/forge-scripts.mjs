// Forge 2.0.14 CardRules face and variant records (Card-Forge, GPL-3.0).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export function* scriptFiles(root) {
  for (const f of readdirSync(root, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    const path = join(root, f.name);
    if (f.isDirectory()) yield* scriptFiles(path);
    else if (f.isFile() && f.name.endsWith(".txt")) yield path;
  }
}
const key = (s) =>
  s
    .normalize("NFKC")
    .replace(/[’‘]/g, "'")
    .replace(/\s*\/\/\s*/g, " // ")
    .trim()
    .toLowerCase();
export function scriptIndex(root) {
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
  return (name) =>
    primary.get(key(name)) ?? primary.get(aliases.get(key(name)));
}
