# Architecture

One React interface serves the browser and the desktop wrapper.

## Web app

| Area | Owner |
| --- | --- |
| Tool list and statuses (single source) | `src/tools/registry.ts`, catalog in `src/tools/catalog.ts` |
| Tool shape, fields, run contract | `src/tools/types.ts` |
| Pure tool logic, unit-tested in node | `src/lib/` (sanitize, caps, sniff, base, text, json, diff, markdown, crypto, regex, quantity, color, files, media, ocr, drops, env) |
| Generic tool UI from definitions | `src/ui/ToolRunner.tsx`, crash guard per tool in `src/ui/ErrorBoundary.tsx` |
| Shell: routing, drop zone, palette, settings | `src/App.tsx`, `src/ui/` |
| Strings in English and Hindi | `src/strings/`, tool names live with each tool |
| Untrusted regex in a worker under a deadline | `src/workers/` |
| Offline PWA | `brand/sw.js`, `brand/manifest.webmanifest`, registered only in production web builds |
| Build and injected CSP | `vite.config.ts`, output `.build/web` |

Data flows one way: definitions in the registry are data plus a run function; the
runner renders fields, progress, cancel and output. Pure logic lives in `src/lib`
with no DOM, so `node --test tests/unit/` exercises it without a browser.

## Desktop wrapper

| Area | Owner |
| --- | --- |
| Tauri IPC, lifecycle, capabilities | `src-tauri/src/desktop.rs`, `src-tauri/capabilities/` |
| Queue state, journal and crash recovery | `src-tauri/src/queue.rs`, `src-tauri/src/queue/files.rs` |
| Desktop drag-and-drop reads | `src-tauri/src/drops.rs` |
| Job execution, downloads, watch folders | `src-tauri/src/queue/execution.rs`, `downloads.rs`, `watch.rs` |
| Conversion planning and engine arguments | `src-tauri/src/engine/` |
| Engine discovery and installation | `src-tauri/src/dependencies.rs` |
| Child process supervision | `src-tauri/src/process.rs` |
| Legacy desktop screens | `src/desktop/DesktopApp.tsx` (lazy, `#/desktop`), `src/backend.ts`, `src/queuePoll.ts` |

Desktop state lives in a local `state.json` guarded by a lock. Engines receive
validated arguments and write into job staging folders; output is published without
overwriting existing files.
