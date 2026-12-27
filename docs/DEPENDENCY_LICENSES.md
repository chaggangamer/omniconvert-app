# Dependency licenses

OmniConvert starts each engine as a separate local process. The OmniConvert installers do not bundle engine executables. Install an engine from its publisher, or use the per-engine installation in Settings on Windows x64 with Microsoft App Installer (WinGet).

| Engine | License | Source and notices |
| --- | --- | --- |
| FFmpeg and FFprobe | LGPL 2.1 or later by default. GPL components and build flags can change the binary's license. | [FFmpeg license](https://ffmpeg.org/legal.html) · [Gyan Windows builds](https://www.gyan.dev/ffmpeg/builds/) |
| ImageMagick 7 | ImageMagick License. Delegates can carry their own terms. | [ImageMagick license](https://imagemagick.org/license/) · [Source](https://github.com/ImageMagick/ImageMagick) |
| LibreOffice | MPL 2.0. The distribution includes code under other licenses documented with the installed copy. | [LibreOffice notices](https://www.libreoffice.org/licenses/) · [Download](https://www.libreoffice.org/download/download-libreoffice/) |
| QPDF | Apache 2.0 | [QPDF license](https://qpdf.readthedocs.io/en/stable/license.html) · [Source and releases](https://github.com/qpdf/qpdf) |
| 7-Zip | Most code is LGPL. Some components use BSD licenses or the unRAR restriction. | [7-Zip license](https://7-zip.org/license.txt) · [Download](https://www.7-zip.org/) |
| Calibre | GPL 3.0 | [Calibre license](https://github.com/kovidgoyal/calibre/blob/master/LICENSE) · [Download](https://calibre-ebook.com/download) |
| yt-dlp | The source uses the Unlicense. Official standalone PyInstaller executables are GPL 3.0 or later and include third-party components. | [yt-dlp licensing](https://github.com/yt-dlp/yt-dlp#licensing) · [Third-party notices](https://github.com/yt-dlp/yt-dlp/blob/master/THIRD_PARTY_LICENSES.txt) |
| Deno | MIT. Its release includes additional third-party notices. | [Deno license](https://github.com/denoland/deno/blob/main/LICENSE.md) · [Releases](https://github.com/denoland/deno/releases) |
| yt-dlp-ejs | Unlicense, with MIT and ISC components in its distributed package. It is bundled in official yt-dlp executables. | [EJS source and license](https://github.com/yt-dlp/ejs) · [Bundling details](https://github.com/yt-dlp/yt-dlp/wiki/EJS) |

## How engine installation works

Settings invokes WinGet with a fixed, exact package ID from the `winget` source and leaves installer SHA-256 verification enabled. WinGet retrieves the installer and compares it to the source manifest before installation. Some publishers' installers require administrator approval. Each install action covers one package. FFmpeg and FFprobe share a package, and current yt-dlp packages provide EJS alongside yt-dlp. Deno is a separate package. WinGet checks and installation require internet access. [Microsoft WinGet install documentation](https://learn.microsoft.com/en-us/windows/package-manager/winget/install)

OmniConvert checks standard installation locations and absolute local directories from `PATH` using each executable's version or capability command. Download folders and temporary paths are skipped during discovery. WinGet installations are subject to its installer verification. For existing manual installations, use publisher releases and verify their signatures or checksums when available. Local jobs use installed engines without an engine download step. [Microsoft WinGet portable install roots](https://learn.microsoft.com/en-us/windows/package-manager/winget/settings#installbehavior-settings)

Keep each package's notices if redistributing its binaries. Consult the exact build's notices and source terms before making a bundle that includes any engine.


## Desktop framework and interface

| Component | License or distribution terms |
| --- | --- |
| Tauri and Tauri plugins | [MIT or Apache 2.0](https://github.com/tauri-apps/tauri#licenses) |
| React | [MIT](https://github.com/facebook/react/blob/main/LICENSE) |
| Tailwind CSS | [MIT](https://github.com/tailwindlabs/tailwindcss/blob/main/LICENSE) |
| Lucide icons | [ISC, with MIT for icons derived from Feather](https://lucide.dev/license/) |
| Rust ZIP library | [MIT](https://github.com/zip-rs/zip2/blob/master/LICENSE) |
| Microsoft Edge WebView2 Runtime | [Microsoft redistributable runtime](https://learn.microsoft.com/microsoft-edge/webview2/concepts/distribution) installed by the download bootstrapper on first run; not bundled with the installers |
| tesseract.js and tesseract.js-core | [Apache-2.0](https://github.com/naptha/tesseract.js#license); the eng/hin traineddata from [tessdata_fast](https://github.com/tesseract-ocr/tessdata_fast) is Apache-2.0 |

## Browser libraries (direct npm dependencies)

| Package | License | Used for |
| --- | --- | --- |
| bcryptjs | BSD-3-Clause | password hashing |
| cron-parser | MIT | cron reader |
| exceljs | MIT | XLSX read and write |
| fflate | MIT | ZIP, TAR and GZIP |
| js-beautify | MIT | code and HTML beautify |
| mp4-muxer | MIT | video output container (see docs/VIDEO_DECISION.md) |
| pdf-lib | MIT | PDF tools |
| pdfjs-dist | Apache-2.0 | PDF text and page rendering |
| qrcode | MIT | QR code tool |
| smol-toml | MIT | TOML tools |
| sql-formatter | MIT | SQL formatting |
| yaml | ISC | YAML tools |

Regenerate the full per-package list from an installed tree with `node scripts/scan-licenses.mjs`; it prints every package's license and any copyleft hits. Re-run it whenever dependencies change and check the copyleft section (docs/RELEASE_CHECKLIST.md lists it as a release step).

Playwright ([Apache 2.0](https://github.com/microsoft/playwright/blob/main/LICENSE)) runs the Chromium tests. The phone build uses browser APIs and ships no Playwright code.

See `package-lock.json` and `src-tauri/Cargo.lock` for the exact dependency versions used by the build.
