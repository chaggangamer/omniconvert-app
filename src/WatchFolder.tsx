import { useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { OutputFolder } from "./WorkspacePanels";
import { backend, type WatchRule } from "./backend";

export default function WatchFolder({ initialOutput, onError }: { initialOutput: string; onError: (error: unknown) => void }) {
  const [active, setActive] = useState<WatchRule | null>(null);
  const [folder, setFolder] = useState("");
  const [output, setOutput] = useState("");
  const [format, setFormat] = useState("png");

  useEffect(() => {
    void backend.watchRule().then((rule) => {
      setActive(rule);
      if (rule) {
        setFolder(rule.folder);
        setOutput(rule.output);
        setFormat(rule.format);
      }
    }).catch(onError);
  }, [onError]);

  const browse = async (setPath: (value: string) => void) => {
    try {
      const path = await open({ directory: true });
      if (typeof path === "string") setPath(path);
    } catch (error) {
      onError(error);
    }
  };

  return (
    <section className="panel">
      <div className="panel-heading"><h2>Watch folder</h2><span>{active ? "Active while app is open" : "Inactive"}</span></div>
      <form className="config-body" onSubmit={(event) => {
        event.preventDefault();
        void backend.saveWatch({ folder, output: output || initialOutput, format }).then(setActive).catch(onError);
      }}>
        <OutputFolder label="Watch source folder" value={folder} disabled={false} onChange={() => void browse(setFolder)} />
        <OutputFolder label="Watch output folder" value={output || initialOutput} disabled={false} onChange={() => void browse(setOutput)} />
        <label className="field"><span>Target format for new files</span><input required value={format} maxLength={8} onChange={(event) => setFormat(event.target.value)} /></label>
        <button className="button primary" disabled={!folder || !(output || initialOutput)}>Save rule</button>
        {active && <button className="button secondary" type="button" onClick={() => void backend.saveWatch(null).then(setActive).catch(onError)}>Stop watching</button>}
      </form>
    </section>
  );
}
