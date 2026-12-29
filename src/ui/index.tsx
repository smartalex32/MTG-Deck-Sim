// Shared UI primitives. Styles live in ui.css.
import { X } from "lucide-react";
import {
  useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore,
  type ButtonHTMLAttributes, type CSSProperties, type ReactNode, type RefObject,
} from "react";
import type { CardFace } from "../cards/types.ts";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "ghost" | "danger"; size?: "lg"; pressed?: boolean };

export function Button({ variant, size, pressed, className = "", type = "button", ...rest }: ButtonProps) {
  return <button type={type} aria-pressed={pressed} className={`btn ${variant ?? ""} ${size ?? ""} ${className}`} {...rest} />;
}

/** Icon-only button. `label` is the accessible name and the tooltip. */
export function IconButton({ label, className = "", variant = "ghost", ...rest }: ButtonProps & { label: string }) {
  return <Button aria-label={label} title={label} variant={variant} className={`icon ${className}`} {...rest} />;
}

export function Segmented<T extends string>({ value, options, onChange, label }: {
  value: T; onChange: (value: T) => void; label: string;
  options: readonly { value: T; label: ReactNode; title?: string }[];
}) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map((option, index) => (
        <button key={option.value} type="button" role="radio" aria-checked={option.value === value} title={option.title} aria-label={option.title}
          tabIndex={option.value === value ? 0 : -1} onClick={() => onChange(option.value)}
          onKeyDown={(event) => {
            const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
            if (!step) return;
            event.preventDefault();
            const next = (index + step + options.length) % options.length;
            onChange(options[next].value);
            (event.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus();
          }}>{option.label}</button>
      ))}
    </div>
  );
}

export function Switch({ checked, onChange, children, disabled }: { checked: boolean; onChange: (checked: boolean) => void; children: ReactNode; disabled?: boolean }) {
  return <label className="switch"><input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />{children}</label>;
}

/** Modal dialog; a bottom sheet on phones. Mount it to open it. Escape and the backdrop close it. */
export function Dialog({ title, onClose, children, footer, width, className = "" }: {
  title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; width?: number; className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current!;
    const opener = document.activeElement;
    if (!dialog.open) dialog.showModal();
    // React's autoFocus runs before the dialog is visible, so fields ask for focus this way.
    (dialog.querySelector<HTMLElement>("[data-autofocus]") ?? dialog.querySelector<HTMLElement>(".dialog-foot .primary:not(:disabled)"))?.focus();
    const overflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.documentElement.style.overflow = overflow;
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);
  // Fields that save when they lose focus still get to: a removed field never reports that.
  const close = () => { (document.activeElement as HTMLElement | null)?.blur(); onClose(); };
  return (
    <dialog ref={ref} className={`dialog ${className}`} aria-labelledby={titleId} style={width ? ({ "--dialog-w": `${width}px` } as CSSProperties) : undefined}
      onCancel={(event) => { if (event.target === ref.current) { event.preventDefault(); close(); } }}
      onPointerDown={(event) => { if (event.target === ref.current) close(); }}>
      <div className="dialog-head"><h2 id={titleId}>{title}</h2><IconButton label="Close" onClick={onClose}><X /></IconButton></div>
      <div className="dialog-body scroll">{children}</div>
      {footer && <div className="dialog-foot">{footer}</div>}
    </dialog>
  );
}

export interface MenuItem { label: ReactNode; icon?: ReactNode; end?: ReactNode; onSelect: () => void; danger?: boolean; disabled?: boolean }
export type MenuEntry = MenuItem | { heading: string } | "separator" | false | null | undefined;
export interface MenuAnchor { x: number; y: number; /** rect to open beside instead of a point */ rect?: DOMRect }

let pressed = false;
addEventListener("pointerdown", () => { pressed = true; document.documentElement.dataset.pointer = ""; }, true);
for (const type of ["pointerup", "pointercancel"]) addEventListener(type, () => { pressed = false; }, true);
addEventListener("keydown", () => { delete document.documentElement.dataset.pointer; }, true);

