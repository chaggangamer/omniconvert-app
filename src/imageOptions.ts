// Image formats where the quality slider changes the output. PNG always uses
// the same lossless compression, and GIF, BMP and ICO have no quality setting.
const qualityFormats = new Set(["jpeg", "jpg", "webp", "avif"]);

export function imageQualityApplies(targets: string[]): boolean {
  return targets.length > 0 && targets.every((target) => qualityFormats.has(target.toLowerCase()));
}
