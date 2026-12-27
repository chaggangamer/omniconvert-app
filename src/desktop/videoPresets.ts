// The desktop UI mirror of the PRESETS table in src-tauri/src/media.rs.
// That table is the enforcing authority: the queue validates every job
// against it, so the ids here must match it exactly. The per-platform caps
// (duration, resolution, size limits) are deliberately NOT duplicated here —
// the backend rejects violations with a message naming the limit.
import type { MediaOptions } from "../backend";

export interface VideoPreset {
  id: string;
  label: string;
  format: string;
  width: number;
  height: number;
  media: MediaOptions;
}

export const videoPresets: VideoPreset[] = [
  { id: "youtube", label: "YouTube", format: "mp4", width: 1920, height: 1080,
    media: { preset: "youtube", codec: "h264", crf: 18, audioBitrate: 192 } },
  { id: "instagram", label: "Instagram", format: "mp4", width: 1080, height: 1920,
    media: { preset: "instagram", codec: "h264", crf: 21, fps: 30, audioBitrate: 128 } },
  { id: "tiktok", label: "TikTok", format: "mp4", width: 1080, height: 1920,
    media: { preset: "tiktok", codec: "h264", crf: 22, fps: 30, audioBitrate: 128 } },
  { id: "x-twitter", label: "X (Twitter)", format: "mp4", width: 1920, height: 1080,
    media: { preset: "x-twitter", codec: "h264", crf: 22, audioBitrate: 128 } },
  { id: "whatsapp", label: "WhatsApp", format: "mp4", width: 1280, height: 720,
    media: { preset: "whatsapp", codec: "h264", crf: 25, audioBitrate: 96 } },
  { id: "discord", label: "Discord (8 MiB target)", format: "mp4", width: 1280, height: 720,
    media: { preset: "discord", codec: "h264", crf: 25, audioBitrate: 96, targetMib: 9 } },
  { id: "web", label: "Web optimized", format: "webm", width: 1920, height: 1080,
    media: { preset: "web", codec: "vp9", crf: 30 } },
  { id: "small", label: "Small file", format: "mp4", width: 640, height: 360,
    media: { preset: "small", codec: "h264", crf: 31, audioBitrate: 64 } },
];
