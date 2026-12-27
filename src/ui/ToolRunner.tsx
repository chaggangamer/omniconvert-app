// Renders any tool from its definition: fields, run and cancel, progress,
// output with copy and download, and errors that say what to do next.
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Copy, Download, Play, Square } from "lucide-react";
import { pick } from "../strings/index.ts";
import { formatBytes, memoryBudget, saveBlob } from "../lib/files.ts";
import { ToolError, type Field, type Input, type Output, type Tool } from "../tools/types.ts";
import { Notice, Select } from "./controls.tsx";
import { CropPreview } from "./CropPreview.tsx";
import { useApp } from "./context.tsx";
import { useResult } from "../lib/use-result.ts";

type Status = "idle" | "running" | "done" | "error" | "stopped";

const filesOf = (value: unknown): File[] =>
  Array.isArray(value) ? value.filter((item) => item instanceof File) : value instanceof File ? [value] : [];

function initialValues(tool: Tool, files: File[]): Input {
  const values: Input = {};
  let next = 0;
  for (const field of tool.fields ?? []) {
    if (field.type === "select") values[field.id] = field.default;
    else if (field.type === "number") values[field.id] = field.default ?? "";
    else if (field.type === "toggle") values[field.id] = field.default === true;
    else if (field.type === "file") values[field.id] = field.multiple ? files : files[next++] ?? null;
    else values[field.id] = "";
  }
  return values;
}

const COPY_FAILED = {
  en: "Copy is not available here. Select the text and copy it yourself.",
  hi: "यहाँ कॉपी उपलब्ध नहीं है। टेक्स्ट चुनकर खुद कॉपी करें।",
};

/** True when at least one text field has something in it. */
function hasInput(tool: Tool, values: Input): boolean {
  const text = (tool.fields ?? []).filter((field) => field.type === "textarea" || field.type === "text");
  return text.length === 0 || text.some((field) => String(values[field.id] ?? "").trim() !== "");
}

