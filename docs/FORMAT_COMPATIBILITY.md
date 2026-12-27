# Format compatibility

Types are detected from magic bytes, with extensions resolving ambiguous containers
and text formats. Routes listed as "ready" run entirely in the browser. Desktop
routes need the named engine installed; the desktop app offers them behind the same
tool cards.

## Browser (ready)

| Family | Inputs | Outputs and operations |
| --- | --- | --- |
| Text | UTF-8 text | case changes, slug, counts, line sort/dedupe/trim/number/reverse, find and replace, statistics, entropy, filler text, diff, mock data, Markdown preview, HTML to Markdown, SVG cleaning |
| Encodings | text | Base64 (and URL-safe), Base32, Base58, URL percent, HTML entities — both directions |
| Data | JSON, CSV, YAML, TOML | JSON format/minify/sort with validation, CSV↔JSON, JSON↔YAML, JSON↔TOML, YAML and TOML formatting, JSON→TypeScript types, JSON Schema check, cron reader, JWT decode |
| Spreadsheets | XLSX | XLSX↔CSV, XLSX↔JSON (exceljs) |
| Hashing | text and files | SHA-1/256/384/512, MD5, CRC-32 (files stream in chunks), HMAC |
| Secrets | text | JWT sign, AES encrypt/decrypt, bcrypt hash and verify |
| Secrets (random) | — | UUID v4, passwords with entropy, API keys |
| Regex | text | match list with groups, capped at 1 000, worker sandbox |
| Numbers | text | unit conversions (length, mass, data, time, speed, area, temperature), bases 2–36, percentage, timestamp, date difference |
| Colour | text | hex/rgb()/hsl() all ways, WCAG contrast ratio with pass marks, colour-blind simulation |
| PDF | PDF | merge, split, extract, delete, rotate, number, watermark, organize, text extract, crop (pdf-lib); page images (pdf.js) |
| Images | JPG, PNG, WebP, GIF, BMP | convert, crop, SVG to PNG, favicon pack, placeholder images |
| Video | MP4, WebM, MOV | MP4/H.264 output via WebCodecs; needs a hardware or software encoder (Chrome, Edge) |
| Audio | MP3, WAV, OGG, FLAC, M4A, AAC | to WAV, trim, normalize (Web Audio) |
| OCR | JPG, PNG, WebP, BMP | text out of pictures, English and Hindi, on device (tesseract.js) |
| Archives | ZIP, TAR, GZIP, EPUB | create ZIP, extract ZIP, TAR and GZIP, EPUB to text (fflate) |
| Dev formats | JSON, SQL, HTML, XML, CSS, GraphQL, shell commands | SQL/HTML/XML/CSS/GraphQL formatting, XML→JSON, cURL converter, code beautify, JS minify, QR code |

Everything not listed here is tracked in `src/tools/catalog.ts` with the reason it
is unavailable: 24 desktop rows, 7 waiting on a library, 5 planned.

## Desktop engines

| Family | Inputs | Outputs and operations | Engine |
| --- | --- | --- | --- |
| Image | HEIC, TIFF, AVIF, ICO | to and from JPG, PNG, WebP, PDF | ImageMagick |
| Video | MP4, MOV, MKV, WebM | trim, crop, rotate, speed, merge, GIF, frames, subtitles, audio extract | FFmpeg |
| Audio | MP3, WAV, M4A | merge | FFmpeg |
| Documents | DOCX, ODT, RTF, PPTX, ODP | PDF, DOCX, ODT, RTF, PPTX | LibreOffice |
| PDF | PDF | compress, protect, unlock | QPDF |
| Ebooks | MOBI, AZW3 | EPUB, PDF, TXT | Calibre |
| Archives | ZIP | 7z; create and extract 7z | 7-Zip |
| YouTube | supported URLs | MP4/MKV video, MP3/M4A/Opus/WAV/FLAC audio, thumbnail, subtitles, playlists — authorized content only | yt-dlp + Deno + FFmpeg |
