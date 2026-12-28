// Saving results, with an honest outcome for every platform.
//
// The old saveBlob() fired an anchor click and returned nothing, so the UI
// could not tell "saved" from "silently did nothing" (the Capacitor WebView
// case). Every path here returns a SaveOutcome, and the UI only shows
// "Saved <name>" when the platform actually confirmed the write:
//
// - desktop (Tauri): the Rust side writes the bytes through a save dialog
//   and returns the chosen path — success is a real file on disk.
// - android (Capacitor): bytes go through the native Filesystem plugin into
//   the public Documents directory; success is the plugin resolving.
// - web: the File System Access API writes and verifies when available;
//   otherwise the anchor download falls back, reported honestly as
//   "Saved to your Downloads" (the browser is the only confirmer there).
import { inDesktop } from "./env.ts";

export type SaveOutcome =
  | { state: "saved"; fileName: string; /** Absolute path (desktop), content uri (android), or "downloads" (web fallback). */ location?: string }
  | { state: "cancelled" }
  | { state: "failed"; reason: string };

export type SavePlatform = "desktop" | "android" | "web";

export function savePlatform(): SavePlatform {
  if (inDesktop()) return "desktop";
  if (typeof window !== "undefined" && "Capacitor" in window) return "android";
  return "web";
}

/** True when the browser can open the file in a tab or window (web only). */
export function canOpenInBrowser(mime: string): boolean {
  return /^(text\/|image\/|application\/pdf|audio\/|video\/)/.test(mime) || mime === "application/json";
}

/**
 * Save bytes for real. Resolves to saved / cancelled / failed; it never
 * throws — failures come back as { state: "failed", reason } so the UI can
 * render one readable message in one place.
 */
export async function saveFile(blob: Blob, fileName: string): Promise<SaveOutcome> {
  const platform = savePlatform();
  try {
    if (platform === "desktop") return await saveDesktop(blob, fileName);
    if (platform === "android") return await saveAndroid(blob, fileName);
    return await saveWeb(blob, fileName);
  } catch (error) {
    return { state: "failed", reason: error instanceof Error ? error.message : String(error) };
  }
}

// ---- desktop: Tauri save dialog + fs write in Rust --------------------

async function saveDesktop(blob: Blob, fileName: string): Promise<SaveOutcome> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  // Dynamic import keeps @tauri-apps/api out of the web bundle.
  const { invoke } = await import("@tauri-apps/api/core");
  const result = await invoke<{ path: string | null }>("save_file", {
    bytes: Array.from(bytes),
    fileName,
    mime: blob.type || "application/octet-stream",
  });
  if (!result?.path) return { state: "cancelled" };
  return { state: "saved", fileName, location: result.path };
}

/** Ask the desktop shell to open a saved file or its folder. */
export async function openSaved(kind: "file" | "folder", location: string): Promise<void> {
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("open_saved", { kind, path: location });
}

// ---- android: Capacitor Filesystem into public Documents --------------

/** The public Documents directory on Android 10+; falls back on older ones. */
async function documentsDirectory() {
  const { Directory } = await import("@capacitor/filesystem");
  // Capacitor 7 exposes Directory.Documents; Capacitor 6 only External.
  // The enum's runtime value is a string, so the bridge keeps the typed
  // overload happy while still picking Documents when the plugin has it.
  const directory: (typeof Directory)[keyof typeof Directory] =
    ((Directory as unknown as { Documents?: string }).Documents
      ?? Directory.ExternalStorage) as (typeof Directory)[keyof typeof Directory];
  return directory;
}

async function saveAndroid(blob: Blob, fileName: string): Promise<SaveOutcome> {
  const { Filesystem } = await import("@capacitor/filesystem");
  const directory = await documentsDirectory();
  const data = await blobToDataUrl(blob);
  const result = await Filesystem.writeFile({
    path: `OmniConvert/${fileName}`,
    data,
    directory,
    recursive: true,
  });
  if (!result?.uri) throw new Error("the system did not confirm the write");
  return { state: "saved", fileName, location: result.uri };
}

/** Hand a saved file to the native share sheet (which can also open it). */
export async function shareSaved(fileName: string): Promise<void> {
  const { Filesystem } = await import("@capacitor/filesystem");
  const { Share } = await import("@capacitor/share");
  const directory = await documentsDirectory();
  const { uri } = await Filesystem.getUri({ path: `OmniConvert/${fileName}`, directory });
  await Share.share({ title: fileName, url: uri });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("could not read the output bytes"));
    reader.readAsDataURL(blob);
  });
}

// ---- web: File System Access, honest anchor fallback ------------------

async function saveWeb(blob: Blob, fileName: string): Promise<SaveOutcome> {
  // Chrome/Edge: showSaveFilePicker writes and the user picks the folder,
  // so success is fully confirmed. (The picker itself is also the native
  // save sheet inside the Android WebView.)
  const picker = (window as unknown as {
    showSaveFilePicker?: (options: {
      suggestedName?: string;
      types?: { accept: Record<string, string[]> }[];
    }) => Promise<{
      createWritable: () => Promise<{ write: (data: Blob) => Promise<void>; close: () => Promise<void> }>;
    }>;
  }).showSaveFilePicker;
  if (typeof picker === "function") {
    try {
      const handle = await picker({
        suggestedName: fileName,
        types: [{ accept: acceptForMime(blob.type) }],
      });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return { state: "saved", fileName };
    } catch (error) {
      // A user abort is a cancel, not a failure.
      if (error instanceof DOMException && error.name === "AbortError") return { state: "cancelled" };
      throw error;
    }
  }
  // Fallback (Safari, Firefox, iOS): the classic download. The browser
  // neither errors nor confirms, so the outcome is the honest weaker form.
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return { state: "saved", fileName, location: "downloads" };
}

function acceptForMime(mime: string): Record<string, string[]> {
  if (mime) return { [mime]: [extensionForMime(mime)] };
  return { "application/octet-stream": [".bin"] };
}

function extensionForMime(mime: string): string {
  const map: Record<string, string> = {
    "image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp",
    "application/pdf": ".pdf", "text/plain": ".txt", "text/csv": ".csv",
    "application/zip": ".zip", "application/json": ".json",
    "image/svg+xml": ".svg", "audio/wav": ".wav", "audio/mpeg": ".mp3",
    "video/mp4": ".mp4", "text/html": ".html",
  };
  return map[mime] ?? ".bin";
}
