// OS drag-drop for the desktop shell. Rust records the dropped paths from the
// native event and hands out opaque ids; JavaScript reads bounded chunks by
// id and can never send a path back.
import { invoke } from "@tauri-apps/api/core";

export type DroppedEntry = { id: number; name: string; size: number; type: string };

/** Browser tools read at most this many bytes of one dropped file. */
export const MAX_READ_BYTES = 64 * 1024 * 1024;
const CHUNK_BYTES = 4 * 1024 * 1024;

export async function listDropped(): Promise<DroppedEntry[]> {
  return invoke<DroppedEntry[]>("dropped_list");
}

/**
 * Assemble one dropped file from chunked reads by id. Oversize inputs are
 * refused with a pointer to the desktop app; nothing multi-GB is loaded.
 */
export async function assembleFromChunks(
  size: number,
  readChunk: (offset: number, length: number) => Promise<Uint8Array>,
  cap: number = MAX_READ_BYTES,
): Promise<File> {
  if (size > cap) {
    throw new Error(
      `This file is about ${size} bytes. Browser tools read at most ${cap} bytes; use the desktop app for bigger files.`,
    );
  }
  const parts: Uint8Array[] = [];
  let offset = 0;
  while (offset < size) {
    const part = await readChunk(offset, Math.min(CHUNK_BYTES, size - offset));
    if (part.length === 0) {
      throw new Error(`The reader stopped early at byte ${offset} of ${size}.`);
    }
    parts.push(part);
    offset += part.length;
  }
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const bytes = new Uint8Array(total);
  let position = 0;
  for (const part of parts) {
    bytes.set(part, position);
    position += part.length;
  }
  return new File([bytes], "dropped", { type: "application/octet-stream" });
}

/** Read one dropped file by id, in bounded chunks. */
export async function readDroppedFile(entry: DroppedEntry): Promise<File> {
  const assembled = await assembleFromChunks(entry.size, async (offset, length) =>
    invoke<Uint8Array>("dropped_read", { id: entry.id, offset, length }));
  const name = entry.name || "dropped";
  return new File([assembled], name, { type: entry.type || "application/octet-stream" });
}
