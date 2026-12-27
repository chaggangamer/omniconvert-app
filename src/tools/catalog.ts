// Tools that are not built yet. Each row says exactly why it is unavailable so
// the UI never promises more than exists.
import type { Text } from "../strings/index.ts";
import type { Category, Status, Tool } from "./types.ts";

type Row = [
  id: string, en: string, hi: string, category: Category,
  input: string[], output: string[], status: Status, engine?: string, network?: boolean,
];

const REASON: Record<"desktop" | "needs" | "planned" | "wont", Text> = {
  desktop: { en: "Needs a native engine in the desktop app.", hi: "डेस्कटॉप ऐप में नेटिव इंजन चाहिए।" },
  needs: { en: "Waiting on a library that is not bundled yet.", hi: "लाइब्रेरी अभी शामिल नहीं है।" },
  planned: { en: "Not built yet.", hi: "अभी नहीं बना।" },
  wont: { en: "Will not be built.", hi: "नहीं बनेगा।" },
};

function row([id, en, hi, category, input, output, status, engine, network]: Row): Tool {
  const desktop = status === "desktop";
  const formats = input.length > 0 && output.length > 0 ? `${input.join(", ")} to ${output.join(", ")}` : "";
  const reason = desktop ? "desktop"
    : status.startsWith("needs:") ? "needs"
    : status.startsWith("wont:") ? "wont"
    : "planned";
  return {
    id,
    category,
    input,
    output,
    status,
    name: { en, hi },
    summary: formats ? { en: formats, hi: formats } : REASON[reason],
    engine: engine ?? (desktop ? "desktop" : "browser"),
    runsIn: desktop ? "desktop" : "browser",
    network: network === true,
    accepts: input.length > 0 ? input : undefined,
  };
}

