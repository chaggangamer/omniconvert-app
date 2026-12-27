// Module-level registry for "use in next tool". App registers the routing
// callback on mount; ToolRunner calls it. A plain module singleton avoids
// provider-ordering and context-identity pitfalls.

let handler: ((file: File) => void) | null = null;

export function registerUseResult(fn: (file: File) => void): void {
  handler = fn;
}

export function useResult(file: File): void {
  handler?.(file);
}
