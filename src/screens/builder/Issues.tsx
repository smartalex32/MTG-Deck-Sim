import { TriangleAlert } from "lucide-react";
import { cardStore } from "../../cards/store.ts";
import { copyLimit, type DeckIssue } from "../../deck/formats.ts";
import { moveBoard } from "../../deck/model.ts";
import type { Deck } from "../../deck/types.ts";
import { plural } from "../../format.ts";
import { Button } from "../../ui/index.tsx";
import { removeEntries, trimCopies } from "./edits.ts";
import { PopoverButton } from "./Popover.tsx";
import type { Edit } from "./useDeckEditor.ts";

const SHOWN = 8;

/** What the format objects to, with a way to fix each card on the spot. */
export function Issues({ deck, issues, edit, onShow }: { deck: Deck; issues: readonly DeckIssue[]; edit: Edit; onShow: (issue: DeckIssue) => void }) {
  if (!issues.length) return null;
  return (
    <PopoverButton className="db-warn" label={<><TriangleAlert />{plural(issues.length, "issue")}</>}>
      <ul className="db-issues">{issues.map((issue) => {
        const extras = issue.code === "copies" || issue.code === "restricted";
        const fixable = extras || /^(banned|not-legal|color-identity)$/.test(issue.code);
        const entries = fixable ? deck.entries.filter((entry) => issue.entryIds.includes(entry.id)) : [];
        const names = [...new Set(entries.map((entry) => entry.name))];
        return (
          <li key={issue.code}>
            <div className="db-issue"><p>{fixable ? issue.message.split(":")[0] : issue.message}</p>{issue.entryIds.length > 0 && <Button variant="ghost" data-close onClick={() => onShow(issue)}>Show</Button>}</div>
            {names.slice(0, SHOWN).map((name) => {
              const own = entries.filter((entry) => entry.name === name);
              const ids = own.map((entry) => entry.id);
              const card = cardStore.lookup(own[0]);
              const limit = issue.code === "restricted" || !card ? 1 : copyLimit(card, deck.format);
              return (
                <div key={name} className="db-issue-card"><span className="truncate">{name}</span>
                  {extras ? <Button onClick={() => edit((current) => trimCopies(current, ids, limit), `Kept ${limit} ${name}`)}>Keep {limit}</Button> : <>
                    <Button aria-label={`Move ${name} to the maybeboard`} onClick={() => edit((current) => moveBoard(current, ids, "maybe"), `Moved ${name} to the maybeboard`)}>Maybeboard</Button>
                    <Button aria-label={`Remove ${name}`} onClick={() => edit((current) => removeEntries(current, ids), `Removed ${name}`)}>Remove</Button></>}
                </div>
              );
            })}
            {names.length > SHOWN && <p className="small muted">And {names.length - SHOWN} more</p>}
          </li>
        );
      })}</ul>
    </PopoverButton>
  );
}
