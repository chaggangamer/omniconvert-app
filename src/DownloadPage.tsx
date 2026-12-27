import ChoicePicker, { namedChoices } from "./ChoicePicker";
import { Download, RefreshCw } from "lucide-react";
import type { FormEvent } from "react";
import { backend, type DownloadOperation, type DownloadProbe, type Settings } from "./backend";
import { OutputFolder, SectionHeader } from "./WorkspacePanels";

const downloadTools: { id: DownloadOperation; label: string }[] = [
  { id: "download-video", label: "Video" },
  { id: "download-audio", label: "Audio" },
  { id: "download-thumbnail", label: "Thumbnail" },
  { id: "download-subtitle", label: "Subtitles" },
];

export default function DownloadPage({
  url, setUrl, probe, setProbe, resolution, setResolution, mode, setMode, videoFormat, setVideoFormat, audioFormat, setAudioFormat, subtitleLanguage, setSubtitleLanguage, playlist, setPlaylist, busy, settings, settingsReady, selectOutput, checkDownload, submitDownload, showError,
}: {
  url: string;
  setUrl: (url: string) => void;
  probe: DownloadProbe | null;
  setProbe: (probe: DownloadProbe | null) => void;
  resolution: string;
  setResolution: (resolution: string) => void;
  mode: DownloadOperation;
  setMode: (mode: DownloadOperation) => void;
  videoFormat: string;
  setVideoFormat: (format: string) => void;
  audioFormat: string;
  setAudioFormat: (format: string) => void;
  subtitleLanguage: string;
  setSubtitleLanguage: (language: string) => void;
  playlist: boolean;
  setPlaylist: (playlist: boolean) => void;
  busy: string | null;
  settings: Settings;
  settingsReady: boolean;
  selectOutput: (current: string) => void;
  checkDownload: () => void;
  submitDownload: (event: FormEvent) => void;
  showError: (error: unknown) => void;
}) {
  return (
    <>
      <SectionHeader title="Download media" description="Save YouTube media you own or have permission to download." />
      <form className="panel settings-panel" onSubmit={submitDownload}>
        <div className="panel-heading"><h2>YouTube download</h2><Download size={18} /></div>
        <div className="config-body">
          <label className="field">
            <span>YouTube URL</span>
            <input type="url" required placeholder="https://www.youtube.com/watch?v=…" value={url}
              onChange={(event) => { setUrl(event.target.value); setProbe(null); setResolution(""); }}
              disabled={busy === "probe"} />
          </label>
          <div className="tools compact-tools" role="group" aria-label="Download type">
            {downloadTools.map(({ id, label }) => (
              <button key={id} type="button" className={`tool ${mode === id ? "selected" : ""}`} aria-pressed={mode === id} onClick={() => setMode(id)}>{label}</button>
            ))}
          </div>
          {mode === "download-video" && (
            <>
              <ChoicePicker label="Container" value={videoFormat} choices={namedChoices(["mp4", "mkv"])}
                onChange={(value) => { setVideoFormat(value); setResolution(""); }} />
              <ChoicePicker key={videoFormat} label="Resolution" value={resolution} onChange={setResolution}
                choices={[{ value: "", label: "Best available" }, ...(probe?.choices ?? [])
                  .filter((item) => item.container === videoFormat).map(({ height }) => ({ value: String(height), label: `${height}p` }))]} />
              <div className="flex flex-wrap items-center gap-3">
                <button className="button secondary compact" type="button" disabled={!url.trim() || busy !== null} onClick={checkDownload}>
                  <RefreshCw size={15} /> {busy === "probe" ? "Checking…" : "Check available resolutions"}
                </button>
                {busy === "probe" && <button type="button" className="button secondary compact" onClick={() => void backend.cancelProbe().catch(showError)}>Cancel check</button>}
                {probe?.title && <p className="helper">{probe.title}</p>}
              </div>
              {playlist && <p className="helper">Resolutions come from the first playlist video. A later video without the selected format fails at that resolution.</p>}
            </>
          )}
          {mode === "download-audio" && (
            <ChoicePicker label="Audio format" value={audioFormat}
              choices={namedChoices(["mp3", "m4a", "opus", "wav", "flac"])} onChange={setAudioFormat} />
          )}
          {mode === "download-subtitle" && (
            <label className="field"><span>Subtitle language</span><input required value={subtitleLanguage} onChange={(event) => setSubtitleLanguage(event.target.value)} placeholder="en" maxLength={20} /></label>
          )}
          <label className="check-field">
            <input type="checkbox" checked={playlist} disabled={busy === "probe"} onChange={(event) => { setPlaylist(event.target.checked); setProbe(null); setResolution(""); }} /> Download full playlist
          </label>
          <OutputFolder value={settings.outputDir} disabled={busy !== null || !settingsReady} onChange={selectOutput} />
          <button className="button primary" disabled={!url.trim() || !settings.outputDir || busy !== null}><Download size={17} /> {busy === "enqueue" ? "Adding to queue…" : "Queue download"}</button>
        </div>
      </form>
    </>
  );
}
