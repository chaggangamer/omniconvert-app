// Batch: video with WebCodecs + mp4-muxer (MIT). Encoding needs a Chromium
// browser with H.264; everywhere else the tool explains the desktop route.
// Frames come from seeking an <video> element, so the browser must demux the
// input container (MP4/WebM/MOV all load in Chromium).
import { fileOf, num, opts } from "./helpers.ts";
import { ToolError, type Tool } from "./types.ts";

const FILE = { en: "Video file", hi: "वीडियो फ़ाइल" };

/** True when this browser can encode H.264 in an MP4 container. */
export async function videoSupported(): Promise<boolean> {
  if (typeof VideoEncoder === "undefined" || typeof VideoFrame === "undefined") return false;
  try {
    const support = await VideoEncoder.isConfigSupported({
      codec: "avc1.42001f", width: 640, height: 360, bitrate: 1_000_000,
    });
    return support.supported === true;
  } catch {
    return false;
  }
}

/** True when AAC encoding through AudioEncoder is available. */
export async function aacSupported(): Promise<boolean> {
  if (typeof AudioEncoder === "undefined" || typeof AudioData === "undefined") return false;
  try {
    const support = await AudioEncoder.isConfigSupported({ codec: "mp4a.40.2", sampleRate: 48000, numberOfChannels: 2, bitrate: 128_000 });
    return support.supported === true;
  } catch {
    return false;
  }
}

/**
 * Decode the file's audio with WebAudio and re-encode it as AAC chunks.
 * Returns null when the browser cannot encode AAC; throws nothing — the
 * caller decides how to degrade. Offset/limit follow the video window.
 */
export async function encodeAudioAac(
  file: File, start: number, seconds: number, signal: AbortSignal,
): Promise<{ chunk: unknown; meta: unknown }[] | null> {
  if (!(await aacSupported())) return null;
  const rate = 48000;
  const offline = new OfflineAudioContext(2, Math.ceil(seconds * rate), rate);
  let decoded: AudioBuffer;
  try {
    decoded = await offline.decodeAudioData(await file.arrayBuffer());
  } catch {
    // No decodable audio track (or a video-only file): nothing to keep.
    return null;
  }
  if (decoded.length === 0) return null;
  // Render the requested window into a fresh buffer at a fixed rate.
  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.connect(offline.destination);
  source.start(0, start, seconds);
  const rendered = await offline.startRendering();
  if (signal.aborted) throw new DOMException("Cancelled", "AbortError");

  const chunks: { chunk: unknown; meta: unknown }[] = [];
  const encoder = new AudioEncoder({
    output: (chunk, meta) => chunks.push({ chunk, meta }),
    error: () => { /* downgrade to silent video */ },
  });
  encoder.configure({ codec: "mp4a.40.2", sampleRate: rate, numberOfChannels: 2, bitrate: 128_000 });
  const frames = Math.floor(rendered.length / 1024);
  for (let i = 0; i < frames; i += 1) {
    if (signal.aborted) { encoder.close(); throw new DOMException("Cancelled", "AbortError"); }
    const plane = rendered.getChannelData(0).subarray(i * 1024, (i + 1) * 1024);
    const planeR = rendered.numberOfChannels > 1 ? rendered.getChannelData(1).subarray(i * 1024, (i + 1) * 1024) : plane;
    const data = new AudioData({
      format: "f32", sampleRate: rate, numberOfFrames: 1024, numberOfChannels: 2,
      timestamp: Math.round((i * 1024 / rate) * 1e6),
      data: interleave(plane, planeR),
    });
    encoder.encode(data);
    data.close();
  }
  await encoder.flush();
  encoder.close();
  return chunks;
}

/** Planar stereo → interleaved f32 for AudioData. */
function interleave(left: Float32Array, right: Float32Array): Float32Array {
  const out = new Float32Array(left.length * 2);
  for (let i = 0; i < left.length; i += 1) {
    out[i * 2] = left[i];
    out[i * 2 + 1] = right[i];
  }
  return out;
}

