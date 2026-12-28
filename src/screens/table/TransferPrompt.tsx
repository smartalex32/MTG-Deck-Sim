// Handing the table to another player: the question on their side, the wait on the organizer's.
import type { RoomClient, RoomSnapshot } from "../../net/index.ts";
import { Button, Dialog, toast } from "../../ui/index.tsx";

export function TransferPrompt({ room, snapshot }: { room: RoomClient; snapshot: RoomSnapshot }) {
  const { lobby, seat, role } = snapshot;
  if (!lobby || lobby.offer === null) return null;
  const answer = (accept: boolean) => void room.answerOffer(accept).then((result) => { if (!result.ok) toast(result.error, { tone: "bad" }); });
  if (role === "host") {
    return (
      <Dialog title={`Waiting for ${lobby.seats[lobby.offer].name}`} width={420} onClose={() => answer(false)} footer={<Button onClick={() => answer(false)}>Keep the table</Button>}>
        <p className="muted">They have a minute to accept. No hidden cards are sent before that.</p>
      </Dialog>
    );
  }
  if (lobby.offer !== seat) return null;
  const from = lobby.organizerSeat === null ? "The organizer" : lobby.seats[lobby.organizerSeat].name;
  return (
    <Dialog title="Take over as organizer?" width={420} onClose={() => answer(false)} footer={<><Button onClick={() => answer(false)}>Decline</Button><Button variant="primary" onClick={() => answer(true)}>Take over</Button></>}>
      <p className="muted">{from} wants to hand you the table. The game then runs in your browser, with every hand and library in it, and the others can only play while this page is open.</p>
    </Dialog>
  );
}
