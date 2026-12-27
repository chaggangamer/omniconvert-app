import { Download, File, FolderOpen, RefreshCw } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { backend, type Job } from "./backend";

const jobStatusLabels = {
  queued: "Queued", running: "Running", completed: "Completed", failed: "Failed", cancelled: "Cancelled",
};

export const isActive = (job: Job) => job.status === "queued" || job.status === "running";

function ResultThumbnail({ path, fallback }: { path: string; fallback: ReactNode }) {
  const [source, setSource] = useState("");
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    if (/\.(png|jpe?g|webp)$/i.test(path)) {
      void backend.resultThumbnail(path).then((bytes) => {
        if (!active || !bytes.length) return;
        let binary = "";
        for (let start = 0; start < bytes.length; start += 8192) {
          binary += String.fromCharCode(...bytes.slice(start, start + 8192));
        }
        const mime = /\.png$/i.test(path) ? "png" : /\.webp$/i.test(path) ? "webp" : "jpeg";
        setSource(`data:image/${mime};base64,${btoa(binary)}`);
      }).catch(() => {
        if (active) setFailed(true);
      });
    }
    return () => { active = false; };
  }, [path, attempt]);

  if (failed) {
    return (
      <button type="button" className="icon-button relative" title="Preview failed. Retry."
        aria-label="Retry result preview" onClick={() => { setFailed(false); setAttempt((previous) => previous + 1); }}>
        {fallback}<RefreshCw size={12} className="absolute bottom-0 right-0" />
      </button>
    );
  }
  return source ? <img className="result-thumb" alt="" src={source} onError={() => { setSource(""); setFailed(true); }} /> : fallback;
}

export default function JobList({ jobs, busy, onAction, onOpenOutput, onOpenResult, empty }: {
  jobs: Job[];
  busy: string | null;
  onAction: (id: string, action: "cancel" | "retry" | "repeat") => void;
  onOpenOutput: (path: string) => void;
  onOpenResult: (path: string) => void;
  empty: ReactNode;
}) {
  if (!jobs.length) return <div className="panel">{empty}</div>;
  return (
    <div className="panel job-list">
      {jobs.map((job) => {
        const Icon = job.operation.startsWith("download") ? Download : File;
        const progress = typeof job.progress === "number" ? Math.min(100, Math.max(0, job.progress)) : null;
        return (
          <article className="job" key={job.id}>
            <div className="job-main">
              <div className="file-icon">{job.outputs[0] ? <ResultThumbnail key={job.outputs[0]} path={job.outputs[0]} fallback={<Icon size={20} />} /> : <Icon size={20} />}</div>
              <div className="min-w-0 flex-1">
                <h3 className="truncate" title={job.label}>{job.label}</h3>
                <div className="job-meta">
                  <span className={`status ${job.status}`}>{jobStatusLabels[job.status]}</span>
                  <time dateTime={new Date(job.createdAt).toISOString()}>{new Date(job.createdAt).toLocaleString()}</time>
                  {job.speed && <span>{job.speed}</span>}
                  {job.eta && <span>ETA {job.eta}</span>}
                </div>
              </div>
              {isActive(job) && <button disabled={busy !== null} className="button secondary compact" onClick={() => onAction(job.id, "cancel")}>Cancel</button>}
              {job.status === "completed" && <button type="button" disabled={busy !== null} className="button secondary compact" onClick={() => onAction(job.id, "repeat")}>Run again</button>}
              {(job.status === "failed" || job.status === "cancelled") && (
                <button disabled={busy !== null} className="button secondary compact" onClick={() => onAction(job.id, "retry")}>
                  <RefreshCw size={14} /> Retry
                </button>
              )}
            </div>
            {job.status === "running" && (
              <div className="job-progress">
                <progress value={progress ?? undefined} max={100} aria-label={`Progress for ${job.label}`} />
                <span>{progress === null ? "Processing" : `${progress.toFixed(0)}%`}</span>
              </div>
            )}
            {job.warning && <p className="helper warning">{job.warning}</p>}
            {job.error && <p className="job-error">{job.error}</p>}
            {!!job.outputs.length && (
              <div className="job-output">
                <div className="flex flex-wrap gap-2">
                  {job.outputs.length === 1 && <button type="button" className="button secondary compact" disabled={busy !== null} onClick={() => onOpenResult(job.outputs[0])}>Open result</button>}
                  <button type="button" className="button secondary compact" disabled={busy !== null} onClick={() => onOpenOutput(job.outputs[0])}><FolderOpen size={15} /> Open output folder</button>
                </div>
                {job.outputs.length === 1 ? <p className="output-path">{job.outputs[0]}</p> : (
                  <details>
                    <summary>{job.outputs.length} output files</summary>
                    <ul>{job.outputs.map((file) => <li key={file}><button type="button" className="button secondary compact" disabled={busy !== null} onClick={() => onOpenResult(file)}>Open result</button> {file}</li>)}</ul>
                  </details>
                )}
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}
