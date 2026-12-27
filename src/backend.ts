import { invoke } from "@tauri-apps/api/core";

type FileKind = "image" | "video" | "audio" | "subtitle" | "pdf" | "document" | "spreadsheet" | "ebook" | "archive" | "unknown";

export interface FileInfo {
  path: string;
  name: string;
  format: string;
  kind: FileKind;
  outputs: string[];
}

export type LocalOperation = "convert" | "compress" | "resize" | "strip-metadata" | "pdf-merge" | "pdf-split" | "video-concat" | "archive";
export type DownloadOperation = "download-video" | "download-audio" | "download-thumbnail" | "download-subtitle";
export type Hardware = "software" | "nvenc" | "qsv" | "amf";

export interface MediaOptions {
  preset?: string;
  codec?: string;
  crf?: number;
  bitrate?: number;
  audioBitrate?: number;
  audioTrack?: number;
  subtitleTrack?: number;
  subtitleFile?: string;
  burnSubtitles?: boolean;
  watermark?: string;
  sampleRate?: number;
  channels?: number;
  normalize?: boolean;
  start?: number;
  duration?: number;
  fps?: number;
  aspect?: string;
  pixelFormat?: string;
  crop?: [number, number, number, number];
  rotate?: number;
  flip?: string;
  speed?: number;
  toneMap?: boolean;
  twoPass?: boolean;
  targetMib?: number;
}

export interface ConversionCapabilities {
  operations: LocalOperation[];
  formats: string[];
  defaults: string[];
  hardwareFormats: string[];
  metadata: boolean;
  advancedMedia: boolean;
  error: string | null;
}

export interface JobOptions {
  operation: LocalOperation | DownloadOperation;
  format?: string;
  quality?: number;
  width?: number;
  height?: number;
  stripMetadata?: boolean;
  dpi?: number;
  pdfPages?: string;
  namingTemplate?: string;
  media?: MediaOptions;
  hardware?: Hardware;
  url?: string;
  playlist?: boolean;
  resolution?: number;
  subtitleLanguage?: string;
}

interface JobRequest {
  inputs: string[];
  options: JobOptions;
  outputDir?: string;
}

export interface Job {
  id: string;
  label: string;
  status: "queued" | "running" | "completed" | "failed" | "cancelled";
  operation: JobOptions["operation"];
  progress: number | null;
  speed: string | null;
  eta: string | null;
  error: string | null;
  warning?: string | null;
  outputs: string[];
  createdAt: number;
  finishedAt: number | null;
}

export interface Settings {
  outputDir: string;
  theme: "system" | "light" | "dark";
}

type ProbeStatus = "missing" | "found" | "probe-failed" | "timed-out" | "rejected";

export interface Dependency {
  id: string;
  label: string;
  installed: boolean;
  path: string | null;
  installable: boolean;
  probe: { status: ProbeStatus; detail?: string };
  detail: string | null;
}

export interface DownloadProbe {
  title: string;
  formats: { height: number | null; ext: string; vcodec: string; acodec: string; hasDrm: boolean | null }[];
  choices: { container: string; height: number }[];
}

export interface WatchRule { folder: string; output: string; format: string }

export interface Diagnostics {
  dataDir: string;
  engineDir: string;
  storageError: string | null;
  startupNotice: string | null;
  platform: string;
  version: string;
}

export const backend = {
  inspectFiles: (paths: string[]) => invoke<FileInfo[]>("inspect_files", { paths, allowUnknown: true }),
  conversionCapabilities: (paths: string[], operation: LocalOperation) => invoke<ConversionCapabilities>("conversion_capabilities", { paths, operation }),
  listJobs: () => invoke<Job[]>("list_jobs"),
  enqueue: (request: JobRequest) => invoke<Job>("enqueue", { request }),
  cancel: (id: string) => invoke<void>("cancel_job", { id }),
  repeat: (id: string) => invoke<Job>("repeat_job", { id }),
  retry: (id: string) => invoke<Job>("retry_job", { id }),
  settings: () => invoke<Settings>("get_settings"),
  saveSettings: (settings: Settings) => invoke<Settings>("save_settings", { settings }),
  dependencies: () => invoke<Dependency[]>("list_dependencies"),
  installProgress: (id: string) => invoke<string | null>("install_progress", { id }),
  cancelInstall: (id: string) => invoke<void>("cancel_install", { id }),
  install: (id: string) => invoke<Dependency>("install_dependency", { id }),
  cancelProbe: () => invoke<void>("cancel_probe"),
  probe: (url: string, playlist: boolean) => invoke<DownloadProbe>("probe_download", { url, playlist }),
  clearHistory: () => invoke<void>("clear_history"),
  openOutputFolder: (path: string) => invoke<void>("open_output_folder", { path }),
  previewMedia: (request: JobRequest) => invoke<string[][]>("preview_media", { request }),
  watchRule: () => invoke<WatchRule | null>("watch_rule"),
  saveWatch: (rule: WatchRule | null) => invoke<WatchRule | null>("save_watch", { rule }),
  openResult: (path: string) => invoke<void>("open_result", { path }),
  resultThumbnail: (path: string) => invoke<number[]>("result_thumbnail", { path }),
  diagnostics: () => invoke<Diagnostics>("get_diagnostics"),
};
