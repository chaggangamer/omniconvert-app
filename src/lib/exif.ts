// A hand-written JPEG EXIF reader. No library: EXIF is a TIFF structure inside
// an APP1 segment, and the useful fields are a short, fixed list. Returns null
// when the JPEG carries no EXIF metadata, and throws for non-JPEG bytes.
export type ExifData = {
  make?: string;
  model?: string;
  dateTime?: string;
  dateTimeOriginal?: string;
  exposure?: string;
  fNumber?: number;
  iso?: number;
  focalLength?: number;
  gps?: { latitude: number; longitude: number; latRef: string; lonRef: string };
};

const TAG = {
  make: 0x010f, model: 0x0110, dateTime: 0x0132,
  exifPointer: 0x8769, gpsPointer: 0x8825,
  exposure: 0x829a, fNumber: 0x829d, iso: 0x8827,
  dateTimeOriginal: 0x9003, focalLength: 0x920a,
  gpsLatRef: 0x0001, gpsLat: 0x0002, gpsLonRef: 0x0003, gpsLon: 0x0004,
} as const;

/** One rational, or undefined when the two longs do not form a sane fraction. */
const rational = (bytes: Uint8Array, offset: number, le: boolean): number | undefined => {
  const num = le
    ? bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)
    : (bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3];
  const den = le
    ? bytes[offset + 4] | (bytes[offset + 5] << 8) | (bytes[offset + 6] << 16) | (bytes[offset + 7] << 24)
    : (bytes[offset + 4] << 24) | (bytes[offset + 5] << 16) | (bytes[offset + 6] << 8) | bytes[offset + 7];
  if (den === 0) return undefined;
  return num / den;
};

/** "1/125" style exposure text; whole seconds read as "1 s". */
const exposureText = (seconds: number | undefined): string | undefined => {
  if (seconds === undefined || seconds <= 0) return undefined;
  if (seconds >= 1) return `${Math.round(seconds)} s`;
  const denominator = Math.round(1 / seconds);
  return `1/${denominator} s`;
};

const gpsDegrees = (bytes: Uint8Array, offset: number, le: boolean): number | undefined => {
  const deg = rational(bytes, offset, le);
  const min = rational(bytes, offset + 8, le);
  const sec = rational(bytes, offset + 16, le);
  if (deg === undefined || min === undefined) return undefined;
  return deg + min / 60 + (sec ?? 0) / 3600;
};

const readIfd = (bytes: Uint8Array, tiff: number, offset: number, le: boolean): Map<number, { type: number; count: number; valueOffset: number }> => {
  const entries = new Map<number, { type: number; count: number; valueOffset: number }>();
  const u16 = (at: number) => le ? bytes[tiff + at] | (bytes[tiff + at + 1] << 8) : (bytes[tiff + at] << 8) | bytes[tiff + at + 1];
  const u32 = (at: number) => le
    ? (bytes[tiff + at] | (bytes[tiff + at + 1] << 8) | (bytes[tiff + at + 2] << 16) | (bytes[tiff + at + 3] << 24)) >>> 0
    : ((bytes[tiff + at] << 24) | (bytes[tiff + at + 1] << 16) | (bytes[tiff + at + 2] << 8) | bytes[tiff + at + 3]) >>> 0;
  const count = u16(offset);
  for (let index = 0; index < count; index += 1) {
    const at = offset + 2 + index * 12;
    const tag = u16(at);
    const type = u16(at + 2);
    const valueCount = u32(at + 4);
    entries.set(tag, { type, count: valueCount, valueOffset: at + 8 });
  }
  return entries;
};

