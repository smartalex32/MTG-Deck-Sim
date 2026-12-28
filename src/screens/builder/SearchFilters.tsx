import type { ReactNode } from "react";
import { COLORS, type Rarity } from "../../cards/types.ts";
import { Button, Mana } from "../../ui/index.tsx";
import { CARD_TYPES, countFilters, ROLE_TAGS, type Filters } from "./search-query.ts";

const COLOR_NAMES = { W: "White", U: "Blue", B: "Black", R: "Red", G: "Green", C: "Colourless" } as const;
const RARITIES: readonly Rarity[] = ["common", "uncommon", "rare", "mythic"];

function Toggles<T extends string | number>({ label, values, chosen, onChange, show, name = String }: {
  label: string; values: readonly T[]; chosen: readonly T[]; onChange: (values: readonly T[]) => void; show: (value: T) => ReactNode; name?: (value: T) => string;
}) {
  return (
    <div className="db-filter" role="group" aria-label={label}><span className="field-label">{label}</span>
      <div className="db-toggles">{values.map((value) => (
        <button key={value} type="button" aria-pressed={chosen.includes(value)} aria-label={name(value)} title={name(value)} onClick={() => onChange(chosen.includes(value) ? chosen.filter((item) => item !== value) : [...chosen, value])}>{show(value)}</button>
      ))}</div>
    </div>
  );
}

export function SearchFilters({ filters, currency, total, onChange, onClear, onDone }: { filters: Filters; /** Null while searching. */ total: number | null; onDone: () => void; currency: "usd" | "eur"; onChange: (patch: Partial<Filters>) => void; onClear: () => void }) {
  const field = (key: "keyword" | "rules" | "set" | "maxPrice", label: string, placeholder: string) => (
    <label className="field"><span>{label}</span><input className="input" value={filters[key]} placeholder={placeholder} inputMode={key === "maxPrice" ? "decimal" : undefined} onChange={(event) => onChange({ [key]: event.target.value })} /></label>
  );
  return (
    <div className="db-filters">
      <Toggles label="Colours" values={[...COLORS, "C"] as const} chosen={filters.colors} onChange={(colors) => onChange({ colors })} show={(color) => <Mana cost={`{${color}}`} className="lg" />} name={(color) => COLOR_NAMES[color]} />
      <Toggles label="Mana value" values={[0, 1, 2, 3, 4, 5, 6, 7]} chosen={filters.manaValues} onChange={(manaValues) => onChange({ manaValues })} show={(value) => (value === 7 ? "7+" : value)} name={(value) => `Mana value ${value}${value === 7 ? " or more" : ""}`} />
      <Toggles label="Type" values={CARD_TYPES} chosen={filters.types} onChange={(types) => onChange({ types })} show={String} />
      <Toggles label="Rarity" values={RARITIES} chosen={filters.rarities} onChange={(rarities) => onChange({ rarities })} show={(rarity) => rarity[0].toUpperCase() + rarity.slice(1)} />
      <div className="db-filter-fields">
        <label className="field"><span>Role</span><select className="input" value={filters.role} onChange={(event) => onChange({ role: event.target.value })}><option value="">Any</option>{Object.keys(ROLE_TAGS).map((role) => <option key={role}>{role}</option>)}</select></label>
        {field("keyword", "Keyword", "Flying")}
        {field("rules", "Rules text", "draw a card")}
        {field("set", "Set", "Name or code")}
        {field("maxPrice", `Highest price, ${currency === "usd" ? "$" : "€"}`, "5")}
      </div>
      <div className="db-filter-foot">
        <Button variant="ghost" disabled={!countFilters(filters)} onClick={onClear}>Clear</Button>
        <Button onClick={onDone}>{total === null ? "Show cards" : `Show ${total.toLocaleString("en-US")} card${total === 1 ? "" : "s"}`}</Button>
      </div>
    </div>
  );
}
