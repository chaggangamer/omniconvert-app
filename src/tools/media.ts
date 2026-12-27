// Batch: images (Canvas) and audio (Web Audio decode → WAV). Decoding happens
// in the page; large files warn through the runner's memory estimate.
import {
  canvasMime, encodeWav, fitInto, normalizePeak, trimChannels,
} from "../lib/media.ts";
import { isAnimatedGif } from "../lib/gif.ts";
import { safeFileName } from "../lib/sanitize.ts";
import { choice, fileOf, num, opts } from "./helpers.ts";
import { findTool } from "./registry.ts";
import { ToolError, type Input, type Tool } from "./types.ts";

const FILE = { en: "File", hi: "फ़ाइल" };

const IMAGE_ACCEPT = ["jpg", "jpeg", "png", "webp", "gif", "bmp"];
const AUDIO_ACCEPT = ["mp3", "wav", "ogg", "flac", "m4a", "aac"];

const needBitmap = async (file: File): Promise<ImageBitmap> => {
  // Central guard: canvas decoding keeps only a GIF's first frame, so every
  // tool that decodes through here refuses animated GIFs instead of
  // producing a silent still (image-convert has its own, format-specific
  // message and calls this after its own check).
  if (/\.gif$/i.test(file.name) || file.type === "image/gif") {
    if (await isAnimatedGif(file)) {
      throw new ToolError(
        "This GIF is animated, and this tool writes a still image — the animation would be lost. Use a tool that keeps GIF as GIF.",
        "यह GIF एनिमेटेड है, और यह टूल स्थिर चित्र बनाता है — एनिमेशन खो जाएगा। GIF को GIF ही रखने वाले टूल का उपयोग करें।",
      );
    }
  }
  try {
    return await createImageBitmap(file);
  } catch {
    throw new ToolError("This browser cannot decode that image.", "यह ब्राउज़र वह चित्र नहीं खोल सकता।");
  }
};



const imageBlob = (canvas: OffscreenCanvas, mime: string, ext: string, base: string) =>
  canvas.convertToBlob({ type: mime, quality: 0.9 }).then((blob) => ({
    // Callers pass the input file's full name ("photo.png"); strip any
    // extension before appending the output one, so the result is
    // "photo.jpg", never "photo.png.png".
    kind: "file" as const, blob, fileName: `${safeFileName(base).replace(/\.[a-z0-9]+$/i, "")}.${ext}`,
  }) as const);

function needAudioContext(): AudioContext {
  if (typeof AudioContext === "undefined") {
    throw new ToolError("Audio decoding needs a browser.", "ऑडियो डिकोडिंग के लिए ब्राउज़र चाहिए।");
  }
  return new AudioContext({ sampleRate: 48000 });
}

async function decodeToChannels(file: File, signal: AbortSignal) {
  const bytes = await file.arrayBuffer();
  if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
  const decoder = needAudioContext();
  const decoded = await decoder.decodeAudioData(bytes).catch(() => {
    throw new ToolError("This browser cannot decode that audio.", "यह ब्राउज़र वह ऑडियो नहीं खोल सकता।");
  });
  const channels: Float32Array[] = [];
  for (let channel = 0; channel < decoded.numberOfChannels; channel += 1) {
    channels.push(decoded.getChannelData(channel));
  }
  return { channels, sampleRate: decoded.sampleRate, duration: decoded.duration };
}

