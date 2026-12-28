// A table with other people at it is never closed without asking.
import { useState } from "react";
import { getRoom, hostingOthers } from "../../app/room.ts";
import { Button, Dialog } from "../../ui/index.tsx";

/** Render `node`. `ask` runs `go` right away unless friends would lose their table. */
export function useLeaveFirst() {
  const [question, setQuestion] = useState<{ go: () => void; stay?: () => void } | null>(null);
  const ask = (go: () => void, stay?: () => void) => (hostingOthers() ? setQuestion({ go, stay }) : go());
  const stay = () => { setQuestion(null); question?.stay?.(); };
  const node = question && (
    <Dialog title="Close the table you are hosting?" width={420} onClose={stay} footer={<><Button onClick={stay}>Keep it open</Button><Button variant="danger" onClick={() => { setQuestion(null); question.go(); }}>Close table</Button></>}>
      <p className="muted">Everyone at it is sent away. {getRoom()?.getSnapshot().unsaved ? "This browser could not save the game, so it can't be resumed." : "You can resume it from Saved games."}</p>
    </Dialog>
  );
  return { ask, node };
}
