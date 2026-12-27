// Parity-wave batch G: colour palette from an image and a waveform from an
// audio file. The decoders are browser APIs; the maths below is pure and
// unit-tested.
import { fileOf, num } from "./helpers.ts";
import { isAnimatedGif } from "../lib/gif.ts";
import { ToolError, type Input, type Tool } from "./types.ts";

// ---- colour palette --------------------------------------------------------

const hex = (r: number, g: number, b: number) =>
  `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`;

/** Dominant colours of RGBA pixel data, quantised to 4 bits per channel. */
export function paletteFromPixels(data: Uint8ClampedArray, count: number): string[] {
  const totals = new Map<number, { n: number; r: number; g: number; b: number }>();
  for (let i = 0; i + 3 < data.length; i += 4) {
    if (data[i + 3] < 128) continue; // ignore mostly transparent pixels
    const key = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
    const bucket = totals.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    bucket.n += 1; bucket.r += data[i]; bucket.g += data[i + 1]; bucket.b += data[i + 2];
    totals.set(key, bucket);
  }
  return [...totals.values()]
    .sort((left, right) => right.n - left.n)
    .slice(0, count)
    .map(({ n, r, g, b }) => hex(Math.round(r / n), Math.round(g / n), Math.round(b / n)));
}

// ---- audio waveform --------------------------------------------------------

/** Max absolute sample per bucket, in [0, 1]. */
export function peaksFromSamples(samples: Float32Array, buckets: number): number[] {
  const peaks = new Array(buckets).fill(0);
  const size = Math.max(1, Math.floor(samples.length / buckets));
  for (let i = 0; i < samples.length; i += 1) {
    const bucket = Math.min(buckets - 1, Math.floor(i / size));
    const value = Math.abs(samples[i]);
    if (value > peaks[bucket]) peaks[bucket] = value;
  }
  return peaks;
}

/** A mirrored bar chart of the peaks as a standalone SVG. */
export function waveformSvg(peaks: number[], width: number, height: number): string {
  const barWidth = width / peaks.length;
  const mid = height / 2;
  const bars = peaks.map((peak, index) => {
    const barHeight = Math.max(1, Math.round(peak * (height - 4)));
    const x = (index * barWidth).toFixed(2);
    return `<rect x="${x}" y="${(mid - barHeight / 2).toFixed(2)}" width="${barWidth.toFixed(2)}" height="${barHeight}" fill="#4a90d9"/>`;
  });
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" role="img" aria-label="audio waveform">`,
    `<rect width="${width}" height="${height}" fill="#ffffff"/>`,
    ...bars,
    `</svg>`,
  ].join("");
}

// ---- tools -----------------------------------------------------------------

async function imagePixels(file: File): Promise<Uint8ClampedArray> {
  // Animated GIFs decode to one still frame here; refuse instead of
  // reporting colours from a single frame.
  if (/\.gif$/i.test(file.name) || file.type === "image/gif") {
    if (await isAnimatedGif(file)) {
      throw new ToolError(
        "This GIF is animated; the palette would come from one frame only. Use a still image.",
        "यह GIF एनिमेटेड है; पैलेट केवल एक फ़्रेम से बनेगा। कोई स्थिर चित्र उपयोग करें।",
      );
    }
  }
  try {
    const bitmap = await createImageBitmap(file);
    const side = 64;
    const canvas = new OffscreenCanvas(side, side);
    const context = canvas.getContext("2d");
    if (!context) throw new ToolError("This browser blocked canvas access.", "इस ब्राउज़र ने canvas असाइन नहीं करने दिया।");
    context.drawImage(bitmap, 0, 0, side, side);
    bitmap.close();
    return context.getImageData(0, 0, side, side).data;
  } catch {
    throw new ToolError("That file could not be read as an image.", "इस फ़ाइल को इमेज के रूप में नहीं पढ़ा जा सका।");
  }
}

async function audioPeaks(file: File): Promise<number[]> {
  try {
    const context = new AudioContext();
    const buffer = await context.decodeAudioData(await file.arrayBuffer());
    await context.close();
    return peaksFromSamples(buffer.getChannelData(0), 200);
  } catch {
    throw new ToolError("That file could not be decoded as audio.", "इस फ़ाइल को ऑडियो के रूप में डिकोड नहीं किया जा सका।");
  }
}

export const parityToolsG: Tool[] = [
  {
    id: "palette",
    name: { en: "Colour palette", hi: "रंग पैलेट" },
    summary: {
      en: "Dominant colours of an image as hex values with swatches, computed on this device.",
      hi: "इमेज के प्रमुख रंग hex में, स्वैच के साथ — सब कुछ इसी डिवाइस पर।",
    },
    category: "design",
    input: ["image"], output: ["html"],
    engine: "browser", runsIn: "browser", network: false, status: "ready",
    fields: [
      { type: "file", id: "file", label: { en: "Image", hi: "इमेज" }, accept: ["png", "jpg", "jpeg", "webp", "gif", "bmp"] },
      { type: "number", id: "count", label: { en: "Colours", hi: "रंगों की संख्या" }, default: 6, min: 2, max: 12 },
    ],
    run: async (values: Input) => {
      const file = fileOf(values, "file");
      if (!file) throw new ToolError("Choose an image first.", "पहले एक इमेज चुनें।");
      const palette = paletteFromPixels(await imagePixels(file), num(values, "count", 6));
      const swatches = palette
        .map((color) => `<span title="${color}" style="display:inline-block;width:48px;height:24px;background:${color};border:1px solid #999"></span> ${color}`)
        .join("<br/>");
      return { kind: "html", html: swatches };
    },
  },
  {
    id: "audio-wave",
    name: { en: "Audio waveform", hi: "ऑडियो तरंग" },
    summary: {
      en: "Draw the waveform of an audio file as an SVG you can save.",
      hi: "ऑडियो फ़ाइल की तरंग का SVG बनाएँ, जिसे सहेजा जा सकता है।",
    },
    category: "media",
    input: ["audio"], output: ["html"],
    engine: "browser", runsIn: "browser", network: false, status: "ready",
    fields: [
      { type: "file", id: "file", label: { en: "Audio file", hi: "ऑडियो फ़ाइल" }, accept: ["mp3", "wav", "ogg", "m4a", "flac", "aac"] },
    ],
    run: async (values: Input) => {
      const file = fileOf(values, "file");
      if (!file) throw new ToolError("Choose an audio file first.", "पहले एक ऑडियो फ़ाइल चुनें।");
      const svg = waveformSvg(await audioPeaks(file), 800, 160);
      return { kind: "html", html: svg };
    },
  },
];
