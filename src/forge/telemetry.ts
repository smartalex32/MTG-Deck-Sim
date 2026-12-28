export type TelemetryEventType = "TURN_STARTED" | "MULLIGAN" | "LAND_PLAYED" | "SPELL_CAST" | "ABILITY_ACTIVATED" | "COMBAT_DAMAGE" | "LIFE_CHANGED" | "CARD_TO_GRAVEYARD";

export interface TelemetryEvent {
  readonly turn: number | null;
  readonly actor: "primary" | "opponent" | null;
  readonly type: TelemetryEventType;
  readonly card: string | null;
  readonly details: Record<string, number | string>;
}

/** Normalizes stable Forge full-log lines. Raw output remains the source of truth for all other lines. */
export function normalizeForgeLog(output: string): readonly TelemetryEvent[] {
  let turn: number | null = null;
  const events: TelemetryEvent[] = [];
  for (const line of output.replace(/\r\n/g, "\n").split("\n")) {
    const turnMatch = /^Turn: Turn (\d+) \(Ai\(([12])\)-/.exec(line);
    if (turnMatch) { turn = Number(turnMatch[1]); events.push(event(turn, actor(turnMatch[2]), "TURN_STARTED", null, {})); continue; }
    const mulligan = /^Mulligan: Ai\(([12])\)-.*? has kept a hand of (\d+) cards$/.exec(line);
    if (mulligan) { events.push(event(turn, actor(mulligan[1]), "MULLIGAN", null, { handSize: Number(mulligan[2]) })); continue; }
    const land = /^Land: Ai\(([12])\)-.*? played (.+?) \(\d+\)$/.exec(line);
    if (land) { events.push(event(turn, actor(land[1]), "LAND_PLAYED", land[2], {})); continue; }
    const cast = /^Add To Stack: Ai\(([12])\)-.*? cast (.+?)(?: targeting \[.*)?$/.exec(line);
    if (cast) { events.push(event(turn, actor(cast[1]), "SPELL_CAST", cast[2], {})); continue; }
    const activated = /^Add To Stack: Ai\(([12])\)-.*? activated (.+?)(?: targeting \[.*)?$/.exec(line);
    if (activated) { events.push(event(turn, actor(activated[1]), "ABILITY_ACTIVATED", activated[2], {})); continue; }
    const life = /^Life: Life: Ai\(([12])\)-.*? (\d+) > (\d+)$/.exec(line);
    if (life) { events.push(event(turn, actor(life[1]), "LIFE_CHANGED", null, { from: Number(life[2]), to: Number(life[3]) })); continue; }
    const damage = /^Damage: (.+?) \(\d+\) deals (\d+) combat damage to Ai\(([12])\)-/.exec(line);
    if (damage) { events.push(event(turn, actor(damage[3]), "COMBAT_DAMAGE", damage[1], { amount: Number(damage[2]) })); continue; }
    const graveyard = /^Zone Change: (.+?) \(\d+\) was put into Graveyard from Battlefield\.$/.exec(line);
    if (graveyard) events.push(event(turn, null, "CARD_TO_GRAVEYARD", graveyard[1], {}));
  }
  return events;
}

function actor(value: string): "primary" | "opponent" { return value === "1" ? "primary" : "opponent"; }
function event(turn: number | null, actor: TelemetryEvent["actor"], type: TelemetryEventType, card: string | null, details: Record<string, number | string>): TelemetryEvent {
  return { turn, actor, type, card, details };
}
