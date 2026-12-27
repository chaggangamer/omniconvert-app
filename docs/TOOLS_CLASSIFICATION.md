# Tool classification (every not-ready row)

One honest line per tool that is not ready: the 56 rows in src/tools/catalog.ts
plus the 2 gated tools (image-ocr, video-convert-browser). Buckets:

- **doable now** — browser-runnable with installed libraries or plain code.
- **desktop-only** — needs a native engine (ImageMagick, LibreOffice, Calibre,
  7-Zip, QPDF, FFmpeg, yt-dlp) in the desktop app.
- **needs network** — the tool is meaningless without a remote call, and the CSP
  is `connect-src 'self'`, so remote fetch is blocked by design.
- **will not do** — a real blocker: licence, size, or trust. Not "later".

Stale statuses fixed while classifying (library already installed, status left
not-ready on purpose until the implementation lands): pdf-images, pdf-forms,
pdf-ocr, html-format moved from `needs:` to `planned`. No status was changed to
ready.

| id | bucket | reason |
| --- | --- | --- |
| image-background | will not do | Needs an image-segmentation model; even the smallest U2Net-class weights are tens of MB, far past the bundle and memory budget for a cutout feature. |
| image-heic | desktop-only | HEIC decode/encode needs libheif; ImageMagick does it in the desktop app. |
| image-avif | desktop-only | Chromium decodes AVIF but canvas cannot encode it with any quality control; ImageMagick gives real settings. |
| image-tiff | desktop-only | No TIFF codec in the browser and no decoder library installed; ImageMagick handles TIFF well. |
| image-ico | desktop-only | Multi-resolution ICO round-trips through ImageMagick in the desktop app. |
| docx-pdf | desktop-only | Faithful DOCX/ODT/RTF layout needs LibreOffice headless; no browser path is faithful. |
| office-convert | desktop-only | Same reason as docx-pdf: only LibreOffice converts the whole office set faithfully. |
| html-markdown | doable now | Hand-written converter over the common tags; being implemented in lane-b batch 2. |
| mobi-convert | desktop-only | MOBI/AZW3 reading needs Calibre. |
| zip-7z | desktop-only | The 7z codec needs 7-Zip. |
| 7z-create | desktop-only | The 7z codec needs 7-Zip. |
| 7z-extract | desktop-only | The 7z codec needs 7-Zip; the wasm port is too heavy for the bundle budget. |
| rar-extract | will not do | RAR decompression is licence-restricted: the RAR licence forbids re-implementing it from reverse engineering. |
| tar-gzip | doable now | fflate is installed and TAR is plain header code; being implemented in lane-b batch 2. |
| font-convert | will not do | Needs a real font library (fontkit or opentype.js, plus a wasm woff2 codec) that is not bundled; adding it would blow the first-load budget. |
| font-inspect | will not do | Same font-library problem as font-convert. |
| pdf-compress | desktop-only | Real compression (object streams, image downsampling) needs QPDF. |
| pdf-crop | doable now | pdf-lib can set crop boxes; implemented in lane-b batch 5. |
| pdf-protect | desktop-only | Writing encrypted PDFs needs QPDF; pdf-lib cannot encrypt. |
| pdf-unlock | desktop-only | Removing a password needs QPDF; pdf-lib cannot decrypt. |
| pdf-images | doable now | pdfjs-dist is installed (the old `needs:pdfjs-dist` status was stale); implemented in lane-b batch 1. |
| pdf-forms | doable now | pdf-lib is installed (the old `needs:pdf-lib` status was stale); implemented in lane-b batch 1. |
| pdf-sign | will not do | Real signing needs certificates and a signing library; a drawn stamp would be fake security. |
| pdf-ocr | doable now | pdfjs-dist rasterizes pages and tesseract.js is already wired self-hosted (the old `needs:` status was stale); implemented in lane-b batch 1. |
| pdf-edit | will not do | True text editing is not sound in the browser: PDF text is positioned glyph runs, and edits corrupt layout and streams. |
| pdf-redact | will not do | Drawing black boxes leaves the text extractable underneath; real redaction needs rasterizing, which destroys the document. |
| pdf-scan | doable now | pdf-lib embedJpg/embedPng, one image per page; implemented in lane-b batch 1. |
| xml-format | doable now | Hand-written parser and indenter; implemented in lane-b batch 2. |
| xml-json | doable now | Reuses the same hand parser; implemented in lane-b batch 2. |
| css-format | doable now | Hand-written tokenizer and printer; implemented in lane-b batch 2. |
| html-format | doable now | js-beautify is installed (the old `needs:js-beautify` status was stale); implemented in lane-b batch 1. |
| graphql-format | doable now | A small hand lexer/printer covers GraphQL documents; prettier itself is far too heavy; implemented in lane-b batch 3. |
| jwt-sign | doable now | WebCrypto HMAC covers HS256/384/512 with plain code; implemented in lane-b batch 3. |
| aes-crypt | doable now | WebCrypto AES-GCM with plain code; implemented in lane-b batch 3. |
| curl-converter | doable now | Hand-parsing the common curl flags into fetch/requests snippets is small; curlconverter itself is heavy; implemented in lane-b batch 3. |
| openapi-preview | will not do | swagger-ui is megabytes of JS, far past the bundle budget; a hand viewer would not be a real preview. |
| readme-generator | doable now | Plain template code over project metadata; no library needed; implemented in lane-b batch 4. |
| gitignore | doable now | Static template sets; no library needed; implemented in lane-b batch 4. |
| commit-generator | doable now | Plain diff-reading and template code; implemented in lane-b batch 4. |
| dns | needs network | DNS needs a resolver API over the network; the CSP is connect-src 'self', so remote fetch is blocked by design. |
| ssl | needs network | Certificate checks need a TLS connection to the target host; the CSP is connect-src 'self'. |
| mermaid | will not do | The mermaid renderer is megabytes of JS, far past the bundle budget for a diagram tool. |
| color-blind | doable now | Plain colour math (src/lib/color.ts already exists); no library needed; implemented in lane-b batch 4. |
| reference | doable now | Static data tables rendered as text; no library needed; implemented in lane-b batch 4. |
| currency | needs network | Rates must come from a live provider; the CSP is connect-src 'self'. |
| audio-merge | desktop-only | Cross-format audio mixing needs FFmpeg. |
| video-trim | desktop-only | Container-aware cutting needs FFmpeg. |
| video-crop | desktop-only | Re-encoding video needs FFmpeg. |
| video-rotate | desktop-only | Re-encoding video needs FFmpeg. |
| video-speed | desktop-only | Re-encoding video needs FFmpeg. |
| video-merge | desktop-only | Concatenation across containers needs FFmpeg. |
| video-gif | desktop-only | Palette-based GIF encoding needs FFmpeg. |
| video-frames | desktop-only | Demuxing arbitrary containers needs FFmpeg; browser seeking is too limited to be honest. |
| video-subtitles | desktop-only | Subtitle muxing needs FFmpeg. |
| video-audio | desktop-only | Audio extraction and re-encode needs FFmpeg. |
| youtube | desktop-only | yt-dlp in the desktop app; it also needs network, and downloading is terms-of-service territory. |
| image-ocr (gated) | doable now | Implemented; gated only on the self-hosted eng/hin traineddata files being present in public/ocr. |
| video-convert-browser (gated) | doable now | Implemented; gated on a Chromium browser with H.264 encoding, with a desktop pointer elsewhere. |

Counts: 22 doable now, 24 desktop-only, 3 needs network, 9 will not do.
(58 rows total; every doable-now row is implemented as of lane-b round 2,
batches 3 to 5. openapi-preview stays will-not-do.)
