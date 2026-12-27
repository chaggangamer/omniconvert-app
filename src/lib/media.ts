// Media helpers: image geometry math and a WAV encoder for Web Audio output.
// Canvas and AudioContext calls stay in the tool run functions; this module
// is pure so node --test can cover it.
import { ToolError } from "../tools/types.ts";

export type Fit = "contain" | "cover" | "stretch";

/** Target dimensions after fitting source into a box (null side = keep). */
export function fitInto(
  sourceWidth: number, sourceHeight: number,
  targetWidth: number | null, targetHeight: number | null,
  fit: Fit = "contain",
): { width: number; height: number } {
  if (targetWidth === null && targetHeight === null) {
    return { width: sourceWidth, height: sourceHeight };
  }
  if (fit === "stretch") {
    return { width: targetWidth ?? sourceWidth, height: targetHeight ?? sourceHeight };
  }
  const boxWidth = targetWidth ?? (targetHeight !== null ? sourceWidth * (targetHeight / sourceHeight) : sourceWidth);
  const boxHeight = targetHeight ?? (targetWidth !== null ? sourceHeight * (targetWidth / sourceWidth) : sourceHeight);
  const ratio = fit === "cover"
    ? Math.max(boxWidth / sourceWidth, boxHeight / sourceHeight)
    : Math.min(boxWidth / sourceWidth, boxHeight / sourceHeight);
  return {
    width: Math.max(1, Math.round(sourceWidth * ratio)),
    height: Math.max(1, Math.round(sourceHeight * ratio)),
  };
}

/** The output format a canvas can produce, from the requested one. */
export function canvasMime(requested: string): { mime: string; ext: string } {
  switch (requested) {
    case "jpg": case "jpeg": return { mime: "image/jpeg", ext: "jpg" };
    case "webp": return { mime: "image/webp", ext: "webp" };
    default: return { mime: "image/png", ext: "png" };
  }
}

/** A PCM 16-bit mono/stereo WAV file, from decoded float samples. */
export function encodeWav(channels: Float32Array[], sampleRate: number): Uint8Array {
  const channelCount = channels.length;
  const frames = channels[0]?.length ?? 0;
  const dataBytes = frames * channelCount * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);
  const text = (offset: number, value: string) => {
    for (let index = 0; index < value.length; index += 1) view.setUint8(offset + index, value.charCodeAt(index));
  };
  text(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, channelCount, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channelCount * 2, true);
  view.setUint16(32, channelCount * 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, dataBytes, true);
  let offset = 44;
  for (let frame = 0; frame < frames; frame += 1) {
    for (let channel = 0; channel < channelCount; channel += 1) {
      const sample = Math.max(-1, Math.min(1, channels[channel][frame]));
      view.setInt16(offset, Math.round(sample * 32767), true);
      offset += 2;
    }
  }
  return new Uint8Array(buffer);
}

/** Peak-normalise channels to 0.95 of full scale (no clipping). */
export function normalizePeak(channels: Float32Array[]): Float32Array[] {
  let peak = 0;
  for (const channel of channels) {
    for (const sample of channel) peak = Math.max(peak, Math.abs(sample));
  }
  if (peak === 0) return channels; // silence: nothing to scale
  const gain = 0.95 / peak;
  return channels.map((channel) => channel.map((sample) => sample * gain));
}

/** Slice the decoded channels to a time range (seconds). */
export function trimChannels(
  channels: Float32Array[], sampleRate: number,
  startSeconds: number, endSeconds: number | null,
): Float32Array[] {
  const first = Math.max(0, Math.floor(startSeconds * sampleRate));
  const last = Math.min(channels[0]?.length ?? 0, endSeconds === null ? Infinity : Math.ceil(endSeconds * sampleRate));
  if (last <= first) throw new ToolError("The trimmed range is empty.", "काटने की सीमा खाली है।");
  return channels.map((channel) => channel.slice(first, last));
}