export const mediaTools: Tool[] = [
  {
    id: "image-convert",
    name: { en: "Image convert", hi: "चित्र बदलें" },
    summary: {
      en: "PNG, JPEG, WebP, GIF, BMP in; PNG, JPEG, WebP out. Resize, rotate, strip metadata.",
      hi: "PNG, JPEG, WebP, GIF, BMP आएँ; PNG, JPEG, WebP जाएँ। आकार, घुमाव, मेटाडेटा हटाएँ।",
    },
    category: "convert",
    input: IMAGE_ACCEPT, output: ["png", "jpg", "webp"],
    engine: "browser", runsIn: "browser", network: false, status: "ready",
    accepts: ["jpg", "jpeg", "png", "webp", "gif", "bmp"],
    fields: [
      { type: "file", id: "file", label: FILE, accept: IMAGE_ACCEPT, multiple: true },
      {
        type: "select", id: "format", label: { en: "Output", hi: "आउटपुट" }, default: "png",
        options: opts([["png", "PNG", "PNG"], ["jpg", "JPEG", "JPEG"], ["webp", "WebP", "WebP"]]),
      },
      { type: "number", id: "width", label: { en: "Width (px, empty = keep)", hi: "चौड़ाई (px, खाली = जैसा है)" }, min: 1 },
      { type: "number", id: "height", label: { en: "Height (px, empty = keep)", hi: "ऊँचाई (px, खाली = जैसा है)" }, min: 1 },
      {
        type: "select", id: "fit", label: { en: "Resize mode", hi: "आकार मोड" }, default: "contain",
        options: opts([["contain", "Fit inside", "अंदर फ़िट"], ["cover", "Fill the box", "बॉक्स भरें"], ["stretch", "Stretch", "खिंचाव"]]),
      },
      {
        type: "select", id: "rotate", label: { en: "Rotate", hi: "घुमाएँ" }, default: "0",
        options: opts([["0", "None", "नहीं"], ["90", "90°", "90°"], ["180", "180°", "180°"], ["270", "270°", "270°"]]),
      },
    ],
    memory: (values: Input) => filesOfLength(values).reduce((sum, file) => sum + file.size, 0) * 4,
    run: async (values, context) => {
      const files = filesOfLength(values);
      if (files.length === 0) throw new ToolError("Choose at least one image.", "कम से कम एक चित्र चुनें।");
      const { mime, ext } = canvasMime(choice(values, "format", "png"));
      const rotate = num(values, "rotate", 0);
      const outputs: { blob: Blob; fileName: string }[] = [];
      for (const file of files) {
        if (context.signal.aborted) throw new DOMException("Cancelled", "AbortError");
        // Canvas decoding keeps only a GIF's first frame; refuse rather than
        // output a still image that silently drops the animation.
        if (/\.gif$/i.test(file.name) || file.type === "image/gif") {
          const animated = await isAnimatedGif(file);
          if (animated) {
            throw new ToolError(
              "This GIF is animated, and converting to a still format would keep only one frame. Convert single frames by extracting them first, or use the GIF file as is.",
              "यह GIF एनिमेटेड है; स्थिर फ़ॉर्मैट में बदलने पर केवल एक फ़्रेम बचेगा। पहले फ़्रेम निकालें या GIF को ज्यों का त्यों उपयोग करें।",
            );
          }
        }
        const bitmap = await needBitmap(file);
        const fitted = fitInto(bitmap.width, bitmap.height,
          values.width === "" || values.width === undefined ? null : num(values, "width", bitmap.width),
          values.height === "" || values.height === undefined ? null : num(values, "height", bitmap.height),
          choice(values, "fit", "contain") as "contain" | "cover" | "stretch");
        const swap = rotate === 90 || rotate === 270;
        const canvas = new OffscreenCanvas(swap ? fitted.height : fitted.width, swap ? fitted.width : fitted.height);
        const draw = canvas.getContext("2d")!;
        draw.imageSmoothingQuality = "high";
        draw.save();
        draw.translate(canvas.width / 2, canvas.height / 2);
        draw.rotate((rotate * Math.PI) / 180);
        draw.drawImage(bitmap, -fitted.width / 2, -fitted.height / 2, fitted.width, fitted.height);
        draw.restore();
        bitmap.close();
        outputs.push(await imageBlob(canvas, mime, ext, file.name));
      }
      return outputs.length === 1
        ? { kind: "file" as const, ...outputs[0] }
        : { kind: "files" as const, files: outputs };
    },
  },
  {
    id: "image-crop",
    name: { en: "Crop image", hi: "चित्र काटें" },
    summary: { en: "Cut a rectangle: left, top, width, height in pixels.", hi: "आयत काटें: बाएँ, ऊपर, चौड़ाई, ऊँचाई (px)।" },
    category: "convert",
    input: IMAGE_ACCEPT, output: ["png", "jpg", "webp"],
    engine: "browser", runsIn: "browser", network: false, status: "ready",
    accepts: ["jpg", "jpeg", "png", "webp", "gif", "bmp"],
    preview: "crop",
    fields: [
      { type: "file", id: "file", label: FILE, accept: IMAGE_ACCEPT },
      { type: "number", id: "left", label: { en: "Left", hi: "बाएँ" }, default: 0, min: 0 },
      { type: "number", id: "top", label: { en: "Top", hi: "ऊपर" }, default: 0, min: 0 },
      { type: "number", id: "width", label: { en: "Width", hi: "चौड़ाई" }, default: 100, min: 1 },
      { type: "number", id: "height", label: { en: "Height", hi: "ऊँचाई" }, default: 100, min: 1 },
    ],
    run: async (values) => {
      const file = fileOf(values, "file");
      if (!file) throw new ToolError("Choose an image first.", "पहले एक चित्र चुनें।");
      const bitmap = await needBitmap(file);
      const left = Math.min(num(values, "left", 0), bitmap.width - 1);
      const top = Math.min(num(values, "top", 0), bitmap.height - 1);
      const width = Math.min(num(values, "width", 100), bitmap.width - left);
      const height = Math.min(num(values, "height", 100), bitmap.height - top);
      const canvas = new OffscreenCanvas(width, height);
      canvas.getContext("2d")!.drawImage(bitmap, left, top, width, height, 0, 0, width, height);
      bitmap.close();
      return imageBlob(canvas, "image/png", "png", file.name);
    },
  },
  {
    id: "image-svg",
    name: { en: "SVG to PNG", hi: "SVG से PNG" },
    summary: { en: "Renders cleaned SVG text at a chosen width.", hi: "साफ़ किए SVG को चुनी चौड़ाई पर बिटमैप बनाता है।" },
    category: "convert",
    input: ["svg"], output: ["png"],
    engine: "browser", runsIn: "browser", network: false, status: "ready",
    accepts: ["svg"],
    fields: [
      { type: "file", id: "file", label: { en: "SVG file", hi: "SVG फ़ाइल" }, accept: ["svg"] },
      { type: "number", id: "width", label: { en: "Width (px)", hi: "चौड़ाई (px)" }, default: 512, min: 16, max: 4096 },
    ],
    run: async (values) => {
      const { sanitizeSvg } = await import("../lib/sanitize.ts");
      const file = fileOf(values, "file");
      if (!file) throw new ToolError("Choose an SVG file first.", "पहले एक SVG चुनें।");
      // Only sanitized markup reaches the image decoder.
      const svgText = sanitizeSvg(await file.text());
      const blobUrl = URL.createObjectURL(new Blob([svgText], { type: "image/svg+xml" }));
      try {
        const image = new Image();
        await new Promise((resolve, reject) => {
          image.onload = resolve;
          image.onerror = () => reject(new ToolError("That SVG did not render.", "यह SVG रेंडर नहीं हुआ।"));
          image.src = blobUrl;
        });
        const width = num(values, "width", 512);
        const height = Math.max(1, Math.round((image.naturalHeight || 1) * (width / (image.naturalWidth || 1))));
        const canvas = new OffscreenCanvas(width, height);
        canvas.getContext("2d")!.drawImage(image, 0, 0, width, height);
        return imageBlob(canvas, "image/png", "png", file.name);
      } finally {
        URL.revokeObjectURL(blobUrl);
      }
    },
  },
  {
    id: "favicon",
    name: { en: "Favicon pack", hi: "फ़ेविकॉन सेट" },
    summary: { en: "16, 32, 48, 192 and 512 px PNGs plus a combined .ico.", hi: "16, 32, 48, 192 और 512 px PNG, साथ में .ico।" },
    category: "design",
    input: IMAGE_ACCEPT, output: ["png", "ico"],
    engine: "browser", runsIn: "browser", network: false, status: "ready",
    accepts: ["jpg", "jpeg", "png", "webp"],
    fields: [{ type: "file", id: "file", label: { en: "Square image", hi: "वर्ग चित्र" }, accept: ["jpg", "jpeg", "png", "webp"] }],
    run: async (values) => {
      const file = fileOf(values, "file");
      if (!file) throw new ToolError("Choose an image first.", "पहले एक चित्र चुनें।");
      const bitmap = await needBitmap(file);
      const sizes = [16, 32, 48, 192, 512];
      const pngs: { size: number; bytes: Uint8Array }[] = [];
      for (const size of sizes) {
        const canvas = new OffscreenCanvas(size, size);
        const draw = canvas.getContext("2d")!;
        draw.imageSmoothingQuality = "high";
        draw.drawImage(bitmap, 0, 0, size, size);
        pngs.push({ size, bytes: new Uint8Array(await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer()) });
      }
      // ICO container with embedded PNGs (supported since Windows Vista).
      const header = 6 + sizes.length * 16;
      const total = pngs.reduce((sum, item) => sum + item.bytes.length, 0);
      const ico = new Uint8Array(header + total);
      const view = new DataView(ico.buffer);
      view.setUint16(0, 0, true);
      view.setUint16(2, 1, true); // icon
      view.setUint16(4, sizes.length, true);
      let offset = header;
      pngs.forEach((item, index) => {
        const entry = 6 + index * 16;
        ico[entry] = item.size === 256 ? 0 : item.size;
        ico[entry + 1] = item.size === 256 ? 0 : item.size;
        view.setUint16(entry + 4, 1, true); // colour planes
        view.setUint16(entry + 6, 32, true); // bits per pixel
        view.setUint32(entry + 8, item.bytes.length, true);
        view.setUint32(entry + 12, offset, true);
        ico.set(item.bytes, offset);
        offset += item.bytes.length;
      });
      return {
        kind: "files",
        files: [
          ...pngs.map((item) => ({
            blob: new Blob([item.bytes], { type: "image/png" }),
            fileName: `favicon-${item.size}.png`,
          })),
          { blob: new Blob([ico], { type: "image/x-icon" }), fileName: "favicon.ico" },
        ],
      };
    },
  },
  {
    id: "audio-convert",
    name: { en: "Audio to WAV", hi: "ऑडियो से WAV" },
    summary: {
      en: "MP3, WAV, OGG, FLAC, M4A decoded to 16-bit WAV. Trim and normalise.",
      hi: "MP3, WAV, OGG, FLAC, M4A को 16-बिट WAV में। काटें और नॉर्मलाइज़ करें।",
    },
    category: "media",
    input: AUDIO_ACCEPT, output: ["wav"],
    engine: "browser", runsIn: "browser", network: false, status: "ready",
    accepts: AUDIO_ACCEPT,
    fields: [
      { type: "file", id: "file", label: FILE, accept: AUDIO_ACCEPT },
      { type: "number", id: "start", label: { en: "Start (s)", hi: "शुरू (सेकंड)" }, default: 0, min: 0 },
      { type: "number", id: "end", label: { en: "End (s, empty = until the end)", hi: "अंत (सेकंड, खाली = अंत तक)" }, min: 0 },
      { type: "toggle", id: "normalize", label: { en: "Normalise peak", hi: "पीक नॉर्मलाइज़" }, default: false },
    ],
    memory: (values: Input) => (fileOf(values, "file")?.size ?? 0) * 10,
    run: async (values, context) => {
      const file = fileOf(values, "file");
      if (!file) throw new ToolError("Choose an audio file first.", "पहले एक ऑडियो फ़ाइल चुनें।");
      const decoded = await decodeToChannels(file, context.signal);
      let channels = decoded.channels;
      channels = trimChannels(channels, decoded.sampleRate, num(values, "start", 0),
        values.end === "" || values.end === undefined ? null : num(values, "end", decoded.duration));
      if (values.normalize === true) channels = normalizePeak(channels);
      const wav = encodeWav(channels, decoded.sampleRate);
      return {
        kind: "file",
        blob: new Blob([wav], { type: "audio/wav" }),
        fileName: `${safeFileName(file.name)}.wav`,
      };
    },
  },
  {
    id: "audio-trim",
    name: { en: "Audio trim", hi: "ऑडियो काटें" },
    summary: { en: "Same decoder, trimmed to the range you set.", hi: "वही डिकोडर, आपकी सीमा में काटा हुआ।" },
    category: "media",
    input: AUDIO_ACCEPT, output: ["wav"],
    engine: "browser", runsIn: "browser", network: false, status: "ready",
    accepts: AUDIO_ACCEPT,
    fields: [
      { type: "file", id: "file", label: FILE, accept: AUDIO_ACCEPT },
      { type: "number", id: "start", label: { en: "Start (s)", hi: "शुरू (सेकंड)" }, default: 0, min: 0 },
      { type: "number", id: "end", label: { en: "End (s)", hi: "अंत (सेकंड)" }, default: 30, min: 1 },
    ],
    memory: (values: Input) => (fileOf(values, "file")?.size ?? 0) * 10,
    run: (values, context) => {
      const convert = findTool("audio-convert");
      if (!convert?.run) throw new ToolError("Internal tool missing.", "आंतरिक टूल नहीं मिला।");
      return convert.run(values, context);
    },
  },
  {
    id: "audio-normalize",
    name: { en: "Audio normalize", hi: "ऑडियो नॉर्मलाइज़" },
    summary: { en: "Decodes and lifts the peak to 0.95. Output is WAV.", hi: "डिकोड कर पीक 0.95 तक लाता है। आउटपुट WAV।" },
    category: "media",
    input: AUDIO_ACCEPT, output: ["wav"],
    engine: "browser", runsIn: "browser", network: false, status: "ready",
    accepts: AUDIO_ACCEPT,
    fields: [{ type: "file", id: "file", label: FILE, accept: AUDIO_ACCEPT }],
    memory: (values: Input) => (fileOf(values, "file")?.size ?? 0) * 10,
    run: async (values, context) => {
      const convert = findTool("audio-convert");
      if (!convert?.run) throw new ToolError("Internal tool missing.", "आंतरिक टूल नहीं मिला।");
      return convert.run({ ...values, start: 0, end: "", normalize: true }, context);
    },
  },
]

function filesOfLength(values: Input): File[] {
  const value = values.file;
  return Array.isArray(value) ? value.filter((item): item is File => item instanceof File)
    : value instanceof File ? [value] : [];
}