// The Save button with honest feedback: spinner while the platform call is
// in flight, "Saved <name>" (or the platform's location form) only after the
// platform confirmed the write, a readable error when it failed, and the
// follow-up actions each platform can really offer (Open file / Open folder
// on Windows, Open / Share on Android, Open on web for viewable types).
import { useEffect, useRef, useState } from "react";
import { Check, Download, ExternalLink, FolderOpen, Loader2, Share2, TriangleAlert } from "lucide-react";
import { useApp } from "./context.tsx";
import { canOpenInBrowser, openSaved, saveFile, savePlatform, shareSaved, type SaveOutcome } from "../lib/save.ts";

type Phase =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "saved"; outcome: Extract<SaveOutcome, { state: "saved" }> }
  | { kind: "cancelled" }
  | { kind: "failed"; reason: string };

export function SaveButton({ blob, fileName, size = "normal" }: {
  blob: Blob; fileName: string; size?: "normal" | "small";
}) {
  const { t } = useApp();
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [openHint, setOpenHint] = useState(false);
  const platform = savePlatform();
  const busy = phase.kind === "saving";
  // Reset when a different output arrives, so an old "Saved" never sticks.
  const key = `${fileName}:${blob.size}`;
  const lastKey = useRef(key);
  useEffect(() => {
    if (lastKey.current !== key) {
      lastKey.current = key;
      setPhase({ kind: "idle" });
    }
  }, [key]);

  const save = async () => {
    if (busy) return;
    setPhase({ kind: "saving" });
    const outcome = await saveFile(blob, fileName);
    setPhase(
      outcome.state === "saved" ? { kind: "saved", outcome }
        : outcome.state === "cancelled" ? { kind: "cancelled" }
          : { kind: "failed", reason: outcome.reason },
    );
  };

  const cls = size === "small" ? "button button-quiet save-button save-small" : "button button-quiet save-button";
  const label = (() => {
    switch (phase.kind) {
      case "saving": return t("tool.saving");
      case "cancelled": return t("tool.saveCancelled");
      case "failed": return t("tool.saveFailed", { reason: phase.reason });
      case "saved":
        if (platform === "android") return t("tool.savedName", { name: phase.outcome.fileName });
        if (phase.outcome.location === "downloads") return t("tool.savedDownloads", { name: phase.outcome.fileName });
        if (phase.outcome.location) return t("tool.savedTo", { path: phase.outcome.location });
        return t("tool.savedName", { name: phase.outcome.fileName });
      default: return t("tool.download");
    }
  })();

  const saved = phase.kind === "saved" ? phase.outcome : null;
  return (
    <span className="save-group">
      <button type="button" className={cls} onClick={() => void save()} disabled={busy}
        aria-live="polite">
        {busy
          ? <Loader2 size={14} aria-hidden="true" className="save-spin" />
          : phase.kind === "saved"
            ? <Check size={14} aria-hidden="true" className="save-ok" />
            : phase.kind === "failed"
              ? <TriangleAlert size={14} aria-hidden="true" className="save-fail" />
              : <Download size={14} aria-hidden="true" />}
        <span className="save-label" title={phase.kind === "failed" ? label : undefined}>{label}</span>
      </button>
      {saved && platform === "desktop" && saved.location && (
        <>
          <button type="button" className="button button-quiet" onClick={() => void openSaved("file", saved.location!)}>
            <ExternalLink size={14} aria-hidden="true" />{t("tool.openFile")}
          </button>
          <button type="button" className="button button-quiet"
            onClick={() => void openSaved("folder", saved.location!)}>
            <FolderOpen size={14} aria-hidden="true" />{t("tool.openFolder")}
          </button>
        </>
      )}
      {saved && platform === "android" && (
        <button type="button" className="button button-quiet"
          onClick={() => void shareSaved(saved.fileName).catch(() => {})}>
          <Share2 size={14} aria-hidden="true" />{t("tool.openShare")}
        </button>
      )}
      {saved && platform === "web" && saved.location === "downloads" && canOpenInBrowser(blob.type) && (
        <>
          <button type="button" className="button button-quiet"
            onClick={() => {
              const url = URL.createObjectURL(blob);
              const win = window.open(url, "_blank");
              if (!win) setOpenHint(true);
              setTimeout(() => URL.revokeObjectURL(url), 60_000);
            }}>
            <ExternalLink size={14} aria-hidden="true" />{t("tool.open")}
          </button>
          {openHint && <span className="save-hint muted">{t("tool.openBlocked")}</span>}
        </>
      )}
    </span>
  );
}
