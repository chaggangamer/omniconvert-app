// Pure drop-flow logic for the donut picker: the per-type preset map and the
// choice list it feeds. No DOM and no React, so the unit suite runs it
// directly. Lives with the lane-2 desktop UX code on purpose.
import { sniff } from "../lib/sniff.ts";
import { routeFile } from "../ui/router.ts";
import type { Tool } from "../tools/types.ts";

/** One choice in the donut ring. */
export type DonutItem = {
  toolId: string;
  /** Output value preselected on the target tool's matching select field. */
  format?: string;
  /** Fixed label, e.g. "JPEG". Without it the component shows the tool name. */
  label?: string;
};

type Preset = DonutItem;

const IMAGE: Preset[] = [
  { toolId: "image-convert", label: "PNG", format: "png" },
  { toolId: "image-convert", label: "JPEG", format: "jpg" },
  { toolId: "image-convert", label: "WebP", format: "webp" },
  { toolId: "image-pdf", label: "PDF" },
];
const AUDIO: Preset[] = [{ toolId: "audio-convert" }];
const VIDEO: Preset[] = [
  { toolId: "video-audio" },
  { toolId: "video-convert-browser", label: "720p MP4", format: "720" },
  { toolId: "video-convert-browser", label: "1080p MP4", format: "1080" },
];

const PRESETS: Record<string, Preset[]> = {};
for (const ext of ["png", "jpg", "jpeg", "webp", "gif", "bmp"]) PRESETS[ext] = IMAGE;
for (const ext of ["mp3", "wav", "ogg", "flac", "m4a", "aac"]) PRESETS[ext] = AUDIO;
for (const ext of ["mp4", "webm", "mov"]) PRESETS[ext] = VIDEO;

/** The presets registered for one extension, or an empty list. */
export function presetFor(ext: string | null): Preset[] {
  return ext ? PRESETS[ext.toLowerCase().replace(/^\./, "")] ?? [] : [];
}

/** The file's type from its magic bytes, like the auto-route reads it. */
export async function sniffedExt(file: { slice: File["slice"] }): Promise<string | null> {
  try {
    const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
    return sniff(head)?.ext ?? null;
  } catch {
    return null;
  }
}

/**
 * The donut choices for one dropped file: the type's presets first, then the
 * auto-routed tool page (unless a preset already opens it), then enough other
 * ready tools that accept the type to fill the ring.
 */
export function donutItems(list: Tool[], ext: string | null, name: string): DonutItem[] {
  const items: DonutItem[] = [];
  const presetToolIds = new Set<string>();
  for (const preset of presetFor(ext)) {
    if (list.some((tool) => tool.id === preset.toolId)) {
      items.push(preset);
      presetToolIds.add(preset.toolId);
    }
  }
  const declared = (name.split(".").pop() ?? "").toLowerCase();
  const wanted = [...new Set([ext, declared].filter((value): value is string => Boolean(value)))];
  const ready = list.filter((tool) =>
    tool.status === "ready" && tool.accepts?.some((accept) => wanted.includes(accept)));
  const route = routeFile(list, { ext, name });
  // A thin ring gets filled with other ready tools that take the type.
  if (items.length >= 4) return items;
  const ring: (Tool | undefined)[] = [route, ...ready];
  for (const tool of ring) {
    if (items.length >= 6) break;
    if (!tool) continue;
    if (items.some((item) => item.toolId === tool.id)) continue;
    if (presetToolIds.has(tool.id)) continue;
    items.push({ toolId: tool.id });
  }
  return items;
}

/** Preselect one output on the target tool: the first select whose options
 * contain the value takes it as its default. Unknown values change nothing. */
export function applyFormat(tool: Tool | undefined, format?: string): Tool | undefined {
  if (!tool || !format) return tool;
  let matched = false;
  const fields = tool.fields?.map((field) => {
    if (field.type === "select" && field.options.some((option) => option.value === format)) {
      matched = true;
      return { ...field, default: format };
    }
    return field;
  });
  return matched && fields ? { ...tool, fields } : tool;
}
