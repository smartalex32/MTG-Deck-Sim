import { Dialog } from "../../../ui/index.tsx";
import { SHORTCUTS } from "../useKeys.ts";

export function Shortcuts({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="Shortcuts" onClose={onClose} width={420}>
      <dl className="tb-shortcuts">{SHORTCUTS.map(([keys, what]) => <div key={keys}><dt>{what}</dt><dd><kbd>{keys}</kbd></dd></div>)}</dl>
    </Dialog>
  );
}
