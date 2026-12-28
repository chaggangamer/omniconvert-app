// Sizes, the memory budget and saving results.
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 1) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / 1024 ** index;
  return `${index === 0 ? value : value.toFixed(value >= 100 ? 0 : 1)} ${units[index]}`;
}

/**
 * Working memory a browser tab may reasonably use for one job: a quarter of
 * the device memory. Browsers that do not report it are assumed to be small.
 */
export function memoryBudget(deviceMemoryGB: number | undefined): number {
  const giga = deviceMemoryGB !== undefined && deviceMemoryGB > 0 ? deviceMemoryGB : 4;
  return Math.max(1, Math.floor(giga / 4)) * 1024 ** 3;
}
// Saving moved to lib/save.ts, which returns a real outcome per platform
// (desktop dialog, Android Documents, web File System Access or Downloads).
