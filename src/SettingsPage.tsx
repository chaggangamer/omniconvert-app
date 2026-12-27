import ChoicePicker from "./ChoicePicker";
import { FolderOpen, RefreshCw } from "lucide-react";
import { backend, type Dependency, type Diagnostics, type Settings } from "./backend";
import WatchFolder from "./WatchFolder";
import { OutputFolder, SectionHeader } from "./WorkspacePanels";

export default function SettingsPage({
  t, language, setLanguage, accent, setAccent, settings, settingsReady, busy, runAction, saveSettings, selectOutput, openOutput, diagnostics, scanning, showError, refreshDiagnostics, dependencies, installing, installUpdate, setInstallUpdate, setInstalling, setNotice,
}: {
  t: (text: string) => string;
  language: "en" | "hi";
  setLanguage: (language: "en" | "hi") => void;
  accent: string;
  setAccent: (accent: string) => void;
  settings: Settings;
  settingsReady: boolean;
  busy: string | null;
  runAction: (key: string, action: () => Promise<void>) => Promise<void>;
  saveSettings: (settings: Settings) => Promise<void>;
  selectOutput: (current: string) => void;
  openOutput: (path: string) => void;
  diagnostics: Diagnostics | null;
  scanning: boolean;
  showError: (error: unknown) => void;
  refreshDiagnostics: () => Promise<void>;
  dependencies: Dependency[];
  installing: string | null;
  installUpdate: string;
  setInstallUpdate: (message: string) => void;
  setInstalling: (id: string | null) => void;
  setNotice: (message: string) => void;
}) {
  return (
    <>
      <SectionHeader title="Settings" description="Manage appearance, the output folder and native engines." />
      <div className="settings-grid">
        <section className="panel">
          <div className="panel-heading"><h2>Preferences</h2></div>
          <div className="config-body">
            <ChoicePicker label={t("Appearance")} value={settings.theme}
              choices={["system", "dark", "light"].map((id) => ({ value: id, label: t(id[0].toUpperCase() + id.slice(1)) }))}
              disabled={busy !== null || !settingsReady}
              onChange={(theme) => void runAction("theme", () => saveSettings({ ...settings, theme: theme as Settings["theme"] }))} />
            <ChoicePicker label={t("Language")} value={language}
              choices={[{ value: "en", label: "English" }, { value: "hi", label: "हिन्दी" }]}
              onChange={(value) => setLanguage(value === "hi" ? "hi" : "en")} />
            <ChoicePicker label={t("Accent color")} value={accent}
              choices={[{ value: "violet", label: "Indigo" }, { value: "blue", label: "Blue" }, { value: "teal", label: "Teal" }]}
              onChange={setAccent} />
            <OutputFolder value={settings.outputDir} disabled={busy !== null || !settingsReady} onChange={selectOutput} />
            {settings.outputDir && <button className="button secondary compact" disabled={busy !== null} onClick={() => openOutput(settings.outputDir)}><FolderOpen size={15} /> Open output folder</button>}
            {diagnostics && (
              <dl className="runtime-details">
                <div><dt>Version</dt><dd>{diagnostics.version}</dd></div>
                <div><dt>Platform</dt><dd>{diagnostics.platform}</dd></div>
                <div><dt>App data</dt><dd>{diagnostics.dataDir}</dd></div>
                <div><dt>Engine folder</dt><dd>{diagnostics.engineDir}</dd></div>
                {diagnostics.storageError && <div role="status" className="helper warning"><dt>Storage error</dt><dd>{diagnostics.storageError}</dd></div>}
              </dl>
            )}
          </div>
        </section>
        <WatchFolder initialOutput={settings.outputDir} onError={showError} />
        <section className="panel">
          <div className="panel-heading">
            <h2>Dependency diagnostics</h2>
            <button className="button secondary compact" disabled={busy !== null || scanning} onClick={() => void runAction("scan", refreshDiagnostics)}>
              <RefreshCw size={15} /> {scanning ? "Checking…" : "Rescan"}
            </button>
          </div>
          {dependencies.length === 0 ? <p role="status" className="config-body helper">{scanning ? "Checking for engines…" : "No engine results. Use Rescan to check again."}</p> : (
            <ul className="dependency-list">
              {dependencies.map((dependency) => (
                <li key={dependency.id}>
                  <div className="min-w-0">
                    <h3>{dependency.label}</h3>
                    {dependency.path && <p className="path" title={dependency.path}>{dependency.path}</p>}
                    {dependency.detail && <p className="path" title={dependency.detail}>{dependency.detail}</p>}
                  </div>
                  <span className={`status ${dependency.installed ? "completed" : "failed"}`}>{{ found: "Detected", missing: "Missing", "probe-failed": "Check failed", "timed-out": "Timed out", rejected: "Rejected" }[dependency.probe.status]}</span>
                  {installing === dependency.id ? (
                    <div>
                      <p className="helper" role="status">{installUpdate}</p>
                      <button className="button secondary compact" onClick={() => void backend.cancelInstall(dependency.id).then(() => setInstallUpdate("Cancelling…")).catch(showError)}>Cancel install</button>
                    </div>
                  ) : !dependency.installed && dependency.installable && (
                    <button className="button secondary compact" disabled={installing !== null} onClick={() => {
                      setInstalling(dependency.id);
                      setInstallUpdate("Starting installation…");
                      void backend.install(dependency.id).then((result) => {
                        setNotice(result.detail ?? `${result.label} detected.`);
                      }).catch(showError).then(refreshDiagnostics).catch(showError).finally(() => setInstalling(null));
                    }}>Install</button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
