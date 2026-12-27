// GIF structure check shared by every image tool: canvas decoding keeps
// only a GIF's first frame, so animated input must be detected and refused
// (or handled) before work starts. Pure byte parsing; no DOM.

/**
 * True when a GIF carries more than one frame (an image descriptor block
 * 0x2C appearing more than once before the trailer).
 */
export const isAnimatedGif = async (file: File): Promise<boolean> => {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length < 13 || bytes[0] !== 0x47 || bytes[1] !== 0x49 || bytes[2] !== 0x46) return false;
  let frames = 0;
  let i = 13; // 6-byte header + 7-byte screen descriptor fixed part
  const flags = bytes[10];
  if (flags & 0x80) i += (2 << (flags & 0x07)) * 3; // global colour table
  while (i < bytes.length) {
    const block = bytes[i];
    if (block === 0x2c) {
      frames += 1;
      if (frames > 1) return true;
      i += 9; // image descriptor fixed part (left/top/w/h)
      const local = bytes[i];
      i += 1;
      if (local & 0x80) i += (2 << (local & 0x07)) * 3; // local colour table
      i += 1; // LZW min code size
      while (i < bytes.length && bytes[i] !== 0) i += bytes[i] + 1; // data sub-blocks
      i += 1;
    } else if (block === 0x21) {
      i += 2; // extension introducer + label
      while (i < bytes.length && bytes[i] !== 0) i += bytes[i] + 1;
      i += 1;
    } else if (block === 0x3b) {
      break; // trailer
    } else {
      break; // unknown byte: stop scanning rather than guess
    }
  }
  return false;
};
