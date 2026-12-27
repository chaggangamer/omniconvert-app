// OCR through tesseract.js, fully self-hosted: the worker script, the core
// wasm and the language .traineddata files all come from the site's own
// /ocr/ folder. Nothing is fetched from a CDN, and missing language data is
// a clear error instead of a cryptic network stall.
import { ToolError, type RunContext } from "../tools/types.ts";

// Vite injects BASE_URL at build time; Node (unit tests) has none.
const env = import.meta.env as { BASE_URL?: string } | undefined;
/** Folder that holds worker.min.js, the core wasm and *.traineddata. */
export const OCR_BASE = (env?.BASE_URL ?? "/") + "ocr/";

/**
 * Languages whose .traineddata file is absent from /ocr/. The worker fetches
 * exactly `${langPath}/${lang}.traineddata` when gzip is off, so a HEAD
 * request is a faithful pre-flight.
 */
export async function missingLanguageData(
  langs: string[],
  fetchHead: typeof fetch = fetch,
): Promise<string[]> {
  const missing: string[] = [];
  for (const lang of langs) {
    try {
      const response = await fetchHead(`${OCR_BASE}${lang}.traineddata`, { method: "HEAD" });
      if (!response.ok) missing.push(lang);
    } catch {
      missing.push(lang);
    }
  }
  return missing;
}

/**
 * Recognize text in one image. `lang` is "eng", "hin" or "eng+hin". The
 * worker, core wasm and language data must all be self-hosted under /ocr/.
 */
export async function recognizeText(
  file: File,
  lang: string,
  context: RunContext,
): Promise<string> {
  const missing = await missingLanguageData(lang.split("+"));
  if (missing.length > 0) {
    const list = missing.join(", ");
    throw new ToolError(
      `OCR language data is missing: ${list}. Put the .traineddata files into public/ocr/ and rebuild — see docs/HANDOFF.md, downloads still needed.`,
      `OCR भाषा डेटा ग़ायब है: ${list}। .traineddata फ़ाइलें public/ocr/ में रखें और दोबारा बनाएँ — docs/HANDOFF.md देखें।`,
    );
  }
  if (context.signal.aborted) throw new DOMException("Cancelled", "AbortError");

  // Dynamic import keeps tesseract.js out of the main bundle and out of the
  // Node test path: the guard above throws before this line runs there.
  const { createWorker } = await import("tesseract.js");
  const worker = await createWorker(lang, 1, {
    workerPath: OCR_BASE + "worker.min.js",
    corePath: OCR_BASE,
    langPath: OCR_BASE,
    gzip: false,
    workerBlobURL: false,
    logger: (message: { status: string; progress: number }) => {
      if (message.status === "recognizing text") context.progress(message.progress ?? 0);
    },
  });
  const onAbort = () => { void worker.terminate(); };
  context.signal.addEventListener("abort", onAbort, { once: true });
  try {
    const result = await worker.recognize(file);
    return result.data.text;
  } catch (error) {
    if (context.signal.aborted) throw new DOMException("Cancelled", "AbortError");
    // tesseract.js surfaces undecodable input as raw internals ("Error:
    // Error attempting to read image."); say what the user can do instead.
    if (error instanceof ToolError) throw error;
    throw new ToolError(
      "This file could not be read as an image (PNG, JPEG, WebP or BMP). Try another picture.",
      "यह फ़ाइल चित्र (PNG, JPEG, WebP या BMP) के रूप में नहीं खुली। कोई दूसरी तस्वीर आज़माएँ।",
    );
  } finally {
    context.signal.removeEventListener("abort", onAbort);
    await worker.terminate();
  }
}
