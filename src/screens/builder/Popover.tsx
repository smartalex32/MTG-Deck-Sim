import { useRef, type ReactNode } from "react";

/** A quiet text button that opens details under itself. */
export function PopoverButton({ label, children, className = "" }: { label: ReactNode; children: ReactNode; className?: string }) {
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const toggle = () => {
    const box = panel.current!;
    box.togglePopover();
    if (!box.matches(":popover-open")) return;
    const rect = button.current!.getBoundingClientRect();
    box.style.left = `${Math.max(8, Math.min(rect.left, innerWidth - box.offsetWidth - 8))}px`;
    box.style.top = `${rect.bottom + 6}px`;
    box.style.maxHeight = `${innerHeight - rect.bottom - 20}px`;
  };
  return (
    <>
      <button ref={button} type="button" className={`db-stat ${className}`} onPointerDown={(event) => { if (panel.current?.matches(":popover-open")) event.preventDefault(); }} onClick={toggle}>{label}</button>
      <div ref={panel} popover="auto" className="menu scroll db-pop" onClick={(event) => { if ((event.target as Element).closest("[data-close]")) panel.current!.hidePopover(); }}>{children}</div>
    </>
  );
}
