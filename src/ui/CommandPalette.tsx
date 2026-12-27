// Ctrl+K search over every tool. Keyboard first: arrows move, Enter opens,
// Esc closes. Focus returns to whatever opened it.
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Search } from "lucide-react";
import { pick } from "../strings/index.ts";
import type { Tool } from "../tools/types.ts";
import { useApp } from "./context.tsx";
import { searchTools, toolHash } from "./router.ts";

export function CommandPalette({ tools, onClose }: { tools: Tool[]; onClose: () => void }) {
  const { t, lang } = useApp();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const hits = searchTools(tools, query, lang).slice(0, 12);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    inputRef.current?.focus();
    return () => previous?.focus();
  }, []);

  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const go = (tool: Tool) => {
    onClose();
    window.location.hash = toolHash(tool.id);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (hits.length === 0) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((current) => (current + step + hits.length) % hits.length);
    } else if (event.key === "Enter") {
      const hit = hits[active];
      if (hit) {
        event.preventDefault();
        go(hit);
      }
    }
  };

  return (
    <div className="palette-backdrop"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}>
      <div className="palette" role="dialog" aria-modal="true" aria-label={t("search.open")}>
        <div className="palette-top">
          <Search size={18} aria-hidden="true" />
          <input
            ref={inputRef}
            className="palette-input"
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-autocomplete="list"
            aria-activedescendant={hits[active] ? `palette-option-${active}` : undefined}
            placeholder={t("search.placeholder")}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            onKeyDown={onKeyDown}
          />
        </div>
        {hits.length > 0 ? (
          <ul id="palette-list" className="palette-list" role="listbox" aria-label={t("search.open")} ref={listRef}>
            {hits.map((tool, index) => (
              <li
                key={tool.id}
                id={`palette-option-${index}`}
                role="option"
                aria-selected={index === active}
                className={index === active ? "palette-option is-active" : "palette-option"}
                onPointerEnter={() => setActive(index)}
                onClick={() => go(tool)}
              >
                <span className="palette-name">{pick(lang, tool.name)}</span>
                {tool.status !== "ready" && (
                  <span className="badge">
                    {t(tool.status === "desktop" ? "badge.desktop" : tool.status.startsWith("needs:") ? "badge.needs" : "badge.planned")}
                  </span>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="palette-empty muted">{query.trim() ? t("search.empty") : t("search.hint")}</p>
        )}
      </div>
    </div>
  );
}
