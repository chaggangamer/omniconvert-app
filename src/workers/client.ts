// Talks to a worker under a hard deadline. If the answer does not arrive in
// time the worker is terminated, which is what stops catastrophic regex
// backtracking from freezing the page.
import { DeadlineError, startDeadline } from "./limit.ts";

/** The surface of a browser Worker that askWorker needs. */
export interface WorkerPort {
  postMessage(message: unknown): void;
  terminate(): unknown;
  onmessage: ((event: { data: unknown }) => void) | null;
  onmessageerror: ((event: unknown) => void) | null;
  onerror: ((event: { message?: string }) => void) | null;
}

export function askWorker(
  port: WorkerPort,
  message: unknown,
  limitMs: number,
  signal?: AbortSignal,
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const deadline = startDeadline(limitMs);
    let timer: ReturnType<typeof setTimeout> | null = null;
    const cleanup = () => {
      if (timer !== null) clearTimeout(timer);
      port.onmessage = null;
      port.onerror = null;
      port.onmessageerror = null;
      signal?.removeEventListener("abort", onAbort);
    };
    const onAbort = () => {
      cleanup();
      reject(signal?.reason instanceof Error ? signal.reason : new DOMException("Cancelled", "AbortError"));
    };
    timer = setTimeout(() => {
      cleanup();
      port.terminate();
      reject(new DeadlineError());
    }, Math.max(1, deadline - Date.now()));
    port.onmessage = (event) => {
      cleanup();
      resolve(event.data);
    };
    port.onerror = (event) => {
      cleanup();
      reject(new Error(event.message || "The worker failed."));
    };
    port.onmessageerror = () => {
      cleanup();
      reject(new Error("The worker sent something unreadable."));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    port.postMessage(message);
  });
}