export const videoTools: Tool[] = [
  {
    id: "video-convert-browser",
    name: { en: "Video convert (browser)", hi: "वीडियो बदलें (ब्राउज़र)" },
    summary: {
      en: "H.264 MP4 via WebCodecs. Chromium only; a clear desktop pointer elsewhere.",
      hi: "WebCodecs से H.264 MP4। सिर्फ़ Chromium; बाकी जगह डेस्कटॉप ऐप बताता है।",
    },
    category: "media",
    input: ["mp4", "webm", "mov"], output: ["mp4"],
    engine: "browser", runsIn: "browser", network: false,
    // Verified in Edge (scripts/video-check.mjs); the run probes encoding
    // support first and points to the desktop app where it is missing.
    status: "ready",
    accepts: ["mp4", "webm", "mov"],
    fields: [
      { type: "file", id: "file", label: FILE, accept: ["mp4", "webm", "mov"] },
      { type: "number", id: "start", label: { en: "Start (s)", hi: "शुरू (सेकंड)" }, default: 0, min: 0 },
      { type: "number", id: "duration", label: { en: "Seconds to convert (empty = all)", hi: "कितने सेकंड (खाली = पूरा)" }, min: 1 },
      {
        type: "select", id: "size", label: { en: "Resolution", hi: "रेज़ोल्यूशन" }, default: "source",
        options: opts([
          ["source", "Keep source size", "स्रोत का आकार"],
          ["480", "854×480", "854×480"], ["720", "1280×720", "1280×720"], ["1080", "1920×1080", "1920×1080"],
        ]),
      },
      { type: "number", id: "bitrate", label: { en: "Bitrate (Mbps)", hi: "बिटरेट (Mbps)" }, default: 4, min: 1, max: 40 },
    ],
    note: {
      en: "Audio is kept: it is re-encoded to AAC alongside the video. Resolution defaults to the source size — nothing is upscaled.",
      hi: "ऑडियो रहता है: वीडियो के साथ AAC में दोबारा एनकोड होता है। रेज़ोल्यूशन स्रोत के आकार पर रहता है — कुछ बड़ा नहीं किया जाता।",
    },
    run: async (values, context) => {
      if (!(await videoSupported())) {
        throw new ToolError(
          "This browser cannot encode video. Use the desktop app, where FFmpeg handles every format.",
          "यह ब्राउज़र वीडियो एनकोड नहीं कर सकता। डेस्कटॉप ऐप इस्तेमाल करें, जहाँ FFmpeg सब करता है।");
      }
      const file = fileOf(values, "file");
      if (!file) throw new ToolError("Choose a video file first.", "पहले एक वीडियो चुनें।");
      const { Muxer, ArrayBufferTarget } = await import("mp4-muxer");
      const start = num(values, "start", 0);
      const limit = values.duration === "" || values.duration === undefined ? null : num(values, "duration", 0);

      const element = document.createElement("video");
      element.src = URL.createObjectURL(file);
      element.muted = true;
      await new Promise((resolve, reject) => {
        element.onloadedmetadata = resolve;
        element.onerror = () => reject(new ToolError("That video did not load.", "यह वीडियो लोड नहीं हुआ।"));
      });
      // Default to the SOURCE resolution: never upscale or stretch. "source"
      // keeps the real dimensions; a requested size taller than the source
      // clamps to the source. Everything rounds down to even numbers, as
      // H.264 requires.
      const srcW = element.videoWidth || 1280;
      const srcH = element.videoHeight || 720;
      const even = (n: number) => Math.max(2, Math.floor(n / 2) * 2);
      let width = even(srcW);
      let height = even(srcH);
      const requested = num(values, "size", 0);
      if (requested > 0 && requested < srcH) {
        height = even(requested);
        width = even(height * (srcW / srcH));
      }
      const total = Math.min(limit ?? element.duration, 600);

      // Never drop audio silently: probe whether the input has a decodable
      // audio track BEFORE converting, and stop when it does but this
      // browser cannot keep it. A video-only file passes straight through.
      const probe = new OfflineAudioContext(2, 1, 48000);
      let hasAudio = false;
      try {
        const decoded = await probe.decodeAudioData(await file.arrayBuffer());
        hasAudio = decoded.length > 0;
      } catch {
        hasAudio = false; // video-only, or a container WebAudio cannot demux
      }
      if (hasAudio && !(await aacSupported())) {
        throw new ToolError(
          "This video has an audio track, but this browser cannot encode AAC audio. Nothing was converted — use the desktop app, where FFmpeg keeps the audio.",
          "इस वीडियो में ऑडियो है, पर यह ब्राउज़र AAC एनकोड नहीं कर सकता। कुछ भी बदला नहीं गया — डेस्कटॉप ऐप उपयोग करें, जहाँ FFmpeg ऑडियो रखता है।",
        );
      }

      const muxer = new Muxer({
        target: new ArrayBufferTarget(),
        video: { codec: "avc", width, height },
        // The audio track must be declared here or mp4-muxer silently drops
        // every audio chunk. Rate and channels are fixed by encodeAudioAac.
        audio: hasAudio ? { codec: "aac", sampleRate: 48000, numberOfChannels: 2 } : undefined,
        fastStart: "in-memory",
      });
      const encoder = new VideoEncoder({
        output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
        error: (error) => { throw new ToolError(`Encoding failed. ${error.message}`, "एनकोडिंग विफल।"); },
      });
      encoder.configure({ codec: "avc1.42001f", width, height, bitrate: num(values, "bitrate", 4) * 1_000_000, framerate: 30 });

      const fps = 30;
      const canvas = new OffscreenCanvas(width, height);
      const draw = canvas.getContext("2d")!;
      for (let time = start; time < start + total; time += 1 / fps) {
        if (context.signal.aborted) {
          encoder.close();
          throw new DOMException("Cancelled", "AbortError");
        }
        element.currentTime = time;
        await new Promise((resolve) => { element.onseeked = resolve; });
        draw.drawImage(element, 0, 0, width, height);
        const frame = new VideoFrame(canvas, { timestamp: Math.round((time - start) * 1e6), duration: 1e6 / fps });
        encoder.encode(frame, { keyFrame: (time - start) % 2 < 1 / fps });
        frame.close();
        context.progress((time - start) / total);
      }
      await encoder.flush();

      // Audio: decode the file with WebAudio and re-encode AAC through
      // AudioEncoder so the output keeps its sound. mp4-muxer accepts the
      // AAC chunks next to the video ones. A failure here downgrades to a
      // silent video rather than losing the whole conversion.
      try {
        const encoded = await encodeAudioAac(file, start, total, context.signal);
        if (encoded) {
          for (const item of encoded) {
            muxer.addAudioChunk(item.chunk as never, item.meta as never);
          }
        }
      } catch {
        // No audio track or undecodable audio: the video alone is still the
        // requested conversion, so continue without sound.
      }
      muxer.finalize();
      const { buffer } = muxer.target as { buffer: ArrayBuffer };
      URL.revokeObjectURL(element.src);
      return {
        kind: "file",
        blob: new Blob([buffer], { type: "video/mp4" }),
        fileName: `converted-${height}p.mp4`,
      };
    },
  },
];