// Colour parsing and WCAG contrast. Accepts hex, rgb() and hsl().
import { ToolError } from "../tools/types.ts";

export type Rgb = { r: number; g: number; b: number; a: number };

const ALPHA = (text: string | undefined): number => {
  if (text === undefined) return 1;
  if (text.endsWith("%")) return Number(text.slice(0, -1)) / 100;
  return Number(text);
};

const channel = (text: string, name: string): number => {
  const value = Number(text);
  if (!Number.isInteger(value) || value < 0 || value > 255) {
    throw new ToolError(`The ${name} channel must be 0 to 255.`, `${name} 0 से 255 के बीच हो।`);
  }
  return value;
};

export function parseColor(text: string): Rgb {
  const clean = text.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3,8})$/.exec(clean);
  if (hex) {
    const digits = hex[1];
    const byte = (part: string) => parseInt(part.length === 1 ? part + part : part, 16);
    if (digits.length === 3 || digits.length === 4) {
      const parts = [...digits].map(byte);
      return { r: parts[0], g: parts[1], b: parts[2], a: parts[3] === undefined ? 1 : parts[3] / 255 };
    }
    if (digits.length === 6 || digits.length === 8) {
      return {
        r: byte(digits.slice(0, 2)),
        g: byte(digits.slice(2, 4)),
        b: byte(digits.slice(4, 6)),
        a: digits.length === 8 ? byte(digits.slice(6, 8)) / 255 : 1,
      };
    }
    throw new ToolError("Hex colours have 3, 4, 6 or 8 digits.", "हेक्स रंग में 3, 4, 6 या 8 अंक होते हैं।");
  }
  const rgb = /^rgba?\(\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*(?:[,/]\s*([\d.]+%?)\s*)?\)$/.exec(clean);
  if (rgb) {
    return { r: channel(rgb[1], "red"), g: channel(rgb[2], "green"), b: channel(rgb[3], "blue"), a: ALPHA(rgb[4]) };
  }
  const hsl = /^hsla?\(\s*(\d{1,3}(?:\.\d+)?)\s*(?:deg)?\s*[, ]\s*(\d{1,3}(?:\.\d+)?)%\s*[, ]\s*(\d{1,3}(?:\.\d+)?)%\s*(?:[,/]\s*([\d.]+%?)\s*)?\)$/.exec(clean);
  if (hsl) {
    const hue = Number(hsl[1]);
    const sat = Number(hsl[2]) / 100;
    const light = Number(hsl[3]) / 100;
    if (sat < 0 || sat > 1 || light < 0 || light > 1) {
      throw new ToolError("Saturation and lightness are percentages.", "सैचुरेशन और लाइटनेस प्रतिशत में होते हैं।");
    }
    return { ...hslToRgb(hue, sat, light), a: ALPHA(hsl[4]) };
  }
  throw new ToolError("Not a colour we know. Use hex, rgb() or hsl().", "यह रंग नहीं पहचाने। hex, rgb() या hsl() लिखें।");
}

function hslToRgb(hue: number, sat: number, light: number): { r: number; g: number; b: number } {
  const c = (1 - Math.abs(2 * light - 1)) * sat;
  const sector = (hue % 360) / 60;
  const x = c * (1 - Math.abs((sector % 2) - 1));
  const parts = [
    [c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x],
  ][Math.floor(sector) % 6];
  const m = light - c / 2;
  const round = (value: number) => Math.round((value + m) * 255);
  return { r: round(parts[0]), g: round(parts[1]), b: round(parts[2]) };
}

const hexPair = (value: number) => value.toString(16).padStart(2, "0");

export function toHexRgb(color: Rgb): string {
  const base = `#${hexPair(color.r)}${hexPair(color.g)}${hexPair(color.b)}`;
  return color.a < 1 ? `${base}${hexPair(Math.round(color.a * 255))}` : base;
}

export function toRgbString(color: Rgb): string {
  return color.a < 1
    ? `rgba(${color.r}, ${color.g}, ${color.b}, ${Math.round(color.a * 1000) / 1000})`
    : `rgb(${color.r}, ${color.g}, ${color.b})`;
}

export function toHslString(color: Rgb): string {
  const r = color.r / 255;
  const g = color.g / 255;
  const b = color.b / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const light = (max + min) / 2;
  const span = max - min;
  if (span === 0) return `hsl(0, 0%, ${Math.round(light * 100)}%)`;
  const sat = span / (1 - Math.abs(2 * light - 1));
  let hue: number;
  if (max === r) hue = ((g - b) / span) % 6;
  else if (max === g) hue = (b - r) / span + 2;
  else hue = (r - g) / span + 4;
  hue = Math.round((hue * 60 + 360) % 360);
  return `hsl(${hue}, ${Math.round(sat * 100)}%, ${Math.round(light * 100)}%)`;
}

/** WCAG relative luminance of an opaque colour (0 to 1). */
export function luminance(color: Rgb): number {
  const linear = (channelValue: number) => {
    const scaled = channelValue / 255;
    return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(color.r) + 0.7152 * linear(color.g) + 0.0722 * linear(color.b);
}

export function contrastRatio(first: Rgb, second: Rgb): number {
  const lighter = Math.max(luminance(first), luminance(second));
  const darker = Math.min(luminance(first), luminance(second));
  return (lighter + 0.05) / (darker + 0.05);
}
