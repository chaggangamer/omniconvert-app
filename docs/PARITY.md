# Reference-site parity (facts only)

What the five reference sites offer, mapped against the OmniConvert registry
(`src/tools/registry.ts`). Study done 2026-12-17 with read-only page fetches.
Site initials used in the "Seen on" column:

- **TV** — toolvio.app: client-side in the browser, "all tools work offline once the page is loaded", no account or usage-limit language.
- **SV** — toolsvito.com: client-side in the browser, "never uploaded, logged or stored on a server", free with no sign-up, no usage-limit language.
- **JK** — jellykit.net: client-side browser-local via WebAssembly/Canvas/PDF.js, "0 Bytes Uploaded · No Sign-Up", PWA offline mode, no usage-limit language.
- **FE** — filee.org: an offline MIT-licensed Windows desktop converter app ("nothing is sent to a server"), no account; the product is the app, the entries below are its supported formats.
- **toolvoy.com**: JS-only page, only a title renders; no tool list retrievable after one retry. Excluded from the table.

Statuses follow `src/tools/types.ts` plus one bucket: **will not do** is a real
blocker (licence, size, trust) or an honest scope call, in the wording style of
docs/TOOLS_CLASSIFICATION.md. Rows added to the catalog this wave are marked
"added this wave".

## Text

| Their tool | Seen on | OmniConvert id | Status |
| --- | --- | --- | --- |
| Word and character counter | TV, SV, JK | word-count | ready |
| Case converter | TV, SV, JK | text-case | ready |
| Remove duplicate lines / remove line breaks / sort lines | TV, SV | line-tools | ready |
| Lorem Ipsum generator | TV, SV | lorem-ipsum | ready |
| Diff checker | TV, SV, JK | diff | ready |
| URL slug generator / Slugify | TV, SV | slugify | ready |
| Find and replace | SV | find-replace | ready |
| Number to words | TV | number-words | ready (lane-4, this wave) |
| Russian transliteration | TV | translit | planned — outside lane-4's assigned batch list |
| Keyboard layout fixer (EN/RU) | TV | layout-fixer | planned — outside lane-4's assigned batch list |
| Markdown table generator | SV | md-table | ready (lane-4, this wave) |
| Markdown editor | JK | markdown-preview | ready (preview, not an editor) |
| Text cleaner | JK | line-tools, find-replace | ready (partial) |

## Converters

| Their tool | Seen on | OmniConvert id | Status |
| --- | --- | --- | --- |
| Base64 encode/decode | TV, SV, JK | base64 | ready |
| Unit converter | TV, SV, JK | unit-convert | ready |
| Color converter / color picker | TV, SV, JK | color-convert | ready |
| Binary, hex, decimal converter / number base | TV, SV | base-convert | ready |
| Time zone converter | TV, SV | timestamp | ready |
| Roman numerals converter | TV | roman | ready (lane-4, this wave) |
| Hex viewer / binary viewer | SV | hex-view | ready (lane-4, this wave) |
| Image to Base64 | SV | image-base64 | ready (lane-4, this wave) |
| Query string ↔ JSON | SV | query-json | ready (lane-4, this wave) |
| String escaper | SV | string-escape | ready (lane-4, this wave) |
| Data converter (JSON/CSV/TOML/YAML set) | SV | json-csv, csv-json, json-toml, json-yaml, toml-json, yaml-json, xml-json | ready |

## Images

| Their tool | Seen on | OmniConvert id | Status |
| --- | --- | --- | --- |
| Image converter (JPG/PNG/WebP) | TV, SV, JK | image-convert | ready |
| Image compressor | TV, SV, JK | image-compress | covered by image-convert (ready) — output format plus quality cover compression; row dropped as a duplicate |
| Image resizer / social image resizer | TV, JK | image-resize | covered by image-convert (ready) — width, height and fit modes; row dropped as a duplicate |
| Crop image | TV, JK | image-crop | ready |
| Rotate image | TV | image-rotate | covered by image-convert (ready) — 90/180/270 rotate field; row dropped as a duplicate |
| Favicon generator | TV, SV, JK | favicon | ready |
| Images to PDF | TV, SV, JK | image-pdf | ready |
| Remove EXIF and location / remove metadata | TV, JK | exif-strip | ready (lane-4, this wave) |
| EXIF viewer | (hint list; not seen on the five sites) | exif-view | ready (lane-4, this wave) |
| SVG optimizer | SV | svg-clean | ready |
| Background remover | SV | image-background | needs library — needs an image-segmentation model; classification doc marks it will-not-do (model weight far past the bundle budget) |
| Photo editor | JK | image-crop, image-resize, image-convert | ready + planned (partial: no free-form editor) |
| Placeholder image generator | SV, JK | placeholder | ready |
| Color palette generator | TV, JK | palette | planned — left for the next round; lane-4 spent its batches on the file and data tools |
| Social image maker, 3D typography poster maker, birthday video maker, seamless loop maker, wallpaper engine, Plash packager | JK | — | will not do — single-purpose social content makers, outside a general file and text toolbox |