/** Menu at a point or beside a rect, in the top layer. Mount it to open it. */
export function Menu({ anchor, items, onClose }: { anchor: MenuAnchor; items: readonly MenuEntry[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useLayoutEffect(() => {
    const menu = ref.current!;
    const opener = document.activeElement;
    const open = () => {
      menu.showPopover();
      const { offsetWidth: width, offsetHeight: height } = menu;
      const rect = anchor.rect;
      const wantX = rect ? (rect.left + width > innerWidth - 8 ? rect.right - width : rect.left) : anchor.x;
      const below = rect ? rect.bottom + 6 : anchor.y;
      const flip = below + height > innerHeight - 8;
      const top = flip ? Math.max(8, (rect ? rect.top - 6 : anchor.y) - height) : below;
      menu.style.left = `${Math.max(8, Math.min(wantX, innerWidth - width - 8))}px`;
      menu.style.top = `${top}px`;
      menu.style.transformOrigin = `${wantX < (rect?.left ?? anchor.x) ? "right" : "left"} ${flip ? "bottom" : "top"}`;
      menu.querySelector<HTMLElement>(".menu-item:not(:disabled)")?.focus({ preventScroll: true });
    };
    // A right-click opens the menu on press on a Mac, and Safari and Firefox close it again on release.
    const waiting = new AbortController();
    if (pressed) for (const type of ["pointerup", "pointercancel"]) addEventListener(type, () => setTimeout(() => { if (menu.isConnected) open(); }), { once: true, signal: waiting.signal });
    else open();
    const onToggle = (event: Event) => { if ((event as ToggleEvent).newState === "closed") closeRef.current(); };
    menu.addEventListener("toggle", onToggle);
    return () => {
      waiting.abort();
      menu.removeEventListener("toggle", onToggle);
      if (opener instanceof HTMLElement && opener.isConnected && (document.activeElement === document.body || menu.contains(document.activeElement))) opener.focus({ preventScroll: true });
    };
  }, [anchor]);
  return (
    <div ref={ref} popover="auto" role="menu" className="menu scroll" onKeyDown={(event) => {
      const list = [...ref.current!.querySelectorAll<HTMLElement>(".menu-item:not(:disabled)")];
      const at = list.indexOf(document.activeElement as HTMLElement);
      const to = event.key === "ArrowDown" ? at + 1 : event.key === "ArrowUp" ? at - 1 : event.key === "Home" ? 0 : event.key === "End" ? list.length - 1 : null;
      if (to === null) return;
      event.preventDefault();
      event.stopPropagation();
      list[(to + list.length) % list.length]?.focus();
    }}>
      {items.map((item, index) => {
        if (!item) return null;
        if (item === "separator") return <div key={index} className="menu-sep" />;
        if ("heading" in item) return <div key={index} className="menu-label">{item.heading}</div>;
        return (
          <button key={index} type="button" role="menuitem" className={`menu-item ${item.danger ? "danger" : ""}`} disabled={item.disabled}
            onClick={() => { onClose(); item.onSelect(); }}>{item.icon}<span className="truncate">{item.label}</span>{item.end && <span className="end">{item.end}</span>}</button>
        );
      })}
    </div>
  );
}

/** Button that opens a Menu under itself. */
export function MenuButton({ items, children, label, ...rest }: Omit<ButtonProps, "onClick"> & { items: readonly MenuEntry[]; label?: string }) {
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null);
  const close = useCallback(() => setAnchor(null), []);
  return (
    <>
      <Button {...rest} aria-label={label} title={label} aria-haspopup="menu" aria-expanded={anchor !== null}
        onClick={(event) => { const rect = event.currentTarget.getBoundingClientRect(); setAnchor({ x: rect.left, y: rect.bottom, rect }); }}>{children}</Button>
      {anchor && <Menu anchor={anchor} items={items} onClose={close} />}
    </>
  );
}

/* Toasts: call toast() from anywhere. */
interface ToastItem { id: number; key: string; text: string; tone?: "bad"; action?: { label: string; run: () => void } }
let toasts: readonly ToastItem[] = [];
let nextToast = 1;
const toastListeners = new Set<() => void>();
const setToasts = (next: readonly ToastItem[]) => { toasts = next; toastListeners.forEach((listener) => listener()); };

/** A new toast replaces the one with the same `key`, or the same text. */
export function toast(text: string, options: { tone?: "bad"; action?: ToastItem["action"]; ms?: number; key?: string } = {}) {
  const id = nextToast++;
  const key = options.key ?? text;
  setToasts([...toasts.filter((item) => item.key !== key).slice(-2), { id, key, text, tone: options.tone, action: options.action }]);
  setTimeout(() => setToasts(toasts.filter((item) => item.id !== id)), options.ms ?? (options.action ? 7000 : 3500));
}

export function dismissToast(key: string) {
  if (toasts.some((item) => item.key === key)) setToasts(toasts.filter((item) => item.key !== key));
}

export function Toaster() {
  const items = useSyncExternalStore((listener) => { toastListeners.add(listener); return () => toastListeners.delete(listener); }, () => toasts);
  const ref = useRef<HTMLDivElement>(null);
  // Re-enter the top layer so toasts show above open dialogs.
  useEffect(() => {
    const element = ref.current!;
    if (element.matches(":popover-open")) element.hidePopover();
    if (items.length) element.showPopover();
  }, [items]);
  return (
    <div ref={ref} popover="manual" className="toasts" role="status" aria-live="polite">
      {items.map((item) => (
        <div key={item.id} className={`toast ${item.tone ?? ""}`}>{item.text}
          {item.action && <Button variant="ghost" onClick={() => { item.action!.run(); setToasts(toasts.filter((other) => other.id !== item.id)); }}>{item.action.label}</Button>}
        </div>
      ))}
    </div>
  );
}

/* Mana symbols */
const SYMBOL_BASE = "https://svgs.scryfall.io/card-symbols/";
/** Renders "{2}{G}{G}" as symbols. */
export function Mana({ cost, className = "" }: { cost: string; className?: string }) {
  const symbols = [...cost.matchAll(/\{([^}]+)\}/g)].map((match) => match[1]);
  if (!symbols.length) return null;
  return <span className={`mana ${className}`} role="img" aria-label={symbols.join(" ")}>{symbols.map((symbol, index) => <img crossOrigin="anonymous" key={index} src={`${SYMBOL_BASE}${encodeURIComponent(symbol.replaceAll("/", "").toUpperCase())}.svg`} alt="" loading="lazy" />)}</span>;
}
/** Rules text with inline mana symbols. */
export function RulesText({ text }: { text: string }) {
  return <>{text.split(/(\{[^}]+\})/g).map((part, index) => (part.startsWith("{") ? <Mana key={index} cost={part} /> : part))}</>;
}

