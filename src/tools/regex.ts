// Batch: the regex tester. Matching happens in a worker under a deadline, so
// a pathological pattern is stopped instead of freezing the page.
import { MATCH_LIMIT, type RegexMatch } from "../lib/regex.ts";
import { choice, opts, str } from "./helpers.ts";
import { ToolError, type RunContext, type Tool } from "./types.ts";
import { askWorker, type WorkerPort } from "../workers/client.ts";
import { DeadlineError } from "../workers/limit.ts";

let worker: WorkerPort | null = null;

function regexWorker(): WorkerPort {
  if (worker) return worker;
  if (typeof Worker === "undefined") {
    throw new ToolError("This tool needs Web Worker support.", "इस टूल के लिए Web Worker समर्थन चाहिए।");
  }
  worker = new Worker(new URL("../workers/regex.worker.ts", import.meta.url), { type: "module" }) as unknown as WorkerPort;
  return worker;
}

const FLAG_OPTIONS = opts([
  ["g", "g — all matches", "g — सभी मेल"],
  ["gi", "g i — all, case-insensitive", "g i — सभी, अक्षर-स्वतंत्र"],
  ["i", "i — case-insensitive, first match", "i — अक्षर-स्वतंत्र, पहला मेल"],
  ["m", "m — multiline, first match", "m — बहु-पंक्ति, पहला मेल"],
  ["gm", "g m — all, multiline", "g m — सभी, बहु-पंक्ति"],
  ["s", "s — dot matches newlines", "s — बिंदु नई पंक्ति से भी मेल"],
  ["u", "u — unicode", "u — यूनिकोड"],
  ["", "no flags", "कोई फ़्लैग नहीं"],
]);

function describe(matches: RegexMatch[], capped: boolean, lang: "en" | "hi"): string {
  const lines = matches.map((match, position) => {
    const groups = match.groups.length > 0 ? ` (${match.groups.join(", ")})` : "";
    return `${position + 1}. ${match.text} @ ${match.index}${groups}`;
  });
  const summary = lang === "hi"
    ? `${matches.length} मेल${capped ? `, पहले ${MATCH_LIMIT} दिखाए` : ""}`
    : `${matches.length} match${matches.length === 1 ? "" : "es"}${capped ? `, first ${MATCH_LIMIT} shown` : ""}`;
  return [summary, ...lines].join("\n");
}

export const regexTools: Tool[] = [
  {
    id: "regex-test",
    name: { en: "Regex tester", hi: "रेगेक्स परीक्षक" },
    summary: {
      en: "Runs in a worker with a deadline; a runaway pattern is stopped, not frozen.",
      hi: "डेडलाइन के साथ वर्कर में चलता है; बिगड़ा पैटर्न रुक जाता है, पेज नहीं जमता।",
    },
    category: "dev",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      { type: "text", id: "pattern", label: { en: "Pattern", hi: "पैटर्न" }, placeholder: "\\b\\w+@\\w+\\.\\w+\\b" },
      { type: "select", id: "flags", label: { en: "Flags", hi: "फ़्लैग" }, default: "g", options: FLAG_OPTIONS },
      { type: "textarea", id: "text", label: { en: "Test text", hi: "जाँच टेक्स्ट" }, placeholder: "paste the text to match against" },
    ],
    run: async (values, context: RunContext) => {
      const port = regexWorker();
      try {
        const answer = await askWorker(port, {
          pattern: str(values, "pattern"),
          flags: choice(values, "flags", "g"),
          text: str(values, "text"),
        }, 2000, context.signal) as
          | { ok: true; result: { matches: RegexMatch[]; capped: boolean } }
          | { ok: false; error: string };
        if (!answer.ok) throw new ToolError(answer.error, "पैटर्न मान्य नहीं है।");
        return { kind: "text", text: describe(answer.result.matches, answer.result.capped, context.lang) };
      } catch (reason) {
        // A stopped or timed-out worker cannot be reused; drop it either way.
        port.terminate();
        worker = null;
        if (reason instanceof DeadlineError) {
          throw new ToolError(
            "The pattern took too long and was stopped. Simplify it; nested quantifiers like (a+)+ are the usual cause.",
            "पैटर्न को बहुत समय लगा, रोक दिया गया। पैटर्न सरल करें; (a+)+ जैसे नेस्टेड क्वांटिफ़ायर आम कारण हैं।",
          );
        }
        throw reason;
      }
    },
  },
];
