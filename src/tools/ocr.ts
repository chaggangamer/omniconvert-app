// OCR tool: reads text out of a picture with tesseract.js, entirely on the
// device. The worker, core wasm and language data are self-hosted from
// /ocr/; while the traineddata files are absent the tool refuses with a
// message that names the missing files.
import { recognizeText } from "../lib/ocr.ts";
import { fileOf, opts } from "./helpers.ts";
import { ToolError, type Tool } from "./types.ts";

const FILE = { en: "File", hi: "फ़ाइल" };
const LANG = { en: "Language", hi: "भाषा" };
const ACCEPT = ["jpg", "jpeg", "png", "webp", "bmp"];

export const ocrTools: Tool[] = [{
  id: "image-ocr",
  name: { en: "OCR image", hi: "चित्र OCR" },
  summary: {
    en: "Reads text out of a picture on this device, in English and Hindi. The language data ships with the app.",
    hi: "तस्वीर से टेक्स्ट इसी डिवाइस पर पढ़ता है, अंग्रेज़ी और हिन्दी में। भाषा डेटा ऐप के साथ आता है।",
  },
  category: "media",
  input: ACCEPT,
  output: ["txt"],
  engine: "browser",
  runsIn: "browser",
  network: false,
  // Verified in Chromium against the shipped assets (scripts/ocr-browser-check.mjs).
  // The run still refuses with a named-files message where the data is absent,
  // such as a development checkout before the build step ran.
  status: "ready",
  accepts: ACCEPT,
  fields: [
    { type: "file", id: "file", label: FILE, accept: ACCEPT },
    {
      type: "select", id: "lang", label: LANG, default: "eng",
      options: opts([
        ["eng", "English", "अंग्रेज़ी"],
        ["hin", "Hindi", "हिन्दी"],
        ["eng+hin", "English + Hindi", "अंग्रेज़ी + हिन्दी"],
      ]),
    },
  ],
  run: async (input, context) => {
    const file = fileOf(input, "file");
    if (!file) throw new ToolError("Choose an image first.", "पहले चित्र चुनें।");
    const lang = String(input.lang ?? "eng");
    const text = await recognizeText(file, lang, context);
    return { kind: "text", text };
  },
}];
