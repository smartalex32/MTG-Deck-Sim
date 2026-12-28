/** Comparable form of a card name: ignores case, accents, spacing and curly quotes. */
export function nameKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[’‘`´]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/æ/gi, "ae")
    .replace(/\s*\/+\s*/g, " // ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) next.push(Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)));
    row = next;
  }
  return row[b.length]!;
}

/** Whether `typed` is plausibly a slip or a shortened form of `name`: a few letters off, or made of pieces of its words in order. */
export function isCloseName(typed: string, name: string): boolean {
  const [a, b] = [typed, name].map((value) => nameKey(value).replace(/[^\p{L}\p{N} ]/gu, ""));
  if (!a) return false;
  if (editDistance(a, b!) <= Math.max(1, Math.floor(a.length / 4))) return true;
  const target = b!.split(" ");
  let from = 0;
  return a.split(" ").every((word) => (from = target.findIndex((other, i) => i >= from && other.startsWith(word)) + 1) > 0);
}

/** "Sol Ring // Sol Ring" (reversible prints) is just "Sol Ring". */
export function collapseName(name: string): string {
  return [...new Set(name.split(" // "))].join(" // ");
}
