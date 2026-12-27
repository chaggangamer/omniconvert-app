// The drop zone on the home page. It only hands files to the shell, which
// reads their first bytes and picks the tool. A single dropped file opens a
// donut picker of that type's presets instead of jumping straight in.
import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { Upload } from "lucide-react";
import { donutItems, sniffedExt, type DonutItem } from "../desktop/dropPresets.ts";
import { findTool, tools as allTools } from "../tools/registry.ts";
import { pick } from "../strings/index.ts";
import { useApp } from "./context.tsx";

const carriesFiles = (event: DragEvent) => Array.from(event.dataTransfer.types).includes("Files");

const RADIUS = 92;

/** A radial menu of choices around the drop point. Keyboard driven: arrows
 * rotate the selection, Enter picks, Escape closes. */
function DonutPicker({ items, x, y, lang, onPick, onClose }: {
  items: DonutItem[]; x: number; y: number; lang: "en" | "hi";
  onPick: (item: DonutItem) => void; onClose: () => void;
}) {
  const { t } = useApp();
  const [active, setActive] = useState(0);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  useEffect(() => { refs.current[active]?.focus(); }, [active]);
  const count = Math.max(items.length, 1);
  const step = (Math.PI * 2) / count;
  const move = (delta: number) => setActive((current) => (current + delta + count) % count);
  const keyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") { event.preventDefault(); onClose(); }
    else if (event.key === "ArrowRight" || event.key === "ArrowDown") { event.preventDefault(); move(1); }
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") { event.preventDefault(); move(-1); }
    else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      const item = items[active];
      if (item) onPick(item);
    }
  };
  // Keep the ring inside the viewport, even for edge-of-window drops.
  const cx = Math.min(Math.max(x, 130), window.innerWidth - 130);
  const cy = Math.min(Math.max(y, 130), window.innerHeight - 130);
  return (
    <>
      <div style={{ position: "fixed", inset: 0, zIndex: 60 }} onPointerDown={onClose} aria-hidden="true" />
      <div role="menu" aria-label={t("donut.menu")} onKeyDown={keyDown}
        style={{ position: "fixed", left: cx, top: cy, width: 0, height: 0, zIndex: 61 }}>
        {items.map((item, index) => {
          const angle = index * step - Math.PI / 2;
          const tool = findTool(item.toolId);
          const label = item.label ?? (tool ? pick(lang, tool.name) : item.toolId);
          return (
            <button key={`${item.toolId}:${item.format ?? ""}`} type="button" role="menuitem"
              ref={(node) => { refs.current[index] = node; }}
              data-active={index === active ? "true" : "false"}
              onClick={() => onPick(item)}
              style={{
                position: "absolute", left: 0, top: 0, width: 76, height: 40, marginLeft: -38, marginTop: -20,
                borderRadius: 10, border: "1px solid var(--line, #ccc)", background: "var(--card, #fff)",
                color: "inherit", font: "600 12px system-ui", textAlign: "center", cursor: "pointer", padding: "2px 4px",
                transform: `translate(${Math.cos(angle) * RADIUS}px, ${Math.sin(angle) * RADIUS}px)`,
              }}>
              {label}
            </button>
          );
        })}
      </div>
    </>
  );
}

export function DropZone({ onFiles, onPick }: {
  onFiles: (files: File[]) => void;
  onPick?: (files: File[], item: DonutItem) => void;
}) {
  const { t, lang } = useApp();
  const inputRef = useRef<HTMLInputElement>(null);
  const zoneRef = useRef<HTMLButtonElement>(null);
  const [over, setOver] = useState(false);
  const [picker, setPicker] = useState<{ files: File[]; x: number; y: number; items: DonutItem[] } | null>(null);

  // One dropped file shows the ring of its type's presets; anything else
  // keeps the old auto-route, including the "mixed files" message.
  const showPicker = async (file: File, x: number, y: number) => {
    const ext = await sniffedExt(file);
    const items = donutItems(allTools, ext, file.name);
    if (items.length === 0 || !onPick) {
      onFiles([file]);
      return;
    }
    setPicker({ files: [file], x, y, items });
  };

  const closePicker = () => {
    setPicker(null);
    zoneRef.current?.focus();
  };

  return (
    <div className="dropzone-wrap">
      <input
        ref={inputRef}
        type="file"
        multiple
        className="visually-hidden"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          if (event.target.files && event.target.files.length > 0) onFiles(Array.from(event.target.files));
          event.target.value = "";
        }}
      />
      <button
        ref={zoneRef}
        type="button"
        className="dropzone"
        data-over={over ? "true" : "false"}
        onClick={() => inputRef.current?.click()}
        onDragEnter={(event) => {
          if (!carriesFiles(event)) return;
          event.preventDefault();
          setOver(true);
        }}
        onDragOver={(event) => {
          if (carriesFiles(event)) event.preventDefault();
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(event) => {
          event.preventDefault();
          setOver(false);
          const files = Array.from(event.dataTransfer.files);
          if (files.length === 0) return;
          if (files.length === 1 && onPick) {
            void showPicker(files[0], event.clientX, event.clientY);
          } else {
            onFiles(files);
          }
        }}
      >
        <Upload size={26} aria-hidden="true" />
        <span className="dropzone-title">{t("dropzone.title")}</span>
        <span className="dropzone-hint">{t("dropzone.hint")}</span>
      </button>
      {picker && (
        <DonutPicker items={picker.items} x={picker.x} y={picker.y} lang={lang}
          onPick={(item) => {
            const files = picker.files;
            closePicker();
            onPick?.(files, item);
          }}
          onClose={closePicker} />
      )}
    </div>
  );
}
