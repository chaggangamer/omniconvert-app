<h1><img src="brand/logo-horizontal.svg" width="420" alt="OmniConvert" /></h1>

A local-first toolbox for everyday file tasks. The web app runs in your browser and
works offline once loaded; nothing is uploaded, ever. The Windows desktop app wraps
the same interface and adds native engines (FFmpeg, QPDF, ImageMagick, 7-Zip,
LibreOffice, Calibre, yt-dlp) for the heaviest formats and authorized YouTube
downloads. MIT licensed.

## Use it

- **In the browser:** open the site, install it as a PWA, and every tool keeps
  working offline. Files are read and written on your device only.
- **On Windows:** the desktop app from [Releases](https://github.com/chaggangamer/OmniConvert/releases)
  offers the same tools plus the native-engine ones. Downloads have no signature, so
  SmartScreen may warn; verify `SHA256SUMS.txt` with `Get-FileHash` first.

## What is inside

| Family | Ready in the browser | Desktop engines |
| --- | --- | --- |
| Text and data | case, slug, counts, line tools, lorem, find and replace, statistics, entropy, diff, mock data; Base64/32/58, URL, HTML entities; JSON, YAML, TOML formatting and to/from JSON, CSV both ways, JSON Schema check, cron reader, TypeScript types, JWT decode; Markdown preview and HTML to Markdown; SVG cleaning | office documents and presentations (LibreOffice) |
| Hash and secrets | SHA-1/256/384/512, MD5, CRC-32, streaming file hash, HMAC, UUID, passwords, API keys, JWT sign, AES encrypt/decrypt, bcrypt | — |
| Spreadsheets | XLSX to and from CSV and JSON | — |
| PDF | merge, split, extract, delete, rotate, number, watermark, organize, text extract, image to PDF, PDF to images, form fill, scan to PDF, OCR, crop (pdf-lib and pdf.js) | compress, protect, unlock (QPDF) |
| Media | image convert and crop, SVG to PNG, favicon pack, audio to WAV, trim, normalize, video convert (WebCodecs), OCR image in English and Hindi | audio/video convert, trim, merge, GIF, frames, subtitles (FFmpeg) |
| Archives | ZIP create and extract, TAR and GZIP, EPUB to text | ZIP to 7z, create and extract 7z (7-Zip) |
| Dev | SQL, HTML, XML, CSS, GraphQL formatting, XML to JSON, cURL converter, code beautify, JS minify, QR code, regex tester (worker, ReDoS-safe) | — |
| Numbers and design | units, number bases, percentage, timestamp, date difference, colour convert, WCAG contrast, colour-blind check, CSS gradient, shadow, radius and units, placeholder image, invoice generator, reference tables | — |
| Generators | .gitignore, README, commit message | — |
| Ebooks | — | MOBI, AZW3, EPUB (Calibre) |

The full list with statuses lives in `src/tools/registry.ts` and renders in the app:
ready tools first, then everything marked "planned", "needs a library" or "desktop".
137 tools in total: 101 ready, 24 desktop-only, 7 waiting on a library, 5 planned.

## Develop

```text
npm ci
npm run dev          # web app at http://127.0.0.1:1420
npm run test:unit    # node --test suites, no browser needed
npm run build        # static site in .build/web
npm run tauri -- dev # desktop shell on Windows
```

See docs/RUN_LOCALLY.md for phone-over-LAN and PWA use, docs/PLAN.md for the roadmap,
and SECURITY.md to report a vulnerability.
