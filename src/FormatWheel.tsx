import { useEffect, useRef, useState } from "react";

export type WheelItem = { label: string; select: () => void };

export default function FormatWheel({ x, y, formats, tools, close }: {
  x: number;
  y: number;
  formats: WheelItem[];
  tools: WheelItem[];
  close: () => void;
}) {
  const [page, setPage] = useState(0);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const fallback = useRef<HTMLButtonElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const pages = Array.from({ length: Math.max(1, Math.ceil(formats.length / 6)) }, (_, index) =>
    formats.slice(index * 6, (index + 1) * 6));
  pages.push(...Array.from({ length: Math.ceil(tools.length / 6) }, (_, index) => tools.slice(index * 6, (index + 1) * 6)));
  const entries = pages[page] ?? pages[0];
  const flip = (offset: number) => setPage((current) => (current + offset + pages.length) % pages.length);
  useEffect(() => {
    (buttons.current[0] ?? fallback.current)?.focus();
  }, [page]);
  const clamp = (value: number, limit: number) => Math.max(145, Math.min(limit - 145, value));

  return (
    <div className="wheel-backdrop" onPointerDown={(event) => { if (event.target === event.currentTarget) close(); }}>
      <div className="format-wheel" role="dialog" aria-modal="true" aria-label="Choose output format" aria-describedby="wheel-keys"
        style={{ left: clamp(x, window.innerWidth), top: clamp(y, window.innerHeight) }}
        onWheel={(event) => flip(event.deltaY < 0 ? -1 : 1)}
        onKeyDown={(event) => {
          if (event.key === "Escape") close();
          if (event.key === "Tab") {
            event.preventDefault();
            flip(event.shiftKey ? -1 : 1);
          }
          if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
            event.preventDefault();
            const controls = [...buttons.current.slice(0, entries.length), next.current, fallback.current].filter((button) => button !== null);
            const index = controls.indexOf(document.activeElement as HTMLButtonElement);
            controls[(index + (event.key === "ArrowRight" ? 1 : -1) + controls.length) % controls.length]?.focus();
          }
        }}>
        <p id="wheel-keys" className="sr-only">Use arrow keys to move through the choices. Press Escape to close.</p>
        <button type="button" ref={fallback} className="wheel-center" aria-label="Close format picker" onClick={close}>
          <strong>{entries.length ? `${page + 1} / ${pages.length}` : "Tools"}</strong><small>Esc to close</small>
        </button>
        {entries.map((item, index) => {
          const angle = (index / entries.length) * 2 * Math.PI - Math.PI / 2;
          return <button type="button" key={item.label} className="wheel-choice" ref={(element) => { buttons.current[index] = element; }}
            style={{ left: 132 + Math.cos(angle) * 100, top: 132 + Math.sin(angle) * 100 }}
            onClick={() => { item.select(); close(); }}>{item.label}</button>;
        })}
        {pages.length > 1 && <button type="button" ref={next} className="wheel-next" onClick={() => flip(1)}>Tab or scroll for more</button>}
      </div>
    </div>
  );
}
