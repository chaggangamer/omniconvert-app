import { Folder } from "lucide-react";
import type { ReactNode } from "react";

export function SectionHeader({ title, description, children }: { title: string; description: string; children?: ReactNode }) {
  return (
    <header className="section-header">
      <div><h1>{title}</h1><p>{description}</p></div>
      {children}
    </header>
  );
}

export function EmptyState({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="empty-state">
      <h3>{title}</h3><p>{detail}</p>
    </div>
  );
}

export function OutputFolder({ label = "Output folder", value, disabled, onChange }: { label?: string; value: string; disabled: boolean; onChange: (value: string) => void }) {
  return (
    <div className="output-field" role="group" aria-label={label}>
      <div className="flex min-w-0 items-center gap-3">
        <Folder size={19} className="shrink-0 text-[var(--accent-text)]" />
        <div className="min-w-0">
          <span className="output-label">{label}</span>
          <div className="path" title={value}>{value || "Choose a folder"}</div>
        </div>
      </div>
      <button className="button secondary compact" disabled={disabled} type="button" aria-label={`Change ${label.toLowerCase()}`} onClick={() => onChange(value)}>Change</button>
    </div>
  );
}
