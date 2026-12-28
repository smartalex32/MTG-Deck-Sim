import { useEffect, useState } from "react";
import { nameKey } from "../../../cards/names.ts";
import { autocomplete } from "../../../cards/scryfall.ts";

/** Best match first: exact, then names starting with the text as whole words, then other names starting with it. */
export function rankNames(names: readonly string[], query: string): string[] {
  const key = nameKey(query);
  const rank = (name: string) => {
    const other = nameKey(name);
    return other === key || other.startsWith(`${key} // `) ? 0 : other.startsWith(`${key} `) ? 1 : other.startsWith(key) ? 2 : 3;
  };
  // "Sol Ring // Sol Ring" is a reversible printing of a card that is listed anyway.
  return names.filter((name) => { const [front, back] = name.split(" // "); return front !== back; }).sort((a, b) => rank(a) - rank(b));
}

interface Completions { readonly names: readonly string[]; readonly error: string | null; /** False while `names` still belong to earlier text. */ readonly current: boolean }

/** Card names completing what is typed. Keeps the last list while the next one loads. */
export function useCardNames(query: string): Completions {
  const [state, setState] = useState({ names: [] as readonly string[], error: null as string | null, text: "" });
  const text = query.trim();
  useEffect(() => {
    if (text.length < 2) { setState({ names: [], error: null, text }); return; }
    const abort = new AbortController();
    const timer = setTimeout(() => {
      autocomplete(text, abort.signal).then(
        (names) => setState({ names: rankNames(names, text).slice(0, 8), error: null, text }),
        (error: Error) => { if (!abort.signal.aborted) setState({ names: [], error: error.message, text }); },
      );
    }, 110);
    return () => { clearTimeout(timer); abort.abort(); };
  }, [text]);
  return { ...state, current: state.text === text };
}
