// Deadline helpers for worker-hosted work. The worker loop calls
// `checkDeadline` between chunks; the pure logic here is unit-tested, the
// Worker wrapper arrives with the first worker-backed tool.

/** Hard ceiling so a caller cannot request an unbounded run. */
export const MAX_LIMIT_MS = 10_000;

/** Error thrown when a deadline passes. The message is user-facing. */
export class DeadlineError extends Error {
  constructor() {
    super("This operation took too long and was stopped.");
    this.name = "DeadlineError";
  }
}

/** Clamp a requested limit into [1, MAX_LIMIT_MS] and anchor it to now. */
export function startDeadline(limitMs: number, now = Date.now()): number {
  return now + Math.max(1, Math.min(Math.floor(limitMs), MAX_LIMIT_MS));
}

/** Throw DeadlineError once `deadlineAt` (ms timestamp) has passed. */
export function checkDeadline(deadlineAt: number, now = Date.now()): void {
  if (now > deadlineAt) throw new DeadlineError();
}
