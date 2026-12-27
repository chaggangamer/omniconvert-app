# Plan: local-first toolbox (web app + desktop wrapper)

Direction: an open-source, local-first toolbox in the spirit of toolsvito.com and
jellykit.org — one fast page per tool, no sign-up, no upload, no tracking. Files never
leave the device. Priorities: 1) browser (static site, offline PWA, phone browser), 2)
Windows desktop via Tauri wrapping the same UI with native engines, 3) phone app later.

## Folder layout

```
src/
  appname.ts        product name constant (a rename is one edit here plus strings)
  strings/          en.ts, hi.ts — all UI text in tables, no literals in components
  registry.ts       tool registry: the single source of the tool list
  lib/              reusable logic with no DOM dependency (testable with node --test)
    sanitize.ts     HTML/SVG/Markdown output sanitizers
    caps.ts         memory and entry-count guards
  workers/          web workers: regex tester, heavy parsers
  tools/            one folder per tool: logic module + UI module
  ui/               design system: tokens, components, states
  backend.ts        desktop bridge (detects Tauri; browser mode has no native engines)
  App.tsx           shell: routing, drop zone, command palette, theme
public/             manifest.webmanifest, sw.js, icons (hand-written, no plugin)
tests/              node --test suites for lib/ and tools/ logic
phone/              existing standalone phone app (frozen until phase 3)
src-tauri/          desktop wrapper and native engines (unchanged core)
.build/             local build output, gitignored
```

Web app build output goes to `.build/web` via `vite build --outDir`; the desktop build
keeps its own pipeline. No new npm dependencies without a written decision.

## Tool registry

Every tool is an entry in `src/registry.ts`:

```ts
type Tool = {
  id: string;                    // stable, URL-safe: "json-format"
  titleKey: string;              // key into the string tables
  category: "convert" | "pdf" | "dev" | "design" | "media";
  input: string[];               // mime or extension list
  output: string[];
  engine: "browser" | "desktop" | string; // native engine id for desktop tools
  runsIn: "browser" | "desktop";
  network: false;                // true only for the opt-in network tools
  status: "ready" | string;      // "needs: <package>" or "planned"
  memory?: string;               // honest large-file note
};
```

The UI renders only what the registry contains; adding a tool is adding an entry plus its
module. Tools that need a library not yet approved stay in the registry with
`status: "needs: <package>"` and render as unavailable with the reason.

## Phases

- Phase 0 (this session): foundation — registry, routing, design system, security layer,
  first tool batches, tests, PWA shell.
- Phase 1: fill convert/data/pdf categories; offline PWA complete; Hindi strings done.
- Phase 2: desktop wrapper — native engines (FFmpeg, QPDF, ImageMagick, 7-Zip,
  LibreOffice, Calibre, yt-dlp) behind the same tool cards; authorized-use YouTube.
- Phase 3: phone app.

## Security architecture (applies before tools)

- CSP: `script-src 'self'`; no eval, no inline scripts, no remote scripts; WASM and
  workers self-hosted (`worker-src 'self' blob:`); style-src allows inline styles only.
  Meta CSP in `index.html`; Tauri CSP in `tauri.conf.json`.
- Everything rendered from user content goes through `lib/sanitize.ts`. No `innerHTML`
  with raw input anywhere; SVG imports strip scripts and event handlers.
- Regex tester and heavy parsers run in workers with a hard time limit (ReDoS guard).
- Archives: zip-slip blocked, expansion size and entry count capped with a clear warning,
  symlinks ignored.
- Files validated by content, not extension; results never auto-open.
- PDF tools never execute PDF JavaScript; password tools state their limits.
- Network tools are off by default, labelled, and never send file contents.
- Desktop IPC binds to 127.0.0.1, checks Origin, uses a per-session token; Tauri
  capabilities stay minimal. Existing Rust safeguards (path validation, no-overwrite
  publishing, job journal) are kept.

## Memory strategy

Large inputs stream or chunk: Blob slicing for reads, OPFS for scratch space, workers for
compute. Tools estimate the in-memory footprint before running and warn when the file is
likely to exceed device memory, pointing heavy jobs to the desktop app. ffmpeg.wasm
multithreading needs cross-origin isolation headers that static hosts may not send; the
plan is a single-threaded fallback with a visible performance note.