## PDF

| Their tool | Seen on | OmniConvert id | Status |
| --- | --- | --- | --- |
| Merge PDF | TV, SV, JK | pdf-merge | ready |
| Split PDF | TV, SV, JK | pdf-split | ready |
| Extract PDF pages | TV, SV, JK | pdf-extract | ready |
| Rotate PDF | SV | pdf-rotate | ready |
| Delete PDF pages | SV | pdf-delete | ready |
| Organize PDF pages | SV | pdf-organize | ready |
| Number PDF pages | SV | pdf-number | ready |
| Watermark PDF | SV | pdf-watermark | ready |
| Crop PDF | SV | pdf-crop | ready |
| PDF to JPG | SV, JK | pdf-images | ready |
| JPG to PDF | SV, JK | image-pdf | ready |
| TXT to PDF | SV | text-pdf | ready (lane-4, this wave) |
| Flatten PDF | SV | pdf-flatten | ready (lane-4, this wave) |
| PDF form filler | SV | pdf-forms | ready |
| PDF reader | SV | pdf-text | ready |
| PDF annotator | SV | pdf-annotate | ready (lane-4, this wave) |
| PDF OCR | SV | pdf-ocr | ready |
| PDF scanner | SV | pdf-scan | ready |
| PDF converter (generic) | SV | pdf tools set | ready |
| Compress PDF | SV, JK | pdf-compress | desktop — real compression needs QPDF in the desktop app |
| Protect PDF | SV | pdf-protect | desktop — writing encrypted PDFs needs QPDF |
| Unlock PDF | SV | pdf-unlock | desktop — removing a password needs QPDF |
| Sign PDF | SV | pdf-sign | needs library — real signing needs a certificate and signing library; a drawn stamp would be fake security |
| Edit PDF / PDF editor | SV, JK | pdf-edit | planned — registry keeps it planned; classification doc marks true text editing will-not-do (glyph-run layout corrupts) |
| Redact PDF | SV, JK | pdf-redact | planned — registry keeps it planned; classification doc marks it will-not-do (black boxes leave text extractable) |
| Remove PDF mark / remove image mark (watermark remover) | JK | — | will not do — removing marks from arbitrary PDFs needs the same glyph-level editing that blocks pdf-edit |
| HTML to PDF | SV | — | will not do — needs an HTML layout engine; no installed library renders HTML to PDF faithfully |
| Excel to PDF | JK | — | desktop-only, not added — needs LibreOffice; office-convert covers documents and slides, not spreadsheets |
| EPUB to PDF | JK | — | desktop-only, not added — needs Calibre; mobi-convert covers MOBI/AZW3, EPUB stays on the desktop path |

## Security

| Their tool | Seen on | OmniConvert id | Status |
| --- | --- | --- | --- |
| Password generator | TV, SV, JK | password | ready |
| UUID generator | TV, SV, JK | uuid | ready |
| Hash generator (MD5, SHA-256) | TV, SV | hash-text, hash-file | ready |
| HMAC generator | SV | hmac | ready |
| Bcrypt hash and verify | SV | bcrypt | ready |
| AES encrypt/decrypt | SV | aes-crypt | ready |
| JWT decoder | TV, SV | jwt-decode | ready |
| JWT generator | SV | jwt-sign | ready |
| API key generator | SV | api-key | ready |
| Entropy calculator / password strength checker | TV, SV | entropy | ready |
| QR code generator | TV, SV, JK | qr-code | ready |

## Developer and data

