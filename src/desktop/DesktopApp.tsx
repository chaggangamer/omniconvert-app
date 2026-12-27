import ChoicePicker, { namedChoices } from "../ChoicePicker";
import DownloadPage from "../DownloadPage";
import SettingsPage from "../SettingsPage";
import SourceFiles from "../SourceFiles";
import { EmptyState, OutputFolder, SectionHeader } from "../WorkspacePanels";
import JobList, { isActive } from "../JobList";
import { pollQueue } from "../queuePoll";
import VideoOptions from "../VideoOptions";
import { translate } from "../i18n";
import FormatWheel from "../FormatWheel";
import { imageQualityApplies } from "../imageOptions";
import { splitInputs } from "../jobSplit";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open } from "@tauri-apps/plugin-dialog";
import {
  ArrowDownToLine, ArrowLeftRight, ArrowRight, Archive, CircleAlert, FileText,
  FileVideo, Files, History, ListTodo, Maximize, Minimize2, Settings2, ShieldCheck, X, type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  backend, type ConversionCapabilities, type Dependency, type Diagnostics, type DownloadOperation, type DownloadProbe, type FileInfo,
  type Hardware, type Job, type JobOptions, type LocalOperation, type MediaOptions, type Settings,
} from "../backend";

type Page = "convert" | "download" | "queue" | "history" | "settings";

const pages: { id: Page; label: string; icon: LucideIcon }[] = [
  { id: "convert", label: "Convert", icon: ArrowLeftRight },
  { id: "download", label: "YouTube", icon: ArrowDownToLine },
  { id: "queue", label: "Queue", icon: ListTodo },
  { id: "history", label: "History", icon: History },
  { id: "settings", label: "Settings", icon: Settings2 },
];

const localTools: { id: LocalOperation; label: string; icon: LucideIcon }[] = [
  { id: "convert", label: "Convert", icon: ArrowLeftRight },
  { id: "compress", label: "Compress", icon: Minimize2 },
  { id: "resize", label: "Resize image", icon: Maximize },
  { id: "strip-metadata", label: "Remove metadata", icon: ShieldCheck },
  { id: "pdf-merge", label: "Merge PDF", icon: Files },
  { id: "pdf-split", label: "Split PDF", icon: FileText },
  { id: "video-concat", label: "Join clips", icon: FileVideo },
  { id: "archive", label: "Create archive", icon: Archive },
];

const emptySettings: Settings = { outputDir: "", theme: "system" };

function errorMessage(error: unknown) {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  return "The operation failed.";
}

