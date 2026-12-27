import {
  ArrowDown, ArrowUp, File, FileArchive, FileAudio, FileImage, FileText, FileVideo, Plus, Table2, Upload, X,
} from "lucide-react";
import type { Dispatch, RefObject, SetStateAction } from "react";
import type { FileInfo, LocalOperation } from "./backend";

const fileIcons = {
  image: FileImage, video: FileVideo, audio: FileAudio, subtitle: FileText, pdf: FileText,
  document: FileText, spreadsheet: Table2, ebook: FileText, archive: FileArchive, unknown: File,
};

export default function SourceFiles({ t, files, dragging, inspecting, selectFiles, operation, moveFile, setFiles, browseButton }: {
  t: (text: string) => string;
  browseButton: RefObject<HTMLButtonElement | null>;
  files: FileInfo[];
  dragging: boolean;
  inspecting: boolean;
  selectFiles: () => Promise<void>;
  operation: LocalOperation;
  moveFile: (index: number, direction: -1 | 1) => void;
  setFiles: Dispatch<SetStateAction<FileInfo[]>>;
}) {
  return (
    <section aria-label="Selected files" className="panel files-panel">
      <div className="panel-heading"><h2>{t("Source files")}</h2><span>{files.length} selected</span></div>
      <div className={`drop-zone ${dragging ? "dragging" : ""}`}>
        <div className="upload-icon"><Upload size={26} strokeWidth={1.65} /></div>
        <h3>{t(dragging ? "Drop files here" : "Drag and drop files")}</h3>
        <p>Images, video, audio, documents, ebooks and archives</p>
        <button ref={browseButton} className="button secondary" disabled={inspecting} type="button" onClick={() => void selectFiles()}>
          <Plus size={17} />{inspecting ? "Checking files…" : t("Browse files")}
        </button>
      </div>
      {!!files.length && (
        <ul className="file-list">
          {files.map((file, index) => {
            const Icon = fileIcons[file.kind] ?? File;
            return (
              <li key={file.path}>
                <div className="file-icon"><Icon size={19} /></div>
                <span title={file.path}>{file.name}</span><small>{file.kind === "unknown" ? "Unrecognized" : file.format.toUpperCase()}</small>
                {(operation === "pdf-merge" || operation === "video-concat") && (
                  <>
                    <button type="button" className="icon-button" disabled={index === 0} aria-label={`Move ${file.name} up`} onClick={() => moveFile(index, -1)}><ArrowUp size={16} /></button>
                    <button type="button" className="icon-button" disabled={index === files.length - 1} aria-label={`Move ${file.name} down`} onClick={() => moveFile(index, 1)}><ArrowDown size={16} /></button>
                  </>
                )}
                <button type="button" className="icon-button" aria-label={`Remove ${file.name}`} onClick={() => setFiles((current) => current.filter((item) => item.path !== file.path))}><X size={17} /></button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