/** Card face image with a readable text fallback when the image is missing or offline. */
export function CardImage({ face, small, foil, back, className = "", eager }: { face?: CardFace; small?: boolean; foil?: boolean; back?: boolean; className?: string; eager?: boolean }) {
  const [failed, setFailed] = useState("");
  if (back || !face) return <span className={`mtg back ${className}`} role="img" aria-label="Face-down card" />;
  const src = small ? face.imageSmall || face.image : face.image || face.imageSmall;
  return (
    <span className={`mtg ${foil ? "foil" : ""} ${className}`}>
      {src && failed !== src
        ? <><span className="mtg-name" aria-hidden="true">{face.name}</span><img crossOrigin="anonymous" src={src} alt={face.name} loading={eager ? "eager" : "lazy"} decoding="async" draggable={false} onError={() => setFailed(src)} /></>
        : <span className="mtg-text"><strong>{face.name}</strong><Mana cost={face.manaCost} /><span>{face.typeLine}</span><span>{face.oracleText}</span>{face.power !== undefined && <strong>{face.power}/{face.toughness}</strong>}</span>}
    </span>
  );
}

/** Large card beside a hovered element, or beside the side panel it is in for `left`. Mouse only; phones open the card instead. */
export function useCardPreview(side: "left" | "right" = "right") {
  const [preview, setPreview] = useState<{ face: CardFace; rect: DOMRect; from: Element } | null>(null);
  // A card that is taken away never reports that the mouse left it.
  useEffect(() => { if (preview && !preview.from.isConnected) setPreview(null); });
  const bind = useCallback((face: CardFace | undefined) => ({
    onPointerEnter: (event: React.PointerEvent) => { if (event.pointerType === "mouse" && face) {
      const box = event.currentTarget.getBoundingClientRect();
      const panel = side === "left" && event.currentTarget.closest("aside")?.getBoundingClientRect();
      setPreview({ face, from: event.currentTarget, rect: panel ? new DOMRect(panel.left, box.top, panel.width, box.height) : box });
    } },
    onPointerLeave: () => setPreview(null),
    onPointerDown: () => setPreview(null),
  }), []);
  let node: ReactNode = null;
  if (preview) {
    const width = Math.min(300, innerWidth * 0.42);
    const height = width * (680 / 488);
    const right = side === "right" ? preview.rect.right + 12 + width < innerWidth : preview.rect.left - 12 - width < 0;
    node = <div className="card-preview" style={{ left: right ? preview.rect.right + 12 : Math.max(8, preview.rect.left - width - 12), top: Math.max(8, Math.min(preview.rect.top - 60, innerHeight - height - 8)) }}><CardImage face={preview.face} eager /></div>;
  }
  return { bind, node, hide: useCallback(() => setPreview(null), []) };
}

/** Observed element size, for layouts that must fit without scrolling. */
export function useSize(ref: RefObject<HTMLElement | null>) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

export function useMedia(query: string): boolean {
  return useSyncExternalStore((listener) => { const media = matchMedia(query); media.addEventListener("change", listener); return () => media.removeEventListener("change", listener); }, () => matchMedia(query).matches);
}