export default function App() {
  const [language, setLanguage] = useState<"en" | "hi">(() => localStorage.getItem("omni-language") === "hi" ? "hi" : "en");
  const [accent, setAccent] = useState(() => localStorage.getItem("omni-accent") || "violet");
  const [jobOutput, setJobOutput] = useState("");
  const t = (text: string) => translate(language, text);
  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dataset.accent = accent;
    localStorage.setItem("omni-language", language);
    localStorage.setItem("omni-accent", accent);
  }, [accent, language]);

  const [page, setPage] = useState<Page>("convert");
  const [settings, setSettings] = useState<Settings>(emptySettings);
  const [settingsReady, setSettingsReady] = useState(false);
  const [starting, setStarting] = useState(true);
  const [startupError, setStartupError] = useState("");
  const [jobs, setJobs] = useState<Job[]>([]);
  const [jobsReady, setJobsReady] = useState(false);
  const [installing, setInstalling] = useState<string | null>(null);
  const [installUpdate, setInstallUpdate] = useState("");
  const [dependencies, setDependencies] = useState<Dependency[]>([]);
  const [diagnostics, setDiagnostics] = useState<Diagnostics | null>(null);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState("");
  const [queueError, setQueueError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [files, setFiles] = useState<FileInfo[]>([]);
  const [operation, setOperation] = useState<LocalOperation>("convert");
  const [format, setFormat] = useState("");
  const [quality, setQuality] = useState(75);
  const [hardware, setHardware] = useState<Hardware>("software");
  const [width, setWidth] = useState("");
  const [media, setMedia] = useState<MediaOptions>({});
  const [commands, setCommands] = useState<string[][] | null>(null);
  const [dpi, setDpi] = useState("");
  const [pdfPages, setPdfPages] = useState("");
  const [namingTemplate, setNamingTemplate] = useState("");
  const [wheel, setWheel] = useState<{ x: number; y: number; returnFocus: HTMLElement | null } | null>(null);
  const browseButton = useRef<HTMLButtonElement>(null);
  const [height, setHeight] = useState("");
  const [stripMetadata, setStripMetadata] = useState(false);
  const [url, setUrl] = useState("");
  const [probe, setProbe] = useState<DownloadProbe | null>(null);
  const [mode, setMode] = useState<DownloadOperation>("download-video");
  const [videoFormat, setVideoFormat] = useState("mp4");
  const [audioFormat, setAudioFormat] = useState("mp3");
  const [resolution, setResolution] = useState("");
  const [playlist, setPlaylist] = useState(false);
  const [subtitleLanguage, setSubtitleLanguage] = useState("en");
  const [clearHistoryConfirm, setClearHistoryConfirm] = useState(false);

  const showError = useCallback((cause: unknown) => setError(errorMessage(cause)), []);

  useEffect(() => {
    if (!installing) return;
    let active = true;
    const timer = window.setInterval(() => {
      void backend.installProgress(installing).then((message) => {
        if (active && message) setInstallUpdate(message);
      }).catch(showError);
    }, 500);
    return () => { active = false; window.clearInterval(timer); };
  }, [installing, showError]);

  const loadWorkspace = useCallback(async () => {
    setStarting(true);
    const [saved, runtime] = await Promise.allSettled([backend.settings(), backend.diagnostics()]);
    const failures = [];
    if (saved.status === "fulfilled") {
      setSettings(saved.value);
      setSettingsReady(true);
    } else {
      failures.push(`Settings could not load. ${errorMessage(saved.reason)}`);
    }
    if (runtime.status === "fulfilled") {
      if (runtime.value.startupNotice) setNotice(runtime.value.startupNotice);
    } else {
      failures.push(`Diagnostics could not load. ${errorMessage(runtime.reason)}`);
    }
    setStartupError(failures.join(" "));
    setStarting(false);
  }, []);

  useEffect(() => { void loadWorkspace(); }, [loadWorkspace]);

  useEffect(() => {
    if (!settingsReady) return;
    const media = window.matchMedia("(prefers-color-scheme: light)");
    const updateTheme = () => {
      const theme = settings.theme === "system" ? (media.matches ? "light" : "dark") : settings.theme;
      document.documentElement.dataset.theme = theme;
    };
    updateTheme();
    media.addEventListener("change", updateTheme);
    return () => media.removeEventListener("change", updateTheme);
  }, [settings.theme, settingsReady]);

  const refreshJobs = useCallback(async () => {
    setJobs(await backend.listJobs());
    setJobsReady(true);
  }, []);

  useEffect(() => pollQueue(backend.listJobs, (records) => {
    setJobs(records);
    setJobsReady(true);
    setQueueError("");
  }, (cause) => setQueueError(errorMessage(cause))), []);

  const inspect = useCallback(async (paths: string[], position?: { x: number; y: number }) => {
    if (!paths.length) return;
    const focused = document.activeElement;
    const returnFocus = focused instanceof HTMLElement && focused !== document.body ? focused : null;
    setInspecting(true);
    setError("");
    try {
      const results = await backend.inspectFiles(paths);
      setFiles((previous) => Array.from(new Map([...previous, ...results].map((file) => [file.path, file])).values()));
      if (position && results.length) {
        setOperation("convert");
        setFormat("");
        setWheel((previous) => ({
          x: position.x / window.devicePixelRatio, y: position.y / window.devicePixelRatio,
          returnFocus: previous?.returnFocus ?? returnFocus,
        }));
      }
    } catch (cause) {
      showError(cause);
    } finally {
      setInspecting(false);
    }
  }, [showError]);

  useEffect(() => {
    if (page !== "convert") return;
    let disposed = false;
    let cleanup: (() => void) | undefined;
    getCurrentWebview().onDragDropEvent(({ payload }) => {
      if (payload.type === "drop") {
        setDragging(false);
        void inspect(payload.paths, payload.position);
      } else {
        setDragging(payload.type === "enter" || payload.type === "over");
      }
    }).then((unlisten) => {
      if (disposed) unlisten();
      else cleanup = unlisten;
    }).catch(showError);
    return () => {
      disposed = true;
      cleanup?.();
      setDragging(false);
    };
  }, [inspect, page, showError]);

  const refreshDiagnostics = useCallback(async () => {
    setScanning(true);
    try {
      const [engines, runtime] = await Promise.all([backend.dependencies(), backend.diagnostics()]);
      setDependencies(engines);
      setDiagnostics(runtime);
    } finally {
      setScanning(false);
    }
  }, []);

  useEffect(() => {
    if (page === "settings") refreshDiagnostics().catch(showError);
  }, [page, refreshDiagnostics, showError]);

  const runAction = async (key: string, action: () => Promise<void>) => {
    setBusy(key);
    setError("");
    setNotice("");
    try {
      await action();
    } catch (cause) {
      showError(cause);
    } finally {
      setBusy(null);
    }
  };

  const saveSettings = async (next: Settings) => {
    setSettings(await backend.saveSettings(next));
    setSettingsReady(true);
  };

  const selectOutput = (current: string) => {
    void runAction("output", async () => {
      const path = await open({ directory: true, multiple: false, title: "Choose output folder", defaultPath: current || undefined });
      if (typeof path === "string") await saveSettings({ ...settings, outputDir: path });
    });
  };

  const selectFiles = async () => {
    try {
      const paths = await open({ multiple: true, title: "Add files to OmniConvert" });
      if (paths) await inspect(Array.isArray(paths) ? paths : [paths]);
    } catch (cause) {
      showError(cause);
    }
  };

  const moveFile = (index: number, direction: -1 | 1) => {
    setFiles((current) => {
      const moved = [...current];
      const [file] = moved.splice(index, 1);
      moved.splice(index + direction, 0, file);
      return moved;
    });
  };

  const listedJobs = [...jobs].sort((first, second) => second.createdAt - first.createdAt);
  const active = listedJobs.filter(isActive);
  const history = listedJobs.filter((job) => !isActive(job));
  const jobsPlaceholder = !jobsReady && <p className="config-body helper" role="status">
    {queueError ? "Waiting for the queue to reconnect." : "Loading jobs…"}
  </p>;

  const [capabilities, setCapabilities] = useState<{ key: string; data: ConversionCapabilities } | { key: string; error: string } | null>(null);
  const [capabilityAttempt, setCapabilityAttempt] = useState(0);
  const capabilityKey = JSON.stringify([operation, files.map((file) => file.path)]);
  useEffect(() => {
    if (!files.length) return;
    let active = true;
    void backend.conversionCapabilities(files.map((file) => file.path), operation).then((data) => {
      if (active) setCapabilities({ key: capabilityKey, data });
    }).catch((cause) => { if (active) setCapabilities({ key: capabilityKey, error: errorMessage(cause) }); });
    return () => { active = false; };
  }, [files, operation, capabilityKey, capabilityAttempt]);
  const capabilityResult = capabilities?.key === capabilityKey ? capabilities : null;
  const current = capabilityResult && "data" in capabilityResult ? capabilityResult.data : null;
  const capabilityError = capabilityResult && "error" in capabilityResult ? capabilityResult.error : "";
  const checkingFormats = Boolean(files.length && !capabilityResult);
  const formats = current?.formats ?? [];
  const selectedFormat = formats.includes(format) ? format : operation === "archive" ? formats[0] ?? "" : "";
  const isImage = files.length > 0 && files.every((file) => file.kind === "image");
  const isPdf = files.length > 0 && files.every((file) => file.kind === "pdf");
  const hardwareTargets = selectedFormat ? [selectedFormat] : current?.defaults ?? [];
  const hasHardwareOption = (!media.codec || ["h264", "hevc"].includes(media.codec)) &&
    hardwareTargets.some((target) => current?.hardwareFormats.includes(target));
  const showsQuality = isImage
    ? ["convert", "compress"].includes(operation) && imageQualityApplies(hardwareTargets)
    : operation === "compress" && !isPdf;
  const supportsMetadataRemoval = current?.metadata ?? false;
  const shouldPickFormat = operation === "convert" || operation === "archive" || (operation === "compress" && !isPdf);
  const compatibility = current?.error ?? "";
  const missingOptions = !current || (operation === "convert" && !selectedFormat) ||
    (operation === "resize" && !width && !height);
  const supportsMedia = current?.advancedMedia && ["convert", "compress"].includes(operation);
  const localOptions = () => {
    const options: JobOptions = { operation };
    if (shouldPickFormat && selectedFormat) options.format = selectedFormat;
    if (showsQuality) options.quality = quality;
    if (isImage && dpi && ["convert", "resize", "compress"].includes(operation)) options.dpi = Number(dpi);
    if (isPdf && pdfPages && operation === "convert") options.pdfPages = pdfPages;
    if (namingTemplate && !["archive", "pdf-merge", "video-concat"].includes(operation)) options.namingTemplate = namingTemplate;
    if (supportsMedia && (Object.keys(media).length || width || height)) options.media = media;
    if (operation === "resize" || supportsMedia) {
      if (width) options.width = Number(width);
      if (height) options.height = Number(height);
    }
    if (operation === "convert" || operation === "compress") {
      if (hasHardwareOption) options.hardware = hardware;
      if (supportsMetadataRemoval && stripMetadata) options.stripMetadata = true;
    }

    return options;
  };

  const submitLocal = (event: FormEvent) => {
    event.preventDefault();
    const options = localOptions();
    const inputs = files.map((file) => file.path);
    void runAction("enqueue", async () => {
      const added: string[] = [];
      try {
        for (const group of splitInputs(operation, inputs)) {
          await backend.enqueue({ inputs: group, options, outputDir: jobOutput || settings.outputDir || undefined });
          added.push(...group);
        }
      } finally {
        if (added.length) {
          setFiles((remaining) => remaining.filter((file) => !added.includes(file.path)));
          setPage("queue");
          await refreshJobs();
        }
      }
    });
  };

  const checkDownload = () => {
    const link = url.trim();
    void runAction("probe", async () => {
      setProbe(null);
      setResolution("");
      setProbe(await backend.probe(link, playlist));
    });
  };

  const submitDownload = (event: FormEvent) => {
    event.preventDefault();
    const options: JobOptions = { operation: mode, url: url.trim(), playlist };
    if (mode === "download-video") {
      options.format = videoFormat;
      if (resolution) options.resolution = Number(resolution);
    }
    if (mode === "download-audio") options.format = audioFormat;
    if (mode === "download-subtitle") options.subtitleLanguage = subtitleLanguage.trim();
    void runAction("enqueue", async () => {
      await backend.enqueue({ inputs: [], options, outputDir: settings.outputDir || undefined });
      setPage("queue");
      await refreshJobs();
    });
  };

  const jobAction = (id: string, action: "cancel" | "retry" | "repeat") => {
    void runAction(id, async () => {
      if (action === "cancel") await backend.cancel(id);
      else {
        await (action === "repeat" ? backend.repeat(id) : backend.retry(id));
        setPage("queue");
      }
      await refreshJobs();
    });
  };

  const openResult = (path: string) => void runAction("open-result", () => backend.openResult(path));
  const openOutput = (path: string) => void runAction("open-output", () => backend.openOutputFolder(path));

  const choosePage = (next: Page) => {
    setPage(next);
    setError("");
    setNotice("");
    setClearHistoryConfirm(false);
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <img className="brand-mark" src="/logo-mark.svg" alt="" />
          <span>OmniConvert</span>
        </div>
        <nav aria-label="Workspace">
          {pages.map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" title={t(label)} aria-label={t(label)} aria-current={page === id ? "page" : undefined}
              className={`nav-item ${page === id ? "current" : ""}`} onClick={() => choosePage(id)}>
              <Icon size={19} strokeWidth={1.8} /><span>{t(label)}</span>
              {id === "queue" && active.length > 0 && <span className="queue-count">{active.length}</span>}
            </button>
          ))}
        </nav>
        <div className="privacy"><ShieldCheck size={16} /><span>Local processing</span></div>
      </aside>

      <main className="workspace">
        <div className="workspace-content">
          {settingsReady && !settings.outputDir && page !== "convert" && page !== "download" && page !== "settings" && (
            <div className="banner">
              <span>Choose where OmniConvert saves files.</span>
              <button type="button" className="button secondary compact" onClick={() => selectOutput("")}>Choose output folder</button>
            </div>
          )}
          {startupError && (
            <div role="alert" className="banner error">
              <CircleAlert size={18} /><span>{startupError}</span>
              <button type="button" className="button secondary compact" disabled={starting} onClick={() => void loadWorkspace()}>
                {starting ? "Retrying…" : "Retry"}
              </button>
            </div>
          )}
          {queueError && <div role="status" className="banner error">Queue refresh failed. Checking again. {queueError}</div>}
          {error && (
            <div role="alert" className="banner error">
              <CircleAlert size={18} /><span>{error}</span>
              <button className="icon-button" aria-label="Dismiss error" onClick={() => setError("")}><X size={17} /></button>
            </div>
          )}
          {notice && (
            <div role="status" className="banner">
              <ShieldCheck size={18} /><span>{notice}</span>
              <button className="icon-button" aria-label="Dismiss message" onClick={() => setNotice("")}><X size={17} /></button>
            </div>
          )}

          {page === "convert" && (
            <>
              {wheel && current && <FormatWheel x={wheel.x} y={wheel.y} close={() => {
                  setWheel(null);
                  (wheel.returnFocus?.isConnected ? wheel.returnFocus : browseButton.current)?.focus();
                }}
                formats={formats
                  .map((item) => ({ label: item.toUpperCase(), select: () => { setOperation("convert"); setFormat(item); } }))}
                tools={localTools.filter(({ id }) => current?.operations.includes(id) && id !== "convert").map(({ id, label }) => ({ label: t(label), select: () => { setOperation(id); setFormat(""); } }))} />}
              <SectionHeader title={t("Convert files")} description={t("Convert, compress and organize files on your device.")}>
                <button type="button" className="button secondary compact" onClick={() => choosePage("download")}>
                  <ArrowDownToLine size={15} /> YouTube download
                </button>
              </SectionHeader>
              <div className="tools" role="group" aria-label="Local processing operation">
                {localTools.map(({ id, label, icon: Icon }) => (
                  <button className={`tool ${operation === id ? "selected" : ""}`} aria-pressed={operation === id} type="button" key={id}
                    onClick={() => { setOperation(id); setFormat(""); }}>
                    <Icon size={16} /><span>{t(label)}</span>
                  </button>
                ))}
              </div>
              <form className="content-grid" onSubmit={submitLocal}>
                <SourceFiles browseButton={browseButton} t={t} files={files} dragging={dragging} inspecting={inspecting} selectFiles={selectFiles}
                  operation={operation} moveFile={moveFile} setFiles={setFiles} />
                <section className="panel config-panel" aria-label="Output options">
                  <div className="panel-heading"><h2>{t("Output options")}</h2></div>
                  <div className="config-body">
                    {checkingFormats && <p className="helper" role="status">Checking compatible formats…</p>}
                    {capabilityError && (
                      <div>
                        <p className="job-error" role="alert">Could not check compatible formats. {capabilityError}</p>
                        <button type="button" className="button secondary" onClick={() => {
                          setCapabilities(null);
                          setCapabilityAttempt((attempt) => attempt + 1);
                        }}>Retry format check</button>
                      </div>
                    )}
                    {shouldPickFormat && !checkingFormats && !capabilityError && (
                      <ChoicePicker key={capabilityKey} label={t("Format")} value={selectedFormat}
                        choices={operation === "compress" && current?.defaults.length
                          ? [{ value: "", label: `Default (${current.defaults.map((value) => value.toUpperCase()).join(", ")})` }, ...namedChoices(formats)]
                          : namedChoices(formats)}
                        onChange={(value) => { setFormat(value); setMedia((previous) => ({ ...previous, codec: undefined })); setCommands(null); }}
                        empty={files.length ? "No formats available." : "Add files to see formats."} />
                    )}
                    {showsQuality && (
                      <label className="field">
                        <span className="flex justify-between">Quality <span>{quality}%</span></span>
                        <input type="range" min="1" max="100" value={quality} onChange={(event) => setQuality(Number(event.target.value))} />
                      </label>
                    )}
                    {operation === "resize" && (
                      <div className="field-row">
                        <label className="field"><span>Width (px)</span><input type="number" inputMode="numeric" min="1" max="16384" placeholder="Auto" value={width} onChange={(event) => setWidth(event.target.value)} /></label>
                        <label className="field"><span>Height (px)</span><input type="number" inputMode="numeric" min="1" max="16384" placeholder="Auto" value={height} onChange={(event) => setHeight(event.target.value)} /></label>
                      </div>
                    )}
                    {!!files.length && <OutputFolder label="Output folder for this job" value={jobOutput || settings.outputDir} disabled={busy !== null || !settingsReady}
                      onChange={(current) => void runAction("job-output", async () => {
                        const folder = await open({ directory: true, defaultPath: current || undefined, title: "Choose output folder for this job" });
                        if (typeof folder === "string") setJobOutput(folder);
                      })} />}
                    {isImage && ["convert", "resize", "compress"].includes(operation) && <label className="field"><span>DPI</span>
                      <input type="number" inputMode="numeric" min="1" max="2400" placeholder="Source DPI" value={dpi} onChange={(event) => setDpi(event.target.value)} /></label>}
                    {isPdf && operation === "convert" && <label className="field"><span>PDF pages</span>
                      <input placeholder="All pages, or 1,3-5" value={pdfPages} onChange={(event) => setPdfPages(event.target.value)} /></label>}
                    {!!files.length && !["archive", "pdf-merge", "video-concat"].includes(operation) && <label className="field"><span>Naming template</span>
                      <input placeholder="{name}-{format}" maxLength={160} value={namingTemplate} onChange={(event) => setNamingTemplate(event.target.value)} /></label>}
                    {supportsMedia && <VideoOptions format={selectedFormat} value={media} width={width} height={height}
                      onChange={(options) => { setMedia(options); setCommands(null); }}
                      onSize={(w, h) => { setWidth(w); setHeight(h); setCommands(null); }}
                      onPreset={(target, w, h, options) => {
                        setFormat(target); setWidth(w); setHeight(h); setMedia(options); setHardware("software"); setCommands(null);
                      }}
                      commands={commands} canPreview={files.length === 1 && !!selectedFormat && busy === null}
                      preview={() => void runAction("media-preview", async () => setCommands(await backend.previewMedia({ inputs: files.map((file) => file.path), options: localOptions() })))}
                    />}
                    {hasHardwareOption && (operation === "convert" || operation === "compress") && (
                      <ChoicePicker label="Video encoder" value={hardware}
                        choices={[{ value: "software", label: "Software" }, { value: "nvenc", label: "NVIDIA NVENC" },
                          { value: "qsv", label: "Intel Quick Sync" }, { value: "amf", label: "AMD AMF" }]}
                        onChange={(value) => setHardware(value as Hardware)} />
                    )}
                    {supportsMetadataRemoval && (operation === "convert" || operation === "compress") && (
                      <label className="check-field"><input type="checkbox" checked={stripMetadata} onChange={(event) => setStripMetadata(event.target.checked)} /> Remove metadata</label>
                    )}
                    {operation === "pdf-merge" && <p className="helper">Files are merged in the order shown.</p>}
                    {operation === "pdf-split" && <p className="helper">Each page is saved as its own PDF.</p>}
                    {compatibility && <p className="helper warning">{compatibility}</p>}
                    <button className="button primary full-width" disabled={!files.length || !(jobOutput || settings.outputDir) || Boolean(compatibility) || missingOptions || busy !== null || inspecting}>
                      {busy === "enqueue" ? "Adding to queue…" : "Add to queue"} <ArrowRight size={17} />
                    </button>
                  </div>
                </section>
              </form>
            </>
          )}

          {page === "download" && (
            <DownloadPage
              url={url} setUrl={setUrl} probe={probe} setProbe={setProbe}
              resolution={resolution} setResolution={setResolution} mode={mode} setMode={setMode}
              videoFormat={videoFormat} setVideoFormat={setVideoFormat} audioFormat={audioFormat} setAudioFormat={setAudioFormat}
              subtitleLanguage={subtitleLanguage} setSubtitleLanguage={setSubtitleLanguage} playlist={playlist} setPlaylist={setPlaylist}
              busy={busy} settings={settings} settingsReady={settingsReady} selectOutput={selectOutput}
              checkDownload={checkDownload} submitDownload={submitDownload} showError={showError}
            />
          )}

          {page === "queue" && (
            <>
              <SectionHeader title="Queue" description="Track jobs and cancel work in progress." />
              <JobList jobs={active} busy={busy} onAction={jobAction} onOpenOutput={openOutput} onOpenResult={openResult} empty={
                jobsPlaceholder || <EmptyState title="Queue is empty" detail="Add a conversion or download to start processing." />
              } />
              {history.length > 0 && (
                <div className="recent-jobs">
                  <div className="flex items-center justify-between gap-3"><h2>Recent jobs</h2><button type="button" className="button secondary compact" onClick={() => choosePage("history")}>View history <ArrowRight size={14} /></button></div>
                  <JobList jobs={history.slice(0, 3)} busy={busy} onAction={jobAction} onOpenOutput={openOutput} onOpenResult={openResult} empty={null} />
                </div>
              )}
            </>
          )}

          {page === "history" && (
            <>
              <SectionHeader title="History" description="Review completed, failed and cancelled jobs.">
                {history.length > 0 && <button className="button secondary" disabled={busy !== null} onClick={() => setClearHistoryConfirm(true)}>Clear history</button>}
              </SectionHeader>
              {clearHistoryConfirm && (
                <div className="banner">
                  <CircleAlert size={18} /><span>Clear all finished jobs from history? Output files are kept.</span>
                  <button className="button secondary compact" onClick={() => setClearHistoryConfirm(false)}>Keep history</button>
                  <button className="button primary compact" disabled={busy !== null} onClick={() => void runAction("clear", async () => {
                    await backend.clearHistory();
                    setClearHistoryConfirm(false);
                    await refreshJobs();
                    setNotice("History cleared.");
                  })}>Clear</button>
                </div>
              )}
              <JobList jobs={history} busy={busy} onAction={jobAction} onOpenOutput={openOutput} onOpenResult={openResult} empty={jobsPlaceholder || <EmptyState title="No past jobs" detail="Finished conversions and downloads appear here." />} />
            </>
          )}

          {page === "settings" && (
            <SettingsPage
              t={t} language={language} setLanguage={setLanguage} accent={accent} setAccent={setAccent}
              settings={settings} settingsReady={settingsReady} busy={busy}
              runAction={runAction} saveSettings={saveSettings} selectOutput={selectOutput} openOutput={openOutput}
              diagnostics={diagnostics} scanning={scanning} showError={showError} refreshDiagnostics={refreshDiagnostics} dependencies={dependencies}
              installing={installing} installUpdate={installUpdate} setInstallUpdate={setInstallUpdate} setInstalling={setInstalling}
              setNotice={setNotice}
            />
          )}

        </div>
      </main>
    </div>
  );
}
