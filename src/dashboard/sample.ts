export const sampleMatchups = [
  { name: "Dimir Midrange", archetype: "Midrange", games: 125, wins: 57, note: "Pressure fades after early removal." },
  { name: "Mono-Red Aggro", archetype: "Aggro", games: 125, wins: 73, note: "Early lifegain helps stabilize the board." },
  { name: "Azorius Control", archetype: "Control", games: 125, wins: 64, note: "The deck can rebuild after turn five." },
  { name: "Gruul Prowess", archetype: "Aggro", games: 125, wins: 65, note: "Early blockers buy time for landfall triggers." },
] as const;

export const sampleResults = sampleMatchups.reduce(
  (total, matchup) => ({ games: total.games + matchup.games, wins: total.wins + matchup.wins }),
  { games: 0, wins: 0 },
);

export function readFixtureDeck(contents: string) {
  const main: { quantity: number; name: string }[] = [];
  const sideboard: typeof main = [];
  let section: typeof main | undefined;
  for (const line of contents.split(/\r?\n/)) {
    const value = line.trim();
    if (value.startsWith("[")) {
      section = value === "[Main]" ? main : value === "[Sideboard]" ? sideboard : undefined;
      continue;
    }
    const entry = /^(\d+)\s+(.+)$/.exec(value);
    if (section && entry) section.push({ quantity: Number(entry[1]), name: entry[2] });
  }
  return { main, sideboard };
}
