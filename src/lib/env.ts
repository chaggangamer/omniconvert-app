// True inside the Tauri desktop shell, where the native engines exist.
export function inDesktop(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}