export function ToolRunner({ tool, files = [] }: { tool: Tool; files?: File[] }) {
  const { t, lang } = useApp();
  const prefix = useId();
  const [values, setValues] = useState<Input>(() => initialValues(tool, files));
  const [status, setStatus] = useState<Status>("idle");
  const [output, setOutput] = useState<Output | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const runId = useRef(0);
  const run = tool.run;

  const execute = useCallback(async () => {
    if (!run) return;
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    const id = ++runId.current;
    setStatus("running");
    setError(null);
    setProgress(null);
    try {
      const result = await run({ ...values }, {
        signal: abort.signal,
        progress: (fraction) => {
          if (id === runId.current) setProgress(Math.min(1, Math.max(0, fraction)));
        },
        lang,
      });
      if (id !== runId.current) return;
      setOutput(result);
      setStatus("done");
    } catch (reason) {
      if (id !== runId.current || abort.signal.aborted) return;
      setStatus("error");
      setError(reason instanceof ToolError ? pick(lang, reason.text)
        : reason instanceof Error ? reason.message : String(reason));
    }
  }, [run, values, lang]);

  const cancel = useCallback(() => {
    runId.current += 1;
    controller.current?.abort();
    setStatus("stopped");
    setProgress(null);
  }, []);

  // Never leave a job running behind a closed tool page.
  useEffect(() => () => {
    runId.current += 1;
    controller.current?.abort();
  }, []);

  // Live tools re-run a moment after the input changes.
  useEffect(() => {
    if (!tool.live) return;
    if (!hasInput(tool, values)) {
      setOutput(null);
      setStatus("idle");
      return;
    }
    const handle = setTimeout(() => { void execute(); }, 250);
    return () => clearTimeout(handle);
  }, [tool, values, execute]);

  const set = (id: string, value: unknown) => {
    setValues((previous) => ({ ...previous, [id]: value }));
    // A result for older input must not look current.
    if (!tool.live) {
      setOutput(null);
      setError(null);
      setStatus("idle");
    }
  };

  const fields = tool.fields ?? [];
  const fileFields = fields.filter((field) => field.type === "file");
  const missingFile = fileFields.some((field) => filesOf(values[field.id]).length === 0);
  const inputBytes = fileFields.reduce(
    (sum, field) => sum + filesOf(values[field.id]).reduce((size, file) => size + file.size, 0), 0);
  const estimate = tool.memory ? tool.memory(values) : inputBytes;
  const reported = typeof navigator === "undefined" ? undefined
    : (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  const heavy = estimate > memoryBudget(reported);
  const ready = !missingFile && hasInput(tool, values);

  const copy = () => {
    if (output?.kind !== "text") return;
    navigator.clipboard.writeText(output.text).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      },
      () => setError(pick(lang, COPY_FAILED)),
    );
  };

  const renderField = (field: Field) => {
    const id = `${prefix}-${field.id}`;
    const label = pick(lang, field.label);
    const value = values[field.id];
    if (field.type === "file") {
      return <FileField key={field.id} field={field} label={label} value={value} onChange={(next) => set(field.id, next)} />;
    }
    if (field.type === "select") {
      return (
        <div className="field field-choice" key={field.id}>
          <span className="field-label" id={`${id}-label`}>{label}</span>
          <Select id={`${id}-select`} labelledBy={`${id}-label`} value={String(value ?? field.default)}
            options={field.optionsFrom ? field.optionsFrom(values) : field.options} onChange={(next) => set(field.id, next)} />
        </div>
      );
    }
    if (field.type === "toggle") {
      return (
        <div className="field field-inline" key={field.id}>
          <button type="button" role="switch" id={id} className="switch" aria-checked={value === true}
            aria-labelledby={`${id}-label`} onClick={() => set(field.id, value !== true)}>
            <span className="switch-knob" />
          </button>
          <span className="field-label" id={`${id}-label`}>{label}</span>
        </div>
      );
    }
    if (field.type === "number") {
      return (
        <div className="field field-short" key={field.id}>
          <label className="field-label" htmlFor={id}>{label}</label>
          <input id={id} className="field-input" type="number" min={field.min} max={field.max} step={field.step}
            value={String(value)} onChange={(event) => set(field.id, event.target.value === "" ? "" : Number(event.target.value))} />
        </div>
      );
    }
    return (
      <div className="field" key={field.id}>
        <label className="field-label" htmlFor={id}>{label}</label>
        {field.type === "textarea" ? (
          <textarea id={id} className="field-input" spellCheck={false} autoComplete="off" placeholder={field.placeholder}
            value={String(value ?? "")} onChange={(event) => set(field.id, event.target.value)} />
        ) : (
          <input id={id} className="field-input" type="text" spellCheck={false} autoComplete="off" placeholder={field.placeholder}
            value={String(value ?? "")} onChange={(event) => set(field.id, event.target.value)} />
        )}
      </div>
    );
  };

  const outputKind = output?.kind === "html" ? t("tool.preview") : t("tool.output");
  // Total bytes of the produced files, for the "size before → after" line.
  const outputBytes = output === null ? 0
    : output.kind === "file" ? output.blob.size
    : output.kind === "files" ? output.files.reduce((sum, item) => sum + item.blob.size, 0)
    : output.kind === "text" ? new Blob([output.text]).size
    : new Blob([output.html]).size;
  return (
    <div className={fields.length > 2 ? "tool-runner tool-runner-wide" : "tool-runner"}>
      <div className="tool-inputs">
        {tool.preview === "crop" && (
          <CropPreview
            file={filesOf(values.file)[0] ?? null}
            values={{
              left: values.left as number | string,
              top: values.top as number | string,
              width: values.width as number | string,
              height: values.height as number | string,
            }}
            onChange={(next) => setValues((previous) => ({ ...previous, left: next.left, top: next.top, width: next.width, height: next.height }))}
          />
        )}
        <fieldset className="fields" disabled={status === "running"}>
          {fields.map(renderField)}
        </fieldset>
        {tool.note && <Notice tone="info">{pick(lang, tool.note)}</Notice>}
        {heavy && <Notice tone="warn">{t("tool.fileTooLarge", { size: formatBytes(estimate) })}</Notice>}
        {!tool.live && (
          <div className="tool-actions">
            {status === "running" ? (
              <button type="button" className="button" onClick={cancel}>
                <Square size={14} aria-hidden="true" />{t("tool.cancel")}
              </button>
            ) : (
              <>
                <button type="button" className="button button-primary" disabled={!run || !ready} onClick={() => void execute()}>
                  <Play size={14} aria-hidden="true" />{t("tool.run")}
                </button>
                {status === "done" && <span className="muted">{t("tool.done")}</span>}
              </>
            )}
          </div>
        )}
        {status === "running" && (
          <div className="tool-progress">
            <progress className="progress" max={1} value={progress ?? undefined} aria-label={t("tool.running")} />
            <span className="muted" aria-live="polite">
              {progress === null ? t("tool.running") : t("tool.progress", { percent: Math.round(progress * 100) })}
            </span>
          </div>
        )}
        {status === "stopped" && <Notice tone="info">{t("tool.stopped")}</Notice>}
        {status === "error" && error !== null && <Notice tone="error">{t("tool.error", { reason: error })}</Notice>}
      </div>
      <section className="tool-output" aria-label={outputKind}>
        <div className="output-head">
          <h2 className="section-title">{outputKind}</h2>
          {/* Size before → after, the pattern users praise in reference tools:
              one honest line showing what the tool did to the bytes. */}
          {status === "done" && output !== null && inputBytes > 0 && (
            <span className="size-delta" aria-live="polite">
              {t("tool.sizeDelta", {
                before: formatBytes(inputBytes),
                after: formatBytes(outputBytes),
              })}
            </span>
          )}
          {output?.kind === "text" && (
            <>
              <button type="button" className="button button-quiet" onClick={copy}>
                <Copy size={14} aria-hidden="true" />{copied ? t("tool.copied") : t("tool.copy")}
              </button>
              <button type="button" className="button button-quiet"
                onClick={() => saveBlob(new Blob([output.text], { type: output.mime ?? "text/plain;charset=utf-8" }),
                  output.fileName ?? `${tool.id}.txt`)}>
                <Download size={14} aria-hidden="true" />{t("tool.download")}
              </button>
            </>
          )}
        </div>
        <OutputView output={output} empty={t(tool.live ? "tool.noInput" : "tool.output")}
          labels={{
            preview: t("tool.preview"), text: t("tool.text"), download: t("tool.download"),
            useNext: useResult, useNextLabel: t("tool.useNext"),
          }} />
      </section>
    </div>
  );
}

