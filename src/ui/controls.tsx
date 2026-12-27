// Shared controls. Native dropdowns are replaced by a listbox that works with
// the keyboard and a screen reader.
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Check, ChevronDown } from "lucide-react";
import { pick } from "../strings/index.ts";
import { useApp } from "./context.tsx";
import type { Option } from "../tools/types.ts";

type SelectProps = {
  id: string;
  value: string;
  options: Option[];
  onChange: (value: string) => void;
  labelledBy?: string;
};

/** A listbox in place of a native select: arrows move, Enter picks, Esc closes. */
export function Select({ id, value, options, onChange, labelledBy }: SelectProps) {
  const { lang } = useApp();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = `${id}-listbox`;
  const selectedIndex = Math.max(0, options.findIndex((option) => option.value === value));

  useEffect(() => {
    if (!open) return;
    listRef.current?.focus();
    const close = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

  const choose = (index: number) => {
    const option = options[index];
    if (!option) return;
    onChange(option.value);
    setOpen(false);
    buttonRef.current?.focus();
  };

  const onListKey = (event: KeyboardEvent<HTMLUListElement>) => {
    const last = options.length - 1;
    if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      buttonRef.current?.focus();
      return;
    }
    if (event.key === "Tab") {
      setOpen(false);
      return;
    }
    let next = active;
    if (event.key === "ArrowDown") next = Math.min(last, active + 1);
    else if (event.key === "ArrowUp") next = Math.max(0, active - 1);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = last;
    else if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    if (event.key === "Enter" || event.key === " ") choose(next);
    else setActive(next);
  };

  return (
    <div className="select" ref={rootRef}>
      <button
        type="button"
        id={id}
        ref={buttonRef}
        className="field-input select-button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => {
          setActive(selectedIndex);
          setOpen(!open);
        }}
        onKeyDown={(event) => {
          if (["ArrowDown", "ArrowUp", "Enter", " "].includes(event.key)) {
            event.preventDefault();
            setActive(selectedIndex);
            setOpen(true);
          }
        }}
      >
        <span>{options[selectedIndex] ? pick(lang, options[selectedIndex].label) : ""}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open && (
        <ul className="select-list" id={listId} role="listbox" aria-labelledby={labelledBy ?? id} tabIndex={-1} ref={listRef} onKeyDown={onListKey}>
          {options.map((option, index) => (
            <li
              key={option.value}
              id={`${id}-option-${index}`}
              role="option"
              aria-selected={option.value === value}
              className={index === active ? "select-option is-active" : "select-option"}
              onPointerEnter={() => setActive(index)}
              onClick={() => choose(index)}
            >
              <span>{pick(lang, option.label)}</span>
              {option.value === value && <Check size={14} aria-hidden="true" />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** A short message block. Errors announce themselves to screen readers. */
export function Notice({ tone, children }: { tone: "error" | "warn" | "ok" | "info"; children: ReactNode }) {
  return (
    <p className={`notice notice-${tone}`} role={tone === "error" ? "alert" : undefined}>
      {children}
    </p>
  );
}
