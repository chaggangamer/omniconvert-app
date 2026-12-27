# Run locally

Everything runs on your machine. No account, no server, no upload.

## Prerequisites

- Node.js 22 or newer and npm
- For the desktop app: Rust 1.91+ with the MSVC target, Visual Studio C++ Build Tools,
  WebView2 (Windows), see the Tauri prerequisites guide

## Develop on a PC

```text
npm ci
npm run dev
```

Open the printed http://127.0.0.1:1420 address (the port is fixed in vite.config.ts).
The UI reloads as you edit. OCR needs the shipped language data, so run
`node scripts/copy-ocr-assets.mjs` once; `npm run build` does it too.

## Run from a static folder

```text
npm run build
```

The site is emitted to `.build/web`. Serve that folder with any static file server;
the zero-extra-install way is `npm run preview` (vite serves the built site and
prints the address, default http://localhost:4173). Opening `index.html` from the
file system works for browsing, but service workers and some file APIs need a real
origin, so prefer a local server.

## Use on a phone

1. On the PC, run `npm run dev -- --host` (or serve `.build/web` on `0.0.0.0`).
2. On the phone, open the Network URL vite prints (port 1420), or `http://<the PC's LAN IP>:1420`, while both are on the same network.
   Files you pick on the phone stay on the phone; the page only reads what you select.
3. Install as a PWA: in Chrome or Edge use "Add to Home screen", in iOS Safari use
   "Add to Home Screen". After the first load the app works offline.

## Install as a PWA on a PC (optional)

Serving over http://localhost or any https origin is enough. In Chrome or Edge use
the install icon in the address bar. The service worker caches same-origin assets
and the app shell as they load, so the installed app reloads offline; the first
visit needs the network. Files stay on the device either way.

## Desktop app (Windows)

```text
npm run tauri -- dev
```

The desktop shell adds native engines (FFmpeg, QPDF, ImageMagick, 7-Zip, LibreOffice,
Calibre, yt-dlp) for the heaviest formats. Browser-only tools work without any of them;
engine installs are offered inside the app's Settings and remain optional.

## Tests

```text
npm run typecheck
npm run test:unit
npm run build
npm run test:budget
```

All four must pass before a change is considered done. The real-browser checks
(`node scripts/browser-check.mjs`, `scripts/ocr-browser-check.mjs`,
`scripts/video-check.mjs`, `scripts/a11y-check.mjs`) run against the built site;
see docs/RELEASE_CHECKLIST.md for the full list and their requirements.