type OutputLabels = { preview: string; text: string; download: string; useNext?: (file: File) => void; useNextLabel?: string };

function OutputView({ output, empty, labels }: { output: Output | null; empty: string; labels: OutputLabels }) {
  const [source, setSource] = useState(false);
  if (!output) return <p className="output-empty muted">{empty}</p>;
  if (output.kind === "text") return <pre className="output-text">{output.text}</pre>;
  if (output.kind === "html") {
    return (
      <>
        <div className="segmented">
          <button type="button" className="button button-quiet" aria-pressed={!source} onClick={() => setSource(false)}>
            {labels.preview}
          </button>
          <button type="button" className="button button-quiet" aria-pressed={source} onClick={() => setSource(true)}>
            {labels.text}
          </button>
        </div>
        {source ? <pre className="output-text">{output.html}</pre> : <SafeHtml html={output.html} />}
      </>
    );
  }
  const files = output.kind === "file" ? [{ blob: output.blob, fileName: output.fileName }] : output.files;
  return (
    <ul className="file-list">
      {files.map((item, index) => (
        <li key={`${item.fileName}-${index}`}>
          <span className="file-name">{item.fileName}</span>
          <span className="file-size">{formatBytes(item.blob.size)}</span>
          <button type="button" className="button button-quiet" onClick={() => saveBlob(item.blob, item.fileName)}>
            <Download size={14} aria-hidden="true" />{labels.download}
          </button>
          {labels.useNext && (
            <button type="button" className="button button-quiet"
              onClick={() => labels.useNext!(new File([item.blob], item.fileName, { type: item.blob.type }))}>
              {labels.useNextLabel}
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Shows markup that already went through the sanitizer. Raw input never gets here. */
function SafeHtml({ html }: { html: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Documents from DOMParser are inert; scripts there never run even if one slipped through.
    const parsed = new DOMParser().parseFromString(html, "text/html");
    ref.current?.replaceChildren(...Array.from(parsed.body.childNodes));
  }, [html]);
  return <div className="output-html" ref={ref} />;
}

function FileField({ field, label, value, onChange }: {
  field: Extract<Field, { type: "file" }>;
  label: string;
  value: unknown;
  onChange: (next: File | File[] | null) => void;
}) {
  const { t } = useApp();
  const inputRef = useRef<HTMLInputElement>(null);
  const files = filesOf(value);
  const accept = field.accept.map((ext) => "." + ext).join(",");
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <input ref={inputRef} type="file" className="visually-hidden" tabIndex={-1} aria-hidden="true"
        accept={accept} multiple={field.multiple}
        onChange={(event) => {
          const chosen = Array.from(event.target.files ?? []);
          onChange(field.multiple ? chosen : chosen[0] ?? null);
          event.target.value = "";
        }} />
      <div className="file-picker">
        <button type="button" className="button" aria-label={label} onClick={() => inputRef.current?.click()}>
          {t("tool.chooseFile")}
        </button>
        {files.length === 0 ? (
          <span className="muted">{field.accept.join(", ").toUpperCase()}</span>
        ) : (
          <ul className="file-list">
            {files.map((file, index) => (
              <li key={`${file.name}-${index}`}>
                <span className="file-name">{file.name}</span>
                <span className="file-size">{formatBytes(file.size)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