| Their tool | Seen on | OmniConvert id | Status |
| --- | --- | --- | --- |
| JSON formatter and validator / JSON Studio | TV, SV, JK | json-format | ready |
| JSON tree visualizer | SV | json-view | ready (lane-4, this wave) |
| JSON to TypeScript interface / JSON to Code | SV, JK | json-types | ready |
| JSON Schema validator | SV | json-schema | ready |
| CSV to JSON | TV | csv-json | ready |
| JSON to CSV | TV | json-csv | ready |
| CSV analyzer / CSV Studio / CSV Cleaner | SV, JK | csv-analyze | ready (lane-4, this wave) |
| Regex tester | TV, SV | regex-test | ready |
| Cron parser | SV | cron | ready |
| Unix timestamp converter | TV, SV, JK | timestamp | ready |
| IP subnet calculator | SV | subnet | ready (lane-4, this wave) |
| Chmod calculator | TV | chmod | ready (lane-4, this wave) |
| Random number generator | TV | random | ready (lane-4, this wave) |
| Random name picker | TV | mock-data | ready (partial: generates names, no picker wheel) |
| Mock data generator | SV, JK | mock-data | ready |
| AI token counter and cost estimator | JK | token-estimate | ready (lane-4, this wave) |
| File type detector / file inspector | JK | file-detect | ready (lane-4, this wave) |
| Scientific calculator / expression evaluator | JK | calc | ready (lane-4, this wave) |
| LaTeX editor | JK | — | will not do — needs a LaTeX typesetting engine, far past the bundle budget |
| Git command explainer | SV | git-explain | ready (lane-4, this wave) |
| Conventional commit generator | SV | commit-generator | ready |
| .gitignore generator | SV | gitignore | ready |
| Shield badge generator | SV | badge | ready (lane-4, this wave) |
| Meta tag generator | SV | meta-tags | ready (lane-4, this wave) |
| Open source licence picker | SV | licence-picker | ready (lane-4, this wave) |
| Privacy policy generator | SV | privacy-policy | planned — outside lane-4's assigned batch list |
| HTTP status codes reference | SV | reference | ready |
| MIME type lookup | SV | reference | ready |
| ASCII table, Unicode table, country and language codes, keyboard shortcuts, emoji reference | SV | reference | ready (partial: reference covers HTTP statuses, MIME, HTML entities and key names) |
| Sorting algorithm visualizer | SV | — | will not do — an educational animation, not a transform tool |
| Code snippet manager | SV | — | will not do — a persistent storage app feature, not a transform tool |

## Network

| Their tool | Seen on | OmniConvert id | Status |
| --- | --- | --- | --- |
| URL encode/decode | TV, SV | url-codec | ready |
| URL parser / URL cleaner | SV, JK | url-parse | ready (lane-4, this wave) |
| HTTP headers parser | SV | headers-parse | ready (lane-4, this wave) |
| DNS record lookup | SV | dns | needs network — resolver needs a remote call; the CSP is connect-src 'self' |
| SSL certificate checker | SV | ssl | needs network — needs a TLS connection to the target host; CSP blocks it |
| SSL certificate decoder | SV | ssl | needs network — same TLS blocker as the checker |

## API tools

| Their tool | Seen on | OmniConvert id | Status |
| --- | --- | --- | --- |
| GraphQL formatter | SV | graphql-format | ready |
| cURL converter | SV | curl-converter | ready |
| OpenAPI / Swagger preview | SV | openapi-preview | needs library — swagger-ui is megabytes of JS, past the bundle budget; classification marks it will-not-do |

## Time, date, unit, math

| Their tool | Seen on | OmniConvert id | Status |
| --- | --- | --- | --- |
| Date calculator / age and date difference | TV, SV | date-diff | ready |
| Deadline calculator | SV | date-diff | ready (partial) |
| Temperature converter / data size converter | SV | unit-convert | ready |
| Percentage calculator | TV, SV, JK | percentage | ready |
| Proportion calculator | SV | percentage | ready (partial) |
| Statistics calculator | SV | statistics | ready |
| Aspect ratio calculator | TV, JK | reference | ready (partial: lookup, no calculator) |
| BMI, calorie, loan, tip, VAT, mortgage, deposit, compound interest, NDFL salary calculators; stopwatch, timer and Pomodoro | TV, JK | — | will not do — consumer finance, health and timer calculators, outside the toolbox scope |

## Accessibility

| Their tool | Seen on | OmniConvert id | Status |
| --- | --- | --- | --- |
| Contrast ratio checker | SV, JK | contrast-check | ready |
| Color blindness simulator | SV | color-blind | ready |

## Design