const ROWS: Row[] = [
  // Convert: images, documents, ebooks, archives, fonts
  ["image-background", "Remove background", "पृष्ठभूमि हटाएँ", "convert", ["jpg", "png", "webp"], ["png"], "needs:image segmentation model"],
  ["image-heic", "HEIC convert", "HEIC बदलें", "convert", ["heic"], ["jpg", "png"], "desktop", "imagemagick"],
  ["image-avif", "AVIF convert", "AVIF बदलें", "convert", ["avif", "jpg", "png"], ["avif", "jpg", "png", "webp"], "desktop", "imagemagick"],
  ["image-tiff", "TIFF convert", "TIFF बदलें", "convert", ["tiff", "tif"], ["jpg", "png", "pdf"], "desktop", "imagemagick"],
  ["image-ico", "ICO convert", "ICO बदलें", "convert", ["ico", "png"], ["ico", "png"], "desktop", "imagemagick"],
  ["docx-pdf", "DOCX to PDF", "DOCX से पीडीएफ", "convert", ["docx", "odt", "rtf"], ["pdf"], "desktop", "libreoffice"],
  ["office-convert", "Office convert", "ऑफ़िस फ़ाइल बदलें", "convert", ["docx", "odt", "rtf", "pptx", "odp"], ["docx", "odt", "rtf", "pdf", "pptx"], "desktop", "libreoffice"],
  ["mobi-convert", "MOBI and AZW3 convert", "MOBI और AZW3 बदलें", "convert", ["mobi", "azw3"], ["epub", "pdf", "txt"], "desktop", "calibre"],
  ["zip-7z", "ZIP to 7z", "ZIP से 7z", "convert", ["zip"], ["7z"], "desktop", "7zip"],
  ["7z-create", "Create 7z", "7z बनाएँ", "convert", [], ["7z"], "desktop", "7zip"],
  ["7z-extract", "Extract 7z", "7z खोलें", "convert", ["7z"], [], "desktop", "7zip"],
  ["rar-extract", "Extract RAR", "RAR खोलें", "convert", ["rar"], [], "needs:RAR library"],
  ["font-convert", "Font convert", "फ़ॉन्ट बदलें", "convert", ["ttf", "otf", "woff", "woff2"], ["ttf", "otf", "woff", "woff2"], "needs:font library"],
  ["font-inspect", "Font inspector", "फ़ॉन्ट जाँचें", "convert", ["ttf", "otf", "woff", "woff2"], [], "needs:font library"],
  // Parity wave 1: offline tools the reference sites offer that were missing.
  // image-resize, image-compress and image-rotate are deliberately absent:
  // image-convert already exposes resize (width/height/fit), rotate and
  // output quality, so separate rows would be duplicates (docs/PARITY.md).
  // exif-view, exif-strip, md-table, table-csv and csv-analyze are implemented
  // (src/tools/parity.ts), so their rows left this catalog too.
  // PDF
  ["pdf-compress", "Compress PDF", "पीडीएफ छोटा करें", "pdf", ["pdf"], ["pdf"], "desktop", "qpdf"],
  ["pdf-protect", "Protect PDF", "पीडीएफ पासवर्ड लगाएँ", "pdf", ["pdf"], ["pdf"], "desktop", "qpdf"],
  ["pdf-unlock", "Unlock PDF", "पीडीएफ पासवर्ड हटाएँ", "pdf", ["pdf"], ["pdf"], "desktop", "qpdf"],
  ["pdf-sign", "Sign PDF", "पीडीएफ पर हस्ताक्षर", "pdf", ["pdf"], ["pdf"], "needs:pdf signing library"],
  ["pdf-edit", "Edit PDF text", "पीडीएफ टेक्स्ट बदलें", "pdf", ["pdf"], ["pdf"], "wont:PDF text is positioned glyph runs; edits corrupt layout and streams."],
  ["pdf-redact", "Redact PDF", "पीडीएफ से टेक्स्ट मिटाएँ", "pdf", ["pdf"], ["pdf"], "wont:Drawing black boxes leaves the text extractable underneath; real redaction rasterizes and destroys the document."],
        // Developer and data
  ["openapi-preview", "OpenAPI preview", "OpenAPI पूर्वावलोकन", "dev", ["yaml", "json"], ["html"], "needs:swagger-ui"],
  ["dns", "DNS lookup", "DNS खोज", "dev", [], [], "planned", undefined, true],
  ["ssl", "SSL check", "SSL जाँच", "dev", [], [], "planned", undefined, true],
      // Design and misc
  ["mermaid", "Mermaid diagram", "Mermaid आरेख", "design", ["txt"], ["svg"], "needs:mermaid"],
  ["currency", "Currency rates", "मुद्रा दरें", "design", [], [], "planned", undefined, true],
  // Audio and video
  ["audio-merge", "Audio merge", "ऑडियो जोड़ें", "media", ["mp3", "wav", "m4a"], ["mp3", "wav"], "desktop", "ffmpeg"],
  ["video-trim", "Video trim", "वीडियो काटें", "media", ["mp4", "mkv", "mov", "webm"], ["mp4"], "desktop", "ffmpeg"],
  ["video-crop", "Video crop", "वीडियो क्रॉप", "media", ["mp4", "mkv", "mov"], ["mp4"], "desktop", "ffmpeg"],
  ["video-rotate", "Video rotate", "वीडियो घुमाएँ", "media", ["mp4", "mov"], ["mp4"], "desktop", "ffmpeg"],
  ["video-speed", "Video speed", "वीडियो की गति", "media", ["mp4", "mkv"], ["mp4"], "desktop", "ffmpeg"],
  ["video-merge", "Video merge", "वीडियो जोड़ें", "media", ["mp4"], ["mp4"], "desktop", "ffmpeg"],
  ["video-gif", "Video to GIF", "वीडियो से GIF", "media", ["mp4", "mov"], ["gif"], "desktop", "ffmpeg"],
  ["video-frames", "Video to frames", "वीडियो से चित्र", "media", ["mp4", "mov"], ["jpg", "png"], "desktop", "ffmpeg"],
  ["video-subtitles", "Video subtitles", "वीडियो सबटाइटल", "media", ["mp4", "mkv"], ["mp4", "mkv"], "desktop", "ffmpeg"],
  ["video-audio", "Extract audio", "ऑडियो निकालें", "media", ["mp4", "mkv", "mov"], ["mp3", "m4a", "wav"], "desktop", "ffmpeg"],
  ["youtube", "YouTube download", "YouTube डाउनलोड", "media", [], ["mp4", "mp3"], "desktop", "yt-dlp", true],
];

export const catalog: Tool[] = ROWS.map(row);
