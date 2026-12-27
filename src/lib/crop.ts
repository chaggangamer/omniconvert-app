// Crop geometry shared by the crop preview UI and its tests. Pure maths, no
// DOM: the rectangle is clamped inside the natural image bounds and kept at
// least 1px on a side.

export type CropValues = { left: number; top: number; width: number; height: number };

/**
 * Clamp a crop rectangle to the image. Values may arrive empty/NaN from the
 * number inputs; those fall back to the given fallbacks. The result always
 * satisfies 0 <= left, 0 <= top, left+width <= naturalW, top+height <= naturalH,
 * and keeps width/height >= 1.
 */
export function fitCrop(
  raw: { left: number | string; top: number | string; width: number | string; height: number | string },
  natural: { width: number; height: number },
  fallbacks: { width?: number; height?: number } = {},
): CropValues {
  const numOr = (v: number | string, fallback: number) => {
    const n = typeof v === "number" ? v : Number(v);
    return Number.isFinite(n) ? n : fallback;
  };
  const width = Math.max(1, Math.min(numOr(raw.width, fallbacks.width ?? 100), natural.width));
  const height = Math.max(1, Math.min(numOr(raw.height, fallbacks.height ?? 100), natural.height));
  const left = Math.max(0, Math.min(numOr(raw.left, 0), natural.width - width));
  const top = Math.max(0, Math.min(numOr(raw.top, 0), natural.height - height));
  return { left: Math.round(left), top: Math.round(top), width: Math.round(width), height: Math.round(height) };
}
