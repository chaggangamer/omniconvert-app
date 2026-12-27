# User guide

OmniConvert is a local-first file toolbox: 134 tools that run in your browser,
24 desktop tools that use local engine programs (FFmpeg, ImageMagick, QPDF,
7-Zip, LibreOffice, Calibre, yt-dlp, Deno), and honest "we will not build
this" rows for the rest. Nothing you open is uploaded anywhere; the site
makes zero requests off your machine (proven in docs/EGRESS.md).

## Install on a PC (Windows)

1. Run `OmniConvert_0.1.0_x64-setup.exe` (about 10 MB; an MSI is also
   available). It installs the app and Microsoft's WebView2 runtime if your
   Windows does not have it yet (one online step on offline machines).
2. Start OmniConvert from the Start menu.
3. Optional: open Settings -> Dependencies to see which engines are
   **Detected** or **Missing**, and install a missing one with one click
   (winget). Engines the desktop tools use: FFmpeg, ImageMagick, LibreOffice,
   QPDF, 7-Zip, Calibre, yt-dlp, Deno. Browser tools work without any of
   them.
4. Use it: pick a tool from the search or the category sidebar, drop a file
   or paste text, press Run, download the result. Files are processed in the
   window; outputs land in your Downloads folder or a folder you chose in
   Settings.

## Use on a phone (or any browser)

1. Open the site URL in Chrome or Edge.
2. First visit needs the network; the app then caches itself.
3. Install it as an app: browser menu -> "Add to Home screen" /
   "Install app". After that it opens full-screen and reloads work offline.
4. Everything runs on the phone; no account, no upload. The layout is
   responsive from 360 px wide.

## What works where

- **In the browser (PC and phone):** all 134 "ready" tools — text, JSON,
  CSV, YAML/TOML/XML, hashes and encoding, images (convert, resize, crop,
  EXIF), PDF (merge, split, rotate, forms, flatten, OCR), XLSX, archives
  (zip/tar create+extract with bomb protection), QR, audio (convert, trim,
  waveform), small video conversions (needs a Chromium browser), OCR in
  English and Hindi.
- **Desktop app only:** the 24 "desktop" rows — full video conversion with
  the platform presets, big file hashing, YouTube download (yt-dlp), Office
  conversions (LibreOffice), ebooks (Calibre) and the rest of the engine
  tools. They appear in the app's Desktop section once the engine is
  installed.
- **Deliberately not built:** pdf-edit, pdf-redact (see docs/CLEANUP.md for
  why), plus rows marked "needs a library" that are waiting for reviewed
  dependencies.

## Known limits (full list in docs/LIMITATIONS.md)

- Browser tools share one tab's memory; oversized files are refused with a
  pointer to the desktop app (the desktop path streams).
- Video in the browser needs WebCodecs (Chrome/Edge); Firefox falls back to
  a clear "not supported" message.
- ZIP support is stored/deflate single-volume only; encrypted and ZIP64
  archives are refused.
- OCR ships English and Hindi only, loaded on first OCR use and cached for
  offline use after that.
- Installers are unsigned (no Authenticode certificate); Windows SmartScreen
  shows a warning on first run.
- Network tools (DNS lookup, SSL view, currency rates) are hidden until you
  enable them in Settings, and never send file contents.