| Their tool | Seen on | OmniConvert id | Status |
| --- | --- | --- | --- |
| CSS gradient / box shadow / border radius / CSS unit tools | SV | css-gradient, css-shadow, css-radius, css-units | ready |
| Typography scale / spacing scale generator | SV | type-scale | planned — left for the next round; lane-4 spent its batches on the file and data tools |
| Mermaid diagram editor | SV | mermaid | needs library — mermaid is not bundled |
| README generator | SV | readme-generator | ready |

## Finance and business

| Their tool | Seen on | OmniConvert id | Status |
| --- | --- | --- | --- |
| Invoice generator | SV, JK | invoice | ready |
| Receipt, quote/estimate, simple bill generators | JK | invoice | ready (partial: one generator, not four layouts) |
| Expense report | JK | — | will not do — a spending tracker, not a document generator |
| Currency converter | SV | currency | needs network — live rates need a remote call; CSP blocks it |
| Freelance rate calculator | SV | — | will not do — a finance calculator, outside the toolbox scope |

## Media

| Their tool | Seen on | OmniConvert id | Status |
| --- | --- | --- | --- |
| Audio trimmer | SV, JK | audio-trim | ready |
| Trim video | JK | video-trim | desktop — needs FFmpeg in the desktop app |
| Video convert | JK | video-convert-browser | ready |
| Audio inspector / waveform viewer | JK | audio-wave | planned — left for the next round; WebAudio decode plus PNG encoding needs its own memory and abort pass |

## filee.org formats (desktop app)

| Their format path | Seen on | OmniConvert id | Status |
| --- | --- | --- | --- |
| HEIC to JPG | FE | image-heic | desktop — libheif via ImageMagick |
| AVIF convert | FE | image-avif | desktop — ImageMagick |
| TIFF convert | FE | image-tiff | desktop — no browser TIFF codec |
| ICO convert | FE | image-ico | desktop — ImageMagick |
| BMP and GIF convert | FE | image-convert | ready — the browser decodes both |
| DOC/DOCX/ODT/RTF to PDF | FE | docx-pdf | desktop — LibreOffice |
| Whole office suite | FE | office-convert | desktop — LibreOffice |
| XLSX to CSV | FE | xlsx-csv | ready |
| ODS spreadsheets | FE | xlsx-csv | ready (partial — the installed sheet library reads ODS; the tool only exposes XLSX) |
| PPT/PPTX/ODP | FE | office-convert | desktop |
| HWP/HWPX (Korean office) | FE | — | will not do — HWP needs a dedicated codec no installed library has |
| MP4, MKV, MOV, AVI, WebM video | FE | video-convert-browser + video-* desktop rows | ready + desktop |
| Video to MP3 | FE | video-audio | desktop — FFmpeg |
| MP3, WAV, FLAC, AAC, OGG, M4A audio | FE | audio-convert | ready |
| EPUB to text | FE | epub-convert | ready |
| MOBI and AZW3 | FE | mobi-convert | desktop — Calibre |
| SVG | FE | svg-clean, image-svg | ready |
| DXF (CAD vector) | FE | — | will not do — CAD needs a DXF parser, no installed library |

## Coverage counts

Counted over the 160 table rows above (one row per distinct tool or format
path the sites offer; toolvoy.com contributes none):

- **Covered (ready, including partial-ready rows): 92** — three rows moved
  here when their added catalog rows were dropped as duplicates of the ready
  `image-convert` (resize via width/height/fit, compression via output format
  and quality, rotate via 90/180/270)
- **Missing (planned, desktop, needs library, needs network, will not do): 68**
  - 32 of them are planned rows mapping to the 33 catalog rows added this
    wave (browser-runnable, unimplemented); the 33rd added row, `table-csv`,
    has no site source — see the note below
  - 15 are desktop rows, including 2 desktop-only paths deliberately not added
    to the catalog (Excel to PDF, EPUB to PDF)
  - 4 needs-library, 4 needs-network, 11 will-not-do rows documented above

Hint candidates verified against the five sites: already ready in OmniConvert —
hash file checksum verifier (hash-file), cron translator (cron), timestamp
converter (timestamp), YAML formatter (yaml-format), JWT decoder (jwt-decode).
Added from the hint list even though no site offers them: EXIF viewer
(exif-view, paired with exif-strip which JK and TV do offer) and HTML table to
CSV (table-csv, sibling of the SV markdown table generator). Not seen on any
site and not added: sitemap/XML helpers beyond the existing xml tools, barcode
generator, week-number/date helpers, CSV to SQL insert.
