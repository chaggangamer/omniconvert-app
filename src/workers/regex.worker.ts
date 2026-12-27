// Runs untrusted regex matching off the main thread. When the deadline
// passes the client terminates this worker, which stops even catastrophic
// backtracking mid-match.
import { compilePattern, listMatches } from "../lib/regex.ts";

type Request = { pattern: string; flags: string; text: string };
type Reply =
  | { ok: true; result: { matches: { index: number; text: string; groups: string[] }[]; capped: boolean } }
  | { ok: false; error: string };

// `self` in a module worker; typed loosely because the DOM types describe a
// window here.
const scope = self as unknown as {
  onmessage: ((event: { data: Request }) => void) | null;
  postMessage(message: Reply): void;
};

scope.onmessage = (event) => {
  try {
    const pattern = compilePattern(event.data.pattern, event.data.flags);
    scope.postMessage({ ok: true, result: listMatches(event.data.text, pattern) });
  } catch (error) {
    scope.postMessage({ ok: false, error: error instanceof Error ? error.message : String(error) });
  }
};