/** Read EXIF from JPEG bytes; null when there is none, throw for other files. */
export function readExif(bytes: Uint8Array): ExifData | null {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    throw new Error("Not a JPEG file, so there is no EXIF to read here.");
  }
  // Walk the JPEG segments looking for the APP1 "Exif" one.
  let at = 2;
  let tiffStart = -1;
  while (at + 4 <= bytes.length) {
    if (bytes[at] !== 0xff) break;
    const marker = bytes[at + 1];
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { at += 2; continue; }
    if (marker === 0xda || marker === 0xd9) break; // image data or end
    const length = (bytes[at + 2] << 8) | bytes[at + 3];
    if (marker === 0xe1 && length >= 8
      && bytes[at + 4] === 0x45 && bytes[at + 5] === 0x78 && bytes[at + 6] === 0x69 && bytes[at + 7] === 0x66
      && bytes[at + 8] === 0 && bytes[at + 9] === 0) {
      tiffStart = at + 10;
      break;
    }
    at += 2 + length;
  }
  if (tiffStart < 0 || tiffStart + 8 > bytes.length) return null;

  const le = bytes[tiffStart] === 0x49 && bytes[tiffStart + 1] === 0x49;
  const magic = le
    ? bytes[tiffStart + 2] | (bytes[tiffStart + 3] << 8)
    : (bytes[tiffStart + 2] << 8) | bytes[tiffStart + 3];
  if (magic !== 42) return null;

  const u32 = (rel: number) => le
    ? (bytes[tiffStart + rel] | (bytes[tiffStart + rel + 1] << 8) | (bytes[tiffStart + rel + 2] << 16) | (bytes[tiffStart + rel + 3] << 24)) >>> 0
    : ((bytes[tiffStart + rel] << 24) | (bytes[tiffStart + rel + 1] << 16) | (bytes[tiffStart + rel + 2] << 8) | bytes[tiffStart + rel + 3]) >>> 0;

  // A value that fits in 4 bytes is stored inline in the entry itself;
  // otherwise the entry holds a pointer, relative to the TIFF start.
  const valueBytes = (entry: { type: number; count: number; valueOffset: number }): { offset: number; inline: boolean } => {
    const size = entry.type === 2 ? entry.count : entry.type === 3 ? entry.count * 2
      : entry.type === 5 || entry.type === 10 ? entry.count * 8
      : entry.count; // byte, undefined, sbyte
    if (size <= 4) return { offset: entry.valueOffset, inline: true };
    return { offset: u32(entry.valueOffset), inline: false };
  };

  const ascii = (entry: { type: number; count: number; valueOffset: number }): string | undefined => {
    if (entry.type !== 2) return undefined;
    const { offset } = valueBytes(entry);
    const out: number[] = [];
    for (let index = 0; index < entry.count - 1; index += 1) {
      const byte = bytes[tiffStart + offset + index];
      if (byte === 0) break;
      out.push(byte);
    }
    return String.fromCharCode(...out);
  };

  const rationalAt = (entry: { type: number; count: number; valueOffset: number }): number | undefined => {
    if (entry.type !== 5) return undefined;
    const { offset } = valueBytes(entry);
    return rational(bytes, tiffStart + offset, le);
  };

  const result: ExifData = {};
  const ifd0 = readIfd(bytes, tiffStart, u32(4), le);

  const make = ifd0.get(TAG.make);
  if (make) result.make = ascii(make);
  const model = ifd0.get(TAG.model);
  if (model) result.model = ascii(model);
  const dateTime = ifd0.get(TAG.dateTime);
  if (dateTime) result.dateTime = ascii(dateTime);

  const exifPointer = ifd0.get(TAG.exifPointer);
  if (exifPointer && exifPointer.type === 4) {
    const exifIfd = readIfd(bytes, tiffStart, u32(valueBytes(exifPointer).offset), le);
    const exposure = exifIfd.get(TAG.exposure);
    if (exposure) result.exposure = exposureText(rationalAt(exposure));
    const fNumber = exifIfd.get(TAG.fNumber);
    if (fNumber) result.fNumber = rationalAt(fNumber);
    const iso = exifIfd.get(TAG.iso);
    if (iso && (iso.type === 3 || iso.type === 4)) {
      const { offset } = valueBytes(iso);
      const base = tiffStart + offset;
      result.iso = le ? bytes[base] | (bytes[base + 1] << 8) : (bytes[base] << 8) | bytes[base + 1];
    }
    const original = exifIfd.get(TAG.dateTimeOriginal);
    if (original) result.dateTimeOriginal = ascii(original);
    const focal = exifIfd.get(TAG.focalLength);
    if (focal) result.focalLength = rationalAt(focal);
  }

  const gpsPointer = ifd0.get(TAG.gpsPointer);
  if (gpsPointer && gpsPointer.type === 4) {
    const gpsIfd = readIfd(bytes, tiffStart, u32(valueBytes(gpsPointer).offset), le);
    const latRefEntry = gpsIfd.get(TAG.gpsLatRef);
    const latEntry = gpsIfd.get(TAG.gpsLat);
    const lonRefEntry = gpsIfd.get(TAG.gpsLonRef);
    const lonEntry = gpsIfd.get(TAG.gpsLon);
    const refOf = (entry?: { type: number; count: number; valueOffset: number }): string | undefined => {
      if (!entry) return undefined;
      const { offset } = valueBytes(entry);
      return String.fromCharCode(bytes[tiffStart + offset]);
    };
    const latitude = latEntry ? gpsDegrees(bytes, tiffStart + valueBytes(latEntry).offset, le) : undefined;
    const longitude = lonEntry ? gpsDegrees(bytes, tiffStart + valueBytes(lonEntry).offset, le) : undefined;
    const latRef = refOf(latRefEntry);
    const lonRef = refOf(lonRefEntry);
    if (latitude !== undefined && longitude !== undefined && latRef && lonRef) {
      result.gps = { latitude, longitude, latRef, lonRef };
    }
  }

  return Object.keys(result).length > 0 ? result : null;
}
